# Design decisions

## DD-001 (2026-12-03) Reference-matched opening, OPENING_PROVISIONAL_V2
Owner ruling: docs/OWNER_RULING.md. Measured from the reference thumbnails (supervisor masks, same-view comparison):

| Item | V1 (text brief) | V2 (reference) | Evidence |
|---|---|---|---|
| Outline | rounded rectangle | trapezoid, top 2.12 m / bottom 2.40 m (0.883; reference mask 0.87-0.89) | front mask |
| Plane height | 1.20 m | 0.96 m (front bbox aspect 2.576 vs reference 2.644, -2.6 %) | tools/sil_tune.py |
| Tilt | 12 deg | 22 deg (reference side edges lean 20.6-23.5 deg) | side mask edge slopes |
| Corner radii | 0.11 all | 0.14 top, 0.08 bottom, 0.04 at the divider | front mask |
| Frame | 8 mm lip | 8 mm lip + 0.18 m sleeve with chamfered back (reference side view is a thick slab, thickness about 0.2 of its length) | side mask |
| Camera presets | FL45 / FR45 tuned for V1 | FL45 yaw 50 / y -1.0 / 6.0 m; FR45 yaw 40 / y 0 / 4.5 m | tools/sil_tune.py search |

Same-view silhouette IoU (developer measurement, supervisor re-measures independently): front 0.96, FL45 0.85, FR45 0.85, side 0.78.

Preserved: glass thickness 7 mm, seal width 31 mm, divider cap/stem, frit 32 mm, LOD budgets (1164 / 596 / 200 triangles), anchors, damage states, dispose system.

## DD-002 Rounded-quad outline
All outlines (glass, seal, frame, trim, frit shader, textures, fit validator, proxy shell) derive from one exact convex rounded-quad definition in `src/spec.ts` (`windowQuad`, `paneQuad`, `quadSdf`, `quadInset`). The fit validator uses its exact signed distance.

## DD-003 ASSET_001 dependency
ASSET_001 is unavailable. The opening is PROVISIONAL; fit is verified against the provisional spec only (PI-01..PI-10 pending). Nothing in ASSET_001 was touched.
