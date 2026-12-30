import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const COARSEST = 0.8;
/** Beyond this, more pixels cost much and nobody sees them. */
const MOST_PIXELS = 5_000_000;

/** Brings the world to the screen, with a soft glow around everything bright where the device is fast enough. */
export class Picture {
  readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private pixelRatio = Math.min(devicePixelRatio, matchMedia('(pointer: coarse)').matches ? 1.6 : 2);
  private size = { width: 1, height: 1 };

  constructor(canvas: HTMLCanvasElement, options: THREE.WebGLRendererParameters = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', ...options });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
  }

  prepare(scene: THREE.Scene, camera: THREE.Camera): void {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.2, 0.5, 1.35));
    this.composer.addPass(new OutputPass());
    this.resize(this.size.width, this.size.height);
  }

  resize(width: number, height: number): void {
    this.size = { width, height };
    this.pixelRatio = Math.min(this.pixelRatio, Math.sqrt(MOST_PIXELS / Math.max(1, width * height)));
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    this.composer?.setPixelRatio(this.pixelRatio);
    this.composer?.setSize(width, height);
  }

  /** A slow device gets a simpler picture instead of a stuttering one: first fewer pixels, then no glow. */
  simplify(): void {
    if (this.composer && this.pixelRatio <= 1.3) {
      this.composer.dispose();
      this.composer = null;
    } else if (this.pixelRatio > COARSEST) this.pixelRatio = Math.max(COARSEST, this.pixelRatio * 0.8);
    else return;
    this.resize(this.size.width, this.size.height);
  }

  hasGlow(): boolean {
    return this.composer !== null;
  }

  render(scene: THREE.Scene, camera: THREE.Camera, seconds: number): void {
    if (this.composer) this.composer.render(seconds);
    else this.renderer.render(scene, camera);
  }
}
