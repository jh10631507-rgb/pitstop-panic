/**
 * 最小向量／四元數工具。座標系：右手，+Y 向上，車頭朝 -Z，右方 +X。
 * 函式都採「輸出參數」風格，熱路徑上不配置新物件（120 fps 下避免 GC）。
 */

export interface Vec3 { x: number; y: number; z: number }
export interface Quat { x: number; y: number; z: number; w: number }

export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const quat = (x = 0, y = 0, z = 0, w = 1): Quat => ({ x, y, z, w });

export function v3set(o: Vec3, x: number, y: number, z: number): Vec3 {
  o.x = x; o.y = y; o.z = z; return o;
}
export function v3copy(o: Vec3, a: Vec3): Vec3 {
  o.x = a.x; o.y = a.y; o.z = a.z; return o;
}
export function v3add(o: Vec3, a: Vec3, b: Vec3): Vec3 {
  o.x = a.x + b.x; o.y = a.y + b.y; o.z = a.z + b.z; return o;
}
export function v3sub(o: Vec3, a: Vec3, b: Vec3): Vec3 {
  o.x = a.x - b.x; o.y = a.y - b.y; o.z = a.z - b.z; return o;
}
export function v3scale(o: Vec3, a: Vec3, s: number): Vec3 {
  o.x = a.x * s; o.y = a.y * s; o.z = a.z * s; return o;
}
/** o = a + b * s */
export function v3addScaled(o: Vec3, a: Vec3, b: Vec3, s: number): Vec3 {
  o.x = a.x + b.x * s; o.y = a.y + b.y * s; o.z = a.z + b.z * s; return o;
}
export function v3dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
export function v3cross(o: Vec3, a: Vec3, b: Vec3): Vec3 {
  const x = a.y * b.z - a.z * b.y;
  const y = a.z * b.x - a.x * b.z;
  const z = a.x * b.y - a.y * b.x;
  o.x = x; o.y = y; o.z = z; return o;
}
export function v3len(a: Vec3): number {
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
}
export function v3normalize(o: Vec3, a: Vec3): Vec3 {
  const l = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
  if (l > 1e-12) { o.x = a.x / l; o.y = a.y / l; o.z = a.z / l; } else { o.x = 0; o.y = 0; o.z = 0; }
  return o;
}
export function v3lerp(o: Vec3, a: Vec3, b: Vec3, t: number): Vec3 {
  o.x = a.x + (b.x - a.x) * t; o.y = a.y + (b.y - a.y) * t; o.z = a.z + (b.z - a.z) * t; return o;
}

export function qcopy(o: Quat, a: Quat): Quat {
  o.x = a.x; o.y = a.y; o.z = a.z; o.w = a.w; return o;
}
export function qset(o: Quat, x: number, y: number, z: number, w: number): Quat {
  o.x = x; o.y = y; o.z = z; o.w = w; return o;
}
/** o = a * b（先套用 b，再套用 a） */
export function qmul(o: Quat, a: Quat, b: Quat): Quat {
  const x = a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y;
  const y = a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x;
  const z = a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w;
  const w = a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z;
  o.x = x; o.y = y; o.z = z; o.w = w; return o;
}
export function qnormalize(o: Quat, a: Quat): Quat {
  const l = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z + a.w * a.w) || 1;
  o.x = a.x / l; o.y = a.y / l; o.z = a.z / l; o.w = a.w / l; return o;
}
export function qfromAxisAngle(o: Quat, ax: number, ay: number, az: number, angle: number): Quat {
  const h = angle * 0.5, s = Math.sin(h);
  o.x = ax * s; o.y = ay * s; o.z = az * s; o.w = Math.cos(h); return o;
}
export function qfromYaw(o: Quat, yaw: number): Quat {
  return qfromAxisAngle(o, 0, 1, 0, yaw);
}
/** 以 q 旋轉向量 v */
export function qrotate(o: Vec3, q: Quat, v: Vec3): Vec3 {
  // t = 2 * cross(q.xyz, v); o = v + w*t + cross(q.xyz, t)
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  const x = v.x + q.w * tx + (q.y * tz - q.z * ty);
  const y = v.y + q.w * ty + (q.z * tx - q.x * tz);
  const z = v.z + q.w * tz + (q.x * ty - q.y * tx);
  o.x = x; o.y = y; o.z = z; return o;
}
/** 以 q 的共軛（反旋轉）旋轉向量 v */
export function qrotateInv(o: Vec3, q: Quat, v: Vec3): Vec3 {
  const cx = -q.x, cy = -q.y, cz = -q.z, w = q.w;
  const tx = 2 * (cy * v.z - cz * v.y);
  const ty = 2 * (cz * v.x - cx * v.z);
  const tz = 2 * (cx * v.y - cy * v.x);
  const x = v.x + w * tx + (cy * tz - cz * ty);
  const y = v.y + w * ty + (cz * tx - cx * tz);
  const z = v.z + w * tz + (cx * ty - cy * tx);
  o.x = x; o.y = y; o.z = z; return o;
}
/** 正規化線性插值（短弧） */
export function qnlerp(o: Quat, a: Quat, b: Quat, t: number): Quat {
  const d = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  const s = d < 0 ? -1 : 1;
  o.x = a.x + (b.x * s - a.x) * t;
  o.y = a.y + (b.y * s - a.y) * t;
  o.z = a.z + (b.z * s - a.z) * t;
  o.w = a.w + (b.w * s - a.w) * t;
  return qnormalize(o, o);
}
/**
 * 取得四元數的偏航（繞 Y）與俯仰。車頭朝 -Z。
 * yaw：車頭方向在水平面的角度（0 = -Z，正值往左轉 = 朝 -X）。
 * pitch：車頭抬起為正。
 */
export function qyawPitch(q: Quat, out: { yaw: number; pitch: number }): void {
  // 前向向量 f = rotate(q, (0,0,-1))
  const fx = -2 * (q.x * q.z + q.w * q.y);
  const fy = -2 * (q.y * q.z - q.w * q.x);
  const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  out.yaw = Math.atan2(-fx, -fz);
  out.pitch = Math.atan2(fy, Math.sqrt(fx * fx + fz * fz));
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
/** 角度差（-π..π） */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
export function wrapAngle(a: number): number {
  a = a % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}
/** 與幀率無關的指數平滑係數 */
export function damp(lambda: number, dt: number): number {
  return 1 - Math.exp(-lambda * dt);
}
