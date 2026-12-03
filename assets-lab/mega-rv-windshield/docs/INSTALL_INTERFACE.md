# ASSET_002 install interface (PROVISIONAL — not verified against any ASSET_001)

* Units metres. Plane frame: **X = vehicle left (+)**, Y = up along the glass plane, Z = outward glass normal. `L` = +X, `R` = −X.
* `MegaRV_Windshield_Root` origin = centre of the opening on the outer reference plane. With `applyTilt:true` (default) the root carries a −22° rotation about X (`spec.tiltDeg`; top leans rearward; vehicle faces +Z). Pass `applyTilt:false` when ASSET_001's `WindshieldMount` already includes the tilt.
* To install: copy `WindshieldMount` world matrix to the root (position + orientation), parent the root to the vehicle.
* Opening the shell must provide (OpeningSpec): rounded **trapezoid** (spec `OPENING_PROVISIONAL_V2`): bottom width 2.400 m, top width 2.120 m, plane height 0.960 m, corner radii 0.140 m (top) / 0.080 m (bottom) / 0.040 m (at the divider), plane tilt 22°, outward bow 0.030 m (X) + 0.008 m (Y) at centre (edge z = 0 at the straight edge midpoints), frame lip 8 mm proud of the opening plane (+0.0165…0.0205 m), frame sleeve 0.14 m deep (runs horizontally, vehicle -Z) behind the glass plane (outer wall 14 mm outside the glass edge).
* Glass panes: each is a rounded quad (L: x from 0.02 to about 1.19 m at the widest, R mirrored), 7 mm thick, centred on the bowed mid-surface. Divider cap ±23.5 mm, stem ±19.2 mm.
* Required anchors (owned, ASSET_002): WindshieldGlassMount_L/R, WindshieldCenterDividerMount, WindshieldSealMount_L/R, WindshieldDamageOrigin, WindshieldCleaningOrigin.
* Read-only provisional references expected from ASSET_001 (placeholders flagged `provisional`): WindshieldMount, WiperMount_L/R, MirrorMount_L/R.
* Damage states `Clean|Dirty|Scratched|Cracked|Broken`, dirt 0..1, quality `desktop|mobile` — controlled via the set* functions; the future vehicle damage system should call them.
* Budgets: LOD0 ≤1200 / LOD1 ≤600 / LOD2 ≤200 triangles (new geometry only), 7 meshes, desktop ≤12 / mobile ≤8 draw calls in an isolated render.
* Pending integration tests PI-01…PI-10 are listed in the manifest.

* **ASSET_001 conflict record:** ASSET_001 has not been delivered or accepted, so the ±2 mm assembly tolerance is verified only against the provisional OpeningSpec (fit error 0.0001 mm). If the accepted ASSET_001 opening differs from `OPENING_PROVISIONAL_V2`, the difference must be recorded in `docs/DESIGN_DECISIONS.md` and resolved by changing the OpeningSpec parameters of ASSET_002 only; the accepted body asset is never modified from here.
