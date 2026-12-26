import * as THREE from 'three';
import { MATERIAL_KINDS, weaveClayShader } from './clay-shader.js';

const recipes = {
  Clay: { sway: 0.1 },
  Bread: { sway: 0.12, sheen: 0.25, sheenRoughness: 0.6, sheenColor: '#ffd9a0' },
  Sponge: { sway: 0.4, sheen: 0.35, sheenRoughness: 0.8, sheenColor: '#ffe3a1' },
  Glass: {
    sway: 0, transmission: 1, ior: 1.5, thickness: 0.7,
    attenuationColor: '#a5dccf', attenuationDistance: 4, envMapIntensity: 1.9,
  },
  Wood: { sway: 0, clearcoat: 0.18, clearcoatRoughness: 0.42 },
  Water: {
    sway: 0.75, transmission: 1, ior: 1.33, thickness: 1.7,
    attenuationColor: '#58bfdc', attenuationDistance: 1.7, envMapIntensity: 1.5,
  },
  Cloud: { sway: 0.3, transparent: true, envMapIntensity: 0.9 },
  Jelly: {
    sway: 1, transmission: 0.82, ior: 1.38, thickness: 1.6,
    attenuationColor: '#ff2f6d', attenuationDistance: 1.05, clearcoat: 1, clearcoatRoughness: 0.05,
  },
};

// Every material shares one set of uniforms, so switching never loses state.
export function createClayMaterials(glazeTexture) {
  const uniforms = {
    uTime: { value: 0 },
    uDry: { value: 0 },
    uSoft: { value: 0 },
    uWet: { value: 1 },
    uGloss: { value: 0 },
    uSway: { value: new THREE.Vector3() },
    uUp: { value: new THREE.Vector3(0, 1, 0) },
    uGlaze: { value: glazeTexture },
  };
  const materials = Object.fromEntries(
    MATERIAL_KINDS.map((name, kind) => {
      const { sway, ...recipe } = recipes[name];
      const material = new THREE.MeshPhysicalMaterial({
        clearcoat: 0.001,
        clearcoatRoughness: 0.09,
        ...recipe,
      });
      material.userData.sway = sway;
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        weaveClayShader(shader, THREE.ShaderChunk, kind);
      };
      material.customProgramCacheKey = () => `clay-${name}`;
      return [name, material];
    }),
  );
  return { uniforms, materials };
}
