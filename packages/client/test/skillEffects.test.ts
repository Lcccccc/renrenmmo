import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SKILLS } from '@mmo/shared';
import type { ActiveEffect, SkillId, WeaponKind } from '@mmo/shared';
import { SkillEffects } from '../src/skillEffects';
import { SkillParticles, SKILL_TEXTURES } from '../src/skillParticles';
import type { EffectTextureLoader } from '../src/skillParticles';
import { Game } from '../src/game';
import { HitSparks } from '../src/meleeEffects';

function loader(): EffectTextureLoader {
  return { load: (_url, ready) => { const texture = new THREE.Texture<HTMLImageElement>(); ready?.(texture); return texture; } };
}
function actor(scene: THREE.Scene, x = 0) {
  const root = new THREE.Group(); root.position.x = x; scene.add(root);
  return { root, height: 1.8, get headY() { return root.position.y + this.height; }, alive: true, weaponKind: 'blade' as WeaponKind | undefined,
    skillAnchor(out: THREE.Vector3) { out.copy(root.position); out.y += 1.1; } };
}
function effects(now = 0): ActiveEffect[] {
  return (['chargedStrike', 'guard', 'battleFury'] as const).map(id => ({ id, until: now + SKILLS[id].durationMs }));
}
function setup(initial: ActiveEffect[] = []) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 10, 10); camera.lookAt(0, 0, 0);
  const view = actor(scene), fx = new SkillEffects(scene, loader());
  fx.track(1, view, initial, 0);
  const update = (now: number, low = false) => fx.update(now, camera, 1, 0, 0, low);
  update(0);
  return { scene, camera, view, fx, update };
}

describe('战技状态与生命周期', () => {
  it('进场只恢复持续效果，私有与广播重复状态只播放一次释放', () => {
    const s = setup(effects());
    s.update(200);
    expect(s.fx.stats.bursts).toBe(0);
    expect(s.fx.stats.quads).toBeGreaterThan(3);
    s.fx.set(1, effects(), 200); s.update(200);
    expect(s.fx.stats.bursts).toBe(0);
    s.fx.set(1, effects(9000), 9000);
    s.fx.set(1, effects(9000), 9000);
    s.update(9050);
    expect(s.fx.stats.bursts).toBe(3);
    s.fx.dispose();
  });

  it('自然到期、延迟状态和后台恢复不补播命中或过期粒子', () => {
    const s = setup();
    s.fx.set(1, effects(), 0); s.update(50);
    expect(s.fx.stats.bursts).toBe(3);
    s.update(10000);
    expect(s.fx.stats).toMatchObject({ bursts: 0, particles: 0, quads: 0 });
    s.fx.set(1, effects(), 10000); s.update(10000);
    expect(s.fx.stats.quads).toBe(0);
    s.fx.dispose();
  });

  it('死亡清理持续光效，复活不复用旧状态；离场和销毁回收资源', () => {
    const s = setup();
    s.fx.set(1, effects(), 0); s.update(50);
    s.view.alive = false; s.update(100);
    expect(s.fx.stats).toMatchObject({ bursts: 0, particles: 0, quads: 0 });
    s.view.alive = true; s.update(150);
    expect(s.fx.stats.quads).toBe(0);
    s.fx.set(1, effects(200), 200); s.fx.remove(1); s.update(250);
    expect(s.fx.stats).toMatchObject({ actors: 0, bursts: 0, particles: 0, quads: 0 });
    s.fx.dispose();
    expect(s.scene.children.filter(c => c.name.startsWith('战技光效'))).toHaveLength(0);
  });

  it('重击被消耗后仍按命中标记爆发，击杀不会丢掉最后一次反馈', () => {
    const s = setup([{ id: 'chargedStrike', until: 5000 }]), target = actor(s.scene, 2);
    s.fx.set(1, [], 200);
    target.alive = false;
    s.fx.impact(1, 2, s.view, target, { chargedStrike: true, battleFury: true }, 200);
    s.update(210);
    expect(s.fx.stats.bursts).toBe(2);
    expect(s.fx.stats.particles).toBeGreaterThan(0);
    target.root.removeFromParent(); s.update(220);
    expect(s.fx.stats).toMatchObject({ bursts: 0, particles: 0, quads: 0 });
    s.fx.dispose();
  });

  it.each([false, true])('命中选中的怪物后，切换目标和击杀不截断反馈（低画质：%s）', low => {
    const s = setup(), target = actor(s.scene, 2);
    s.fx.update(0, s.camera, 1, 2, 0, low);
    s.fx.impact(1, 2, s.view, target, { chargedStrike: true }, 0);
    s.fx.update(10, s.camera, 1, 2, 0, low);
    expect(s.fx.stats.quads).toBeGreaterThan(0);
    s.fx.update(20, s.camera, 1, 3, 0, low);
    expect(s.fx.stats.particles).toBeGreaterThan(0);
    target.alive = false;
    s.fx.update(30, s.camera, 1, 0, 0, low);
    expect(s.fx.stats.particles).toBeGreaterThan(0);
    s.fx.update(600, s.camera, 1, 0, 0, low);
    expect(s.fx.stats).toMatchObject({ bursts: 0, particles: 0, quads: 0 });
    s.fx.dispose();
  });

  it('接触帧先取消选中，再更新特效时仍显示自己的最后一击', () => {
    const s = setup(), target = actor(s.scene, 2);
    s.fx.update(0, s.camera, 1, 2, 0, false);
    target.alive = false;
    s.fx.impact(1, 2, s.view, target, { chargedStrike: true }, 10);
    s.fx.update(10, s.camera, 1, 0, 0, false);
    expect(s.fx.stats.particles).toBeGreaterThan(0);
    expect(s.fx.stats.quads).toBeGreaterThan(0);
    s.fx.dispose();
  });

  it('附近玩家的命中爆闪结束后，剩余火星仍自然消散', () => {
    const s = setup(), attacker = actor(s.scene, 2), target = actor(s.scene, 3);
    s.fx.track(2, attacker, [], 0);
    s.fx.impact(2, 3, attacker, target, { chargedStrike: true }, 0);
    s.update(10);
    expect(s.fx.stats.particles).toBeGreaterThan(0);
    s.update(421); s.update(450);
    expect(s.fx.stats.bursts).toBe(0);
    expect(s.fx.stats.particles).toBeGreaterThan(0);
    s.update(600);
    expect(s.fx.stats).toMatchObject({ bursts: 0, particles: 0, quads: 0 });
    s.fx.dispose();
  });

  it('没有攻击者模型也能显示本人受击护盾；普通命中不附加技能效果', () => {
    const s = setup();
    s.fx.impact(99, 1, undefined, s.view, {}, 0); s.update(10);
    expect(s.fx.stats.bursts).toBe(0);
    s.fx.impact(99, 1, undefined, s.view, { chargedStrike: true, guarded: true }, 20); s.update(30);
    expect(s.fx.stats.bursts).toBe(2);
    s.fx.dispose();
  });

  it('97 人叠加战技时仍遵守增强人数、爆发、粒子和批次上限，降档立即生效', () => {
    const s = setup();
    for (let id = 2; id <= 97; id++) s.fx.track(id, actor(s.scene, id / 4), [], 0);
    for (let id = 1; id <= 97; id++) s.fx.set(id, effects(), 0);
    for (let now = 20; now <= 200; now += 20) {
      s.update(now);
      expect(s.fx.stats.enhanced).toBe(8);
      expect(s.fx.stats.bursts).toBeLessThanOrEqual(32);
      expect(s.fx.stats.particles).toBeLessThanOrEqual(256);
      expect(s.fx.stats.drawCalls).toBeLessThanOrEqual(6);
    }
    s.update(220, true);
    expect(s.fx.stats.enhanced).toBe(4);
    expect(s.fx.stats.bursts).toBeLessThanOrEqual(12);
    expect(s.fx.stats.particles).toBeLessThanOrEqual(96);
    expect(s.fx.stats.quads).toBeGreaterThan(97);
    s.fx.dispose();
  });

  it('拥挤时自己、所选目标与攻击者优先，切换画质不重新播释放', () => {
    const s = setup(effects());
    for (let id = 2; id <= 12; id++) s.fx.track(id, actor(s.scene, id), effects(), 0);
    s.fx.update(1000, s.camera, 1, 12, 11, true);
    const magic = s.scene.getObjectByName('战技光效_magic_02') as THREE.Mesh;
    const positions = magic.geometry.getAttribute('position');
    const centers = Array.from({ length: magic.geometry.drawRange.count / 6 }, (_, i) =>
      (positions.getX(i * 4) + positions.getX(i * 4 + 2)) / 2);
    expect(centers.map(x => Math.round(x))).toEqual(expect.arrayContaining([0, 12, 11, 2, 3]));
    expect(s.fx.stats.bursts).toBe(0);
    s.fx.dispose();
  });

  it('重复释放结束后批次、几何体和材质数量稳定', () => {
    const s = setup();
    const meshes = s.scene.children.filter(c => c.name.startsWith('战技光效')) as THREE.Mesh[];
    const geometries = meshes.map(m => m.geometry), materials = meshes.map(m => m.material);
    for (let round = 0; round < 50; round++) {
      const now = round * 10000;
      s.fx.set(1, effects(now), now); s.update(now + 50); s.update(now + 7000);
      expect(s.fx.stats).toMatchObject({ bursts: 0, particles: 0, quads: 0 });
    }
    expect(meshes.map(m => m.geometry)).toEqual(geometries);
    expect(meshes.map(m => m.material)).toEqual(materials);
    expect(s.scene.children).toHaveLength(7);
    s.fx.dispose();
  });
});

describe('技能贴图容错', () => {
  it('贴图失败时隐藏对应层，销毁后迟到加载不会挂回场景', () => {
    const scene = new THREE.Scene();
    const callbacks: (() => void)[] = [], textures: THREE.Texture[] = [];
    const batch = new SkillParticles(scene, { load: (_url, ready, _progress, fail) => {
      const texture = new THREE.Texture<HTMLImageElement>(); textures.push(texture);
      callbacks.push(() => ready?.(texture)); fail?.(new Error('测试加载失败'));
      return texture;
    } });
    batch.begin(new THREE.PerspectiveCamera());
    for (const name of SKILL_TEXTURES) batch.quad(name, new THREE.Vector3(), 1, 1, 0xffffff, 1);
    batch.end();
    expect(batch.stats).toEqual({ quads: 0, drawCalls: 0 });
    const disposed = textures.map(texture => vi.spyOn(texture, 'dispose'));
    batch.dispose(); callbacks.forEach(ready => ready());
    expect(scene.children).toHaveLength(0);
    for (const dispose of disposed) expect(dispose).toHaveBeenCalled();
  });
});

describe('真实消息与攻击接触时机', () => {
  it.each([false, true])('消耗通知先到仍只在 %s 手枪/近战接触帧触发；失败不播放', pistol => {
    const s = setup(), target = actor(s.scene, 2), sparks = new HitSparks(s.scene);
    const selfView = Object.assign(s.view, { inForeground: true, cancelFirstAidPose: vi.fn(), setCombatPose: vi.fn(), attack: vi.fn(() => true), shoot: vi.fn(),
      muzzlePosition: (out: THREE.Vector3) => { s.view.skillAnchor(out); return true; } });
    const targetView = Object.assign(target, { flash: vi.fn(), reactToHit: vi.fn(), inForeground: true });
    if (pistol) target.root.position.y = 1.2;
    const game = Object.create(Game.prototype) as Game;
    const shot = { origin: { x: 0, z: 0 }, target: { x: 2, z: 0 }, interval: 800 };
    const floating = vi.fn(), tracer = vi.fn();
    Object.assign(game, {
      selfId: 1, selfView, skillEffects: s.fx, sparks, quest: null,
      net: { serverNow: () => 200 }, hud: { setSkillState: vi.fn() },
      floating: { spawn: floating }, playAt: vi.fn(), firearmEffects: { shoot: tracer },
      viewOf: (id: number) => id === 1 ? selfView : targetView,
      muzzle: new THREE.Vector3(), shotTarget: new THREE.Vector3(),
    });
    game.handleMessage({ t: 'skillError', skill: 'chargedStrike', reason: 'missingItem' });
    expect(s.fx.stats.bursts).toBe(0);
    const state = [{ id: 'chargedStrike' as SkillId, until: 5000 }];
    game.handleMessage({ t: 'skillState', cooldowns: {}, effects: state });
    game.handleMessage({ t: 'effects', id: 1, effects: state });
    expect(s.fx.stats.bursts).toBe(1);
    game.handleMessage({ t: 'effects', id: 1, effects: [] });
    floating.mockClear();
    const impact = vi.spyOn(s.fx, 'impact');
    game.handleMessage({ t: 'hit', from: 1, to: 2, damage: 10, skillFx: { chargedStrike: true }, ...(pistol ? { shot } : {}) });
    if (pistol) expect(tracer.mock.calls[0][1].y).toBeCloseTo(1.2 + .6 * target.height);
    expect(floating).toHaveBeenCalledOnce();
    expect(floating).toHaveBeenCalledWith(2, target.root.position.y + target.height + .3, 0, '-10', 'damage-text');
    expect(impact).not.toHaveBeenCalled();
    sparks.update(.01);
    expect(impact).toHaveBeenCalledTimes(pistol ? 1 : 0);
    sparks.update(.18);
    expect(impact).toHaveBeenCalledTimes(1);
    expect(targetView.flash).toHaveBeenCalledTimes(1);
    expect(floating).toHaveBeenCalledOnce();
    sparks.dispose(); s.fx.dispose();
  });

  it('本人命中数字不受近战接触回调过期影响', () => {
    const s = setup(), target = actor(s.scene, 2);
    let now = 0;
    const sparks = new HitSparks(s.scene, () => now), floating = vi.fn();
    const selfView = Object.assign(s.view, { attack: vi.fn(() => true) });
    const targetView = Object.assign(target, { flash: vi.fn(), reactToHit: vi.fn() });
    const game = Object.create(Game.prototype) as Game;
    Object.assign(game, { selfId: 1, selfView, sparks, floating: { spawn: floating }, playAt: vi.fn(),
      viewOf: (id: number) => id === 1 ? selfView : targetView });
    game.handleMessage({ t: 'hit', from: 1, to: 2, damage: 17 });
    expect(floating).toHaveBeenCalledWith(2, target.headY + .3, 0, '-17', 'damage-text');
    now = 500;
    sparks.update(.1);
    expect(floating).toHaveBeenCalledOnce();
    expect(targetView.flash).not.toHaveBeenCalled();
    sparks.dispose(); s.fx.dispose();
  });

  it.each([1, 2])('角色 %s 离场时取消尚未接触的攻击，重新进场只反馈新攻击', leavingId => {
    const s = setup();
    let now = 0;
    const sparks = new HitSparks(s.scene, () => now);
    const combatView = (view: ReturnType<typeof actor>) => Object.assign(view, {
      attack: () => true, flash: vi.fn(), reactToHit: vi.fn(), clearSpeech: vi.fn(), place: vi.fn(),
      dispose: () => view.root.removeFromParent(),
    });
    const selfView = combatView(s.view), remoteView = combatView(actor(s.scene, 2));
    s.fx.track(2, remoteView, [], 0);
    const remotes = new Map([[2, { kind: 'player', view: remoteView }]]);
    const spawn = vi.fn(), game = Object.create(Game.prototype) as Game;
    Object.assign(game, {
      selfId: 1, selfView, selectedId: 0, remotes, drops: new Map(), skillEffects: s.fx, sparks,
      net: { serverNow: () => now }, floating: { spawn }, playAt: vi.fn(),
      local: { x: 0, z: 0, place: vi.fn() }, autoAttack: { reset: vi.fn() }, clearTarget: vi.fn(), telegraphs: { remove: vi.fn() },
    });
    const hit = { t: 'hit' as const, from: 2, to: 1, damage: 10, skillFx: { chargedStrike: true as const } };
    game.handleMessage(hit);
    game.handleMessage({ ...hit, from: 1, to: 2 });
    expect(spawn).toHaveBeenCalledOnce();
    game.handleMessage({ t: 'leave', ids: [leavingId] });
    expect(selfView.place).toHaveBeenCalledTimes(leavingId === 1 ? 1 : 0);
    // 本人复活会复用仍在场景内的模型；远端重新进入则创建新模型。
    now = 200;
    const returning = leavingId === 1 ? selfView : combatView(actor(s.scene));
    returning.root.position.set(100, 0, 100);
    if (leavingId === 2) remotes.set(2, { kind: 'player', view: returning });
    s.fx.track(leavingId, returning, [], now);
    const impact = vi.spyOn(s.fx, 'impact');
    sparks.update(.2); s.update(now);
    expect(impact).not.toHaveBeenCalled();
    expect(selfView.flash).not.toHaveBeenCalled();
    expect(remoteView.flash).not.toHaveBeenCalled();
    expect(spawn).toHaveBeenCalledOnce();
    expect(s.fx.stats).toMatchObject({ bursts: 0, particles: 0, quads: 0 });
    game.handleMessage(hit);
    now += 200; sparks.update(.2);
    expect(impact).toHaveBeenCalledOnce();
    expect(spawn).toHaveBeenCalledTimes(2);
    sparks.dispose(); s.fx.dispose();
  });
});

describe('增强战技反馈', () => {
  it.each([false, true])('闪避状态、位移和进场恢复都不产生额外光效（低画质：%s）', low => {
    const s = setup(), remote = actor(s.scene, 2);
    const until = SKILLS.dodge.durationMs;
    const motion = { skill: 'dodge' as const, from: { x: 0, z: 0 }, to: { x: 3, z: 0 }, start: 0, until };
    const dodge = { id: 'dodge' as const, until };
    s.fx.motion(1, motion, 0);
    s.fx.set(1, [dodge], 0);
    for (const now of [0, 180, 400, until, until + 100]) {
      if (now === 400) {
        s.fx.track(2, remote, [dodge], now);
        s.fx.motion(2, motion, now);
      }
      s.update(now, low);
      expect(s.fx.stats).toMatchObject({ enhanced: 0, bursts: 0, particles: 0, quads: 0, drawCalls: 0 });
    }
    s.fx.dispose();
  });

  it.each([false, true])('本人起跳和半空进入视野的玩家都不产生跳跃光效（低画质：%s）', low => {
    const s = setup(), remote = actor(s.scene, 2);
    const until = SKILLS.jump.durationMs;
    const motion = { skill: 'jump' as const, from: { x: 0, z: 0 }, to: { x: 2, z: 0 }, start: 0, until };
    const jump = { id: 'jump' as const, until };
    s.fx.motion(1, motion, 0);
    s.fx.set(1, [jump], 0);
    for (const now of [0, 180, 400, 620, until, until + 100]) {
      if (now === 400) {
        s.fx.track(2, remote, [jump], now);
        s.fx.motion(2, motion, now);
      }
      s.update(now, low);
      expect(s.fx.stats).toMatchObject({ enhanced: 0, bursts: 0, particles: 0, quads: 0, drawCalls: 0 });
    }
    s.fx.set(1, [{ ...jump, until: 1000 + until }, { id: 'guard', until: 6000 }], 1000);
    s.update(1010, low);
    expect(s.fx.stats.bursts).toBe(1);
    expect(s.fx.stats.particles).toBeGreaterThan(0);
    s.fx.dispose();
  });

  it.each([false, true])('轨迹去重、限额并在结束后回收（低画质：%s）', low => {
    const s = setup();
    const motion = { skill: 'repel' as const, from: { x: 0, z: 0 }, to: { x: 3, z: 0 }, start: 0, until: 300 };
    s.fx.motion(1, motion, 0);
    for (let now = 0; now < 300; now += 16) {
      s.view.root.position.x = now / 100;
      s.fx.motion(1, motion, now);
      s.update(now, low);
      expect(s.fx.stats.particles).toBeGreaterThan(0);
      expect(s.fx.stats.particles).toBeLessThanOrEqual(low ? 96 : 256);
      expect(s.fx.stats.drawCalls).toBeLessThanOrEqual(6);
    }
    s.update(350, low); expect(s.fx.stats.quads).toBeGreaterThan(0);
    s.update(551, low); expect(s.fx.stats.quads).toBe(0);
    s.fx.motion(1, motion, 800); s.update(800, low); expect(s.fx.stats.quads).toBe(0);
    s.fx.dispose();
  });
  it('急救只有确认回血才播放完成爆发，离场取消轨迹', () => {
    const s = setup([{ id: 'firstAid', until: 2500 }]);
    s.fx.set(1, [], 100); s.update(100); expect(s.fx.stats.bursts).toBe(0);
    s.fx.completeAid(1, 2500); s.update(2510); expect(s.fx.stats.bursts).toBe(1);
    s.fx.motion(1, { skill: 'repel', from: { x: 0, z: 0 }, to: { x: 3, z: 0 }, start: 2500, until: 2800 }, 2510);
    s.fx.remove(1); s.update(2550); expect(s.fx.stats.quads).toBe(0);
    s.fx.dispose();
  });
});
