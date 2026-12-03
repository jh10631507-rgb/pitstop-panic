import * as THREE from 'three';
/**
 * Fallback reflection environment for scenes that have no scene.environment.
 * The desktop (transmission) glass should always be rendered with an environment map; in the SwiftShader/ANGLE
 * sandbox a stock three.js transmission mesh raises GL_INVALID_FRAMEBUFFER_OPERATION (1286) on the first frame without one.
 * Caller owns (and must dispose) the returned texture.
 */
export function createWindshieldFallbackEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 12), new THREE.MeshBasicMaterial({ color: 0x9fc3e6, side: THREE.BackSide }));
  const sun = new THREE.Mesh(new THREE.SphereGeometry(2, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff0d0).multiplyScalar(5) })); sun.position.set(8, 12, 10);
  s.add(sky, sun);
  const pm = new THREE.PMREMGenerator(renderer); const tex = pm.fromScene(s, 0.02).texture; pm.dispose();
  sky.geometry.dispose(); (sky.material as THREE.Material).dispose(); sun.geometry.dispose(); (sun.material as THREE.Material).dispose();
  return tex;
}
