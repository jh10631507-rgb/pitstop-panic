import { isKey } from '../core/keymap.ts';
import type { Bindable } from '../core/keymap.ts';
/**
 * 鍵盤＋滑鼠（Pointer Lock）與觸控輸入，整合成同一份每幀控制狀態。
 * 預設按鍵見規格第 18 節。蹲下改用 C 切換，不用 Ctrl：Ctrl+W 會直接關閉瀏覽器分頁（DECISIONS D-021）。
 */
import { settings } from '../core/settings.ts';

export interface Controls {
  moveX: number;
  moveY: number;
  interact: boolean;
  throttle: number;
  brake: number;
  steer: number;
  /** 抓握（按住 Shift／觸控切換） */
  grip: boolean;
  /** 修理（按住 F） */
  repair: boolean;
  /** 內鬼技能（按住 G） */
  sabotage: boolean;
  /** V：發起投票（本幀按下） */
  votePressed: boolean;
  /** 本幀觸發的事件（讀取後清除） */
  /** 空白鍵：駕駛中＝氮氣，被甩飛＝爬回 */
  actionPressed: boolean;
  interactPressed: boolean;
  crouchToggled: boolean;
  menuPressed: boolean;
  perfToggled: boolean;
}

export class Input {
  keys = new Set<string>();
  lookYaw = 0;
  lookPitch = 0;
  pointerLocked = false;
  /** 觸控控制器寫入的狀態 */
  touchMoveX = 0;
  touchMoveY = 0;
  touchInteract = false;
  touchGas = false;
  touchBrake = false;
  touchGrip = false;
  touchRepair = false;
  touchSabotage = false;
  enabled = false;
  onPointerLockChange: (locked: boolean) => void = () => {};
  private events = { interact: false, crouch: false, menu: false, perf: false, action: 0, vote: false };
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (!this.pointerLocked) this.keys.clear();
      this.onPointerLockChange(this.pointerLocked);
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked || !this.enabled) return;
      const k = 0.0022 * settings.value.mouseSens;
      this.addLook(-e.movementX * k, -e.movementY * k);
    });
  }

  addLook(dYaw: number, dPitch: number): void {
    this.lookYaw += dYaw;
    this.lookPitch = Math.max(-1.45, Math.min(1.45, this.lookPitch + dPitch));
  }

  requestPointerLock(): void {
    const c = this.canvas as HTMLCanvasElement & { requestPointerLock(opts?: { unadjustedMovement?: boolean }): Promise<void> | void };
    try {
      const r = c.requestPointerLock({ unadjustedMovement: true });
      if (r && typeof (r as Promise<void>).catch === 'function') {
        (r as Promise<void>).catch(() => { try { c.requestPointerLock(); } catch { /* 不支援 */ } });
      }
    } catch {
      try { c.requestPointerLock(); } catch { /* 不支援 */ }
    }
  }

  exitPointerLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
    const code = e.code;
    if (code === 'F3' && down) { this.events.perf = true; e.preventDefault(); return; }
    if (!this.enabled) return;
    if (down) {
      if (!this.keys.has(code)) {
        if (isKey('interact', code)) this.events.interact = true;
        if (isKey('crouch', code)) this.events.crouch = true;
        if (isKey('action', code)) this.events.action++;
        if (code === 'Escape' || code === 'KeyP') this.events.menu = true;
        if (isKey('vote', code)) this.events.vote = true;
      }
      this.keys.add(code);
      if (code === 'Space' || code.startsWith('Arrow') || code === 'Tab') e.preventDefault();
    } else {
      this.keys.delete(code);
    }
  }

  private held(a: Bindable): boolean {
    for (const k of this.keys) if (isKey(a, k)) return true;
    return false;
  }

  private axis(neg: string[], pos: string[]): number {
    let v = 0;
    for (const k of neg) if (this.keys.has(k)) { v -= 1; break; }
    for (const k of pos) if (this.keys.has(k)) { v += 1; break; }
    return v;
  }

  read(out: Controls): Controls {
    const kx = this.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    const ky = this.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
    out.moveX = Math.max(-1, Math.min(1, kx + this.touchMoveX));
    out.moveY = Math.max(-1, Math.min(1, ky + this.touchMoveY));
    out.interact = this.held('interact') || this.touchInteract;
    out.throttle = (this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchGas) ? 1 : 0;
    out.brake = (this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchBrake) ? 1 : 0;
    out.steer = Math.max(-1, Math.min(1, kx + this.touchMoveX));
    out.grip = this.held('grip') || this.touchGrip;
    out.repair = this.held('repair') || this.touchRepair;
    out.sabotage = this.held('sabotage') || this.touchSabotage;
    out.votePressed = this.events.vote;
    this.events.vote = false;
    out.actionPressed = this.events.action > 0;
    this.actionCount = this.events.action;
    this.events.action = 0;
    out.interactPressed = this.events.interact;
    out.crouchToggled = this.events.crouch;
    out.menuPressed = this.events.menu;
    out.perfToggled = this.events.perf;
    this.events.interact = this.events.crouch = this.events.menu = this.events.perf = false;
    return out;
  }

  /** 本幀空白鍵按了幾次（爬回需要連按） */
  actionCount = 0;

  /** 觸控按鈕觸發的單次事件 */
  pushEvent(ev: 'interact' | 'crouch' | 'menu' | 'action' | 'vote'): void {
    if (ev === 'action') this.events.action++;
    else this.events[ev] = true;
  }

  reset(): void {
    this.keys.clear();
    this.touchMoveX = this.touchMoveY = 0;
    this.touchInteract = this.touchGas = this.touchBrake = this.touchGrip = this.touchRepair = this.touchSabotage = false;
  }
}

export function makeControls(): Controls {
  return { moveX: 0, moveY: 0, interact: false, throttle: 0, brake: 0, steer: 0, grip: false, repair: false, sabotage: false, votePressed: false, actionPressed: false, interactPressed: false, crouchToggled: false, menuPressed: false, perfToggled: false };
}
