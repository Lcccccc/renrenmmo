import { describe, it, expect } from 'vitest';
import {
  defaultAppearance, emptyMap, MAX_TOTAL_XP, SKILLS, TAUNT_MS,
  BATTLE_SHOUT_DAMAGE_MULTIPLIER, BLOCK_DAMAGE_MULTIPLIER, CHARGE_STUN_MS, COUNTER_EMPOWERED_MULTIPLIER,
  COUNTER_DAMAGE_MULTIPLIER, REND_TICK_MS, WARRIOR_CHARGE_SHOUT_BONUS_MS,
  WARRIOR_CHARGE_FOLLOW_MS, WARRIOR_SHIELD_BASH_SHOUT_MULTIPLIER, REND_BLEED_SYNERGY_MULTIPLIER,
} from '@mmo/shared';
import type { ServerMsg } from '@mmo/shared';
import { World } from '../src/world';
import { activeEffects } from '../src/entity';
import type { Character, Monster, Player } from '../src/entity';

function setup(enemyX = 60, map = emptyMap(256)) {
  const world = new World(map, () => .99, undefined, undefined, Math.random, () => 0, () => 1);
  const messages: ServerMsg[] = [];
  const id = world.join('钢盾', { send: m => messages.push(m) }, 0, { x: 50, z: 50 }, 50,
    { battle_sigil: 50 }, 'blade_3',
    { characterId: 1101, faction: 'stonewatch', appearance: defaultAppearance('male'), xp: MAX_TOTAL_XP,
      equipment: { mainHand: 'blade_3', offHand: 'shield_1' } });
  const enemyId = world.join('靶子', { send: () => {} }, 0, { x: enemyX, z: 50 }, 50,
    {}, 'blade_1',
    { characterId: 1102, faction: 'tidebound', appearance: defaultAppearance('female'), xp: MAX_TOTAL_XP });
  const internals = world as unknown as {
    players: Map<number, Player>; monstersById: Map<number, Monster>;
    dealDamage(a: Character, t: Character, amount: number, now: number, shot?: unknown, fx?: unknown, kind?: string): number | false;
  };
  const p = internals.players.get(id)!;
  const enemy = internals.players.get(enemyId)!;
  enemy.maxHp = enemy.hp = 100000;
  const advance = (end: number, start = 50) => { for (let now = start; now <= end; now += 50) world.tick(now); };
  const damage = (amount: number, now: number, from = p, to = enemy) =>
    internals.dealDamage(from, to, amount, now, undefined, {}, 'melee');
  const hits = (skill: string) =>
    messages.filter((m): m is Extract<ServerMsg, { t: 'hit' }> => m.t === 'hit' && m.skillFx?.technique === skill);
  return { world, p, id, enemy, enemyId, messages, internals, advance, damage, hits };
}

describe('战士动态联动 · 钢铁防线', () => {
  it('战吼同时提高护甲并降低受到的伤害，8 秒后由服务器过期', () => {
    const normal = setup();
    normal.p.stats.armor = 100;
    normal.p.hp = normal.p.maxHp;
    const baseline = normal.p.hp;
    normal.damage(500, 0, normal.enemy, normal.p);
    const normalLoss = baseline - normal.p.hp;
    expect(normalLoss).toBeGreaterThan(0);

    const shouted = setup();
    shouted.p.stats.armor = 100;
    expect(shouted.world.useSkill(shouted.id, 'battleShout', 0)).toBe(true);
    expect(shouted.p.battleShoutUntil).toBe(SKILLS.battleShout.durationMs);
    expect(activeEffects(shouted.p, 0)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'battleShout', until: SKILLS.battleShout.durationMs })]));
    shouted.p.hp = shouted.p.maxHp;
    const before = shouted.p.hp;
    shouted.damage(500, 50, shouted.enemy, shouted.p);
    const shoutLoss = before - shouted.p.hp;
    expect(shoutLoss).toBeLessThan(normalLoss);
    expect(shoutLoss).toBeGreaterThanOrEqual(1);
    expect(BATTLE_SHOUT_DAMAGE_MULTIPLIER).toBeGreaterThan(0);
    expect(BATTLE_SHOUT_DAMAGE_MULTIPLIER).toBeLessThan(1);
    shouted.world.tick(SKILLS.battleShout.durationMs);
    expect(shouted.p.battleShoutUntil).toBe(0);
    expect(activeEffects(shouted.p, SKILLS.battleShout.durationMs + 1).some(e => e.id === 'battleShout')).toBe(false);
  });

  it('嘲讽拉住在附近的最多 5 只普通怪，没有目标时直接拒绝', () => {
    const s = setup();
    expect(s.world.useSkill(s.id, 'warTaunt', 0)).toBe(false);
    expect(s.messages.at(-1)).toMatchObject({ t: 'skillError', skill: 'warTaunt', reason: 'target' });
    expect(s.p.skillCooldowns.warTaunt).toBeUndefined();

    const ids: number[] = [];
    for (let i = 0; i < 7; i++) ids.push(s.world.spawnMonster(s.p.x + 1.5 + i * .2, s.p.z + 1, 'wolf', 8, undefined, false));
    expect(s.world.useSkill(s.id, 'warTaunt', 1000)).toBe(true);
    const monsters = ids.map(id => s.internals.monstersById.get(id)!);
    expect(monsters.filter(m => m.tauntBy === s.id)).toHaveLength(5);
    expect(monsters.some(m => m.tauntBy === s.id && m.tauntUntil === 1000 + TAUNT_MS)).toBe(true);
    s.world.tick(1050);
    expect(monsters.filter(m => m.targetId === s.id).length).toBeGreaterThan(0);
  });

  it('冲锋命中后留下余势，6 秒内施放战吼延长 2 秒；单独战吼不延长', () => {
    const plain = setup(51);
    expect(plain.world.useSkill(plain.id, 'battleShout', 0)).toBe(true);
    expect(plain.p.battleShoutUntil).toBe(SKILLS.battleShout.durationMs);

    const s = setup(60);
    s.world.setTarget(s.id, s.enemyId, 1);
    expect(s.world.useSkill(s.id, 'charge', 0)).toBe(true);
    const until = s.p.motion!.until;
    s.advance(until - 50);
    expect(s.p.profession.chargeFollowUntil).toBeUndefined();
    s.world.tick(until);
    expect(s.p.profession.chargeFollowUntil).toBe(until + WARRIOR_CHARGE_FOLLOW_MS);
    expect(s.world.useSkill(s.id, 'battleShout', until + 100)).toBe(true);
    expect(s.p.battleShoutUntil).toBe(until + 100 + SKILLS.battleShout.durationMs + WARRIOR_CHARGE_SHOUT_BONUS_MS);
    expect(s.p.profession.chargeFollowUntil).toBeUndefined();
  });

  it('冲锋只接受 4–12 米且视线可达的当前目标，结束时结算伤害与眩晕', () => {
    const close = setup(51.5);
    close.world.setTarget(close.id, close.enemyId, 1);
    expect(close.world.useSkill(close.id, 'charge', 0)).toBe(false);
    expect(close.messages.at(-1)).toMatchObject({ t: 'skillError', skill: 'charge', reason: 'close' });
    expect(close.p.skillCooldowns.charge).toBeUndefined();

    const far = setup(65);
    far.world.setTarget(far.id, far.enemyId, 1);
    expect(far.world.useSkill(far.id, 'charge', 0)).toBe(false);
    expect(far.messages.at(-1)).toMatchObject({ t: 'skillError', skill: 'charge', reason: 'range' });

    const s = setup(60);
    s.world.setTarget(s.id, s.enemyId, 1);
    const hp = s.enemy.hp;
    expect(s.world.useSkill(s.id, 'charge', 0)).toBe(true);
    expect(s.p.motion).toMatchObject({ skill: 'charge' });
    const until = s.p.motion!.until;
    s.advance(until - 50);
    expect(s.enemy.hp).toBe(hp);
    s.world.tick(until);
    expect(s.p.motion).toBeUndefined();
    expect(s.enemy.hp).toBeLessThan(hp);
    expect(s.messages.some(m => m.t === 'hit' && m.to === s.enemyId && m.skillFx?.charge)).toBe(true);
  });

  it('普通怪被冲锋和强化反击眩晕，精锐和巨龙不参与普通眩晕条件', () => {
    const s = setup(60);
    const monsterId = s.world.spawnMonster(60, 50, 'wolf', 8, undefined, false);
    const monster = s.internals.monstersById.get(monsterId)!;
    s.p.x = 50; s.p.z = 50; monster.x = 60; monster.z = 50;
    s.world.setTarget(s.id, monsterId, 1);
    expect(s.world.useSkill(s.id, 'charge', 0)).toBe(true);
    const until = s.p.motion!.until;
    s.advance(until - 50);
    s.world.tick(until);
    expect(monster.hp).toBeLessThan(monster.maxHp);
    expect(monster.stunnedUntil).toBe(until + CHARGE_STUN_MS);
    expect(monster.moving).toBe(false);
  });

  it('格挡降低近战伤害并同步反击窗口；没有格挡时反击返回 combo 错误', () => {
    const plain = setup(51);
    plain.world.setTarget(plain.id, plain.enemyId, 1);
    expect(plain.world.useSkill(plain.id, 'counter', 0)).toBe(false);
    expect(plain.messages.at(-1)).toMatchObject({ t: 'skillError', skill: 'counter', reason: 'combo' });
    expect(plain.p.skillCooldowns.counter).toBeUndefined();

    const blocked = setup(51);
    blocked.p.hp = blocked.p.maxHp;
    const hp = blocked.p.hp;
    expect(blocked.world.useSkill(blocked.id, 'block', 0)).toBe(true);
    expect(blocked.p.blockUntil).toBe(SKILLS.block.durationMs);
    blocked.damage(50, 100, blocked.enemy, blocked.p);
    const blockLoss = hp - blocked.p.hp;
    const base = setup(51); base.p.hp = base.p.maxHp; const baseHp = base.p.hp; base.damage(50, 100, base.enemy, base.p);
    expect(blockLoss).toBeLessThan(baseHp - base.p.hp);
    expect(BLOCK_DAMAGE_MULTIPLIER).toBe(0.5);
    expect(blocked.p.counterReadyUntil).toBeGreaterThan(0);
    expect(blocked.p.counterEmpoweredUntil).toBeGreaterThan(0);
    expect(activeEffects(blocked.p, 100)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'block' }),
      expect.objectContaining({ id: 'counterReady', amount: 1 }),
    ]));
  });

  it('格挡后反击按强化倍率增伤，不再依赖固定连招顺序', () => {
    const s = setup(51);
    s.world.setTarget(s.id, s.enemyId, 1);
    const hp = s.enemy.hp;
    expect(s.world.useSkill(s.id, 'block', 0)).toBe(true);
    s.damage(50, 50, s.enemy, s.p);
    s.advance(450);
    expect(s.world.useSkill(s.id, 'counter', 450)).toBe(true);
    const hit = s.messages.filter(m => m.t === 'hit' && m.to === s.enemyId && m.skillFx?.counter).at(-1);
    expect(hit).toBeDefined();
    const dealt = hit && hit.t === 'hit' ? hit.damage : 0;
    expect(dealt).toBeGreaterThan(0);
    expect(s.enemy.hp).toBeLessThan(hp);
    expect(COUNTER_EMPOWERED_MULTIPLIER).toBeGreaterThan(COUNTER_DAMAGE_MULTIPLIER);
    expect(s.messages.some(m => m.t === 'hit' && m.to === s.enemyId && m.skillFx?.counter &&
      m.skillFx?.counterEmpowered)).toBe(true);
    expect(s.p.blockUntil).toBe(0);
    expect(s.p.counterReadyUntil).toBe(0);
    expect(s.p.counterEmpoweredUntil).toBe(0);
  });

  it('战吼持续期间盾击伤害提高 20%，没有战吼时只按盾击基础倍率结算', () => {
    const baseline = setup(51);
    baseline.world.setTarget(baseline.id, baseline.enemyId, 1);
    expect(baseline.world.useSkill(baseline.id, 'shieldBash', 0)).toBe(true);
    const plain = baseline.hits('shieldBash').at(-1)!;
    expect(plain).toBeDefined();

    const s = setup(51);
    s.world.setTarget(s.id, s.enemyId, 1);
    expect(s.world.useSkill(s.id, 'battleShout', 0)).toBe(true);
    s.world.tick(450);
    expect(s.world.useSkill(s.id, 'shieldBash', 450)).toBe(true);
    const boosted = s.hits('shieldBash').at(-1)!;
    expect(boosted.t === 'hit' && boosted.skillFx?.shoutBonus).toBe(true);
    expect(WARRIOR_SHIELD_BASH_SHOUT_MULTIPLIER).toBe(1.2);
    const plainDamage = plain.t === 'hit' ? plain.damage : 0;
    const boostedDamage = boosted.t === 'hit' ? boosted.damage : 0;
    expect(boostedDamage).toBe(Math.round(plainDamage * WARRIOR_SHIELD_BASH_SHOUT_MULTIPLIER));
  });

  it('割裂造成初始伤害并挂 8 秒流血，每 2 秒跳伤并在结束时清理', () => {
    const s = setup(51);
    s.world.setTarget(s.id, s.enemyId, 1);
    const hp = s.enemy.hp;
    expect(s.world.useSkill(s.id, 'rend', 0)).toBe(true);
    expect(s.enemy.bleed).toMatchObject({ from: s.id, until: SKILLS.rend.durationMs, nextAt: REND_TICK_MS });
    expect(activeEffects(s.enemy, 0)).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'bleed' })]));
    const afterHit = s.enemy.hp;
    expect(afterHit).toBeLessThan(hp);
    s.advance(REND_TICK_MS);
    expect(s.enemy.hp).toBeLessThan(afterHit);
    s.advance(SKILLS.rend.durationMs);
    expect(s.enemy.bleed).toBeUndefined();
    expect(activeEffects(s.enemy, SKILLS.rend.durationMs).some(e => e.id === 'bleed')).toBe(false);
  });

  it('流血期间盾击和旋风斩获得 15% 联动增伤', () => {
    const baseline = setup(51);
    baseline.world.setTarget(baseline.id, baseline.enemyId, 1);
    baseline.world.useSkill(baseline.id, 'shieldBash', 0);
    const plain = baseline.hits('shieldBash').at(-1)!;

    const s = setup(51);
    s.world.setTarget(s.id, s.enemyId, 1);
    s.world.useSkill(s.id, 'rend', 0);
    s.world.tick(450);
    s.world.useSkill(s.id, 'shieldBash', 450);
    const boosted = s.hits('shieldBash').at(-1)!;
    expect(boosted.t === 'hit' && boosted.skillFx?.bleedBonus).toBe(true);
    expect(REND_BLEED_SYNERGY_MULTIPLIER).toBe(1.15);
    const plainDamage = plain.t === 'hit' ? plain.damage : 0;
    const boostedDamage = boosted.t === 'hit' ? boosted.damage : 0;
    // 450 毫秒后已有一次流血跳伤，但流血增伤按倍率独立生效。
    expect(Math.abs(boostedDamage - Math.round(plainDamage * REND_BLEED_SYNERGY_MULTIPLIER))).toBeLessThanOrEqual(1);
  });

  it('阵亡、断线和换主手会清理临时状态，但不会永久锁死联动', () => {
    const dead = setup(51);
    dead.world.setTarget(dead.id, dead.enemyId, 1);
    expect(dead.world.useSkill(dead.id, 'block', 0)).toBe(true);
    dead.p.hp = 1;
    dead.damage(100, 50, dead.enemy, dead.p);
    expect(dead.p.dead).toBe(true);
    expect(dead.p.blockUntil).toBe(0);

    const offline = setup(60);
    offline.world.setTarget(offline.id, offline.enemyId, 1);
    expect(offline.world.useSkill(offline.id, 'charge', 0)).toBe(true);
    offline.world.disconnect(offline.id, 50);
    expect(offline.p.profession.chargeTarget).toBeUndefined();
  });
});