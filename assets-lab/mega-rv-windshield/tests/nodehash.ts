import * as W from '../src/index.ts';
const r = W.createMegaRVWindshield({ seed: 1337, textures: false });
console.log(W.geometryHash(r));
