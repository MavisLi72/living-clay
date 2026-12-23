// The drop of water that wakes up dry clay.
import * as THREE from 'three';

export function createDroplet() {
  const outline = [];
  for (let i = 0; i <= 40; i++) {
    const t = (i / 40) * Math.PI;
    const taper = Math.sin(t) * Math.sin(t / 2) ** 1.35;
    outline.push(new THREE.Vector2(Math.max(0.0001, taper * 0.235), Math.cos(t) * 0.3));
  }
  const drop = new THREE.Mesh(
    new THREE.LatheGeometry(outline.reverse(), 56),
    new THREE.MeshPhysicalMaterial({
      color: '#8fdcf2', roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.03,
      transparent: true, opacity: 0.86, envMapIntensity: 1.7, emissive: '#1c86a8', emissiveIntensity: 0.25,
    }),
  );
  drop.castShadow = true;
  drop.visible = false;
  drop.userData.prop = true;
  return drop;
}
