import * as THREE from 'three';
import { addHaze } from './sky.ts';
import { FINISHES } from './shapes.ts';
import type { Weather } from './sky.ts';

/*
 * The look of all surfaces: freshly lacquered tin toys and tightly pumped air cushions. A thick clear
 * coat reflects the sky and big soft lamps, and a bright rim separates every shape from its background.
 */

/** Light that comes from everywhere. Shared, so that a weather can change it for all materials. */
const ambience = {
  /** Grazes the edges */
  rimColor: { value: new THREE.Color() },
  lightFromAbove: { value: new THREE.Color() },
  lightFromAround: { value: new THREE.Color() },
  lightFromBelow: { value: new THREE.Color() },
  /** 1, or 0 on devices that need all their time for more important things. */
  grainStrength: { value: 1 },
};

/** From now on, no surface has a grain. Without a new shader, so nothing stutters. */
export function removeGrain(): void {
  ambience.grainStrength.value = 0;
}

/** `flash` from 0 to 1 is lightning that brightens everything. */
export function setAmbience(weather: Weather, flash = 0): void {
  const mix = (first: string, second: string, share: number, strength: number): THREE.Color =>
    new THREE.Color(first).lerp(new THREE.Color(second), share).multiplyScalar(strength * (1 + flash * 1.8));
  ambience.rimColor.value = mix(weather.cloudLight, weather.middle, 0.45, 1);
  ambience.lightFromAbove.value = mix(weather.middle, weather.cloudLight, 0.6, 0.46 * weather.ambience);
  ambience.lightFromAround.value = mix(weather.cloudShade, weather.cloudLight, 0.8, 0.4 * weather.ambience);
  ambience.lightFromBelow.value = mix(weather.cloudGlow, weather.cloudLight, 0.35, 0.36 * weather.ambience);
}

/**
 * The lamps in the reflections are only there for bright spots on the lacquer. Even light therefore does
 * not come from the reflections but from three colors, otherwise the lamps would wash out all shadows.
 */
const EVEN_LIGHT = THREE.ShaderChunk.lights_fragment_maps.replace('getIBLIrradiance( geometryNormal )', 'getEvenLight( geometryNormal )');
const EVEN_LIGHT_FUNCTION = `
  uniform vec3 rimColor;
  uniform vec3 lightFromAbove;
  uniform vec3 lightFromAround;
  uniform vec3 lightFromBelow;
  vec3 getEvenLight(vec3 normal) {
    float height = dot(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    vec3 light = height > 0.0 ? mix(lightFromAround, lightFromAbove, height) : mix(lightFromAround, lightFromBelow, -height);
    return light * PI;
  }`;

/**
 * What a surface is made of can be seen from close by: woven cloth, grained leather, brushed metal and
 * blades of grass. Its roughness tells which one it is. Everything fades out before it could flicker.
 */
const isFinish = (finish: keyof typeof FINISHES): string => `abs(vFinish.x - ${FINISHES[finish][0].toFixed(3)}) < 0.012`;
const GRAIN_FUNCTIONS = `
  uniform float grainStrength;
  varying vec3 vGrainPlace;
  varying vec3 vGrainNormal;
  float hashCell(vec3 cell) {
    vec3 place = fract(cell * 0.1031);
    place += dot(place, place.zyx + 31.32);
    return fract((place.x + place.y) * place.z);
  }
  float getNoise(vec3 place) {
    vec3 cell = floor(place);
    vec3 share = fract(place);
    share = share * share * (3.0 - 2.0 * share);
    return mix(
      mix(mix(hashCell(cell), hashCell(cell + vec3(1, 0, 0)), share.x), mix(hashCell(cell + vec3(0, 1, 0)), hashCell(cell + vec3(1, 1, 0)), share.x), share.y),
      mix(mix(hashCell(cell + vec3(0, 0, 1)), hashCell(cell + vec3(1, 0, 1)), share.x), mix(hashCell(cell + vec3(0, 1, 1)), hashCell(cell + vec3(1, 1, 1)), share.x), share.y),
      share.z);
  }
  /** How much brighter or darker the grain makes a surface */
  float getGrain() {
    float reach = length(fwidth(vGrainPlace));
    if (${isFinish('grass')}) {
      float blades = getNoise(vec3(vGrainPlace.x * 17.0, vGrainPlace.y * 3.0, vGrainPlace.z * 17.0)) - 0.5;
      float patches = getNoise(vGrainPlace * 0.9) - 0.5;
      return blades * 0.5 * smoothstep(0.1, 0.02, reach) + patches * 0.22;
    }
    if (${isFinish('cloth')}) {
      vec3 side = abs(vGrainNormal);
      vec2 thread = (side.y > side.x && side.y > side.z ? vGrainPlace.xz : side.x > side.z ? vGrainPlace.zy : vGrainPlace.xy) * 150.0;
      return sin(thread.x) * sin(thread.y) * 0.14 * smoothstep(0.02, 0.006, reach);
    }
    if (${isFinish('leather')}) return (getNoise(vGrainPlace * 42.0) - 0.5) * 0.26 * smoothstep(0.03, 0.008, reach) + (getNoise(vGrainPlace * 3.0) - 0.5) * 0.12;
    if (${isFinish('metal')}) return (getNoise(vec3(vGrainPlace.x * 9.0, vGrainPlace.y * 110.0, vGrainPlace.z * 9.0)) - 0.5) * 0.24 * smoothstep(0.02, 0.005, reach);
    return 0.0;
  }`;

/**
 * `isPainted` materials read the color and the finish of every vertex, see `paint` in shapes.ts. One
 * material is enough for a whole island with soft cloth, glossy signs and metal lamps then.
 */
export function createLacquer(options: THREE.MeshPhysicalMaterialParameters = {}, isPainted = false): THREE.MeshPhysicalMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    roughness: isPainted ? 1 : 0.46, metalness: isPainted ? 1 : 0, clearcoat: 1, clearcoatRoughness: 0.13, vertexColors: isPainted, ...options,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, ambience);
    addHaze(shader);
    const replace = (source: string, part: string, text: string): string => source.replace(`#include <${part}>`, text);
    if (isPainted) {
      shader.vertexShader = replace(shader.vertexShader, 'common', '#include <common>\nattribute vec4 finish;\nvarying vec4 vFinish;\nvarying vec3 vGrainPlace;\nvarying vec3 vGrainNormal;');
      shader.vertexShader = replace(shader.vertexShader, 'begin_vertex', '#include <begin_vertex>\nvFinish = finish;\nvGrainPlace = position;\nvGrainNormal = normal;');
      shader.fragmentShader = replace(shader.fragmentShader, 'color_fragment', '#include <color_fragment>\nif (grainStrength > 0.0) diffuseColor.rgb *= 1.0 + getGrain();');
      shader.fragmentShader = replace(shader.fragmentShader, 'roughnessmap_fragment', 'float roughnessFactor = roughness * vFinish.x;');
      shader.fragmentShader = replace(shader.fragmentShader, 'metalnessmap_fragment', 'float metalnessFactor = metalness * vFinish.z;');
      shader.fragmentShader = replace(shader.fragmentShader, 'lights_physical_fragment', '#include <lights_physical_fragment>\nmaterial.clearcoat *= vFinish.y;');
    }
    shader.fragmentShader = replace(shader.fragmentShader, 'common', `#include <common>${EVEN_LIGHT_FUNCTION}${isPainted ? `\nvarying vec4 vFinish;${GRAIN_FUNCTIONS}` : ''}`);
    shader.fragmentShader = replace(shader.fragmentShader, 'lights_fragment_maps', EVEN_LIGHT);
    shader.fragmentShader = replace(shader.fragmentShader, 'opaque_fragment', `
      float facing = saturate(dot(normal, normalize(vViewPosition)));
      float upwards = 0.5 + 0.5 * dot(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
      float rim = pow(1.0 - facing, 3.0) * (0.25 + 0.75 * upwards);
      outgoingLight += rimColor * rim * 0.34 * (0.3 + diffuseColor.rgb);
      ${isPainted ? 'outgoingLight += diffuseColor.rgb * vFinish.w * (0.12 + 0.3 * upwards);' : ''}
      #include <opaque_fragment>`);
  };
  // Otherwise three.js would reuse the program of the other variant.
  material.customProgramCacheKey = () => (isPainted ? 'painted' : 'plain');
  return material;
}

/** Turns the slot of a vertex and the look of an instance into a color. The slots are those of `DYES` in figure.ts. */
const DYE_CODE = `#include <color_vertex>
  int slot = int(tint + 0.5);
  bool isGolden = look.w > 0.5;
  if (slot == 1 || (slot == 7 && !isGolden)) vColor.rgb = dyes[int(look.x)];
  else if (slot == 2) vColor.rgb = dyes[12 + int(look.x)];
  else if (slot == 3) vColor.rgb = dyes[24 + int(look.x)];
  else if (slot == 4) vColor.rgb = dyes[36 + int(look.y)];
  else if (slot == 5) vColor.rgb = dyes[42 + int(look.z)];
  else if (slot == 6) vColor.rgb = dyes[isGolden ? 48 : 47];
  else if (slot == 7) vColor.rgb = dyes[49];`;

/** For many figures at once: every instance has its own colors. `dyes` are all colors there are. */
export function createDyedLacquer(dyes: readonly THREE.Color[]): THREE.MeshPhysicalMaterial {
  const material = createLacquer({}, true);
  const compilePainted = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    compilePainted.call(material, shader, renderer);
    shader.uniforms.dyes = { value: dyes };
    shader.vertexShader = shader.vertexShader
      .replace('attribute vec4 finish;', `attribute vec4 finish;\nattribute float tint;\nattribute vec4 look;\nuniform vec3 dyes[${dyes.length}];`)
      .replace('#include <color_vertex>', DYE_CODE)
      .replace('vFinish = finish;', 'vFinish = slot > 5 && isGolden ? vec4(0.24, 0.5, 0.75, 0.06) : finish;');
  };
  material.customProgramCacheKey = () => 'dyed';
  return material;
}

/** One material for everything that is painted, whatever it is made of. */
export const painted = createLacquer({}, true);

/** Lamps, windows and lightning. A strength above 1 makes them glow. */
export function createGlow(color: string, strength = 1, options: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), ...options });
  material.onBeforeCompile = addHaze;
  return material;
}
