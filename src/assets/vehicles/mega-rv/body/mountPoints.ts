import * as THREE from 'three';
import { MOUNT_SPECS, type MountSpec } from '../VehicleMountPoints.ts';

export function createBodyMountPoints(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'MountPoints';
  for (const s of MOUNT_SPECS) {
    const o = new THREE.Object3D();
    o.name = s.name;
    o.position.set(...s.position);
    o.quaternion.set(...s.quaternion);
    o.scale.set(...s.scale);
    o.userData = {
      mountId: s.id,
      installDirection: s.installDirection,
      asset: s.asset,
      envelope: s.envelope,
      group: s.group,
      required: s.required,
    } satisfies Record<string, unknown>;
    g.add(o);
  }
  return g;
}

/** 錨點除錯：每個錨點一組小座標軸＋安裝包絡線框。 */
export function createMountDebug(): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  group.name = 'MountPointHelpers';
  const colors: Record<MountSpec['group'], number> = { front: 0xff5a4f, body: 0x4fb0ff, chassis: 0xffc84f, rear: 0xb04fff, roof: 0x4fff9a };
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  for (const s of MOUNT_SPECS) {
    const mat = new THREE.LineBasicMaterial({ color: colors[s.group], depthTest: false, transparent: true, opacity: 0.9 });
    mats.push(mat);
    const o = new THREE.Group();
    o.name = `helper_${s.name}`;
    o.position.set(...s.position);
    o.quaternion.set(...s.quaternion);
    const arrow = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0.35), new THREE.Vector3(0.05, 0, 0.28), new THREE.Vector3(0, 0, 0.35), new THREE.Vector3(-0.05, 0, 0.28), new THREE.Vector3(0, 0, 0.35)]);
    geos.push(arrow);
    const l = new THREE.Line(arrow, mat);
    l.renderOrder = 10;
    o.add(l);
    const bx = new THREE.BoxGeometry(Math.max(0.03, s.envelope.size[0]), Math.max(0.03, s.envelope.size[1]), Math.max(0.02, s.envelope.size[2]));
    const eg = new THREE.EdgesGeometry(bx);
    bx.dispose();
    geos.push(eg);
    const env = new THREE.LineSegments(eg, mat);
    env.position.set(...s.envelope.offset);
    env.renderOrder = 9;
    o.add(env);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: colors[s.group], depthTest: false }));
    geos.push(dot.geometry);
    mats.push(dot.material as THREE.Material);
    dot.renderOrder = 11;
    o.add(dot);
    group.add(o);
  }
  group.visible = false;
  return {
    group,
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
