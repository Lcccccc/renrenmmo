import { describe, expect, it } from 'vitest';
import {
  bountyOfficerPosition, contractBoardPosition, decodeClientMsg, MAX_LEVEL, MAX_WEEKLY_OFFER_ID, mentorPosition,
  merchantPosition, questSnapshot, readQuestState, readWeeklyState, refreshWeeklyBoard, refreshWeeklyState,
  SPAWN_CLEAR_RADIUS, villagePosition, WEEKLY_DRAGON_LEVEL, WEEKLY_EMBER_LEVEL, WEEKLY_FREE_REFRESHES, WEEKLY_KIND_LIMIT,
  WEEKLY_REFRESH_COSTS, WEEKLY_SLOTS, weeklyOffer, weeklyOffers, weeklyReward, weeklyTier, weekKey,
} from '../src/index';
import type { WeeklyState } from '../src/index';

const beijing = (iso: string) => Date.parse(iso);
const now = beijing('2026-12-09T12:00:00+08:00');

function board(characterId: number, level: number, week = weekKey(now)): WeeklyState {
  const state = readWeeklyState(undefined, level, now);
  state.week = week;
  refreshWeeklyBoard(state, characterId, level);
  return state;
}

describe('每周悬赏板面', () => {
  it('按北京时间周一 0 点换周', () => {
    expect(weekKey(beijing('2026-12-07T00:00:00+08:00'))).toBe('2026-12-07');
    expect(weekKey(beijing('2026-12-13T23:59:59+08:00'))).toBe('2026-12-07');
    expect(weekKey(beijing('2026-12-14T00:00:00+08:00'))).toBe('2026-12-14');
  });

  it('六个槽位固定为两Ⅰ两Ⅱ两Ⅲ，低等级把 Ⅲ 降为 Ⅱ', () => {
    const state = board(7, 25);
    const offers = weeklyOffers(state, 7);
    expect(offers).toHaveLength(WEEKLY_SLOTS);
    expect(offers.map((offer) => offer!.tier)).toEqual([1, 1, 2, 2, 3, 3]);
    expect(weeklyTier(4, 10)).toBe(2);
    expect(weeklyTier(5, 25)).toBe(3);
    expect(weeklyOffers(board(7, 10), 7).every((offer) => offer!.tier < 3)).toBe(true);
  });

  it('同角色同周同版本稳定，换版本才换内容', () => {
    const first = board(7, 25), second = board(7, 25);
    expect(weeklyOffers(first, 7)).toEqual(weeklyOffers(second, 7));
    const offer = weeklyOffers(first, 7)[0]!;
    expect(weeklyOffer(7, first.week, 0, first.revisions[0]!, 25)).toEqual(offer);
    const bumped = weeklyOffer(7, first.week, 0, first.revisions[0]! + 1, 25);
    expect(bumped.id).not.toBe(offer.id);
  });

  it('满足生成约束：同类型不超过上限、至少三种类型、猎首最多一条', () => {
    for (let characterId = 1; characterId <= 40; characterId++) {
      const state = board(characterId, 30);
      const kinds = weeklyOffers(state, characterId).map((offer) => offer!.kind);
      const counts = new Map<string, number>();
      for (const kind of kinds) counts.set(kind, (counts.get(kind) ?? 0) + 1);
      expect(Math.max(...counts.values())).toBeLessThanOrEqual(WEEKLY_KIND_LIMIT);
      expect(counts.get('dragon') ?? 0).toBeLessThanOrEqual(1);
      expect(counts.get('expedition') ?? 0).toBeLessThanOrEqual(1);
      expect(new Set(kinds).size).toBeGreaterThanOrEqual(3);
    }
  });

  it('低等级不会出现需要更高等级的类型', () => {
    for (let characterId = 1; characterId <= 20; characterId++) {
      for (const offer of weeklyOffers(board(characterId, 10), characterId)) {
        expect(['hunt', 'patrol', 'chest', 'skill', 'collect', 'supply', 'contract']).toContain(offer!.kind);
      }
    }
  });

  it('升级只刷新未接槽位，并让旧编号失效', () => {
    const state = board(7, 10);
    const offer = weeklyOffers(state, 7)[0]!;
    state.accepted.push({ offerId: offer.id, slot: offer.slot, offer, count: 0 });
    const revisions = [...state.revisions];
    expect(refreshWeeklyBoard(state, 7, 25)).toBe(true);
    expect(state.revisions[0]).toBe(revisions[0]);
    expect(state.levels[0]).toBe(10);
    expect(state.levels[1]).toBe(25);
    expect(state.revisions[1]).toBeGreaterThan(revisions[1]!);
    expect(weeklyOffers(state, 7)[0]).toEqual(offer);
  });

  it('奖励按档位与等级缩放，满级仍有经验，余烬只给 Ⅲ 档与猎首', () => {
    expect(weeklyReward('hunt', 1, 10)).toMatchObject({ sigils: 3, merit: 8, ember: 0 });
    expect(weeklyReward('hunt', 1, 10).gold).toBe(80 + 5 * 10);
    expect(weeklyReward('hunt', 2, 10).gold).toBe(130 + 7 * 10);
    expect(weeklyReward('hunt', 3, WEEKLY_EMBER_LEVEL - 1).ember).toBe(0);
    expect(weeklyReward('hunt', 3, WEEKLY_EMBER_LEVEL).ember).toBe(1);
    expect(weeklyReward('dragon', 3, WEEKLY_DRAGON_LEVEL).ember).toBe(1);
    expect(weeklyReward('hunt', 1, MAX_LEVEL).xp).toBeGreaterThan(0);
  });

  it('悬赏官在出生空地内，且与导师、告示牌、商人保持距离', () => {
    for (const faction of ['stonewatch', 'tidebound'] as const) {
      const officer = bountyOfficerPosition(256, faction);
      const home = villagePosition(256, faction);
      expect(Math.hypot(officer.x - home.x, officer.z - home.z)).toBeLessThan(SPAWN_CLEAR_RADIUS);
      for (const other of [mentorPosition(256, faction), contractBoardPosition(256, faction), merchantPosition(256, faction)]) {
        expect(Math.hypot(officer.x - other.x, officer.z - other.z)).toBeGreaterThanOrEqual(4);
      }
    }
  });
});

describe('每周悬赏存档', () => {
  it('旧档的 daily 与 bounty 字段被忽略', () => {
    const state = readQuestState({
      daily: { day: '2026-12-09', tasks: [], counts: [], claimed: [] },
      bounty: { week: weekKey(now), points: 180, claimed: [true, true, true] },
    }, 15, now);
    expect(state.weekly.week).toBe(weekKey(now));
    expect(state.weekly.accepted).toEqual([]);
    expect('daily' in state).toBe(false);
    expect('bounty' in state).toBe(false);
  });

  it('损坏的周悬赏整体重建，不会带进伪造的进度', () => {
    const fresh = readWeeklyState(undefined, 15, now);
    expect(readWeeklyState({ week: '2026-12-07', revisions: [1, 2], levels: [1] }, 15, now)).toEqual(fresh);
    expect(readWeeklyState({ week: weekKey(now), revisions: 'x', levels: [] }, 15, now)).toEqual(fresh);
    const forged = {
      week: weekKey(now),
      revisions: Array.from({ length: WEEKLY_SLOTS }, () => 0),
      levels: Array.from({ length: WEEKLY_SLOTS }, () => 15),
      accepted: [], carried: [], abandoned: [], delivered: [1, 1], refreshes: 0, clearClaimed: true,
    };
    expect(readWeeklyState(forged, 15, now)).toEqual(fresh);
  });

  it('已接任务的编号必须仍对应当前槽位版本', () => {
    const state = board(7, 25);
    const offer = weeklyOffers(state, 7)[2]!;
    const saved = JSON.parse(JSON.stringify({
      ...state,
      accepted: [{ offerId: offer.id, slot: offer.slot, offer, count: 1 }],
    }));
    expect(readWeeklyState(saved, 25, now).accepted).toHaveLength(1);
    saved.revisions[2] += 1;
    expect(readWeeklyState(saved, 25, now).accepted).toEqual([]);
  });

  it('跨周：未达成作废，已达成保留一周并降档，再跨一周作废', () => {
    const state = board(7, 25);
    const offers = weeklyOffers(state, 7);
    state.accepted.push({ offerId: offers[0]!.id, slot: 0, offer: offers[0]!, count: offers[0]!.required });
    state.accepted.push({ offerId: offers[1]!.id, slot: 1, offer: offers[1]!, count: 0 });
    state.delivered.push(offers[2]!.id);
    state.refreshes = 1;
    const nextWeek = beijing('2026-12-14T00:00:00+08:00');
    expect(refreshWeeklyState(state, 25, nextWeek)).toBe(true);
    expect(state.week).toBe('2026-12-14');
    expect(state.accepted).toEqual([]);
    expect(state.delivered).toEqual([]);
    expect(state.refreshes).toBe(0);
    expect(state.carried).toHaveLength(1);
    expect(state.carried[0]!.offerId).toBe(offers[0]!.id);
    expect(state.carried[0]!.carried).toBe(true);
    expect(refreshWeeklyState(state, 25, beijing('2026-12-21T00:00:00+08:00'))).toBe(true);
    expect(state.carried).toEqual([]);
  });

  it('跨周后新板面的编号不会与遗留条目冲突', () => {
    const state = board(7, 25);
    const offer = weeklyOffers(state, 7)[0]!;
    state.accepted.push({ offerId: offer.id, slot: 0, offer, count: offer.required });
    refreshWeeklyState(state, 25, beijing('2026-12-14T00:00:00+08:00'));
    const ids = weeklyOffers(state, 7).map((entry) => entry!.id);
    expect(ids).not.toContain(state.carried[0]!.offerId);
  });

  it('快照深拷贝，客户端改动不会污染服务端状态', () => {
    const state = readQuestState(undefined, 15, now);
    const offer = weeklyOffers(state.weekly, 1)[0]!;
    state.weekly.accepted.push({ offerId: offer.id, slot: offer.slot, offer, count: 1 });
    const snapshot = questSnapshot(state, 1);
    snapshot.weekly.offers[0]!.required = 999;
    snapshot.weekly.accepted[0]!.count = 999;
    snapshot.weekly.revisions[0] = 999;
    expect(state.weekly.accepted[0]!.count).toBe(1);
    expect(state.weekly.revisions[0]).toBe(0);
    expect(weeklyOffers(state.weekly, 1)[0]!.required).toBe(offer.required);
  });
});

describe('每周悬赏协议', () => {
  const decode = (message: object) => decodeClientMsg(JSON.stringify(message));

  it('接取、放弃、交付与刷新消息严格校验', () => {
    expect(decode({ t: 'weekly', action: 'accept', offerId: 1 })).toEqual({ t: 'weekly', action: 'accept', offerId: 1 });
    expect(decode({ t: 'weekly', action: 'turnIn', offerId: MAX_WEEKLY_OFFER_ID }))
      .toEqual({ t: 'weekly', action: 'turnIn', offerId: MAX_WEEKLY_OFFER_ID });
    expect(decode({ t: 'weeklyRefresh' })).toEqual({ t: 'weeklyRefresh' });
    for (const offerId of [0, -1, 1.5, '1', null, MAX_WEEKLY_OFFER_ID + 1]) {
      expect(decode({ t: 'weekly', action: 'accept', offerId })).toBeNull();
    }
    for (const action of ['claim', 'refresh', 1, null]) {
      expect(decode({ t: 'weekly', action, offerId: 1 })).toBeNull();
    }
    expect(decode({ t: 'weeklyRefresh', slot: 0 })).toBeNull();
  });

  it('旧的每日与周积分消息不再被接受', () => {
    expect(decode({ t: 'daily', slot: 0 })).toBeNull();
    expect(decode({ t: 'bounty', milestone: 0 })).toBeNull();
  });

  it('刷新次数与价格表一致', () => {
    expect(WEEKLY_FREE_REFRESHES).toBe(2);
    expect([...WEEKLY_REFRESH_COSTS]).toEqual([60, 120, 240]);
  });
});
