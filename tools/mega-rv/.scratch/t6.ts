import { createMegaRVBody } from '/home/user/pitstop-panic/src/assets/vehicles/mega-rv/body/index.ts';
import { nonManifoldReport } from '/home/user/pitstop-panic/src/assets/vehicles/mega-rv/body/geometryChecks.ts';
const r = nonManifoldReport(createMegaRVBody().body);
console.log(r.total); for(const g of r.groups) console.log(g.count,g.sameSide,g.key,'\n   ',g.samples[0]);
console.log(r.unexpected.slice(0,10).join('\n'));
