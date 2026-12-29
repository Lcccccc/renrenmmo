import { describe, expect, it } from 'vitest';
import { ALLIANCE_TASK_COUNT, allianceBossWindow, allianceLevelForXp, allianceWelfare, emptyMap } from '@mmo/shared';
import type { ServerMsg } from '@mmo/shared';
import { World } from '../src/world';
import type { Connection } from '../src/world';
import type { Monster, Player } from '../src/entity';

class FakeConn implements Connection {
  readonly messages: ServerMsg[] = [];
  readonly history: ServerMsg[] = [];
  send(msg: ServerMsg): void { this.messages.push(msg); this.history.push(msg); }
  take(): ServerMsg[] { return this.messages.splice(0); }
}

const DAY = 24 * 60 * 60 * 1000;

function setup(level = 15, gold = 50_000) {
  let wall = 1_000_000;
  const world = new World(emptyMap(256, 4242), undefined, undefined, undefined, undefined, undefined, undefined, () => wall);
  const spawn = (name: string, characterId: number, x = 200) => {
    const conn = new FakeConn();
    const id = world.join(name, conn, 0, { x, z: 200 }, 500, {}, null, {
      characterId, faction: 'stonewatch', appearance: { skinTone: 'skin-1', hairStyle: 'short', hairColor: 'black', outfitColor: 'blue' } as never,
    });
    const p = (world as unknown as { players: Map<number, Player> }).players.get(id)!;
    p.level = level;
    p.bag.gold = gold;
    world.platformAction(id, { t: 'platform', op: 'sync' });
    conn.take();
    return { id, p, conn };
  };
  return { world, spawn, now: () => wall, advance: (ms: number) => { wall += ms; } };
}

const allianceOf = (conn: FakeConn) =>
  conn.history.filter(m => m.t === 'allianceState').at(-1) as Extract<ServerMsg, { t: 'allianceState' }> | undefined;

function xpForLevel(level: number): number {
  let lo = 0, hi = 20_000_000;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (allianceLevelForXp(mid).level >= level) hi = mid; else lo = mid + 1;
  }
  return lo;
}

type PlatformsInternals = {
  alliances: Map<number, { xp: number; level: number; members: { characterId: number; reputation: number }[] }>;
  tick(now: number): void;
  allianceXpBonus(characterId: number): number;
};

describe('联盟成长', () => {
  it('有效成员捐赠获得经验与声望，升级解锁人数上限与每日任务', () => {
    const { world, spawn, advance } = setup();
    const leader = spawn('成长盟主', 601);
    const a = spawn('成长成员甲', 602, 202);
    const b = spawn('成长成员乙', 603, 204);
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'create', name: '成长测试盟', tag: '成长', motto: '' })).toBe(true);
    const id = allianceOf(leader.conn)!.state.my!.id;
    expect(world.platformAction(a.id, { t: 'alliance', op: 'join', id })).toBe(true);
    expect(world.platformAction(b.id, { t: 'alliance', op: 'join', id })).toBe(true);

    // 入盟不足 24 小时：金币进入盟库，但不计入联盟经验。
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'donate', amount: 2000 })).toBe(true);
    expect(allianceOf(leader.conn)!.state.my!.xp).toBe(0);
    expect(allianceOf(leader.conn)!.state.my!.funds).toBe(2000);

    advance(DAY + 1);
    // 每人每天最多 150 点经验：3 人各捐 3000 金币正好 450 点，联盟升到 2 级。
    for (const p of [leader, a, b]) {
      expect(world.platformAction(p.id, { t: 'alliance', op: 'donate', amount: 3000 })).toBe(true);
    }
    const my = allianceOf(leader.conn)!.state.my!;
    expect(my.level).toBe(2);
    expect(my.xp).toBe(450);
    expect(my.cap).toBe(32);
    expect(my.welfare.tasks).toBe(true);
    expect(my.welfare.xpPercent).toBe(allianceWelfare(2).xpPercent);
    expect((world as unknown as { platforms: PlatformsInternals }).platforms.allianceXpBonus(leader.p.characterId))
      .toBeCloseTo(allianceWelfare(2).xpPercent / 100);
    expect(my.tasks.tasks).toHaveLength(ALLIANCE_TASK_COUNT);
    expect(my.tasks.dayKey).not.toBe('');
    expect(my.tasks.tasks.every(t => t.target > 0)).toBe(true);

    // 同一天继续捐赠不再给经验，但金币仍会入盟库。
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'donate', amount: 2000 })).toBe(true);
    expect(allianceOf(leader.conn)!.state.my!.xp).toBe(450);
  });

  it('联盟商店解锁后可用声望兑换，每日限购 2 件', () => {
    const { world, spawn } = setup();
    const leader = spawn('商店盟主', 611);
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'create', name: '商店测试盟', tag: '商店', motto: '' })).toBe(true);
    const id = allianceOf(leader.conn)!.state.my!.id;
    expect(allianceOf(leader.conn)!.state.my!.welfare.shop).toBe(false);

    const platforms = (world as unknown as { platforms: PlatformsInternals }).platforms;
    const stored = platforms.alliances.get(id)!;
    stored.xp = xpForLevel(4);
    stored.level = 4;
    stored.members[0]!.reputation = 99_999;
    world.platformAction(leader.id, { t: 'platform', op: 'sync' });
    const my = allianceOf(leader.conn)!.state.my!;
    expect(my.welfare.shop).toBe(true);
    expect(my.shop.goods).toHaveLength(6);

    const first = my.shop.goods[0]!;
    const before = my.reputation;
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'buyShop', item: first.item })).toBe(true);
    expect(leader.p.bag.slots.some(s => s?.item === first.item)).toBe(true);
    const after = allianceOf(leader.conn)!.state.my!;
    expect(after.reputation).toBe(before - first.price);
    expect(after.shop.goods[0]!.bought).toBe(1);

    // 每日限购按物品计 2 件：再买一次同一物品成功，第三次被拒绝。
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'buyShop', item: first.item })).toBe(true);
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'buyShop', item: first.item })).toBe(false);
  });

  it('联盟 Boss 开放时生成野外实体，只有本盟成员可造成伤害，击杀后结算声望并清理实体', () => {
    const { world, spawn, advance, now } = setup();
    const leader = spawn('首领盟主', 621);
    const rival = spawn('外部玩家', 622, 204);
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'create', name: '讨伐测试盟', tag: '讨伐', motto: '' })).toBe(true);
    const id = allianceOf(leader.conn)!.state.my!.id;
    advance(DAY + 1);
    const platforms = (world as unknown as { platforms: PlatformsInternals }).platforms;
    const stored = platforms.alliances.get(id)!;
    stored.xp = xpForLevel(10);
    stored.level = 10;

    // 2027-01-04 是周一，北京时间 20:30 位于 Boss 开放窗口内。
    const when = new Date('2027-01-04T20:30:00+08:00').getTime();
    expect(allianceBossWindow(when)).not.toBeNull();
    advance(when - now());
    platforms.tick(when);
    const my = allianceOf(leader.conn)!.state.my!;
    expect(my.welfare.boss).toBe(true);
    expect(my.boss.active).toBe(true);
    expect(my.boss.maxHp).toBeGreaterThan(0);

    const monsters = (world as unknown as { monsters: Monster[] }).monsters;
    const boss = monsters.find(m => m.allianceBoss === id);
    expect(boss).toBeTruthy();
    expect(boss!.hp).toBe(my.boss.maxHp);

    const dealDamage = (world as unknown as { dealDamage(a: Player, t: Monster, amount: number, now: number): number | false }).dealDamage.bind(world);
    expect(dealDamage(rival.p, boss!, 100, when)).toBe(false);
    expect(boss!.hp).toBe(my.boss.maxHp);

    const dealt = dealDamage(leader.p, boss!, 100, when);
    expect(typeof dealt).toBe('number');
    expect(boss!.hp).toBe(my.boss.maxHp - (dealt as number));
    platforms.tick(when);
    const damaged = allianceOf(leader.conn)!.state.my!.boss;
    expect(damaged.damage).toHaveLength(1);
    expect(damaged.damage[0]).toMatchObject({ name: '首领盟主', damage: dealt });

    dealDamage(leader.p, boss!, boss!.hp + 10, when);
    platforms.tick(when);
    const settled = allianceOf(leader.conn)!.state.my!;
    expect(settled.boss.cleared).toBe(true);
    expect(settled.boss.active).toBe(false);
    expect(settled.reports.some(r => r.kind === 'boss' && r.title.includes('讨伐成功'))).toBe(true);
    expect(monsters.some(m => m.allianceBoss === id)).toBe(false);
    expect(settled.reputation).toBeGreaterThan(0);
  });
});
