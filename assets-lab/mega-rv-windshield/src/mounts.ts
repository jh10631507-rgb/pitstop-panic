import * as THREE from 'three';
import { OpeningSpec, bow } from './spec.ts';

export interface AnchorRecord {
  id: string; name: string; asset: 'ASSET_002' | 'ASSET_001';
  provisional: boolean; readOnlyReference: boolean;
  position: [number, number, number]; quaternion: [number, number, number, number]; scale: [number, number, number];
  orientation: [number, number, number]; // primary install direction (plane frame)
  envelope: { shape: 'box'; size: [number, number, number] };
}
const ASSET = 'ASSET_002';

/** Anchor positions in the plane frame (before root tilt). Provisional for ASSET_001 references. */
export function anchorTable(s: OpeningSpec): AnchorRecord[] {
  const hw = s.width / 2, hh = s.height / 2, nz: [number, number, number] = [0, 0, 1];
  const mk = (name: string, p: [number, number, number], orient: [number, number, number], env: [number, number, number], owned: boolean, q?: [number, number, number, number]): AnchorRecord => ({
    id: `${owned ? ASSET : 'ASSET_001'}:${name}`, name, asset: owned ? 'ASSET_002' : 'ASSET_001', provisional: !owned, readOnlyReference: !owned,
    position: p, quaternion: q ?? [0, 0, 0, 1], scale: [1, 1, 1], orientation: orient, envelope: { shape: 'box', size: env },
  });
  const cx = (hw + s.dividerGap / 2) / 2;
  const b = (x: number, y: number) => bow(s, x, y);
  return [
    mk('WindshieldGlassMount_L', [cx, 0, b(cx, 0)], nz, [hw - s.dividerGap / 2, s.height, 0.02], true),
    mk('WindshieldGlassMount_R', [-cx, 0, b(-cx, 0)], nz, [hw - s.dividerGap / 2, s.height, 0.02], true),
    mk('WindshieldCenterDividerMount', [0, 0, b(0, 0)], [0, 1, 0], [0.05, s.height, 0.03], true),
    mk('WindshieldSealMount_L', [cx, hh, b(cx, hh)], [0, -1, 0], [hw - s.dividerGap / 2, 0.04, 0.03], true),
    mk('WindshieldSealMount_R', [-cx, hh, b(-cx, hh)], [0, -1, 0], [hw - s.dividerGap / 2, 0.04, 0.03], true),
    mk('WindshieldDamageOrigin', [0.62, 0.08, b(0.62, 0.08)], nz, [0.2, 0.2, 0.05], true),
    mk('WindshieldCleaningOrigin', [0, -hh + 0.04, b(0, -hh + 0.04)], [0, 1, 0], [0.3, 0.1, 0.05], true),
    // --- read-only provisional references from ASSET_001 (interface placeholders) ---
    mk('WindshieldMount', [0, 0, 0], nz, [s.width + 0.05, s.height + 0.05, 0.1], false),
    mk('WiperMount_L', [0.55, -hh + 0.02, b(0.55, -hh + 0.02) + 0.02], [0, 1, 0], [0.08, 0.08, 0.08], false),
    mk('WiperMount_R', [-0.55, -hh + 0.02, b(-0.55, -hh + 0.02) + 0.02], [0, 1, 0], [0.08, 0.08, 0.08], false),
    mk('MirrorMount_L', [hw + 0.05, 0.1, 0.03], [1, 0, 0], [0.12, 0.12, 0.12], false),
    mk('MirrorMount_R', [-hw - 0.05, 0.1, 0.03], [-1, 0, 0], [0.12, 0.12, 0.12], false),
  ];
}
export function createWindshieldMountPoints(s: OpeningSpec): THREE.Group {
  const g = new THREE.Group(); g.name = 'MountPoints';
  for (const a of anchorTable(s)) {
    const o = new THREE.Object3D(); o.name = a.name;
    o.position.fromArray(a.position); o.quaternion.fromArray(a.quaternion); o.scale.fromArray(a.scale);
    o.userData = { ...a };
    g.add(o);
  }
  return g;
}
