import * as THREE from 'three';
import { EQUIPMENT_SETS, SET_IDS, setCounts } from '@mmo/shared';
import type { Equipment, SetGlowDef, SetId } from '@mmo/shared';

export interface SetGlowChoice {
  set: SetId;
  pieces: number;
  glow: SetGlowDef;
}

/**
 * 混搭时只显示阶位更高的一套；2 件才开始有光，0 层套装（拓荒者）不发光。
 * 这个函数不碰 DOM，方便单测检查发光分级。
 */
export function bestSetGlow(gear: Equipment): SetGlowChoice | null {
  const counts = setCounts(gear);
  let best: SetGlowChoice | null = null;
  for (const id of SET_IDS) {
    if (counts[id] < 2) continue;
    const def = EQUIPMENT_SETS[id];
    if (!def.glow.layers) continue;
    if (!best || def.tier > EQUIPMENT_SETS[best.set].tier) {
      best = { set: id, pieces: counts[id], glow: def.glow };
    }
  }
  return best;
}

function glowTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(.35, 'rgba(255,255,255,.65)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

interface EdgeMaterial {
  material: THREE.MeshStandardMaterial;
  emissive: THREE.Color;
  intensity: number;
}

/**
 * 套装发光只作用于防具边缘、肩部和脚下，不碰武器附魔。
 * 用材质自发光和加法混合的 Sprite/Ring，不做全屏 Bloom。
 */
export class SetGlow {
  private readonly root = new THREE.Group();
  private readonly choice: SetGlowChoice;
  private readonly edgeMaterials: EdgeMaterial[] = [];
  private readonly particles: THREE.Sprite[] = [];
  private readonly rings: THREE.Mesh[] = [];
  private readonly texture: THREE.Texture | null;
  private readonly color: THREE.Color;
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private elapsed = 0;
  private reduced = false;
  private foreground = true;

  constructor(parent: THREE.Object3D, equipment: Equipment, source: THREE.Object3D) {
    const choice = bestSetGlow(equipment);
    if (!choice) throw new Error('no set glow');
    this.choice = choice;
    this.texture = glowTexture();
    this.color = new THREE.Color(choice.glow.color);
    this.root.name = `set_glow_${choice.set}`;
    parent.add(this.root);
    this.collectEdgeMaterials(source);
    this.buildParticles();
    this.buildRings();
  }

  get set(): SetId { return this.choice.set; }
  get pieces(): number { return this.choice.pieces; }
  get layerCount(): number { return this.choice.glow.layers + (this.pieces >= 5 ? 1 : 0); }

  setReduced(reduced: boolean): void {
    this.reduced = reduced;
    this.applyVisibility();
  }

  setForeground(foreground: boolean): void {
    this.foreground = foreground;
    this.applyVisibility();
  }

  private collectEdgeMaterials(source: THREE.Object3D): void {
    source.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        const standard = material as THREE.MeshStandardMaterial;
        if (!standard.userData.entityEquipment || !standard.isMeshStandardMaterial) continue;
        this.edgeMaterials.push({
          material: standard,
          emissive: standard.emissive.clone(),
          intensity: standard.emissiveIntensity,
        });
      }
    });
  }

  private buildParticles(): void {
    const count = this.pieces >= 5 ? this.choice.glow.particles : this.pieces >= 4 ? Math.floor(this.choice.glow.particles / 2) : 0;
    for (let i = 0; i < count; i++) {
      const material = new THREE.SpriteMaterial({
        ...(this.texture ? { map: this.texture } : {}),
        color: this.choice.glow.color, transparent: true, opacity: .55,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.scale.setScalar(.18 + (i % 3) * .04);
      const angle = (i / Math.max(1, count)) * Math.PI * 2;
      sprite.position.set(Math.cos(angle) * .55, .7 + (i % 4) * .18, Math.sin(angle) * .55);
      this.materials.push(material);
      this.particles.push(sprite);
      this.root.add(sprite);
    }
  }

  private buildRings(): void {
    if (this.pieces < 5) return;
    const count = this.choice.glow.rings;
    for (let i = 0; i < count; i++) {
      const geometry = new THREE.RingGeometry(.55 + i * .18, .62 + i * .18, 40);
      const material = new THREE.MeshBasicMaterial({
        color: this.choice.glow.color, transparent: true, opacity: .32 - i * .08,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(geometry, material);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = .03 + i * .015;
      this.geometries.push(geometry);
      this.materials.push(material);
      this.rings.push(ring);
      this.root.add(ring);
    }
  }

  private applyVisibility(): void {
    const visible = this.foreground;
    for (const particle of this.particles) particle.visible = visible && !this.reduced;
    for (const ring of this.rings) ring.visible = visible && !this.reduced;
  }

  update(dt: number): void {
    this.elapsed += dt;
    const base = this.choice.glow.intensity * (this.pieces >= 5 ? 1.5 : this.pieces >= 4 ? 1.2 : 1);
    const pulse = Math.sin(this.elapsed * 2.2) * .04;
    const intensity = Math.max(0.01, base + pulse) * (this.foreground ? 1 : .5);
    for (const edge of this.edgeMaterials) {
      edge.material.emissive.copy(this.color);
      edge.material.emissiveIntensity = intensity;
    }
    this.root.rotation.y = this.elapsed * .25;
    for (let i = 0; i < this.particles.length; i++) {
      const sprite = this.particles[i]!;
      const angle = this.elapsed * .7 + (i / Math.max(1, this.particles.length)) * Math.PI * 2;
      sprite.position.x = Math.cos(angle) * .55;
      sprite.position.z = Math.sin(angle) * .55;
      sprite.position.y = .7 + (i % 4) * .18 + Math.sin(this.elapsed * 1.8 + i) * .06;
    }
    for (const ring of this.rings) ring.rotation.z = this.elapsed * .4;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const edge of this.edgeMaterials) {
      edge.material.emissive.copy(edge.emissive);
      edge.material.emissiveIntensity = edge.intensity;
    }
    for (const material of this.materials) material.dispose();
    for (const geometry of this.geometries) geometry.dispose();
    this.texture?.dispose();
    this.root.clear();
  }
}
