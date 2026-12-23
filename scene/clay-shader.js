// Solid, procedural surfaces. Each material is a pair of functions over the
// clay's rest sphere: `relief` (height, in world units) and `surface` (colour,
// roughness, glow). Nothing is sampled from an image, so grain stays crisp at
// any size and has no seams, and pulling the clay stretches its grain with it.
export const MATERIAL_KINDS = ['Clay', 'Bread', 'Sponge', 'Glass', 'Wood', 'Water', 'Cloud', 'Jelly'];

const kinds = MATERIAL_KINDS.map((name, i) => `#define ${name.toUpperCase()} ${i}`).join('\n');

const noise = /* glsl */ `
uvec3 mixBits(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 cellHash(ivec3 cell) { return vec3(mixBits(uvec3(cell))) / 4294967295.0; }
float corner(ivec3 cell, vec3 offset) { return dot(cellHash(cell) * 2.0 - 1.0, offset); }
float noise(vec3 p) {
  vec3 base = floor(p);
  ivec3 i = ivec3(base);
  vec3 f = p - base;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(corner(i, f), corner(i + ivec3(1,0,0), f - vec3(1,0,0)), u.x),
        mix(corner(i + ivec3(0,1,0), f - vec3(0,1,0)), corner(i + ivec3(1,1,0), f - vec3(1,1,0)), u.x), u.y),
    mix(mix(corner(i + ivec3(0,0,1), f - vec3(0,0,1)), corner(i + ivec3(1,0,1), f - vec3(1,0,1)), u.x),
        mix(corner(i + ivec3(0,1,1), f - vec3(0,1,1)), corner(i + ivec3(1,1,1), f - vec3(1,1,1)), u.x), u.y),
    u.z);
}
// Distances to the nearest and second-nearest scattered point.
vec2 cells(vec3 p) {
  vec3 base = floor(p);
  vec3 f = p - base;
  vec2 d = vec2(9.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    ivec3 o = ivec3(x, y, z);
    vec3 r = vec3(o) + cellHash(ivec3(base) + o) - f;
    float s = dot(r, r);
    if (s < d.x) d = vec2(s, d.x); else if (s < d.y) d.y = s;
  }
  return sqrt(d);
}
// Detail finer than a pixel fades out instead of shimmering.
float footprint = 0.0;
float detail(vec3 p, float frequency) {
  float fade = 1.0 - smoothstep(0.25, 0.7, frequency * footprint);
  return fade > 0.0 ? noise(p * frequency) * fade : 0.0;
}
float fbm(vec3 p, float frequency) {
  return detail(p, frequency) + 0.5 * detail(p + 7.3, frequency * 2.03) + 0.25 * detail(p + 3.1, frequency * 4.1);
}
`;

const relief = /* glsl */ `
#if KIND == CLOUD
// Round puffs crowding against each other, with smaller ones on top.
float billow(vec3 p) {
  vec3 q = p + 0.07 * vec3(noise(p * 3.0), noise(p * 3.0 + 4.0), noise(p * 3.0 + 8.0));
  float large = cells(q * 1.75 + 2.0).x;
  float small = cells(q * 3.9 + 5.0).x;
  return 0.19 * (1.0 - large * large) + 0.06 * (1.0 - small * small) - 0.12;
}
#endif
#if KIND == WOOD
vec2 woodRings(vec3 p) {
  vec3 q = vec3(p.x + 0.35 * p.y, p.y, p.z + 0.55) * vec3(1.0, 0.16, 1.0);
  float bend = noise(q * 1.5 + 2.0) * 0.32 + noise(q * 4.0) * 0.06;
  float radius = length(q.xz) + bend;
  return vec2(radius * 8.5, noise(vec3(floor(radius * 8.5), 3.0, 1.0)));
}
#endif
#if KIND == BREAD || KIND == SPONGE
float pores(vec3 p, float frequency, float size) {
  float fade = 1.0 - smoothstep(0.3, 0.9, frequency * footprint);
  return fade > 0.0 ? (1.0 - smoothstep(size * 0.35, size, cells(p * frequency).x)) * fade : 0.0;
}
#endif
#if KIND == SPONGE
float holes(vec3 p) {
  vec3 q = p + 0.05 * vec3(noise(p * 6.0), noise(p * 6.0 + 4.0), noise(p * 6.0 + 8.0));
  return max(pores(q, 5.2, 0.5), max(0.8 * pores(q + 3.0, 10.5, 0.54), 0.55 * pores(q + 6.0, 22.0, 0.56)));
}
#endif
#if KIND == WATER
float ripple(vec3 p) {
  vec3 q = p + 0.12 * vec3(noise(p * 1.7 + uTime * 0.22), noise(p * 1.7 - uTime * 0.19 + 5.0), noise(p * 1.7 + 9.0));
  return noise(q * 2.4 + vec3(0.0, -uTime * 0.32, 0.0)) + 0.4 * noise(q * 5.1 + vec3(uTime * 0.28, 0.0, 0.0));
}
#endif
float crack(vec3 p) {
  vec3 q = p + 0.09 * vec3(noise(p * 5.0), noise(p * 5.0 + 4.0), noise(p * 5.0 + 8.0));
  vec2 d = cells(q * 2.3);
  float open = smoothstep(0.55, 1.0, uDry) * smoothstep(-0.25, 0.2, noise(p * 1.4 + 11.0) + uDry * 0.35 - 0.2);
  return (1.0 - smoothstep(0.012, 0.05, d.y - d.x)) * open;
}

float relief(vec3 p) {
  float h = 0.0;
#if KIND == CLAY
  h = 0.014 * detail(p, 2.6) + 0.0075 * detail(p + 5.0, 6.5) + 0.0026 * detail(p, 21.0) + 0.0012 * detail(p, 62.0);
  // Fingerprints, pressed in here and there.
  vec3 q = p * 2.1;
  vec3 pad = floor(q);
  vec3 place = cellHash(ivec3(pad));
  float printed = (1.0 - smoothstep(0.08, 0.27, length(q - pad - 0.3 - 0.4 * place))) * step(0.45, place.x);
  float ridge = sin(length((q - pad - 0.5) * vec3(1.0, 0.72, 1.0) + 0.34 * place) * 88.0 + noise(p * 6.0) * 5.0);
  h += printed * (0.0011 * ridge * (1.0 - smoothstep(0.2, 0.55, 30.0 * footprint)) - 0.006);
#elif KIND == BREAD
  float crust = abs(noise(p * 3.2 + 1.0));
  h = 0.03 * smoothstep(0.0, 0.22, crust) + 0.012 * detail(p, 7.0) + 0.004 * detail(p, 26.0) + 0.002 * detail(p, 70.0);
  h -= 0.022 * pores(p, 7.5, 0.3) + 0.009 * pores(p + 2.0, 19.0, 0.34);
#elif KIND == SPONGE
  h = -0.075 * holes(p) + 0.004 * detail(p, 34.0) + 0.003 * detail(p, 80.0);
#elif KIND == GLASS
  h = 0.012 * noise(p * 1.7) + 0.003 * noise(p * 4.4);
#elif KIND == WOOD
  vec2 ring = woodRings(p);
  float late = smoothstep(0.35, 0.92, fract(ring.x)) * (1.0 - smoothstep(0.94, 1.0, fract(ring.x)));
  h = 0.0045 * late + 0.0032 * detail(p * vec3(1.0, 0.055, 1.0), 46.0) + 0.0016 * detail(p * vec3(1.0, 0.05, 1.0), 110.0);
#elif KIND == WATER
  h = 0.05 * ripple(p);
#elif KIND == CLOUD
  h = billow(p) + 0.02 * detail(p, 6.0) + 0.008 * detail(p, 14.0) + 0.003 * detail(p, 33.0);
#elif KIND == JELLY
  h = 0.008 * noise(p * 2.2);
#endif
  if (uDry > 0.55) h -= 0.028 * crack(p);
  return h;
}
`;

const surface = /* glsl */ `
float speck(vec3 p, float frequency, float amount) {
  return smoothstep(amount, amount + 0.12, detail(p, frequency));
}
void surface(vec3 p, inout vec3 color, inout float rough, inout vec3 glow) {
#if KIND == CLAY
  color = mix(vec3(0.392, 0.291, 0.213), vec3(0.545, 0.243, 0.128), uSoft);
  color *= 1.0 + 0.2 * fbm(p, 2.2) + 0.16 * detail(p, 17.0);
  color = mix(color, color * 0.5, 0.65 * speck(p, 58.0, 0.33));
  color = mix(color, color * 1.45 + 0.03, 0.5 * speck(p + 9.0, 47.0, 0.36));
  rough = mix(0.86, 0.5, uSoft * uWet) + 0.1 * detail(p, 9.0);
#elif KIND == BREAD
  float baked = 0.52 + 0.75 * fbm(p, 1.9) + 0.18 * p.y + 0.35 * detail(p, 9.0);
  float split = 1.0 - smoothstep(0.0, 0.13, abs(noise(p * 3.2 + 1.0)));
  color = mix(vec3(0.80, 0.50, 0.21), vec3(0.56, 0.235, 0.055), smoothstep(0.25, 0.7, baked));
  color = mix(color, vec3(0.24, 0.075, 0.02), smoothstep(0.7, 1.15, baked));
  color = mix(color, vec3(0.86, 0.66, 0.38), split * 0.75);
  color *= 1.0 - 0.45 * pores(p, 7.5, 0.3);
  float flour = smoothstep(0.1, 0.7, p.y + 0.5 * noise(p * 2.7) - 0.05) * smoothstep(-0.12, 0.3, detail(p, 31.0) + 0.6 * detail(p, 74.0) + 0.05);
  color = mix(color, vec3(0.92, 0.86, 0.74), flour * 0.62);
  rough = mix(0.62, 0.95, max(flour, split));
#elif KIND == SPONGE
  float hole = holes(p);
  color = vec3(0.89, 0.55, 0.115) * (1.0 + 0.25 * fbm(p, 2.4) + 0.2 * detail(p, 30.0));
  color = mix(color, vec3(0.30, 0.115, 0.012), hole * 0.86);
  rough = 0.96;
#elif KIND == GLASS
  color = vec3(0.97, 1.0, 0.99);
  rough = 0.02;
  vec2 seed = cells(p * 5.0);
  glow = vec3(0.8, 1.0, 0.95) * 0.35 * (1.0 - smoothstep(0.008, 0.022, abs(seed.x - 0.075)));
#elif KIND == WOOD
  vec2 ring = woodRings(p);
  float grown = fract(ring.x);
  float late = smoothstep(0.2, 0.92, grown) * (1.0 - smoothstep(0.93, 1.0, grown));
  float fibre = detail(p * vec3(1.0, 0.055, 1.0), 46.0) + 0.7 * detail(p * vec3(1.0, 0.05, 1.0), 110.0);
  color = mix(vec3(0.66, 0.375, 0.175), vec3(0.36, 0.145, 0.052), late * (0.62 + 0.5 * ring.y));
  color *= 1.0 + 0.34 * fibre + 0.22 * noise(p * vec3(2.0, 0.6, 2.0));
  color *= 1.0 - 0.5 * smoothstep(0.32, 0.5, detail(p * vec3(1.0, 0.03, 1.0) + 4.0, 84.0));
  rough = 0.46 + 0.16 * late - 0.1 * fibre;
#elif KIND == WATER
  color = vec3(0.80, 0.97, 1.0);
  rough = 0.035;
  // Light focused by the surface: two drifting webs, brightest where they cross.
  float web = pow(max(1.0 - abs(ripple(p * 0.9 + 3.0)) * 2.1, 0.0), 5.0);
  float web2 = pow(max(1.0 - abs(ripple(p * 1.15 - 6.0)) * 2.1, 0.0), 5.0);
  glow = vec3(0.62, 0.93, 1.0) * (0.10 * (web + web2) + 0.75 * web * web2);
#elif KIND == CLOUD
  color = mix(vec3(0.70, 0.76, 0.86), vec3(0.97, 0.97, 0.98), smoothstep(-0.05, 0.08, billow(p)));
  rough = 1.0;
  glow = vec3(0.19, 0.21, 0.25);
#elif KIND == JELLY
  color = vec3(1.0, 0.30, 0.52);
  rough = 0.07;
  vec2 bubble = cells(p * 4.2);
  glow = vec3(1.0, 0.62, 0.75) * 0.4 * (1.0 - smoothstep(0.012, 0.03, abs(bubble.x - 0.13)));
#endif
}
`;

const paint = /* glsl */ `
vec4 glazeAt(vec3 p) {
  vec4 g = textureCube(uGlaze, p);
  g.rgb /= max(g.a, 0.004);
  return vec4(g.rgb * g.rgb * (g.rgb * 0.305306 + 0.682171) + g.rgb * 0.012523, g.a);
}
vec3 bend(vec3 normal, vec2 slope, float side) {
  vec3 sx = dFdx(-vViewPosition);
  vec3 sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal);
  vec3 r2 = cross(normal, sx);
  float determinant = dot(sx, r1) * side;
  vec3 gradient = sign(determinant) * (slope.x * r1 + slope.y * r2);
  return normalize(abs(determinant) * normal - gradient);
}
`;

export function weaveClayShader(shader, chunks, kind) {
  const head = `#define KIND ${kind}\n${kinds}\nuniform float uTime;\nuniform float uDry;\n`;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
      ${head}
      attribute vec3 rest;
      varying vec3 vRest;
      uniform vec3 uSway;
      uniform vec3 uUp;
      ${noise}
      ${kind === MATERIAL_KINDS.indexOf('Cloud') ? relief : ''}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vRest = rest;
      float lift = dot(position, uUp);
      transformed += uSway * (0.5 + 0.5 * lift);
      transformed += normal * sin(lift * 4.5 - uTime * 11.0) * length(uSway) * 0.16;
      #if KIND == CLOUD
        transformed += normal * billow(rest);
      #endif`);

  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      ${head}
      varying vec3 vRest;
      uniform samplerCube uGlaze;
      uniform float uSoft;
      uniform float uWet;
      uniform float uGloss;
      ${noise}${relief}${surface}`)
    .replace('void main() {', `${paint}\nvoid main() {`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 solid = normalize(vRest);
      vec3 solidX = dFdx(vRest);
      vec3 solidY = dFdy(vRest);
      footprint = max(length(solidX), length(solidY));
      float clayRough = roughness;
      vec3 clayGlow = vec3(0.0);
      surface(solid, diffuseColor.rgb, clayRough, clayGlow);
      if (uDry > 0.0) {
        float powder = uDry * (0.5 + 0.35 * detail(solid, 12.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.52, 0.40), powder * 0.8);
        if (uDry > 0.55) diffuseColor.rgb *= 1.0 - 0.72 * crack(solid);
        clayRough = mix(clayRough, 0.95, uDry);
        clayGlow *= 1.0 - uDry;
      }
      vec4 glaze = glazeAt(solid);
      // Thin at the edge, pooled and deeper in the middle.
      float coat = smoothstep(0.04, 0.62, glaze.a);
      vec3 pooled = glaze.rgb * (1.06 - 0.24 * smoothstep(0.35, 1.0, glaze.a)) * (1.0 + 0.09 * detail(solid, 24.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, pooled, coat * 0.95);
      clayRough = mix(clayRough, mix(0.42, 0.2, uGloss), coat);
      clayGlow *= 1.0 - coat;`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(clayRough, 0.02, 1.0);')
    .replace('#include <normal_fragment_maps>', `
      float level = relief(solid);
      vec2 slope = vec2(relief(solid + solidX), relief(solid + solidY)) - level;
      // Measured across a wider step, so the rim is a smooth lip at any zoom.
      float reach = max(1.0, 0.026 / max(footprint, 1e-5));
      vec2 coatSlope = (vec2(glazeAt(solid + solidX * reach).a, glazeAt(solid + solidY * reach).a) - glaze.a) / reach;
      nonPerturbedNormal = bend(normal, coatSlope * 0.021 + slope * 0.35, faceDirection);
      normal = bend(normal, slope * (1.0 - 0.6 * coat) + coatSlope * 0.021, faceDirection);
      #if KIND == CLOUD
        float facing = dot(normalize(vViewPosition), normalize(vNormal));
        diffuseColor.a *= max(coat, smoothstep(0.02, 0.42, facing + 0.3 * fbm(solid, 5.0)));
      #endif
      #if KIND == GLASS || KIND == WATER
        float skim = 1.0 - abs(dot(normalize(vViewPosition), normal));
        clayGlow += (KIND == GLASS ? vec3(0.10, 0.20, 0.17) : vec3(0.08, 0.24, 0.29)) * pow(skim, 2.4) * (1.0 - coat);
      #endif
      #if KIND == JELLY
        clayGlow += vec3(1.0, 0.16, 0.36) * 0.22 * pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 1.6) * (1.0 - coat);
      #endif`)
    .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += clayGlow;')
    .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      material.clearcoat = max(material.clearcoat, coat * mix(0.35, 1.0, uGloss));`)
    .replace('#include <transmission_fragment>', chunks.transmission_fragment.replace(
      'material.transmission = transmission;',
      'material.transmission = transmission * (1.0 - coat) * (1.0 - 0.75 * uDry);',
    ));
}
