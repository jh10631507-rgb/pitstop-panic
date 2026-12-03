import * as THREE from 'three';
import { Quality, WindshieldTextures } from './textures.ts';

export interface WindshieldMaterials {
  glassDesktop: THREE.MeshPhysicalMaterial;
  glassMobile: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  glassFor(q: Quality): THREE.Material;
  dispose(): void;
}
export const COLORS = { glass: 0x9fb8c9, rubber: 0x373a38, metal: 0xa5a7a0, trim: 0x373a38, body: 0xe3d6b9 };

/** Mobile alpha-blend glass: opacity base 0.32 + frit mask (alphaMap.R) + Fresnel boost + alphaMap.G holes. */
function patchMobile(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <alphamap_fragment>', `
        vec4 wsAm = texture2D( alphaMap, vAlphaMapUv );
        float wsHole = wsAm.g;
        float wsFrit = wsAm.r;
        diffuseColor.a = mix( diffuseColor.a * wsHole, 1.0, wsFrit * wsHole );`)
      .replace('#include <opaque_fragment>', `
        float wsFres = pow( 1.0 - clamp( abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 0.0, 1.0 ), 3.0 );
        diffuseColor.a = clamp( diffuseColor.a + wsFres * 0.55 * wsHole * ( 1.0 - wsFrit ), 0.0, 1.0 );
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'ws-mobile-glass-v1';
}

const defined = <T extends object>(o: T): T => { for (const k of Object.keys(o)) if ((o as any)[k] === undefined) delete (o as any)[k]; return o; };
export function createWindshieldMaterials(tex: WindshieldTextures | null): WindshieldMaterials {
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
  patchMobile(glassMobile);
  const rubber = new THREE.MeshStandardMaterial(defined({ name: 'WindshieldRubber', color: COLORS.rubber, roughness: 0.82, metalness: 0, map: tex?.detailMap, envMapIntensity: 0.5 }));
  const metal = new THREE.MeshStandardMaterial(defined({ name: 'WindshieldMetalPaint', color: COLORS.metal, roughness: 0.55, metalness: 0.45, map: tex?.detailMap, envMapIntensity: 0.9 }));
  const trim = new THREE.MeshStandardMaterial(defined({ name: 'WindshieldInnerTrim', color: COLORS.trim, roughness: 0.75, metalness: 0.05, map: tex?.detailMap }));
  glassDesktop.userData.assetOwned = glassMobile.userData.assetOwned = rubber.userData.assetOwned = metal.userData.assetOwned = trim.userData.assetOwned = true;
  return {
    glassDesktop, glassMobile, rubber, metal, trim,
    glassFor: q => (q === 'desktop' ? glassDesktop : glassMobile),
    dispose() { for (const m of [glassDesktop, glassMobile, rubber, metal, trim]) m.dispose(); },
  };
}
