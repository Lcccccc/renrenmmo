import { describe, expect, it } from 'vitest';
import {
  ARMOR_BREAK_MS,
  defaultAppearance,
  emptyMap,
  villagePositions,
} from '@mmo/shared';
import type { Equipment, Inventory, ServerMsg } from '@mmo/shared';
import { World } from '../src/world';
import type { Character, Monster, Player } from '../src/entity';

interface Internals {
  players: Map<number, Player>;
  monsters: Monster[];
  dealDamage(attacker: Character, target: Character, amount: number, now: number,
    shot?: unknown, fx?: Record<string, unknown>, kind?: 'melee' | 'ranged' | 'ground' | 'breath'): void;
  playerAttack(player: Player, now: number): void;
  applySetDamage(attacker: Player, target: Character, amount: number, now: number, effect: 'windExtra'): number;
  applyReflectedDamage(attacker: Character, amount: number, now: number, source: Player): void;
}

function setup(equipment: Equipment, setRandom: () => number = () => 0, items: Inventory = {}) {
  const messages: ServerMsg[] = [];
  const world = new World(emptyMap(256), () => 0.99, undefined, undefined, () => 0, () => 0, () => 0, undefined, setRandom);
  const id = world.join('套装试炼', { send: message => messages.push(message) }, 0, { x: 50, z: 50 }, undefined, items, undefined, {
    characterId: 700, faction: 'stonewatch', appearance: defaultAppearance('male'), equipment,
  });
  const otherId = world.join('套装对手', { send: () => {} }, 0, { x: 51, z: 50 }, undefined, {}, undefined, {
    characterId: 701, faction: 'tidebound', appearance: defaultAppearance('female'),
  });
  const internals = world as unknown as Internals;
  const player = internals.players.get(id)!;
  const enemy = internals.players.get(otherId)!;
  const spawn = (x: number, z = 50) => {
    const monsterId = world.spawnMonster(x, z);
    return internals.monsters.find(monster => monster.id === monsterId)!;
  };
  return { world, internals, messages, id, otherId, player, enemy, spawn };
}

function hits(messages: ServerMsg[]): Extract<ServerMsg, { t: 'hit' }>[] {
  return messages.filter((message): message is Extract<ServerMsg, { t: 'hit' }> => message.t === 'hit');
}

describe('服务器端套装效果', () => {
  it('拓荒者 4 件让药水恢复量提高 20%', () => {
    const s = setup({
      head: 'pioneer_head', chest: 'pioneer_chest', hands: 'pioneer_hands', legs: 'pioneer_legs',
    }, () => 0, { potion: 1 });
    s.player.hp = 40;
    expect(s.world.useItem(s.id, 'potion', 6_000)).toBe(true);
    expect(s.player.hp).toBe(88);
  });

  it('拓荒者 5 件脱战后的下一击带伏击标记', () => {
    const s = setup({
      head: 'pioneer_head', chest: 'pioneer_chest', hands: 'pioneer_hands', legs: 'pioneer_legs', feet: 'pioneer_feet',
    });
    for (let now = 50; now <= 5_000; now += 50) s.world.tick(now);
    s.world.setTarget(s.id, s.otherId);
    s.world.tick(5_050);
    expect(hits(s.messages).some(hit => hit.skillFx?.set === 'ambush')).toBe(true);
  });

  it('猎风者 5 件近战暴击追加一次独立斩击', () => {
    const s = setup({
      head: 'windstalker_head', chest: 'windstalker_chest', hands: 'windstalker_hands',
      legs: 'windstalker_legs', feet: 'windstalker_feet',
    });
    s.world.setTarget(s.id, s.otherId);
    s.world.tick(50);
    const setHits = hits(s.messages).filter(hit => hit.skillFx?.set === 'windExtra');
    expect(setHits).toHaveLength(1);
    expect(setHits[0]!.damage).toBeGreaterThan(0);
  });

  it('主攻击被闪避时不会触发猎风者追加斩击或消耗其冷却', () => {
    const s = setup({
      head: 'windstalker_head', chest: 'windstalker_chest', hands: 'windstalker_hands',
      legs: 'windstalker_legs', feet: 'windstalker_feet',
    });
    s.enemy.dodgeUntil = 1_000;
    const hp = s.enemy.hp;
    s.world.setTarget(s.id, s.otherId);
    s.world.tick(50);
    expect(s.enemy.hp).toBe(hp);
    expect(hits(s.messages).some(hit => hit.skillFx?.set === 'windExtra')).toBe(false);
    expect(s.player.setRuntime.windExtraReadyAt).toBe(0);
  });

  it('套装追加伤害遵守安全区和护盾判定', () => {
    const s = setup({});
    const hp = s.enemy.hp;
    const village = villagePositions(s.world.map.size).find(v => v.faction === s.enemy.faction)!;
    Object.assign(s.enemy, { x: village.x, z: village.z });
    expect(s.internals.applySetDamage(s.player, s.enemy, 20, 1_000, 'windExtra')).toBe(0);
    expect(s.enemy.hp).toBe(hp);

    Object.assign(s.enemy, { x: 51, z: 50 });
    s.enemy.setRuntime.oathShield = 12;
    s.enemy.setRuntime.oathShieldUntil = 5_000;
    s.enemy.shieldAmount = 8;
    s.enemy.shieldUntil = 5_000;
    expect(s.internals.applySetDamage(s.player, s.enemy, 20, 1_000, 'windExtra')).toBe(0);
    expect(s.enemy.hp).toBe(hp);
    expect(s.enemy.setRuntime.oathShield).toBe(0);
    expect(s.enemy.shieldAmount).toBe(0);
  });

  it('反伤先消耗套装护盾，再扣生命', () => {
    const s = setup({});
    const hp = s.player.hp;
    s.player.setRuntime.oathShield = 20;
    s.player.setRuntime.oathShieldUntil = 5_000;
    s.internals.applyReflectedDamage(s.player, 12, 1_000, s.enemy);
    expect(s.player.hp).toBe(hp);
    expect(s.player.setRuntime.oathShield).toBe(8);
  });

  it('守备军 5 件自动格挡并进入冷却，首领震地不触发', () => {
    const s = setup({
      head: 'garrison_head', chest: 'garrison_chest', hands: 'garrison_hands',
      legs: 'garrison_legs', feet: 'garrison_feet', offHand: 'shield_1',
    });
    const before = s.player.hp;
    s.internals.dealDamage(s.enemy, s.player, 100, 1_000, undefined, {}, 'melee');
    expect(s.player.hp).toBeGreaterThan(before - 100);
    expect(s.player.setRuntime.blockReadyAt).toBeGreaterThan(1_000);
    expect(s.messages).toContainEqual(expect.objectContaining({ t: 'setFx', effect: 'block' }));

    const hp = s.player.hp;
    s.internals.dealDamage(s.enemy, s.player, 100, 1_100, undefined, {}, 'melee');
    expect(s.player.hp).toBeLessThan(hp);
  });

  it('守备军 5 件不会格挡首领的震地与吐息', () => {
    const s = setup({
      head: 'garrison_head', chest: 'garrison_chest', hands: 'garrison_hands',
      legs: 'garrison_legs', feet: 'garrison_feet', offHand: 'shield_1',
    });
    const blockAt = s.player.setRuntime.blockReadyAt;
    s.internals.dealDamage(s.player, s.enemy, 100, 1_000, undefined, {}, 'ground');
    expect(s.player.setRuntime.blockReadyAt).toBe(blockAt);
  });

  it('守誓者 4 件生成护盾，护盾先吸收伤害', () => {
    const s = setup({
      head: 'oathkeeper_head', chest: 'oathkeeper_chest', hands: 'oathkeeper_hands', legs: 'oathkeeper_legs',
    });
    s.world.tick(50);
    expect(s.player.setRuntime.oathShield).toBeGreaterThan(0);
    const shield = s.player.setRuntime.oathShield, hp = s.player.hp;
    s.internals.dealDamage(s.enemy, s.player, 1, 100, undefined, {}, 'melee');
    expect(s.player.hp).toBe(hp);
    expect(s.player.setRuntime.oathShield).toBeLessThan(shield);
  });

  it('守誓者 5 件在 PvE 致命伤时免死并恢复到 15%', () => {
    const s = setup({
      head: 'oathkeeper_head', chest: 'oathkeeper_chest', hands: 'oathkeeper_hands',
      legs: 'oathkeeper_legs', feet: 'oathkeeper_feet',
    });
    const monster = s.spawn(52);
    s.player.hp = 1;
    s.internals.dealDamage(monster, s.player, 999, 1_000, undefined, {}, 'melee');
    expect(s.player.dead).toBe(false);
    expect(s.player.hp).toBe(Math.round(s.player.maxHp * .15));
    expect(s.player.setRuntime.lastStandUntil).toBeGreaterThan(1_000);
    expect(s.messages).toContainEqual(expect.objectContaining({ t: 'setFx', effect: 'lastStand' }));
  });

  it('龙裔 5 件在低血量进入龙血，吸血提高', () => {
    const s = setup({
      head: 'dragonspawn_head', chest: 'dragonspawn_chest', hands: 'dragonspawn_hands',
      legs: 'dragonspawn_legs', feet: 'dragonspawn_feet',
    });
    s.player.hp = Math.floor(s.player.maxHp * .3);
    s.world.tick(50);
    expect(s.player.setRuntime.dragonBloodUntil).toBeGreaterThan(50);
    const hp = s.player.hp;
    s.internals.dealDamage(s.player, s.enemy, 20, 51, undefined, {}, 'melee');
    expect(s.player.hp).toBeGreaterThan(hp);
  });

  it('破军者 4 件把破甲延长两秒', () => {
    const s = setup({
      head: 'breaker_head', chest: 'breaker_chest', hands: 'breaker_hands', legs: 'breaker_legs',
    });
    const monster = s.spawn(51);
    s.player.armorBreakUntil = 1_100;
    s.world.setTarget(s.id, monster.id);
    s.internals.playerAttack(s.player, 1_000);
    expect(monster.brokenArmorUntil).toBe(1_000 + ARMOR_BREAK_MS + 2_000);
  });

  it('破军者 5 件把破甲扩散给四米内的另一个怪物', () => {
    const s = setup({
      head: 'breaker_head', chest: 'breaker_chest', hands: 'breaker_hands',
      legs: 'breaker_legs', feet: 'breaker_feet',
    }, () => 0);
    const target = s.spawn(51);
    const other = s.spawn(53);
    target.brokenArmorUntil = 5_000;
    s.world.setTarget(s.id, target.id);
    s.internals.playerAttack(s.player, 1_000);
    expect(other.brokenArmorUntil).toBeGreaterThan(1_000);
  });

  it('破军者主攻击被闪避时不会扩散破甲', () => {
    const s = setup({
      head: 'breaker_head', chest: 'breaker_chest', hands: 'breaker_hands',
      legs: 'breaker_legs', feet: 'breaker_feet',
    }, () => 0);
    const other = s.spawn(52);
    s.enemy.brokenArmorUntil = 5_000;
    s.enemy.dodgeUntil = 5_000;
    s.world.setTarget(s.id, s.otherId);
    s.internals.playerAttack(s.player, 1_000);
    expect(other.brokenArmorUntil ?? 0).toBe(0);
  });
});
