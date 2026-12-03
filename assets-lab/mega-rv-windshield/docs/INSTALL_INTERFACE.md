# ASSET_002 install interface (PROVISIONAL — not verified against any ASSET_001)

* Units metres. Plane frame: **X = vehicle left (+)**, Y = up along the glass plane, Z = outward glass normal. `L` = +X, `R` = −X.
* `MegaRV_Windshield_Root` origin = centre of the opening on the outer reference plane. With `applyTilt:true` (default) the root carries a −12° rotation about X (top leans rearward; vehicle faces +Z). Pass `applyTilt:false` when ASSET_001's `WindshieldMount` already includes the tilt.
* To install: copy `WindshieldMount` world matrix to the root (position + orientation), parent the root to the vehicle.
* Opening the shell must provide (OpeningSpec): rounded rectangle 2.400 × 1.200 m, corner radius 0.110 m, plane tilt 12°, outward bow 0.030 m (X) + 0.008 m (Y) at centre (edge z = 0 at the straight edge midpoints), frame lip 10 mm proud of the opening plane (+0.019…0.0205 m).
* Glass panes: 1.18 m each (L: x 0.02…1.20, R mirrored), 7 mm thick, centred on the bowed mid-surface. Divider cap ±23.5 mm, stem ±19.2 mm.
* Required anchors (owned, ASSET_002): WindshieldGlassMount_L/R, WindshieldCenterDividerMount, WindshieldSealMount_L/R, WindshieldDamageOrigin, WindshieldCleaningOrigin.
* Read-only provisional references expected from ASSET_001 (placeholders flagged `provisional`): WindshieldMount, WiperMount_L/R, MirrorMount_L/R.
* Damage states `Clean|Dirty|Scratched|Cracked|Broken`, dirt 0..1, quality `desktop|mobile` — controlled via the set* functions; the future vehicle damage system should call them.
* Budgets: LOD0 ≤1200 / LOD1 ≤600 / LOD2 ≤200 triangles (new geometry only), 7 meshes, desktop ≤12 / mobile ≤8 draw calls in an isolated render.
* Pending integration tests PI-01…PI-10 are listed in the manifest.
