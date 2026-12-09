import { describe, expect, it } from 'vitest';
import {
  BOUNTY_MILESTONES, bountyWeekKey, createBountyState, createDailyState, dailyKey, decodeClientMsg, MAX_LEVEL,
  questSnapshot, readQuestState, refreshBountyState, refreshDailyState,
} from '../src/index';

const beijing = (iso: string) => Date.parse(iso);

describe('每日悬赏轮换', () => {
  it('按北京时间 0 点换日，不受进程时区影响', () => {
    expect(dailyKey(beijing('2026-12-08T23:59:59+08:00'))).toBe('2026-12-08');
    expect(dailyKey(beijing('2026-12-09T00:00:00+08:00'))).toBe('2026-12-09');
    expect(dailyKey(beijing('2026-12-31T23:59:59+08:00'))).toBe('2026-12-31');
    expect(dailyKey(beijing('2027-01-01T00:00:00+08:00'))).toBe('2027-01-01');
  });

  it('同一天同等级稳定，三个槽位固定为战斗、探索、杂项', () => {
    const first = createDailyState(15, '2026-12-09');
    const second = createDailyState(15, '2026-12-09');
    expect(first).toEqual(second);
    expect(first.tasks.map(task => task.kind)).toEqual(['hunt', first.tasks[1]!.kind, first.tasks[2]!.kind]);
    expect(['patrol', 'chest']).toContain(first.tasks[1]!.kind);
    expect(['skill', 'collect', 'contract']).toContain(first.tasks[2]!.kind);
    expect(first.tasks.every(task => task.required > 0 && task.xp > 0 && task.gold > 0 && task.sigils === 1 && task.merit > 0)).toBe(true);
  });

  it('相邻日期的任务至少换掉一项，十天内不会原地踏步', () => {
    const days = ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14',
      '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
    const signatures = days.map(day => JSON.stringify(createDailyState(15, day).tasks));
    expect(new Set(signatures).size).toBe(days.length);
    for (let i = 1; i < signatures.length; i++) expect(signatures[i]).not.toBe(signatures[i - 1]);
  });

  it('等级放大数量与奖励，满级仍有非零经验', () => {
    const low = createDailyState(1, '2026-12-09');
    const high = createDailyState(25, '2026-12-09');
    const max = createDailyState(MAX_LEVEL, '2026-12-09');
    expect(high.tasks[0]!.required).toBeGreaterThan(low.tasks[0]!.required);
    expect(high.tasks[0]!.xp).toBeGreaterThan(low.tasks[0]!.xp);
    expect(max.tasks.every(task => task.xp > 0 && task.gold > 0)).toBe(true);
    expect(max.tasks.map(task => task.kind)).toEqual(['hunt', max.tasks[1]!.kind, max.tasks[2]!.kind]);
  });

  it('旧存档补每日状态，当天进度与领取状态可恢复，跨天清零', () => {
    const now = beijing('2026-12-09T12:00:00+08:00');
    const state = readQuestState(undefined, 15, now);
    state.daily.counts = state.daily.tasks.map(task => task.required) as [number, number, number];
    state.daily.claimed = [true, false, false];
    const restored = readQuestState(JSON.parse(JSON.stringify(state)), 15, now);
    expect(restored.daily.day).toBe('2026-12-09');
    expect(restored.daily.counts).toEqual(state.daily.counts);
    expect(restored.daily.claimed).toEqual([true, false, false]);
    expect(refreshDailyState(restored, 15, beijing('2026-12-10T00:00:00+08:00'))).toBe(true);
    expect(restored.daily.day).toBe('2026-12-10');
    expect(restored.daily.counts).toEqual([0, 0, 0]);
    expect(restored.daily.claimed).toEqual([false, false, false]);
    expect(restored.daily.bonusClaimed).toBe(false);
  });

  it('损坏或跨天的每日任务会重建，不会把错误进度带进新一天', () => {
    const now = beijing('2026-12-09T12:00:00+08:00');
    const malformed = readQuestState({
      daily: { day: '2026-12-09', tasks: [{ kind: 'hunt' }], counts: [99], claimed: [true] },
    }, 15, now);
    expect(malformed.daily.tasks).toHaveLength(3);
    expect(malformed.daily.counts).toEqual([0, 0, 0]);
    expect(malformed.daily.claimed).toEqual([false, false, false]);
    const oldDay = JSON.parse(JSON.stringify(malformed));
    oldDay.daily.day = '2026-12-01';
    oldDay.daily.counts = [9, 9, 9];
    const rebuilt = readQuestState(oldDay, 15, now);
    expect(rebuilt.daily.day).toBe('2026-12-09');
    expect(rebuilt.daily.counts).toEqual([0, 0, 0]);
  });

  it('领取消息只接受 0–2 的整数槽位', () => {
    const decode = (message: object) => decodeClientMsg(JSON.stringify(message));
    expect(decode({ t: 'daily', slot: 0 })).toEqual({ t: 'daily', slot: 0 });
    expect(decode({ t: 'daily', slot: 2 })).toEqual({ t: 'daily', slot: 2 });
    for (const slot of [-1, 3, 99, 1.5, '1', null]) expect(decode({ t: 'daily', slot })).toBeNull();
  });

  it('快照深拷贝每日任务，客户端改动不会污染服务端状态', () => {
    const state = readQuestState(undefined, 15, beijing('2026-12-09T12:00:00+08:00'));
    const snapshot = questSnapshot(state, 1);
    snapshot.daily.tasks[0]!.title = '被客户端改掉';
    snapshot.daily.counts[0] = 999;
    snapshot.bounty.points = 999;
    expect(state.daily.tasks[0]!.title).not.toBe('被客户端改掉');
    expect(state.daily.counts[0]).toBe(0);
    expect(state.bounty.points).toBe(0);
  });
});

describe('周悬赏轨道', () => {
  it('按北京时间周一换周，跨周重置积分与领取状态', () => {
    expect(bountyWeekKey(beijing('2026-12-07T00:00:00+08:00'))).toBe('2026-12-07');
    expect(bountyWeekKey(beijing('2026-12-13T23:59:59+08:00'))).toBe('2026-12-07');
    expect(bountyWeekKey(beijing('2026-12-14T00:00:00+08:00'))).toBe('2026-12-14');

    const state = readQuestState(undefined, 15, beijing('2026-12-09T12:00:00+08:00'));
    state.bounty.points = 180;
    state.bounty.claimed = [true, true, true];
    const restored = readQuestState(JSON.parse(JSON.stringify(state)), 15, beijing('2026-12-13T23:59:59+08:00'));
    expect(restored.bounty.points).toBe(180);
    expect(restored.bounty.claimed).toEqual([true, true, true]);
    expect(refreshBountyState(restored, beijing('2026-12-14T00:00:00+08:00'))).toBe(true);
    expect(restored.bounty).toEqual(createBountyState(beijing('2026-12-14T00:00:00+08:00')));
  });

  it('只恢复达到门槛的里程碑，拒绝伪造的已领取状态', () => {
    const now = beijing('2026-12-09T12:00:00+08:00');
    const forged = readQuestState({
      bounty: { week: bountyWeekKey(now), points: 30, claimed: [true, true, true] },
    }, 15, now);
    expect(forged.bounty.claimed).toEqual([true, false, false]);
  });

  it('里程碑按积分递增，领取消息只接受合法编号', () => {
    expect(BOUNTY_MILESTONES.map(milestone => milestone.points)).toEqual([...BOUNTY_MILESTONES.map(milestone => milestone.points)].sort((a, b) => a - b));
    const decode = (message: object) => decodeClientMsg(JSON.stringify(message));
    expect(decode({ t: 'bounty', milestone: 0 })).toEqual({ t: 'bounty', milestone: 0 });
    expect(decode({ t: 'bounty', milestone: 2 })).toEqual({ t: 'bounty', milestone: 2 });
    for (const milestone of [-1, 3, 99, 1.5, '1', null]) expect(decode({ t: 'bounty', milestone })).toBeNull();
  });
});
