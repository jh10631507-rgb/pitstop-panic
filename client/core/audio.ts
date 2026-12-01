/**
 * 程式合成音效（Web Audio API，無外部素材，見 CREDITS.md）。
 * 引擎音調隨車速與檔位變化；風切聲隨速度增加；撞擊、倒數、介面點擊。
 */
import { settings } from './settings.ts';

class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private engineOsc: OscillatorNode[] = [];
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private scrubGain!: GainNode;
  private noise!: AudioBuffer;
  private running = false;

  /** 必須在使用者互動（點擊、按鍵）之後呼叫 */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.applyVolume();
    // 白噪音
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    settings.onChange(() => this.applyVolume());
  }

  private applyVolume(): void {
    if (!this.ctx) return;
    const s = settings.value;
    this.master.gain.value = s.master;
    this.sfx.gain.value = s.sfx;
  }

  /** 開始引擎與風切的持續音 */
  startDriving(): void {
    const ctx = this.ctx;
    if (!ctx || this.running) return;
    this.running = true;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 700;
    this.engineFilter.Q.value = 2;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter.connect(this.engineGain).connect(this.sfx);
    for (const [type, detune, g] of [['sawtooth', 0, 0.5], ['square', 7, 0.25], ['sawtooth', -1200, 0.35]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = 40;
      o.detune.value = detune;
      const og = ctx.createGain();
      og.gain.value = g;
      o.connect(og).connect(this.engineFilter);
      o.start();
      this.engineOsc.push(o);
    }
    const wind = ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 500;
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.sfx);
    wind.start();
    const scrub = ctx.createBufferSource();
    scrub.buffer = this.noise;
    scrub.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    this.scrubGain = ctx.createGain();
    this.scrubGain.gain.value = 0;
    scrub.connect(hp).connect(this.scrubGain).connect(this.sfx);
    scrub.start();
  }

  stopDriving(): void {
    if (!this.ctx || !this.running) return;
    this.running = false;
    for (const o of this.engineOsc) { try { o.stop(); } catch { /* 已停止 */ } }
    this.engineOsc = [];
    this.engineGain.disconnect();
    this.windGain.disconnect();
    this.scrubGain.disconnect();
  }

  /** 每幀更新：speed m/s、throttle 0..1、hp 0..100、scraping 是否摩擦護欄 */
  updateDriving(speed: number, throttle: number, hp: number, scraping: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.running) return;
    const kmh = Math.abs(speed) * 3.6;
    // 模擬 5 檔變速
    const gears = [0, 28, 52, 76, 100, 200];
    let g = 0;
    while (g < 4 && kmh > gears[g + 1]) g++;
    const frac = Math.min(1, (kmh - gears[g]) / (gears[g + 1] - gears[g]));
    const rpm = 900 + frac * 4600 + (g === 0 ? 0 : 400);
    const f = (rpm / 60) * 2;
    const t = ctx.currentTime;
    for (const o of this.engineOsc) o.frequency.setTargetAtTime(f, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(500 + throttle * 1400 + frac * 600, t, 0.08);
    // 受損時加入粗糙感（降低濾波 Q、加大音量起伏）
    const damage = 1 - Math.max(0, Math.min(1, hp / 100));
    this.engineFilter.Q.setTargetAtTime(2 + damage * 8, t, 0.2);
    this.engineGain.gain.setTargetAtTime(0.05 + throttle * 0.07 + damage * 0.03, t, 0.08);
    const w = Math.min(1, kmh / 130);
    this.windGain.gain.setTargetAtTime(w * w * 0.16, t, 0.1);
    this.windFilter.frequency.setTargetAtTime(350 + w * 900, t, 0.1);
    this.scrubGain.gain.setTargetAtTime(scraping ? 0.12 * Math.min(1, kmh / 60) : 0, t, 0.03);
  }

  private blip(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    const t = ctx.currentTime;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  click(): void { this.blip(880, 0.05, 'square', 0.05); }
  confirm(): void { this.blip(660, 0.07, 'square', 0.05); setTimeout(() => this.blip(990, 0.09, 'square', 0.05), 70); }
  countdown(final: boolean): void { this.blip(final ? 1320 : 660, final ? 0.45 : 0.16, 'square', 0.08); }

  /** Phase 5 音效 */
  alarm(): void { for (let i = 0; i < 3; i++) setTimeout(() => this.blip(i % 2 ? 620 : 880, 0.12, 'sawtooth', 0.05), i * 140); }
  coin(): void { this.blip(1180, 0.06, 'square', 0.04); setTimeout(() => this.blip(1570, 0.16, 'square', 0.04), 60); }
  snap(): void { this.blip(2200, 0.04, 'square', 0.06, 300); }
  win(): void { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.blip(f, 0.18, 'square', 0.05), i * 110)); }
  lose(): void { [392, 330, 262].forEach((f, i) => setTimeout(() => this.blip(f, 0.25, 'triangle', 0.06), i * 160)); }
  swat(): void { this.blip(300, 0.08, 'square', 0.06, 120); }

  impact(strength: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.blip(140, 0.35, 'sine', 0.35 * strength, 45);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1200;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.4 * strength, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random());
    src.stop(t + 0.32);
  }
}

export const audio = new AudioEngine();

export function vibrate(pattern: number | number[]): void {
  if (!settings.value.haptics) return;
  try { navigator.vibrate?.(pattern); } catch { /* 不支援 */ }
}
