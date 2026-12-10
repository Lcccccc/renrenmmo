import { describe, expect, it } from 'vitest';
import {
  addThreat, chooseThreatTarget, decayThreat,
  THREAT_DECAY_DELAY_MS, THREAT_MAX, THREAT_SWITCH_FLAT,
  THREAT_SWITCH_MIN_MS, THREAT_SWITCH_MARGIN, threatShare, validThreatIds,
} from '../src';
import type { ThreatTable } from '../src';

const table = (...entries: [number, number, number][]): ThreatTable =>
  new Map(entries.map(([playerId, threat, lastAt]) => [playerId, { threat, lastAt }]));

describe('仇恨产生与衰减', () => {
  it('同一玩家的仇恨累加，单条夹到上限，非正数不入表', () => {
    const threat = table();
    addThreat(threat, 1, 10, 1000);
    addThreat(threat, 1, 5, 2000);
    addThreat(threat, 2, 0, 2000);
    addThreat(threat, 2, -3, 2000);
    expect(threat.get(1)).toEqual({ threat: 15, lastAt: 2000 });
    expect(threat.has(2)).toBe(false);
    addThreat(threat, 1, THREAT_MAX * 2, 3000);
    expect(threat.get(1)!.threat).toBe(THREAT_MAX);
  });

  it('8 秒内不衰减，之后每秒 5%；惰性结算不改原条目，重复读取不会重复扣', () => {
    const entry = { threat: 100, lastAt: 0 };
    expect(decayThreat(entry, THREAT_DECAY_DELAY_MS)).toBe(100);
    expect(decayThreat(entry, THREAT_DECAY_DELAY_MS + 1000)).toBeCloseTo(95, 10);
    expect(decayThreat(entry, THREAT_DECAY_DELAY_MS + 2000)).toBeCloseTo(90.25, 10);
    expect(decayThreat(entry, THREAT_DECAY_DELAY_MS + 2000)).toBeCloseTo(90.25, 10);
    expect(entry).toEqual({ threat: 100, lastAt: 0 });
  });

  it('对已经衰减的条目继续加仇恨时，从衰减后的有效值往上加', () => {
    const threat = table([1, 100, 0]);
    addThreat(threat, 1, 10, THREAT_DECAY_DELAY_MS + 10_000);
    // 100 衰减 10 秒后是 59.87，再加 10；这一笔之后从此刻重新计时。
    expect(decayThreat(threat.get(1)!, THREAT_DECAY_DELAY_MS + 10_000)).toBeCloseTo(100 * 0.95 ** 10 + 10, 10);
    expect(threat.get(1)!.lastAt).toBe(THREAT_DECAY_DELAY_MS + 10_000);
  });
});

describe('目标选择', () => {
  const now = 100_000;

  it('没有有效条目时返回 0；只有一个有效条目时就是它', () => {
    const threat = table([1, 50, now], [2, 80, now]);
    expect(chooseThreatTarget(threat, [], now, 1, 0)).toBe(0);
    expect(chooseThreatTarget(threat, validThreatIds(threat, id => id === 2), now, 0, 0)).toBe(2);
  });

  it('候选要达到「当前 × 1.1 + 5」才换，否则保持当前目标', () => {
    const threat = table([1, 100, now], [2, 100 * THREAT_SWITCH_MARGIN + THREAT_SWITCH_FLAT - 0.01, now]);
    expect(chooseThreatTarget(threat, [1, 2], now, 1, now - 10_000)).toBe(1);
    threat.set(2, { threat: 100 * THREAT_SWITCH_MARGIN + THREAT_SWITCH_FLAT, lastAt: now });
    expect(chooseThreatTarget(threat, [1, 2], now, 1, now - 10_000)).toBe(2);
  });

  it('两次切换至少间隔 1.5 秒；当前目标失效时直接换，不受间隔限制', () => {
    const threat = table([1, 10, now], [2, 500, now]);
    expect(chooseThreatTarget(threat, [1, 2], now, 1, now - THREAT_SWITCH_MIN_MS + 1)).toBe(1);
    expect(chooseThreatTarget(threat, [1, 2], now, 1, now - THREAT_SWITCH_MIN_MS)).toBe(2);
    expect(chooseThreatTarget(threat, [2], now, 1, now)).toBe(2);
  });

  it('平局取实体编号小者，比较用的是衰减后的仇恨', () => {
    expect(chooseThreatTarget(table([3, 40, now], [2, 40, now]), [2, 3], now, 0, 0)).toBe(2);
    // 旧仇恨已经衰减，候选的 30 反而更高。
    const threat = table([1, 40, now - THREAT_DECAY_DELAY_MS - 10_000], [2, 30, now]);
    expect(chooseThreatTarget(threat, [1, 2], now, 0, 0)).toBe(2);
  });

  it('有效名单按调用方的判断过滤', () => {
    const threat = table([1, 5, now], [2, 5, now], [3, 5, now]);
    expect(validThreatIds(threat, id => id !== 2)).toEqual([1, 3]);
  });
});

describe('仇恨占比', () => {
  const now = 100_000;

  it('占比按衰减后的仇恨算；分母为 0 时返回 0', () => {
    const threat = table([1, 75, now], [2, 25, now]);
    expect(threatShare(threat, 1, now)).toBeCloseTo(0.75, 10);
    expect(threatShare(threat, 3, now)).toBe(0);
    expect(threatShare(table(), 1, now)).toBe(0);
  });

  it('窗口外的条目不参与，窗口外的玩家占比为 0', () => {
    const threat = table([1, 50, now], [2, 50, now - 60_001]);
    expect(threatShare(threat, 1, now, 60_000)).toBe(1);
    expect(threatShare(threat, 2, now, 60_000)).toBe(0);
    // 不设窗口时旧条目仍然参与，但已经衰减了 52 秒。
    const decayed = 50 * 0.95 ** 52.001;
    expect(threatShare(threat, 2, now)).toBeCloseTo(decayed / (50 + decayed), 10);
  });
});


