import * as THREE from 'three';
import type { WeaponKind } from '@mmo/shared';
import type { WeaponEdge } from './meleeEffects';
import type { Enchantment } from './enchantments';

// 全部武器共用 24 个光点。前 12 个描出刃线，后 12 个绕金属表面流动。
const seeds = new Float32Array(24 * 3);
for (let i = 0; i < 24; i++) {
  seeds[i * 3] = (i % 12 + .5) / 12;
  seeds[i * 3 + 1] = Math.floor(i / 12);
  seeds[i * 3 + 2] = (i * .618034) % 1;
}
const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(seeds, 3));
const viewport = new THREE.Vector2();
const vertexShader = `
  uniform float age, power, reduced, radius, halfHeight, surge;
  varying float spark;
  void main() {
    bool orbit = position.y > 0.5;
    if (orbit && (reduced > 0.5 || (power < 0.5 && position.x > 0.5))) {
      gl_Position = vec4(2.,2.,2.,1.); gl_PointSize = 1.; return;
    }
    float t = fract(position.x + age * (orbit ? 0.39 : 0.21));
    float angle = 6.28318 * (t * (1.2 + power * 0.6) + position.z + age * 0.25);
    float envelope = sin(t * 3.14159);
    float width = radius * (orbit ? 1.0 + power * 0.65 + surge : 0.15) * envelope;
    vec3 local = vec3(cos(angle) * width, t, sin(angle) * width);
    vec4 mv = modelViewMatrix * vec4(local, 1.);
    gl_Position = projectionMatrix * mv;
    spark = envelope * (0.58 + 0.42 * sin(6.28318 * (age * 0.8 + position.z)) + surge * 0.7);
    float size = (orbit ? 0.14 : 0.10) + power * 0.07 + surge * 0.09;
    gl_PointSize = clamp(size * halfHeight * projectionMatrix[1][1] / max(0.1,-mv.z), 2.2 + power, 32.);
  }`;
const fragmentShader = `
  uniform vec3 tint, core;
  varying float spark;
  void main() {
    vec2 p = abs(gl_PointCoord * 2.0 - 1.0);
    float halo = max(0., 1. - dot(p,p));
    float star = pow(max(0., 1. - min(p.x,p.y) * 7.), 2.) * halo;
    float center = pow(halo, 6.);
    gl_FragColor = vec4(mix(tint, core, center), (center + 0.42 * star + 0.18 * halo) * spark);
    #include <colorspace_fragment>
  }`;

/** 挂在真实握点下，使用模型的刃口或枪口，不另外创建灯光或武器网格。 */
export class WeaponEnchantEffect {
  private readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;

  constructor(object: THREE.Object3D, edge: WeaponEdge, kind: WeaponKind, enchantment: Enchantment, legendary: boolean) {
    const start = edge.inner.clone(), tip = edge.tip.clone();
    if (kind === 'pistol') {
      const muzzle = object.getObjectByName('Muzzle');
      if (muzzle) {
        object.worldToLocal(muzzle.getWorldPosition(tip));
        start.copy(tip); start.z *= .18;
      }
    } else if (kind === 'hammer') start.lerp(tip, .58);
    const axis = tip.sub(start);
    const material = new THREE.ShaderMaterial({
      uniforms: { age: { value: .37 }, power: { value: +legendary }, surge: { value: 0 }, reduced: { value: 0 }, halfHeight: { value: 400 },
        radius: { value: kind === 'pistol' ? .055 : .085 }, tint: { value: new THREE.Color(enchantment.color) },
        core: { value: new THREE.Color(enchantment.core) } },
      vertexShader, fragmentShader, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.name = 'WeaponEnchantment';
    this.points.position.copy(start);
    this.points.scale.y = Math.max(.01, axis.length());
    this.points.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, axis.normalize());
    this.points.frustumCulled = false;
    this.points.onBeforeRender = renderer => { material.uniforms.halfHeight.value = renderer.getDrawingBufferSize(viewport).y * .5; };
    object.add(this.points);
  }

  update(dt: number): void {
    const uniforms = this.points.material.uniforms;
    if (!this.still) uniforms.age.value = (uniforms.age.value + dt) % 100;
    uniforms.surge.value = Math.max(0, uniforms.surge.value - dt * 4);
  }

  strike(): void { if (!this.still) this.points.material.uniforms.surge.value = 1; }

  setReduced(reduced: boolean): void { this.points.material.uniforms.reduced.value = +(reduced || this.still); }

  dispose(): void { this.points.removeFromParent(); this.points.material.dispose(); }
}
