import { createMegaRVBody } from '/home/user/pitstop-panic/src/assets/vehicles/mega-rv/body/index.ts';
import { runGeometryChecks } from '/home/user/pitstop-panic/src/assets/vehicles/mega-rv/body/geometryChecks.ts';
const a = createMegaRVBody();
const t0=Date.now();
const r = runGeometryChecks(a.body);
console.log('ms', Date.now()-t0);
console.log(JSON.stringify(r,null,1));
