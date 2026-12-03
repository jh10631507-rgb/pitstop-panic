// node tools/make_manifest.mjs  -> manifest/ASSET_002.manifest.json (requires prior `npm test` for reports/test_report.json)
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
await build({ entryPoints: ['tools/manifest_src.ts'], bundle: true, outfile: 'dist/manifest_src.mjs', format: 'esm', platform: 'node', logLevel: 'error' });
const m = JSON.parse(execFileSync('node', ['dist/manifest_src.mjs'], { encoding: 'utf8' }));
const rep = JSON.parse(readFileSync('reports/test_report.json', 'utf8'));
const sup = existsSync('supervisor/FINAL_STATUS.json') ? JSON.parse(readFileSync('supervisor/FINAL_STATUS.json', 'utf8')) : { supervisorScore: null, approvalStatus: 'NOT_APPROVED' };
const manifest = {
  assetId: 'ASSET_002', assetName: 'Mega-RV Front Windshield Assembly', version: m.assetVersion, seed: 1337, units: 'metre',
  coordinateFrame: 'plane frame: X=vehicle-left(+), Y=up along glass plane, Z=outward glass normal; root carries -12deg X rotation (applyTilt option)',
  pivot: 'centre of opening on the outer reference plane (z=0)', orientation: 'vehicle faces +Z; glass normal = (0, sin12, cos12) in vehicle frame',
  openingSpec: m.spec, openingSpecProvisional: true,
  dimensions: { width: m.spec.width, height: m.spec.height, paneWidth: (m.spec.width - m.spec.dividerGap) / 2, cornerRadius: m.spec.cornerRadius, bowX: m.spec.bowX, bowY: m.spec.bowY },
  tiltDegrees: m.spec.tiltDeg, glassThickness: m.spec.glassThickness, sealWidth: m.spec.sealWidth, dividerWidth: m.spec.dividerCapHalf * 2,
  triangles: { lod0: m.tris.lod0, lod1: m.tris.lod1, lod2: m.tris.lod2 }, drawCalls: rep.drawCalls,
  materials: m.mats, textures: { desktop: { glass: '512x256 x3 (map/roughness/alpha)', detail: '256x256' }, mobile: { glass: '256x128 x3', detail: '128x128' }, source: 'procedural CanvasTexture, seeded, no external files' },
  nodes: m.nodes, anchors: m.anchors, lodDistances: m.lodDistances, lodNodes: ['LOD/LOD0 (Glass, Seals, Frames hold LOD0 meshes)', 'LOD/LOD1', 'LOD/LOD2'],
  damageStates: ['Clean', 'Dirty', 'Scratched', 'Cracked', 'Broken'], qualityLevels: ['desktop', 'mobile'],
  geometryHash: m.hash, intentionalOverlaps: [], intentionalOverlapsNote: 'none: seal/frame/divider are separated by >=0.8 mm gaps; divider ends keep 0.8 mm gap to the frame wall',
  colliderProxies: [{ name: 'WindshieldColliderProxy', shape: 'thin box 2.4 x 1.2 x 0.03 m at z=+0.012 (plane frame)', note: 'ASSET_001 front collision should be reused in assembly (PI-07)' }],
  resourceOwnership: 'all geometries, 5 materials and 4 canvas textures are owned by the windshield root and released by disposeMegaRVWindshield(); the colour/roughness/alpha/detail textures are shared by L/R meshes; the scene environment map is NOT owned',
  proceduralSeed: 1337, license: 'Original procedural code for PITSTOP PANIC; no third-party assets or reference geometry copied',
  dependencies: [{ asset: 'ASSET_001', status: 'UNAVAILABLE - developed standalone against provisional OpeningSpec', required: 'Phase 2 assembly only' }],
  validationResults: Object.fromEntries(rep.results.map(x => [x.id, x.pass ? 'PASS' : 'FAIL'])),
  supervisorScore: sup.supervisorScore, approvalStatus: sup.approvalStatus,
  phases: { phase1StandaloneAcceptance: sup.approvalStatus, phase2AssemblyAcceptance: 'PENDING' },
  pendingIntegrationTests: ['PI-01 real opening cutout match (<=2 mm)', 'PI-02 mount interface vs shell anchors', 'PI-03 shell penetration/gap at 8 angles', 'PI-04 install before/after parity', 'PI-05 body lip colour/seam continuity', 'PI-06 wiper attach', 'PI-07 collider alignment', 'PI-08 combined budget with shell', 'PI-09 damage/cleaning hooks in game scene', 'PI-10 whole-vehicle LOD'],
};
writeFileSync('manifest/ASSET_002.manifest.json', JSON.stringify(manifest, null, 1));
console.log('manifest written; approval:', manifest.approvalStatus);
