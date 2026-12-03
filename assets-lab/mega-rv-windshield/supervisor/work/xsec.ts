import * as THREE from 'three';
import * as W from '../../src/index.ts';
const root = W.createMegaRVWindshield({ seed: 1337, textures: false });
const L = (root.userData.windshield as any).meshes.LOD0 as THREE.Mesh[]; const out: any = {};
for (const nm of ['WindshieldRubberSeal_L', 'WindshieldOuterFrame', 'WindshieldCenterDivider', 'WindshieldGlass_L']) {
  const m = L.find(q => q.name === nm)!; const p = m.geometry.attributes.position, ix = m.geometry.index!.array; const pts: [number, number][] = [];
  for (let t = 0; t < ix.length; t += 3) for (let e = 0; e < 3; e++) { const a = new THREE.Vector3().fromBufferAttribute(p, ix[t + e]), b = new THREE.Vector3().fromBufferAttribute(p, ix[t + (e + 1) % 3]); if ((a.y - 0) * (b.y - 0) < 0 || a.y === 0) { const s = a.y === b.y ? 0 : (0 - a.y) / (b.y - a.y); const q = a.clone().lerp(b, a.y === 0 ? 0 : s); pts.push([q.x, q.z]); } }
  const side = pts.filter(q => q[0] > 0 && q[1] > -0.012); const xs = side.map(q => q[0] * 1000);
  const hi = pts.filter(q => q[0] > 0.6); out[nm] = { xRangeFront_mm: [Math.min(...xs).toFixed(2), Math.max(...xs).toFixed(2)], outerSide_x_mm: hi.length ? [Math.min(...hi.filter(q => q[1] > -0.012).map(q => q[0] * 1000)).toFixed(2), Math.max(...hi.map(q => q[0] * 1000)).toFixed(2)] : null };
}
console.log(JSON.stringify(out, null, 1)); console.log(JSON.stringify((W.getState(root) as any).spec.topWidth));
