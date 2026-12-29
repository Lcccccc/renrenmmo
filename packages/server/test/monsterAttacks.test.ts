import { describe, expect, it } from 'vitest';
import {
  defaultAppearance, emptyMap, MEME_MONSTER_ATTACKS, MONSTER_ATTACK_INTERVAL_MS, MONSTER_ATTACKS, MONSTER_STOP_DISTANCE,
  MONSTERS, REGULAR_MONSTER_KINDS, readQuestState, TICK_MS, totalXpForLevel,
} from '@mmo/shared';
import type { MonsterAttackStyle, RegularMonsterKind, ServerMsg } from '@mmo/shared';
import type { Monster, Player } from '../src/entity';
import { World } from '../src/world';

const map = emptyMap(256);

/** 一只普通怪和一名站在 gap 米外的 10 级玩家；世界不推进 tick，需要时再手动推进。 */
function setup(kind: RegularMonsterKind, gap = 1) {
  const world = new World(map, () => 0.5);
  const monsterId = world.spawnMonster(100.5, 100.5, kind, MONSTERS[kind].minLevel);
  const monster = world['monstersById'].get(monsterId)!;
  const messages: ServerMsg[] = [];
  const playerId = world.join('招式验收', { send: msg => messages.push(msg) }, 0, { x: 100.5 + gap, z: 100.5 },
    undefined, {}, null, { characterId: 1, classId: 'adventurer', xp: totalXpForLevel(10), faction: 'stonewatch',
      appearance: defaultAppearance('male'), quests: readQuestState(undefined, 10) });
  const player = world['players'].get(playerId)!;
  player.maxHp = player.hp = 100_000;
  return { world, monster, player, messages };
}

/** 一段招式每次结算的伤害；玩家没穿装备，护甲为 0，减伤后就是原值。 */
const eachHit = (m: Monster, step: MonsterAttackStyle) => Math.max(1, Math.round(m.attackDamage * (step.damageScale ?? 1)));
const expected = (m: Monster, step: MonsterAttackStyle) => Array.from({ length: step.hits ?? 1 }, () => eachHit(m, step));
const incoming = (messages: ServerMsg[], id: number) =>
  messages.flatMap(m => (m.t === 'hit' && m.to === id ? [m.damage] : []));

/** 推进 tick 直到本人累计挨打次数达到 count；打不到就返回 -1。 */
function untilHits(world: World, player: Player, messages: ServerMsg[], from: number, count: number, ticks = 200) {
  let now = from;
  for (let i = 0; i < ticks; i++) {
    world.tick(now += TICK_MS);
    if (incoming(messages, player.id).length >= count) return now;
  }
  return -1;
}

describe('普通怪出手轮换', () => {
  it.each(REGULAR_MONSTER_KINDS)('%s 一轮接一轮地换招，循环后从头开始', kind => {
    const { world, monster, player, messages } = setup(kind);
    const rotation = MONSTER_ATTACKS[kind];
    const cycle = rotation.flatMap(step => expected(monster, step));
    let now = 0;
    for (let i = 0; i < 400; i++) world.tick(now += TICK_MS);
    const dealt = incoming(messages, player.id);
    expect(dealt.length).toBeGreaterThanOrEqual(cycle.length * 2);
    expect(dealt.slice(0, cycle.length * 2)).toEqual([...cycle, ...cycle]);
    expect(monster.attackStep).toBeGreaterThanOrEqual(0);
    expect(monster.attackStep).toBeLessThan(rotation.length);
  });

  it('荒原蛮牛先蓄力再顶撞，重击标在命中消息上', () => {
    const { world, monster, player, messages } = setup('bull', 1.2);
    const step = MONSTER_ATTACKS.bull[0]!;
    expect(untilHits(world, player, messages, 0, 1)).toBeGreaterThanOrEqual(TICK_MS + (step.windupMs ?? 0));
    const first = messages.find(m => m.t === 'hit' && m.to === player.id);
    expect(first).toMatchObject({ damage: eachHit(monster, step), skillFx: { crit: true } });
  });

  it('孢子菇怪隔着两米半喷孢子，孢子云命中后减速', () => {
    const { world, monster, player, messages } = setup('mushroom', 3.5);
    const rotation = MONSTER_ATTACKS.mushroom;
    const reach = rotation[0]!.reach!;
    expect(monster.reach).toBe(reach);
    expect(monster.stopDistance).toBeCloseTo(MONSTER_STOP_DISTANCE + MONSTERS.mushroom.combatRadius + reach);
    const first = rotation[0]!.hits ?? 1;
    const firstAt = untilHits(world, player, messages, 0, first);
    expect(firstAt).toBeGreaterThan(0);
    expect(incoming(messages, player.id)).toEqual(expected(monster, rotation[0]!));
    // 第一段只是快喷，还不到减速的那一团。
    expect(player.frostUntil ?? 0).toBe(0);
    expect(untilHits(world, player, messages, firstAt, first + 1)).toBeGreaterThan(0);
    expect(player.frostUntil).toBeGreaterThan(firstAt);
    expect(messages.some(m => m.t === 'effects' && m.id === player.id && m.effects.some(e => e.id === 'frostSlow'))).toBe(true);
  });

  it('梗怪仍按自己的机制出手，不参与物种轮换', () => {
    const world = new World(map, () => 0.5);
    const monsterId = world.spawnMonster(100.5, 100.5, 'ghost', 25, null, true, false, { rare: true, rareId: 'meme_keyboard' });
    const monster = world['monstersById'].get(monsterId)!;
    const messages: ServerMsg[] = [];
    const playerId = world.join('梗怪验收', { send: msg => messages.push(msg) }, 0, { x: 106.5, z: 100.5 },
      undefined, {}, null, { characterId: 1, classId: 'adventurer', xp: totalXpForLevel(10), faction: 'stonewatch',
        appearance: defaultAppearance('male'), quests: readQuestState(undefined, 10) });
    const player = world['players'].get(playerId)!;
    player.maxHp = player.hp = 100_000;
    const style = MEME_MONSTER_ATTACKS.ranged;
    const hits = style.hits ?? 1;
    expect(untilHits(world, player, messages, 0, hits * 2)).toBeGreaterThan(0);
    // 轮换位置不会被梗怪的出手推着走。
    expect(monster.attackStep).toBe(0);
    expect(incoming(messages, player.id)).toEqual([...expected(monster, style), ...expected(monster, style)]);
  });

  it('倒地后下一场从第一段重新开始', () => {
    const { world, monster, player, messages } = setup('wolf');
    untilHits(world, player, messages, 0, 1);
    expect(monster.attackStep).toBe(1 % MONSTER_ATTACKS.wolf.length);
    world['dealDamage'](player, monster, monster.hp, 10_000);
    expect(monster.dead).toBe(true);
    expect(monster.attackStep).toBe(0);
  });

  it('每个物种一轮的伤害与用时和原来的普攻接近，停步距离按最长的一段算', () => {
    for (const kind of REGULAR_MONSTER_KINDS) {
      const rotation = MONSTER_ATTACKS[kind];
      const damage = rotation.reduce((sum, step) => sum + (step.hits ?? 1) * (step.damageScale ?? 1), 0);
      const time = rotation.reduce((sum, step) => sum + (step.intervalMs ?? MONSTER_ATTACK_INTERVAL_MS), 0);
      const ratio = (damage / time) / (1 / MONSTER_ATTACK_INTERVAL_MS);
      expect(ratio, kind).toBeGreaterThan(.9);
      expect(ratio, kind).toBeLessThan(1.15);
      // 停步距离按最长的一段算，短程那几下也够得着。
      const maxReach = Math.max(...rotation.map(step => step.reach ?? 0));
      const { monster } = setup(kind, 1);
      expect(monster.reach ?? 0, kind).toBe(maxReach);
      expect(monster.stopDistance, kind).toBeCloseTo(MONSTER_STOP_DISTANCE + MONSTERS[kind].combatRadius + maxReach);
      // 伤害明显高于普攻的那一下都要看得见前摇，并按重击显示。
      for (const step of rotation) {
        if ((step.damageScale ?? 1) > 1.2) expect(step).toMatchObject({ windupMs: expect.any(Number), heavy: true });
      }
    }
  });

  it('裂隙恶魔蓄力裂地时，怪物身边的人都一起挨砸', () => {
    const { world, monster, player, messages } = setup('demon', 1.2);
    const bystanderId = world.join('旁观挨砸', { send: msg => messages.push(msg) }, 0, { x: monster.x - 1.5, z: monster.z },
      undefined, {}, null, { characterId: 2, classId: 'adventurer', xp: totalXpForLevel(10), faction: 'stonewatch',
        appearance: defaultAppearance('male'), quests: readQuestState(undefined, 10) });
    const bystander = world['players'].get(bystanderId)!;
    bystander.maxHp = bystander.hp = 100_000;
    const combo = MONSTER_ATTACKS.demon[0]!, slam = MONSTER_ATTACKS.demon[1]!;
    const comboDamage = (combo.hits ?? 1) * eachHit(monster, combo);
    let now = 0;
    // 两段裂隙连击只打当前目标，旁边的人还安全。
    while (player.hp > 100_000 - comboDamage && now < 10_000) world.tick(now += TICK_MS);
    expect(100_000 - player.hp).toBe(comboDamage);
    expect(bystander.hp).toBe(100_000);
    // 下一手蓄力裂地按落点半径结算，旁边的人也吃这一下。
    while (bystander.hp === 100_000 && now < 20_000) world.tick(now += TICK_MS);
    expect(100_000 - bystander.hp).toBe(eachHit(monster, slam));
  });

  it('荒原蛮牛冲锋蓄力时目标后退，先扑上去再撞', () => {
    const { world, monster, player, messages } = setup('bull', 1.2);
    const charge = MONSTER_ATTACKS.bull[0]!;
    let now = 0;
    for (let i = 0; i < 20 && !monster.burst; i++) world.tick(now += TICK_MS);
    expect(monster.burst).toBeDefined();
    // 蓄力到一半玩家拉开距离：扑不到就整次作废，扑到才结算。
    player.x = monster.x + 4.2;
    player.z = monster.z;
    const from = monster.x;
    expect(untilHits(world, player, messages, 0, 1)).toBeGreaterThan(0);
    expect(monster.x).toBeGreaterThan(from + 1);
    expect(incoming(messages, player.id)).toEqual([eachHit(monster, charge)]);
  });

  it('冲锋蓄力时目标跑得太远，扑不到就整次作废', () => {
    const { world, monster, player, messages } = setup('bull', 1.2);
    let now = 0;
    for (let i = 0; i < 20 && !monster.burst; i++) world.tick(now += TICK_MS);
    expect(monster.burst).toBeDefined();
    // 超出扑咬距离，这一下不补刀。
    player.x = monster.x + 7;
    for (let i = 0; i < 12; i++) world.tick(now += TICK_MS);
    expect(monster.burst).toBeUndefined();
    expect(incoming(messages, player.id)).toEqual([]);
  });
});
