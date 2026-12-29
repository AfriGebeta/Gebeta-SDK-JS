import type { AttributeName, Material, Part, TextureSlot } from './gltf';

/** Attributes are at the same place in every program, so one vertex array serves them all. */
export const LOCATIONS: Record<AttributeName, number> = {
  POSITION: 0,
  NORMAL: 1,
  TEXCOORD_0: 2,
  TEXCOORD_1: 3,
  COLOR_0: 4,
};

export const SLOTS: TextureSlot[] = ['color', 'metalRough', 'normal', 'occlusion', 'emissive'];

/** What a part needs from the shader. Parts that need the same share a program. */
export function featuresOf({ geometry, material }: Part, hasImage: (slot: TextureSlot) => boolean) {
  const features = SLOTS.filter(hasImage).map(
    slot => `${defineOf(slot)} v_uv${material.textures[slot]!.uv}`
  );
  if (!geometry.attributes.NORMAL) features.push('FLAT');
  if (material.unlit) features.push('UNLIT');
  if (material.doubleSided) features.push('DOUBLE_SIDED');
  if (material.alphaMode !== 'BLEND') features.push('OPAQUE');
  if (material.alphaMode === 'MASK') features.push('CUTOUT');
  return features;
}

const defineOf = (slot: TextureSlot) =>
  ({
    color: 'COLOR_MAP',
    metalRough: 'METAL_ROUGH_MAP',
    normal: 'NORMAL_MAP',
    occlusion: 'OCCLUSION_MAP',
    emissive: 'EMISSIVE_MAP',
  })[slot];

export const vertexShader = `#version 300 es
layout(location = ${LOCATIONS.POSITION}) in vec3 a_position;
layout(location = ${LOCATIONS.NORMAL}) in vec3 a_normal;
layout(location = ${LOCATIONS.TEXCOORD_0}) in vec2 a_uv0;
layout(location = ${LOCATIONS.TEXCOORD_1}) in vec2 a_uv1;
layout(location = ${LOCATIONS.COLOR_0}) in vec4 a_color;
uniform mat4 u_matrix; // to the screen
uniform mat4 u_model; // to meters around the layer's origin
uniform mat3 u_normalMatrix;
out vec3 v_position;
out vec3 v_normal;
out vec2 v_uv0, v_uv1;
out vec4 v_color;
void main() {
  gl_Position = u_matrix * vec4(a_position, 1.0);
  v_position = (u_model * vec4(a_position, 1.0)).xyz;
  v_normal = normalize(u_normalMatrix * a_normal);
  v_uv0 = a_uv0;
  v_uv1 = a_uv1;
  v_color = a_color;
}`;

/**
 * Physically based metal and roughness, as glTF defines it: a sun, light from the sky and the
 * ground, and reflections of the sky (`sky.ts`). The formulas are the common ones: GGX highlights
 * with Smith shadowing and Schlick's Fresnel term, Karis' fit for how much of the surroundings a
 * surface reflects, and Fdez-Agüera's for light that bounces between its bumps, which keeps rough
 * metal from turning dark.
 */
export const fragmentShader = (features: string[]) => `#version 300 es
precision highp float;
precision highp sampler2D;
${features.map(feature => `#define ${feature}`).join('\n')}
in vec3 v_position;
in vec3 v_normal;
in vec2 v_uv0, v_uv1;
in vec4 v_color;
uniform vec3 u_eye;
uniform bool u_linear; // for a picture that is converted later
uniform vec4 u_color;
uniform float u_metalness, u_roughness, u_alphaCutoff, u_normalScale, u_occlusionStrength;
uniform vec3 u_emissive;
uniform vec3 u_sunDirection, u_sunColor;
uniform vec3 u_skyLight, u_groundLight;
uniform vec3 u_zenith, u_horizon, u_ground; // of the sky that surfaces reflect
uniform sampler2D u_sky;
uniform sampler2D u_colorMap, u_metalRoughMap, u_normalMap, u_occlusionMap, u_emissiveMap;
uniform mat3 u_colorUv, u_metalRoughUv, u_normalUv, u_occlusionUv, u_emissiveUv;
out vec4 fragColor;

const float PI = 3.141592653589793;

vec2 place(mat3 matrix, vec2 uv) { return (matrix * vec3(uv, 1.0)).xy; }

/** The sky as a surface of this roughness sees it in a direction this steep */
vec3 skyAt(float y, float roughness) {
  vec2 size = vec2(textureSize(u_sky, 0));
  vec2 at = (vec2(0.5 + 0.5 * y, roughness) * (size - 1.0) + 0.5) / size;
  vec2 part = textureLod(u_sky, at, 0.0).rg;
  return u_horizon + (u_zenith - u_horizon) * part.x + (u_ground - u_horizon) * part.y;
}

/** The highlight of the sun */
vec3 highlight(vec3 normal, vec3 view, vec3 light, vec3 reflectance, float roughness) {
  float a2 = pow(roughness, 4.0);
  vec3 middle = normalize(light + view);
  float nl = clamp(dot(normal, light), 0.0, 1.0);
  float nv = clamp(dot(normal, view), 0.0, 1.0);
  float nh = clamp(dot(normal, middle), 0.0, 1.0);
  float vh = clamp(dot(view, middle), 0.0, 1.0);
  float fresnel = exp2((-5.55473 * vh - 6.98316) * vh);
  float shadowing = 0.5 / max(
    nl * sqrt(a2 + (1.0 - a2) * nv * nv) + nv * sqrt(a2 + (1.0 - a2) * nl * nl), 1e-6);
  float spread = nh * nh * (a2 - 1.0) + 1.0;
  return (reflectance * (1.0 - fresnel) + fresnel) * shadowing * a2 / (PI * spread * spread);
}

vec3 surfaceNormal() {
#ifdef FLAT
  return normalize(cross(dFdx(v_position), dFdy(v_position)));
#else
  vec3 normal = normalize(v_normal);
  #ifdef DOUBLE_SIDED
  if (!gl_FrontFacing) normal = -normal;
  #endif
  return normal;
#endif
}

#ifdef NORMAL_MAP
/** Bend the normal by the map, along the directions in which the texture runs over the surface. */
vec3 bend(vec3 normal) {
  vec2 uv = place(u_normalUv, NORMAL_MAP);
  vec3 bent = texture(u_normalMap, uv).xyz * 2.0 - 1.0;
  vec3 dx = cross(normal, dFdx(v_position)), dy = cross(dFdy(v_position), normal);
  vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 tangent = dy * ux.x + dx * uy.x;
  vec3 bitangent = -(dy * ux.y + dx * uy.y);
  float size = max(dot(tangent, tangent), dot(bitangent, bitangent));
  float scale = size == 0.0 ? 0.0 : u_normalScale * inversesqrt(size);
  #if defined(DOUBLE_SIDED) && !defined(FLAT)
  if (!gl_FrontFacing) scale = -scale;
  #endif
  return normalize((tangent * bent.x + bitangent * bent.y) * scale + normal * bent.z);
}
#endif

vec3 lit(vec3 color) {
  float metalness = u_metalness;
  float roughness = u_roughness;
#ifdef METAL_ROUGH_MAP
  vec4 metalRough = texture(u_metalRoughMap, place(u_metalRoughUv, METAL_ROUGH_MAP));
  metalness *= metalRough.b;
  roughness *= metalRough.g;
#endif
  vec3 normal = surfaceNormal();
  // Where the surface curves within a pixel, a sharp highlight would sparkle.
  vec3 turn = max(abs(dFdx(normal)), abs(dFdy(normal)));
  roughness = min(1.0, max(roughness, 0.0525) + max(max(turn.x, turn.y), turn.z));
#ifdef NORMAL_MAP
  normal = bend(normal);
#endif
  vec3 view = normalize(u_eye - v_position);
  float nv = clamp(dot(normal, view), 0.0, 1.0);
  vec3 diffuse = color * (1.0 - metalness);
  vec3 reflectance = mix(vec3(0.04), color, metalness);

  vec3 sun = clamp(dot(normal, u_sunDirection), 0.0, 1.0) * u_sunColor;
  vec3 direct = sun * (diffuse / PI + highlight(normal, view, u_sunDirection, reflectance, roughness));

  vec4 r = roughness * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  vec2 fit = vec2(-1.04, 1.04) * a + r.zw;
  vec3 once = reflectance * fit.x + fit.y;
  float rest = 1.0 - fit.x - fit.y;
  vec3 average = reflectance + (1.0 - reflectance) / 21.0;
  vec3 again = once * average / (1.0 - rest * average) * rest;

  vec3 total = once + again;
  vec3 around = skyAt(normal.y, 1.0);
  vec3 ambient = mix(u_groundLight, u_skyLight, 0.5 * normal.y + 0.5) / PI;
  vec3 scattered = diffuse * (ambient + around * (1.0 - max(max(total.r, total.g), total.b)));

  vec3 mirrored = normalize(mix(reflect(-view, normal), normal, roughness * roughness));
  vec3 reflected = skyAt(mirrored.y, roughness) * once + around * again;
#ifdef OCCLUSION_MAP
  float open = 1.0 + u_occlusionStrength
    * (texture(u_occlusionMap, place(u_occlusionUv, OCCLUSION_MAP)).r - 1.0);
  scattered *= open;
  reflected *= clamp(pow(nv + open, exp2(-16.0 * roughness - 1.0)) - 1.0 + open, 0.0, 1.0);
#endif

  vec3 glow = u_emissive;
#ifdef EMISSIVE_MAP
  glow *= texture(u_emissiveMap, place(u_emissiveUv, EMISSIVE_MAP)).rgb;
#endif
  return direct + scattered + reflected + glow;
}

void main() {
  vec4 color = u_color * v_color;
#ifdef COLOR_MAP
  color *= texture(u_colorMap, place(u_colorUv, COLOR_MAP));
#endif
#ifdef CUTOUT
  if (color.a < u_alphaCutoff) discard;
#endif
#ifdef OPAQUE
  color.a = 1.0;
#endif
#ifndef UNLIT
  color.rgb = lit(color.rgb);
#endif
  if (!u_linear) {
    vec3 c = clamp(color.rgb, 0.0, 1.0);
    color.rgb = mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
  fragColor = color;
}`;

/** Glass and metal glow at night like lit floors behind a curtain wall. */
export const glows = ({ unlit, metalness }: Material) => !unlit && metalness >= 0.3;
