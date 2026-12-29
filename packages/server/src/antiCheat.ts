import { CLOSE_ANTI_CHEAT, HUMAN_INPUT_WINDOW_MS, HUMAN_VERIFY_TIMEOUT_MS } from '@mmo/shared';
import type { VerifyMessage } from '@mmo/shared';

/** 握手阶段能看到的客户端特征。浏览器客户端由 Origin、UA 和 Accept-Language 三者共同确认。 */
export interface TransportInfo {
  browser: boolean;
  /** 已去掉 IPv6 映射前缀的客户端地址，只用于同 IP 多开统计。 */
  ip?: string;
}

export interface TransportRequest {
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

export function readTransport(req: TransportRequest): TransportInfo {
  const read = (name: string): string => {
    const value = req.headers[name];
    return Array.isArray(value) ? value[0] ?? '' : value ?? '';
  };
  const origin = read('origin');
  const userAgent = read('user-agent');
  const languages = read('accept-language');
  // 浏览器（包括安卓 APP 的 WebView）握手都会带 Origin、Mozilla UA 和语言列表；
  // Node ws / Python 等脚本客户端默认只发 WebSocket 必需的头。
  const browser = origin.trim().length > 0 && /Mozilla\/5\.0/.test(userAgent) && languages.trim().length > 0;
  const forwarded = read('x-forwarded-for').split(',')[0]?.trim();
  const ip = (forwarded || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  return { browser, ...(ip ? { ip } : {}) };
}

export const ANTI_CHEAT_RULES = {
  /** 各项可疑信号的权重，合计达到阈值就发起人机验证。 */
  weights: {
    nonBrowser: 25,
    silentHeartbeat: 30,
    pingClock: 20,
    mechanicalCadence: 25,
    timerCadence: 15,
    routeLoop: 20,
    relentless: 20,
    relentlessLong: 35,
    multiAccount: 15,
    webdriver: 40,
    noHumanInput: 30,
  },
  challengeThreshold: 50,
  /** 进入世界后这么久仍没有任何 ping，且已有游戏操作，视为缺少客户端心跳。 */
  heartbeatGraceMs: 20_000,
  heartbeatMinIntents: 8,
  /** 两次游戏操作之间超过这么久就算休息，连续活跃重新计时。 */
  activeGapMs: 60_000,
  relentlessTier1Ms: 45 * 60_000,
  relentlessTier2Ms: 120 * 60_000,
  /** 决策类消息（不含移动和攻击续报）的节奏统计。 */
  cadenceSamples: 24,
  cadenceMinSpanMs: 30_000,
  cadenceMaxCv: 0.15,
  cadenceGridMs: 50,
  cadenceGridToleranceMs: 6,
  cadenceGridRatio: 0.8,
  /** 重复路线：最近这么多个 moveTo 落点里，同一组三个格子重复达到次数。 */
  loopWindow: 48,
  loopTriples: 5,
  /** 同一非回环 IP 同时在线这么多账号时记一笔多开。 */
  multiAccountThreshold: 5,
  challengeItems: 4,
  /** 已有失败前科或本轮已通过一次验证后，改用更多数字阻止自动答题。 */
  challengeItemsHard: 5,
  /** 最近这么久没有可信输入，却仍在持续高频操作，才记“没有真人输入”。 */
  noHumanMinIntents: 30,
  noHumanActiveMs: 20_000,
  challengeTimeoutMs: HUMAN_VERIFY_TIMEOUT_MS,
  /** 通过验证后的冷静期，避免同一批信号反复弹验证。 */
  challengeCooldownMs: 5 * 60_000,
  /** 非浏览器 / 自动化浏览器通过验证后的较短复查间隔。 */
  automationCooldownMs: 60_000,
  /** 明显不是真实客户端却答对验证时只放行一次；再次答对按自动答题处理并锁定。 */
  automationPassLimit: 1,
  /** 自动答题的放行计数超过这么久没有新增就清零。 */
  automationResetMs: 24 * 60 * 60_000,
  /** 连续失败依次锁定 30 分钟、24 小时、7 天。 */
  lockMs: [30 * 60_000, 24 * 60 * 60_000, 7 * 24 * 60 * 60_000] as const,
  /** 上一次失败超过这么久，之前的次数不再累计。 */
  strikeResetMs: 7 * 24 * 60 * 60_000,
} as const;

export interface StoredAccount {
  strikes: number;
  lastStrikeEpoch: number;
  lockedUntilEpoch: number;
  /** 明显自动化客户端通过验证的次数，用于拦截能自动答题的脚本。 */
  autoPasses?: number;
  lastAutoPassEpoch?: number;
}

export interface AntiCheatStore {
  load(accountId: number): Promise<StoredAccount | null>;
  save(accountId: number, record: StoredAccount): Promise<void>;
}

export interface AntiCheatOptions {
  store?: AntiCheatStore;
  random?: () => number;
  /** 锁定和失败次数使用真实时间，进程重启后仍可比较。 */
  wallNow?: () => number;
  /** 压测服可关闭整套反脚本逻辑。 */
  enabled?: boolean;
}

export type AntiCheatOutcome =
  | { action: 'allow' }
  | { action: 'block' }
  | { action: 'verify'; msg: VerifyMessage }
  | { action: 'kick'; code: number; reason: string };

export type AntiCheatEvent =
  | { accountId: number; action: 'verify'; msg: VerifyMessage }
  | { accountId: number; action: 'kick'; code: number; reason: string };

export interface AntiCheatRisk {
  score: number;
  reasons: string[];
}

/** 只需要消息类型、ping 的客户端时间与自动化标记，以及 moveTo 的落点。 */
export interface ObservedIntent {
  t: string;
  c?: number;
  webdriver?: boolean;
  human?: boolean;
  x?: number;
  z?: number;
}

interface PendingChallenge {
  id: number;
  prompt: 'asc' | 'desc';
  items: { id: number; label: string }[];
  expected: number[];
  issuedAt: number;
  expiresAt: number;
}

interface Session {
  accountId: number;
  characterId: number;
  transport: TransportInfo;
  startedAt: number;
  lastIntentAt: number;
  activeSince: number;
  intents: number;
  decisionTimes: number[];
  moveCells: number[];
  pingCount: number;
  lastPingClock: number | null;
  pingClockBad: boolean;
  /** 浏览器心跳里自报 navigator.webdriver，只可能由自动化浏览器打开。 */
  webdriver: boolean;
  /** 客户端是否在新版 ping 中上报了可信输入；旧客户端不上报时不参与判断。 */
  humanReported: boolean;
  lastHumanAt: number;
  /** 本轮会话已通过验证的次数，通过越多后续验证越难。 */
  passes: number;
  mechanical: boolean;
  grid: boolean;
  loop: boolean;
  challenge?: PendingChallenge;
  nextChallengeAt: number;
}

interface Account {
  accountId: number;
  strikes: number;
  lastStrikeEpoch: number;
  lockedUntilEpoch: number;
  autoPasses: number;
  lastAutoPassEpoch: number;
  loadedOnce: boolean;
  /** 上次成功从 Redis 同步的时间，过期后入场时再读一次，管理员删键解封无需重启。 */
  loadedAt: number;
  loading?: Promise<void>;
}

const ACCOUNT_REFRESH_MS = 5000;

const ALLOW: AntiCheatOutcome = { action: 'allow' };
const BLOCK: AntiCheatOutcome = { action: 'block' };
const KICK: AntiCheatOutcome = { action: 'kick', code: CLOSE_ANTI_CHEAT, reason: 'anti-cheat' };

/**
 * 服务端行为反脚本：观察客户端的握手、心跳、操作节奏、重复路线和连续在线时长，
 * 累计可疑信号后要求玩家完成一次人机验证。真实浏览器客户端带有浏览器握手特征并每秒 ping，
 * 正常游玩不会触发验证；脚本客户端会在限时内被拦下并临时锁定。
 */
export class AntiCheat {
  private readonly store: AntiCheatStore | undefined;
  private readonly random: () => number;
  private readonly wallNow: () => number;
  private readonly enabled: boolean;
  private readonly sessions = new Map<number, Session>();
  private readonly accounts = new Map<number, Account>();
  private readonly ips = new Map<string, Set<number>>();
  private nextChallengeId = 0;
  private lastPruneAt = 0;
  private readonly counters = { challenges: 0, passed: 0, failed: 0, triggers: {} as Record<string, number> };

  constructor(options: AntiCheatOptions = {}) {
    this.store = options.store;
    this.random = options.random ?? Math.random;
    this.wallNow = options.wallNow ?? Date.now;
    this.enabled = options.enabled ?? true;
  }

  /** 新入场或重新进入世界时登记本次会话；同一账号重连沿用原会话和待答验证。 */
  attach(accountId: number, characterId: number, transport: TransportInfo, now: number): void {
    if (!this.enabled) return;
    const existing = this.sessions.get(accountId);
    if (existing) {
      this.updateTransport(existing, transport);
      return;
    }
    const session: Session = {
      accountId, characterId, transport,
      startedAt: now, lastIntentAt: now, activeSince: now,
      intents: 0, decisionTimes: [], moveCells: [],
      pingCount: 0, lastPingClock: null, pingClockBad: false, webdriver: false,
      humanReported: false, lastHumanAt: 0, passes: 0,
      mechanical: false, grid: false, loop: false,
      nextChallengeAt: 0,
    };
    this.sessions.set(accountId, session);
    this.addIp(session);
  }

  /** 同一角色换连接继续时调用。有未过期验证时返回，供新连接补发。 */
  resume(accountId: number, characterId: number, transport: TransportInfo, now: number): VerifyMessage | undefined {
    if (!this.enabled) return undefined;
    let session = this.sessions.get(accountId);
    if (session) {
      this.updateTransport(session, transport);
      // 新页面或新连接会从自己的 performance.now() 重新开始计时，不能和旧连接的 ping 时间比较。
      session.pingCount = 0;
      session.lastPingClock = null;
      session.pingClockBad = false;
    } else {
      this.attach(accountId, characterId, transport, now);
      session = this.sessions.get(accountId);
    }
    const pending = session?.challenge;
    return pending && now < pending.expiresAt ? this.challengeMessage(pending) : undefined;
  }

  /** 角色真正离开世界。验证中途断线按逃避处理；关服清理时传 penalize=false。 */
  detach(accountId: number, now: number, penalize = true): void {
    if (!this.enabled) return;
    const session = this.sessions.get(accountId);
    if (!session) return;
    if (session.challenge && penalize) this.fail(session, now, 'disconnected');
    this.removeIp(session);
    this.sessions.delete(accountId);
    const account = this.accounts.get(accountId);
    if (account && account.loadedOnce && !account.loading && account.strikes === 0 &&
      account.lockedUntilEpoch <= this.wallNow()) this.accounts.delete(accountId);
  }

  /** 从持久存储恢复失败次数和锁定截止时间。入场前调用，每隔几秒可重新同步以支持管理员解封。 */
  async ensureLoaded(accountId: number): Promise<void> {
    if (!this.enabled || !this.store) return;
    const account = this.account(accountId);
    const now = this.wallNow();
    if (account.loadedOnce && now - account.loadedAt < ACCOUNT_REFRESH_MS) return;
    if (!account.loading) {
      const store = this.store;
      account.loading = store.load(accountId).then(record => {
        if (!record || !Number.isFinite(record.strikes)) {
          account.strikes = 0;
          account.lastStrikeEpoch = 0;
          account.lockedUntilEpoch = 0;
          account.autoPasses = 0;
          account.lastAutoPassEpoch = 0;
        } else {
          const current = this.wallNow();
          const lockedUntil = Number.isFinite(record.lockedUntilEpoch) ? record.lockedUntilEpoch : 0;
          const lastStrike = Number.isFinite(record.lastStrikeEpoch) ? record.lastStrikeEpoch : 0;
          const stale = lastStrike > 0 && current - lastStrike > ANTI_CHEAT_RULES.strikeResetMs;
          if (stale) {
            account.strikes = 0;
            account.lastStrikeEpoch = 0;
            account.lockedUntilEpoch = 0;
          } else {
            account.strikes = Math.max(0, Math.floor(record.strikes));
            account.lastStrikeEpoch = lastStrike;
            account.lockedUntilEpoch = lockedUntil;
          }
          const lastAutoPass = Number.isFinite(record.lastAutoPassEpoch) ? record.lastAutoPassEpoch! : 0;
          if (lastAutoPass > 0 && current - lastAutoPass <= ANTI_CHEAT_RULES.automationResetMs) {
            account.autoPasses = Number.isFinite(record.autoPasses) ? Math.max(0, Math.floor(record.autoPasses!)) : 0;
            account.lastAutoPassEpoch = lastAutoPass;
          } else {
            account.autoPasses = 0;
            account.lastAutoPassEpoch = 0;
          }
        }
        account.loadedAt = this.wallNow();
      }).catch(err => {
        console.error(`[anti-cheat] 读取账号防护记录失败：${err instanceof Error ? err.message : String(err)}`);
      }).finally(() => {
        account.loadedOnce = true;
        account.loading = undefined;
      });
    }
    await account.loading;
  }

  isLocked(accountId: number): boolean {
    return this.enabled && this.lockRemainingMs(accountId) > 0;
  }

  lockRemainingMs(accountId: number): number {
    const until = this.accounts.get(accountId)?.lockedUntilEpoch ?? 0;
    return Math.max(0, until - this.wallNow());
  }

  /** 每条客户端消息都会经过这里。返回 block 时上层丢弃这条消息。 */
  observe(accountId: number, msg: ObservedIntent, now: number): AntiCheatOutcome {
    if (!this.enabled) return ALLOW;
    const session = this.sessions.get(accountId);
    if (!session) return ALLOW;
    if (msg.t === 'ping') {
      session.pingCount++;
      if (msg.webdriver === true) session.webdriver = true;
      if (typeof msg.human === 'boolean') {
        session.humanReported = true;
        if (msg.human) session.lastHumanAt = now;
      }
      if (typeof msg.c === 'number') {
        if (session.lastPingClock !== null && msg.c <= session.lastPingClock) session.pingClockBad = true;
        session.lastPingClock = msg.c;
      }
      if (session.challenge && now >= session.challenge.expiresAt) {
        this.fail(session, now, 'timeout');
        return KICK;
      }
      return ALLOW;
    }
    if (session.challenge) {
      if (now >= session.challenge.expiresAt) {
        this.fail(session, now, 'timeout');
        return KICK;
      }
      return BLOCK;
    }
    this.recordIntent(session, msg, now);
    const verify = this.consider(session, now);
    return verify ? { action: 'verify', msg: verify } : ALLOW;
  }

  /** 处理 verifyReply。验证通过返回 allow；答错或过期返回 kick。没有待答验证时忽略。 */
  reply(accountId: number, msg: { id: number; picks: number[] }, now: number): AntiCheatOutcome {
    if (!this.enabled) return ALLOW;
    const session = this.sessions.get(accountId);
    const pending = session?.challenge;
    if (!session || !pending) return ALLOW;
    if (msg.id !== pending.id) {
      this.fail(session, now, 'wrong_challenge');
      return KICK;
    }
    if (now >= pending.expiresAt) {
      this.fail(session, now, 'timeout');
      return KICK;
    }
    if (msg.picks.length !== pending.expected.length || msg.picks.some((pick, index) => pick !== pending.expected[index])) {
      this.fail(session, now, 'wrong_answer');
      return KICK;
    }
    const automation = this.persistentAutomation(session);
    if (automation) {
      const account = this.account(accountId);
      const epoch = this.wallNow();
      if (!account.lastAutoPassEpoch || epoch - account.lastAutoPassEpoch > ANTI_CHEAT_RULES.automationResetMs) account.autoPasses = 0;
      account.autoPasses++;
      account.lastAutoPassEpoch = epoch;
      if (account.autoPasses > ANTI_CHEAT_RULES.automationPassLimit) {
        this.fail(session, now, 'automated_verification');
        return KICK;
      }
      this.persist(account);
    }
    session.challenge = undefined;
    session.nextChallengeAt = now + (automation ? ANTI_CHEAT_RULES.automationCooldownMs : ANTI_CHEAT_RULES.challengeCooldownMs);
    session.decisionTimes.length = 0;
    session.moveCells.length = 0;
    session.mechanical = false;
    session.grid = false;
    session.loop = false;
    session.pingClockBad = false;
    session.lastPingClock = null;
    session.passes++;
    session.activeSince = now;
    session.lastIntentAt = now;
    this.counters.passed++;
    return ALLOW;
  }

  /** 每秒调用：处理验证超时，也为持续累积的信号发起新的验证。 */
  tick(now: number): AntiCheatEvent[] {
    if (!this.enabled) return [];
    this.pruneAccounts(now);
    const events: AntiCheatEvent[] = [];
    for (const [accountId, session] of this.sessions) {
      if (session.challenge) {
        if (now >= session.challenge.expiresAt) {
          this.fail(session, now, 'timeout');
          events.push({ accountId, action: 'kick', code: CLOSE_ANTI_CHEAT, reason: 'verification timeout' });
        }
        continue;
      }
      const verify = this.consider(session, now);
      if (verify) events.push({ accountId, action: 'verify', msg: verify });
    }
    return events;
  }

  risk(accountId: number, now: number): AntiCheatRisk {
    const session = this.sessions.get(accountId);
    return session ? this.riskFor(session, now) : { score: 0, reasons: [] };
  }

  /** 本地预览或诊断用：不检查风险分，直接给已有会话发起一次验证；已有待答验证时返回 undefined。 */
  forceChallenge(accountId: number, now: number): VerifyMessage | undefined {
    if (!this.enabled) return undefined;
    const session = this.sessions.get(accountId);
    if (!session || session.challenge) return undefined;
    this.counters.challenges++;
    const pending = this.createChallenge(session, now);
    session.challenge = pending;
    return this.challengeMessage(pending);
  }

  statsSnapshot(): { sessions: number; challenges: number; passed: number; failed: number; locked: number; ips: number;
    triggers: Record<string, number> } {
    let locked = 0;
    const now = this.wallNow();
    for (const account of this.accounts.values()) {
      if (account.lockedUntilEpoch > now) locked++;
    }
    return {
      sessions: this.sessions.size,
      challenges: this.counters.challenges,
      passed: this.counters.passed,
      failed: this.counters.failed,
      triggers: { ...this.counters.triggers },
      locked,
      ips: this.ips.size,
    };
  }

  /** 清理离线超过重置期且未锁定的账号缓存，避免长期运行时不断累积。 */
  private pruneAccounts(now: number): void {
    if (now - this.lastPruneAt < 60_000) return;
    this.lastPruneAt = now;
    const wall = this.wallNow();
    for (const [accountId, account] of this.accounts) {
      if (this.sessions.has(accountId) || account.loading) continue;
      if (account.lockedUntilEpoch > wall) continue;
      if (!account.lastStrikeEpoch || wall - account.lastStrikeEpoch > ANTI_CHEAT_RULES.strikeResetMs) {
        this.accounts.delete(accountId);
      }
    }
  }

  private recordIntent(session: Session, msg: ObservedIntent, now: number): void {
    const type = msg.t;
    if (type === 'syncReady' || type === 'join' || type === 'verifyReply' || type === 'chooseCharacter' || type === 'confirmProfession') return;
    if (now - session.lastIntentAt > ANTI_CHEAT_RULES.activeGapMs) session.activeSince = now;
    session.lastIntentAt = now;
    session.intents++;
    if (type === 'moveTo') {
      // 移动落点只用于找重复路线，不参与操作节奏统计。
      if (typeof msg.x === 'number' && Number.isFinite(msg.x) && typeof msg.z === 'number' && Number.isFinite(msg.z)) {
        const cell = (Math.round(msg.z) + 2048) * 4096 + (Math.round(msg.x) + 2048);
        session.moveCells.push(cell);
        if (session.moveCells.length > ANTI_CHEAT_RULES.loopWindow) session.moveCells.shift();
        this.updateLoop(session);
      }
      return;
    }
    if (type === 'attack') return; // 按住普攻的 500ms 续报是正常客户端行为。
    session.decisionTimes.push(now);
    if (session.decisionTimes.length > ANTI_CHEAT_RULES.cadenceSamples + 1) session.decisionTimes.shift();
    this.updateCadence(session);
  }

  private updateCadence(session: Session): void {
    const times = session.decisionTimes;
    const samples = ANTI_CHEAT_RULES.cadenceSamples;
    if (times.length < samples + 1) {
      session.mechanical = false;
      session.grid = false;
      return;
    }
    const intervals: number[] = [];
    let sum = 0;
    for (let i = times.length - samples; i < times.length; i++) {
      const gap = times[i]! - times[i - 1]!;
      intervals.push(gap);
      sum += gap;
    }
    const mean = sum / samples;
    const span = times[times.length - 1]! - times[times.length - samples - 1]!;
    if (mean < 40 || mean > 15_000 || span < ANTI_CHEAT_RULES.cadenceMinSpanMs) {
      session.mechanical = false;
      session.grid = false;
      return;
    }
    const variance = intervals.reduce((total, gap) => total + (gap - mean) ** 2, 0) / samples;
    session.mechanical = Math.sqrt(variance) / mean < ANTI_CHEAT_RULES.cadenceMaxCv;
    let onGrid = 0;
    for (const gap of intervals) {
      const remainder = gap % ANTI_CHEAT_RULES.cadenceGridMs;
      if (remainder <= ANTI_CHEAT_RULES.cadenceGridToleranceMs ||
        remainder >= ANTI_CHEAT_RULES.cadenceGridMs - ANTI_CHEAT_RULES.cadenceGridToleranceMs) onGrid++;
    }
    session.grid = onGrid / samples >= ANTI_CHEAT_RULES.cadenceGridRatio;
  }

  private updateLoop(session: Session): void {
    const cells = session.moveCells;
    if (cells.length < 12) {
      session.loop = false;
      return;
    }
    const counts = new Map<string, number>();
    for (let i = 0; i + 2 < cells.length; i++) {
      const a = cells[i]!, b = cells[i + 1]!, c = cells[i + 2]!;
      if (a === b && b === c) continue; // 原地重复停步不当作路线循环
      const key = `${a},${b},${c}`;
      const count = (counts.get(key) ?? 0) + 1;
      if (count >= ANTI_CHEAT_RULES.loopTriples) {
        session.loop = true;
        return;
      }
      counts.set(key, count);
    }
    session.loop = false;
  }

  private consider(session: Session, now: number): VerifyMessage | undefined {
    if (session.challenge || now < session.nextChallengeAt) return undefined;
    const risk = this.riskFor(session, now);
    if (risk.score < ANTI_CHEAT_RULES.challengeThreshold) return undefined;
    this.counters.challenges++;
    for (const reason of risk.reasons) this.counters.triggers[reason] = (this.counters.triggers[reason] ?? 0) + 1;
    const pending = this.createChallenge(session, now);
    session.challenge = pending;
    return this.challengeMessage(pending);
  }

  private createChallenge(session: Session, now: number): PendingChallenge {
    const account = this.account(session.accountId);
    const hard = session.passes > 0 || account.strikes > 0 || account.autoPasses > 0;
    const count = hard ? ANTI_CHEAT_RULES.challengeItemsHard : ANTI_CHEAT_RULES.challengeItems;
    const values: number[] = [];
    while (values.length < count) {
      const value = 10 + Math.floor(this.nextRandom() * 89);
      if (!values.includes(value)) values.push(value);
    }
    const entries = values.map((value, index) => ({ id: index + 1, value }));
    for (let i = entries.length - 1; i > 0; i--) {
      const j = Math.floor(this.nextRandom() * (i + 1));
      const swapped = entries[i]!;
      entries[i] = entries[j]!;
      entries[j] = swapped;
    }
    const prompt: 'asc' | 'desc' = this.nextRandom() < 0.5 ? 'asc' : 'desc';
    const expected = [...entries].sort((a, b) => prompt === 'asc' ? a.value - b.value : b.value - a.value).map(entry => entry.id);
    return {
      id: ++this.nextChallengeId,
      prompt,
      items: entries.map(entry => ({ id: entry.id, label: String(entry.value) })),
      expected,
      issuedAt: now,
      expiresAt: now + ANTI_CHEAT_RULES.challengeTimeoutMs,
    };
  }

  private challengeMessage(pending: PendingChallenge): VerifyMessage {
    return { t: 'verify', id: pending.id, prompt: pending.prompt, items: pending.items };
  }

  private riskFor(session: Session, now: number): AntiCheatRisk {
    const weights = ANTI_CHEAT_RULES.weights;
    const reasons: string[] = [];
    let score = 0;
    const add = (reason: string, weight: number): void => {
      reasons.push(reason);
      score += weight;
    };
    if (!session.transport.browser) add('nonBrowser', weights.nonBrowser);
    if (this.silentHeartbeat(session, now)) add('silentHeartbeat', weights.silentHeartbeat);
    if (session.pingClockBad) add('pingClock', weights.pingClock);
    if (session.webdriver) add('webdriver', weights.webdriver);
    if (this.noHumanInput(session, now)) add('noHumanInput', weights.noHumanInput);
    if (session.mechanical) add('mechanicalCadence', weights.mechanicalCadence);
    if (session.grid) add('timerCadence', weights.timerCadence);
    if (session.loop) add('routeLoop', weights.routeLoop);
    const tier = this.activityTier(session, now);
    if (tier >= 2) add('relentlessLong', weights.relentlessLong);
    else if (tier === 1) add('relentless', weights.relentless);
    if (this.multiAccount(session)) add('multiAccount', weights.multiAccount);
    return { score, reasons };
  }

  private silentHeartbeat(session: Session, now: number): boolean {
    return session.pingCount === 0 && now - session.startedAt >= ANTI_CHEAT_RULES.heartbeatGraceMs &&
      session.intents >= ANTI_CHEAT_RULES.heartbeatMinIntents;
  }

  private noHumanInput(session: Session, now: number): boolean {
    return session.humanReported && session.intents >= ANTI_CHEAT_RULES.noHumanMinIntents &&
      now - session.lastIntentAt <= ANTI_CHEAT_RULES.noHumanActiveMs &&
      now - Math.max(session.lastHumanAt, session.startedAt) >= HUMAN_INPUT_WINDOW_MS;
  }

  /**
   * 明显不是正常客户端却答对了验证：自动化浏览器，或没有持续客户端心跳的非浏览器连接。
   * 这类连接能答对多半是脚本自动解题，只放行一次，短时间内再答对就按自动答题锁定。
   */
  private persistentAutomation(session: Session): boolean {
    if (session.webdriver) return true;
    return !session.transport.browser && session.pingCount < 5;
  }

  private activityTier(session: Session, now: number): 0 | 1 | 2 {
    if (now - session.lastIntentAt > ANTI_CHEAT_RULES.activeGapMs) return 0;
    const active = now - session.activeSince;
    return active >= ANTI_CHEAT_RULES.relentlessTier2Ms ? 2 : active >= ANTI_CHEAT_RULES.relentlessTier1Ms ? 1 : 0;
  }

  private multiAccount(session: Session): boolean {
    const ip = session.transport.ip;
    if (!ip || ip === '127.0.0.1' || ip === '::1') return false;
    return (this.ips.get(ip)?.size ?? 0) >= ANTI_CHEAT_RULES.multiAccountThreshold;
  }

  private fail(session: Session, now: number, reason: string): void {
    const account = this.account(session.accountId);
    const epoch = this.wallNow();
    if (!account.lastStrikeEpoch || epoch - account.lastStrikeEpoch > ANTI_CHEAT_RULES.strikeResetMs) account.strikes = 1;
    else account.strikes++;
    account.lastStrikeEpoch = epoch;
    const lockMs = ANTI_CHEAT_RULES.lockMs[Math.min(account.strikes - 1, ANTI_CHEAT_RULES.lockMs.length - 1)]!;
    account.lockedUntilEpoch = Math.max(account.lockedUntilEpoch, epoch + lockMs);
    session.challenge = undefined;
    // 断开前不再重复发起验证，避免同一秒内连续失败把前科叠加到更高档。
    session.nextChallengeAt = now + lockMs;
    this.counters.failed++;
    const risk = this.riskFor(session, now);
    console.warn(
      `[anti-cheat] 账号 ${session.accountId} 角色 ${session.characterId} 未通过安全验证（${reason}），` +
      `第 ${account.strikes} 次，锁定 ${Math.ceil(lockMs / 60_000)} 分钟；信号：${risk.reasons.join(',') || '无'}`,
    );
    this.persist(account);
  }

  private persist(account: Account): void {
    const store = this.store;
    if (!store) return;
    const record: StoredAccount = {
      strikes: account.strikes,
      lastStrikeEpoch: account.lastStrikeEpoch,
      lockedUntilEpoch: account.lockedUntilEpoch,
      ...(account.autoPasses > 0 ? { autoPasses: account.autoPasses, lastAutoPassEpoch: account.lastAutoPassEpoch } : {}),
    };
    void store.save(account.accountId, record).catch(err => {
      console.error(`[anti-cheat] 保存账号防护记录失败：${err instanceof Error ? err.message : String(err)}`);
    });
  }

  private account(accountId: number): Account {
    let account = this.accounts.get(accountId);
    if (!account) {
      account = { accountId, strikes: 0, lastStrikeEpoch: 0, lockedUntilEpoch: 0, autoPasses: 0, lastAutoPassEpoch: 0, loadedOnce: false, loadedAt: 0 };
      this.accounts.set(accountId, account);
    }
    return account;
  }

  private updateTransport(session: Session, transport: TransportInfo): void {
    if (session.transport.ip !== transport.ip) {
      this.removeIp(session);
      session.transport = transport;
      this.addIp(session);
    } else session.transport = transport;
  }

  private addIp(session: Session): void {
    const ip = session.transport.ip;
    if (!ip) return;
    let set = this.ips.get(ip);
    if (!set) {
      set = new Set();
      this.ips.set(ip, set);
    }
    set.add(session.accountId);
  }

  private removeIp(session: Session): void {
    const ip = session.transport.ip;
    if (!ip) return;
    const set = this.ips.get(ip);
    if (!set) return;
    set.delete(session.accountId);
    if (!set.size) this.ips.delete(ip);
  }

  private nextRandom(): number {
    const value = this.random();
    if (!Number.isFinite(value)) return 0;
    return Math.min(0.999999999, Math.max(0, value));
  }
}