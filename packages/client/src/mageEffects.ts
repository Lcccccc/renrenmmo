import * as THREE from 'three';
import { MAGE, VOLLEY_HALF_ANGLE } from '@mmo/shared';
import type { ActiveEffect, MageCast, Point } from '@mmo/shared';
import { SkillParticles } from './skillParticles';
import type { EffectTextureLoader } from './skillParticles';
import type { SkillActor } from './skillEffects';
import { STAFF_FLIGHT_MS, STAFF_RELEASE_MS } from './weaponMotions';
import { BowEffects } from './bowEffects';

type SpellVisual = import('@mmo/shared').SkillId | 'star' | 'bulletRain';
interface SpellActor extends SkillActor {
  staffTip?(out: THREE.Vector3): boolean;
  staffGuide?(out: THREE.Vector3): boolean;
}

/** 复用 Kenney 贴图和固定批次，法术与状态均由可靠消息驱动。 */
export class MageEffects {
  readonly bows = new BowEffects();
  private readonly batch: SkillParticles;
  private readonly actors = new Map<number, { actor: SpellActor; shield: number; shieldColor: number; shieldKnight: boolean; frost: number; cast: MageCast | null; markTarget: number; markUntil: number }>();
  private readonly releases = Array.from({ length: 32 }, () => ({ owner: 0, until: 0, at: 0, skill: 'fireBolt' as SpellVisual, pendingTip: false, from: new THREE.Vector3(), to: new THREE.Vector3() }));
  private readonly point = new THREE.Vector3();
  private readonly auraDir = new THREE.Vector3();
  constructor(scene: THREE.Scene, loader?: EffectTextureLoader) { this.batch = new SkillParticles(scene, loader); }
  track(id: number, actor: SpellActor, effects: readonly ActiveEffect[]): void {
    this.actors.set(id, { actor, shield: 0, shieldColor: 0x9e8cff, shieldKnight: false, frost: 0, cast: null, markTarget: 0, markUntil: 0 }); this.set(id, effects, 0);
  }
  set(id: number, effects: readonly ActiveEffect[], now: number): boolean {
    const entry = this.actors.get(id); if (!entry) return false;
    const shieldFx = effects.filter(e => e.id === 'arcaneShield' || e.id === 'pledge' || e.id === 'holyGuard' || e.id === 'bastion');
    const shield = shieldFx.reduce((until, e) => Math.max(until, e.until), 0);
    entry.shieldColor = shieldFx.some(e => e.id === 'bastion' || e.id === 'holyGuard') ? 0xffd36b
      : shieldFx.some(e => e.id === 'pledge') ? 0xa8ecff : 0xa892ff;
    entry.shieldKnight = shieldFx.some(e => e.id === 'bastion' || e.id === 'holyGuard' || e.id === 'pledge');
    const mark = effects.find(e => e.id === 'mark');
    const broken = entry.shield > now && !shield;
    entry.shield = shield; entry.frost = effects.find(e => e.id === 'frostSlow')?.until ?? 0;
    entry.markTarget = mark?.amount ?? 0;
    entry.markUntil = mark?.until ?? 0;
    return broken;
  }
  cast(id: number, cast: MageCast | null): void { const entry = this.actors.get(id); if (entry) entry.cast = cast; }
  release(id: number, skill: SpellVisual, from: Point, to: Point, now: number, staff = false): void {
    const burst = this.releases.find(b => b.until <= now) ?? this.releases.reduce((a, b) => a.until < b.until ? a : b);
    const pendingTip = staff && (skill === 'star' || skill === 'fireBolt' || skill === 'frostBolt');
    const at = pendingTip ? now + STAFF_RELEASE_MS : now;
    const span = skill === 'arrowRain' || skill === 'bulletRain' ? 3100 : skill === 'whirlwind' ? 1500
      : skill === 'flurry' ? 1400 : skill === 'mark' ? 1100 : skill === 'powerShot' ? 620
      : skill === 'multiShot' ? 700 : skill === 'volleyShot' ? 700 : skill === 'piercingShot' ? 750
      : skill === 'manaFlow' ? 1600 : skill === 'starfall' ? 1150 : skill === 'frostStorm' ? 3000 : skill === 'arcaneBurst' ? 850
      : skill === 'fireBolt' ? 1100 : skill === 'frostBolt' || skill === 'star' ? 560 : 450;
    Object.assign(burst, { owner: id, skill, pendingTip, at, until: at + span });
    burst.from.set(from.x, 1.2, from.z); burst.to.set(to.x, skill === 'arcaneBurst' ? .12 : 1.1, to.z);
  }
  remove(id: number): void {
    this.actors.delete(id);
    this.bows.remove(id);
    for (const b of this.releases) if (b.owner === id) b.until = 0;
  }
  update(now: number, camera: THREE.Camera, selfId: number, selectedId: number, low: boolean, frameTime = performance.now()): void {
    // 法术光点贴着杖头和掌心，近景时过大的镜头偏移会让光点脱离挂点。
    this.batch.begin(camera, .025);
    let enhanced = 0;
    for (const [id, entry] of this.actors) {
      const { actor, cast, shield, frost, markTarget, markUntil } = entry;
      const marked = markTarget !== 0 && markUntil > now;
      if (!actor.alive || !actor.root.parent || !(cast || shield > now || frost > now || marked)) continue;
      if (marked) {
        const target = this.actors.get(markTarget)?.actor;
        if (target?.alive && target.root.parent) {
          const pos = target.root.position, time = now / 1000, pulse = .72 + .28 * Math.sin(time * 5);
          this.point.set(pos.x, .085, pos.z);
          this.batch.quad('circle_03', this.point, 1.9, 1.9, 0x7dffb2, .55 * pulse, time * .7, true);
          this.batch.quad('magic_02', this.point, 2.2, 2.2, 0x9dffd9, .48 * pulse, -time * 1.1, true);
          this.point.set(pos.x, target.height + .55 + .08 * Math.sin(time * 3), pos.z);
          this.batch.quad('circle_03', this.point, 1.05, 1.05, 0xfff3c4, .85 * pulse, 0);
          this.batch.quad('magic_02', this.point, .85, .85, 0x7dffb2, .75, time);
        }
      }
      const priority = id === selfId || id === selectedId;
      if (!priority && enhanced++ >= (low ? 6 : 16)) continue;
      if (cast && now < cast.until) {
        this.point.set(cast.center.x, .09, cast.center.z);
        const star = cast.skill === 'starfall';
        const storm = cast.skill === 'frostStorm';
        const radius = star || storm ? 5 : MAGE.burstRadius;
        const progress = THREE.MathUtils.clamp((now - cast.start) / (cast.until - cast.start), 0, 1);
        if (storm) {
          // 寒霜风暴读条：冰晶法阵由外向内收拢，冰刺沿外圈逐根升起。
          const spin = now / 2300;
          this.batch.quad('frost_field', this.point, radius * 2.15, radius * 2.15, 0x6fc8ff, .42 + .25 * progress, -spin, true);
          this.batch.quad('frost_field', this.point, radius * (1.1 + .5 * progress), radius * (1.1 + .5 * progress),
            0xb8f0ff, .32 + .22 * progress, spin * 1.6, true);
          this.batch.quad('mage_frost', this.point, radius * 2, radius * 2, 0x8fdcff, .22 + .12 * progress, spin * .8, true);
          this.batch.quad('circle_03', this.point, radius * 2 * (.45 + .55 * progress), radius * 2 * (.45 + .55 * progress),
            0xcff4ff, .36 * (1.08 - progress), -now / 1900, true);
          for (let i = 0; i < (low ? 4 : 8); i++) {
            const a = i * Math.PI / 4 + now / 1400;
            const rr = radius * .72;
            const phase = ((now - cast.start) / 900 + i * .17) % 1;
            this.point.set(cast.center.x + Math.cos(a) * rr, .16 + phase * 2.6, cast.center.z + Math.sin(a) * rr);
            this.batch.quad('spark_04', this.point, .26, .78, i % 2 ? 0xbff2ff : 0x7fd4ff, .64 * Math.sin(phase * Math.PI), a);
            this.batch.quad('light_01', this.point, .22, 1.5, 0x9fe6ff, .4 * (1 - phase), a);
          }
          actor.skillAnchor(this.point);
          this.batch.quad('light_01', this.point, .85 + .25 * progress, .85 + .25 * progress, 0x9fe6ff, .35 + .15 * progress, now / 700);
          if (actor.staffGuide?.(this.point)) {
            const charm = .72 + progress * .38;
            this.batch.quad('frost_field', this.point, charm, charm, 0xaeeaff, .58 + .22 * progress, now / 700);
            this.batch.quad('spark_04', this.point, .3 + progress * .1, .5 + progress * .1, 0xe6fbff, .82, -now / 280);
          }
        } else {
          const sigil = radius * (star ? 1.9 : 2);
          this.batch.quad('mage_arcane', this.point, sigil, sigil, 0x9b7cff, .38 + .18 * progress, -now / 2600, true);
          if (star) this.batch.quad('mage_star', this.point, radius * (1 + .55 * progress), radius * (1 + .55 * progress),
            0xffcf6e, .18 + .25 * progress, now / 1500, true);
          this.batch.quad('circle_03', this.point, radius * 2 * (.45 + .55 * progress), radius * 2 * (.45 + .55 * progress),
            star ? 0xffdf8a : 0x9b8cff, .32 * (1.08 - progress), -now / 1800, true);
          this.point.y = .1;
          this.batch.quad('magic_02', this.point, radius * (.5 + .5 * progress), radius * (.5 + .5 * progress),
            star ? 0xffc75e : 0x9b7cff, .25 * progress, now / 1700, true);
          actor.skillAnchor(this.point);
          this.batch.quad('light_01', this.point, .85 + .25 * progress, .85 + .25 * progress, 0xb38cff, .35 + .15 * progress, now / 700);
          if (actor.staffGuide?.(this.point)) {
            const charm = .55 + progress * .35;
            this.batch.quad(star ? 'mage_star' : 'mage_arcane', this.point, charm, charm, star ? 0xffcf6e : 0x9b7cff, .55 + .2 * progress, now / 900);
            this.batch.quad('magic_02', this.point, .34 + progress * .22, .34 + progress * .22, 0x7fdcff, .65, -now / 350);
          }
        }
      }
      if (shield > now) {
        const pos = actor.root.position;
        const pulse = .75 + .25 * Math.sin(now / 180);
        if (entry.shieldKnight) {
          this.point.copy(pos).setY(.078);
          this.batch.quad('paladin_sigil', this.point, 2.5, 2.5, 0xffcf78, .5, now / 5200, true);
          this.batch.quad('circle_03', this.point, 2.15, 2.15, 0xffe07a, .28 + .1 * pulse, -now / 2400, true);
          this.point.copy(pos); this.point.y += actor.height * .55;
          this.batch.quad('paladin_sigil', this.point, actor.height * 1.25, actor.height * 1.25, 0xffcf78, .22 * pulse, -now / 2000);
          this.batch.quad('circle_03', this.point, actor.height * 1.08, actor.height * 1.35, 0x8fe6ff, .28 * pulse, now / 1600);
          for (let i = 0; i < (low ? 1 : 2); i++) {
            const angle = now / 900 + i * Math.PI;
            this.auraDir.set(Math.sin(angle), 0, Math.cos(angle));
            this.point.copy(pos).addScaledVector(this.auraDir, .48);
            this.point.y += actor.height * .52;
            this.batch.quad('slash_02', this.point, actor.height * .95, actor.height * 1.15, i ? 0x9fe8ff : 0xffe37a,
              .36 + .16 * pulse, i ? Math.PI : 0, false, this.auraDir);
          }
        } else {
          this.point.copy(pos).setY(.078);
          this.batch.quad('mage_arcane', this.point, 2.15, 2.15, 0x9b7cff, .46, -now / 3800, true);
          this.batch.quad('circle_03', this.point, 1.85, 1.85, 0x63d4ff, .3 * pulse, now / 2200, true);
          this.point.copy(pos); this.point.y += actor.height * .55;
          this.batch.quad('magic_02', this.point, actor.height * 1.2, actor.height * 1.42, 0x9b7cff, .34 * pulse, now / 1700);
          this.batch.quad('circle_03', this.point, actor.height * 1.05, actor.height * 1.32, 0x63d4ff, .28 * pulse, -now / 2400);
          for (let i = 0; i < (low ? 2 : 3); i++) {
            const angle = now / 700 + i * Math.PI * 2 / 3;
            this.point.set(pos.x + Math.sin(angle) * .42, pos.y + .25 + actor.height * .55 + Math.cos(now / 500 + i) * .2,
              pos.z + Math.cos(angle) * .42);
            this.batch.quad('light_01', this.point, .24, .24, i % 2 ? 0x63d4ff : 0x9b7cff, .55 * pulse, angle);
          }
        }
      }
      if (frost > now) {
        this.point.copy(actor.root.position); this.point.y += .08;
        this.batch.quad('mage_frost', this.point, 1.8, 1.8, 0x8fdcff, .42, -now / 1800, true);
        this.batch.quad('circle_03', this.point, 1.6, 1.6, 0x63d4ff, .35, now / 1300, true);
      }
    }
    let count = 0;
    for (const b of this.releases) {
      if (now >= b.until) continue;
      if (b.pendingTip) {
        // 发射前光点跟随真实杖头，发射后锁定起点，避免跑动把弹道拖弯。
        const actor = this.actors.get(b.owner)?.actor;
        if (actor?.alive && actor.staffTip?.(this.point)) b.from.copy(this.point);
        if (now < b.at) {
          if (++count <= (low ? 10 : 24)) this.batch.quad('light_01', b.from, .48, .48, 0xb6ebff, .8, 0);
          continue;
        }
        b.pendingTip = false;
      }
      if (++count > (low ? 10 : 24)) continue;
      const t = Math.max(0, (now - b.at) / (b.until - b.at));
      if (b.skill === 'mark') {
        const fade = Math.max(0, 1 - t * t);
        const grow = Math.min(1, t * 1.8);
        this.point.set(b.to.x, .09, b.to.z);
        this.batch.quad('circle_03', this.point, 1.1 + grow * 1.5, 1.1 + grow * 1.5, 0x7dffb2, .75 * fade, t * 2, true);
        this.batch.quad('magic_02', this.point, 1.7 + grow * 1.1, 1.7 + grow * 1.1, 0x9dffd9, .62 * fade, -t * 1.6, true);
        this.point.set(b.to.x, 1.2 + grow * .35, b.to.z);
        this.batch.quad('magic_02', this.point, 1.45, 1.45, 0x7dffb2, .9 * fade, t * 2.4);
        this.batch.quad('circle_03', this.point, 1.0, 1.0, 0xfff3c4, .9 * fade, 0);
        for (let i = 0; i < (low ? 3 : 6); i++) {
          const angle = i * Math.PI / 3 + t * .8;
          this.point.set(b.to.x + Math.cos(angle) * (.5 + grow * .7), .25 + grow * .9, b.to.z + Math.sin(angle) * (.5 + grow * .7));
          this.batch.quad('spark_04', this.point, .3, .58, 0xfff3c4, .9 * fade, angle);
        }
      } else if (b.skill === 'powerShot') {
        const dx = b.to.x - b.from.x, dz = b.to.z - b.from.z;
        const range = Math.max(.6, Math.hypot(dx, dz));
        const sx = dx / range, sz = dz / range;
        const fade = Math.max(0, 1 - t * 1.15);
        const length = Math.max(.6, range * Math.min(1, .18 + t * 2.6));
        const lineAngle = Math.atan2(-sx, -sz);
        this.point.set(b.from.x + sx * length * .5, .14, b.from.z + sz * length * .5);
        this.batch.quad('ranger_shot', this.point, 4.2, length * 1.08, 0x8dffc0, .92 * fade, lineAngle, true);
        this.batch.quad('ranger_shot', this.point, 1.7, length * 1.08, 0xfff7d6, .7 * fade, lineAngle, true);
        this.point.set(b.from.x + sx * length * .5, 1.02, b.from.z + sz * length * .5);
        this.batch.quad('slash_02', this.point, .95, length, 0x7dffb2, .58 * fade, lineAngle, true);
        this.batch.quad('slash_02', this.point, .36, length, 0xfff3c4, .95 * fade, lineAngle, true);
        this.point.set(b.from.x, 1.22, b.from.z);
        this.batch.quad('magic_02', this.point, .9 + t * .8, .9 + t * .8, 0x7dffb2, .82 * Math.max(0, 1 - t * 2.4), t * 3);
        this.point.set(b.to.x, .1, b.to.z);
        this.batch.quad('circle_03', this.point, 1 + t * 2.4, 1 + t * 2.4, 0x7dffb2, .8 * fade, t * 2, true);
        this.point.set(b.to.x, 1.15, b.to.z);
        this.batch.quad('magic_02', this.point, 1.7, 1.7, 0xfff3c4, .8 * fade, t * 2);
      } else if (b.skill === 'multiShot') {
        const dx = b.to.x - b.from.x, dz = b.to.z - b.from.z;
        const range = Math.max(.6, Math.hypot(dx, dz));
        const base = Math.atan2(dx, dz);
        const fade = Math.max(0, 1 - t * 1.1);
        const rays = low ? 3 : 5;
        for (let i = 0; i < rays; i++) {
          const offset = (i / (rays - 1) - .5) * .62;
          const angle = base + offset, sx = Math.sin(angle), sz = Math.cos(angle);
          const length = Math.max(.6, range * Math.min(1, .16 + t * 2.2) * (1 - Math.abs(offset) * .28));
          this.point.set(b.from.x + sx * length * .5, .12, b.from.z + sz * length * .5);
          this.batch.quad('ranger_shot', this.point, 1.9, length * 1.08, i % 2 ? 0xfff3c4 : 0x8dffc0, .92 * fade, Math.atan2(-sx, -sz), true);
          this.point.set(b.from.x + sx * length * .5, 1.02 - Math.abs(offset) * .1, b.from.z + sz * length * .5);
          this.batch.quad('slash_02', this.point, .58, length, i % 2 ? 0xfff3c4 : 0x7dffb2, .86 * fade, Math.atan2(-sx, -sz), true);
        }
        this.point.set(b.from.x, 1.22, b.from.z);
        this.batch.quad('magic_02', this.point, 1.0 + t * .7, 1.0 + t * .7, 0xfff3c4, .85 * Math.max(0, 1 - t * 2), t * 2);
        this.point.set(b.to.x, .09, b.to.z);
        this.batch.quad('circle_03', this.point, .9 + t * 1.8, .9 + t * 1.8, 0x7dffb2, .7 * fade, -t, true);
      } else if (b.skill === 'flurry') {
        const dx = b.to.x - b.from.x, dz = b.to.z - b.from.z;
        const range = Math.max(.6, Math.hypot(dx, dz));
        const sx = dx / range, sz = dz / range;
        const lineAngle = Math.atan2(-sx, -sz);
        for (let i = 0; i < 3; i++) {
          const age = (now - b.at) - i * 400;
          if (age < 0 || age >= 400) continue;
          const u = age / 400, fade = Math.max(0, 1 - u);
          const length = Math.max(.6, range * Math.min(1, .22 + u * 2.6));
          this.point.set(b.from.x + sx * length * .5, .14, b.from.z + sz * length * .5);
          this.batch.quad('ranger_shot', this.point, 3.4, length * 1.08, i === 2 ? 0xfff3c4 : 0x8dffc0, .92 * fade, lineAngle, true);
          this.batch.quad('ranger_shot', this.point, 1.4, length * 1.08, 0xfff7d6, .62 * fade, lineAngle, true);
          this.point.set(b.from.x + sx * length * .5, 1.02, b.from.z + sz * length * .5);
          this.batch.quad('slash_02', this.point, .68, length, 0x7dffb2, .58 * fade, lineAngle, true);
          this.batch.quad('slash_02', this.point, .28, length, 0xfff3c4, .95 * fade, lineAngle, true);
          this.point.set(b.to.x, .09 + i * .004, b.to.z);
          this.batch.quad('circle_03', this.point, .9 + u * 1.6, .9 + u * 1.6, 0x7dffb2, .8 * fade, i + u, true);
        }
        const fade = Math.max(0, 1 - t * t);
        this.point.set(b.from.x, .09, b.from.z);
        this.batch.quad('magic_02', this.point, 1.7, 1.7, 0x9dffd9, .35 * fade, -t * 5, true);
        this.point.set(b.from.x, 1.15, b.from.z);
        this.batch.quad('magic_02', this.point, 1.1, 1.1, 0x7dffb2, .6 * fade, t * 4);
      } else if (b.skill === 'volleyShot') {
        const dx = b.to.x - b.from.x, dz = b.to.z - b.from.z;
        const range = Math.max(1, Math.hypot(dx, dz));
        const base = Math.atan2(dx, dz);
        const rays = low ? 3 : 7;
        const head = Math.max(.4, range * Math.min(1, t * 1.5));
        const fade = Math.max(0, 1 - t * t);
        for (let i = 0; i < rays; i++) {
          const offset = (i / (rays - 1) - .5) * 2 * VOLLEY_HALF_ANGLE;
          const angle = base + offset, sx = Math.sin(angle), sz = Math.cos(angle);
          this.point.set(b.from.x + sx * range * .5, .12, b.from.z + sz * range * .5);
          this.batch.quad('ranger_shot', this.point, 2.4, range * 1.08, 0x7df5b0, .9 * fade, Math.atan2(-sx, -sz), true);
          this.point.set(b.from.x + sx * range * .5, .1, b.from.z + sz * range * .5);
          this.batch.quad('slash_02', this.point, .52, range, 0x7df5b0, .58 * fade, Math.atan2(-sx, -sz), true);
          this.batch.quad('slash_02', this.point, .22, range, 0xfff3c4, .75 * fade, Math.atan2(-sx, -sz), true);
          for (let j = 0; j < 3; j++) {
            const dist = Math.max(.2, head - j * .5);
            this.point.set(b.from.x + sx * dist, 1 - j * .05, b.from.z + sz * dist);
            this.batch.quad('light_01', this.point, j ? .26 : .42, j ? .26 : .46,
              j ? 0x7df5b0 : 0xfff3c4, fade * (1 - j * .22));
          }
        }
      } else if (b.skill === 'piercingShot') {
        const dx = b.to.x - b.from.x, dz = b.to.z - b.from.z;
        const range = Math.max(1, Math.hypot(dx, dz));
        const sx = dx / range, sz = dz / range;
        const fade = Math.max(0, 1 - t * t);
        const length = range * Math.min(1, .2 + t * 1.9);
        this.point.set(b.from.x + sx * length * .5, .13, b.from.z + sz * length * .5);
        this.batch.quad('ranger_shot', this.point, 4.8, length * 1.08, 0x7bffd0, .94 * fade, Math.atan2(-sx, -sz), true);
        this.batch.quad('ranger_shot', this.point, 2.0, length * 1.08, 0xfff7d6, .7 * fade, Math.atan2(-sx, -sz), true);
        this.point.set(b.from.x + sx * length * .5, .1, b.from.z + sz * length * .5);
        this.batch.quad('slash_02', this.point, .85, length, 0x7bffd0, .62 * fade, Math.atan2(-sx, -sz), true);
        this.batch.quad('slash_02', this.point, .3, length, 0xfff3c4, .9 * fade, Math.atan2(-sx, -sz), true);
        const head = Math.min(1, t * 2.4);
        const samples = low ? 5 : 12;
        for (let i = 0; i < samples; i++) {
          const k = Math.max(0, head - i * .04);
          this.point.set(b.from.x + dx * k, 1.02, b.from.z + dz * k);
          this.batch.quad('light_01', this.point, i ? .32 : .58, i ? .24 : .42,
            i ? 0x7bffd0 : 0xfff4c9, fade * (1 - i / (samples + 2)));
        }
        if (t < .55) {
          this.point.set(b.to.x, .7, b.to.z);
          this.batch.quad('magic_02', this.point, 1.2 + t * 1.4, 1.2 + t * 1.4,
            0x9dffd9, .65 * (1 - t / .55), t * 2);
        }
      } else if (b.skill === 'starfall' || b.skill === 'frostStorm') {
        const radius = 5;
        const fade = Math.max(0, 1 - t * t);
        if (b.skill === 'frostStorm') {
          // 寒霜风暴：类似冰女极寒领域，寒冰法阵持续旋转并在范围内反复炸出冰晶与冰柱。
          const env = Math.min(1, t * 6) * Math.min(1, (1 - t) * 4);
          const spin = t * 3.2;
          this.point.copy(b.to).setY(.085);
          this.batch.quad('frost_field', this.point, radius * 2.25, radius * 2.25, 0x5db8ff, .64 * env, spin, true);
          this.batch.quad('frost_field', this.point, radius * 1.45, radius * 1.45, 0xb8f0ff, .46 * env, -spin * 1.7, true);
          this.batch.quad('mage_frost', this.point, radius * 2, radius * 2, 0x6fcfff, .28 * env, -spin, true);
          this.batch.quad('circle_03', this.point, radius * (1.5 + t * 1), radius * (1.5 + t * 1), 0xcff4ff, .55 * env, 0, true);
          // 环绕的冰风弧光，让风暴有旋转抬升的动感。
          for (let i = 0; i < (low ? 2 : 5); i++) {
            const angle = t * 7 + i * Math.PI * 2 / 5;
            this.point.copy(b.to).setY(.06);
            this.batch.quad('slash_02', this.point, radius * 1.75, radius * 1.75, i % 2 ? 0x9fe6ff : 0x5db8ff,
              .34 * env, angle, true);
          }
          const count = low ? 7 : 18;
          for (let i = 0; i < count; i++) {
            const angle = i * 2.399;
            const r = radius * Math.sqrt((i + .5) / count);
            const x = b.to.x + Math.cos(angle) * r, z = b.to.z + Math.sin(angle) * r;
            const u = (t * 2.8 + i * .29) % 1;
            const pulse = Math.sin(Math.PI * u) * env;
            if (pulse <= .02) continue;
            const grow = 1 - (1 - u) ** 2;
            this.point.set(x, .09, z);
            this.batch.quad('circle_03', this.point, .55 + grow * 1.9, .55 + grow * 1.9, 0x9fe6ff, .58 * pulse, u * 2, true);
            // 炸起的冰晶与竖直冰柱。
            this.point.set(x, .35 + grow * 1.15, z);
            this.batch.quad('mage_frost', this.point, .55 + pulse * 1.25, .7 + pulse * 1.7, 0xaeeaff, .82 * pulse, angle + u * 1.4);
            this.point.set(x, .25 + grow * 1.55, z);
            this.batch.quad('spark_04', this.point, .34, 1.15 + grow * 1.35, 0xdcf8ff, .72 * pulse, angle * .7);
            this.batch.quad('light_01', this.point, .2 + pulse * .16, 1.7 + pulse * 1.8, 0x7fd4ff, .38 * pulse, 0);
            for (let j = 0; j < (low ? 0 : 2); j++) {
              this.point.set(x + Math.cos(angle + j * 1.8) * .35, .2 + u * 2.9, z + Math.sin(angle + j * 1.8) * .35);
              this.batch.quad('spark_04', this.point, .18 + pulse * .1, .34 + pulse * .14, 0xcff6ff, .78 * pulse, angle + u + j);
            }
          }
          if (t < .3) {
            const k = 1 - t / .3;
            this.point.set(b.to.x, .1, b.to.z);
            this.batch.quad('circle_03', this.point, radius * (1 + t * 3), radius * (1 + t * 3), 0xe0f8ff, .7 * k, 0, true);
            this.point.set(b.to.x, 1.1, b.to.z);
            this.batch.quad('frost_field', this.point, 5 + t * 4, 5 + t * 4, 0xb8f0ff, .55 * k, t * 4);
          }
        } else {
          this.point.copy(b.to).setY(.085);
          this.batch.quad('mage_arcane', this.point, radius * 2, radius * 2, 0x9b7cff, .42 * Math.min(1, (1 - t) * 5), t * 1.6, true);
          this.batch.quad('mage_star', this.point, radius * 1.5, radius * 1.5, 0xffcb66, .34 * fade, -t * 3.4, true);
          this.batch.quad('circle_03', this.point, radius * (1.4 + t * 1.2), radius * (1.4 + t * 1.2), 0xffd98a, .52 * fade, 0, true);
          const count = low ? 5 : 12;
          for (let i = 0; i < count; i++) {
            const phase = (t * 2.4 + i * .137) % 1;
            const angle = i * 2.399;
            const r = radius * Math.sqrt((i % 9 + .5) / 9);
            const x = b.to.x + Math.cos(angle) * r, z = b.to.z + Math.sin(angle) * r;
            this.point.set(x, .15 + 6.2 * (1 - phase), z);
            this.batch.quad('mage_star', this.point, 1.0 + phase * .8, 1.4 + phase * .8, 0xffd27a, .72 * Math.min(1, phase * 3.5), (phase - .5) * 1.2);
            this.batch.quad('light_01', this.point, .28, 2.6, i % 2 ? 0xffdf96 : 0xb08cff, .42 * fade);
            this.point.set(x, .1, z);
            this.batch.quad('circle_03', this.point, .7 + phase * 1.8, .7 + phase * 1.8, 0xffe09a, .5 * fade, phase * 2, true);
          }
          if (t > .42) {
            const k = Math.min(1, (t - .42) / .58);
            this.point.set(b.to.x, .12, b.to.z);
            this.batch.quad('mage_star', this.point, radius * (.6 + k * .9), radius * (.6 + k * .9), 0xffd27a, .6 * (1 - k), t * 4);
            this.batch.quad('light_01', this.point, 4.4 * (1 - k * .3), 5.8 * (1 - k * .2), 0xffe6b8, .42 * (1 - k));
          }
        }
      } else if (b.skill === 'arrowRain' || b.skill === 'bulletRain') {
        const radius = 4, tint = b.skill === 'bulletRain' ? 0xffb95c : 0x75efbd;
        this.point.copy(b.to).setY(.09);
        this.batch.quad('magic_02', this.point, radius * 2, radius * 2, tint, .6 * Math.min(1, (1-t)*6), t * 1.5, true);
        for (let i = 0; i < (low ? 6 : 16); ++i) {
          const phase = (t * 4 + (i % 4)*.09) % 1;
          const r = radius * Math.sqrt((i * 7 % 16) / 16);
          this.point.set(b.to.x + r * Math.cos(i * 2.4), .1 + 7 * (1-phase*phase), b.to.z + r * Math.sin(i * 2.4));
          this.batch.quad('light_01', this.point, .16, 2, tint, .85 * Math.min(1,(1-t)*9));
        }
      } else if (b.skill === 'whirlwind' || b.skill === 'holyShock' || b.skill === 'taunt' || b.skill === 'warTaunt' || b.skill === 'bastion' || b.skill === 'blessing' || b.skill === 'haste' || b.skill === 'rend') {
        const spin = b.skill === 'whirlwind';
        const paladin = b.skill === 'holyShock' || b.skill === 'taunt' || b.skill === 'bastion' || b.skill === 'blessing';
        const warrior = b.skill === 'warTaunt' || b.skill === 'rend';
        const targetCentered = b.skill === 'holyShock' || b.skill === 'taunt' || b.skill === 'blessing' || b.skill === 'rend';
        const caster = this.actors.get(b.owner)?.actor.root.position;
        const pos = targetCentered ? b.to : caster ?? b.from;
        const radius = spin ? 3 : b.skill === 'taunt' || b.skill === 'warTaunt' ? 6 : b.skill === 'bastion' || b.skill === 'blessing' ? 8 : b.skill === 'rend' ? 2.4 : 3;
        const fade = 1 - t * t;
        this.point.set(pos.x, .09, pos.z);
        if (paladin) {
          // 圣光范围用细外圈标明 6~8 米覆盖，内部纹章保持克制大小，避免叠加成一整片白色。
          const sigil = b.skill === 'blessing' || b.skill === 'bastion' ? 3.8 + t * 1.2 : b.skill === 'taunt' ? 4.6 + t * .9 : 3.4 + t * .8;
          this.batch.quad('circle_03', this.point, radius * 2 * Math.sqrt(.25 + t * .75), radius * 2 * Math.sqrt(.25 + t * .75), 0xffd46a, .42 * fade, -t * 5, true);
          this.batch.quad('paladin_sigil', this.point, sigil, sigil, 0xffcf78, .58 * fade, t * 4, true);
          this.batch.quad('circle_03', this.point, sigil * .9, sigil * .9, 0xffe37a, .4 * fade, -t * 9, true);
          this.point.y = .8 + t * .7;
          this.batch.quad('light_01', this.point, .8 + (1 - t) * .7, 1.2 + (1 - t) * 1.2, 0xffe2a0, .55 * fade, t * 2);
          for (let i = 0; i < (low ? 1 : 2); i++) {
            this.batch.quad('slash_02', this.point, 2.0 * (.5 + (1 - t)), 2.8 * (.5 + (1 - t)), i ? 0x9fe8ff : 0xffe37a,
              .5 * fade, (i ? .7 : -.7) + t * .6);
          }
        } else if (warrior) {
          const small = b.skill === 'rend' ? .8 : 1;
          this.batch.quad('warrior_sigil', this.point, radius * small, radius * small, 0xff9a70, .72 * fade, -t * 5, true);
          this.batch.quad('circle_03', this.point, radius * .82, radius * .82, 0xff572f, .55 * fade, t * 9, true);
          for (let i = 0; i < (low ? 3 : 7); i++) {
            const a = i * 2.4 + t * 5;
            this.point.set(pos.x + Math.cos(a) * radius * .35, .25 + t * 1.5 + (i % 3) * .18, pos.z + Math.sin(a) * radius * .35);
            this.batch.quad('flame_05', this.point, .45, .95, i % 2 ? 0xff5a2e : 0xffa347, .65 * fade, a);
          }
          if (b.skill === 'rend') {
            this.point.set(pos.x, .75 + t * .3, pos.z);
            this.batch.quad('slash_02', this.point, 2.2 * (.5 + (1 - t)), 2.6 * (.5 + (1 - t)), 0xff3848, .8 * fade, -.75 + t);
            this.batch.quad('slash_02', this.point, 2.0 * (.5 + (1 - t)), 2.4 * (.5 + (1 - t)), 0xffb0a0, .55 * fade, .85 - t);
          }
        } else if (b.skill === 'haste') {
          this.batch.quad('circle_03', this.point, radius * 2, radius * 2, 0x8dffb0, .65 * fade, t * 18, true);
          this.batch.quad('magic_02', this.point, radius * 1.64, radius * 1.64, 0x9effc2, .42 * fade, -t * 12, true);
          for (let i = 0; i < (low ? 2 : 4); i++) {
            const a = i * 1.57 + t * 6;
            this.point.set(pos.x + Math.cos(a) * radius * .4, .6 + t * .6, pos.z + Math.sin(a) * radius * .4);
            this.batch.quad('slash_02', this.point, .9, 1.5, 0xc8ffd8, .55 * fade, a);
          }
        } else {
          this.batch.quad('magic_02', this.point, radius * 2, radius * 2, 0xff7636, .7 * fade, t * 18, true);
          this.batch.quad('circle_03', this.point, radius * 1.8, radius * 1.8, 0xffc16b, .6 * fade, -t * 14, true);
          for (let i = 0; i < (low ? 4 : 12); i++) {
            const angle = t * 6 * Math.PI - i * .13;
            this.point.set(pos.x + 2.4 * Math.sin(angle), .8 + .3 * Math.cos(angle), pos.z + 2.4 * Math.cos(angle));
            this.batch.quad('light_01', this.point, .75, .42, 0xff9a3e, (1 - t * t) * (1 - i / 12));
          }
        }
      } else if (b.skill === 'arcaneBurst') {
        const fade = Math.max(0, 1 - t * t);
        this.point.copy(b.to).setY(.085);
        this.batch.quad('mage_arcane', this.point, 5.2 * (.55 + t * .75), 5.2 * (.55 + t * .75), 0x9b7cff, .55 * (1 - t), t * 2.4, true);
        this.batch.quad('mage_star', this.point, 3.4 * (.35 + t * 1.0), 3.4 * (.35 + t * 1.0), 0xb08cff, .42 * fade, -t * 3, true);
        this.batch.quad('circle_03', this.point, 2 + t * 6, 2 + t * 6, 0x9b8cff, .6 * (1 - t), 0, true);
        this.point.y = .9 + t * .5;
        this.batch.quad('slash_02', this.point, 4.6 * (.4 + t), 4.2 * (.4 + t), 0xb08cff, .58 * fade, -.65 + t);
        this.batch.quad('slash_02', this.point, 4.2 * (.4 + t), 4.8 * (.4 + t), 0x7fd8ff, .48 * fade, .65 - t);
        this.batch.quad('light_01', this.point, 2.7 * (1 - t * .7), 2.7 * (1 - t * .7), 0xd2bcff, .55 * (1 - t));
      } else if (b.skill === 'fireBolt' || b.skill === 'frostBolt' || b.skill === 'star') {
        const isFire = b.skill === 'fireBolt', isFrost = b.skill === 'frostBolt';
        const art = isFire ? 'mage_fire' : isFrost ? 'mage_frost' : 'mage_star';
        const trailColor = isFire ? 0xffa24a : isFrost ? 0x8fe6ff : 0xffe29a;
        const artTint = isFire ? 0xffc27a : isFrost ? 0xaeeaff : 0xffe2a0;
        const travel = Math.min(1, Math.max(0, (now - b.at) / STAFF_FLIGHT_MS));
        if (travel < 1) {
          this.point.lerpVectors(b.from, b.to, travel);
          const size = (isFire ? 1.55 : isFrost ? 1.4 : 1.15) * (1 + .06 * Math.sin(now / 40));
          this.batch.quad(art, this.point, size, size * 1.08, artTint, .88, isFire ? now / 140 : -now / 380);
          for (let i = 1; i <= (low ? 2 : 5); i++) {
            this.point.lerpVectors(b.from, b.to, Math.max(0, travel - i * .055));
            this.point.y += Math.sin(i * 1.7) * .05;
            this.batch.quad('light_01', this.point, .4 - i * .045, .4 - i * .045, trailColor, (1 - travel) * .5 / i + .05, i);
            if (isFire && i <= 2) this.batch.quad('flame_05', this.point, .55, .78, 0xff8638, (1 - travel) * .48 / i, i * .6);
            if (isFrost && i <= 2) this.batch.quad('spark_04', this.point, .26, .48, 0xaeeaff, (1 - travel) * .55 / i, i * .5);
            if (!isFire && !isFrost && i <= 2) this.batch.quad('spark_04', this.point, .28, .5, 0xfff0bf, (1 - travel) * .55 / i, i * .4);
          }
        } else {
          const impactT = Math.min(1, Math.max(0, (now - b.at - STAFF_FLIGHT_MS) / Math.max(1, b.until - b.at - STAFF_FLIGHT_MS)));
          if (isFire) {
            // 灼焰弹命中：参考火女光击阵，地面火环炸开并升起一道冲天火柱。
            const grow = 1 - (1 - impactT) ** 2;
            const fade = Math.max(0, 1 - impactT * impactT);
            const rise = Math.min(1, impactT * 7);
            this.point.set(b.to.x, .085, b.to.z);
            this.batch.quad('mage_fire', this.point, 1.8 + grow * 3.4, 1.8 + grow * 3.4, 0xffb05a, .78 * Math.max(0, 1 - impactT * 1.1), impactT * 1.8, true);
            this.batch.quad('circle_03', this.point, 1.2 + grow * 4.4, 1.2 + grow * 4.4, 0xff8a2e, .68 * Math.max(0, 1 - impactT * 1.05), -impactT * 2.6, true);
            const height = 1.4 + rise * 5.6, width = 1.9 + rise * 1.05;
            this.point.set(b.to.x, .08 + height * .5, b.to.z);
            this.batch.quad('fire_pillar', this.point, width, height, 0xffd6a0, .94 * fade, 0);
            this.batch.quad('fire_pillar', this.point, width * .56, height * .9, 0xfff0cc, .62 * fade * (1 - impactT * .35), 0);
            this.point.set(b.to.x, 1.15 + rise * .8, b.to.z);
            this.batch.quad('light_01', this.point, 1.35 + grow * 1.1, 1.35 + grow * 1.1, 0xffd9a0, .36 * fade);
            const tongues = low ? 4 : 9;
            for (let i = 0; i < tongues; i++) {
              const a = i * 2.399 + impactT * 1.1;
              const rr = .45 + (i % 4) * .32 + grow * .35;
              this.point.set(b.to.x + Math.cos(a) * rr, .22 + grow * 1.3 + (i % 3) * .25, b.to.z + Math.sin(a) * rr);
              this.batch.quad('flame_05', this.point, .46 + rise * .25, .85 + rise * .55, i % 2 ? 0xff8a3d : 0xffb24a, .7 * fade, a);
            }
            for (let i = 0; i < (low ? 5 : 11); i++) {
              const a = i * 1.7 + .4;
              const ph = (impactT * 2.2 + i * .13) % 1;
              const rr = .32 + (i % 5) * .22;
              this.point.set(b.to.x + Math.cos(a) * rr, .15 + ph * 4.6, b.to.z + Math.sin(a) * rr);
              this.batch.quad('spark_04', this.point, .2 + ph * .12, .36 + ph * .2, i % 3 ? 0xffb347 : 0xffe2a0, .78 * fade * (1 - ph * .4), a + ph * 2);
            }
          } else {
            const grow = 1 - (1 - impactT) ** 2;
            this.point.copy(b.to).setY(.09);
            this.batch.quad(art, this.point, 1.8 + grow * 2.2, 1.8 + grow * 2.2, artTint, (1 - impactT) * .85, impactT * 2);
            this.batch.quad('circle_03', this.point, 1.0 + grow * 2.4, 1.0 + grow * 2.4, trailColor, (1 - impactT) * .55, 0, true);
            this.batch.quad('light_01', this.point, 1.1 + grow * 1.2, 1.1 + grow * 1.2, artTint, (1 - impactT) * .32, 0);
            if (isFrost) this.batch.quad('magic_02', this.point, 1.6 + grow * 1.4, 1.6 + grow * 1.4, 0x7fdcff, (1 - impactT) * .35, impactT * 2);
          }
        }
      } else if (b.skill === 'manaFlow') {
        const caster = this.actors.get(b.owner)?.actor;
        const pos = caster?.root.position ?? b.from;
        const fade = Math.min(1, (now - b.at) / 140) * Math.min(1, (b.until - now) / 280);
        this.point.set(pos.x, .085, pos.z);
        this.batch.quad('mage_arcane', this.point, 2.4, 2.4, 0x8c78ff, .42 * fade, (now - b.at) / 900, true);
        this.batch.quad('circle_03', this.point, 2.0, 2.0, 0x63b8ff, .34 * fade, -(now - b.at) / 700, true);
        const streams = low ? 4 : 8;
        for (let i = 0; i < streams; i++) {
          const phase = ((now - b.at) / 950 + i / streams) % 1;
          const angle = i * 1.9 + (now - b.at) / 800;
          const r = .62 + .22 * Math.sin(phase * Math.PI);
          this.point.set(pos.x + Math.cos(angle) * r, .2 + phase * (caster?.height ?? 1.8) * 1.55, pos.z + Math.sin(angle) * r);
          this.batch.quad('light_01', this.point, .34 * (1 - phase * .35), 1.15, i % 2 ? 0x6fb0ff : 0x9b7cff, .85 * fade * (1 - phase * .25), phase * 3.5);
          this.batch.quad('spark_04', this.point, .26, .52, 0xbfd6ff, .72 * fade * (1 - phase), phase * 2 + i);
        }
      } else if (b.skill !== 'arcaneShield') {
        this.point.copy(b.to);
        const hue = b.skill === 'backstep' ? 0x71f7a9 : 0xffce6a;
        this.batch.quad('magic_02', this.point, .7+t, .7+t, hue, 1-t*t, t*2);
      }
    }
    this.batch.clearCameraOffset();
    this.bows.setFocus(selfId, selectedId);
    this.bows.update(this.batch, low, frameTime);
    this.batch.end();
  }
  dispose(): void { this.actors.clear(); this.bows.remove(); this.batch.dispose(); }
}
