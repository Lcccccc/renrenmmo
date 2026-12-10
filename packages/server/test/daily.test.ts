import { describe, expect, it } from 'vitest';
import { BOUNTY_MILESTONES, contractBoardPosition, DAILY_BONUS_MERIT, defaultAppearance, emptyMap, readQuestState, totalXpForLevel } from '@mmo/shared';
import type { QuestState, ServerMsg } from '@mmo/shared';
import type { LootTransfer } from '../src/pvpLoot';
import { World } from '../src/world';
import type { WorldPersistence } from '../src/world';

class Conn {
  readonly messages: ServerMsg[] = [];
  send(message: ServerMsg): void { this.messages.push(message); }
}

const characterId = 910001;
const map = emptyMap(256);
const board = contractBoardPosition(map.size, 'stonewatch');
const profile = (quests = readQuestState(undefined, 15)) => ({
  characterId, faction: 'stonewatch' as const, appearance: defaultAppearance('male'),
  xp: totalXpForLevel(15), quests,
});

function player(world: World, id: number) {
  return (world as unknown as { players: Map<number, { quests: QuestState; bag: { gold: number }; assets: { merit: number }; characterId: number }> }).players.get(id)!;
}

describe('每日悬赏领取', () => {
  it('背包事务跨天时在最后确认后补发并保存新一天的任务', () => {
    const pending: Parameters<WorldPersistence['transfer']>[] = [];
    const saved: Parameters<WorldPersistence['save']>[] = [];
    const persistence: WorldPersistence = {
      save: (...args) => { saved.push(args); },
      transfer: (...args) => { pending.push(args); },
    };
    const world = new World(map, () => .99, persistence), conn = new Conn();
    const id = world.join('跨天验证', conn, 0, board, undefined, {}, null, profile());
    const p = player(world, id);
    p.quests.daily.day = '2000-01-01';
    p.quests.bounty.week = '2000-01-01';
    const internals = world as unknown as {
      tickCount: number;
      transferLoot(player: unknown, change: LootTransfer, now: number, onCommit: (id: string, at: number) => void): void;
    };
    internals.transferLoot(p, { kind: 'inventory' }, 0, () => {});
    internals.transferLoot(p, { kind: 'inventory' }, 0, () => {});
    expect(pending).toHaveLength(2);
    const before = conn.messages.filter(message => message.t === 'quests').length;
    internals.tickCount = 59;
    world.tick(50);
    expect(p.quests.daily.day).not.toBe('2000-01-01');
    expect(conn.messages.filter(message => message.t === 'quests')).toHaveLength(before);
    expect(saved).toHaveLength(0);
    pending[0]![3]('inventory-confirmed', 50);
    expect(conn.messages.filter(message => message.t === 'quests')).toHaveLength(before);
    expect(saved).toHaveLength(0);
    pending[1]![3]('inventory-confirmed-again', 50);
    expect(conn.messages.filter(message => message.t === 'quests').at(-1)).toMatchObject({
      state: { daily: { day: p.quests.daily.day }, bounty: { week: p.quests.bounty.week } },
    });
    expect(saved.at(-1)?.[1].quests).toMatchObject({
      daily: { day: p.quests.daily.day }, bounty: { week: p.quests.bounty.week },
    });
  });

  it('每日与周悬赏把功勋、经验和任务随同一事务保存，确认后才通知客户端', () => {
    const pending: Parameters<WorldPersistence['transfer']>[] = [];
    const persistence: WorldPersistence = {
      save: () => {},
      transfer: (...args) => { pending.push(args); },
    };
    const world = new World(map, () => .99, persistence), conn = new Conn();
    const id = world.join('事务验证', conn, 0, board, undefined, {}, null, profile());
    const p = player(world, id);
    p.quests.daily.counts[0] = p.quests.daily.tasks[0]!.required;
    const before = conn.messages.length;
    expect(world.daily(id, 0)).toBe(true);
    expect(world.daily(id, 0)).toBe(false);
    expect(pending).toHaveLength(1);
    expect(pending[0]![2]).toMatchObject({ kind: 'village', assets: { merit: p.assets.merit } });
    expect(pending[0]![1]).toMatchObject({ quests: { daily: { claimed: [true, false, false] } } });
    expect(conn.messages).toHaveLength(before);
    pending[0]![3]('daily-confirmed', 0);
    expect(conn.messages.slice(before).some(message => message.t === 'merit')).toBe(true);
    expect(conn.messages.slice(before).some(message => message.t === 'quests')).toBe(true);
    expect(conn.messages.slice(before).some(message => message.t === 'inv')).toBe(true);

    p.quests.bounty.points = BOUNTY_MILESTONES[0]!.points;
    const afterDaily = conn.messages.length;
    expect(world.bounty(id, 0)).toBe(true);
    expect(pending).toHaveLength(2);
    expect(pending[1]![2]).toMatchObject({ kind: 'village', assets: { merit: p.assets.merit } });
    expect(conn.messages).toHaveLength(afterDaily);
    pending[1]![3]('bounty-confirmed', 0);
    expect(conn.messages.slice(afterDaily).some(message => message.t === 'merit')).toBe(true);
    expect(conn.messages.slice(afterDaily).some(message => message.t === 'quests')).toBe(true);
  });
  it('未完成不能领，完成后逐条发放，最后一条附带全清奖励', () => {
    const world = new World(map), conn = new Conn();
    const id = world.join('每日验证', conn, 0, board, undefined, {}, null, profile());
    const p = player(world, id);
    expect(world.daily(id, 0)).toBe(false);
    expect(world.daily(id, 99)).toBe(false);

    const daily = p.quests.daily;
    const gold = p.bag.gold;
    const total = daily.tasks.reduce((sum, task) => sum + task.gold, 0);
    const sigils = daily.tasks.reduce((sum, task) => sum + task.sigils, 0);
    daily.counts = daily.tasks.map(task => task.required) as [number, number, number];
    expect(world.daily(id, 0)).toBe(true);
    expect(world.getPlayer(id)!.items.gold).toBe(gold + daily.tasks[0]!.gold);
    expect(world.getPlayer(id)!.items.battle_sigil).toBe(1);
    expect(world.getPlayer(id)!.quests.daily.claimed).toEqual([true, false, false]);
    expect(world.daily(id, 0)).toBe(false);
    expect(world.daily(id, 1)).toBe(true);
    expect(world.getPlayer(id)!.quests.daily.bonusClaimed).toBe(false);
    expect(world.daily(id, 2)).toBe(true);
    const after = world.getPlayer(id)!;
    expect(after.quests.daily.claimed).toEqual([true, true, true]);
    expect(after.quests.daily.bonusClaimed).toBe(true);
    expect(after.items.gold).toBe(gold + total + 50);
    expect(after.items.battle_sigil).toBe(sigils + 1);
    expect(conn.messages.filter(message => message.t === 'quests').at(-1)).toMatchObject({
      state: { daily: { day: daily.day, bonusClaimed: true } },
    });
  });

  it('成功开箱回调推进探索槽位，跨天领取会先重建当天悬赏', () => {
    const world = new World(map);
    const id = world.join('每日开箱', new Conn(), 0, board, undefined, {}, null, profile());
    const p = player(world, id), daily = p.quests.daily;
    daily.tasks[1] = { ...daily.tasks[1]!, kind: 'chest', required: 1, title: '测试开箱', detail: '测试' };
    daily.counts[1] = 0;
    (world as unknown as { chestOpened(player: unknown): void }).chestOpened(p);
    expect(daily.counts[1]).toBe(1);
    daily.tasks[0] = { ...daily.tasks[0]!, kind: 'hunt', target: daily.tasks[0]!.target, required: 1 };
    daily.counts = [1, 1, 1];
    daily.day = '2000-01-01';
    expect(world.daily(id, 0)).toBe(false);
    expect(p.quests.daily.day).not.toBe('2000-01-01');
    expect(p.quests.daily.counts).toEqual([0, 0, 0]);
  });

  it('日常奖励发放战团功勋，并计入本周悬赏积分；里程碑可领取', () => {
    const world = new World(map);
    const id = world.join('每日功勋', new Conn(), 0, board, undefined, {}, null, profile());
    const p = player(world, id), daily = p.quests.daily;
    const taskMerit = daily.tasks.reduce((sum, task) => sum + task.merit, 0);
    const start = p.assets.merit;
    daily.counts = daily.tasks.map(task => task.required) as [number, number, number];
    expect(world.daily(id, 0)).toBe(true);
    expect(world.daily(id, 1)).toBe(true);
    expect(world.daily(id, 2)).toBe(true);
    expect(p.assets.merit).toBe(start + taskMerit + DAILY_BONUS_MERIT);
    expect(p.quests.bounty.points).toBe(35);
    expect(world.bounty(id, 0)).toBe(true);
    expect(p.assets.merit).toBe(start + taskMerit + DAILY_BONUS_MERIT + BOUNTY_MILESTONES[0]!.merit);
    expect(world.bounty(id, 0)).toBe(false);
    expect(world.bounty(id, 1)).toBe(false);
    p.quests.bounty.points = BOUNTY_MILESTONES[1]!.points;
    expect(world.bounty(id, 1)).toBe(true);
    expect(p.assets.merit).toBe(start + taskMerit + DAILY_BONUS_MERIT + BOUNTY_MILESTONES[0]!.merit + BOUNTY_MILESTONES[1]!.merit);
  });

  it('击杀、巡查、战技、拾取和交委托都能推进对应槽位', () => {
    const world = new World(map);
    const id = world.join('每日进度', new Conn(), 0, board, undefined, {}, null, profile());
    const p = player(world, id), daily = p.quests.daily;
    const credit = (kind: string, options: object) =>
      (world as unknown as { creditDaily(player: unknown, kind: string, options: object): boolean }).creditDaily(p, kind, options);
    expect(credit('hunt', { target: daily.tasks[0]!.target })).toBe(true);
    expect(daily.counts[0]).toBe(1);
    expect(credit('hunt', { target: daily.tasks[0]!.target === 'ghost' ? 'wolf' : 'ghost' })).toBe(false);
    daily.tasks[1] = { ...daily.tasks[1]!, kind: 'patrol', sites: ['forest'], required: 1, title: '测试巡路', detail: '测试' };
    daily.counts[1] = 0; daily.visited = [];
    expect(credit('patrol', { site: 'forest' })).toBe(true);
    expect(daily.counts[1]).toBe(1);
    expect(credit('patrol', { site: 'forest' })).toBe(false);
    daily.tasks[2] = { ...daily.tasks[2]!, kind: 'skill', required: 2, title: '测试战技', detail: '测试' };
    expect(credit('skill', {})).toBe(true);
    expect(credit('skill', {})).toBe(true);
    expect(credit('skill', {})).toBe(false);
  });
});
