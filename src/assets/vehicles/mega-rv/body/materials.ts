/**
 * 材質：單一共用 PBR 材質（圖集），支援半光澤烤漆；保留動態泥漿/損傷/維修疊層介面。
 * 動態疊層以第二張遮罩（與圖集同 UV；R=泥漿、G=損傷、B=維修）混合，預設全 0。
 */
import * as THREE from 'three';
import type { BodyTextures } from './textures.ts';

export interface DynamicLayers {
  /** 設定遮罩貼圖（與主圖集同 UV）；傳 null 恢復預設（全 0）。 */
  setMask(tex: THREE.Texture | null): void;
  setMud(amount: number, color?: THREE.ColorRepresentation): void;
  setDamage(amount: number): void;
  setRepair(amount: number, tint?: THREE.ColorRepresentation): void;
  readonly uniforms: {
    uDynMask: { value: THREE.Texture };
    uMudAmount: { value: number };
    uMudColor: { value: THREE.Color };
    uDamageAmount: { value: number };
    uRepairAmount: { value: number };
    uRepairTint: { value: THREE.Color };
  };
}

export interface BodyMaterials {
  atlas: THREE.MeshStandardMaterial;
  dynamic: DynamicLayers;
  list(): THREE.Material[];
  dispose(): void;
}

export function createBodyMaterials(tex: BodyTextures): BodyMaterials {
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
  blank.needsUpdate = true;
  blank.name = 'MegaRV_DynMask_Blank';
  const uniforms = {
    uDynMask: { value: blank as THREE.Texture },
    uMudAmount: { value: 0 },
    uMudColor: { value: new THREE.Color('#5a4630') },
    uDamageAmount: { value: 0 },
    uRepairAmount: { value: 0 },
    uRepairTint: { value: new THREE.Color('#7a8a6a') },
  };
  const mat = new THREE.MeshStandardMaterial({
    name: 'MegaRV_Body_Atlas',
    color: 0xffffff,
    map: tex.albedo,
    roughnessMap: tex.orm,
    metalnessMap: tex.orm,
    normalMap: tex.normal,
    normalScale: new THREE.Vector2(1, 1),
    roughness: 1,
    metalness: 1,
    side: THREE.FrontSide,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader =
      'uniform sampler2D uDynMask;\nuniform float uMudAmount;\nuniform vec3 uMudColor;\nuniform float uDamageAmount;\nuniform float uRepairAmount;\nuniform vec3 uRepairTint;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec3 dyn = texture2D( uDynMask, vMapUv ).rgb;
          diffuseColor.rgb = mix( diffuseColor.rgb, uMudColor, dyn.r * uMudAmount );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.05 ), dyn.g * uDamageAmount );
          diffuseColor.rgb = mix( diffuseColor.rgb, uRepairTint, dyn.b * uRepairAmount );
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'megarv-body-dyn-v1';
  const dynamic: DynamicLayers = {
    uniforms,
    setMask(t) {
      uniforms.uDynMask.value = t ?? blank;
    },
    setMud(a, c) {
      uniforms.uMudAmount.value = a;
      if (c !== undefined) uniforms.uMudColor.value.set(c);
    },
    setDamage(a) {
      uniforms.uDamageAmount.value = a;
    },
    setRepair(a, c) {
      uniforms.uRepairAmount.value = a;
      if (c !== undefined) uniforms.uRepairTint.value.set(c);
    },
  };
  return {
    atlas: mat,
    dynamic,
    list: () => [mat],
    dispose() {
      mat.dispose();
      blank.dispose();
    },
  };
}
