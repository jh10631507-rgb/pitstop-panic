/**
 * 手機觸控操作（規格第 14 節）：左側浮動搖桿、右側視角拖曳區、按鈕 ≥ 48×48 px、長按用按住按鈕。
 */
import type { Input } from './input.ts';
import { settings } from '../core/settings.ts';
import { t } from '../core/i18n.ts';
import { h } from '../ui/dom.ts';

const JOY_RADIUS = 56;

export class TouchControls {
  readonly root: HTMLElement;
  private input: Input;
  private joyBase: HTMLElement;
  private joyKnob: HTMLElement;
  private joyId: number | null = null;
  private joyOrigin = { x: 0, y: 0 };
  private lookId: number | null = null;
  private lookLast = { x: 0, y: 0 };
  private btnInteract: HTMLElement;
  private btnCrouch: HTMLElement;
  private btnGas: HTMLElement;
  private btnBrake: HTMLElement;
  private btnGrip: HTMLElement;
  private btnRepair: HTMLElement;
  private btnAction: HTMLElement;
  private btnSabotage: HTMLElement;
  private btnVote: HTMLElement;
  private seated = false;

  constructor(parent: HTMLElement, input: Input) {
    this.input = input;
    this.joyBase = h('div', { class: 'tc-joy' });
    this.joyKnob = h('div', { class: 'tc-knob' });
    this.joyBase.append(this.joyKnob);
    const joyZone = h('div', { class: 'tc-zone tc-zone-left' });
    const lookZone = h('div', { class: 'tc-zone tc-zone-right' });
    this.btnInteract = this.button('tc-interact', t('touch.interact'));
    this.btnCrouch = this.button('tc-crouch', t('touch.crouch'));
    this.btnGas = this.button('tc-gas', t('touch.gas'));
    this.btnBrake = this.button('tc-brake', t('touch.brake'));
    const btnMenu = this.button('tc-menu', t('touch.menu'));
    this.btnGrip = this.button('tc-grip', t('touch.grip'));
    this.btnRepair = this.button('tc-repair', t('touch.repair'));
    this.btnAction = this.button('tc-action', t('touch.nitro'));
    this.btnSabotage = this.button('tc-sabotage', t('touch.sabotage'));
    this.btnVote = this.button('tc-vote', t('touch.vote'));
    this.root = h('div', { class: 'touch-controls' }, [joyZone, lookZone, this.joyBase, this.btnInteract, this.btnCrouch, this.btnGas, this.btnBrake, btnMenu, this.btnGrip, this.btnRepair, this.btnAction, this.btnSabotage, this.btnVote]);
    parent.append(this.root);

    joyZone.addEventListener('touchstart', (e) => this.joyStart(e), { passive: false });
    lookZone.addEventListener('touchstart', (e) => this.lookStart(e), { passive: false });
    window.addEventListener('touchmove', (e) => this.onMove(e), { passive: false });
    window.addEventListener('touchend', (e) => this.onEnd(e));
    window.addEventListener('touchcancel', (e) => this.onEnd(e));

    this.hold(this.btnInteract, (v) => {
      if (v) this.input.pushEvent('interact');
      this.input.touchInteract = v;
    });
    this.hold(this.btnGas, (v) => { this.input.touchGas = v; });
    this.hold(this.btnBrake, (v) => { this.input.touchBrake = v; });
    this.tap(this.btnCrouch, () => this.input.pushEvent('crouch'));
    this.tap(btnMenu, () => this.input.pushEvent('menu'));
    // 抓握是切換（手機很難一直按住），修理要按住
    this.tap(this.btnGrip, () => {
      this.input.touchGrip = !this.input.touchGrip;
      this.btnGrip.classList.toggle('is-on', this.input.touchGrip);
    });
    this.hold(this.btnRepair, (v) => { this.input.touchRepair = v; });
    this.tap(this.btnAction, () => this.input.pushEvent('action'));
    this.hold(this.btnSabotage, (v) => { this.input.touchSabotage = v; });
    this.tap(this.btnVote, () => this.input.pushEvent('vote'));
    settings.onChange(() => this.applyScale());
    this.applyScale();
  }

  private button(cls: string, label: string): HTMLElement {
    return h('button', { class: `tc-btn ${cls}`, type: 'button', 'aria-label': label }, [h('span', {}, [label])]);
  }

  private hold(el: HTMLElement, fn: (down: boolean) => void): void {
    el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('is-down'); fn(true); }, { passive: false });
    const up = (e: TouchEvent) => { e.preventDefault(); el.classList.remove('is-down'); fn(false); };
    el.addEventListener('touchend', up, { passive: false });
    el.addEventListener('touchcancel', up, { passive: false });
  }

  private tap(el: HTMLElement, fn: () => void): void {
    el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('is-down'); fn(); }, { passive: false });
    el.addEventListener('touchend', () => el.classList.remove('is-down'));
  }

  private applyScale(): void {
    this.root.style.setProperty('--tc-scale', String(settings.value.buttonScale));
  }

  private joyStart(e: TouchEvent): void {
    e.preventDefault();
    if (this.joyId !== null) return;
    const touch = e.changedTouches[0];
    this.joyId = touch.identifier;
    this.joyOrigin = { x: touch.clientX, y: touch.clientY };
    this.joyBase.style.transform = `translate(${touch.clientX}px, ${touch.clientY}px)`;
    this.joyBase.classList.add('is-active');
    this.joyKnob.style.transform = 'translate(0px, 0px)';
  }

  private lookStart(e: TouchEvent): void {
    e.preventDefault();
    if (this.lookId !== null) return;
    const touch = e.changedTouches[0];
    this.lookId = touch.identifier;
    this.lookLast = { x: touch.clientX, y: touch.clientY };
  }

  private onMove(e: TouchEvent): void {
    for (const touch of Array.from(e.changedTouches)) {
      if (touch.identifier === this.joyId) {
        e.preventDefault();
        let dx = touch.clientX - this.joyOrigin.x, dy = touch.clientY - this.joyOrigin.y;
        const len = Math.hypot(dx, dy);
        if (len > JOY_RADIUS) { dx = (dx / len) * JOY_RADIUS; dy = (dy / len) * JOY_RADIUS; }
        this.joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
        const dead = 0.12;
        let nx = dx / JOY_RADIUS, ny = -dy / JOY_RADIUS;
        const m = Math.hypot(nx, ny);
        if (m < dead) { nx = 0; ny = 0; }
        this.input.touchMoveX = nx;
        this.input.touchMoveY = this.seated ? 0 : ny;
      } else if (touch.identifier === this.lookId) {
        e.preventDefault();
        const k = 0.0052 * settings.value.touchSens;
        this.input.addLook(-(touch.clientX - this.lookLast.x) * k, -(touch.clientY - this.lookLast.y) * k);
        this.lookLast = { x: touch.clientX, y: touch.clientY };
      }
    }
  }

  private onEnd(e: TouchEvent): void {
    for (const touch of Array.from(e.changedTouches)) {
      if (touch.identifier === this.joyId) {
        this.joyId = null;
        this.joyBase.classList.remove('is-active');
        this.input.touchMoveX = 0;
        this.input.touchMoveY = 0;
      } else if (touch.identifier === this.lookId) {
        this.lookId = null;
      }
    }
  }

  /** 駕駛時顯示油門／煞車，互動鍵變成離座 */
  setMode(seated: boolean): void {
    if (seated === this.seated) return;
    this.seated = seated;
    this.root.classList.toggle('is-driving', seated);
    this.btnInteract.querySelector('span')!.textContent = seated ? t('touch.exit') : t('touch.interact');
    this.input.touchGas = false;
    this.input.touchBrake = false;
  }

  private tethered = false;

  /** 被甩飛：只剩「爬回」大按鈕 */
  setTethered(v: boolean): void {
    if (v === this.tethered) return;
    this.tethered = v;
    this.root.classList.toggle('is-tethered', v);
    this.btnAction.querySelector('span')!.textContent = v ? t('touch.climb') : t('touch.nitro');
    if (v) { this.input.touchGrip = false; this.btnGrip.classList.remove('is-on'); }
  }

  /** 內鬼才有破壞鈕；有內鬼的比賽才有投票鈕 */
  setRole(impostor: boolean, voting: boolean): void {
    this.root.classList.toggle('is-impostor', impostor);
    this.root.classList.toggle('has-vote', voting);
    if (!impostor) this.input.touchSabotage = false;
  }

  show(v: boolean): void {
    this.root.hidden = !v;
  }
}
