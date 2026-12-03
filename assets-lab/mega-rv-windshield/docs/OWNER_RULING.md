# Owner ruling — reference thumbnails govern (recorded 2026-12-03)

Source: the owner's message in the ASSET_002 session: "選擇方案二（Match the thumbnail）".

1. The reference image's appearance, geometry, proportions and visual consistency are the primary basis. The numeric text spec (2.40 x 1.20 m, 12 deg) may be corrected.
2. Required corrections: trapezoid outline, top-edge width, aspect ratio, side tilt angle.
3. Required additions: orthographic side/front/top renders and multi-angle render acceptance (renders/round_N/x_ortho_*.png plus the 20 required shots).
4. Assembly error vs ASSET_001 must stay within +-2 mm. ASSET_001 is not available; the conflict is recorded in docs/INSTALL_INTERFACE.md and docs/DESIGN_DECISIONS.md. The accepted body asset is never modified.
5. Dimension spec, asset manifest and design-decision log are updated (spec.ts, manifest, docs).
6. An independent Supervisor Agent re-compares real renders against the reference.
7. No lowering of acceptance standards, no defect waivers, no score inflation, no change of the scoring mechanism. This ruling changes the model's *target dimensions*; it is not a waiver of any gate.
8. Iterate (defects -> model fix -> re-render -> independent review) until every acceptance condition is met; commit and push to the current branch.

Note for the supervisor: gates that quote the old numeric brief (G_WIDTH_HEIGHT 2.4 x 1.2, G_TILT 12 +-2 deg, 1.18 m panes, corner radius 0.08-0.14) described the superseded text spec. The supervisor must restate them from the reference thumbnails in a written amendment; the developer does not edit the supervisor baseline.
