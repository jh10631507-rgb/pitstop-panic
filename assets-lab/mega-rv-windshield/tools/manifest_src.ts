import * as W from '../src/index.ts';
import * as THREE from 'three';
const r = W.createMegaRVWindshield({ seed: 1337, textures: false });
const st = W.getState(r), spec = st.spec;
const nodes: string[] = []; r.traverse(o => { if (o.name) nodes.push(o.name); });
const mats = [st.materials.glassDesktop, st.materials.glassMobile, st.materials.rubber, st.materials.metal, st.materials.trim].map(m => ({ name: m.name, type: m.type, color: '#' + (m as THREE.MeshStandardMaterial).color.getHexString() }));
const anchors = (r.getObjectByName('MountPoints')!.children).map(o => ({ ...o.userData, worldQuaternionNote: 'local to MegaRV_Windshield_Root (plane frame); root already carries the spec tilt (22 deg) when applyTilt=true' }));
console.log(JSON.stringify({ spec, nodes, mats, anchors, tris: { lod0: W.getWindshieldTriangles(r, 'LOD0'), lod1: W.getWindshieldTriangles(r, 'LOD1'), lod2: W.getWindshieldTriangles(r, 'LOD2') }, hash: W.geometryHash(r), lodDistances: W.LOD_DISTANCES, assetVersion: W.ASSET_VERSION }));
