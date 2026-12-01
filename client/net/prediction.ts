/**
 * 本機玩家預測＋伺服器校正（車輛本地座標，規格第 02 節）。
 * 使用與伺服器相同的 shared/player.ts 與相同的量化輸入，正常情況下預測結果與伺服器一致。
 */
import type { InputFrame, SnapPlayer } from '../../shared/protocol.ts';
import { BTN, PF } from '../../shared/protocol.ts';
import { makePlayerMotion, copyMotion, stepPlayerMotion, leaveSeat, placeInSeat, quantizeMotion, findGrip } from '../../shared/player.ts';
import type { PlayerMotion } from '../../shared/player.ts';
import { SIM_DT } from '../../shared/config.ts';

const MAX_PENDING = 120;

export class LocalPredictor {
  motion: PlayerMotion = makePlayerMotion(0);
  prev: PlayerMotion = makePlayerMotion(0);
  /** 視覺修正偏移（校正誤差小時平滑消除，不會瞬移） */
  corrX = 0; corrY = 0; corrZ = 0;
  lastError = 0;
  corrections = 0;
  private pending: InputFrame[] = [];
  private scratch: PlayerMotion = makePlayerMotion(0);
  private initialized = false;
  /** 伺服器說我被甩飛：位置完全以伺服器為準 */
  tethered = false;

  reset(): void {
    this.pending.length = 0;
    this.initialized = false;
    this.corrX = this.corrY = this.corrZ = 0;
  }

  get ready(): boolean {
    return this.initialized;
  }

  private step(m: PlayerMotion, f: InputFrame): void {
    if (this.tethered) return;
    if (m.seated && (f.buttons & BTN.EXIT_SEAT) !== 0) leaveSeat(m);
    // 抓握中不能走動（與伺服器相同判定）
    const grip = !m.seated && (f.buttons & BTN.GRIP) !== 0 && findGrip(m) >= 0;
    stepPlayerMotion(m, { moveX: grip ? 0 : f.moveX, moveY: grip ? 0 : f.moveY, yaw: f.yaw, pitch: f.pitch, crouch: (f.buttons & BTN.CROUCH) !== 0 }, SIM_DT);
    quantizeMotion(m);
  }

  /** 每個客戶端 tick 呼叫一次（輸入已量化） */
  applyLocal(f: InputFrame): void {
    copyMotion(this.prev, this.motion);
    if (!this.initialized) return;
    this.step(this.motion, f);
    this.pending.push({ ...f });
    if (this.pending.length > MAX_PENDING) this.pending.shift();
  }

  /** 收到伺服器快照：以伺服器狀態為準，重播尚未確認的輸入 */
  reconcile(server: SnapPlayer, ack: number): void {
    while (this.pending.length && this.pending[0].seq <= ack) this.pending.shift();
    const m = this.scratch;
    m.x = server.x; m.y = server.y; m.z = server.z; m.layer = server.layer;
    m.crouch = (server.flags & PF.CROUCH) !== 0;
    m.seated = (server.flags & PF.SEATED) !== 0;
    const wasTethered = this.tethered;
    this.tethered = (server.flags & PF.TETHERED) !== 0;
    m.yaw = server.yaw; m.pitch = server.pitch;
    if (m.seated) placeInSeat(m);
    for (const f of this.pending) this.step(m, f);
    if (!this.initialized) {
      copyMotion(this.motion, m);
      copyMotion(this.prev, m);
      this.initialized = true;
      return;
    }
    const ex = this.motion.x - m.x, ey = this.motion.y - m.y, ez = this.motion.z - m.z;
    const err = Math.hypot(ex, ey, ez);
    this.lastError = err;
    if (err > 1e-4) {
      this.corrections++;
      if (err < 0.6 && this.motion.seated === m.seated && wasTethered === this.tethered) {
        // 小誤差：保留畫面位置，讓偏移量在之後幾幀慢慢歸零
        this.corrX += ex; this.corrY += ey; this.corrZ += ez;
      } else {
        this.corrX = this.corrY = this.corrZ = 0;
      }
    }
    // 視角以本機為準（不讓網路延遲拉扯滑鼠）
    const yaw = this.motion.yaw, pitch = this.motion.pitch;
    copyMotion(this.motion, m);
    this.motion.yaw = yaw;
    this.motion.pitch = pitch;
  }

  decayCorrection(dt: number): void {
    const k = Math.exp(-dt * 12);
    this.corrX *= k; this.corrY *= k; this.corrZ *= k;
  }

  get pendingCount(): number {
    return this.pending.length;
  }
}
