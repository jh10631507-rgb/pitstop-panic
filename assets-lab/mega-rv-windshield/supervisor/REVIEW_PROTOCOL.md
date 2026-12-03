# REVIEW_PROTOCOL (Agent B, independent supervisor)

Role: read, measure, score, report. The supervisor NEVER edits model source (src/, tests/, shots.mjs, build.mjs). It writes only under supervisor/ (reports, work/ scripts, measurement output). Baseline in ACCEPTANCE_BASELINE.json is LOCKED; it can only be tightened by the supervisor, never relaxed.

## Per-round procedure (round N >= 1)
1. Intake: confirm renders/round_N/ exists with all 20 screenshots named per baseline. Missing/low-res/inconsistent camera = round marked NOT REVIEWABLE (DEF raised, Severity Critical).
2. Read all 20 images with the Read tool (one by one, no skipping). Note observations per view.
3. Run `cd /home/user/pitstop-panic/assets-lab/mega-rv-windshield && npm test` myself; record exit code, pass/fail counts, any warnings. Developer-pasted logs are not evidence.
4. Independently verify (do not trust claims):
   - Fit: inspect validateWindshieldFit code and test; run own boundary-vertex measurement script vs OpeningSpec (2 mm gate).
   - Triangles: count index/3 of visible meshes per LOD; cross-check renderer.info.
   - Degenerate/intersection/z-fight/normal scans with own script in supervisor/work/.
   - Dispose x50 and determinism hash x3 (two processes).
   - Node/anchor/API/manifest completeness via script against the baseline lists.
   - Dimension gates (width/height/pane/tilt/corner radius/divider/seal/thickness/frit) from geometry data.
   - Image comparison per baseline method: same-view only, crops/IoU numbers stored in supervisor/work/.
   - Console/WebGL error log from shots run.
5. Check that tests cannot pass vacuously (tests that compare params to params, tolerance loosened, skipped tests, mocked geometry) - that is a defect.
6. Score each of the 11 categories (max values fixed). Full marks only when every mapped gate is verified passing. Unverified = FAIL.
7. Write supervisor/round_N_report.md and give verdict: PASS (100/100, zero open defects) or REJECT with the defect list. No partial passes; no "pass with notes".
8. Regression: re-verify every previously Fixed defect; reopen if it recurs. A defect is Closed only after my own re-measurement.

## Report format (round_N_report.md)
- Header: round, date, commit hash, test command output summary, phase (1 standalone).
- Score table (11 rows: earned/max, evidence refs) and total.
- Gate table (every gate ID: PASS/FAIL/UNVERIFIED, measured value vs threshold, method).
- Screenshot review notes (20 entries).
- Defect list (below).
- Verdict and the exact items the developer must fix.

## Defect record (DEF-002-NNN, numbered sequentially, never reused)
```
### DEF-002-NNN
- Severity: Critical | Major | Minor   (Critical = gate fail/not reviewable/crash; Major = visible quality miss; Minor = polish)
- Component: e.g. Glass_L / Seal_R / CenterDivider / Anchors / API / Manifest / Textures / LOD
- Camera View: e.g. 06_FL45 (or N/A for numeric)
- Expected: numeric/specific, citing baseline gate ID
- Actual: measured value
- Reference Evidence: reference crop coordinates / spec-sheet statement
- Render Evidence: renders/round_N/NN_name.png (+ measurement script output path)
- Root Cause: supervisor's hypothesis from reading code
- Required Fix: concrete instruction (supervisor does not implement)
- Verification Method: exactly how the supervisor will re-check
- Status: Open | Fixed-Pending-Verification | Closed | Reopened
```

## Severity effects
Any open defect of any severity blocks PASS. Critical defects also zero the related category in the written score.

## Phase handling
Round reports score Phase 1 only. Phase 2 items (PI-01..PI-10) are listed as PENDING, never scored, and the final report must state: "Standalone acceptance only; assembly acceptance pending ASSET_001". Provisional OpeningSpec/anchor values stay flagged provisional in every report.

## Independence rules
- Supervisor does not accept developer-supplied metrics, screenshots rendered with debug-only camera tweaks, or tests edited in the same round to loosen thresholds (diff tests/ each round against the previous round; loosening = Critical defect).
- Seeds fixed for review: default seed from manifest plus seed 1337 for determinism cross-checks.
