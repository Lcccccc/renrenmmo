import { describe, expect, it } from 'vitest';
import {
  defaultAppearance, emptyMap, HEAL_THREAT_RATIO_ATTACKED, HEAL_THREAT_RATIO_OTHER,
  MONSTER_RESPAWN_MAX_MS, POTION_HEAL, readQuestState,
  THREAT_MULTIPLIER_BLAST, THREAT_MULTIPLIER_GUARD, THREAT_MULTIPLIER_KNOCKBACK, TICK_MS, totalXpForLevel,
} from '@mmo/shared';
import type { ServerMsg } from '@mmo/shared';
import type { Character, Monster, Player } from '../src/entity';
import { World } from '../src/world';

const bridge = { x: 176, z: 125, w: 8, d: 6 };
const map = { ...emptyMap(256), bridges: [bridge, bridge] };

/** 带时钟的世界，方便按 tick 或按毫秒推进。 */
class Sim {
  now = 1000;
  constructor(readonly world: World) {}

  tick(n = 1): void {
    for (let i = 0; i < n; i++) {
      this.now += TICK_MS;
      this.world.tick(this.now);
    }
  }

  runMs(ms: number): void {
    this.tick(Math.round(ms / TICK_MS));
  }

  runUntil(condition: () => boolean, maxMs: number): boolean {
    const deadline = this.now + maxMs;
    while (this.now < deadline) {
      if (condition()) return true;
      this.tick();
    }
    return condition();
  }
}

/**
 * 一只打不死的怪和几名站在 10 米外的玩家：超出索敌范围，怪物不会自己找上门，
 * 只会因为挨打进入战斗。
 */
function setup(count = 2) {
  const world = new World(map, () => 0.5);
  const sim = new Sim(world);
  const monster = world['monstersById'].get(world.spawnMonster(100.5, 100.5))!;
  monster.maxHp = monster.hp = 1_000_000;
  const players: Player[] = [], messages: ServerMsg[][] = [];
  for (let i = 0; i < count; i++) {
    const inbox: ServerMsg[] = [];
    messages.push(inbox);
    const id = world.join('队员' + i, { send: m => inbox.push(m) }, 0, { x: 110.5, z: 100.5 + i },
      undefined, { battle_sigil: 3, potion: 2 }, null, { characterId: i + 1, xp: totalXpForLevel(10),
        faction: 'stonewatch', appearance: defaultAppearance('male'), quests: readQuestState(undefined, 10) });
    players.push(world['players'].get(id)!);
  }
  return { world, sim, monster, players, messages };
}

const threatOf = (m: Monster, playerId: number): number => m.threat.get(playerId)?.threat ?? 0;
const hit = (world: World, attacker: Character, target: Character, amount: number, now: number,
  fx?: { repel?: true; spell?: 'arcaneBurst' }): void => {
  world['dealDamage'](attacker, target, amount, now, undefined, fx);
};

describe('仇恨产生', () => {
  it('伤害按实际扣血记仇恨，坚守、震退和奥术爆破各有倍率', () => {
    const { world, monster, players } = setup(4);
    const [plain, guard, repel, blast] = players;
    hit(world, plain, monster, 10, 1000);
    hit(world, guard, monster, 10, 1000);
    guard.guardUntil = 1500;
    hit(world, guard, monster, 10, 1000);
    hit(world, repel, monster, 10, 1000, { repel: true });
    hit(world, blast, monster, 10, 1000, { spell: 'arcaneBurst' });
    expect(threatOf(monster, plain.id)).toBe(10);
    expect(threatOf(monster, guard.id)).toBeCloseTo(10 + 10 * THREAT_MULTIPLIER_GUARD);
    expect(threatOf(monster, repel.id)).toBeCloseTo(10 * THREAT_MULTIPLIER_KNOCKBACK);
    expect(threatOf(monster, blast.id)).toBeCloseTo(10 * THREAT_MULTIPLIER_BLAST);
  });

  it('反甲反弹和套装追加伤害记给来源玩家', () => {
    const { world, monster, players } = setup(2);
    const [, b] = players;
    world['applyReflectedDamage'](monster, 7, 1100, b);
    expect(threatOf(monster, b.id)).toBe(7);
    expect(world['applySetDamage'](b, monster, 9, 1200, 'windExtra')).toBe(9);
    expect(threatOf(monster, b.id)).toBe(16);
  });

  it('怪物打玩家、玩家互打都不产生仇恨', () => {
    const { world, monster, players } = setup(2);
    const [a, b] = players;
    hit(world, monster, a, 5, 1000);
    hit(world, b, a, 5, 1000);
    expect(monster.threat.size).toBe(0);
  });

  it('治疗仇恨分两档：正被这只怪攻击的人 0.6，其他 0.2', () => {
    const { world, monster, players } = setup(2);
    const [a, b] = players;
    hit(world, a, monster, 10, 1000);
    a.hp = b.hp = 50;
    const own = threatOf(monster, a.id);
    expect(world.useItem(a.id, 'potion', 6000)).toBe(true);
    expect(threatOf(monster, a.id)).toBeCloseTo(own + POTION_HEAL * HEAL_THREAT_RATIO_ATTACKED);
    expect(world.useItem(b.id, 'potion', 6000)).toBe(true);
    expect(threatOf(monster, b.id)).toBeCloseTo(POTION_HEAL * HEAL_THREAT_RATIO_OTHER);
  });

});

describe('目标选择', () => {
  it('候选要达到「当前 × 1.1 + 5」并间隔 1.5 秒才换目标，换目标时广播 monsterTarget', () => {
    const { world, sim, monster, players, messages } = setup(2);
    const [a, b] = players;
    hit(world, a, monster, 10, sim.now);
    sim.tick();
    expect(monster.targetId).toBe(a.id);
    // 10 × 1.1 + 5 = 16：差 1 点不换，补上之后才换。
    hit(world, b, monster, 15, sim.now);
    sim.runMs(2000);
    expect(monster.targetId).toBe(a.id);
    hit(world, b, monster, 1, sim.now);
    expect(sim.runUntil(() => monster.targetId === b.id, 2000)).toBe(true);
    expect(messages[0]).toContainEqual({ t: 'monsterTarget', id: monster.id, targetId: a.id });
    expect(messages[0]).toContainEqual({ t: 'monsterTarget', id: monster.id, targetId: b.id });
    expect(world.stats.threatSwitches).toBe(1);
  });

  it('当前目标失效时直接换：死亡、离场、断线和进安全区都会删掉条目，没有有效条目就脱战回满血', () => {
    const { world, sim, monster, players } = setup(3);
    const [a, b, c] = players;
    hit(world, a, monster, 10, sim.now);
    hit(world, b, monster, 10, sim.now);
    hit(world, c, monster, 10, sim.now);
    sim.tick();
    world.disconnect(b.id);
    expect(monster.threat.has(b.id)).toBe(false);
    // 玩家进了安全区：定期清理会删掉他的条目，怪物仍在追其他人。
    Object.assign(c, { x: 128.5, z: 128.5 });
    sim.runMs(600);
    expect(monster.threat.has(c.id)).toBe(false);
    expect(monster.ai).toBe('chase');
    world.leave(a.id);
    expect(monster.threat.size).toBe(0);
    expect(sim.runUntil(() => monster.ai === 'return', 1000)).toBe(true);
    expect(monster.hp).toBe(monster.maxHp);
    expect(monster.targetId).toBe(0);
  });

  it('怪物死亡和重生都会清空仇恨表', () => {
    const { world, sim, monster, players } = setup(1);
    hit(world, players[0]!, monster, 10, sim.now);
    expect(monster.threat.size).toBe(1);
    hit(world, players[0]!, monster, monster.hp, sim.now + TICK_MS);
    expect(monster.dead).toBe(true);
    expect(monster.threat.size).toBe(0);
    expect(monster.targetId).toBe(0);
    expect(sim.runUntil(() => !world.getMonster(monster.id)!.dead, MONSTER_RESPAWN_MAX_MS + 2000)).toBe(true);
    expect(monster.threat.size).toBe(0);
  });

  it('玩家死亡会删掉他在所有怪物身上的条目', () => {
    const { world, monster, players } = setup(1);
    const other = world['monstersById'].get(world.spawnMonster(104.5, 100.5))!;
    hit(world, players[0]!, monster, 10, 1000);
    hit(world, players[0]!, other, 10, 1000);
    hit(world, monster, players[0]!, players[0]!.hp, 1100);
    expect(players[0]!.dead).toBe(true);
    expect(monster.threat.size).toBe(0);
    expect(other.threat.size).toBe(0);
  });

  it('位移期间不换目标，结束后按最新仇恨重选', () => {
    const { world, sim, monster, players } = setup(2);
    const [a, b] = players;
    hit(world, a, monster, 10, sim.now);
    sim.runMs(2000);
    expect(monster.targetId).toBe(a.id);
    hit(world, b, monster, 100, sim.now);
    world['startCombatMotion'](monster, { x: monster.x + 1, z: monster.z }, 'repel', sim.now);
    sim.tick(2);
    expect(monster.targetId).toBe(a.id);
    expect(sim.runUntil(() => monster.targetId === b.id, 1000)).toBe(true);
  });
});



