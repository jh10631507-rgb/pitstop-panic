import * as THREE from 'three';
import { makeRng } from '../src/rng.ts';

export interface World { group: THREE.Group; setNight(n: boolean): void; envDay: THREE.Texture; envNight: THREE.Texture; dispose(): void }

function skyMaterial(night: boolean) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(night ? 0x0a1636 : 0x3f7fc4) }, mid: { value: new THREE.Color(night ? 0x1d3260 : 0x9cc7e8) }, bot: { value: new THREE.Color(night ? 0x2a3550 : 0xf2d9b0) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h>0.0 ? mix(mid, top, pow(h,0.6)) : mix(mid, bot, pow(-h,0.5)); gl_FragColor = vec4(c,1.0); }',
  });
}
function envScene(night: boolean): THREE.Scene {
  const s = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMaterial(night)); s.add(sky);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(night ? 2.2 : 3.5, 16, 8), new THREE.MeshBasicMaterial({ color: night ? 0xcfd8ff : 0xfff2d0 }));
  orb.material.color.multiplyScalar(night ? 2 : 6); orb.position.set(night ? -20 : 25, night ? 30 : 28, night ? 38 : 30); s.add(orb);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: night ? 0x0b0e12 : 0x6b6a58 })); ground.position.y = -3; s.add(ground);
  // soft window-like light panels so the glass shows readable reflections
  for (let i = 0; i < 3; i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(18, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(night ? 0x223355 : 0xffffff).multiplyScalar(night ? 1 : 1.6), side: THREE.DoubleSide })); p.position.set((i - 1) * 24, 18, 36); p.lookAt(0, 0, 0); s.add(p); }
  return s;
}
function roadTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 1024; const g = c.getContext('2d')!;
  g.fillStyle = '#4b4b4f'; g.fillRect(0, 0, 256, 1024);
  const r = makeRng(7); for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${90 + r() * 40},${90 + r() * 40},${90 + r() * 40},0.35)`; g.fillRect(r() * 256, r() * 1024, 2, 2); }
  g.fillStyle = '#e8e2c8'; g.fillRect(6, 0, 6, 1024); g.fillRect(244, 0, 6, 1024);
  g.fillStyle = '#e9c94a'; for (let y = 0; y < 1024; y += 128) g.fillRect(124, y, 8, 64);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
export function createWorld(renderer: THREE.WebGLRenderer): World {
  const group = new THREE.Group(); group.name = 'ViewerWorld';
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T) => { owned.push(x); return x; };
  const skyMat = own(skyMaterial(false)); const sky = new THREE.Mesh(own(new THREE.SphereGeometry(400, 32, 16)), skyMat); sky.renderOrder = -10; group.add(sky);
  const rt = roadTexture(); own(rt); rt.repeat.set(1, 60);
  const road = new THREE.Mesh(own(new THREE.PlaneGeometry(9, 600).rotateX(-Math.PI / 2)), own(new THREE.MeshStandardMaterial({ map: rt, roughness: 0.9 }))); road.position.set(0, 0, 250); group.add(road);
  const roadB = road.clone(); roadB.position.z = -250; group.add(roadB);
  const grass = new THREE.MeshStandardMaterial({ color: 0x7d8f4a, roughness: 1 }); own(grass);
  const ground = new THREE.Mesh(own(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2)), grass); ground.position.y = -0.02; group.add(ground);
  const rnd = makeRng(2024);
  const rock = own(new THREE.MeshStandardMaterial({ color: 0xc2703c, roughness: 1, flatShading: true }));
  const pine = own(new THREE.MeshStandardMaterial({ color: 0x2f5d34, roughness: 1, flatShading: true }));
  const trunk = own(new THREE.MeshStandardMaterial({ color: 0x5a3d26, roughness: 1 }));
  const coneG = own(new THREE.ConeGeometry(1, 1, 7)), cylG = own(new THREE.CylinderGeometry(0.15, 0.2, 1, 6));
  for (let i = 0; i < 70; i++) {
    const a = rnd() * Math.PI * 2, d = 140 + rnd() * 220, x = Math.cos(a) * d, z = Math.sin(a) * d;
    const h = 18 + rnd() * 40, r = h * 0.55; if (Math.abs(x) < r + 25 && z > -60) continue; // keep the road corridor clear
    const m = new THREE.Mesh(coneG, rock); m.scale.set(r, h, r); m.position.set(x, h / 2, z); group.add(m);
  }
  for (let i = 0; i < 160; i++) {
    const side = rnd() < 0.5 ? -1 : 1, x = side * (7 + rnd() * 40), z = -80 + rnd() * 330, s = 2.5 + rnd() * 3.5;
    const t = new THREE.Mesh(coneG, pine); t.scale.set(s * 0.6, s, s * 0.6); t.position.set(x, s * 0.5 + 0.5, z);
    const k = new THREE.Mesh(cylG, trunk); k.scale.y = 1.2; k.position.set(x, 0.6, z); group.add(t, k);
  }
  // road signs / posts for distance cues
  const postG = own(new THREE.BoxGeometry(0.15, 2.4, 0.15)), postM = own(new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.6 }));
  const lampM = own(new THREE.MeshBasicMaterial({ color: 0xffe6a0 })); lampM.color.multiplyScalar(0)
  const lamps: THREE.Mesh[] = [];
  for (let z = 6; z < 300; z += 18) for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(postG, postM); p.position.set(sx * 5.3, 1.2, z); group.add(p);
    const l = new THREE.Mesh(own(new THREE.SphereGeometry(0.16, 8, 6)), lampM); l.position.set(sx * 5.3, 2.5, z); group.add(l); lamps.push(l);
  }
  // a distant truck-like box for object-recognition check
  const box = new THREE.Mesh(own(new THREE.BoxGeometry(2.4, 2.8, 8)), own(new THREE.MeshStandardMaterial({ color: 0xb23a2f, roughness: 0.7 }))); box.position.set(-2.1, 1.4, 70); group.add(box);
  const sun = new THREE.DirectionalLight(0xfff0d8, 3.0); sun.position.set(25, 28, 30); group.add(sun);
  const hemi = new THREE.HemisphereLight(0xb7d4f0, 0x6b6a58, 0.7); group.add(hemi);
  const headlights: THREE.PointLight[] = [new THREE.PointLight(0xffe0a0, 0, 80, 1.5), new THREE.PointLight(0xffe0a0, 0, 80, 1.5)];
  headlights[0].position.set(-1.2, 1, 60); headlights[1].position.set(-3, 1, 63); headlights.forEach(h => group.add(h));
  const pm = new THREE.PMREMGenerator(renderer);
  const dayScene = envScene(false), nightScene = envScene(true);
  const envDay = pm.fromScene(dayScene, 0.02).texture, envNight = pm.fromScene(nightScene, 0.02).texture;
  for (const s of [dayScene, nightScene]) s.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
  pm.dispose();
  const fog = new THREE.Fog(0xcfe0ee, 80, 520);
  return {
    group, envDay, envNight,
    setNight(n: boolean) {
      const u = skyMat.uniforms;
      u.top.value.set(n ? 0x0a1636 : 0x3f7fc4); u.mid.value.set(n ? 0x1d3260 : 0x9cc7e8); u.bot.value.set(n ? 0x2a3550 : 0xf2d9b0);
      sun.color.set(n ? 0x8fa6ff : 0xfff0d8); sun.intensity = n ? 0.8 : 3.0; hemi.intensity = n ? 0.35 : 0.7; hemi.color.set(n ? 0x1a2a50 : 0xb7d4f0);
      grass.color.set(n ? 0x2a3820 : 0x7d8f4a); lampM.color.set(n ? 0xffe6a0 : 0x000000); if (n) lampM.color.multiplyScalar(3);
      headlights.forEach(h => (h.intensity = n ? 900 : 0)); fog.color.set(n ? 0x070b16 : 0xcfe0ee);
      (group.userData.scene as THREE.Scene | undefined) && ((group.userData.scene as THREE.Scene).fog = fog);
    },
    dispose() { owned.forEach(o => o.dispose()); envDay.dispose(); envNight.dispose(); },
  };
}
