import * as THREE from 'three';
import { Quality, WindshieldTextures } from './textures.ts';
import { OpeningSpec } from './spec.ts';

export interface WindshieldMaterials {
  glassDesktop: THREE.MeshPhysicalMaterial;
  glassMobile: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  glassFor(q: Quality): THREE.Material;
  dispose(): void;
}
export const COLORS = { glass: 0x9fb8c9, rubber: 0x3f423f, metal: 0xa5a7a0, trim: 0x373a38, body: 0xe3d6b9 };


/** Analytic (resolution independent) black frit band + dotted-free fade. uv spans the whole 2.4 x 1.2 m windshield. */
function fritGlsl(s: OpeningSpec): string {
  const f = (n: number) => n.toFixed(6);
  return `
  float wsSd( vec2 p, vec2 h, float r ) { vec2 q = abs( p ) - ( h - r ); return length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - r; }
  float wsFritMask( vec2 uv ) {
    vec2 p = vec2( ( uv.x - 0.5 ) * ${f(s.width)}, ( uv.y - 0.5 ) * ${f(s.height)} );
    float sd = p.x >= 0.0 ? 1.0 : -1.0;
    float g = ${f(s.dividerGap / 2)}, hw = ${f(s.width / 2)};
    float cx = sd * ( g + hw ) * 0.5; float hx = ( hw - g ) * 0.5;
    float lx = ( p.x - cx ) * sd;
    float r = lx > 0.0 ? ${f(s.cornerRadius)} : ${f(s.innerCornerRadius)};
    float inside = -wsSd( vec2( p.x - cx, p.y ), vec2( hx, ${f(s.height / 2)} ), r );
    return 1.0 - smoothstep( ${f(s.fritWidth)}, ${f(s.fritWidth + 0.014)}, inside );
  }`;
}
const EDGE_TEST = '( vMapUv.x < 0.03 && vMapUv.y > 0.96 )';
function patchCommon(sh: { fragmentShader: string }, s: OpeningSpec) {
  sh.fragmentShader = sh.fragmentShader
    .replace('void main() {', `${fritGlsl(s)}
void main() {`)
    .replace('#include <map_fragment>', `#include <map_fragment>
      float wsEdge = ${EDGE_TEST} ? 1.0 : 0.0;
      float wsF = wsEdge > 0.5 ? 0.0 : wsFritMask( vMapUv );
      diffuseColor.rgb *= ( 1.0 - wsF );`);
}

/** Mobile alpha-blend glass: opacity base 0.32 + frit mask (alphaMap.R) + Fresnel boost + alphaMap.G holes. */
function patchMobile(m: THREE.MeshStandardMaterial, spec: OpeningSpec) {
  m.onBeforeCompile = sh => {
    patchCommon(sh, spec);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <alphamap_fragment>', `
        vec4 wsAm = texture2D( alphaMap, vAlphaMapUv );
        float wsHole = wsAm.g;
        float wsFrit = max( wsF, wsEdge * 0.6 );
        diffuseColor.a = mix( diffuseColor.a * wsHole, 1.0, wsFrit * wsHole );`)
      .replace('#include <opaque_fragment>', `
        float wsFres = pow( 1.0 - clamp( abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 0.0, 1.0 ), 3.0 );
        diffuseColor.a = clamp( diffuseColor.a + wsFres * 0.55 * wsHole * ( 1.0 - wsFrit ), 0.0, 1.0 );
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'ws-mobile-glass-v1';
}

const defined = <T extends object>(o: T): T => { for (const k of Object.keys(o)) if ((o as any)[k] === undefined) delete (o as any)[k]; return o; };
export function createWindshieldMaterials(tex: WindshieldTextures | null, spec: OpeningSpec): WindshieldMaterials {
  const glassDesktop = new THREE.MeshPhysicalMaterial(defined({
    name: 'WindshieldGlass_Desktop', color: COLORS.glass, metalness: 0, roughness: 0.34, roughnessMap: tex?.glassRough,
    map: tex?.glassMap, alphaMap: tex?.glassAlpha, alphaTest: 0.5, transmission: 0.94, ior: 1.5, thickness: 0.007,
    attenuationColor: new THREE.Color(0xdfeaf0), attenuationDistance: 0.8, specularIntensity: 1, envMapIntensity: 1.25,
    clearcoat: 0, side: THREE.FrontSide,
  }));
  const glassMobile = new THREE.MeshStandardMaterial(defined({
    name: 'WindshieldGlass_Mobile', color: COLORS.glass, metalness: 0.0, roughness: 0.5, roughnessMap: tex?.glassRough,
    map: tex?.glassMap, alphaMap: tex?.glassAlpha, transparent: true, opacity: 0.32, depthWrite: false, envMapIntensity: 1.6, side: THREE.FrontSide,
  }));
  patchMobile(glassMobile, spec);
  glassDesktop.onBeforeCompile = sh => patchCommon(sh, spec);
  glassDesktop.customProgramCacheKey = () => 'ws-desktop-glass-v1';
  const rubber = new THREE.MeshStandardMaterial(defined({ name: 'WindshieldRubber', color: COLORS.rubber, roughness: 0.78, metalness: 0, map: tex?.detailMap, emissive: new THREE.Color(0xb59d72), emissiveMap: tex?.rubberGlow, emissiveIntensity: tex ? 0.22 : 0, envMapIntensity: 0.5 }));
  const metal = new THREE.MeshStandardMaterial(defined({ name: 'WindshieldMetalPaint', color: COLORS.metal, roughness: 0.55, metalness: 0.45, map: tex?.detailMap, envMapIntensity: 0.9 }));
  const trim = new THREE.MeshStandardMaterial(defined({ name: 'WindshieldInnerTrim', color: COLORS.trim, roughness: 0.75, metalness: 0.05, map: tex?.detailMap }));
  glassDesktop.userData.assetOwned = glassMobile.userData.assetOwned = rubber.userData.assetOwned = metal.userData.assetOwned = trim.userData.assetOwned = true;
  return {
    glassDesktop, glassMobile, rubber, metal, trim,
    glassFor: q => (q === 'desktop' ? glassDesktop : glassMobile),
    dispose() { for (const m of [glassDesktop, glassMobile, rubber, metal, trim]) m.dispose(); },
  };
}
