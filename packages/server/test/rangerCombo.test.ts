import { describe, it, expect } from 'vitest';
import {
  defaultAppearance, emptyMap, levelDamage, MAX_TOTAL_XP, SKILLS,
  RANGER_CONTROLLED_MULTIPLIER, RANGER_HASTE_DAMAGE_MULTIPLIER, RANGER_HASTE_INTERVAL_MULTIPLIER,
} from '@mmo/shared';
import type { ServerMsg } from '@mmo/shared';
import { World } from '../src/world';
import { activeEffects } from '../src/entity';
import type { Monster, Player } from '../src/entity';

function setup() {
  const world = new World(emptyMap(256), () => .99, undefined, undefined, () => .99, () => .99, () => .99);
  const messages: ServerMsg[] = [];
  const id = world.join('猎手', { send: m => messages.push(m) }, 0, { x: 80.5, z: 80.5 }, undefined,
    {}, 'bow_7', {
      characterId: 1201, classId: 'archer', faction: 'stonewatch', appearance: defaultAppearance('male'), xp: MAX_TOTAL_XP,
    });
  const internals = world as unknown as {
    players: Map<number, Player>; monstersById: Map<number, Monster>;
    tickTechnique(p: Player, now: number): void;
    playerMissAttack(p: Player, now: number): void;
  };
  const p = internals.players.get(id)!;
  const targetId = world.spawnMonster(83.5, 80.5, 'demon', 30);
  const target = internals.monstersById.get(targetId)!;
  target.maxHp = target.hp = 100000;
  world.setTarget(id, targetId, 1, false, true);
  const hits = (skill: string) =>
    messages.filter((m): m is Extract<ServerMsg, { t: 'hit' }> => m.t === 'hit' && m.skillFx?.technique === skill);
  const base = (power: number) => levelDamage(p.stats.damage, p.level) * power;
  return { world, id, p, target, targetId, messages, internals, hits, base };
}

describe('游侠动态联动 · 猎杀节拍', () => {
  it('对眩晕或寒霜减速的目标伤害提高 20%，普通目标没有加成', () => {
    const plain = setup();
    expect(plain.world.useSkill(plain.id, 'powerShot', 0)).toBe(true);
    const plainHit = plain.hits('powerShot').at(-1)!;
    expect(plainHit).toMatchObject({ damage: Math.round(plain.base(1.5)) });

    const stunned = setup();
    stunned.target.stunnedUntil = 1000;
    expect(stunned.world.useSkill(stunned.id, 'powerShot', 0)).toBe(true);
    const stunnedHit = stunned.hits('powerShot').at(-1)!;
    expect(RANGER_CONTROLLED_MULTIPLIER).toBe(1.2);
    expect(stunnedHit.t === 'hit' && stunnedHit.skillFx?.controlledBonus).toBe(true);
    expect(stunnedHit.damage).toBe(Math.round(plain.base(1.5) * RANGER_CONTROLLED_MULTIPLIER));

    const chilled = setup();
    chilled.target.frostUntil = 1000;
    expect(chilled.world.useSkill(chilled.id, 'multiShot', 0)).toBe(true);
    const chilledHit = chilled.hits('multiShot').at(-1)!;
    expect(chilledHit.t === 'hit' && chilledHit.skillFx?.controlledBonus).toBe(true);
    expect(chilledHit.damage).toBe(Math.round(plain.base(1.1) * RANGER_CONTROLLED_MULTIPLIER));
  });

  it('猎人印记保持 15% 增伤，但不再需要固定技能顺序', () => {
    const s = setup();
    expect(s.world.useSkill(s.id, 'mark', 0)).toBe(true);
    s.world.tick(450);
    // 跳过旧连招的强力射击，直接打多重射击也能吃到印记增伤。
    expect(s.world.useSkill(s.id, 'multiShot', 450)).toBe(true);
    expect(s.hits('multiShot').at(-1)).toMatchObject({ damage: Math.round(s.base(1.1) * 1.15) });
    expect(s.p.profession).not.toHaveProperty('rangerCombo');
  });

  it('猎手急速期间伤害提高 15%，并缩短普通攻击间隔 25%', () => {
    const baseline = setup();
    baseline.p.nextAttackAt = 0;
    baseline.p.attackDirection = { x: 0, z: 1 };
    baseline.internals.playerMissAttack(baseline.p, 1000);
    const normalInterval = baseline.p.nextAttackAt - 1000;

    const s = setup();
    expect(s.world.useSkill(s.id, 'haste', 0)).toBe(true);
    expect(s.p.profession.hasteUntil).toBe(SKILLS.haste.durationMs);
    expect(activeEffects(s.p, 0)).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'haste' })]));
    s.p.nextAttackAt = 0;
    s.p.attackDirection = { x: 0, z: 1 };
    s.internals.playerMissAttack(s.p, 1000);
    expect(RANGER_HASTE_INTERVAL_MULTIPLIER).toBe(.75);
    expect(s.p.nextAttackAt - 1000).toBeCloseTo(normalInterval * RANGER_HASTE_INTERVAL_MULTIPLIER, 5);

    s.world.tick(450);
    s.target.stunnedUntil = 5000;
    expect(s.world.useSkill(s.id, 'powerShot', 450)).toBe(true);
    const hastedHit = s.hits('powerShot').at(-1)!;
    expect(hastedHit.t === 'hit' && hastedHit.skillFx?.haste).toBe(true);
    expect(hastedHit.damage).toBe(Math.round(s.base(1.5) * RANGER_CONTROLLED_MULTIPLIER * RANGER_HASTE_DAMAGE_MULTIPLIER));
  });

  it('猎手急速到期后由服务器清理，主动效果和伤害加成都失效', () => {
    const s = setup();
    expect(s.world.useSkill(s.id, 'haste', 0)).toBe(true);
    s.world.tick(SKILLS.haste.durationMs);
    expect(s.p.profession.hasteUntil).toBeUndefined();
    expect(activeEffects(s.p, SKILLS.haste.durationMs + 1).some(e => e.id === 'haste')).toBe(false);
    s.world.tick(450);
    expect(s.world.useSkill(s.id, 'powerShot', 450)).toBe(true);
    const hit = s.hits('powerShot').at(-1)!;
    expect(hit).toMatchObject({ damage: Math.round(s.base(1.5)) });
  });

  it('断线不会把已结束的联动保留成旧连招进度', () => {
    const s = setup();
    expect(s.world.useSkill(s.id, 'mark', 0)).toBe(true);
    s.world.disconnect(s.id, 100);
    expect(s.p.profession).not.toHaveProperty('rangerCombo');
    expect(SKILLS.flurry.cooldownMs).toBeGreaterThan(0);
  });
});