/**
 * 攝影機：第一人稱（防暈規則，規格第 07 節）、主選單環繞、大廳展示。
 */
import type { Camera } from '../render/gl.ts';
import { m4fromTRS } from '../render/mat4.ts';
import type { Quat } from '../../shared/math.ts';
import { qrotate, qyawPitch, v3 } from '../../shared/math.ts';
import { settings } from '../core/settings.ts';

export function makeCamera(): Camera {
  return { x: 0, y: 0, z: 0, rot: new Float64Array(16), fovY: 1, near: 0.05, far: 1400 };
}

/** 設定中的 FOV 為 16:9 下的水平視角（D-013）；窄螢幕保持相同垂直視角 */
export function verticalFov(hFovDeg: number): number {
  const h = (hFovDeg * Math.PI) / 180;
  return 2 * Math.atan(Math.tan(h / 2) / (16 / 9));
}

const SHAKE_LEVEL = { off: 0, low: 0.35, medium: 0.7, high: 1 } as const;

export class Shake {
  private amp = 0;
  private t = 0;
  x = 0;
  y = 0;
  kick(strength: number): void {
    this.amp = Math.min(1.5, this.amp + strength);
  }
  update(dt: number): void {
    const level = SHAKE_LEVEL[settings.value.shake];
    this.t += dt;
    this.amp *= Math.exp(-dt * 6);
    const a = this.amp * level * 0.02;
    this.x = Math.sin(this.t * 47) * a + Math.sin(this.t * 31) * a * 0.5;
    this.y = Math.cos(this.t * 53) * a;
  }
}

const tmp = v3();
const yp = { yaw: 0, pitch: 0 };

/**
 * 第一人稱：位置跟著車身（含懸吊起伏），視角只跟隨車的偏航，俯仰保留 30%，不跟翻滾。
 * eye 為車輛本地座標的眼睛位置。
 */
export function firstPerson(
  out: Camera, carPos: { px: number; py: number; pz: number }, carQ: Quat,
  eye: { x: number; y: number; z: number }, lookYaw: number, lookPitch: number,
  speedMs: number, shake: Shake,
): void {
  qrotate(tmp, carQ, eye);
  out.x = carPos.px + tmp.x;
  out.y = carPos.py + tmp.y;
  out.z = carPos.pz + tmp.z;
  qyawPitch(carQ, yp);
  const yaw = yp.yaw + lookYaw + shake.x;
  const pitch = lookPitch + yp.pitch * 0.3 + shake.y;
  m4fromTRS(out.rot, 0, 0, 0, pitch, yaw, 0);
  const s = settings.value;
  const boost = s.comfort ? 0 : Math.min(1, Math.abs(speedMs) / 33) * 4;
  out.fovY = verticalFov(s.fov + boost);
  out.near = 0.05;
  out.far = 1400;
}

/** 看向目標點 */
export function lookAt(out: Camera, x: number, y: number, z: number, tx: number, ty: number, tz: number, fovDeg: number): void {
  out.x = x; out.y = y; out.z = z;
  const dx = tx - x, dy = ty - y, dz = tz - z;
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.atan2(dy, Math.hypot(dx, dz));
  m4fromTRS(out.rot, 0, 0, 0, pitch, yaw, 0);
  out.fovY = verticalFov(fovDeg);
  out.near = 0.1;
  out.far = 1400;
}
