import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS, DAILY_CHEST_REWARDS, DAILY_GOALS, FESTIVAL_ERRORS, NEWYEAR_DAILY_POINTS, NEWYEAR_DAYS, NEWYEAR_END, NEWYEAR_FORTUNES, NEWYEAR_SHOP,
  NEWYEAR_SIGN_REWARDS, NEWYEAR_START, NEWYEAR_TASKS, WEEKLY_BONUS_THRESHOLDS, achievementKey, achievementTierReady,
  beijingDayKey, creditDaily, creditEvent, createDailyState, createMetaState, createNewYearState, dailyChestReady,
  decodeClientMsg, frameUnlocked, imprintMilestoneReady, imprintPoints, milestoneAvailable, mountOwned,
  newYearDailyClaimedPoints, newYearFortuneIndex, newYearReadyTaskIndexes, newYearReadyTaskPoints,
  newYearSignDay, newYearTaskProgress, newYearTaskReady, newyearActive, newyearClosedReason, newyearCountdown, newyearPhase, readMetaState,
  readNewYearState, refreshNewYearDay, titleUnlocked, touchActiveDay,
} from '../src/index';

const DAY = 24 * 60 * 60 * 1000;

describe('长期盼头', () => {
  it('每日晨钟三目标、三档宝箱和跨日重置', () => {
    const meta = createMetaState(NEWYEAR_START);
    expect(meta.daily.progress).toEqual(DAILY_GOALS.map(() => 0));
    expect(creditEvent(meta, createNewYearState(), 'hunt', NEWYEAR_START)).toBe(true);
    expect(meta.daily.progress[0]).toBe(1);
    expect(meta.counters.kills).toBe(1);
    expect(meta.activeDays).toBe(1);
    expect(meta.streak).toBe(1);
    for (let i = 0; i < 13; i++) creditEvent(meta, createNewYearState(), 'hunt', NEWYEAR_START);
    for (let i = 0; i < 6; i++) creditEvent(meta, createNewYearState(), 'collect', NEWYEAR_START);
    for (let i = 0; i < 5; i++) creditEvent(meta, createNewYearState(), 'skill', NEWYEAR_START);
    expect(meta.daily.progress).toEqual(DAILY_GOALS.map((goal) => goal.target));
    expect(dailyChestReady(meta.daily, 0)).toBe(true);
    expect(dailyChestReady(meta.daily, DAILY_CHEST_REWARDS.length - 1)).toBe(true);
    meta.daily.claimedChests.push(DAILY_CHEST_REWARDS.length - 1);
    expect(dailyChestReady(meta.daily, DAILY_CHEST_REWARDS.length - 1)).toBe(false);
    const next = createDailyState(NEWYEAR_START + DAY);
    expect(next.day).not.toBe(meta.daily.day);
    expect(next.progress).toEqual([0, 0, 0]);
  });

  it('连续活跃里程碑按天数和已领记录判断，断签后重新计算', () => {
    const meta = createMetaState(NEWYEAR_START);
    touchActiveDay(meta, NEWYEAR_START);
    expect(meta.streak).toBe(1);
    for (let day = 1; day < 7; day++) touchActiveDay(meta, NEWYEAR_START + day * DAY);
    expect(meta.streak).toBe(7);
    expect(meta.activeDays).toBe(7);
    expect(milestoneAvailable(meta.streak, meta.streakClaimed, 7)).toBe(true);
    expect(milestoneAvailable(meta.streak, [7], 7)).toBe(false);
    expect(milestoneAvailable(meta.streak, [], 28)).toBe(false);
    // 断签一天后连续天数归零，重新活跃从 1 开始。
    touchActiveDay(meta, NEWYEAR_START + 9 * DAY);
    expect(meta.streak).toBe(1);
    expect(meta.activeDays).toBe(8);
  });

  it('河谷印记六类成就累积点数，24 分解锁称号「河谷铭者」', () => {
    const meta = createMetaState(NEWYEAR_START);
    const ny = createNewYearState(NEWYEAR_START);
    expect(ACHIEVEMENTS).toHaveLength(6);
    const first = ACHIEVEMENTS[0]!;
    for (let i = 0; i < first.tiers[0]!.target; i++) creditEvent(meta, ny, 'hunt', NEWYEAR_START);
    expect(achievementTierReady(meta, first.id, 0)).toBe(true);
    expect(achievementTierReady(meta, first.id, 1)).toBe(false);
    meta.achievements.push(achievementKey(first.id, 0));
    expect(imprintPoints(meta)).toBe(first.tiers[0]!.points);
    expect(achievementTierReady(meta, first.id, 0)).toBe(false);
    for (const def of ACHIEVEMENTS) def.tiers.forEach((_, index) => {
      meta.achievements.push(achievementKey(def.id, index));
    });
    expect(imprintPoints(meta)).toBe(ACHIEVEMENTS.reduce((total, def) => total + def.tiers.reduce((sum, tier) => sum + tier.points, 0), 0));
    expect(imprintPoints(meta)).toBeGreaterThan(48);
    expect(titleUnlocked(meta, 'river')).toBe(true);
    expect(imprintMilestoneReady(meta, 0)).toBe(true);
    meta.imprintClaimed.push(6, 14);
    expect(imprintMilestoneReady(meta, 2)).toBe(true);
    expect(titleUnlocked(createMetaState(NEWYEAR_START), 'river')).toBe(false);
  });
});

describe('元旦活动「岁启新元」', () => {
  it('活动时间为 2027 年元旦三天假期，签到覆盖三天', () => {
    expect(NEWYEAR_DAYS).toBe(3);
    expect(new Date(NEWYEAR_START).toISOString()).toBe('2026-12-31T16:00:00.000Z');
    expect(new Date(NEWYEAR_END).toISOString()).toBe('2027-01-03T16:00:00.000Z');
    expect(newyearActive(NEWYEAR_START - 1)).toBe(false);
    expect(newyearActive(NEWYEAR_START)).toBe(true);
    expect(newyearActive(NEWYEAR_END - 1)).toBe(true);
    expect(newyearActive(NEWYEAR_END)).toBe(false);
    expect(newYearSignDay(NEWYEAR_START)).toBe(0);
    expect(newYearSignDay(NEWYEAR_START + DAY)).toBe(1);
    expect(newYearSignDay(NEWYEAR_START + 2 * DAY + 3600_000)).toBe(2);
    expect(newYearSignDay(NEWYEAR_END - 1)).toBe(2);
    expect(newYearSignDay(NEWYEAR_END)).toBe(-1);
  });

  it('入口阶段与开启倒计时在 2027-01-01 00:00 北京时间准时切换', () => {
    expect(newyearPhase(NEWYEAR_START - 1)).toBe('before');
    expect(newyearPhase(NEWYEAR_START)).toBe('active');
    expect(newyearPhase(NEWYEAR_END - 1)).toBe('active');
    expect(newyearPhase(NEWYEAR_END)).toBe('ended');
    expect(newyearClosedReason(NEWYEAR_START - 1)).toBe('notStarted');
    expect(newyearClosedReason(NEWYEAR_START)).toBeNull();
    expect(newyearClosedReason(NEWYEAR_END)).toBe('eventEnded');
    expect(FESTIVAL_ERRORS.notStarted).toContain('2027 年 1 月 1 日 00:00');
    expect(newyearCountdown(NEWYEAR_START)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
    expect(newyearCountdown(NEWYEAR_START - 1)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 1 });
    expect(newyearCountdown(NEWYEAR_START - (DAY + 2 * 3600_000 + 3 * 60_000 + 4_000))).toEqual({ days: 1, hours: 2, minutes: 3, seconds: 4 });
    expect(newyearCountdown(NEWYEAR_START - (DAY + 2 * 3600_000 + 3 * 60_000 + 4_500))).toEqual({ days: 1, hours: 2, minutes: 3, seconds: 5 });
    expect(newyearCountdown(NEWYEAR_START + 60_000)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  });

  it('每日活动任务互不重复，做满一天合计 100 积分，跨日重置', () => {
    expect(NEWYEAR_DAILY_POINTS).toBe(100);
    expect(NEWYEAR_TASKS.reduce((sum, task) => sum + task.sparks, 0)).toBe(NEWYEAR_DAILY_POINTS);
    expect(new Set(NEWYEAR_TASKS.map((item) => item.kind)).size).toBe(NEWYEAR_TASKS.length);
    expect(new Set(NEWYEAR_TASKS.map((item) => item.id)).size).toBe(NEWYEAR_TASKS.length);
    expect(NEWYEAR_TASKS.some((item) => item.kind === 'dragon')).toBe(false);
    expect(NEWYEAR_SIGN_REWARDS.every((reward) => !reward.sparks)).toBe(true);

    const meta = createMetaState(NEWYEAR_START);
    const ny = createNewYearState(NEWYEAR_START);
    expect(creditEvent(meta, ny, 'hunt', NEWYEAR_START - 1)).toBe(true);
    expect(ny.tasks[0]).toBe(0);
    expect(newYearTaskReady(ny, 0)).toBe(false);
    for (let i = 0; i < 40; i++) creditEvent(meta, ny, 'hunt', NEWYEAR_START);
    expect(ny.tasks[0]).toBe(NEWYEAR_TASKS[0]!.target);
    expect(newYearTaskProgress(ny, 0)).toBe(NEWYEAR_TASKS[0]!.target);
    expect(newYearTaskReady(ny, 0)).toBe(true);

    // 领取后当天不再重复计分。
    ny.taskClaimed.push(0);
    ny.sparks += NEWYEAR_TASKS[0]!.sparks;
    expect(newYearTaskReady(ny, 0)).toBe(false);
    expect(newYearDailyClaimedPoints(ny)).toBe(NEWYEAR_TASKS[0]!.sparks);
    creditEvent(meta, ny, 'hunt', NEWYEAR_START);
    expect(ny.tasks[0]).toBe(NEWYEAR_TASKS[0]!.target);

    // 跨到第二天：任务进度和已领取重置，积分保留。
    expect(refreshNewYearDay(ny, NEWYEAR_START + DAY)).toBe(true);
    expect(ny.tasks.every((value) => value === 0)).toBe(true);
    expect(ny.taskClaimed).toEqual([]);
    expect(ny.sparks).toBe(20);
    expect(ny.day).toBe(beijingDayKey(NEWYEAR_START + DAY));
    expect(refreshNewYearDay(ny, NEWYEAR_START + DAY + 1000)).toBe(false);
    creditEvent(meta, ny, 'hunt', NEWYEAR_START + DAY);
    expect(ny.tasks[0]).toBe(1);
    expect(newYearTaskReady(ny, 0)).toBe(false);
  });

  it('一天可换头像框或称号，坐骑 210 分必须三天全部做完，商店只卖高级材料', () => {
    const frame = NEWYEAR_SHOP.find((item) => item.unlock === 'frame')!;
    const title = NEWYEAR_SHOP.find((item) => item.unlock === 'title')!;
    const mount = NEWYEAR_SHOP.find((item) => item.unlock === 'mount')!;
    expect(frame.cost).toBe(30);
    expect(title.cost).toBe(30);
    expect(mount.cost).toBe(210);
    expect(Math.min(frame.cost, title.cost)).toBeLessThanOrEqual(NEWYEAR_DAILY_POINTS);
    expect(mount.cost).toBeGreaterThan(NEWYEAR_DAILY_POINTS * 2);
    expect(frame.cost + title.cost + mount.cost).toBeLessThanOrEqual(NEWYEAR_DAILY_POINTS * NEWYEAR_DAYS);
    const advanced = new Set([
      'rift_crystal', 'refined_iron', 'guard_bone', 'forge_ingot', 'gold_key',
      'greater_potion', 'greater_mana_potion', 'concentrated_potion', 'treasure_scroll',
    ]);
    for (const item of NEWYEAR_SHOP.filter((entry) => !entry.unique)) {
      expect(item.reward?.gold).toBeUndefined();
      expect(item.reward?.sigils).toBeUndefined();
      const ids = item.reward?.items?.map((entry) => entry.id) ?? [];
      expect(ids.length > 0 || (item.reward?.embers ?? 0) > 0).toBe(true);
      for (const id of ids) expect(advanced.has(id)).toBe(true);
    }
    expect(new Set(NEWYEAR_SHOP.map((item) => item.id)).size).toBe(NEWYEAR_SHOP.length);
  });

  it('每日瑞签按活动天给出贺词和小礼，不发积分；一键领取只汇总已达成任务', () => {
    expect(NEWYEAR_FORTUNES).toHaveLength(NEWYEAR_DAYS);
    expect(NEWYEAR_FORTUNES.every((fortune) => !fortune.reward.sparks)).toBe(true);
    expect(newYearFortuneIndex(NEWYEAR_START - 1)).toBe(-1);
    expect(newYearFortuneIndex(NEWYEAR_START)).toBe(0);
    expect(newYearFortuneIndex(NEWYEAR_START + DAY)).toBe(1);
    expect(newYearFortuneIndex(NEWYEAR_START + 2 * DAY)).toBe(2);
    expect(newYearFortuneIndex(NEWYEAR_END)).toBe(-1);

    const ny = createNewYearState(NEWYEAR_START);
    expect(ny.fortuneDays).toEqual([]);
    expect(newYearReadyTaskIndexes(ny)).toEqual([]);
    expect(newYearReadyTaskPoints(ny)).toBe(0);
    ny.tasks[0] = NEWYEAR_TASKS[0]!.target;
    ny.tasks[2] = NEWYEAR_TASKS[2]!.target;
    expect(newYearReadyTaskIndexes(ny)).toEqual([0, 2]);
    expect(newYearReadyTaskPoints(ny)).toBe(NEWYEAR_TASKS[0]!.sparks + NEWYEAR_TASKS[2]!.sparks);
    ny.taskClaimed.push(0);
    expect(newYearReadyTaskIndexes(ny)).toEqual([2]);
    expect(newYearReadyTaskPoints(ny)).toBe(NEWYEAR_TASKS[2]!.sparks);
    expect(refreshNewYearDay(ny, NEWYEAR_START + DAY)).toBe(true);
    expect(ny.fortuneDays).toEqual([]);
  });

  it('旧档、非法字段和未解锁外观会被清洗', () => {
    const meta = readMetaState({
      frame: null, title: 'newyear', mount: 'newyear',
      mounts: [], frames: [], titles: [],
      achievements: ['hunt:99', 'hunt:0'],
      daily: { day: '2000-01-01', progress: [99, -1, 'x'], claimedGoals: [0, 99], claimedChests: [0] },
    }, NEWYEAR_START);
    expect(meta.frame).toBeNull();
    expect(meta.title).toBeNull();
    expect(meta.mount).toBeNull();
    expect(meta.achievements).toEqual(['hunt:0']);
    expect(meta.daily.day).not.toBe('2000-01-01');
    expect(meta.daily.progress.every((value) => value === 0)).toBe(true);
    const owned = readMetaState({
      frame: 'newyear', title: 'river', mount: 'newyear',
      mounts: ['newyear'], frames: ['newyear'], titles: ['newyear'],
      achievements: ['hunt:0', 'hunt:1', 'hunt:2', 'hunt:3', 'gather:0'],
    }, NEWYEAR_START);
    expect(frameUnlocked(owned)).toBe(true);
    expect(mountOwned(owned)).toBe(true);
    expect(owned.frame).toBe('newyear');
    expect(owned.mount).toBe('newyear');
    const cleaned = readNewYearState({
      id: 'newyear2027', day: beijingDayKey(NEWYEAR_START), sparks: -5, earned: 120,
      tasks: [999], taskClaimed: [0, 99], signDays: [0, 2, 3, 7], fortuneDays: [0, 2, 2, 7], shopBought: ['frame', 'frame'],
    }, NEWYEAR_START);
    expect(cleaned.sparks).toBe(0);
    expect(cleaned.earned).toBe(120);
    expect(cleaned.tasks[0]).toBe(NEWYEAR_TASKS[0]!.target);
    expect(cleaned.taskClaimed).toEqual([0]);
    expect(cleaned.signDays).toEqual([0, 2]);
    expect(cleaned.fortuneDays).toEqual([0, 2]);
    expect(cleaned.shopBought).toEqual(['frame']);
    // 旧一天或旧档的每日任务清空，积分与已购记录保留。
    const stale = readNewYearState({ id: 'newyear2027', day: '2000-01-01', sparks: 45, tasks: [30], taskClaimed: [0] }, NEWYEAR_START);
    expect(stale.sparks).toBe(45);
    expect(stale.tasks.every((value) => value === 0)).toBe(true);
    expect(stale.taskClaimed).toEqual([]);
    expect(WEEKLY_BONUS_THRESHOLDS).toEqual([3, 6]);
  });

  it('协议严格校验 festival 与 mount 消息', () => {
    expect(decodeClientMsg(JSON.stringify({ t: 'festival', op: 'dailyGoal', a: 1 })))
      .toEqual({ t: 'festival', op: 'dailyGoal', a: 1 });
    expect(decodeClientMsg(JSON.stringify({ t: 'festival', op: 'unknown' }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({ t: 'festival', op: 'newyearFortune' }))).toEqual({ t: 'festival', op: 'newyearFortune' });
    expect(decodeClientMsg(JSON.stringify({ t: 'festival', op: 'newyearClaimAll' }))).toEqual({ t: 'festival', op: 'newyearClaimAll' });
    expect(decodeClientMsg(JSON.stringify({ t: 'festival', op: 'dailyChest', a: -1 }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({ t: 'festival', op: 'dailyChest', a: 1.5 }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({ t: 'festival', op: 'monthly', extra: 1 }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({ t: 'mount', on: true }))).toEqual({ t: 'mount', on: true });
    expect(decodeClientMsg(JSON.stringify({ t: 'mount', on: 'yes' }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({ t: 'mount', on: false, id: 1 }))).toBeNull();
  });

  it('每日晨钟可直接推进指定目标', () => {
    const daily = createDailyState(NEWYEAR_START);
    expect(creditDaily(daily, 'collect', 2)).toBe(true);
    expect(daily.progress[1]).toBe(2);
    expect(creditDaily(daily, 'collect', 0)).toBe(false);
  });
});