import * as THREE from 'three';
import { createMegaRVBody } from '../../../src/assets/vehicles/mega-rv/body/index.ts';
import { TOTAL, TILES } from '../../../src/assets/vehicles/mega-rv/body/atlas.ts';
const name = process.argv[2] ?? 'RoofShell';
const a = createMegaRVBody();
a.body.traverse((o: any) => {
  if (!o.isMesh || o.name !== name) return;
  const g = o.geometry, p = g.attributes.position, uv = g.attributes.uv, ix = g.index;
  const H: Record<string, number> = {};
  const ex: Record<string, string> = {};
  for (let t = 0; t < ix.count; t += 3) {
    const i = [0, 1, 2].map((k) => ix.getX(t + k));
    const P = i.map((k) => new THREE.Vector3(p.getX(k), p.getY(k), p.getZ(k)));
    const U = i.map((k) => new THREE.Vector2(uv.getX(k), uv.getY(k)));
    const wa = new THREE.Vector3().subVectors(P[1], P[0]).cross(new THREE.Vector3().subVectors(P[2], P[0])).length() / 2;
    const ua = Math.abs((U[1].x - U[0].x) * (U[2].y - U[0].y) - (U[2].x - U[0].x) * (U[1].y - U[0].y)) / 2;
    const cu = (U[0].x + U[1].x + U[2].x) / 3, cv = (U[0].y + U[1].y + U[2].y) / 3;
    if (Object.values(TILES).some((r) => cu >= r[0] && cu <= r[2] && cv >= r[1] && cv <= r[3])) continue;
    if (wa < 1e-9) continue;
    const r = ua / wa * TOTAL * TOTAL;
    const b = r < 1e-6 ? '0' : r < 0.5 ? '<.5' : r < 0.85 ? '.5-.85' : r < 1.15 ? '~1' : r < 2 ? '1.15-2' : '>2';
    H[b] = (H[b] ?? 0) + wa;
    if (!ex[b]) ex[b] = P.map((q) => `(${q.x.toFixed(2)},${q.y.toFixed(2)},${q.z.toFixed(2)})`).join('');
  }
  for (const k of Object.keys(H)) console.log(k.padEnd(8), H[k].toFixed(2), ex[k]);
});
