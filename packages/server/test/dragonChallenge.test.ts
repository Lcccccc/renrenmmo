import { describe, expect, it } from 'vitest';
import {
  ANCIENT_DRAGON, defaultAppearance, DRAGON_LEGENDARIES, dragonStage, dragonStats, emptyMap, ITEMS, MAX_TOTAL_XP,
  questSnapshot, readQuestState, totalXpForLevel,
} from '@mmo/shared';
import type { ItemId, ServerMsg } from '@mmo/shared';
import { DragonChallenge } from '../src/dragonChallenge';
import type { DragonBattle } from '../src/dragonChallenge';
import { World } from '../src/world';
import type { WorldPersistence } from '../src/world';

const now = 80_000;
const bridge = { x: 176, z: 125, w: 8, d: 6 };
const map = { ...emptyMap(256), bridges: [bridge, bridge] };
const profile = (characterId: number, xp = 0) => ({
  characterId, xp, faction: 'stonewatch' as const, appearance: defaultAppearance('female'),
  quests: { ...readQuestState(undefined, 1), storyChapter: 7 },
});
function connection() {
  const messages: ServerMsg[] = [];
  return { messages, send(msg: ServerMsg) { messages.push(msg); } };
}

function worldWithPendingTransfers() {
  const writes: Parameters<WorldPersistence['transfer']>[] = [];
  const world = new World(map, () => 0, {
    save() {}, settleDragon(_battle, confirm) { confirm(now + ANCIENT_DRAGON.respawnMs); },
    transfer(...args) { writes.push(args); },
  });
  const boss = world['monstersById'].get(world.spawnWorldBoss()!)!;
  return { world, boss, writes };
}

describe('中桥巨龙挑战', () => {
  it('每轮 11 次击败，停机经过多轮冷却也只唤醒下一条龙', () => {
    for (let kills = 0; kills < 33; kills++) {
      const round = Math.floor(kills / 11) + 1, level = 20 + kills % 11;
      expect(dragonStage(kills)).toEqual({ round, level });
      const dragon = new DragonChallenge('test');
      dragon.restore({ defeats: kills, readyAt: 5000 }, 4000);
      expect(dragon.status).toEqual({ round, level, phase: 'cooldown', respawnAt: 5000 });
      dragon.restore({ defeats: kills, readyAt: 5000 }, 10_000_000);
      expect(dragon.status).toEqual({ round, level, phase: 'alive' });
    }
    expect(dragonStats(20)).toEqual({ maxHp: 18_000, damage: 32, breath: 28, slam: 36, xp: 1200, goldMin: 100, goldMax: 160 });
    expect(dragonStats(30)).toEqual({ maxHp: 42_000, damage: 52, breath: 48, slam: 56, xp: 2200, goldMin: 200, goldMax: 260 });
  });

  it('按角色累计全场，最后 60 秒和 1% 都包含端点，权重边界属于下一位', () => {
    for (const [roll, winner] of [[.249999, 11], [.25, 22]]) {
      const dragon = new DragonChallenge('test');
      dragon.hit(11, 179, 0, false);
      dragon.hit(11, 1, now - 60_000, false);
      dragon.hit(22, 540, now, true);
      dragon.hit(33, 900, now - 60_001, true);
      dragon.hit(44, 179, now, true);
      const rolls = [roll, .99, 0, .9999];
      const { rewards } = dragon.finish(now, () => rolls.shift()!, id => id === 11 ? true : undefined);
      expect(rewards.map(r => [r.characterId, r.xp, r.gold, r.story])).toEqual([
        [11, 1200, 100, true], [22, 1200, 160, true],
      ]);
      expect(rewards.filter(r => r.equipment)).toMatchObject([{ characterId: winner, equipment: 'pistol_5' }]);
    }
  });

  it('101 人的伤害都不足 1% 时仍掉一件装备，失效贡献者不能获选', () => {
    const dragon = new DragonChallenge('test');
    dragon.hit(999, 1000, now - 60_001, true);
    for (let id = 0; id < 101; id++) dragon.hit(id + 1, 178, now, true);
    const { rewards } = dragon.finish(now, () => .5, () => true);
    expect(rewards).toMatchObject([{ characterId: 51, xp: 0, gold: 0, sigils: 0, embers: 0, story: false, equipment: 'hammer_5' }]);
  });

  it('逐级检查完整装备池及每个等宽抽奖区间', () => {
    for (let level = 20; level <= 30; level++) {
      const chance = [0, 0, 0, 0, 0, .10, .15, .20, .25, .30, 1][level - 20]!;
      const rare = ['blade', 'axe', 'hammer', 'pistol'].map(type => type + (level < 25 ? '_5' : '_6'));
      const check = (roll: number, item: string, quality: string) => {
        const dragon = new DragonChallenge('test');
        dragon.restore({ defeats: level - 20, readyAt: 0 }, now);
        dragon.hit(1, dragonStats(level).maxHp, now, false);
        const rolls = [0, roll, .99];
        const battle = dragon.finish(now, () => rolls.shift()!, () => false);
        expect(battle.rewards).toMatchObject([{ equipment: item }]);
        expect(ITEMS[item as ItemId].quality).toBe(quality);
      };
      if (chance < 1) rare.forEach((item, i) => check((1 - chance) * (i + .5) / rare.length, item, 'rare'));
      if (chance > 0) {
        check(1 - chance, DRAGON_LEGENDARIES[0], 'legendary');
        if (chance < 1) check(1 - chance - 1e-8, rare[rare.length - 1]!, 'rare');
        DRAGON_LEGENDARIES.forEach((item, i) => check(1 - chance + chance * (i + .5) / DRAGON_LEGENDARIES.length, item, 'legendary'));
      }
    }
  });

  it('30 级龙等整场确认才开始 30 分钟冷却，个人确认后才发布奖励，期间 PvP 只损失少量财物', () => {
    let settle!: (readyAt: number) => void;
    const order: string[] = [];
    const writes: Parameters<WorldPersistence['transfer']>[] = [];
    const world = new World(map, () => 0, {
      save() {},
      settleDragon(battle, confirmed) { order.push('battle'); expect(battle.encounter).toBe(11); settle = confirmed; },
      transfer(...args) { order.push(args[2].kind); writes.push(args); },
    });
    const id = world.spawnWorldBoss({ defeats: 10, readyAt: 0 })!;
    const boss = world['monstersById'].get(id)!;
    const conn = connection();
    const playerId = world.join('挑战者', conn, 0, boss, undefined, {}, null, profile(4));
    const foeId = world.join('对手', connection(), 0, boss, undefined, {}, null, { ...profile(5), faction: 'tidebound' });
    const player = world['players'].get(playerId)!;
    conn.messages.length = 0;
    world['dealDamage'](player, boss, boss.hp, now);
    const reconnect = connection();
    world.reconnect(playerId, reconnect, now);
    const self = reconnect.messages.flatMap(m => m.t === 'enter' ? m.entities : []).find(e => e.id === playerId);
    expect(self).toMatchObject({ level: 1, hp: 100, maxHp: 100 });
    expect(reconnect.messages.some(m => m.t === 'inv' || m.t === 'progression' || m.t === 'quests')).toBe(false);
    world.reconnect(playerId, conn, now);
    world['dealDamage'](world['players'].get(foeId)!, player, 1000, now + 1);
    expect(order).toEqual(['battle', 'dragon', 'death']);
    const death = writes[1][2];
    expect(death).toMatchObject({ kind: 'death', stacks: [
      { item: 'gold', count: 20 }, { item: 'battle_sigil', count: 1 },
    ] });
    const rewardItems = writes[0][1].items;
    const keptItems = writes[1][1].items;
    expect(keptItems.dragon_blade).toBe(rewardItems.dragon_blade);
    expect(keptItems.dragon_ember).toBe(rewardItems.dragon_ember);
    expect(keptItems.gold).toBe((rewardItems.gold ?? 0) - 20);
    expect(keptItems.battle_sigil).toBe((rewardItems.battle_sigil ?? 0) - 1);
    expect(writes[0][1]).toMatchObject({ xp: 2200, quests: { storyCount: 1 } });
    expect(conn.messages.some(m => m.t === 'inv' || m.t === 'progression' || m.t === 'quests')).toBe(false);
    expect(conn.messages).toContainEqual({ t: 'bossStatus', status: { round: 1, level: 30, phase: 'settling' } });
    world.tick(now + ANCIENT_DRAGON.respawnMs);
    expect(boss.dead).toBe(true);
    const until = now + 2 * ANCIENT_DRAGON.respawnMs;
    settle(until);
    expect(conn.messages).toContainEqual({ t: 'bossStatus', status: { round: 2, level: 20, phase: 'cooldown', respawnAt: until } });
    writes[0][3]('reward', now + ANCIENT_DRAGON.respawnMs);
    expect(conn.messages).toContainEqual(expect.objectContaining({ t: 'progression', xp: 2200 }));
    writes[1][3]('death', now + ANCIENT_DRAGON.respawnMs + 1);
    expect(world.getPlayer(playerId)!.items).toEqual(keptItems);
    world.tick(until - 1);
    expect(boss.dead).toBe(true);
    world.tick(until);
    expect(boss).toMatchObject({ level: 20, dead: false, hp: 18_000, attackDamage: 32 });
    expect(conn.messages).toContainEqual(expect.objectContaining({ t: 'bossStatus', status: { round: 2, level: 20, phase: 'alive' } }));
  });

  it('击败后满 30 分钟才在全地图公告一次，进场和重连只同步当前首领状态', () => {
    const world = new World(map, () => 0);
    const boss = world['monstersById'].get(world.spawnWorldBoss()!)!;
    const fighter = connection(), west = connection(), east = connection(), offline = connection();
    const id = world.join('挑战者', fighter, 0, boss, undefined, {}, null, profile(1));
    const westPos = { x: 8, z: 8 }, eastPos = { x: 248, z: 248 };
    const westId = world.join('西岸守望者', west, 0, westPos, undefined, {}, null, profile(2));
    const offlineId = world.join('离线者', offline, 0, westPos, undefined, {}, null, profile(3));
    world.disconnect(offlineId);
    world['dealDamage'](world['players'].get(id)!, boss, boss.hp, now);
    const until = now + 30 * 60_000;
    const cooldown = { t: 'bossStatus', status: { round: 1, level: 21, phase: 'cooldown', respawnAt: until } };
    expect(west.messages).toContainEqual(cooldown);
    world.tick(now + 10 * 60_000);
    expect(boss.dead).toBe(true);
    world.join('东岸同盟者', east, until - 2, eastPos, undefined, {}, null, { ...profile(4), faction: 'tidebound' });
    expect(east.messages).toContainEqual(cooldown);
    const notices = (conn: ReturnType<typeof connection>) =>
      conn.messages.flatMap(m => m.t === 'bossStatus' && m.notice ? [m.notice] : []);
    world.tick(until - 1);
    for (const conn of [fighter, west, east]) expect(notices(conn)).toEqual([]);

    world.tick(until);
    world.tick(until + 50);
    const [notice] = notices(fighter);
    expect(notice).toMatchObject({ t: 'systemNotice', channel: 'system', text: '远古巨龙已在中桥重生（第 1 轮 · 21 级）。' });
    for (const conn of [fighter, west, east]) expect(notices(conn)).toEqual([notice]);
    expect(notices(offline)).toEqual([]);
    for (const conn of [west, east]) {
      expect(conn.messages.some(m => m.t === 'enter' && m.entities.some(e => e.id === boss.id))).toBe(false);
    }
    const reconnected = connection();
    world.reconnect(westId, reconnected, until + 100);
    expect(reconnected.messages).toContainEqual({ t: 'bossStatus', status: { round: 1, level: 21, phase: 'alive' } });
    expect(notices(reconnected)).toEqual([]);
  });

  it('重登换实体仍接续有效伤害，离线达标者重启后领取一次，重伤溢出不算贡献', () => {
    let saved!: DragonBattle;
    const world = new World(map, () => 0, {
      save() {}, settleDragon(b, confirm) { saved = b; confirm(now + ANCIENT_DRAGON.respawnMs); },
      transfer(_id, _state, _change, confirm) { confirm('online', now); },
    });
    const id = world.spawnWorldBoss()!, boss = world['monstersById'].get(id)!;
    boss.hp = 181;
    for (const damage of [100, 80]) {
      const p = world.join('先行者', connection(), 0, boss, undefined, {}, null, profile(101));
      world['dealDamage'](world['players'].get(p)!, boss, damage, now - 1000);
      world.leave(p);
    }
    const last = world.join('末击者', connection(), 0, boss, undefined, {}, null, profile(102));
    world['dealDamage'](world['players'].get(last)!, boss, 20_000, now);
    expect(saved.rewards).toMatchObject([{ characterId: 101, story: true, xp: 1200, equipment: 'blade_5' }]);
    const restored = new World(map);
    restored.restoreDragonRewards(saved.rewards);
    const fresh = restored.spawnWorldBoss({ defeats: 1, readyAt: 0 })!;
    expect(restored.getMonster(fresh)).toMatchObject({ hp: 20_400, level: 21 });
    const player = restored.join('先行者', connection(), now, undefined, undefined, {}, null, profile(101, MAX_TOTAL_XP));
    expect(restored.getPlayer(player)).toMatchObject({ xp: MAX_TOTAL_XP, items: { battle_sigil: 6, dragon_ember: 1, blade_5: 1 },
      quests: { storyCount: 1 } });
    restored.reconnect(player, connection(), now + 1);
    expect(restored.getPlayer(player)!.items.battle_sigil).toBe(6);
    expect(restored['dragon'].pending(101)).toEqual([]);
  });

  it.each(['留场重连', '离场重登'] as const)('满包倒地后断线，%s时才领取巨龙奖励，重复连接不重复发奖', route => {
    const { world, boss, writes } = worldWithPendingTransfers();
    const stock = { potion: ITEMS.potion.maxCount };
    let id = world.join('先行者', connection(), 0, boss, undefined, stock, null, profile(101));
    const player = world['players'].get(id)!;
    const other = world.join('队友', connection(), 0, boss, undefined, {}, null, profile(102));
    boss.hp = 181;
    world['dealDamage'](player, boss, 180, now - 2);
    world['dealDamage'](boss, player, player.hp, now - 1);
    world.disconnect(id);
    expect(world.canLeave(id, now)).toBe(false);
    world['dealDamage'](world['players'].get(other)!, boss, 1, now);
    expect(world['dragon'].pending(101)).toMatchObject([{ equipment: 'blade_5' }]);
    expect(writes).toHaveLength(0);
    expect(world.getPlayer(id)).toMatchObject({ items: stock, xp: 0, quests: { storyCount: 0 } });

    const conn = connection(), lifetime = ANCIENT_DRAGON.reward.privateDropMs;
    let loginAt = now + 1;
    if (route === '留场重连') {
      world.reconnect(id, conn, loginAt);
    } else {
      world.tick(player.respawnAt);
      expect(world.canLeave(id, player.respawnAt)).toBe(true);
      const saved = world.getPlayer(id)!;
      world.leave(id);
      loginAt = now + lifetime + 1;
      world.tick(loginAt);
      expect(world.dropCount).toBe(0);
      id = world.join('先行者', conn, loginAt, saved, saved.hp, saved.items, saved.weapon,
        { ...profile(101, saved.xp), slots: saved.slots, quests: saved.quests });
    }
    world.disconnect(id);
    world.reconnect(id, conn, loginAt + 1);
    expect(writes).toHaveLength(1);
    expect(writes[0][1]).toMatchObject({ xp: 1200, quests: { storyCount: 1 } });
    expect(world.dropCount).toBe(0);
    const settledAt = loginAt + 10;
    writes[0][3]('reward', settledAt);
    const drops = conn.messages.flatMap(m => m.t === 'enter' ? m.entities.filter(e => e.kind === 'drop') : []);
    expect(drops).toMatchObject(['battle_sigil', 'dragon_ember', 'blade_5'].map(item => ({ item, ownerOnly: true })));
    world.reconnect(id, connection(), settledAt + 1);
    expect(writes).toHaveLength(1);
    world.tick(settledAt + lifetime - 1);
    expect(world.dropCount).toBe(3);
    world.tick(settledAt + lifetime);
    expect(world.dropCount).toBe(0);
  });

  it('多场奖励一起补领，部分写库后重连，每场仍只到账一次', () => {
    const { world, writes } = worldWithPendingTransfers();
    const reward = { worldKey: world['dragon'].worldKey, characterId: 101, encounter: 1,
      xp: 1200, gold: 100, sigils: 6, embers: 1, equipment: 'blade_5' as const, story: true };
    world.restoreDragonRewards([reward, { ...reward, encounter: 2 }]);
    const id = world.join('归来的队员', connection(), now, undefined, undefined, {}, null, profile(101));
    expect(writes.map(([, , change]) => change.kind === 'dragon' && change.encounter)).toEqual([1, 2]);
    writes[0][3]('first', now + 1);
    const conn = connection();
    world.reconnect(id, conn, now + 2);
    expect(conn.messages.some(m => m.t === 'progression' || m.t === 'inv' || m.t === 'quests')).toBe(false);
    expect(writes).toHaveLength(2);
    writes[1][3]('second', now + 3);
    expect(world.getPlayer(id)).toMatchObject({ xp: 2400, items: { gold: 200, blade_5: 2, battle_sigil: 12, dragon_ember: 2 },
      quests: { storyCount: 1 } });
    expect(conn.messages).toContainEqual(expect.objectContaining({ t: 'progression', xp: 2400 }));
    expect(world['dragon'].pending(101)).toEqual([]);
  });

  it('击龙后立即在 PvP 倒地，受保护补给进度与背包一起在死亡掉落确认后发布', () => {
    const { world, boss, writes } = worldWithPendingTransfers();
    const conn = connection(), owner = profile(101);
    const supply = questSnapshot(owner.quests, owner.characterId).offers[4];
    owner.quests.active.push({ slot: supply.slot, offerId: supply.id, count: supply.required });
    const id = world.join('挑战者', conn, 0, boss, undefined, { [supply.item!]: supply.required }, null, owner);
    const foe = world.join('对手', connection(), 0, boss, undefined, {}, null, { ...profile(102), faction: 'tidebound' });
    const player = world['players'].get(id)!;
    conn.messages.length = 0;
    world['dealDamage'](player, boss, boss.hp, now);
    world['dealDamage'](world['players'].get(foe)!, player, 1000, now + 1);
    expect(writes.map(([, state, change]) => [change.kind, state.quests?.active[0]?.count])).toEqual([
      ['dragon', supply.required], ['death', supply.required],
    ]);

    const updates = () => conn.messages.filter(m => m.t === 'inv' || m.t === 'quests');
    writes[0][3]('reward', now + 2);
    expect(updates()).toEqual([]);
    world.reconnect(id, conn, now + 3);
    expect(updates()).toEqual([]);
    writes[1][3]('death', now + 4);
    expect(updates()).toMatchObject([
      { t: 'inv', lostInPvp: true },
      { t: 'quests', state: { storyCount: 1, active: [{ offerId: supply.id, count: supply.required }] } },
    ]);
  });

  it('最高级吐息覆盖手枪极限射位，离开扇形和及时翻滚能躲过，震地按 4 米判定', () => {
    const world = new World(map), id = world.spawnWorldBoss({ defeats: 10, readyAt: 0 })!;
    const boss = world['monstersById'].get(id)!;
    const enter = (who: number, dx: number, dz: number) =>
      world.join('队员' + who, connection(), 0, { x: boss.x + dx, z: boss.z + dz }, undefined, {}, null, profile(who, totalXpForLevel(30)));
    const inRange = enter(10, 11.3, 0), far = enter(11, 12.1, 0), side = enter(12, 5, 5), dodge = enter(13, 8, 0);
    const edge = enter(16, ANCIENT_DRAGON.breath.range, 0);
    boss.targetId = inRange;
    world.tick(10_000);
    expect(boss.bossCast).toMatchObject({ skill: 'breath', resolvesAt: 11_200 });
    expect(world.useSkill(dodge, 'dodge', 11_100, { x: -1, z: 0 })).toBe(true);
    const full = world.getPlayer(inRange)!.hp;
    world.tick(11_200);
    expect([inRange, edge, far, side, dodge].map(p => world.getPlayer(p)!.hp)).toEqual([full - 48, full - 48, full, full, full]);
    const inner = enter(14, 0, 4), outer = enter(15, 0, -4.01);
    world.tick(21_200);
    expect(boss.bossCast).toMatchObject({ skill: 'slam', resolvesAt: 22_700 });
    world.tick(22_700);
    expect([inner, outer].map(p => world.getPlayer(p)!.hp)).toEqual([full - 56, full]);
  });
});
