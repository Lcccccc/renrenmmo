import { describe, it, expect } from 'vitest';
import {
  defaultAppearance, emptyMap, MAX_TOTAL_XP, SKILLS,
  KNIGHT_BLESSING_DAMAGE_MULTIPLIER, KNIGHT_BLESSING_DAMAGE_TAKEN_MULTIPLIER, KNIGHT_HOLY_SHOCK_STUN_MULTIPLIER,
} from '@mmo/shared';
import type { CharacterClass, Equipment, ServerMsg } from '@mmo/shared';
import { World } from '../src/world';
import { activeEffects } from '../src/entity';
import type { Character, Monster, Player } from '../src/entity';

function setup(classId: CharacterClass, equipment: Equipment, bag: Record<string, number> = {}) {
  const world = new World(emptyMap(256), () => .99, undefined, undefined, () => .99, () => .99, () => .99);
  const messages: ServerMsg[] = [];
  const id = world.join('联动验证', { send: m => messages.push(m) }, 0, { x: 80.5, z: 80.5 }, undefined,
    { battle_sigil: 2, ...bag }, null, {
      characterId: 3001, classId, faction: 'stonewatch', appearance: defaultAppearance('male'), xp: MAX_TOTAL_XP, equipment,
    });
  const internals = world as unknown as {
    players: Map<number, Player>; monstersById: Map<number, Monster>;
    dealDamage(a: Character, t: Character, amount: number, now: number, shot?: unknown, fx?: unknown, kind?: string): number | false;
  };
  const p = internals.players.get(id)!;
  const targetId = world.spawnMonster(81.5, 80.5, 'demon', 30);
  const target = internals.monstersById.get(targetId)!;
  target.maxHp = target.hp = 100000;
  world.setTarget(id, targetId, 1, false, true);
  p.mana = 1000;
  p.staffStillSince = -100000;
  return { world, id, p, target, targetId, messages, internals };
}

type HitMessage = Extract<ServerMsg, { t: 'hit' }>;
const spellHit = (messages: ServerMsg[], spell: string) =>
  messages.filter((m): m is HitMessage => m.t === 'hit' && m.skillFx?.spell === spell);
const techniqueHit = (messages: ServerMsg[], technique: string) =>
  messages.filter((m): m is HitMessage => m.t === 'hit' && m.skillFx?.technique === technique);

describe('法师动态联动 · 寒霜破冰', () => {
  it('灼焰弹命中寒霜弹标记的目标时伤害提高 20%，单独灼焰弹没有加成', () => {
    const plain = setup('mage', { mainHand: 'mage_staff_1' });
    expect(plain.world.useSkill(plain.id, 'fireBolt', 0)).toBe(true);
    const plainHit = spellHit(plain.messages, 'fireBolt').at(-1)!;
    expect(plainHit).not.toHaveProperty('skillFx.comboStep');

    const s = setup('mage', { mainHand: 'mage_staff_1' });
    expect(s.world.useSkill(s.id, 'frostBolt', 0)).toBe(true);
    expect(s.target.frostUntil).toBeGreaterThan(0);
    expect(s.p.profession.frostHit).toMatchObject({ target: s.targetId });
    expect(s.world.useSkill(s.id, 'fireBolt', 800)).toBe(true);
    const comboHit = spellHit(s.messages, 'fireBolt').at(-1)!;
    expect(comboHit).toHaveProperty('skillFx.comboStep', true);
    expect(Math.abs(comboHit.damage! - Math.round(plainHit.damage! * 1.2))).toBeLessThanOrEqual(2);
  });

  it('不再有固定技能链：奥术爆破和星辰陨落单独施放不会获得旧连招增伤', () => {
    const s = setup('mage', { mainHand: 'mage_staff_1' });
    expect(s.world.useSkill(s.id, 'arcaneBurst', 0)).toBe(true);
    s.world.tick(1400);
    const burst = spellHit(s.messages, 'arcaneBurst').at(-1)!;
    expect(burst.damage).toBeGreaterThan(0);
    expect(burst).not.toHaveProperty('skillFx.comboStep');
    expect(burst).not.toHaveProperty('skillFx.comboFinish');
    expect(s.p.profession).not.toHaveProperty('mageCombo');

    expect(s.world.useSkill(s.id, 'starfall', 3000)).toBe(true);
    s.world.tick(5000);
    const star = spellHit(s.messages, 'starfall').at(-1)!;
    expect(star.damage).toBeGreaterThan(0);
    expect(star).not.toHaveProperty('skillFx.comboFinish');
  });

  it('读条被打断或更换目标不会留下旧连招状态', () => {
    const s = setup('mage', { mainHand: 'mage_staff_1' });
    expect(s.world.useSkill(s.id, 'frostBolt', 0)).toBe(true);
    expect(s.world.useSkill(s.id, 'arcaneBurst', 800)).toBe(true);
    expect(s.world.useSkill(s.id, 'jump', 900, { x: 1, z: 0 })).toBe(true);
    expect(s.p.mageCast).toBeUndefined();
    s.world.tick(2000);
    expect(spellHit(s.messages, 'arcaneBurst')).toHaveLength(0);
    expect(s.p.profession).not.toHaveProperty('mageCombo');
    expect(SKILLS.fireBolt.cooldownMs).toBeGreaterThan(0);
  });
});

describe('骑士动态联动 · 圣光祝福与圣光破绽', () => {
  it('圣光冲击命中眩晕目标时伤害提高 25%，普通目标没有加成', () => {
    const plain = setup('knight', { mainHand: 'knight_blade_1', offHand: 'shield_1' });
    expect(plain.world.useSkill(plain.id, 'holyShock', 0)).toBe(true);
    const plainHit = techniqueHit(plain.messages, 'holyShock').at(-1)!;

    const stunned = setup('knight', { mainHand: 'knight_blade_1', offHand: 'shield_1' });
    stunned.target.stunnedUntil = 1000;
    expect(stunned.world.useSkill(stunned.id, 'holyShock', 0)).toBe(true);
    const boosted = techniqueHit(stunned.messages, 'holyShock').at(-1)!;
    expect(KNIGHT_HOLY_SHOCK_STUN_MULTIPLIER).toBe(1.25);
    expect(Math.abs(boosted.damage! - Math.round(plainHit.damage! * 1.25))).toBeLessThanOrEqual(2);
  });

  it('盾击眩晕普通怪后可直接接圣光冲击，不需要先嘲讽', () => {
    const world = setup('knight', { mainHand: 'knight_blade_1', offHand: 'shield_1' }).world;
    const id = [...(world as unknown as { players: Map<number, Player> }).players.keys()][0]!;
    const internals = world as unknown as { players: Map<number, Player>; monstersById: Map<number, Monster> };
    const p = internals.players.get(id)!;
    const wolfId = world.spawnMonster(81.5, 80.5, 'wolf', 8, undefined, false);
    const wolf = internals.monstersById.get(wolfId)!;
    wolf.maxHp = wolf.hp = 100000;
    world.setTarget(id, wolfId, 1, false, true);
    expect(world.useSkill(id, 'shieldBash', 0)).toBe(true);
    expect(wolf.stunnedUntil).toBeGreaterThan(0);
    world.tick(450);
    expect(world.useSkill(id, 'holyShock', 450)).toBe(true);
    expect(p.profession).not.toHaveProperty('knightCombo');
  });

  it('圣光祝福祝福自己时伤害提高 15%、受到的伤害降低 10%，10 秒后过期', () => {
    const baseline = setup('knight', { mainHand: 'knight_blade_1', offHand: 'shield_1' });
    expect(baseline.world.useSkill(baseline.id, 'holyShock', 0)).toBe(true);
    const plainHit = techniqueHit(baseline.messages, 'holyShock').at(-1)!;

    const s = setup('knight', { mainHand: 'knight_blade_1', offHand: 'shield_1' });
    expect(s.world.useSkill(s.id, 'blessing', 0)).toBe(true);
    expect(s.p.profession.blessing).toMatchObject({
      from: s.id, until: SKILLS.blessing.durationMs,
      damage: KNIGHT_BLESSING_DAMAGE_MULTIPLIER, reduction: KNIGHT_BLESSING_DAMAGE_TAKEN_MULTIPLIER,
    });
    expect(activeEffects(s.p, 0)).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'blessing' })]));
    s.world.tick(450);
    expect(s.world.useSkill(s.id, 'holyShock', 450)).toBe(true);
    const blessedHit = techniqueHit(s.messages, 'holyShock').at(-1)!;
    expect(blessedHit.t === 'hit' && blessedHit.skillFx?.blessing).toBe(true);
    expect(Math.abs(blessedHit.damage! - Math.round(plainHit.damage! * KNIGHT_BLESSING_DAMAGE_MULTIPLIER))).toBeLessThanOrEqual(3);

    const normal = setup('knight', { mainHand: 'knight_blade_1', offHand: 'shield_1' });
    normal.p.stats.armor = 0;
    normal.p.hp = normal.p.maxHp;
    const normalHp = normal.p.hp;
    normal.internals.dealDamage(normal.target, normal.p, 50, 100, undefined, {}, 'melee');
    const normalLoss = normalHp - normal.p.hp;

    const protectedKnight = setup('knight', { mainHand: 'knight_blade_1', offHand: 'shield_1' });
    protectedKnight.p.stats.armor = 0;
    expect(protectedKnight.world.useSkill(protectedKnight.id, 'blessing', 0)).toBe(true);
    expect(protectedKnight.p.profession.blessing).toBeDefined();
    protectedKnight.p.hp = protectedKnight.p.maxHp;
    const protectedHp = protectedKnight.p.hp;
    protectedKnight.internals.dealDamage(protectedKnight.target, protectedKnight.p, 50, 100, undefined, {}, 'melee');
    const protectedLoss = protectedHp - protectedKnight.p.hp;
    expect(protectedLoss).toBeLessThan(normalLoss);
    expect(Math.abs(protectedLoss - Math.round(normalLoss * KNIGHT_BLESSING_DAMAGE_TAKEN_MULTIPLIER))).toBeLessThanOrEqual(2);

    protectedKnight.world.tick(SKILLS.blessing.durationMs);
    expect(protectedKnight.p.profession.blessing).toBeUndefined();
    expect(activeEffects(protectedKnight.p, SKILLS.blessing.durationMs + 1).some(e => e.id === 'blessing')).toBe(false);
  });

  it('神圣壁垒不再需要固定连招前置，单独施放也给基础 25% 护盾', () => {
    const s = setup('knight', { mainHand: 'knight_blade_1', offHand: 'shield_1' }, { battle_sigil: 2 });
    expect(s.world.useSkill(s.id, 'bastion', 0)).toBe(true);
    expect(s.p.profession.shields?.bastion?.amount).toBe(Math.round(s.p.maxHp * .25));
    expect(s.p.profession).not.toHaveProperty('knightCombo');
  });
});