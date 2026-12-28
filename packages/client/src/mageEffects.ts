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
  private readonly actors = new Map<number, { actor: SpellActor; shield: number; shieldColor: number; frost: number; cast: MageCast | null; markTarget: number; markUntil: number }>();
  private readonly releases = Array.from({ length: 32 }, () => ({ owner: 0, until: 0, at: 0, skill: 'fireBolt' as SpellVisual, pendingTip: false, from: new THREE.Vector3(), to: new THREE.Vector3() }));
  private readonly point = new THREE.Vector3();
  constructor(scene: THREE.Scene, loader?: EffectTextureLoader) { this.batch = new SkillParticles(scene, loader); }
  track(id: number, actor: SpellActor, effects: readonly ActiveEffect[]): void {
    this.actors.set(id, { actor, shield: 0, shieldColor: 0x9e8cff, frost: 0, cast: null, markTarget: 0, markUntil: 0 }); this.set(id, effects, 0);
  }
  set(id: number, effects: readonly ActiveEffect[], now: number): boolean {
    const entry = this.actors.get(id); if (!entry) return false;
    const shieldFx = effects.filter(e => e.id === 'arcaneShield' || e.id === 'pledge' || e.id === 'holyGuard' || e.id === 'bastion');
    const shield = shieldFx.reduce((until, e) => Math.max(until, e.until), 0);
    entry.shieldColor = shieldFx.some(e => e.id === 'bastion' || e.id === 'holyGuard') ? 0xffd36b
      : shieldFx.some(e => e.id === 'pledge') ? 0xa8ecff : 0x9e8cff;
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
      : skill === 'starfall' ? 900 : skill === 'arcaneBurst' ? 700 : 450;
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
        const radius = cast.skill === 'starfall' ? 5 : MAGE.burstRadius;
        const progress = THREE.MathUtils.clamp((now - cast.start) / (cast.until - cast.start), 0, 1);
        this.batch.quad('circle_03', this.point, radius * 2, radius * 2, 0xb58cff, .55, 0, true);
        this.batch.quad('magic_02', this.point, radius * 2 * progress, radius * 2 * progress, 0xddb7ff, .5, -now / 1800, true);
        actor.skillAnchor(this.point);
        this.batch.quad('light_01', this.point, .7, .7, 0xc793ff, .6, now / 700);
        if (actor.staffGuide?.(this.point))
          this.batch.quad('magic_02', this.point, .32 + progress * .24, .32 + progress * .24, 0x88dbff, .8, -now / 350);
      }
      if (shield > now) {
        const shieldColor = entry.shieldColor;
        const glow = shieldColor === 0x9e8cff ? 0xb797ff : shieldColor === 0xa8ecff ? 0xc8f6ff : 0xffe6a0;
        this.point.copy(actor.root.position); this.point.y += actor.height * .55;
        this.batch.quad('circle_03', this.point, actor.height * 1.1, actor.height * 1.35, shieldColor, .4, now / 2500);
        this.point.copy(actor.root.position); this.point.y += .06;
        this.batch.quad('magic_02', this.point, 1.8, 1.8, glow, .35, -now / 2300, true);
      }
      if (frost > now) {
        this.point.copy(actor.root.position); this.point.y += .08;
        this.batch.quad('magic_02', this.point, 1.4, 1.4, 0x83dcff, .45, 0, true);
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
      const color = b.skill === 'fireBolt' ? 0xff923e : b.skill === 'frostBolt' ? 0x80ddff : b.skill === 'star' ? 0xffe49a : 0xbf96ff;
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
      } else if (b.skill === 'starfall' || b.skill === 'arrowRain' || b.skill === 'bulletRain') {
        const star = b.skill === 'starfall', radius = star ? 5 : 4;
        const tint = star ? 0xb3a0ff : b.skill === 'bulletRain' ? 0xffb95c : 0x75efbd;
        this.point.copy(b.to).setY(.09);
        this.batch.quad('magic_02', this.point, radius * 2, radius * 2, tint, .6 * Math.min(1, (1-t)*6), t * 1.5, true);
        for (let i = 0; i < (low ? 6 : 16); ++i) {
          const phase = (t * (star ? 1 : 4) + (i % 4)*.09) % 1;
          const r = radius * Math.sqrt((i * 7 % 16) / 16);
          this.point.set(b.to.x + r * Math.cos(i * 2.4), .1 + 7 * (1-phase*phase), b.to.z + r * Math.sin(i * 2.4));
          this.batch.quad('light_01', this.point, star ? .75 : .14, 2, tint, .85 * Math.min(1,(1-t)*9));
        }
      } else if (b.skill === 'whirlwind' || b.skill === 'holyShock' || b.skill === 'taunt' || b.skill === 'warTaunt' || b.skill === 'bastion' || b.skill === 'blessing' || b.skill === 'haste' || b.skill === 'rend') {
        const spin = b.skill === 'whirlwind';
        const pos = this.actors.get(b.owner)?.actor.root.position ?? b.from;
        const radius = spin ? 3 : b.skill === 'taunt' || b.skill === 'warTaunt' ? 6 : b.skill === 'bastion' || b.skill === 'blessing' ? 8 : b.skill === 'rend' ? 1.6 : 3;
        const size = radius * 2 * (spin ? 1 : Math.sqrt(t));
        this.point.copy(pos).setY(.09);
        const ringColor = spin ? 0xff7636 : b.skill === 'haste' ? 0x8dffb0 : b.skill === 'rend' ? 0xe05c5c : 0xffdc85;
        this.batch.quad(spin ? 'magic_02' : 'circle_03', this.point, size, size, ringColor, .75*(1-t*t), t*18, true);
        if (spin) for (let i = 0; i < (low ? 4 : 12); i++) {
          const angle = t*6*Math.PI-i*.13;
          this.point.set(pos.x+2.4*Math.sin(angle), .8+.3*Math.cos(angle), pos.z+2.4*Math.cos(angle));
          this.batch.quad('light_01', this.point, .75, .42, 0xff9a3e, (1-t*t)*(1-i/12));
        }
      } else if (b.skill === 'arcaneBurst') {
        this.point.copy(b.to);
        this.batch.quad('magic_02', this.point, 6 * (.7 + t * .3), 6 * (.7 + t * .3), color, (1-t) * .8, -t, true);
        this.point.y += .6;
        this.batch.quad('light_01', this.point, 3.5 * (1-t), 3 * (1-t), 0xe6ceff, 1-t);
      } else if (b.skill === 'fireBolt' || b.skill === 'frostBolt' || b.skill === 'star') {
        const travel = (now - b.at) / STAFF_FLIGHT_MS;
        this.point.lerpVectors(b.from, b.to, Math.min(1, travel));
        this.batch.quad(b.skill === 'fireBolt' ? 'flame_05' : 'magic_02', this.point, .6 + t * .4, .65 + t * .5, color, 1-t, t * 3);
        for (let i = 1; i <= (low ? 2 : 5); i++) {
          this.point.lerpVectors(b.from, b.to, Math.min(1, Math.max(0, travel - i * .035)));
          this.batch.quad('light_01', this.point, .3, .3, color, (1-t) / (i+1));
        }
      } else if (b.skill !== 'arcaneShield') {
        this.point.copy(b.to);
        const hue = b.skill === 'manaFlow' ? 0x759aff : b.skill === 'backstep' ? 0x71f7a9 : 0xffce6a;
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
