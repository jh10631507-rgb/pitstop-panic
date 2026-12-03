import * as THREE from 'three';
import { createMegaRVBody } from '../../../src/assets/vehicles/mega-rv/body/index.ts';
const a = createMegaRVBody();
a.body.traverse((o: any) => {
  if (!o.isMesh) return;
  const g = o.geometry as THREE.BufferGeometry;
  const p = g.attributes.position, uv = g.attributes.uv, ix = g.index!;
  const rows: { d: number; w: number; zero: boolean; aniso: number }[] = [];
  for (let t = 0; t < ix.count; t += 3) {
    const i = [0, 1, 2].map((k) => ix.getX(t + k));
    const P = i.map((k) => new THREE.Vector3(p.getX(k), p.getY(k), p.getZ(k)));
    const U = i.map((k) => new THREE.Vector2(uv.getX(k), uv.getY(k)));
    const wa = new THREE.Vector3().subVectors(P[1]!, P[0]!).cross(new THREE.Vector3().subVectors(P[2]!, P[0]!)).length() / 2;
    const ua = Math.abs((U[1]!.x - U[0]!.x) * (U[2]!.y - U[0]!.y) - (U[2]!.x - U[0]!.x) * (U[1]!.y - U[0]!.y)) / 2;
    if (wa < 1e-9) continue;
    // UV→世界 Jacobian 的奇異值比（方格形變）
    const e1 = new THREE.Vector3().subVectors(P[1]!, P[0]!), e2 = new THREE.Vector3().subVectors(P[2]!, P[0]!);
    const du1 = U[1]!.clone().sub(U[0]!), du2 = U[2]!.clone().sub(U[0]!);
    const det = du1.x * du2.y - du2.x * du1.y;
    let aniso = 0;
    if (Math.abs(det) > 1e-14) {
      const Su = e1.clone().multiplyScalar(du2.y).addScaledVector(e2, -du1.y).multiplyScalar(1 / det);
      const Sv = e1.clone().multiplyScalar(-du2.x).addScaledVector(e2, du1.x).multiplyScalar(1 / det);
      const a_ = Su.dot(Su), b_ = Su.dot(Sv), c_ = Sv.dot(Sv);
      const tr = a_ + c_, dt = a_ * c_ - b_ * b_;
      const disc = Math.sqrt(Math.max(0, tr * tr / 4 - dt));
      const l1 = tr / 2 + disc, l2 = Math.max(1e-30, tr / 2 - disc);
      aniso = Math.sqrt(l1 / l2) - 1;
    }
    rows.push({ d: ua / wa, w: wa, zero: ua < 1e-12, aniso } as any);
  }
  const s = rows.filter((r) => !r.zero).sort((x, y) => x.d - y.d);
  const tot = s.reduce((q, r) => q + r.w, 0);
  let acc = 0, med = s[0]!.d;
  for (const r of s) { acc += r.w; if (acc >= tot / 2) { med = r.d; break; } }
  const bad = s.filter((r) => Math.abs(r.d / med - 1) > 0.15).reduce((q, r) => q + r.w, 0) / tot;
  const zeroW = rows.filter((r) => r.zero).reduce((q, r) => q + r.w, 0);
  const badA = s.filter((r) => r.aniso > 0.15).reduce((q, r) => q + r.w, 0) / tot;
  console.log('aniso>15%', (badA * 100).toFixed(1));
  console.log(o.name.padEnd(22), 'tris', rows.length, 'bad%', (bad * 100).toFixed(1), 'zeroUV', rows.filter((r) => r.zero).length, 'zeroArea', zeroW.toFixed(3), 'med', med.toExponential(2));
});
// 以 tile 分類的密度
import { TILES, ATLAS } from '../../../src/assets/vehicles/mega-rv/body/atlas.ts';
const cls = (u: number, v: number): string => { for (const [k, r] of Object.entries(TILES)) if (u >= r[0] && u <= r[2] && v >= r[1] && v <= r[3]) return k; return 'paint'; };
a.body.traverse((o: any) => {
  if (!o.isMesh) return;
  const g = o.geometry as THREE.BufferGeometry; const p = g.attributes.position, uv = g.attributes.uv, ix = g.index!;
  const m: Record<string, { w: number; ua: number; n: number }> = {};
  for (let t = 0; t < ix.count; t += 3) {
    const i = [0, 1, 2].map((k) => ix.getX(t + k));
    const P = i.map((k) => new THREE.Vector3(p.getX(k), p.getY(k), p.getZ(k)));
    const U = i.map((k) => new THREE.Vector2(uv.getX(k), uv.getY(k)));
    const wa = new THREE.Vector3().subVectors(P[1]!, P[0]!).cross(new THREE.Vector3().subVectors(P[2]!, P[0]!)).length() / 2;
    const ua = Math.abs((U[1]!.x - U[0]!.x) * (U[2]!.y - U[0]!.y) - (U[2]!.x - U[0]!.x) * (U[1]!.y - U[0]!.y)) / 2;
    const c = cls((U[0]!.x + U[1]!.x + U[2]!.x) / 3, (U[0]!.y + U[1]!.y + U[2]!.y) / 3);
    const e = (m[c] ??= { w: 0, ua: 0, n: 0 }); e.w += wa; e.ua += ua; e.n++;
  }
  console.log(o.name.padEnd(20), Object.entries(m).map(([k, e]) => `${k}:${e.n}t/${e.w.toFixed(2)}m2/ρ${(e.ua / e.w).toExponential(1)}`).join('  '));
});
