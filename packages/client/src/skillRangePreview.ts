import * as THREE from 'three';
import { MAGE, PIERCING_HALF_WIDTH, PIERCING_RANGE, VOLLEY_HALF_ANGLE, VOLLEY_RANGE } from '@mmo/shared';
import type { Point, SkillId } from '@mmo/shared';
import { RANGE_TEXTURES, SkillParticles } from './skillParticles';
import type { EffectTextureLoader } from './skillParticles';

export type SkillRangeShape =
  | { kind: 'circle'; radius: number; color: number; centered: 'self' | 'target' }
  | { kind: 'cone'; radius: number; halfAngle: number; color: number }
  | { kind: 'line'; length: number; halfWidth: number; color: number };

/** 只展示服务端实际使用的技能范围，不参与命中判定。 */
export function skillRangePreview(skill: SkillId): SkillRangeShape | null {
  switch (skill) {
    case 'volleyShot': return { kind: 'cone', radius: VOLLEY_RANGE, halfAngle: VOLLEY_HALF_ANGLE, color: 0x7df5b0 };
    case 'piercingShot': return { kind: 'line', length: PIERCING_RANGE, halfWidth: PIERCING_HALF_WIDTH, color: 0x7bffd0 };
    case 'arrowRain': return { kind: 'circle', radius: 4, color: 0x75efbd, centered: 'target' };
    case 'arcaneBurst': return { kind: 'circle', radius: MAGE.burstRadius, color: 0xbf96ff, centered: 'target' };
    case 'starfall': return { kind: 'circle', radius: 5, color: 0xb3a0ff, centered: 'target' };
    case 'frostStorm': return { kind: 'circle', radius: 5, color: 0x8fdcff, centered: 'target' };
    case 'whirlwind': return { kind: 'circle', radius: 3, color: 0xff7636, centered: 'self' };
    case 'holyShock': return { kind: 'circle', radius: 4, color: 0xffdc85, centered: 'self' };
    case 'taunt':
    case 'warTaunt': return { kind: 'circle', radius: 6, color: 0xffdc85, centered: 'self' };
    case 'bastion': return { kind: 'circle', radius: 8, color: 0xffdc85, centered: 'self' };
    default: return null;
  }
}

interface PreviewState {
  shape: SkillRangeShape;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  at: number;
  until: number;
}

const FLASH_MS = 720;
const GROUND_Y = 0.08;
const point = new THREE.Vector3();

/** 用生成并校形过的范围贴图绘制地面预显示，通过固定批次合批，不创建灯光或临时材质。 */
export class SkillRangePreview {
  private readonly batch: SkillParticles;
  private preview: PreviewState | null = null;
  private flashState: PreviewState | null = null;

  constructor(scene: THREE.Scene, loader?: EffectTextureLoader) {
    this.batch = new SkillParticles(scene, loader, RANGE_TEXTURES);
  }

  setPreview(skill: SkillId | null, origin?: Point, direction?: Point, target?: Point | null): void {
    this.preview = skill && origin && direction ? this.stateFor(skill, origin, direction, target ?? null) : null;
  }

  /** 实际出手时短暂显示一次真实瞄准方向。 */
  flash(skill: SkillId, origin: Point, direction: Point, target: Point | null, now: number): void {
    const state = this.stateFor(skill, origin, direction, target);
    if (!state) return;
    this.flashState = { ...state, at: now, until: now + FLASH_MS };
  }

  clear(): void {
    this.preview = null;
    this.flashState = null;
  }

  update(now: number, camera: THREE.Camera): void {
    if (this.flashState && now >= this.flashState.until) this.flashState = null;
    const state = this.flashState ?? this.preview;
    this.batch.begin(camera, .04);
    if (state) this.draw(state, now);
    this.batch.end();
  }

  get stats(): { quads: number; drawCalls: number } {
    return this.batch.stats;
  }

  private stateFor(skill: SkillId, origin: Point, direction: Point, target: Point | null): PreviewState | null {
    const shape = skillRangePreview(skill);
    if (!shape) return null;
    if (shape.kind === 'circle' && shape.centered === 'target' && !target) return null;
    const length = Math.hypot(direction.x, direction.z);
    return {
      shape,
      x: shape.kind === 'circle' ? (shape.centered === 'target' ? target!.x : origin.x) : origin.x,
      z: shape.kind === 'circle' ? (shape.centered === 'target' ? target!.z : origin.z) : origin.z,
      dirX: length > .001 ? direction.x / length : 0,
      dirZ: length > .001 ? direction.z / length : 1,
      at: 0,
      until: 0,
    };
  }

  private draw(state: PreviewState, now: number): void {
    const { shape } = state;
    if (shape.kind === 'circle') {
      const flash = this.flashState !== null;
      const pulse = flash ? Math.min(1, Math.max(0, (now - this.flashState!.at) / FLASH_MS)) : Math.sin(now / 260) * .12;
      const opacity = flash ? .95 * (1 - pulse * pulse) : .78 + pulse;
      point.set(state.x, GROUND_Y, state.z);
      this.batch.quad('range_circle', point, shape.radius * 2, shape.radius * 2, shape.color, opacity, now / 2200, true);
      return;
    }
    const flash = this.flashState !== null;
    const t = flash ? Math.min(1, Math.max(0, (now - this.flashState!.at) / FLASH_MS)) : 0;
    const opacity = flash ? .95 * (1 - t * t) : .62 + Math.sin(now / 240) * .07;
    const angle = Math.atan2(-state.dirX, -state.dirZ);
    if (shape.kind === 'cone') {
      if (shape.halfAngle !== VOLLEY_HALF_ANGLE) return;
      point.set(state.x, GROUND_Y, state.z);
      this.batch.quad('range_cone', point, shape.radius * 2, shape.radius * 2, shape.color, opacity, angle, true);
    } else {
      point.set(state.x + state.dirX * shape.length * .5, GROUND_Y, state.z + state.dirZ * shape.length * .5);
      this.batch.quad('range_line', point, shape.halfWidth * 2, shape.length, shape.color, opacity, angle, true);
    }
  }

  dispose(): void {
    this.clear();
    this.batch.dispose();
  }
}