import * as THREE from 'three';
import * as W from '../src/index.ts';
const C = new THREE.Vector3(0, 2, 0);
const root = W.createMegaRVWindshield({ seed: 1337, textures: false }); root.position.copy(C); root.updateMatrixWorld(true);
const L0 = (root.userData.windshield as any).meshes.LOD0 as THREE.Mesh[];
const out: Record<string, number[][]> = {};
for (const side of [1, -1]) for (const yaw of [30, 35, 40, 45, 50, 55, 60]) for (const dy of [-0.9, -0.6, -0.3, 0, 0.3]) for (const dist of [2.4, 3.3, 4.5, 6]) {
  const a = yaw * Math.PI / 180, pos = C.clone().add(new THREE.Vector3(side * Math.sin(a) * dist, dy, Math.cos(a) * dist));
  const cam = new THREE.PerspectiveCamera(35, 16 / 9, 0.02, 800); cam.position.copy(pos); cam.up.set(0, 1, 0); cam.lookAt(C); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
  const polys: number[][] = [];
  for (const m of L0) { if (m.name.includes('InnerFrame')) continue; const p = m.geometry.attributes.position, ix = m.geometry.index!.array;
    const P = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).project(cam);
    for (let t = 0; t < ix.length; t += 3) { const a1 = P(ix[t]), b = P(ix[t + 1]), c = P(ix[t + 2]); polys.push([a1.x, a1.y, b.x, b.y, c.x, c.y]); } }
  out[`${side}|${yaw}|${dy}|${dist}`] = polys;
}
console.log(JSON.stringify(out));
