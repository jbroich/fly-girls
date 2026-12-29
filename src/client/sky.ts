import * as THREE from 'three';
import type { Vec3 } from '../shared/math.ts';
import cloudAtlasUrl from './assets/clouds.webp';

/*
 * Everything above and below the course: sky, sun, haze, the sea of clouds and the clouds that rise from it.
 * A weather describes the colors, so that another level can have another time of day with the same code.
 */

export interface Weather {
  /** Colors of the sky from the zenith to the horizon */
  high: string;
  middle: string;
  low: string;
  /** Glow around the sun and along the horizon below it */
  glow: string;
  sunDirection: [number, number, number];
  sunColor: string;
  sunStrength: number;
  /** Strength of the light from all sides */
  ambience: number;
  /** Clouds in the light, in the shade and where light shines through them */
  cloudLight: string;
  cloudShade: string;
  cloudGlow: string;
}

export const MORNING: Weather = {
  high: '#1479cf', middle: '#6fcbf3', low: '#dcf1fa', glow: '#ffb487',
  sunDirection: [0.72, 0.62, 0.2], sunColor: '#ffefcf', sunStrength: 4.1, ambience: 1.5,
  cloudLight: '#fffaf2', cloudShade: '#7ea9ec', cloudGlow: '#ffb396',
};

/** Middle and height of the sea of clouds in meters. The highest billows end below the platforms. */
const SEA_BOTTOM = -39;
const SEA_HEIGHT = 27;
/** So many meters until the billows repeat. */
const SEA_TILE = 230;
const SEA_DRIFT = [0.55, 0.2] as const;

const createShaderColor = (color: string): string => {
  const { r, g, b } = new THREE.Color(color);
  return `vec3(${[r, g, b].map((part) => part.toFixed(5)).join(', ')})`;
};

const createShaderVector = (vector: THREE.Vector3): string => `vec3(${vector.toArray().map((part) => part.toFixed(5)).join(', ')})`;

/** The colors and the function that all shaders share, so that sky, haze and clouds fit together without a seam. */
function createSkyCode(weather: Weather): string {
  const sun = new THREE.Vector3(...weather.sunDirection).normalize();
  return `
    const vec3 SKY_HIGH = ${createShaderColor(weather.high)};
    const vec3 SKY_MIDDLE = ${createShaderColor(weather.middle)};
    const vec3 SKY_LOW = ${createShaderColor(weather.low)};
    const vec3 SKY_GLOW = ${createShaderColor(weather.glow)};
    const vec3 SUN_COLOR = ${createShaderColor(weather.sunColor)};
    const vec3 CLOUD_LIGHT = ${createShaderColor(weather.cloudLight)};
    const vec3 CLOUD_SHADE = ${createShaderColor(weather.cloudShade)};
    const vec3 CLOUD_GLOW = ${createShaderColor(weather.cloudGlow)};
    const vec3 SUN_DIRECTION = ${createShaderVector(sun)};
    // Clouds look best in low light, which draws long soft shadows across the billows.
    const vec3 CLOUD_SUN = ${createShaderVector(sun.clone().setY(sun.y * 0.62).normalize())};
    vec3 getSkyColor(vec3 view) {
      vec3 color = mix(SKY_LOW, SKY_MIDDLE, smoothstep(-0.04, 0.2, view.y));
      color = mix(color, SKY_HIGH, smoothstep(0.08, 0.7, view.y));
      float nearSun = max(dot(view, SUN_DIRECTION), 0.0);
      vec2 level = view.xz / max(length(view.xz), 0.001);
      float belowSun = 0.5 + 0.5 * dot(level, normalize(SUN_DIRECTION.xz));
      color = mix(color, SKY_GLOW, 0.55 * belowSun * belowSun * belowSun * exp(-abs(view.y) * 7.0));
      return color + SKY_GLOW * (0.16 * pow(nearSun, 8.0) + 0.35 * pow(nearSun, 60.0));
    }`;
}

/**
 * Replaces the fog of three.js for all materials: things far away take on the color of the sky behind
 * them, and things that sink into the sea of clouds become white.
 */
function installHaze(weather: Weather): void {
  THREE.ShaderChunk.fog_pars_vertex = `
    #ifdef USE_FOG
      varying float vFogDepth;
      varying vec3 vFogRay;
    #endif`;
  THREE.ShaderChunk.fog_vertex = `
    #ifdef USE_FOG
      vFogDepth = -mvPosition.z;
      vFogRay = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;
    #endif`;
  THREE.ShaderChunk.fog_pars_fragment = `
    #ifdef USE_FOG
      uniform vec3 fogColor;
      uniform float fogNear;
      uniform float fogFar;
      varying float vFogDepth;
      varying vec3 vFogRay;
      ${createSkyCode(weather)}
    #endif`;
  THREE.ShaderChunk.fog_fragment = `
    #ifdef USE_FOG
      float fogDistance = length(vFogRay);
      vec3 haze = getSkyColor(vFogRay / max(fogDistance, 0.001)) * 0.96;
      float fogFactor = 0.92 * smoothstep(fogNear, fogFar, fogDistance);
      float sunken = smoothstep(-9.0, -18.0, cameraPosition.y + vFogRay.y);
      haze = mix(haze, mix(CLOUD_SHADE, CLOUD_LIGHT, 0.6), sunken * (1.0 - fogFactor));
      fogFactor = max(fogFactor, sunken * 0.94);
      #if defined( TONE_MAPPING )
        haze = toneMapping(haze);
      #endif
      haze = linearToOutputTexel(vec4(haze, 1.0)).rgb;
      gl_FragColor.rgb = mix(gl_FragColor.rgb, haze, fogFactor);
    #endif`;
}

const FULL_SCREEN = 'varying vec2 place; void main(){ place = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Draws a texture once with a shader. */
function drawTexture(renderer: THREE.WebGLRenderer, size: number, fragmentShader: string, uniforms: Record<string, THREE.IUniform> = {}): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(size, size, {
    type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, anisotropy: 4,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: FULL_SCREEN, fragmentShader, uniforms, depthTest: false }));
  quad.frustumCulled = false;
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(quad, new THREE.Camera());
  renderer.setRenderTarget(previous);
  quad.geometry.dispose();
  quad.material.dispose();
  return target;
}

/** A relief of billows that continues at its borders: height, slope to x, slope to z and how deep a place lies. */
function createBillows(renderer: THREE.WebGLRenderer): THREE.Texture {
  const heights = drawTexture(renderer, 1024, `
    varying vec2 place;
    vec3 scatter(vec2 cell, float seed) {
      vec3 mixed = fract(vec3(cell.xyx + seed * 7.3) * vec3(0.1031, 0.1030, 0.0973));
      mixed += dot(mixed, mixed.yxz + 33.33);
      return fract((mixed.xxy + mixed.yzz) * mixed.zyx);
    }
    // Half spheres of different sizes, one in every cell
    float pile(vec2 uv, float cells, float seed) {
      vec2 cell = floor(uv * cells);
      vec2 inside = fract(uv * cells);
      float top = 0.0;
      for (int row = -1; row <= 1; row++) for (int column = -1; column <= 1; column++) {
        vec2 neighbor = vec2(column, row);
        vec3 random = scatter(mod(cell + neighbor, cells), seed);
        float radius = mix(0.55, 1.0, random.z);
        vec2 away = neighbor + 0.15 + 0.7 * random.xy - inside;
        float height = radius * sqrt(max(0.0, 1.0 - dot(away, away) / (radius * radius)));
        float blend = max(0.24 - abs(top - height), 0.0) / 0.24;
        top = max(top, height) + blend * blend * 0.06;
      }
      return top;
    }
    void main() {
      const float TURN = 6.2831853;
      vec2 uv = place + 0.012 * vec2(sin(TURN * place.y * 3.0), sin(TURN * (place.x * 2.0 + 0.3)));
      float swell = 0.5 + 0.25 * sin(TURN * (place.x + place.y * 2.0)) + 0.25 * sin(TURN * (place.x * 2.0 - place.y + 0.4));
      float height = 0.56 * pile(uv, 5.0, 1.0) * (0.5 + 0.5 * swell);
      height += 0.29 * pile(uv + 0.02 * height, 11.0, 2.0) * (0.45 + 0.55 * swell);
      height += 0.095 * pile(uv + 0.03 * height, 26.0, 3.0);
      height += 0.03 * pile(uv + 0.03 * height, 57.0, 4.0);
      height += 0.008 * pile(uv, 121.0, 5.0);
      gl_FragColor = vec4(height, 0.0, 0.0, 1.0);
    }`);
  const billows = drawTexture(renderer, 1024, `
    varying vec2 place;
    uniform sampler2D heights;
    void main() {
      const float STEP = 1.0 / 1024.0;
      float height = texture2D(heights, place).r;
      float slopeX = texture2D(heights, place + vec2(STEP, 0.0)).r - texture2D(heights, place - vec2(STEP, 0.0)).r;
      float slopeY = texture2D(heights, place + vec2(0.0, STEP)).r - texture2D(heights, place - vec2(0.0, STEP)).r;
      float depth = 0.0;
      for (int level = 3; level <= 7; level++) depth += textureLod(heights, place, float(level)).r - height;
      gl_FragColor = vec4(height, slopeX * 512.0, slopeY * 512.0, depth * 0.2);
    }`, { heights: { value: heights.texture } });
  heights.dispose();
  return billows.texture;
}

/** Finer in the middle, where the course is. */
function createSeaGeometry(): THREE.BufferGeometry {
  const spread = (from: number, to: number, count: number, middle: number): number[] =>
    Array.from({ length: count + 1 }, (_, index) => {
      const share = (index / count) * 2 - 1;
      return middle + (share < 0 ? middle - from : to - middle) * Math.sign(share) * (0.32 * Math.abs(share) + 0.68 * Math.abs(share) ** 2.6);
    });
  const columns = spread(-560, 560, 200, 0);
  const rows = spread(-760, 560, 260, -60);
  const positions = new Float32Array(columns.length * rows.length * 3);
  const indices: number[] = [];
  rows.forEach((z, row) => columns.forEach((x, column) => {
    const vertex = row * columns.length + column;
    positions.set([x, 0, z], vertex * 3);
    if (row === 0 || column === 0) return;
    indices.push(vertex - columns.length - 1, vertex - 1, vertex, vertex - columns.length - 1, vertex, vertex - columns.length);
  }));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

interface Cloud {
  x: number;
  y: number;
  z: number;
  size: number;
  /** Which of the eight clouds in the picture */
  kind: number;
  isMirrored: boolean;
  opacity: number;
  drift: number;
}

function createSequence(seed: number): () => number {
  let state = seed * 7919;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

/** `feet` are places where islands sink into the haze and get some mist around them. `rafts` lie on a cloud. */
function placeClouds(feet: readonly Vec3[], rafts: readonly Vec3[]): Cloud[] {
  const random = createSequence(17);
  const clouds: Cloud[] = [];
  const add = (cloud: Omit<Cloud, 'isMirrored' | 'opacity' | 'drift'> & Partial<Cloud>): void => {
    clouds.push({ isMirrored: random() < 0.5, opacity: 1, drift: 2 + random() * 4, ...cloud });
  };
  // Towers on the horizon, highest ahead of the pilots
  for (let index = 0; index < 26; index++) {
    const angle = (index / 26) * Math.PI * 2 + random() * 0.18;
    const distance = 250 + random() * 190;
    const isAhead = Math.cos(angle) > 0.5;
    add({ x: Math.sin(angle) * distance, y: SEA_BOTTOM + SEA_HEIGHT * 0.35, z: -70 - Math.cos(angle) * distance, size: (isAhead ? 74 : 58) + random() * 58, kind: Math.floor(random() * 3) });
  }
  // Smaller ones that rise out of the sea on both sides of the course
  for (let index = 0; index < 60; index++) {
    const side = index % 2 ? 1 : -1;
    const away = random();
    add({ x: side * (30 + away * 130), y: SEA_BOTTOM + SEA_HEIGHT * 0.35 + random() * 4, z: 50 - index * 5.4 - random() * 9, size: 17 + away * 20 + random() * 12, kind: Math.floor(random() * 6) });
  }
  // Free clouds in the air
  for (let index = 0; index < 20; index++) {
    const side = index % 2 ? 1 : -1;
    add({ x: side * (34 + random() * 85), y: 3 + random() * 30, z: 30 - index * 15 - random() * 12, size: 9 + random() * 15, kind: 3 + Math.floor(random() * 4), drift: 5 + random() * 7 });
  }
  // Mist around the feet of the islands
  for (const foot of feet) {
    for (const side of [-1, 1]) {
      add({ x: foot.x + side * (1.5 + random() * 4), y: foot.y - 3.4 - random() * 2, z: foot.z + 4 + side * 2.5 + random() * 2, size: 14 + random() * 6, kind: side > 0 ? 6 : 4 + Math.floor(random() * 4), opacity: 0.92, drift: 1.5 });
    }
  }
  for (const raft of rafts) {
    for (const [along, size, kind] of [[4.4, 9.4, 3], [0, 10.5, 5], [-3.6, 9.8, 5]] as const) {
      add({ x: raft.x + Math.sign(raft.x) * 0.3, y: raft.y - 0.3 - size * (kind === 3 ? 0.33 : 0.25), z: raft.z + along, size, kind, drift: 0 });
    }
  }
  return clouds;
}

export class Sky {
  readonly group = new THREE.Group();
  readonly sunDirection: THREE.Vector3;
  private readonly time = { value: 0 };
  private readonly clouds: Cloud[];
  private readonly places: THREE.InstancedBufferAttribute;
  private readonly kinds: THREE.InstancedBufferAttribute;
  private readonly weather: Weather;

  /** Has to be created before anything is drawn, because it changes the haze of all materials. */
  constructor(renderer: THREE.WebGLRenderer, weather: Weather, feet: readonly Vec3[], rafts: readonly Vec3[]) {
    this.weather = weather;
    this.sunDirection = new THREE.Vector3(...weather.sunDirection).normalize();
    installHaze(weather);
    const billows = createBillows(renderer);
    this.clouds = placeClouds(feet, rafts);
    this.places = new THREE.InstancedBufferAttribute(new Float32Array(this.clouds.length * 4), 4);
    this.kinds = new THREE.InstancedBufferAttribute(new Float32Array(this.clouds.length * 4), 4);
    this.group.add(this.createDome(billows), this.createSea(billows), this.createClouds());
  }

  /** The surroundings that lacquer and metal reflect: this sky, white clouds below and a few big soft lamps. */
  createReflections(renderer: THREE.WebGLRenderer): THREE.Texture {
    const studio = new THREE.Scene();
    studio.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 40), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 direction; void main(){ direction = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec3 direction;
        ${createSkyCode(this.weather)}
        float getLamp(vec3 view, vec3 middle, vec2 size) {
          vec3 side = normalize(cross(vec3(0.0, 1.0, 0.01), middle));
          vec2 away = abs(vec2(dot(view, side), dot(view, cross(middle, side)))) / size;
          float round = pow(pow(away.x, 5.0) + pow(away.y, 5.0), 0.2);
          return step(0.0, dot(view, middle)) * (1.0 - smoothstep(0.8, 1.05, round));
        }
        void main() {
          vec3 view = normalize(direction);
          vec3 color = getSkyColor(view) * 0.85;
          vec3 floor = mix(CLOUD_LIGHT * 0.72, CLOUD_GLOW * 0.62, smoothstep(-0.25, -1.0, view.y));
          color = mix(color, floor, smoothstep(0.03, -0.07, view.y));
          color += CLOUD_LIGHT * 9.0 * getLamp(view, normalize(vec3(-0.35, 0.95, 0.55)), vec2(0.44, 0.22));
          color += CLOUD_LIGHT * 5.0 * getLamp(view, normalize(vec3(-0.95, 0.4, 0.35)), vec2(0.13, 0.42));
          color += SUN_COLOR * 14.0 * getLamp(view, SUN_DIRECTION, vec2(0.16, 0.16));
          gl_FragColor = vec4(color, 1.0);
        }`,
    })));
    const generator = new THREE.PMREMGenerator(renderer);
    const reflections = generator.fromScene(studio, 0.012).texture;
    generator.dispose();
    return reflections;
  }

  private createDome(billows: THREE.Texture): THREE.Mesh {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { billows: { value: billows }, time: this.time },
      // Only turns with the camera and always lies behind everything, however far the camera jumps.
      vertexShader: 'varying vec3 direction; void main(){ direction = position; gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww; }',
      fragmentShader: `
        varying vec3 direction;
        uniform sampler2D billows;
        uniform float time;
        ${createSkyCode(this.weather)}
        void main() {
          vec3 view = normalize(direction);
          vec3 color = getSkyColor(view);
          float nearSun = max(dot(view, SUN_DIRECTION), 0.0);
          // Fine ice clouds, drawn out by the wind high above
          if (view.y > 0.02) {
            vec2 high = view.xz / (view.y + 0.16);
            vec2 wind = vec2(high.x * 0.8 + high.y * 0.5, high.y * 0.18 - high.x * 0.1);
            float strands = textureLod(billows, wind * 0.21 + time * 0.0004, 2.0).r * 0.7 + textureLod(billows, wind * vec2(0.9, 0.5) - time * 0.0007, 2.0).r * 0.45;
            float veil = smoothstep(0.42, 0.85, strands) * smoothstep(0.05, 0.3, view.y);
            color = mix(color, CLOUD_LIGHT + SKY_GLOW * pow(nearSun, 6.0) * 0.4, veil * 0.42);
          }
          color += SUN_COLOR * (6.0 * smoothstep(0.99925, 0.9996, nearSun) + 0.5 * pow(nearSun, 700.0));
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    dome.renderOrder = -1;
    dome.frustumCulled = false;
    return dome;
  }

  private createSea(billows: THREE.Texture): THREE.Mesh {
    const shared = `
      uniform sampler2D billows;
      uniform float time;
      const float SEA_HEIGHT = ${SEA_HEIGHT.toFixed(2)};
      const float SEA_BOTTOM = ${SEA_BOTTOM.toFixed(2)};
      vec2 getSeaPlace(vec2 ground) { return (ground - time * vec2(${SEA_DRIFT.join(', ')})) / ${SEA_TILE.toFixed(1)}; }`;
    const sea = new THREE.Mesh(createSeaGeometry(), new THREE.ShaderMaterial({
      fog: false,
      uniforms: { billows: { value: billows }, time: this.time },
      vertexShader: `
        varying vec3 ground;
        ${shared}
        void main() {
          ground = position;
          ground.y = SEA_BOTTOM + SEA_HEIGHT * textureLod(billows, getSeaPlace(position.xz), 0.0).r;
          gl_Position = projectionMatrix * viewMatrix * vec4(ground, 1.0);
        }`,
      fragmentShader: `
        varying vec3 ground;
        ${shared}
        ${createSkyCode(this.weather)}
        void main() {
          vec2 uv = getSeaPlace(ground.xz);
          vec4 billow = texture2D(billows, uv);
          vec4 detail = texture2D(billows, mat2(0.8, 0.6, -0.6, 0.8) * uv * 4.3 + 0.37);
          vec3 ray = ground - cameraPosition;
          float distance = length(ray);
          vec3 view = ray / distance;
          float closeness = 1.0 - smoothstep(40.0, 170.0, distance);
          vec2 slope = (billow.yz + detail.yz * 0.12 * closeness) * SEA_HEIGHT / ${SEA_TILE.toFixed(1)};
          vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));
          // Higher billows between here and the sun take the light away.
          vec2 sunStep = CLOUD_SUN.xz / CLOUD_SUN.y;
          float shadow = 0.0;
          for (int tap = 1; tap <= 3; tap++) {
            float rise = float(tap * tap) * 1.7;
            float higher = textureLod(billows, uv + sunStep * rise / ${SEA_TILE.toFixed(1)}, float(tap) + 1.0).r;
            shadow = max(shadow, (higher - billow.r) * SEA_HEIGHT - rise);
          }
          float hollow = clamp(billow.a * 5.0 + detail.a * closeness, -1.0, 1.0);
          float sunlight = smoothstep(-0.25, 0.85, dot(normal, CLOUD_SUN)) * (1.0 - 0.8 * smoothstep(-0.8, 3.0, shadow));
          sunlight *= 1.0 - 0.55 * max(hollow, 0.0);
          vec3 shade = mix(CLOUD_SHADE, CLOUD_LIGHT, 0.12 + 0.3 * normal.y * (1.0 - max(hollow, 0.0)));
          vec3 color = mix(shade, CLOUD_LIGHT * 1.08, sunlight);
          // Where light turns into shade it has passed through the cloud and is warm.
          float passing = sunlight * (1.0 - sunlight) * 4.0;
          color = mix(color, CLOUD_GLOW * 1.08, passing * 0.26);
          float facing = max(dot(normal, -view), 0.0);
          color = mix(color, CLOUD_LIGHT * 1.05, 0.5 * pow(1.0 - facing, 4.0));
          color += CLOUD_GLOW * 0.5 * pow(max(dot(view, SUN_DIRECTION), 0.0), 5.0) * (1.0 - facing);
          float haze = 1.0 - exp(-pow(distance / 300.0, 1.7));
          color = mix(color, getSkyColor(normalize(vec3(view.x, max(view.y, -0.02), view.z))), haze);
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    sea.frustumCulled = false;
    return sea;
  }

  private createClouds(): THREE.Mesh {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('cloudPlace', this.places);
    geometry.setAttribute('cloudKind', this.kinds);
    geometry.instanceCount = this.clouds.length;
    const atlas = new THREE.TextureLoader().load(cloudAtlasUrl);
    atlas.anisotropy = 4;
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, premultipliedAlpha: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { atlas: { value: atlas } },
      vertexShader: `
        attribute vec4 cloudPlace;
        attribute vec4 cloudKind;
        varying vec2 atlasPlace;
        varying vec3 sunSide;
        varying vec3 ground;
        varying float strength;
        ${createSkyCode(this.weather)}
        void main() {
          vec3 toEye = normalize(cameraPosition - cloudPlace.xyz);
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toEye));
          vec3 up = normalize(mix(cross(toEye, right), vec3(0.0, 1.0, 0.0), 0.5));
          float height = position.y - 0.08;
          ground = cloudPlace.xyz + (right * position.x * cloudKind.y * 1.3333 + up * height) * cloudPlace.w;
          // Half a pixel away from the border, or the neighbor would shine through
          vec2 corner = mix(vec2(0.004), vec2(0.996), vec2(position.x + 0.5, position.y));
          atlasPlace = vec2((mod(cloudKind.x, 4.0) + corner.x) / 4.0, 1.0 - (floor(cloudKind.x / 4.0) + 1.0 - corner.y) / 4.0);
          sunSide = vec3(dot(CLOUD_SUN, right) * cloudKind.y, dot(CLOUD_SUN, up), dot(CLOUD_SUN, toEye));
          float distance = length(cameraPosition - cloudPlace.xyz);
          strength = cloudKind.z * smoothstep(0.5, 1.6, distance / cloudPlace.w);
          gl_Position = projectionMatrix * viewMatrix * vec4(ground, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D atlas;
        varying vec2 atlasPlace;
        varying vec3 sunSide;
        varying vec3 ground;
        varying float strength;
        ${createSkyCode(this.weather)}
        void main() {
          vec4 first = texture2D(atlas, atlasPlace);
          float alpha = first.a * strength * smoothstep(${(SEA_BOTTOM + SEA_HEIGHT * 0.42).toFixed(1)}, ${(SEA_BOTTOM + SEA_HEIGHT * 0.75).toFixed(1)}, ground.y);
          if (alpha < 0.004) discard;
          vec3 second = texture2D(atlas, atlasPlace - vec2(0.0, 0.5)).rgb;
          vec3 near = first.rgb * first.rgb;  // from the right, the left and above
          vec3 far = second * second;  // from below, the front and behind
          vec3 share = sunSide * sunSide;
          float sunlight = (sunSide.x > 0.0 ? near.r : near.g) * share.x + (sunSide.y > 0.0 ? near.b : far.r) * share.y + (sunSide.z > 0.0 ? far.g : far.b) * share.z;
          vec3 ray = ground - cameraPosition;
          float distance = length(ray);
          vec3 view = ray / distance;
          float skylight = near.b * 0.5 + (near.r + near.g + far.g) * 0.13 + far.r * 0.11;
          vec3 color = CLOUD_SHADE * (0.42 + 0.75 * skylight);
          float lit = smoothstep(0.03, 1.02, sunlight) * (0.72 + 0.28 * smoothstep(0.15, 0.75, skylight));
          color = mix(color, CLOUD_LIGHT * 1.14, lit);
          color = mix(color, CLOUD_GLOW * 1.08, lit * (1.0 - lit) * 4.0 * 0.2);
          // Thin borders in front of the sun shine.
          color += SUN_COLOR * far.b * pow(max(dot(view, SUN_DIRECTION), 0.0), 6.0) * 1.3;
          float haze = 1.0 - exp(-pow(distance / 520.0, 1.6));
          color = mix(color, getSkyColor(view), haze);
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha);
        }`,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
  }

  update(time: number, eye: THREE.Vector3): void {
    this.time.value = time;
    // Transparent pictures have to be drawn from the back to the front.
    const order = this.clouds
      .map((cloud, index) => {
        const x = cloud.x + Math.sin(time * 0.035 + index * 1.7) * cloud.drift;
        return { cloud, x, distance: (x - eye.x) ** 2 + (cloud.y - eye.y) ** 2 + (cloud.z - eye.z) ** 2 };
      })
      .sort((first, second) => second.distance - first.distance);
    order.forEach(({ cloud, x }, index) => {
      this.places.setXYZW(index, x, cloud.y, cloud.z, cloud.size);
      this.kinds.setXYZW(index, cloud.kind, cloud.isMirrored ? -1 : 1, cloud.opacity, 0);
    });
    this.places.needsUpdate = this.kinds.needsUpdate = true;
  }
}
