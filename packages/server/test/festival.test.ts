import { describe, expect, it } from 'vitest';
import {
  NEWYEAR_END, NEWYEAR_START, NEWYEAR_TASKS, NEWYEAR_WORLD_TIERS, TICK_MS, emptyMap, newyearActive,
} from '@mmo/shared';
import type { ServerMsg } from '@mmo/shared';
import { World } from '../src/world';
import type { Connection } from '../src/world';
import type { Player } from '../src/entity';

class FakeConn implements Connection {
  readonly messages: ServerMsg[] = [];
  send(msg: ServerMsg): void {
    this.messages.push(msg);
  }
  take(): ServerMsg[] {
    return this.messages.splice(0);
  }
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function setup(wallStart = NEWYEAR_START + HOUR) {
  let wall = wallStart;
  const world = new World(emptyMap(256, 4242), undefined, undefined, undefined, undefined, undefined, undefined, () => wall);
  const conn = new FakeConn();
  const id = world.join('新岁测试', conn, 1000, { x: 100, z: 100 });
  const p = (world as unknown as { players: Map<number, Player> }).players.get(id)!;
  conn.take();
  const event = (kind: string, amount = 1) => {
    for (let i = 0; i < amount; i++) (world as unknown as { touchFestivalEvent(player: unknown, kind: string, at: number): boolean }).touchFestivalEvent(p, kind, wall);
  };
  return { world, conn, id, p, event, advance: (ms: number) => { wall += ms; }, wall: () => wall };
}

describe('长期盼头服务端', () => {
  it('晨钟目标、宝箱与连续活跃奖励可以领取并落库', () => {
    const { world, conn, id, p, event } = setup();
    event('hunt', 12);
    event('collect', 6);
    event('skill', 5);
    expect(p.quests.meta.daily.progress).toEqual([12, 6, 5]);
    expect((world as unknown as { creditWeekly(player: unknown, kind: string): boolean }).creditWeekly(p, 'skill')).toBe(false);
    const gold = p.bag.gold;
    expect(world.festivalAction(id, 'dailyGoal', 0)).toBe(true);
    expect(p.bag.gold).toBe(gold + 60);
    expect(p.quests.meta.daily.claimedGoals).toEqual([0]);
    expect(world.festivalAction(id, 'dailyGoal', 0)).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'claimed')).toBe(true);
    expect(p.quests.meta.streak).toBe(1);
    expect(p.quests.meta.activeDays).toBe(1);
    expect(world.festivalAction(id, 'dailyChest', 2)).toBe(true);
    expect(p.quests.meta.daily.claimedChests).toEqual([2]);
    expect(conn.take().some((m) => m.t === 'quests')).toBe(true);
  });

  it('跨日后晨钟重置，连续天数保留', () => {
    const { world, id, p, event, advance } = setup();
    event('hunt', 1);
    expect(p.quests.meta.daily.progress[0]).toBe(1);
    advance(DAY);
    expect(world.festivalAction(id, 'dailyStreak', 0)).toBe(false);
    event('hunt', 2);
    expect(p.quests.meta.daily.progress[0]).toBe(2);
    expect(p.quests.meta.streak).toBe(2);
  });

  it('元旦签到只发金币和高级材料，每日活动任务共 100 积分，积分商店兑换外观与高级材料', () => {
    const { world, conn, id, p, event } = setup();
    const goldBefore = p.bag.gold;
    expect(world.festivalAction(id, 'newyearSign')).toBe(true);
    expect(p.quests.newyear.signDays).toEqual([0]);
    expect(p.bag.gold).toBe(goldBefore + 88);
    expect(p.quests.newyear.sparks).toBe(0);
    expect(world.getFestivalWorldSparks()).toBe(0);
    expect(conn.take().some((m) => m.t === 'festivalWorld' && m.sparks > 0)).toBe(false);
    expect(world.festivalAction(id, 'newyearSign')).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'claimed')).toBe(true);

    // 每日任务进度封顶到目标，当天只能领一次；领取积分会累加到全服进度。
    event('hunt', 30);
    expect(p.quests.newyear.tasks[0]).toBe(NEWYEAR_TASKS[0]!.target);
    expect(world.festivalAction(id, 'newyearTask', 0)).toBe(true);
    expect(p.quests.newyear.taskClaimed).toEqual([0]);
    expect(p.quests.newyear.sparks).toBe(20);
    expect(p.quests.newyear.earned).toBe(20);
    expect(world.getFestivalWorldSparks()).toBe(20);
    expect(conn.take().some((m) => m.t === 'festivalWorld' && m.sparks === 20)).toBe(true);
    expect(world.festivalAction(id, 'newyearTask', 0)).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'claimed')).toBe(true);
    event('hunt', 30);
    expect(p.quests.newyear.tasks[0]).toBe(NEWYEAR_TASKS[0]!.target);

    // 做满一天共 100 积分，能换齐头像框和称号。
    event('elite', 2);
    event('collect', 20);
    event('skill', 20);
    event('chest', 2);
    event('weekly', 2);
    event('contract', 1);
    event('enhance', 1);
    for (let index = 1; index < NEWYEAR_TASKS.length; index++) {
      expect(world.festivalAction(id, 'newyearTask', index)).toBe(true);
    }
    expect(p.quests.newyear.taskClaimed).toEqual(NEWYEAR_TASKS.map((_, index) => index));
    expect(p.quests.newyear.sparks).toBe(100);
    expect(world.getFestivalWorldSparks()).toBe(100);

    expect(world.festivalAction(id, 'newyearShop', 0)).toBe(true);
    expect(p.quests.meta.frame).toBe('newyear');
    expect(conn.take().some((m) => m.t === 'styleState' && m.id === id && m.frame === 'newyear')).toBe(true);
    expect(world.festivalAction(id, 'newyearShop', 1)).toBe(true);
    expect(p.quests.meta.title).toBe('newyear');
    expect(p.quests.newyear.sparks).toBe(40);

    // 坐骑 210 积分：两天最多 200 分，差 10 分换不了；补足后才行。
    p.quests.newyear.sparks = 200;
    expect(world.festivalAction(id, 'newyearShop', 2)).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'notEnough')).toBe(true);
    p.quests.newyear.sparks = 210;
    expect(world.festivalAction(id, 'newyearShop', 2)).toBe(true);
    expect(p.quests.meta.mounts).toEqual(['newyear']);
    expect(p.quests.newyear.sparks).toBe(0);
    expect(world.festivalAction(id, 'newyearShop', 0)).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'claimed')).toBe(true);

    // 高级材料可重复兑换：索引 4 为裂隙结晶 ×3（25 分），索引 3 为龙心余烬 ×1（40 分）。
    p.quests.newyear.sparks = 100;
    const crystalBefore = p.bag.slots.reduce((count, stack) => count + (stack?.item === 'rift_crystal' ? stack.count : 0), 0);
    expect(world.festivalAction(id, 'newyearShop', 4)).toBe(true);
    const crystalAfter = p.bag.slots.reduce((count, stack) => count + (stack?.item === 'rift_crystal' ? stack.count : 0), 0);
    expect(crystalAfter).toBe(crystalBefore + 3);
    expect(p.quests.newyear.sparks).toBe(75);
    const emberBefore = p.bag.slots.reduce((count, stack) => count + (stack?.item === 'dragon_ember' ? stack.count : 0), 0);
    expect(world.festivalAction(id, 'newyearShop', 3)).toBe(true);
    const emberAfter = p.bag.slots.reduce((count, stack) => count + (stack?.item === 'dragon_ember' ? stack.count : 0), 0);
    expect(emberAfter).toBe(emberBefore + 1);
    expect(p.quests.newyear.sparks).toBe(35);

    expect(world.festivalAction(id, 'selectFrame', 0)).toBe(true);
    expect(p.quests.meta.frame).toBeNull();
    expect(world.festivalAction(id, 'selectFrame', 1)).toBe(true);
    expect(p.quests.meta.frame).toBe('newyear');
    expect(world.festivalAction(id, 'selectTitle', 0)).toBe(true);
    expect(p.quests.meta.title).toBeNull();
    expect(world.festivalAction(id, 'selectTitle', 1)).toBe(true);
    expect(p.quests.meta.title).toBe('newyear');
    expect(world.festivalAction(id, 'selectTitle', 2)).toBe(false);
  });

  it('每日任务跨日重置，三天做完才够兑换坐骑，活动结束后拒绝签到与任务领取', () => {
    const { world, conn, id, p, event, advance } = setup();
    event('hunt', 30);
    expect(world.festivalAction(id, 'newyearTask', 0)).toBe(true);
    expect(p.quests.newyear.sparks).toBe(20);
    event('hunt', 30);
    expect(p.quests.newyear.tasks[0]).toBe(NEWYEAR_TASKS[0]!.target);
    advance(DAY);
    event('hunt', 1);
    expect(p.quests.newyear.tasks[0]).toBe(1);
    expect(p.quests.newyear.taskClaimed).toEqual([]);
    expect(world.festivalAction(id, 'newyearTask', 0)).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'notReady')).toBe(true);
    event('hunt', 29);
    expect(world.festivalAction(id, 'newyearTask', 0)).toBe(true);
    expect(p.quests.newyear.sparks).toBe(40);
    expect(world.festivalAction(id, 'newyearSign')).toBe(true);
    expect(p.quests.newyear.signDays).toEqual([1]);

    // 活动结束后签到与任务都不可再操作。
    advance(2 * DAY);
    expect(world.festivalAction(id, 'newyearSign')).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'eventEnded')).toBe(true);
    expect(world.festivalAction(id, 'newyearTask', 0)).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'eventEnded')).toBe(true);
  });

  it('每日瑞签三天各领一次，只发金币和材料，不发积分也不推进全服积分', () => {
    const { world, conn, id, p, advance } = setup();
    const goldBefore = p.bag.gold;
    expect(world.festivalAction(id, 'newyearFortune')).toBe(true);
    expect(p.quests.newyear.fortuneDays).toEqual([0]);
    expect(p.bag.gold).toBe(goldBefore + 66);
    expect(p.quests.newyear.sparks).toBe(0);
    expect(p.quests.newyear.earned).toBe(0);
    expect(world.getFestivalWorldSparks()).toBe(0);
    expect(conn.take().some((m) => m.t === 'festivalWorld' && m.sparks > 0)).toBe(false);
    expect(world.festivalAction(id, 'newyearFortune')).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'claimed')).toBe(true);
    const goldAfterFirst = p.bag.gold;
    advance(DAY);
    expect(world.festivalAction(id, 'newyearFortune')).toBe(true);
    expect(p.quests.newyear.fortuneDays).toEqual([0, 1]);
    expect(p.bag.gold).toBe(goldAfterFirst + 88);
    expect(p.quests.newyear.sparks).toBe(0);
    expect(world.getFestivalWorldSparks()).toBe(0);
  });

  it('一键领取只结算已达成任务并一次发放对应积分', () => {
    const { world, conn, id, p, event, advance } = setup();
    event('hunt', 30);
    event('collect', 20);
    expect(world.festivalAction(id, 'newyearClaimAll')).toBe(true);
    expect(p.quests.newyear.taskClaimed).toEqual([0, 2]);
    expect(p.quests.newyear.sparks).toBe(30);
    expect(p.quests.newyear.earned).toBe(30);
    expect(world.getFestivalWorldSparks()).toBe(30);
    expect(conn.take().some((m) => m.t === 'festivalWorld' && m.sparks === 30)).toBe(true);

    event('elite', 2);
    event('skill', 20);
    event('chest', 2);
    event('weekly', 2);
    event('contract', 1);
    event('enhance', 1);
    expect(world.festivalAction(id, 'newyearClaimAll')).toBe(true);
    expect(p.quests.newyear.taskClaimed).toEqual(NEWYEAR_TASKS.map((_, index) => index));
    expect(p.quests.newyear.sparks).toBe(100);
    expect(world.getFestivalWorldSparks()).toBe(100);
    expect(world.festivalAction(id, 'newyearClaimAll')).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'claimed')).toBe(true);

    advance(DAY);
    event('hunt', 30);
    expect(world.festivalAction(id, 'newyearClaimAll')).toBe(true);
    expect(p.quests.newyear.sparks).toBe(120);
    expect(p.quests.newyear.taskClaimed).toEqual([0]);
  });

  it('活动结束后拒绝解签与一键领取', () => {
    const after = NEWYEAR_END + DAY;
    const { world, conn, id } = setup(after);
    expect(world.festivalAction(id, 'newyearFortune')).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'eventEnded')).toBe(true);
    expect(world.festivalAction(id, 'newyearClaimAll')).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'eventEnded')).toBe(true);
  });

  it('活动开始前不能签到或领取任务积分', () => {
    const { world, conn, id, event, advance } = setup(NEWYEAR_START - HOUR);
    const before = world.getFestivalWorldSparks();
    expect(newyearActive(NEWYEAR_START - HOUR)).toBe(false);
    event('hunt', 30);
    advance(2 * HOUR);
    expect(world.festivalAction(id, 'newyearSign')).toBe(true);
    expect(world.festivalAction(id, 'newyearTask', 0)).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'notReady')).toBe(true);
    expect(world.getFestivalWorldSparks()).toBe(before);
  });

  it('全服积分达标后可领取全服点亮奖励', () => {
    const { world, id, p, event, advance } = setup();
    const runDaily = () => {
      event('hunt', 30);
      event('elite', 2);
      event('collect', 20);
      event('skill', 20);
      event('chest', 2);
      event('weekly', 2);
      event('contract', 1);
      event('enhance', 1);
      for (let index = 0; index < NEWYEAR_TASKS.length; index++) {
        expect(world.festivalAction(id, 'newyearTask', index)).toBe(true);
      }
    };
    runDaily();
    expect(p.quests.newyear.sparks).toBe(100);
    expect(world.getFestivalWorldSparks()).toBe(100);
    const gold = p.bag.gold;
    expect(world.festivalAction(id, 'newyearWorld', 0)).toBe(true);
    expect(p.bag.gold).toBe(gold + 120);
    expect(p.quests.newyear.worldClaimed).toEqual([0]);
    expect(world.festivalAction(id, 'newyearWorld', 0)).toBe(false);
    advance(DAY);
    runDaily();
    expect(world.getFestivalWorldSparks()).toBe(200);
    expect(world.festivalAction(id, 'newyearWorld', 1)).toBe(true);
    expect(p.quests.newyear.worldClaimed).toEqual([0, 1]);
    // 直接补足全服积分，验证后面的档位。
    (world as unknown as { festivalWorldSparks: number }).festivalWorldSparks = NEWYEAR_WORLD_TIERS[NEWYEAR_WORLD_TIERS.length - 1]!.need;
    for (let index = 2; index < NEWYEAR_WORLD_TIERS.length; index++) {
      expect(world.festivalAction(id, 'newyearWorld', index)).toBe(true);
    }
    expect(p.quests.newyear.worldClaimed).toEqual(NEWYEAR_WORLD_TIERS.map((_, index) => index));
  });

  it('周常交付 3/6 单追加奖励并累计月度全清周，活动期间不再额外发积分', () => {
    const { world, id, p, conn } = setup();
    p.quests.weekly.delivered = [1, 2, 3];
    expect(world.festivalAction(id, 'weeklyBonus', 3)).toBe(true);
    expect(p.quests.weekly.bonusClaimed).toEqual([3]);
    expect(world.festivalAction(id, 'weeklyBonus', 3)).toBe(false);
    expect(world.festivalAction(id, 'monthly')).toBe(false);
    p.quests.weekly.delivered = [1, 2, 3, 4, 5, 6];
    expect(world.festivalAction(id, 'weeklyBonus', 6)).toBe(true);
    expect(p.quests.meta.monthly.weeks).toHaveLength(1);
    expect(world.festivalAction(id, 'monthly')).toBe(false);
    p.quests.meta.monthly.weeks.push('2026-12-28');
    const gold = p.bag.gold;
    expect(world.festivalAction(id, 'monthly')).toBe(true);
    expect(p.bag.gold).toBe(gold + 888);
    expect(p.quests.meta.monthly.claimed).toBe(true);
    expect(p.quests.newyear.sparks).toBe(0);
    expect(world.getFestivalWorldSparks()).toBe(0);
    expect(conn.take().some((m) => m.t === 'quests')).toBe(true);
  });

  it('山谷印记成就与里程碑可领，24 分解锁称号', () => {
    const { world, id, p, event } = setup();
    event('hunt', 100);
    expect(world.festivalAction(id, 'achieve', 0, 0)).toBe(true);
    expect(p.quests.meta.achievements).toEqual(['hunt:0']);
    expect(world.festivalAction(id, 'achieve', 0, 0)).toBe(false);
    p.quests.meta.imprintClaimed = [6, 14];
    // 直接补齐成就到 24 分再领里程碑。
    p.quests.meta.achievements.push('hunt:1', 'hunt:2', 'hunt:3', 'gather:0', 'gather:1', 'gather:2', 'gather:3', 'persist:0', 'bounty:0');
    expect(world.festivalAction(id, 'imprint', 2)).toBe(true);
    expect(p.quests.meta.titles).toContain('river');
    expect(world.festivalAction(id, 'selectTitle', 2)).toBe(true);
    expect(p.quests.meta.title).toBe('river');
  });

  it('坐骑需要拥有且脱战站定，骑乘提升 20% 移速并广播状态', () => {
    const { world, conn, id, p } = setup();
    expect(world.mountAction(id, true, p.enteredWorldAt)).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'notOwned')).toBe(true);
    p.quests.newyear.sparks = 200;
    expect(world.festivalAction(id, 'newyearShop', 2)).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'notEnough')).toBe(true);
    p.quests.newyear.sparks = 210;
    expect(world.festivalAction(id, 'newyearShop', 2)).toBe(true);
    conn.take();
    const factor = (world as unknown as { playerSpeedFactor(player: unknown, at: number): number }).playerSpeedFactor(p, p.enteredWorldAt);
    expect(factor).toBe(1);
    const statsBefore = structuredClone(p.stats);
    const maxHpBefore = p.maxHp;
    expect(world.mountAction(id, true, p.enteredWorldAt)).toBe(true);
    expect(p.mount).toBe('newyear');
    expect(p.quests.meta.mount).toBe('newyear');
    expect(conn.take().some((m) => m.t === 'mountState' && m.id === id && m.mount === 'newyear')).toBe(true);
    expect((world as unknown as { playerSpeedFactor(player: unknown, at: number): number }).playerSpeedFactor(p, p.enteredWorldAt))
      .toBeCloseTo(1.2);
    // 坐骑只给移速：骑乘不修改战斗属性、生命上限或其他战斗状态。
    expect(p.stats).toEqual(statsBefore);
    expect(p.maxHp).toBe(maxHpBefore);
    p.lastCombatAt = p.enteredWorldAt + TICK_MS;
    expect(world.mountAction(id, false, p.enteredWorldAt + TICK_MS)).toBe(true);
    expect(p.mount).toBeUndefined();
    expect(p.quests.meta.mount).toBeNull();
    expect((world as unknown as { playerSpeedFactor(player: unknown, at: number): number }).playerSpeedFactor(p, p.enteredWorldAt + TICK_MS))
      .toBe(1);
    expect(conn.take().some((m) => m.t === 'mountState' && m.mount === null)).toBe(true);
    expect(world.mountAction(id, true, p.enteredWorldAt + 2 * TICK_MS)).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'inCombat')).toBe(true);
  });

  it('活动开始前拒绝元旦签到、任务与兑换，并明确提示尚未开启', () => {
    const { world, conn, id } = setup(NEWYEAR_START - HOUR);
    expect(world.festivalAction(id, 'newyearSign')).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'notStarted')).toBe(true);
    expect(world.festivalAction(id, 'newyearTask', 0)).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'notStarted')).toBe(true);
    expect(world.festivalAction(id, 'newyearClaimAll')).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'notStarted')).toBe(true);
    expect(world.festivalAction(id, 'newyearShop', 0)).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'notStarted')).toBe(true);
    expect(world.festivalAction(id, 'newyearWorld', 0)).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'notStarted')).toBe(true);
  });

  it('活动结束后已拥有的头像框、称号与坐骑仍可佩戴、卸下与骑乘', () => {
    const after = NEWYEAR_END + DAY;
    const { world, conn, id, p } = setup(after);
    expect(newyearActive(after)).toBe(false);
    expect(world.festivalAction(id, 'newyearSign')).toBe(false);
    expect(conn.take().some((m) => m.t === 'festivalError' && m.reason === 'eventEnded')).toBe(true);
    p.quests.meta.frames = ['newyear'];
    p.quests.meta.titles = ['newyear'];
    p.quests.meta.mounts = ['newyear'];

    expect(world.festivalAction(id, 'selectFrame', 1)).toBe(true);
    expect(p.quests.meta.frame).toBe('newyear');
    expect(world.festivalAction(id, 'selectFrame', 0)).toBe(true);
    expect(p.quests.meta.frame).toBeNull();
    expect(world.festivalAction(id, 'selectTitle', 1)).toBe(true);
    expect(p.quests.meta.title).toBe('newyear');
    expect(world.festivalAction(id, 'selectTitle', 0)).toBe(true);
    expect(p.quests.meta.title).toBeNull();

    conn.take();
    expect(world.mountAction(id, true, p.enteredWorldAt)).toBe(true);
    expect(p.mount).toBe('newyear');
    expect(conn.take().some((m) => m.t === 'mountState' && m.id === id && m.mount === 'newyear')).toBe(true);
    expect(world.mountAction(id, false, p.enteredWorldAt)).toBe(true);
    expect(p.mount).toBeUndefined();
    expect(p.quests.meta.mount).toBeNull();
  });

  it('击杀与技能事件会推进每日晨钟和印记计数', () => {
    const { world, p } = setup();
    const creditMonster = (player: unknown, kind: string, level: number, options: object = {}) =>
      (world as unknown as { creditMonsterQuest(player: unknown, kind: string, level: number, options: object): void })
        .creditMonsterQuest(player, kind, level, options);
    creditMonster(p, 'wolf', 10);
    expect(p.quests.meta.counters.kills).toBe(1);
    expect(p.quests.meta.daily.progress[0]).toBe(1);
    expect(p.quests.newyear.tasks[0]).toBe(1);
    creditMonster(p, 'wolf', 10, { elite: true });
    expect(p.quests.meta.counters.kills).toBe(2);
    expect(p.quests.meta.daily.progress[0]).toBe(2);
    expect(p.quests.newyear.tasks[0]).toBe(1);
    expect(p.quests.newyear.tasks[1]).toBe(1);
    expect((world as unknown as { creditWeekly(player: unknown, kind: string): boolean }).creditWeekly(p, 'skill')).toBe(false);
    expect(p.quests.meta.counters.skills).toBe(1);
    expect(p.quests.meta.daily.progress[2]).toBe(1);
    expect(p.quests.newyear.tasks[3]).toBe(1);
  });
});