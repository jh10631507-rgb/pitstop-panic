/** 比賽 HUD（規格第 14 節）：左上路程、上方中央儀表、底部互動提示與姿勢、中央準心與長按進度環。 */
import { h, setText } from './dom.ts';
import { t } from '../core/i18n.ts';
import { settings, isTouchDevice } from '../core/settings.ts';
import type { RaceHud } from '../game/race.ts';
import type { CharacterId } from '../../shared/protocol.ts';
import { NET, TUTORIAL } from '../../shared/config.ts';
import { TUTORIAL_GOALS } from '../game/tutorial.ts';
import type { TutorialTracker, TutorialGoal } from '../game/tutorial.ts';

export interface PerfInfo {
  fps: number;
  p95: number;
  cpu: number;
  draws: number;
  tris: number;
  scale: number;
  hz: number;
  rtt: number;
  kbps: number;
}

export interface TagInfo { id: number; x: number; y: number; dist: number; visible: boolean }

const RING_C = 2 * Math.PI * 24;

export class Hud {
  readonly root: HTMLElement;
  private route: HTMLElement;
  private routeKm: HTMLElement;
  private routeKmNum: HTMLElement;
  private routeTime: HTMLElement;
  private routeFill: HTMLElement;
  private dash: HTMLElement;
  private speed: HTMLElement;
  private hpNum: HTMLElement;
  private cells: HTMLElement[] = [];
  private perf: HTMLElement;
  private fps: HTMLElement;
  private perfDetail: HTMLElement;
  private banner: HTMLElement;
  private toasts: HTMLElement;
  private crosshair: HTMLElement;
  private ring: SVGSVGElement;
  private ringFg: SVGCircleElement;
  private prompt: HTMLElement;
  private hint: HTMLElement;
  private stance: HTMLElement;
  private stanceLabel: HTMLElement;
  private countdown: HTMLElement;
  private countLabel: HTMLElement;
  private countNum: HTMLElement;
  private tags: HTMLElement;
  private tagEls = new Map<number, HTMLElement>();
  private clickToPlay: HTMLElement;
  private lastCount = -1;
  private lastHp = 100;
  private textTimer = 0;
  private tut: HTMLElement;
  private tutCount: HTMLElement;
  private tutRows = new Map<TutorialGoal, HTMLElement>();
  private tutSig = '';
  private tutDoneShown = false;

  constructor(parent: HTMLElement) {
    this.routeKmNum = h('span', {}, ['5.00']);
    this.routeKm = h('span', { class: 'route-km' }, [this.routeKmNum, h('small', {}, ['km'])]);
    this.routeTime = h('span', { class: 'route-time' });
    this.routeFill = h('div', { class: 'route-fill' });
    this.route = h('div', { class: 'hud-route' }, [
      h('div', { class: 'route-meta' }, [
        h('div', {}, [h('div', { class: 'route-label' }, [t('hud.toFinish')]), this.routeKm]),
        h('div', { style: 'text-align:right' }, [h('div', { class: 'route-label' }, [t('hud.time')]), this.routeTime]),
      ]),
      h('div', { class: 'route-track' }, [this.routeFill, h('div', { class: 'route-flag' })]),
    ]);
    this.speed = h('span', { class: 'num' }, ['0']);
    this.hpNum = h('b', {}, ['100']);
    const cellsWrap = h('div', { class: 'hp-cells', 'aria-hidden': 'true' });
    for (let i = 0; i < 10; i++) { const c = h('i', { class: 'on' }); this.cells.push(c); cellsWrap.append(c); }
    this.dash = h('div', { class: 'hud-dash' }, [
      h('div', { class: 'dash-speed' }, [this.speed, h('span', { class: 'unit' }, [t('hud.kmh')])]),
      h('div', { class: 'dash-hp' }, [h('div', { class: 'row' }, [h('span', {}, [t('hud.hp')]), this.hpNum]), cellsWrap]),
    ]);
    this.fps = h('span', { class: 'fps' }, ['--']);
    this.perfDetail = h('div', { class: 'detail' });
    this.perf = h('div', { class: 'hud-perf' }, [this.fps, h('span', {}, [t('perf.fps')]), this.perfDetail]);
    this.banner = h('div', { class: 'hud-banner', hidden: true });
    this.toasts = h('div', { class: 'hud-toasts', 'aria-live': 'polite' });
    this.crosshair = h('div', { class: 'crosshair' });
    this.ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.ring.setAttribute('class', 'hold-ring');
    this.ring.setAttribute('viewBox', '0 0 56 56');
    this.ring.innerHTML = `<circle class="bg" cx="28" cy="28" r="24"/><circle class="fg" cx="28" cy="28" r="24" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C}"/>`;
    this.ringFg = this.ring.querySelector('.fg') as SVGCircleElement;
    this.prompt = h('div', { class: 'hud-prompt', hidden: true });
    this.hint = h('div', { class: 'hud-hint', hidden: true });
    this.stanceLabel = h('span', {});
    this.stance = h('div', { class: 'hud-stance' }, [h('span', { class: 'pip' }), this.stanceLabel]);
    this.countLabel = h('div', { class: 'label' }, [t('hud.countdown')]);
    this.countNum = h('div', { class: 'num' });
    this.countdown = h('div', { class: 'countdown', hidden: true }, [this.countLabel, this.countNum]);
    this.tags = h('div', { class: 'nametags' });
    this.clickToPlay = h('div', { class: 'click-to-play', hidden: true }, [t('app.clickToPlay')]);
    // 教學清單
    this.tutCount = h('span', { class: 'tut-count' });
    const tutList = h('ol', { class: 'tut-list' });
    for (const g of TUTORIAL_GOALS) {
      const row = h('li', {}, [h('span', { class: 'tut-box', 'aria-hidden': 'true' }), h('span', { class: 'tut-text' })]);
      this.tutRows.set(g, row);
      tutList.append(row);
    }
    this.tut = h('section', { class: 'hud-tut', hidden: true, 'aria-label': t('tut.title') }, [
      h('div', { class: 'tut-head' }, [h('span', {}, [t('tut.title')]), this.tutCount]),
      tutList,
    ]);
    this.root = h('div', { class: 'hud', hidden: true }, [
      this.tags, this.route, this.tut, this.dash, this.perf, this.banner, this.toasts, this.crosshair, this.ring, this.prompt, this.hint,
      this.stance, this.countdown, this.clickToPlay,
    ]);
    parent.append(this.root);
    this.applySettings();
    settings.onChange(() => this.applySettings());
  }

  private applySettings(): void {
    const s = settings.value;
    document.documentElement.style.setProperty('--hud', String(s.hudScale));
    this.perf.hidden = !s.showFps;
  }

  show(v: boolean): void {
    this.root.hidden = !v;
  }

  togglePerfDetail(): void {
    this.perf.hidden = false;
    this.perf.classList.toggle('is-open');
  }

  setClickToPlay(v: boolean): void {
    this.clickToPlay.hidden = !v;
  }

  toast(text: string, kind: 'bad' | 'info' = 'bad', ms = 2600): void {
    const el = h('div', { class: `toast${kind === 'info' ? ' is-info' : ''}` }, [text]);
    this.toasts.append(el);
    while (this.toasts.children.length > 3) this.toasts.firstElementChild?.remove();
    setTimeout(() => el.remove(), ms);
  }

  flashHit(): void {
    this.dash.classList.remove('is-hit');
    void this.dash.offsetWidth;
    this.dash.classList.add('is-hit');
  }

  updatePerf(p: PerfInfo): void {
    setText(this.fps, String(Math.round(p.fps)));
    this.fps.classList.toggle('is-low', p.fps < p.hz * 0.9);
    if (this.perf.classList.contains('is-open')) {
      this.perfDetail.innerHTML = '';
      this.perfDetail.append(
        h('div', {}, [t('perf.target', { hz: p.hz })]),
        h('div', {}, [`p95 ${p.p95.toFixed(1)} ms / CPU ${p.cpu.toFixed(2)} ms`]),
        h('div', {}, [`draw ${p.draws} / tri ${(p.tris / 1000).toFixed(1)}k`]),
        h('div', {}, [t('perf.scale', { p: Math.round(p.scale * 100) })]),
        h('div', {}, [`RTT ${Math.round(p.rtt)} ms / ${p.kbps.toFixed(1)} KB/s`]),
      );
    }
  }

  update(r: RaceHud, dt: number): void {
    this.textTimer -= dt;
    const slowText = this.textTimer <= 0;
    if (slowText) this.textTimer = 1 / 20;

    // 倒數（唯一的大型動畫時刻）
    const showCount = r.phase === 'countdown' || (r.phase === 'race' && r.raceTime < 0.9);
    this.countdown.hidden = !showCount;
    if (showCount) {
      const n = r.phase === 'countdown' ? Math.ceil(r.countdown) : 0;
      if (n !== this.lastCount) {
        this.lastCount = n;
        setText(this.countNum, n > 0 ? String(n) : t('hud.go'));
        this.countNum.classList.toggle('is-go', n <= 0);
        this.countLabel.hidden = n <= 0;
        this.countNum.classList.remove('tick');
        void this.countNum.offsetWidth;
        this.countNum.classList.add('tick');
      }
    }

    if (slowText) {
      const km = r.toFinish / 1000;
      setText(this.routeKmNum, km.toFixed(2));
      const sec = Math.floor(r.raceTime);
      setText(this.routeTime, `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`);
      setText(this.speed, String(Math.round(r.speedKmh)));
      setText(this.hpNum, String(Math.round(r.hp)));
    }
    this.routeFill.style.transform = `scaleX(${r.progress.toFixed(4)})`;
    if (r.hp !== this.lastHp) {
      const on = Math.ceil(r.hp / 10);
      this.cells.forEach((c, i) => c.classList.toggle('on', i < on));
      this.dash.classList.toggle('is-warn', r.hp <= 50 && r.hp > 25);
      this.dash.classList.toggle('is-danger', r.hp <= 25);
      this.lastHp = r.hp;
    }

    // 狀態橫幅
    let banner = '';
    let bad = false;
    if (r.reconnecting) { banner = t('hud.reconnecting'); bad = true; }
    else if (r.rtt > NET.LAG_WARN_MS) { banner = t('hud.lag', { ms: Math.round(r.rtt) }); bad = true; }
    else if (r.launch) banner = t('hud.launch');
    else if (r.noDriver) { banner = t('hud.noDriver'); bad = true; }
    this.banner.hidden = !banner;
    if (banner) { setText(this.banner, banner); this.banner.classList.toggle('is-bad', bad); }

    // 互動提示與長按進度環
    const touch = isTouchDevice();
    const key = touch ? t('touch.interact') : 'E';
    const p = r.prompt;
    if (p) {
      this.prompt.hidden = false;
      this.prompt.classList.toggle('is-muted', p.kind === 'seatTaken');
      const sig = `${p.kind}|${key}`;
      if (this.prompt.dataset.sig !== sig) {
        this.prompt.dataset.sig = sig;
        this.prompt.innerHTML = '';
        if (p.kind === 'seatTaken') this.prompt.append(t('hud.seatTaken'));
        else {
          this.prompt.append(
            h('span', {}, [p.kind === 'seat' ? t('hud.hold') : t('hud.press')]),
            h('span', { class: 'keycap' }, [key]),
            h('span', {}, [p.kind === 'seat' ? t('hud.seat') : t('hud.exitSeat')]),
          );
        }
      }
    } else this.prompt.hidden = true;
    const progress = p && p.kind === 'seat' ? p.progress : 0;
    this.ring.style.display = progress > 0 ? '' : 'none';
    this.ringFg.setAttribute('stroke-dashoffset', String(RING_C * (1 - progress)));
    this.crosshair.hidden = r.seated && !settings.value.comfort;

    this.hint.hidden = !r.driverHint || touch;
    if (!this.hint.hidden) setText(this.hint, t('hud.driveKeys'));

    this.stance.classList.toggle('is-crouch', r.crouch && !r.seated);
    this.stance.classList.toggle('is-drive', r.seated);
    setText(this.stanceLabel, r.seated ? t('hud.driving') : r.crouch ? t('hud.crouch') : t('hud.stand'));
  }

  /** 遠端玩家名牌 */
  updateTags(tags: TagInfo[], names: Map<number, string>, chars: Map<number, CharacterId>, offline: Set<number>): void {
    const seen = new Set<number>();
    for (const tg of tags) {
      seen.add(tg.id);
      let el = this.tagEls.get(tg.id);
      if (!el) {
        el = h('div', { class: 'tag', style: `--char: var(--${chars.get(tg.id) ?? 'cone'})` }, [names.get(tg.id) ?? '?']);
        this.tags.append(el);
        this.tagEls.set(tg.id, el);
      }
      const show = tg.visible && tg.dist < 40;
      el.hidden = !show;
      if (show) {
        const s = Math.max(0.7, Math.min(1, 6 / Math.max(1, tg.dist)));
        el.style.transform = `translate(${tg.x.toFixed(1)}px, ${tg.y.toFixed(1)}px) translate(-50%, -100%) scale(${s.toFixed(2)})`;
        el.classList.toggle('is-offline', offline.has(tg.id));
      }
    }
    for (const [id, el] of this.tagEls) if (!seen.has(id)) { el.remove(); this.tagEls.delete(id); }
  }

  /** 教學關卡：顯示或隱藏目標清單 */
  setTutorial(on: boolean): void {
    this.tut.hidden = !on;
    this.tutSig = '';
    this.tutDoneShown = false;
  }

  updateTutorial(tr: TutorialTracker): void {
    if (tr.justCompleted) this.toast(t('tut.ok', { goal: this.goalText(tr.justCompleted) }), 'info');
    if (tr.complete && !this.tutDoneShown) {
      this.tutDoneShown = true;
      this.toast(t('tut.done'), 'info', 6000);
    }
    const sig = `${[...tr.done].join(',')}|${tr.next}|${isTouchDevice()}`;
    if (sig === this.tutSig) return;
    this.tutSig = sig;
    for (const [g, row] of this.tutRows) {
      row.classList.toggle('is-done', tr.done.has(g));
      row.classList.toggle('is-next', tr.next === g);
      setText(row.lastElementChild as HTMLElement, this.goalText(g));
    }
    setText(this.tutCount, t('tut.progress', { n: tr.done.size, total: TUTORIAL_GOALS.length }));
  }

  private goalText(g: TutorialGoal): string {
    const touch = isTouchDevice();
    switch (g) {
      case 'seat': return t('tut.seat', { key: touch ? t('touch.interact') : 'E' });
      case 'speed': return t('tut.speed', { kmh: TUTORIAL.TARGET_KMH });
      case 'exit': return t('tut.exit', { key: touch ? t('touch.exit') : 'E' });
      case 'roof': return t('tut.roof');
      case 'crouch': return t('tut.crouch', { key: touch ? t('touch.crouch') : 'C' });
      case 'finish': return t('tut.finish');
    }
  }

  reset(): void {
    this.lastCount = -1;
    this.lastHp = -1;
    for (const el of this.tagEls.values()) el.remove();
    this.tagEls.clear();
  }
}
