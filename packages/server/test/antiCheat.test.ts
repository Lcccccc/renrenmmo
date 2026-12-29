import { describe, expect, it, vi } from 'vitest';
import { CLOSE_ANTI_CHEAT, HUMAN_INPUT_WINDOW_MS } from '@mmo/shared';
import {
  ANTI_CHEAT_RULES, AntiCheat, readTransport,
  type AntiCheatStore, type StoredAccount, type TransportInfo,
} from '../src/antiCheat';

const BROWSER: TransportInfo = { browser: true, ip: '203.0.113.10' };
const SCRIPT: TransportInfo = { browser: false, ip: '198.51.100.20' };

function seededRandom(seed = 12345): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function expectedPicks(msg: { prompt: 'asc' | 'desc'; items: { id: number; label: string }[] }): number[] {
  return [...msg.items]
    .sort((a, b) => msg.prompt === 'asc' ? Number(a.label) - Number(b.label) : Number(b.label) - Number(a.label))
    .map(item => item.id);
}

function fakeStore(initial?: StoredAccount) {
  let stored: StoredAccount | null = initial ?? null;
  const saves: { accountId: number; record: StoredAccount }[] = [];
  const store: AntiCheatStore = {
    async load() { return stored; },
    async save(accountId, record) { stored = record; saves.push({ accountId, record }); },
  };
  return { store, saves, set(value: StoredAccount | null) { stored = value; }, get stored() { return stored; } };
}

describe('readTransport', () => {
  it('识别浏览器握手并取代理转发的第一个地址', () => {
    expect(readTransport({
      headers: {
        origin: 'https://game.example', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140',
        'accept-language': 'zh-CN,zh;q=0.9', 'x-forwarded-for': ' 203.0.113.9 , 10.0.0.1',
      },
      socket: { remoteAddress: '::ffff:127.0.0.1' },
    })).toEqual({ browser: true, ip: '203.0.113.9' });
  });

  it('只带 node/ws 默认头的连接不算浏览器', () => {
    expect(readTransport({
      headers: { 'user-agent': 'node', 'sec-websocket-version': '13' },
      socket: { remoteAddress: '::ffff:198.51.100.7' },
    })).toEqual({ browser: false, ip: '198.51.100.7' });
  });
});

describe('AntiCheat', () => {
  it('非浏览器且没有心跳的脚本会被要求验证，超时后踢出并锁定 30 分钟', async () => {
    const { store, saves } = fakeStore();
    const antiCheat = new AntiCheat({ store, random: seededRandom(), wallNow: () => 1_000_000 });
    antiCheat.attach(1, 101, SCRIPT, 0);
    let outcome = { action: 'allow' } as ReturnType<AntiCheat['observe']>;
    for (let i = 0; i < 10; i++) outcome = antiCheat.observe(1, { t: 'moveTo', x: i, z: 0 }, 1000 + i * 1000);
    expect(outcome.action).toBe('allow');
    // 20 秒内没有任何 ping，累计出「脚本握手 + 缺少心跳」两项信号后发起验证。
    outcome = antiCheat.observe(1, { t: 'moveTo', x: 20, z: 0 }, 21_000);
    expect(outcome.action).toBe('verify');
    if (outcome.action !== 'verify') throw new Error('应当要求验证');
    const msg = outcome.msg;
    expect(msg.items).toHaveLength(4);
    expect(new Set(msg.items.map(item => item.label)).size).toBe(4);
    expect(msg.items.every(item => /^\d{2}$/.test(item.label))).toBe(true);

    // 待答期间游戏操作被丢弃，但仍然允许心跳。
    expect(antiCheat.observe(1, { t: 'moveTo', x: 30, z: 0 }, 22_000)).toEqual({ action: 'block' });
    expect(antiCheat.observe(1, { t: 'ping', c: 100 }, 22_500)).toEqual({ action: 'allow' });
    expect(antiCheat.observe(1, { t: 'ping', c: 200 }, 23_500)).toEqual({ action: 'allow' });

    expect(antiCheat.tick(21_000 + ANTI_CHEAT_RULES.challengeTimeoutMs - 1)).toEqual([]);
    const events = antiCheat.tick(21_000 + ANTI_CHEAT_RULES.challengeTimeoutMs);
    expect(events).toEqual([{ accountId: 1, action: 'kick', code: CLOSE_ANTI_CHEAT, reason: 'verification timeout' }]);
    expect(antiCheat.isLocked(1)).toBe(true);
    expect(antiCheat.lockRemainingMs(1)).toBe(ANTI_CHEAT_RULES.lockMs[0]);
    await Promise.resolve();
    expect(saves.at(-1)?.record).toMatchObject({ strikes: 1, lockedUntilEpoch: 1_000_000 + ANTI_CHEAT_RULES.lockMs[0] });
  });

  it('答错立即踢出，连续失败依次锁定 30 分钟、24 小时、7 天', () => {
    let wall = 2_000_000;
    const { store } = fakeStore();
    const antiCheat = new AntiCheat({ store, random: seededRandom(99), wallNow: () => wall });
    const failOnce = (wrong: boolean) => {
      antiCheat.attach(1, 101, SCRIPT, 0);
      for (let i = 0; i < 8; i++) antiCheat.observe(1, { t: 'moveTo', x: i, z: 0 }, 1000 + i * 1000);
      const outcome = antiCheat.observe(1, { t: 'moveTo', x: 99, z: 0 }, 20_500);
      expect(outcome.action).toBe('verify');
      if (outcome.action !== 'verify') throw new Error('应当要求验证');
      const answer = expectedPicks(outcome.msg);
      if (wrong) answer.reverse();
      return antiCheat.reply(1, { id: outcome.msg.id, picks: answer }, 21_000);
    };
    expect(failOnce(true)).toMatchObject({ action: 'kick', code: CLOSE_ANTI_CHEAT });
    expect(antiCheat.lockRemainingMs(1)).toBe(ANTI_CHEAT_RULES.lockMs[0]);
    expect(antiCheat.observe(1, { t: 'moveTo', x: 1, z: 1 }, 22_000)).toEqual({ action: 'allow' });
    expect(antiCheat.tick(22_000)).toEqual([]);

    antiCheat.detach(1, 23_000, false);
    wall += ANTI_CHEAT_RULES.lockMs[0] + 1000;
    expect(antiCheat.isLocked(1)).toBe(false);
    expect(failOnce(true)).toMatchObject({ action: 'kick' });
    expect(antiCheat.lockRemainingMs(1)).toBe(ANTI_CHEAT_RULES.lockMs[1]);

    antiCheat.detach(1, 24_000, false);
    wall += ANTI_CHEAT_RULES.lockMs[1] + 1000;
    expect(failOnce(true)).toMatchObject({ action: 'kick' });
    expect(antiCheat.lockRemainingMs(1)).toBe(ANTI_CHEAT_RULES.lockMs[2]);

    antiCheat.detach(1, 25_000, false);
    wall += ANTI_CHEAT_RULES.lockMs[2] + 1000;
    // 第三次已锁满 7 天，距上次失败超过 strikeResetMs，再犯按新一轮计算。
    expect(failOnce(true)).toMatchObject({ action: 'kick' });
    expect(antiCheat.lockRemainingMs(1)).toBe(ANTI_CHEAT_RULES.lockMs[0]);
  });

  it('真实浏览器客户端有规律心跳且操作间隔不规则，不触发验证', () => {
    const antiCheat = new AntiCheat({ random: seededRandom(), wallNow: () => 5_000_000 });
    antiCheat.attach(2, 202, BROWSER, 0);
    const gaps = [730, 1480, 310, 4210, 920, 2670, 1130, 185, 3110, 640, 1990, 3760, 840, 2550];
    let now = 0;
    let pingAt = 0;
    for (let i = 0; i < 400; i++) {
      now += gaps[i % gaps.length]!;
      while (pingAt <= now) {
        antiCheat.observe(2, { t: 'ping', c: pingAt }, pingAt);
        pingAt += 1000;
      }
      const type = i % 3 === 0 ? 'target' : i % 3 === 1 ? 'skill' : 'use';
      expect(antiCheat.observe(2, { t: type }, now).action).toBe('allow');
    }
    expect(antiCheat.risk(2, now).score).toBe(0);
    expect(antiCheat.tick(now)).toEqual([]);
  });

  it('只持续活跃 45 分钟但节奏正常、路线不重复的浏览器玩家不会被要求验证', () => {
    const antiCheat = new AntiCheat({ random: seededRandom(), wallNow: () => 6_000_000 });
    antiCheat.attach(3, 303, BROWSER, 0);
    let now = 0;
    let pingAt = 0;
    const gaps = [917, 2283, 611, 3817, 1207, 1691, 2909, 461];
    for (let i = 0; i < 1800; i++) {
      now += gaps[i % gaps.length]!;
      while (pingAt <= now) {
        antiCheat.observe(3, { t: 'ping', c: pingAt }, pingAt);
        pingAt += 1000;
      }
      antiCheat.observe(3, { t: 'use' }, now);
      if (i % 4 === 0) antiCheat.observe(3, { t: 'moveTo', x: i * 3.7 % 600, z: i * 1.9 % 600 }, now);
    }
    expect(now).toBeGreaterThan(ANTI_CHEAT_RULES.relentlessTier1Ms);
    const risk = antiCheat.risk(3, now);
    expect(risk.reasons).toContain('relentless');
    expect(risk.score).toBeLessThan(ANTI_CHEAT_RULES.challengeThreshold);
    expect(antiCheat.tick(now)).toEqual([]);
  });

  it('机械节奏加重复路线触发验证，答对后清除信号并进入冷静期', () => {
    const antiCheat = new AntiCheat({ random: seededRandom(7), wallNow: () => 7_000_000 });
    antiCheat.attach(4, 404, BROWSER, 0);
    let pingAt = 0;
    let now = 0;
    // 每 2 秒一次技能，正好 24 个间隔：变异系数为 0，而且全部落在 50ms 网格上。
    for (let i = 0; i <= 24; i++) {
      now = i * 2000;
      while (pingAt <= now) {
        antiCheat.observe(4, { t: 'ping', c: pingAt }, pingAt);
        pingAt += 1000;
      }
      antiCheat.observe(4, { t: 'skill' }, now);
    }
    // 在三个格子之间反复走同一条路线五遍。
    let issued: Extract<ReturnType<AntiCheat['observe']>, { action: 'verify' }>['msg'] | undefined;
    for (let i = 0; i < 15 && !issued; i++) {
      const cell = [[0, 0], [8, 0], [8, 8]][i % 3]!;
      const outcome = antiCheat.observe(4, { t: 'moveTo', x: cell[0]! + 0.2, z: cell[1]! + 0.3 }, now + 500 + i * 300);
      if (outcome.action === 'verify') issued = outcome.msg;
    }
    const risk = antiCheat.risk(4, now);
    expect(risk.reasons).toEqual(expect.arrayContaining(['mechanicalCadence', 'timerCadence', 'routeLoop']));
    expect(risk.score).toBe(ANTI_CHEAT_RULES.weights.mechanicalCadence + ANTI_CHEAT_RULES.weights.timerCadence +
      ANTI_CHEAT_RULES.weights.routeLoop);
    let msg = issued;
    if (!msg) {
      const events = antiCheat.tick(now + 6000);
      expect(events).toHaveLength(1);
      const event = events[0]!;
      expect(event.action).toBe('verify');
      if (event.action !== 'verify') throw new Error('应当要求验证');
      msg = event.msg;
    }
    const picks = expectedPicks(msg);
    const answeredAt = now + 7000;
    expect(antiCheat.reply(4, { id: msg.id, picks }, answeredAt)).toEqual({ action: 'allow' });
    const after = antiCheat.risk(4, answeredAt);
    expect(after.score).toBe(0);
    expect(after.reasons).toEqual([]);
    expect(antiCheat.tick(answeredAt + 1000)).toEqual([]);
    expect(antiCheat.statsSnapshot()).toMatchObject({ challenges: 1, passed: 1, failed: 0 });
  });

  it('ping 携带的客户端时间回退会记为可疑，单独不足以发起验证', () => {
    const antiCheat = new AntiCheat({ random: seededRandom(), wallNow: () => 8_000_000 });
    antiCheat.attach(5, 505, BROWSER, 0);
    antiCheat.observe(5, { t: 'ping', c: 1000 }, 1000);
    antiCheat.observe(5, { t: 'ping', c: 2000 }, 2000);
    antiCheat.observe(5, { t: 'ping', c: 1500 }, 3000);
    const risk = antiCheat.risk(5, 3000);
    expect(risk.reasons).toEqual(['pingClock']);
    expect(risk.score).toBe(ANTI_CHEAT_RULES.weights.pingClock);
    expect(antiCheat.tick(3000)).toEqual([]);
  });

  it('浏览器心跳自报自动化标记时加重权重，与重复路线叠加后触发验证', () => {
    const antiCheat = new AntiCheat({ random: seededRandom(6), wallNow: () => 8_500_000 });
    antiCheat.attach(55, 555, BROWSER, 0);
    expect(antiCheat.observe(55, { t: 'ping', c: 100, webdriver: true }, 100)).toEqual({ action: 'allow' });
    expect(antiCheat.risk(55, 100)).toEqual({
      score: ANTI_CHEAT_RULES.weights.webdriver, reasons: ['webdriver'],
    });
    // 在两个格子之间来回走 12 次，形成重复三格路线，达到阈值的那一步会发起验证。
    let outcome = { action: 'allow' } as ReturnType<AntiCheat['observe']>;
    for (let i = 0; i < 12; i++) {
      outcome = antiCheat.observe(55, { t: 'moveTo', x: i % 2 === 0 ? 0 : 2, z: 0 }, 200 + i * 100);
    }
    expect(outcome.action).toBe('verify');
    expect(antiCheat.risk(55, 2000)).toEqual({
      score: ANTI_CHEAT_RULES.weights.webdriver + ANTI_CHEAT_RULES.weights.routeLoop,
      reasons: ['webdriver', 'routeLoop'],
    });
    expect(antiCheat.observe(55, { t: 'use' }, 2000).action).toBe('block');
  });

  it('浏览器心跳持续报告没有可信输入时记可疑分，旧客户端不上报不参与判断', () => {
    const gaps = [730, 1480, 310, 4210, 920, 2670, 1130, 185, 3110, 640, 1990, 3760, 840, 2550];
    const run = (human: boolean | undefined) => {
      const antiCheat = new AntiCheat({ random: seededRandom(8), wallNow: () => 8_800_000 });
      const account = human === undefined ? 57 : 56;
      antiCheat.attach(account, 5000 + account, BROWSER, 0);
      let now = 0;
      let pingAt = 0;
      for (let i = 0; i < 36; i++) {
        now += gaps[i % gaps.length]!;
        while (pingAt <= now) {
          antiCheat.observe(account, human === undefined
            ? { t: 'ping', c: pingAt }
            : { t: 'ping', c: pingAt, human }, pingAt);
          pingAt += 1000;
        }
        expect(antiCheat.observe(account, { t: 'use' }, now).action).toBe('allow');
      }
      return { antiCheat, risk: antiCheat.risk(account, now), now };
    };
    const missing = run(false);
    expect(missing.now).toBeGreaterThan(HUMAN_INPUT_WINDOW_MS);
    expect(missing.risk.reasons).toContain('noHumanInput');
    expect(missing.risk.reasons).not.toContain('mechanicalCadence');
    expect(missing.risk.score).toBe(ANTI_CHEAT_RULES.weights.noHumanInput);
    expect(missing.antiCheat.tick(missing.now)).toEqual([]);

    const human = run(true);
    expect(human.risk.score).toBe(0);
    const legacy = run(undefined);
    expect(legacy.risk.reasons).toEqual([]);
  });

  it('通过一次验证后再触发会改用更多数字，统计里记录触发信号', () => {
    const antiCheat = new AntiCheat({ random: seededRandom(10), wallNow: () => 8_900_000 });
    antiCheat.attach(58, 558, SCRIPT, 0);
    for (let i = 0; i < 8; i++) antiCheat.observe(58, { t: 'moveTo', x: i, z: 0 }, 1000 + i * 1000);
    const first = antiCheat.observe(58, { t: 'moveTo', x: 9, z: 0 }, 20_500);
    if (first.action !== 'verify') throw new Error('应当要求验证');
    expect(first.msg.items).toHaveLength(ANTI_CHEAT_RULES.challengeItems);
    const answeredAt = 21_000;
    expect(antiCheat.reply(58, { id: first.msg.id, picks: expectedPicks(first.msg) }, answeredAt))
      .toEqual({ action: 'allow' });
    const events = antiCheat.tick(answeredAt + ANTI_CHEAT_RULES.challengeCooldownMs);
    expect(events).toHaveLength(1);
    const second = events[0]!;
    expect(second.action).toBe('verify');
    if (second.action !== 'verify') throw new Error('应当要求验证');
    expect(second.msg.items).toHaveLength(ANTI_CHEAT_RULES.challengeItemsHard);
    expect(new Set(second.msg.items.map(item => item.label)).size).toBe(ANTI_CHEAT_RULES.challengeItemsHard);
    const stats = antiCheat.statsSnapshot();
    expect(stats.triggers.nonBrowser).toBeGreaterThanOrEqual(2);
    expect(stats.triggers.silentHeartbeat).toBeGreaterThanOrEqual(2);
  });

  it('明显自动化的连接连连答对验证会按自动答题锁定', () => {
    const wall = 30_000_000;
    const fake = fakeStore();
    const antiCheat = new AntiCheat({ store: fake.store, random: seededRandom(11), wallNow: () => wall });
    antiCheat.attach(91, 991, SCRIPT, 0);
    for (let i = 0; i < 8; i++) antiCheat.observe(91, { t: 'moveTo', x: i, z: 0 }, 1000 + i * 1000);
    const first = antiCheat.observe(91, { t: 'moveTo', x: 9, z: 0 }, 20_500);
    if (first.action !== 'verify') throw new Error('应当要求验证');
    expect(antiCheat.reply(91, { id: first.msg.id, picks: expectedPicks(first.msg) }, 21_000)).toEqual({ action: 'allow' });
    expect(fake.saves.at(-1)?.record).toMatchObject({ autoPasses: 1 });
    // 自动化连接只放行一次，60 秒后立刻复查。
    const events = antiCheat.tick(21_000 + ANTI_CHEAT_RULES.automationCooldownMs);
    expect(events).toHaveLength(1);
    const second = events[0]!;
    expect(second.action).toBe('verify');
    if (second.action !== 'verify') throw new Error('应当要求验证');
    expect(antiCheat.reply(91, { id: second.msg.id, picks: expectedPicks(second.msg) }, 82_000))
      .toMatchObject({ action: 'kick', code: CLOSE_ANTI_CHEAT });
    expect(antiCheat.isLocked(91)).toBe(true);
    expect(antiCheat.lockRemainingMs(91)).toBe(ANTI_CHEAT_RULES.lockMs[0]);
    expect(antiCheat.statsSnapshot()).toMatchObject({ passed: 1, failed: 1 });
  });

  it('重启后从持久记录恢复自动答题次数，再次答对仍按自动答题锁定', async () => {
    const wall = 31_000_000;
    const fake = fakeStore({
      strikes: 0, lastStrikeEpoch: 0, lockedUntilEpoch: 0, autoPasses: 1, lastAutoPassEpoch: wall - 1000,
    });
    const antiCheat = new AntiCheat({ store: fake.store, random: seededRandom(12), wallNow: () => wall });
    await antiCheat.ensureLoaded(92);
    antiCheat.attach(92, 992, SCRIPT, 0);
    for (let i = 0; i < 8; i++) antiCheat.observe(92, { t: 'moveTo', x: i, z: 0 }, 1000 + i * 1000);
    const outcome = antiCheat.observe(92, { t: 'moveTo', x: 9, z: 0 }, 20_500);
    if (outcome.action !== 'verify') throw new Error('应当要求验证');
    expect(outcome.msg.items).toHaveLength(ANTI_CHEAT_RULES.challengeItemsHard);
    expect(antiCheat.reply(92, { id: outcome.msg.id, picks: expectedPicks(outcome.msg) }, 21_000))
      .toMatchObject({ action: 'kick', code: CLOSE_ANTI_CHEAT });
    expect(antiCheat.lockRemainingMs(92)).toBe(ANTI_CHEAT_RULES.lockMs[0]);
  });

  it('同一非回环 IP 多开仅记低权重信号，回环地址不计', () => {
    const antiCheat = new AntiCheat({ random: seededRandom(), wallNow: () => 9_000_000 });
    for (let account = 10; account < 15; account++) {
      antiCheat.attach(account, 1000 + account, { browser: true, ip: '192.0.2.30' }, 0);
      antiCheat.observe(account, { t: 'ping', c: 0 }, 0);
    }
    const sharedIp = antiCheat.risk(10, 1000);
    expect(sharedIp.reasons).toEqual(['multiAccount']);
    expect(sharedIp.score).toBe(ANTI_CHEAT_RULES.weights.multiAccount);
    expect(antiCheat.tick(1000)).toEqual([]);
    for (let account = 20; account < 26; account++) {
      antiCheat.attach(account, 2000 + account, { browser: true, ip: '127.0.0.1' }, 0);
      antiCheat.observe(account, { t: 'ping', c: 0 }, 0);
    }
    expect(antiCheat.risk(20, 1000).reasons).toEqual([]);
  });

  it('重连会补发未完成的验证，验证途中离场按失败处理', () => {
    const antiCheat = new AntiCheat({ random: seededRandom(3), wallNow: () => 10_000_000 });
    antiCheat.attach(6, 606, SCRIPT, 0);
    for (let i = 0; i < 8; i++) antiCheat.observe(6, { t: 'moveTo', x: i, z: 0 }, 1000 + i * 1000);
    const outcome = antiCheat.observe(6, { t: 'moveTo', x: 9, z: 0 }, 20_500);
    expect(outcome.action).toBe('verify');
    if (outcome.action !== 'verify') throw new Error('应当要求验证');
    const resent = antiCheat.resume(6, 606, SCRIPT, 22_000);
    expect(resent).toEqual(outcome.msg);
    antiCheat.detach(6, 23_000, true);
    expect(antiCheat.isLocked(6)).toBe(true);
    expect(antiCheat.lockRemainingMs(6)).toBe(ANTI_CHEAT_RULES.lockMs[0]);
  });

  it('关服清理时离场不惩罚，并清除会话', () => {
    const antiCheat = new AntiCheat({ random: seededRandom(4), wallNow: () => 11_000_000 });
    antiCheat.attach(7, 707, SCRIPT, 0);
    for (let i = 0; i < 8; i++) antiCheat.observe(7, { t: 'moveTo', x: i, z: 0 }, 1000 + i * 1000);
    expect(antiCheat.observe(7, { t: 'moveTo', x: 9, z: 0 }, 20_500).action).toBe('verify');
    antiCheat.detach(7, 21_000, false);
    expect(antiCheat.isLocked(7)).toBe(false);
    expect(antiCheat.statsSnapshot().sessions).toBe(0);
  });

  it('从持久存储恢复锁定次数，过期记录不会一直锁人', async () => {
    const wall = 12_000_000;
    const old = fakeStore({ strikes: 2, lastStrikeEpoch: wall - 1000, lockedUntilEpoch: wall + 60_000 });
    const antiCheat = new AntiCheat({ store: old.store, random: seededRandom(), wallNow: () => wall });
    await antiCheat.ensureLoaded(8);
    expect(antiCheat.isLocked(8)).toBe(true);
    expect(antiCheat.lockRemainingMs(8)).toBe(60_000);

    const stale = fakeStore({
      strikes: 3, lastStrikeEpoch: wall - ANTI_CHEAT_RULES.strikeResetMs - 1, lockedUntilEpoch: wall - 1,
    });
    const staleGuard = new AntiCheat({ store: stale.store, random: seededRandom(5), wallNow: () => wall });
    await staleGuard.ensureLoaded(9);
    expect(staleGuard.isLocked(9)).toBe(false);
    staleGuard.attach(9, 909, SCRIPT, 0);
    for (let i = 0; i < 8; i++) staleGuard.observe(9, { t: 'moveTo', x: i, z: 0 }, 1000 + i * 1000);
    const outcome = staleGuard.observe(9, { t: 'moveTo', x: 9, z: 0 }, 20_500);
    expect(outcome.action).toBe('verify');
    if (outcome.action !== 'verify') throw new Error('应当要求验证');
    staleGuard.reply(9, { id: outcome.msg.id, picks: [0] }, 21_000);
    expect(staleGuard.lockRemainingMs(9)).toBe(ANTI_CHEAT_RULES.lockMs[0]);
  });

  it('管理员删除持久记录后，下次入场重新同步即可解除锁定', async () => {
    let wall = 20_000_000;
    const fake = fakeStore({ strikes: 2, lastStrikeEpoch: wall, lockedUntilEpoch: wall + 600_000 });
    const antiCheat = new AntiCheat({ store: fake.store, random: seededRandom(), wallNow: () => wall });
    await antiCheat.ensureLoaded(90);
    expect(antiCheat.isLocked(90)).toBe(true);
    fake.set(null);
    await antiCheat.ensureLoaded(90);
    expect(antiCheat.isLocked(90)).toBe(true);
    wall += 5001;
    await antiCheat.ensureLoaded(90);
    expect(antiCheat.isLocked(90)).toBe(false);
    expect(antiCheat.lockRemainingMs(90)).toBe(0);
  });

  it('关闭反脚本开关后所有观察与处置都不生效', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const antiCheat = new AntiCheat({ enabled: false, random: seededRandom(), wallNow: () => 13_000_000 });
      antiCheat.attach(1, 101, SCRIPT, 0);
      for (let i = 0; i < 12; i++) {
        expect(antiCheat.observe(1, { t: 'moveTo', x: i, z: 0 }, 20_000 + i).action).toBe('allow');
      }
      expect(antiCheat.tick(100_000)).toEqual([]);
      expect(antiCheat.isLocked(1)).toBe(false);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});