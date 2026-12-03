// Supervisor: project LOD0 triangles through the developer's own camera presets (viewer/main.ts) for same-view silhouette comparison.
import * as THREE from 'three';
import * as W from '../../src/index.ts';
const C = new THREE.Vector3(0, 2, 0), d = 3.3;
const V = (x: number, y: number, z: number) => C.clone().add(new THREE.Vector3(x, y, z));
const views: Record<string, [THREE.Vector3, number]> = {
  front: [V(0, 0, d), 35], ofront: [V(0, 0, 60), 2.9], FL45: [V(4.596, -1.0, 3.857), 35], FR45: [V(-2.893, 0, 3.447), 35], side: [V(d, 0, 0), 35], oside: [V(60, 0, 0), 2.9],
};
const root = W.createMegaRVWindshield({ seed: 1337, textures: false }); root.position.copy(C); root.updateMatrixWorld(true);
const L0 = (root.userData.windshield as any).meshes.LOD0 as THREE.Mesh[];
const out: any = {};
for (const [k, [pos, fov]] of Object.entries(views)) {
  const cam = new THREE.PerspectiveCamera(fov, 16 / 9, 0.02, 800); cam.position.copy(pos); cam.up.set(0, 1, 0); cam.lookAt(C); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
  const polys: number[][] = []; const ring: number[][] = [];
  for (const m of L0) { if (m.name.includes('InnerFrame')) continue; const p = m.geometry.attributes.position, ix = m.geometry.index!.array;
    const P = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).project(cam);
    for (let t = 0; t < ix.length; t += 3) { const zl = (i: number) => p.getZ(i); const a = P(ix[t]), b = P(ix[t + 1]), c = P(ix[t + 2]); const q = [a.x, a.y, b.x, b.y, c.x, c.y]; polys.push(q); if (Math.min(zl(ix[t]), zl(ix[t + 1]), zl(ix[t + 2])) > -0.012) ring.push(q); } }
  out[k] = polys; out[k + '_ring'] = ring;
}
console.log(JSON.stringify(out));
