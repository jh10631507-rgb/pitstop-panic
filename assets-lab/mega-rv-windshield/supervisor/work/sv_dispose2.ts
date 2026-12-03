import * as THREE from 'three';
import * as W from '../../src/index.ts';
const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180;
const r = new THREE.WebGLRenderer({ canvas }); const sc = new THREE.Scene(); const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 100); cam.position.set(0, 0, 3.2);
const pm = new THREE.PMREMGenerator(r); const es = new THREE.Scene(); es.add(new THREE.Mesh(new THREE.SphereGeometry(5, 16, 8), new THREE.MeshBasicMaterial({ color: 0x88aacc, side: THREE.BackSide }))); sc.environment = pm.fromScene(es).texture; pm.dispose();
const snap = () => ({ g: r.info.memory.geometries, t: r.info.memory.textures, p: r.info.programs!.length });
const cycle = (i: number) => { const root = W.createMegaRVWindshield({ seed: i }); sc.add(root); r.render(sc, cam); W.setWindshieldQualityLevel(root, 'mobile'); r.render(sc, cam); W.disposeMegaRVWindshield(root); r.render(sc, cam); };
cycle(0); cycle(1); const warm = snap(); const hist: any[] = [];
for (let i = 0; i < 100; i++) { cycle(i + 2); if (i % 25 === 24) hist.push(snap()); }
(window as any).__sv = { warm, hist, final: snap() };
