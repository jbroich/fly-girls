import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { removeGrain } from './materials.ts';

const COARSEST = 0.8;
/** Beyond this, more pixels cost much and nobody sees them. */
const MOST_PIXELS = 5_000_000;

/**
 * Brings the world to the screen, with a soft glow around everything bright where the device is fast enough.
 * The scene is always drawn into the same kind of picture first, also without the glow. Otherwise all shaders
 * would have to be built again in the middle of a round.
 */
export class Picture {
  readonly renderer: THREE.WebGLRenderer;
  private readonly glow = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.2, 0.5, 1.35);
  private composer!: EffectComposer;
  /** As many pixels as the device is fast enough for, and as many of them as the size of the picture allows. */
  private finestRatio = Math.min(devicePixelRatio, matchMedia('(pointer: coarse)').matches ? 1.6 : 2);
  private pixelRatio = this.finestRatio;
  private size = { width: 1, height: 1 };
  private readonly hidden = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });

  constructor(canvas: HTMLCanvasElement, options: THREE.WebGLRendererParameters = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', ...options });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
  }

  prepare(scene: THREE.Scene, camera: THREE.Camera): void {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.glow);
    this.composer.addPass(new OutputPass());
    this.resize(this.size.width, this.size.height);
  }

  resize(width: number, height: number): void {
    this.size = { width, height };
    this.pixelRatio = Math.min(this.finestRatio, Math.sqrt(MOST_PIXELS / Math.max(1, width * height)));
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    this.composer?.setPixelRatio(this.pixelRatio);
    this.composer?.setSize(width, height);
  }

  /** A slow device gets a simpler picture instead of a stuttering one: first fewer pixels, then neither glow nor grain. */
  simplify(): void {
    if (this.pixelRatio <= 1.3 && this.glow.enabled) {
      this.glow.enabled = false;
      removeGrain();
    } else if (this.pixelRatio > COARSEST) {
      this.finestRatio = Math.max(COARSEST, this.pixelRatio * 0.8);
      this.resize(this.size.width, this.size.height);
    }
  }

  /** Draws where nobody sees it, which brings shaders, shapes and textures to the graphics card. */
  renderHidden(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderer.setRenderTarget(this.hidden);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
  }

  render(seconds: number): void {
    this.composer.render(seconds);
  }
}
