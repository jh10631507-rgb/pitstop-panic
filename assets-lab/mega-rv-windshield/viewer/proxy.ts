import * as THREE from 'three';
import { OpeningSpec, windowQuad, quadCorner } from '../src/spec.ts';

/** PROXY (test-only) cab-nose panel + dark cabin cavity around the windshield opening. NOT ASSET_001. */
export function createProxyShell(spec: OpeningSpec): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group(); group.name = 'PROXY_ShellStub_NOT_ASSET_001';
  const hh = spec.height / 2, W = 4.2, up = 1.2, down = 1.5, depth = 0.12;
  const sh = new THREE.Shape(); sh.moveTo(-W / 2, -hh - down); sh.lineTo(W / 2, -hh - down); sh.lineTo(W / 2, hh + up); sh.lineTo(-W / 2, hh + up); sh.closePath();
  const hole = new THREE.Path(), q = windowQuad(spec);
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < 4; i++) { const { c, r, a0, a1 } = quadCorner(q, i); for (let k = 0; k <= 12; k++) { const f = a0 + (a1 - a0) * k / 12; pts.push(new THREE.Vector2(c[0] + r * Math.cos(f), c[1] + r * Math.sin(f))); } }
  hole.setFromPoints(pts.reverse());
  sh.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 12 }); g.translate(0, 0, 0.0185 - depth);
  const cream = new THREE.MeshStandardMaterial({ color: 0xe3d6b9, roughness: 0.6, metalness: 0.05 });
  const panel = new THREE.Mesh(g, cream); panel.name = 'PROXY_NosePanel'; group.add(panel);
  const orange = new THREE.MeshStandardMaterial({ color: 0xd9741f, roughness: 0.6 });
  const stripeG = new THREE.BoxGeometry(W, 0.18, 0.004); const s1 = new THREE.Mesh(stripeG, orange); s1.position.set(0, -hh - 0.45, 0.0205); group.add(s1);
  const s2 = new THREE.Mesh(stripeG, orange); s2.position.set(0, -hh - 0.8, 0.0205); s2.scale.y = 0.55; group.add(s2);
  // cabin cavity (inside-out box) so the interior reads dark instead of showing the sky behind
  const cavG = new THREE.BoxGeometry(2.8, 2.0, 2.8), cavM = new THREE.MeshStandardMaterial({ color: 0x3a3430, roughness: 0.95, side: THREE.BackSide });
  const cavOpen = new THREE.MeshBasicMaterial({ visible: false });
  const cav = new THREE.Mesh(cavG, [cavM, cavM, cavM, cavM, cavOpen, cavM]); cav.position.set(0, -0.2, -1.5); group.add(cav);
  return { group, dispose() { g.dispose(); cream.dispose(); orange.dispose(); stripeG.dispose(); cavG.dispose(); cavM.dispose(); cavOpen.dispose(); } };
}
