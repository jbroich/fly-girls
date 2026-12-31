import * as THREE from 'three';
import { createGlow } from './materials.ts';
import { JACKETS, PALETTE } from './palette.ts';
import { addHaze } from './sky.ts';

interface Particle {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  gravity: number;
  drag: number;
  spin: number;
}

const CAPACITY = 500;
/** So many pilots at most have stars above their heads. */
const MOST_DIZZY = 16;
const STARS_PER_HEAD = 3;

/** Dust, stars, confetti and streaks of wind, all in three draw calls. */
export class Effects {
  private readonly puffs = createPool(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshLambertMaterial({ emissive: '#554433', transparent: true, opacity: 0.9 }));
  private readonly flakes = createPool(new THREE.BoxGeometry(1, 0.12, 0.6), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));

  /** Around the heads of those who have been knocked over. */
  private readonly stars = new THREE.InstancedMesh(createStar(), createGlow('#ffd23e', 1.1), MOST_DIZZY * STARS_PER_HEAD);

  constructor(scene: THREE.Scene) {
    this.puffs.mesh.renderOrder = 2;
    this.stars.frustumCulled = false;
    this.stars.count = 0;
    scene.add(this.puffs.mesh, this.flakes.mesh, this.stars);
  }

  showDizzy(heads: readonly THREE.Vector3Like[], time: number): void {
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const euler = new THREE.Euler();
    this.stars.count = Math.min(heads.length, MOST_DIZZY) * STARS_PER_HEAD;
    for (let index = 0; index < this.stars.count; index++) {
      const { x, y, z } = heads[Math.floor(index / STARS_PER_HEAD)]!;
      const angle = time * 5 + (index / STARS_PER_HEAD) * Math.PI * 2;
      rotation.setFromEuler(euler.set(0, time * 7 + index, 0.2));
      const position = new THREE.Vector3(x + Math.cos(angle) * 0.55, y + Math.sin(angle * 2) * 0.08, z + Math.sin(angle) * 0.55);
      this.stars.setMatrixAt(index, matrix.compose(position, rotation, new THREE.Vector3(1, 1, 1)));
    }
    this.stars.instanceMatrix.needsUpdate = true;
  }

  addDust(position: THREE.Vector3Like, count: number, force = 1): void {
    for (let index = 0; index < count; index++) {
      const angle = Math.random() * Math.PI * 2;
      this.puffs.add('#fff6e6', {
        position: new THREE.Vector3(position.x, position.y + 0.1, position.z),
        velocity: new THREE.Vector3(Math.cos(angle) * 2 * force, 0.6 + Math.random() * force, Math.sin(angle) * 2 * force),
        age: 0, life: 0.35 + Math.random() * 0.25, size: 0.09 + Math.random() * 0.1 * force, gravity: -1, drag: 4, spin: 0,
      });
    }
  }

  addImpact(position: THREE.Vector3Like, count = 14): void {
    for (let index = 0; index < count; index++) {
      const angle = (index / count) * Math.PI * 2;
      this.flakes.add(index % 2 ? PALETTE.sun : PALETTE.cream, {
        position: new THREE.Vector3(position.x, position.y + 0.9, position.z),
        velocity: new THREE.Vector3(Math.cos(angle) * 7, 2 + Math.random() * 4, Math.sin(angle) * 7),
        age: 0, life: 0.45, size: 0.2, gravity: 8, drag: 3, spin: 14,
      });
    }
  }

  /** A puff of air in front of the arms. */
  addShove(position: THREE.Vector3Like, facing: number): void {
    for (let index = 0; index < 9; index++) {
      const angle = facing + (index - 4) * 0.14;
      this.puffs.add('#fff6e6', {
        position: new THREE.Vector3(position.x - Math.sin(facing) * 0.7, position.y + 0.8 + (index % 3) * 0.12, position.z - Math.cos(facing) * 0.7),
        velocity: new THREE.Vector3(-Math.sin(angle) * 9, 0.4, -Math.cos(angle) * 9),
        age: 0, life: 0.26, size: 0.12, gravity: 0, drag: 6, spin: 0,
      });
    }
  }

  addConfetti(position: THREE.Vector3Like, count = 70): void {
    for (let index = 0; index < count; index++) {
      this.flakes.add(JACKETS[index % 8]!, {
        position: new THREE.Vector3(position.x + (Math.random() - 0.5) * 3, position.y + 1, position.z + (Math.random() - 0.5) * 2),
        velocity: new THREE.Vector3((Math.random() - 0.5) * 7, 7 + Math.random() * 7, (Math.random() - 0.5) * 7),
        age: 0, life: 2 + Math.random() * 1.2, size: 0.13 + Math.random() * 0.1, gravity: 9, drag: 1.6, spin: 9,
      });
    }
  }

  /** A streak that flies along with the wind. */
  addWind(position: THREE.Vector3Like, directionX: number, directionZ = 0): void {
    const speed = 15 + Math.random() * 6;
    this.puffs.add('#ffffff', {
      position: new THREE.Vector3(position.x, position.y, position.z),
      velocity: new THREE.Vector3(directionX * speed, 0, directionZ * speed),
      age: 0, life: 0.75, size: 0.07 + Math.random() * 0.05, gravity: 0, drag: 0, spin: -1,
    });
  }

  /** Sparks where lightning has hit or metal glows. */
  addSparks(position: THREE.Vector3Like, count: number): void {
    for (let index = 0; index < count; index++) {
      const angle = Math.random() * Math.PI * 2;
      const force = 3 + Math.random() * 8;
      this.flakes.add(index % 3 ? '#fff7c2' : '#9fd0ff', {
        position: new THREE.Vector3(position.x, position.y + 0.2, position.z),
        velocity: new THREE.Vector3(Math.cos(angle) * force, 2 + Math.random() * 9, Math.sin(angle) * force),
        age: 0, life: 0.4 + Math.random() * 0.5, size: 0.1 + Math.random() * 0.08, gravity: 16, drag: 1.5, spin: 16,
      });
    }
  }

  update(seconds: number): void {
    this.puffs.update(seconds);
    this.flakes.update(seconds);
  }
}

function createStar(): THREE.BufferGeometry {
  const outline = new THREE.Shape(Array.from({ length: 10 }, (_, corner) => {
    const [angle, away] = [(corner / 10) * Math.PI * 2 + Math.PI / 2, corner % 2 ? 0.09 : 0.2];
    return new THREE.Vector2(Math.cos(angle) * away, Math.sin(angle) * away);
  }));
  return new THREE.ExtrudeGeometry(outline, { depth: 0.05, bevelEnabled: false }).translate(0, 0, -0.025);
}

function createPool(geometry: THREE.BufferGeometry, material: THREE.Material) {
  material.onBeforeCompile = addHaze;
  const mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
  mesh.frustumCulled = false;
  mesh.count = 0;
  const particles: Particle[] = [];
  const colors: THREE.Color[] = [];
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();
  mesh.setColorAt(0, new THREE.Color('#ffffff'));
  return {
    mesh,
    add(color: string, particle: Particle): void {
      if (particles.length >= CAPACITY) return;
      particles.push(particle);
      colors.push(new THREE.Color(color));
    },
    update(seconds: number): void {
      for (let index = particles.length - 1; index >= 0; index--) {
        const particle = particles[index]!;
        particle.age += seconds;
        if (particle.age > particle.life) {
          particles.splice(index, 1);
          colors.splice(index, 1);
          continue;
        }
        particle.velocity.multiplyScalar(Math.exp(-particle.drag * seconds));
        particle.velocity.y -= particle.gravity * seconds;
        particle.position.addScaledVector(particle.velocity, seconds);
      }
      particles.forEach((particle, index) => {
        const share = particle.age / particle.life;
        const size = particle.size * Math.sin(Math.PI * Math.min(1, 0.25 + share * 0.75));
        euler.set(particle.age * particle.spin, particle.age * particle.spin * 0.7, 0);
        // A negative spin marks streaks, which are long instead of turning.
        if (particle.spin < 0) scale.set(size * 13, size * 0.17, size * 0.17);
        else scale.setScalar(size);
        rotation.setFromEuler(particle.spin < 0 ? euler.set(0, Math.atan2(-particle.velocity.z, particle.velocity.x), 0) : euler);
        mesh.setMatrixAt(index, matrix.compose(particle.position, rotation, scale));
        mesh.setColorAt(index, colors[index]!);
      });
      mesh.count = particles.length;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    },
  };
}
