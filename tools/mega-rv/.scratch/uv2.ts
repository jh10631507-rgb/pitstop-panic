import { createMegaRVBody } from '../../../src/assets/vehicles/mega-rv/body/index.ts';
import { uvStats } from '../../../src/assets/vehicles/mega-rv/body/geometryChecks.ts';
import { TILES } from '../../../src/assets/vehicles/mega-rv/body/atlas.ts';
for (const s of uvStats(createMegaRVBody().body, TILES)) console.log(s.part.padEnd(18), 'zero', s.zeroUv.tris, s.zeroUv.area.toFixed(2), 'aniso', (s.anisoShare*100).toFixed(0)+'%', s.zones.map((z) => `${z.zone}:${z.area.toFixed(1)}m2 bad${(z.badShare * 100).toFixed(1)}%`).join(' '));
