// Developer-side silhouette projector (own copy of the supervisor approach, used only for tuning). Env: SPEC (json overrides), CAMS (json name->[x,y,z,fov]).
import * as THREE from 'three';
import * as W from '../src/index.ts';
const spec = { ...W.DEFAULT_OPENING, ...JSON.parse(process.env.SPEC ?? '{}') };
const C = new THREE.Vector3(0, 2, 0);
const cams: Record<string, number[]> = JSON.parse(process.env.CAMS!);
const root = W.createMegaRVWindshield({ seed: 1337, textures: false, spec }); root.position.copy(C); root.updateMatrixWorld(true);
const L0 = (root.userData.windshield as any).meshes.LOD0 as THREE.Mesh[];
const out: any = {};
for (const [k, [x, y, z, fov]] of Object.entries(cams)) {
  const cam = new THREE.PerspectiveCamera(fov, 16 / 9, 0.02, 800); cam.position.set(C.x + x, C.y + y, C.z + z); cam.up.set(0, 1, 0); cam.lookAt(C); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
  const polys: number[][] = [];
  for (const m of L0) { if (m.name.includes('InnerFrame')) continue; const p = m.geometry.attributes.position, ix = m.geometry.index!.array;
    const P = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).project(cam);
    for (let t = 0; t < ix.length; t += 3) { const a = P(ix[t]), b = P(ix[t + 1]), c = P(ix[t + 2]); polys.push([a.x, a.y, b.x, b.y, c.x, c.y]); } }
  out[k] = polys;
}
console.log(JSON.stringify(out));
