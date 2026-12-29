import {
  ALLIANCE_APPLY_NOTE_MAX, ALLIANCE_BOSS_BASE_HP, ALLIANCE_BOSS_CLEAR_REP, ALLIANCE_BOSS_CLEAR_XP, ALLIANCE_BOSS_HP_PER_MEMBER,
  ALLIANCE_BOSS_LEVEL, ALLIANCE_BOSS_RANK_REP, ALLIANCE_BOSS_REPORT_LIMIT, ALLIANCE_CAP_LEVEL1, ALLIANCE_CREATE_COST,
  ALLIANCE_CREATE_LEVEL, ALLIANCE_DIVIDEND_LEVEL, ALLIANCE_DIVIDEND_MEMBER_CAP, ALLIANCE_DIVIDEND_MEMBER_DAYS,
  ALLIANCE_DONATE_DAILY_XP_CAP, ALLIANCE_JOIN_EFFECTIVE_MS, ALLIANCE_LEAGUE_DRAW_POINTS, ALLIANCE_LEAGUE_LEVEL,
  ALLIANCE_LEAGUE_LOSS_REP, ALLIANCE_LEAGUE_MIN_MEMBERS, ALLIANCE_LEAGUE_SEASON_WEEKS, ALLIANCE_LEAGUE_WIN_POINTS,
  ALLIANCE_LEAGUE_WIN_REP, ALLIANCE_PENDING_LIMIT, ALLIANCE_PVP_DAILY_CAP,
  ALLIANCE_PVP_LEVEL_GAP, ALLIANCE_PVP_PAIR_COOLDOWN_MS, ALLIANCE_PVP_XP, ALLIANCE_REPUTATION_WEEKLY_CAP,
  ALLIANCE_REST_LEVEL, ALLIANCE_SHOP_LEVEL, ALLIANCE_SHOP_LIMIT, ALLIANCE_TASK_CLEAR_XP, ALLIANCE_TASK_COUNT, ALLIANCE_TASK_DEFS,
  ALLIANCE_TASK_LEVEL, ALLIANCE_TASK_REPUTATION, ALLIANCE_WAR_COST, ALLIANCE_WAR_KILL_DAILY_CAP, ALLIANCE_WAR_KILL_XP,
  ALLIANCE_WAR_MS, ALLIANCE_WAR_REPORT_LIMIT,
  BOUNTY_DURATION_MS, BOUNTY_KILL_COOLDOWN_MS, ITEMS, MAIL_DAILY_LIMIT, MAIL_DURATION_MS,
  MAIL_GOLD_FEE_PERCENT, MAIL_ITEM_FEE,
  MARKET_DURATION_MS, MARKET_FEE_PERCENT, MARKET_TAX_PERCENT,
  allianceBossToday, allianceBossWindow, allianceDayKey, allianceDonateXp, allianceLeagueWindow, allianceLevelForXp,
  allianceMemberCap, allianceSeasonIndex, allianceShopPrice, allianceWelfare, allianceWeekIndex, beijingDayStart,
  bagTotals, buyProblem, clonePlatformStack, cloneSlots, mailGoldFee, mailGoldNet,
  marketSellerIncome, marketTotalCost, platformSystemGoods, putInBag, readPlatformStack, systemBuybackPrice, takeFromBag,
  rollAllianceShop, rollAllianceTasks, validAllianceName, validAllianceTag, validPlatformPrice,
} from '@mmo/shared';
import type {
  AllianceBossView, AllianceChatView, AllianceJoinMode, AllianceLeaderboardView, AllianceLeagueMatchView,
  AllianceMemberView, AlliancePendingView, AllianceReportView, AllianceRole, AllianceShopGoodView, AllianceState,
  AllianceSummary, AllianceTaskKind, AllianceTaskView, AllianceWarView, AllianceWelfare, BagSlots, BagStack,
  BountyState, BountyView, ItemId, MailState, MailView, MarketListingView, MarketOfferView, MarketState,
  MarketThreadView, MyMarketListingView, PlatformClientMsg, PlatformErrorReason, PlatformFeature,
} from '@mmo/shared';
import type { Player } from './entity';

/** 平台变化后持久化用的可序列化快照。数据库只保存这一份 JSON。 */
export interface PlatformSnapshot {
  version: 1 | 2;
  nextIds: PlatformIds;
  alliances: StoredAlliance[];
  listings: StoredListing[];
  offers: StoredOffer[];
  bounties: StoredBounty[];
  wars: StoredWar[];
  mail?: StoredMail[];
  /** 旧版 v1 快照里的平台钱包，只在恢复时迁移为系统邮件。 */
  wallets?: [number, StoredWallet][];
  killCooldowns: [string, number][];
  leagueMatches?: StoredLeagueMatch[];
  seasonIndex?: number;
  dividendWeek?: number;
  leaguePlannedDay?: string;
}

interface PlatformIds {
  listing: number;
  offer: number;
  bounty: number;
  alliance: number;
  war: number;
  chat: number;
  mail: number;
  report: number;
  match: number;
}

interface StoredMember {
  characterId: number;
  name: string;
  level: number;
  role: AllianceRole;
  joinedAt: number;
  contributed: number;
  reputation: number;
  weekKey: string;
  weekReputation: number;
  weekContributed: number;
  dayKey: string;
  dayProgress: Record<string, number>;
  dayClaimed: string[];
  dayDonateXp: number;
  dayPvpXp: number;
  dayWarXp: number;
  shopBought: Record<string, number>;
  pairCooldown: Record<string, number>;
  bossDay: string;
  bossDamage: number;
  lastDividendWeek: number;
}

interface StoredApplication {
  characterId: number;
  name: string;
  level: number;
  note: string;
  createdAt: number;
}

interface StoredAllianceBoss {
  dayKey: string;
  maxHp: number;
  hp: number;
  damage: { characterId: number; name: string; damage: number }[];
  startedAt: number;
  endsAt: number;
  settled: boolean;
  cleared: boolean;
}

interface StoredAllianceReport {
  id: number;
  kind: 'league' | 'war' | 'boss' | 'dividend';
  title: string;
  summary: string;
  at: number;
  lines: string[];
}

interface StoredLeagueMatch {
  id: number;
  season: number;
  week: number;
  round: number;
  dayKey: string;
  aId: number;
  bId: number;
  aScore: number;
  bScore: number;
  startsAt: number;
  endsAt: number;
  status: 'scheduled' | 'live' | 'ended';
  result?: 'a' | 'b' | 'draw' | 'bye';
  aKills: Record<string, number>;
  bKills: Record<string, number>;
}

interface StoredAlliance {
  id: number;
  name: string;
  tag: string;
  motto: string;
  leaderCharId: number;
  level: number;
  xp: number;
  funds: number;
  createdAt: number;
  joinMode: AllianceJoinMode;
  members: StoredMember[];
  applications: StoredApplication[];
  chat: AllianceChatView[];
  points: number;
  seasonPoints: number;
  wins: number;
  draws: number;
  losses: number;
  boss: StoredAllianceBoss | null;
  reports: StoredAllianceReport[];
}

interface StoredListing {
  id: number;
  sellerCharId: number;
  sellerName: string;
  stack: BagStack;
  price: number;
  createdAt: number;
  expiresAt: number;
  status: 'active' | 'sold' | 'cancelled' | 'expired';
  buyerCharId?: number;
  buyerName?: string;
  soldAt?: number;
}

interface StoredOffer {
  id: number;
  listingId: number;
  buyerCharId: number;
  buyerName: string;
  by: 'buyer' | 'seller';
  price: number;
  escrow: number;
  createdAt: number;
  status: 'open' | 'accepted' | 'declined' | 'countered';
}

interface StoredBounty {
  id: number;
  kind: 'kill' | 'collect';
  title: string;
  description: string;
  creatorCharId: number;
  creatorName: string;
  targetName?: string;
  item?: string;
  required?: number;
  rewardGold: number;
  rewardItem?: BagStack;
  createdAt: number;
  expiresAt: number;
  status: 'open' | 'accepted' | 'completed' | 'cancelled' | 'expired';
  acceptorCharId?: number;
  acceptorName?: string;
  acceptedAt?: number;
  completedBy?: string;
  completedAt?: number;
  refunded?: boolean;
  paidOut?: boolean;
}

interface StoredMail {
  id: number;
  fromCharId: number;
  fromName: string;
  toCharId?: number;
  toName: string;
  toNameKey: string;
  text: string;
  gold: number;
  netGold: number;
  fee: number;
  items: BagStack[];
  createdAt: number;
  expiresAt?: number;
  claimed?: boolean;
  expired?: boolean;
  read?: boolean;
}

interface StoredWallet {
  gold: number;
  items: BagStack[];
}

interface StoredWar {
  id: number;
  attackerId: number;
  defenderId: number;
  attackerScore: number;
  defenderScore: number;
  startedAt: number;
  endsAt: number;
  pot: number;
  ended: boolean;
  winner?: 'attacker' | 'defender' | 'draw';
}

export interface PlatformHost {
  now(): number;
  playerByCharacter(characterId: number): Player | undefined;
  onlinePlayers(): Player[];
  commitInventory(p: Player): void;
  sameParty(a: number, b: number): boolean;
  inSafeZone(x: number, z: number): boolean;
  persist(snapshot: PlatformSnapshot): void;
  /** 在固定野外点刷出联盟 Boss，未提供时 Boss 仅按规则结算。 */
  spawnAllianceBoss?(allianceId: number, maxHp: number): void;
  despawnAllianceBoss?(allianceId: number): void;
}

class PlatformsImpl {
  private readonly subscribers = new Set<number>();
  private nextIds: PlatformIds = { listing: 1, offer: 1, bounty: 1, alliance: 1, war: 1, chat: 1, mail: 1, report: 1, match: 1 };
  private readonly alliances = new Map<number, StoredAlliance>();
  private readonly wars = new Map<number, StoredWar>();
  private readonly memberships = new Map<number, number>();
  private readonly listings = new Map<number, StoredListing>();
  private readonly offers = new Map<number, StoredOffer>();
  private readonly bounties = new Map<number, StoredBounty>();
  private readonly mails = new Map<number, StoredMail>();
  private readonly killCooldowns = new Map<string, number>();
  private readonly leagueMatches = new Map<number, StoredLeagueMatch>();
  private seasonIndex = -1;
  private dividendWeek = -1;
  private leaguePlannedDay = '';
  private dirty = false;

  constructor(private readonly host: PlatformHost) {}

  restore(snapshot: PlatformSnapshot | null | undefined): void {
    this.subscribers.clear();
    this.alliances.clear(); this.wars.clear(); this.memberships.clear();
    this.listings.clear(); this.offers.clear(); this.bounties.clear();
    this.mails.clear(); this.killCooldowns.clear(); this.leagueMatches.clear();
    this.nextIds = { listing: 1, offer: 1, bounty: 1, alliance: 1, war: 1, chat: 1, mail: 1, report: 1, match: 1 };
    this.seasonIndex = -1; this.dividendWeek = -1; this.leaguePlannedDay = '';
    if (!snapshot || (snapshot.version !== 1 && snapshot.version !== 2)) return;
    this.nextIds = {
      listing: snapshot.nextIds?.listing ?? 1, offer: snapshot.nextIds?.offer ?? 1,
      bounty: snapshot.nextIds?.bounty ?? 1, alliance: snapshot.nextIds?.alliance ?? 1,
      war: snapshot.nextIds?.war ?? 1, chat: snapshot.nextIds?.chat ?? 1,
      mail: snapshot.nextIds?.mail ?? 1,
      report: snapshot.nextIds?.report ?? 1, match: snapshot.nextIds?.match ?? 1,
    };
    this.seasonIndex = Number.isSafeInteger(snapshot.seasonIndex) ? snapshot.seasonIndex as number : -1;
    this.dividendWeek = Number.isSafeInteger(snapshot.dividendWeek) ? snapshot.dividendWeek as number : -1;
    this.leaguePlannedDay = typeof snapshot.leaguePlannedDay === 'string' ? snapshot.leaguePlannedDay : '';
    for (const raw of snapshot.alliances ?? []) {
      if (!raw || typeof raw.id !== 'number' || !validAllianceName(raw.name) || !validAllianceTag(raw.tag)) continue;
      const members: StoredMember[] = [];
      for (const m of raw.members ?? []) {
        if (m && Number.isSafeInteger(m.characterId) && typeof m.name === 'string') {
          members.push(this.readMember(m, m.role === 'leader' || m.role === 'officer' ? m.role : 'member'));
        }
      }
      if (!members.some(m => m.role === 'leader' && m.characterId === raw.leaderCharId)) continue;
      const applications: StoredApplication[] = [];
      for (const app of raw.applications ?? []) {
        if (app && Number.isSafeInteger(app.characterId) && typeof app.name === 'string')
          applications.push({ characterId: app.characterId, name: app.name, level: app.level ?? 1,
            note: typeof app.note === 'string' ? app.note.slice(0, ALLIANCE_APPLY_NOTE_MAX) : '', createdAt: app.createdAt ?? 0 });
      }
      const xp = Math.max(0, Math.floor(raw.xp ?? 0));
      const alliance: StoredAlliance = {
        id: raw.id, name: raw.name, tag: raw.tag, motto: typeof raw.motto === 'string' ? raw.motto : '',
        leaderCharId: raw.leaderCharId, level: allianceLevelForXp(xp).level, xp, funds: Math.max(0, Math.floor(raw.funds ?? 0)),
        createdAt: raw.createdAt ?? 0,
        joinMode: raw.joinMode === 'approval' ? 'approval' : 'open',
        members, applications,
        chat: Array.isArray(raw.chat) ? raw.chat.slice(-80).filter(c => c && typeof c.text === 'string') : [],
        points: Math.max(0, Math.floor(raw.points ?? 0)),
        seasonPoints: Math.max(0, Math.floor(raw.seasonPoints ?? 0)),
        wins: Math.max(0, Math.floor(raw.wins ?? 0)),
        draws: Math.max(0, Math.floor(raw.draws ?? 0)),
        losses: Math.max(0, Math.floor(raw.losses ?? 0)),
        boss: raw.boss && typeof raw.boss === 'object' && typeof raw.boss.dayKey === 'string' ? {
          dayKey: raw.boss.dayKey, maxHp: Math.max(1, Math.floor(raw.boss.maxHp ?? 1)), hp: Math.max(0, Math.floor(raw.boss.hp ?? 0)),
          damage: Array.isArray(raw.boss.damage) ? raw.boss.damage.filter(d => d && typeof d.name === 'string')
            .map(d => ({ characterId: d.characterId, name: d.name, damage: Math.max(0, Math.floor(d.damage ?? 0)) })) : [],
          startedAt: raw.boss.startedAt ?? 0, endsAt: raw.boss.endsAt ?? 0,
          settled: raw.boss.settled === true, cleared: raw.boss.cleared === true,
        } : null,
        reports: Array.isArray(raw.reports) ? raw.reports.filter(r => r && typeof r.title === 'string').slice(-40) : [],
      };
      this.alliances.set(alliance.id, alliance);
      for (const m of alliance.members) this.memberships.set(m.characterId, alliance.id);
      this.nextIds.alliance = Math.max(this.nextIds.alliance, alliance.id + 1);
      for (const c of alliance.chat) this.nextIds.chat = Math.max(this.nextIds.chat, (c.id ?? 0) + 1);
      for (const r of alliance.reports) this.nextIds.report = Math.max(this.nextIds.report, (r.id ?? 0) + 1);
    }
    for (const raw of snapshot.leagueMatches ?? []) {
      if (!raw || !Number.isSafeInteger(raw.id)) continue;
      const match: StoredLeagueMatch = {
        id: raw.id, season: raw.season ?? 0, week: raw.week ?? 0, round: raw.round ?? 1, dayKey: raw.dayKey ?? '',
        aId: raw.aId, bId: raw.bId ?? 0, aScore: raw.aScore ?? 0, bScore: raw.bScore ?? 0,
        startsAt: raw.startsAt ?? 0, endsAt: raw.endsAt ?? 0,
        status: raw.status === 'live' || raw.status === 'ended' ? raw.status : 'scheduled',
        ...(raw.result ? { result: raw.result } : {}),
        aKills: raw.aKills && typeof raw.aKills === 'object' ? { ...raw.aKills } : {},
        bKills: raw.bKills && typeof raw.bKills === 'object' ? { ...raw.bKills } : {},
      };
      this.leagueMatches.set(match.id, match);
      this.nextIds.match = Math.max(this.nextIds.match, match.id + 1);
    }
    for (const raw of snapshot.wars ?? []) {
      if (!raw || !this.alliances.has(raw.attackerId) || !this.alliances.has(raw.defenderId)) continue;
      this.wars.set(raw.id, { ...raw });
      this.nextIds.war = Math.max(this.nextIds.war, raw.id + 1);
    }
    for (const raw of snapshot.listings ?? []) {
      const stack = readPlatformStack(raw.stack);
      if (!raw || !stack || !validPlatformPrice(raw.price)) continue;
      const listing: StoredListing = {
        id: raw.id, sellerCharId: raw.sellerCharId, sellerName: String(raw.sellerName ?? ''),
        stack, price: raw.price, createdAt: raw.createdAt, expiresAt: raw.expiresAt,
        status: raw.status === 'sold' || raw.status === 'cancelled' || raw.status === 'expired' ? raw.status : 'active',
        ...(raw.buyerCharId !== undefined ? { buyerCharId: raw.buyerCharId } : {}),
        ...(raw.buyerName ? { buyerName: raw.buyerName } : {}),
        ...(raw.soldAt !== undefined ? { soldAt: raw.soldAt } : {}),
      };
      this.listings.set(listing.id, listing);
      this.nextIds.listing = Math.max(this.nextIds.listing, listing.id + 1);
    }
    for (const raw of snapshot.offers ?? []) {
      if (!raw || !this.listings.has(raw.listingId)) continue;
      this.offers.set(raw.id, { ...raw, status: ['open', 'accepted', 'declined', 'countered'].includes(raw.status) ? raw.status : 'declined' });
      this.nextIds.offer = Math.max(this.nextIds.offer, raw.id + 1);
    }
    for (const raw of snapshot.bounties ?? []) {
      if (!raw || typeof raw.id !== 'number' || typeof raw.title !== 'string') continue;
      const rewardItem = raw.rewardItem ? readPlatformStack(raw.rewardItem) ?? undefined : undefined;
      this.bounties.set(raw.id, {
        ...raw,
        kind: raw.kind === 'collect' ? 'collect' : 'kill',
        item: raw.item && typeof raw.item === 'string' ? raw.item : undefined,
        ...(rewardItem ? { rewardItem } : {}),
        status: ['open', 'accepted', 'completed', 'cancelled', 'expired'].includes(raw.status) ? raw.status : 'expired',
      });
      this.nextIds.bounty = Math.max(this.nextIds.bounty, raw.id + 1);
    }
    for (const raw of snapshot.mail ?? []) {
      if (!raw || !Number.isSafeInteger(raw.id) || raw.id <= 0 || typeof raw.toName !== 'string' ||
          typeof raw.fromName !== 'string' || typeof raw.text !== 'string') continue;
      const items = Array.isArray(raw.items)
        ? raw.items.map(readPlatformStack).filter((s): s is BagStack => s !== null)
        : [];
      const toName = raw.toName || '冒险者';
      const toNameKey = typeof raw.toNameKey === 'string' && raw.toNameKey ? raw.toNameKey : toName.toLowerCase();
      const gold = Math.max(0, Math.floor(raw.gold ?? 0));
      const netGold = Math.max(0, Math.floor(raw.netGold ?? gold));
      const mail: StoredMail = {
        id: raw.id, fromCharId: Number.isSafeInteger(raw.fromCharId) ? raw.fromCharId as number : 0,
        fromName: raw.fromName || '系统',
        ...(Number.isSafeInteger(raw.toCharId) ? { toCharId: raw.toCharId as number } : {}),
        toName, toNameKey, text: raw.text,
        gold, netGold, fee: Math.max(0, Math.floor(raw.fee ?? 0)), items,
        createdAt: raw.createdAt ?? 0,
        ...(raw.expiresAt !== undefined ? { expiresAt: raw.expiresAt } : {}),
        claimed: raw.claimed === true, expired: raw.expired === true, read: raw.read === true,
      };
      this.mails.set(mail.id, mail);
      this.nextIds.mail = Math.max(this.nextIds.mail, mail.id + 1);
    }
    // 旧版平台钱包余额一次性转入系统邮件，避免升级后丢失。
    let migrated = false;
    for (const [charId, raw] of snapshot.wallets ?? []) {
      if (!Number.isSafeInteger(charId) || !raw) continue;
      const items = Array.isArray(raw.items) ? raw.items.map(readPlatformStack).filter((s): s is BagStack => s !== null) : [];
      const gold = Math.max(0, Math.floor(raw.gold ?? 0));
      if (gold > 0 || items.length) {
        this.createSystemMail(charId, '冒险者', '旧平台钱包余额已转入邮箱，请领取。', gold, items);
        migrated = true;
      }
    }
    for (const [key, until] of snapshot.killCooldowns ?? []) if (typeof until === 'number') this.killCooldowns.set(key, until);
    if (migrated) this.host.persist(this.toSnapshot());
  }

  toSnapshot(): PlatformSnapshot {
    return {
      version: 2,
      nextIds: { ...this.nextIds },
      alliances: [...this.alliances.values()].map(a => ({
        ...a,
        members: a.members.map(m => ({ ...m })),
        applications: a.applications.map(app => ({ ...app })),
        chat: a.chat.map(c => ({ ...c })),
      })),
      wars: [...this.wars.values()].map(w => ({ ...w })),
      listings: [...this.listings.values()].map(l => ({ ...l, stack: clonePlatformStack(l.stack) })),
      offers: [...this.offers.values()].map(o => ({ ...o })),
      bounties: [...this.bounties.values()].map(b => ({ ...b, ...(b.rewardItem ? { rewardItem: clonePlatformStack(b.rewardItem) } : {}) })),
      mail: [...this.mails.values()].map(m => ({
        ...m,
        ...(m.toCharId !== undefined ? { toCharId: m.toCharId } : {}),
        items: m.items.map(clonePlatformStack),
      })),
      killCooldowns: [...this.killCooldowns.entries()],
      leagueMatches: [...this.leagueMatches.values()].map(m => ({ ...m, aKills: { ...m.aKills }, bKills: { ...m.bKills } })),
      seasonIndex: this.seasonIndex,
      dividendWeek: this.dividendWeek,
      leaguePlannedDay: this.leaguePlannedDay,
    };
  }

  private readMember(raw: Partial<StoredMember>, role: AllianceRole): StoredMember {
    return {
      characterId: raw.characterId!, name: raw.name ?? '', level: raw.level ?? 1, role,
      joinedAt: raw.joinedAt ?? 0, contributed: Math.max(0, Math.floor(raw.contributed ?? 0)),
      reputation: Math.max(0, Math.floor(raw.reputation ?? 0)),
      weekKey: typeof raw.weekKey === 'string' ? raw.weekKey : '',
      weekReputation: Math.max(0, Math.floor(raw.weekReputation ?? 0)),
      weekContributed: Math.max(0, Math.floor(raw.weekContributed ?? 0)),
      dayKey: typeof raw.dayKey === 'string' ? raw.dayKey : '',
      dayProgress: raw.dayProgress && typeof raw.dayProgress === 'object' ? { ...raw.dayProgress } : {},
      dayClaimed: Array.isArray(raw.dayClaimed) ? raw.dayClaimed.filter(k => typeof k === 'string') : [],
      dayDonateXp: Math.max(0, Math.floor(raw.dayDonateXp ?? 0)),
      dayPvpXp: Math.max(0, Math.floor(raw.dayPvpXp ?? 0)),
      dayWarXp: Math.max(0, Math.floor(raw.dayWarXp ?? 0)),
      shopBought: raw.shopBought && typeof raw.shopBought === 'object' ? { ...raw.shopBought } : {},
      pairCooldown: raw.pairCooldown && typeof raw.pairCooldown === 'object' ? { ...raw.pairCooldown } : {},
      bossDay: typeof raw.bossDay === 'string' ? raw.bossDay : '',
      bossDamage: Math.max(0, Math.floor(raw.bossDamage ?? 0)),
      lastDividendWeek: Number.isSafeInteger(raw.lastDividendWeek) ? raw.lastDividendWeek as number : -1,
    };
  }

  private newMember(characterId: number, name: string, level: number, role: AllianceRole, now: number): StoredMember {
    return this.readMember({ characterId, name, level, role, joinedAt: now, contributed: 0 }, role);
  }

  private save(): void {
    this.host.persist(this.toSnapshot());
  }

  private get now(): number { return this.host.now(); }

  private sendError(p: Player, feature: PlatformFeature, reason: PlatformErrorReason): false {
    p.conn.send({ t: 'platformError', feature, reason });
    return false;
  }

  private notify(p: Player, text: string): void {
    p.conn.send({ t: 'platformNotice', text });
  }

  private refuse(p: Player, feature: PlatformFeature, reason: PlatformErrorReason): false {
    return this.sendError(p, feature, reason);
  }

  // ---- 背包与守卫 ----

  private fitsInBag(p: Player, stack: BagStack): boolean {
    const copy = { gold: p.bag.gold, slots: cloneSlots(p.bag.slots), ...(p.bag.capacity ? { capacity: p.bag.capacity } : {}) };
    return putInBag(copy, stack.item, stack.count, stack.affixes, stack.enhance ?? 0, stack.gem) === stack.count;
  }

  private fitsAttachments(p: Player, gold: number, items: BagStack[]): boolean {
    if (gold > 0 && p.bag.gold + gold > ITEMS.gold.maxCount) return false;
    const copy = { gold: p.bag.gold + Math.max(0, gold), slots: cloneSlots(p.bag.slots), ...(p.bag.capacity ? { capacity: p.bag.capacity } : {}) };
    for (const stack of items) {
      const placed = putInBag(copy, stack.item, stack.count, stack.affixes, stack.enhance ?? 0, stack.gem);
      if (placed !== stack.count) return false;
    }
    return true;
  }

  private giveAttachments(p: Player, gold: number, items: BagStack[]): void {
    if (gold > 0) p.bag.gold += gold;
    for (const stack of items) {
      putInBag(p.bag, stack.item, stack.count, stack.affixes, stack.enhance ?? 0, stack.gem);
    }
  }

  private takeSlot(p: Player, index: number, count: number): BagStack | null {
    const stack = p.bag.slots[index];
    if (!stack || !Number.isSafeInteger(count) || count < 1 || count > stack.count) return null;
    if (count < stack.count && (stack.gem || stack.affixes?.length || (stack.enhance ?? 0) > 0)) return null;
    const taken: BagStack = {
      item: stack.item, count,
      ...(stack.gem ? { gem: stack.gem } : {}),
      ...(stack.affixes?.length ? { affixes: stack.affixes.map(a => ({ ...a })) } : {}),
      ...(stack.enhance ? { enhance: stack.enhance } : {}),
    };
    stack.count -= count;
    if (stack.count <= 0) p.bag.slots[index] = null;
    return taken;
  }

  private guard(p: Player, feature: PlatformFeature): boolean {
    if (p.dead) return this.refuse(p, feature, 'dead');
    if (p.lootWrites > 0) return this.refuse(p, feature, 'busy');
    return true;
  }

  // ---- 邮箱 ----

  private createSystemMail(toCharId: number, toName: string, text: string, gold: number, items: BagStack[]): StoredMail {
    const name = toName || '冒险者';
    const now = this.now;
    const mail: StoredMail = {
      id: this.nextIds.mail++, fromCharId: 0, fromName: '系统', toCharId,
      toName: name, toNameKey: name.toLowerCase(), text,
      gold: Math.max(0, gold), netGold: Math.max(0, gold), fee: 0,
      items: items.map(clonePlatformStack),
      createdAt: now, claimed: false, expired: false, read: false,
    };
    this.mails.set(mail.id, mail);
    return mail;
  }

  private onlineByName(name: string): Player | undefined {
    const key = name.toLowerCase();
    return this.host.onlinePlayers().find(p => p.name.toLowerCase() === key);
  }

  private mailMatchesRecipient(mail: StoredMail, p: Player): boolean {
    return mail.toCharId === p.characterId || (mail.toCharId === undefined && mail.toNameKey === p.name.toLowerCase());
  }

  private deliverSystemMail(toCharId: number, toName: string, text: string, gold = 0, items: BagStack[] = []): StoredMail | null {
    if (gold <= 0 && items.length === 0) return null;
    const mail = this.createSystemMail(toCharId, toName, text, gold, items);
    const target = this.host.playerByCharacter(toCharId);
    if (target) this.pushMailState(target);
    return mail;
  }

  private pushMailState(p: Player): void {
    p.conn.send({ t: 'mailState', state: this.mailStateFor(p, this.now) });
  }

  private pushMailStateByChar(charId: number): void {
    const p = this.host.playerByCharacter(charId);
    if (p) this.pushMailState(p);
  }

  private mailView(mail: StoredMail, outbox: boolean): MailView {
    return {
      id: mail.id,
      system: mail.fromCharId === 0,
      fromName: mail.fromName,
      toName: mail.toName,
      text: mail.text,
      gold: outbox ? mail.gold : mail.netGold,
      netGold: mail.netGold,
      fee: outbox ? mail.fee : 0,
      items: mail.items.map(clonePlatformStack),
      createdAt: mail.createdAt,
      ...(mail.expiresAt !== undefined ? { expiresAt: mail.expiresAt } : {}),
      claimed: mail.claimed === true,
      expired: mail.expired === true,
      read: mail.read === true,
    };
  }

  private mailStateFor(p: Player, now: number): MailState {
    const inbox: MailView[] = [];
    const sent: MailView[] = [];
    for (const mail of this.mails.values()) {
      if (this.mailMatchesRecipient(mail, p) && !mail.expired) inbox.push(this.mailView(mail, false));
      if (mail.fromCharId === p.characterId && mail.fromCharId !== 0) sent.push(this.mailView(mail, true));
    }
    inbox.sort((a, b) => b.createdAt - a.createdAt || b.id - a.id);
    sent.sort((a, b) => b.createdAt - a.createdAt || b.id - a.id);
    const unread = inbox.filter(m => !m.read && !m.expired).length;
    const unclaimed = inbox.filter(m => !m.claimed && !m.expired && (m.netGold > 0 || m.items.length > 0)).length;
    const dailyUsed = [...this.mails.values()].filter(m => m.fromCharId === p.characterId && m.fromCharId !== 0 && m.createdAt > now - 24 * 60 * 60 * 1000).length;
    return {
      inbox: inbox.slice(0, 80), sent: sent.slice(0, 80),
      unread, unclaimed, dailyLimit: MAIL_DAILY_LIMIT, dailyUsed,
      goldFeePercent: MAIL_GOLD_FEE_PERCENT, itemFee: MAIL_ITEM_FEE, serverNow: now,
    };
  }

  private expireMails(now: number): boolean {
    let changed = false;
    for (const mail of this.mails.values()) {
      if (mail.fromCharId === 0 || mail.expiresAt === undefined || mail.expired || mail.claimed || now < mail.expiresAt) continue;
      mail.expired = true;
      mail.claimed = true;
      changed = true;
      if (mail.netGold > 0 || mail.items.length > 0) {
        const returned = this.createSystemMail(
          mail.fromCharId, mail.fromName,
          `你寄给「${mail.toName}」的邮件已过期，附件已退回（手续费不退）。`,
          mail.netGold, mail.items,
        );
        void returned;
        this.pushMailStateByChar(mail.fromCharId);
      }
    }
    if (changed) this.expiredChanged = true;
    return changed;
  }

  private mailSync(p: Player): boolean {
    this.expireMails(this.now);
    this.pushMailState(p);
    if (this.expiredChanged) { this.expiredChanged = false; this.save(); }
    return true;
  }

  private mailRead(p: Player): boolean {
    let changed = false;
    for (const mail of this.mails.values()) {
      if (!this.mailMatchesRecipient(mail, p) || mail.expired || mail.read) continue;
      mail.read = true;
      changed = true;
    }
    if (changed) {
      this.pushMailState(p);
      this.save();
    }
    return true;
  }

  private mailClaim(p: Player, id: number): boolean {
    this.expireMails(this.now);
    const mail = this.mails.get(id);
    if (!mail || !this.mailMatchesRecipient(mail, p) || mail.expired) return this.refuse(p, 'mail', 'notFound');
    if (mail.claimed) return this.refuse(p, 'mail', 'invalid');
    if (mail.netGold <= 0 && mail.items.length === 0) return this.refuse(p, 'mail', 'invalid');
    if (!this.fitsAttachments(p, mail.netGold, mail.items)) return this.refuse(p, 'mail', 'full');
    this.giveAttachments(p, mail.netGold, mail.items);
    mail.claimed = true;
    mail.read = true;
    this.host.commitInventory(p);
    this.pushMailState(p);
    if (mail.fromCharId > 0) this.pushMailStateByChar(mail.fromCharId);
    this.save();
    return true;
  }

  private mailClaimAll(p: Player): boolean {
    this.expireMails(this.now);
    const claimable = [...this.mails.values()]
      .filter(m => this.mailMatchesRecipient(m, p) && !m.expired && !m.claimed && (m.netGold > 0 || m.items.length > 0))
      .sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);
    let changed = false;
    for (const mail of claimable) {
      if (!this.fitsAttachments(p, mail.netGold, mail.items)) continue;
      this.giveAttachments(p, mail.netGold, mail.items);
      mail.claimed = true;
      mail.read = true;
      changed = true;
      if (mail.fromCharId > 0) this.pushMailStateByChar(mail.fromCharId);
    }
    if (!changed) return this.refuse(p, 'mail', claimable.length ? 'full' : 'notFound');
    this.host.commitInventory(p);
    this.pushMailState(p);
    this.save();
    return true;
  }

  private mailSend(p: Player, toNameRaw: string, text: string, gold: number, itemIndexes: number[]): boolean {
    const now = this.now;
    const toName = toNameRaw.trim();
    if (!toName) return this.refuse(p, 'mail', 'invalid');
    if (toName.toLowerCase() === p.name.toLowerCase()) return this.refuse(p, 'mail', 'self');
    if (itemIndexes.length > 3 || new Set(itemIndexes).size !== itemIndexes.length) return this.refuse(p, 'mail', 'invalid');
    const recent = [...this.mails.values()].filter(m => m.fromCharId === p.characterId && m.fromCharId !== 0 && m.createdAt > now - 24 * 60 * 60 * 1000).length;
    if (recent >= MAIL_DAILY_LIMIT) return this.refuse(p, 'mail', 'dailyLimit');
    const items: BagStack[] = [];
    for (const index of itemIndexes) {
      if (!Number.isSafeInteger(index) || index < 0 || index >= p.bag.slots.length) return this.refuse(p, 'mail', 'invalid');
      const stack = p.bag.slots[index];
      if (!stack) return this.refuse(p, 'mail', 'missing');
      items.push(clonePlatformStack(stack));
    }
    if (!text && gold <= 0 && items.length === 0) return this.refuse(p, 'mail', 'invalid');
    const goldFee = mailGoldFee(gold);
    const netGold = mailGoldNet(gold);
    if (gold > 0 && netGold <= 0) return this.refuse(p, 'mail', 'invalid');
    const itemFee = items.length > 0 ? MAIL_ITEM_FEE : 0;
    const totalGold = gold + itemFee;
    if (p.bag.gold < totalGold) return this.refuse(p, 'mail', 'gold');
    p.bag.gold -= totalGold;
    for (const index of itemIndexes) p.bag.slots[index] = null;
    const recipient = this.onlineByName(toName);
    const toNameFinal = recipient?.name ?? toName;
    const mail: StoredMail = {
      id: this.nextIds.mail++, fromCharId: p.characterId, fromName: p.name,
      ...(recipient ? { toCharId: recipient.characterId } : {}),
      toName: toNameFinal, toNameKey: toNameFinal.toLowerCase(), text,
      gold, netGold, fee: goldFee + itemFee, items,
      createdAt: now, expiresAt: now + MAIL_DURATION_MS, claimed: false, expired: false, read: false,
    };
    this.mails.set(mail.id, mail);
    this.host.commitInventory(p);
    this.pushMailState(p);
    if (recipient) this.pushMailState(recipient);
    this.save();
    this.notify(p, '邮件已寄出。');
    return true;
  }

  private handleMail(p: Player, msg: Extract<PlatformClientMsg, { t: 'mail' }>): boolean {
    switch (msg.op) {
      case 'sync': return this.mailSync(p);
      case 'read': return this.mailRead(p);
      case 'close': return true;
      case 'claimAll': return this.mailClaimAll(p);
      case 'claim': return this.mailClaim(p, msg.id);
      case 'send': return this.mailSend(p, msg.toName, msg.text, msg.gold, msg.itemIndexes);
    }
  }

  // ---- 入口 ----

  handle(p: Player, msg: PlatformClientMsg): boolean {
    if (msg.t === 'platform') {
      if (msg.op === 'sync') {
        this.expireAll(this.now);
        this.subscribers.add(p.characterId);
        this.sendAll(p);
        return true;
      }
      if (msg.op === 'close') {
        this.subscribers.delete(p.characterId);
        return true;
      }
      return true;
    }
    if (msg.t === 'mail') {
      if (!this.guard(p, 'mail')) return false;
      return this.handleMail(p, msg);
    }
    if (msg.t === 'market') {
      if (!this.guard(p, 'market')) return false;
      return this.handleMarket(p, msg);
    }
    if (msg.t === 'bounty') {
      if (!this.guard(p, 'bounty')) return false;
      return this.handleBounty(p, msg);
    }
    if (!this.guard(p, 'alliance')) return false;
    return this.handleAlliance(p, msg);
  }

  private expiredChanged: boolean = false;

  private expireAll(now: number): boolean {
    const market = this.expireMarket(now);
    const bounties = this.expireBounties(now);
    const wars = this.settleWars(now);
    const mails = this.expireMails(now);
    const changed = market || bounties || wars || mails;
    if (changed) this.expiredChanged = true;
    return changed;
  }

  private sendAll(p: Player): void {
    const now = this.now;
    this.expireAll(now);
    p.conn.send({ t: 'marketState', state: this.marketStateFor(p, now) });
    p.conn.send({ t: 'bountyState', state: this.bountyStateFor(p, now) });
    p.conn.send({ t: 'allianceState', state: this.allianceStateFor(p, now) });
    p.conn.send({ t: 'mailState', state: this.mailStateFor(p, now) });
    if (this.expiredChanged) {
      this.expiredChanged = false;
      this.save();
    }
  }

  private broadcast(): void {
    const now = this.now;
    this.expireAll(now);
    for (const charId of [...this.subscribers]) {
      const p = this.host.playerByCharacter(charId);
      if (!p) { this.subscribers.delete(charId); continue; }
      p.conn.send({ t: 'marketState', state: this.marketStateFor(p, now) });
      p.conn.send({ t: 'bountyState', state: this.bountyStateFor(p, now) });
      p.conn.send({ t: 'allianceState', state: this.allianceStateFor(p, now) });
    }
    this.save();
  }

  /** 玩家上线或重连后推送一次邮箱状态，便于底栏显示未读/未领红点。 */
  playerJoined(p: Player): void {
    this.expireMails(this.now);
    this.pushMailState(p);
    if (this.expiredChanged) { this.expiredChanged = false; this.save(); }
  }

  // ---- 交易行 ----

  private handleMarket(p: Player, msg: Extract<PlatformClientMsg, { t: 'market' }>): boolean {
    switch (msg.op) {
      case 'list': return this.marketList(p, msg.index, msg.count, msg.price);
      case 'cancel': return this.marketCancel(p, msg.id);
      case 'buy': return this.marketBuy(p, msg.id);
      case 'buySystem': return this.marketBuySystem(p, msg.item, msg.count);
      case 'sellSystem': return this.marketSellSystem(p, msg);
      case 'offer': return this.marketOffer(p, msg.id, msg.price);
      case 'offerAccept': return this.offerAccept(p, msg.id);
      case 'offerDecline': return this.offerDecline(p, msg.id);
      case 'offerCounter': return this.offerCounter(p, msg.id, msg.price);
    }
  }

  private expireMarket(now: number): boolean {
    let changed = false;
    for (const listing of this.listings.values()) {
      if (listing.status !== 'active' || now < listing.expiresAt) continue;
      listing.status = 'expired';
      changed = true;
      this.closeOffers(listing.id);
      this.deliverSystemMail(
        listing.sellerCharId, listing.sellerName,
        `你上架的「${ITEMS[listing.stack.item].name}」已到期，物品已通过邮箱退回。`,
        0, [clonePlatformStack(listing.stack)],
      );
      const seller = this.host.playerByCharacter(listing.sellerCharId);
      if (seller) this.notify(seller, '上架商品已到期，物品已通过邮箱退回。');
    }
    return changed;
  }

  private closeOffers(listingId: number, keepId?: number, refund = true): void {
    const listing = this.listings.get(listingId);
    const itemName = listing ? ITEMS[listing.stack.item].name : '商品';
    for (const offer of this.offers.values()) {
      if (offer.listingId !== listingId || offer.status !== 'open' || offer.id === keepId) continue;
      if (refund && offer.escrow > 0) {
        this.deliverSystemMail(
          offer.buyerCharId, offer.buyerName,
          `「${itemName}」的议价已结束，冻结的 ${offer.escrow} 金币已退回邮箱。`, offer.escrow,
        );
      }
      offer.escrow = 0;
      offer.status = 'declined';
    }
  }

  private marketList(p: Player, index: number, count: number, price: number): boolean {
    if (!validPlatformPrice(price)) return this.refuse(p, 'market', 'price');
    const stack = p.bag.slots[index];
    if (!stack) return this.refuse(p, 'market', 'missing');
    if (!Number.isSafeInteger(count) || count < 1 || count > stack.count) return this.refuse(p, 'market', 'invalid');
    if (count < stack.count && (stack.gem || stack.affixes?.length || (stack.enhance ?? 0) > 0))
      return this.refuse(p, 'market', 'invalid');
    if ([...this.listings.values()].filter(l => l.status === 'active').length >= 200)
      return this.refuse(p, 'market', 'limit');
    const taken = this.takeSlot(p, index, count);
    if (!taken) return this.refuse(p, 'market', 'missing');
    const now = this.now;
    const listing: StoredListing = {
      id: this.nextIds.listing++, sellerCharId: p.characterId, sellerName: p.name, stack: taken,
      price, createdAt: now, expiresAt: now + MARKET_DURATION_MS, status: 'active',
    };
    this.listings.set(listing.id, listing);
    this.host.commitInventory(p);
    this.broadcast();
    return true;
  }

  private marketCancel(p: Player, id: number): boolean {
    this.expireMarket(this.now);
    const listing = this.listings.get(id);
    if (!listing || listing.sellerCharId !== p.characterId) return this.refuse(p, 'market', 'notFound');
    if (listing.status === 'expired') return this.refuse(p, 'market', 'expired');
    if (listing.status !== 'active') return this.refuse(p, 'market', 'sold');
    this.closeOffers(listing.id);
    const stack = listing.stack;
    const name = ITEMS[stack.item].name;
    let bagChanged = false;
    if (this.fitsInBag(p, stack)) {
      putInBag(p.bag, stack.item, stack.count, stack.affixes, stack.enhance ?? 0, stack.gem);
      bagChanged = true;
    } else {
      this.deliverSystemMail(p.characterId, p.name, `背包已满，下架的「${name}」已通过邮箱退回。`, 0, [clonePlatformStack(stack)]);
      this.notify(p, '背包已满，下架的物品已通过邮箱退回。');
    }
    listing.status = 'cancelled';
    if (bagChanged) this.host.commitInventory(p);
    this.broadcast();
    return true;
  }

  private marketBuy(p: Player, id: number): boolean {
    this.expireMarket(this.now);
    const listing = this.listings.get(id);
    if (!listing || listing.status !== 'active') return this.refuse(p, 'market', listing ? 'sold' : 'notFound');
    if (listing.sellerCharId === p.characterId) return this.refuse(p, 'market', 'self');
    const total = marketTotalCost(listing.price);
    if (p.bag.gold < total) return this.refuse(p, 'market', 'gold');
    if (!this.fitsInBag(p, listing.stack)) return this.refuse(p, 'market', 'full');
    p.bag.gold -= total;
    putInBag(p.bag, listing.stack.item, listing.stack.count, listing.stack.affixes, listing.stack.enhance ?? 0, listing.stack.gem);
    const income = marketSellerIncome(listing.price);
    this.deliverSystemMail(
      listing.sellerCharId, listing.sellerName,
      `你上架的「${ITEMS[listing.stack.item].name}」已成交，扣除手续费后的货款 ${income} 金币已通过邮箱投递。`,
      income,
    );
    listing.status = 'sold';
    listing.buyerCharId = p.characterId;
    listing.buyerName = p.name;
    listing.soldAt = this.now;
    this.closeOffers(listing.id);
    this.host.commitInventory(p);
    const seller = this.host.playerByCharacter(listing.sellerCharId);
    if (seller) this.notify(seller, `你上架的「${ITEMS[listing.stack.item].name}」已成交，货款已通过邮箱投递。`);
    this.broadcast();
    return true;
  }

  private marketBuySystem(p: Player, item: Extract<PlatformClientMsg, { t: 'market'; op: 'buySystem' }>['item'], count: number): boolean {
    const problem = buyProblem(bagTotals(p.bag), item, count, p.bag.slots);
    if (problem) return this.refuse(p, 'market', problem === 'gold' ? 'gold' : problem === 'full' ? 'full' : 'invalid');
    const price = ITEMS[item].buyPrice as number;
    p.bag.gold -= price * count;
    putInBag(p.bag, item, count);
    this.host.commitInventory(p);
    this.broadcast();
    return true;
  }

  /** 系统商人按固定回收价收购行囊里的单格物品；宝石退回，强化与符文不折价。 */
  private marketSellSystem(p: Player, msg: Extract<PlatformClientMsg, { t: 'market'; op: 'sellSystem' }>): boolean {
    const price = systemBuybackPrice(msg.item);
    if (price === undefined) return this.refuse(p, 'market', 'invalid');
    const stack = p.bag.slots[msg.index];
    if (!stack) return this.refuse(p, 'market', 'missing');
    if (stack.item !== msg.item) return this.refuse(p, 'market', 'changed');
    if (stack.count !== msg.expectedCount || msg.count < 1 || msg.count > stack.count)
      return this.refuse(p, 'market', 'changed');
    if ((stack.enhance ?? 0) !== (msg.expectedEnhance ?? 0) || stack.gem !== msg.expectedGem)
      return this.refuse(p, 'market', 'changed');
    if (ITEMS[msg.item].slot && msg.count !== 1) return this.refuse(p, 'market', 'invalid');
    const total = price * msg.count;
    if (!Number.isSafeInteger(total) || p.bag.gold + total > ITEMS.gold.maxCount)
      return this.refuse(p, 'market', 'goldCap');
    const next = { gold: p.bag.gold, slots: cloneSlots(p.bag.slots), ...(p.bag.capacity ? { capacity: p.bag.capacity } : {}) };
    if (!takeFromBag(next, msg.item, msg.count, msg.index)) return this.refuse(p, 'market', 'changed');
    if (stack.gem && putInBag(next, stack.gem, 1) !== 1) return this.refuse(p, 'market', 'full');
    next.gold += total;
    p.bag = next;
    this.host.commitInventory(p);
    return true;
  }

  private marketOffer(p: Player, listingId: number, price: number): boolean {
    if (!validPlatformPrice(price)) return this.refuse(p, 'market', 'price');
    this.expireMarket(this.now);
    const listing = this.listings.get(listingId);
    if (!listing || listing.status !== 'active') return this.refuse(p, 'market', listing ? 'sold' : 'notFound');
    if (listing.sellerCharId === p.characterId) return this.refuse(p, 'market', 'self');
    if (price > listing.price) return this.refuse(p, 'market', 'price');
    if ([...this.offers.values()].some(o => o.listingId === listingId && o.buyerCharId === p.characterId && o.status === 'open'))
      return this.refuse(p, 'market', 'exists');
    const escrow = marketTotalCost(price);
    if (p.bag.gold < escrow) return this.refuse(p, 'market', 'gold');
    p.bag.gold -= escrow;
    this.offers.set(this.nextIds.offer++, {
      id: this.nextIds.offer - 1, listingId, buyerCharId: p.characterId, buyerName: p.name,
      by: 'buyer', price, escrow, createdAt: this.now, status: 'open',
    });
    this.host.commitInventory(p);
    const seller = this.host.playerByCharacter(listing.sellerCharId);
    if (seller) this.notify(seller, `${p.name} 对你的「${ITEMS[listing.stack.item].name}」出价 ${price} 金币，可到「我的交易」里处理。`);
    this.broadcast();
    return true;
  }

  private completeSale(listing: StoredListing, offer: StoredOffer, buyer: Player | undefined, now: number): boolean {
    const buyerCharId = offer.buyerCharId;
    const itemName = ITEMS[listing.stack.item].name;
    if (buyer && this.fitsInBag(buyer, listing.stack)) {
      putInBag(buyer.bag, listing.stack.item, listing.stack.count, listing.stack.affixes, listing.stack.enhance ?? 0, listing.stack.gem);
    } else {
      this.deliverSystemMail(
        buyerCharId, offer.buyerName,
        `你购买的「${itemName}」已成交，物品已通过邮箱投递。`, 0, [clonePlatformStack(listing.stack)],
      );
      if (buyer) this.notify(buyer, '背包已满，成交物品已通过邮箱投递。');
    }
    const income = marketSellerIncome(offer.price);
    this.deliverSystemMail(
      listing.sellerCharId, listing.sellerName,
      `你上架的「${itemName}」以 ${offer.price} 金币成交，扣除手续费后的货款 ${income} 金币已通过邮箱投递。`,
      income,
    );
    offer.escrow = 0;
    listing.status = 'sold';
    listing.buyerCharId = buyerCharId;
    listing.buyerName = offer.buyerName;
    listing.soldAt = now;
    offer.status = 'accepted';
    this.closeOffers(listing.id, offer.id);
    const seller = this.host.playerByCharacter(listing.sellerCharId);
    if (seller) this.notify(seller, `你上架的「${itemName}」以 ${offer.price} 金币成交，货款已通过邮箱投递。`);
    return true;
  }

  private offerAccept(p: Player, offerId: number): boolean {
    this.expireMarket(this.now);
    const offer = this.offers.get(offerId);
    if (!offer || offer.status !== 'open') return this.refuse(p, 'market', 'notFound');
    const listing = this.listings.get(offer.listingId);
    if (!listing || listing.status !== 'active') return this.refuse(p, 'market', 'sold');
    if (offer.by === 'buyer') {
      if (listing.sellerCharId !== p.characterId) return this.refuse(p, 'market', 'permission');
      this.completeSale(listing, offer, this.host.playerByCharacter(offer.buyerCharId), this.now);
      this.broadcast();
      return true;
    }
    if (offer.buyerCharId !== p.characterId) return this.refuse(p, 'market', 'permission');
    const total = marketTotalCost(offer.price);
    if (p.bag.gold < total) return this.refuse(p, 'market', 'gold');
    p.bag.gold -= total;
    offer.escrow = total;
    this.completeSale(listing, offer, p, this.now);
    this.host.commitInventory(p);
    this.broadcast();
    return true;
  }

  private offerDecline(p: Player, offerId: number): boolean {
    this.expireMarket(this.now);
    const offer = this.offers.get(offerId);
    if (!offer || offer.status !== 'open') return this.refuse(p, 'market', 'notFound');
    const listing = this.listings.get(offer.listingId);
    if (!listing) return this.refuse(p, 'market', 'notFound');
    if (p.characterId !== offer.buyerCharId && p.characterId !== listing.sellerCharId) return this.refuse(p, 'market', 'permission');
    const itemName = ITEMS[listing.stack.item].name;
    const sellerOrBuyer = p.characterId === listing.sellerCharId;
    if (offer.escrow > 0) {
      const text = !sellerOrBuyer && offer.by === 'buyer'
        ? `你已撤回报价，冻结的 ${offer.escrow} 金币已退回邮箱。`
        : sellerOrBuyer
        ? `卖家拒绝了你的出价，冻结的 ${offer.escrow} 金币已退回邮箱。`
        : `你拒绝了卖家的还价，冻结的 ${offer.escrow} 金币已退回邮箱。`;
      this.deliverSystemMail(offer.buyerCharId, offer.buyerName, text, offer.escrow);
    }
    offer.escrow = 0;
    offer.status = 'declined';
    if (sellerOrBuyer) {
      const buyer = this.host.playerByCharacter(offer.buyerCharId);
      if (buyer) this.notify(buyer, `卖家拒绝了「${itemName}」的出价，冻结金额已退回邮箱。`);
    } else if (offer.by === 'seller') {
      const seller = this.host.playerByCharacter(listing.sellerCharId);
      if (seller) this.notify(seller, `买家拒绝了「${itemName}」的还价。`);
    } else {
      const seller = this.host.playerByCharacter(listing.sellerCharId);
      if (seller) this.notify(seller, `${p.name} 撤回了对「${itemName}」的出价。`);
    }
    this.broadcast();
    return true;
  }

  private offerCounter(p: Player, offerId: number, price: number): boolean {
    if (!validPlatformPrice(price)) return this.refuse(p, 'market', 'price');
    this.expireMarket(this.now);
    const offer = this.offers.get(offerId);
    if (!offer || offer.status !== 'open') return this.refuse(p, 'market', 'notFound');
    const listing = this.listings.get(offer.listingId);
    if (!listing || listing.status !== 'active') return this.refuse(p, 'market', 'sold');
    if (price > listing.price) return this.refuse(p, 'market', 'price');
    if (offer.by === 'buyer') {
      if (listing.sellerCharId !== p.characterId) return this.refuse(p, 'market', 'permission');
      if (offer.escrow > 0) {
        this.deliverSystemMail(
          offer.buyerCharId, offer.buyerName,
          `卖家对「${ITEMS[listing.stack.item].name}」还价为 ${price} 金币，先前冻结的 ${offer.escrow} 金币已退回邮箱。`,
          offer.escrow,
        );
      }
      offer.escrow = 0;
      offer.status = 'countered';
      this.offers.set(this.nextIds.offer++, {
        id: this.nextIds.offer - 1, listingId: listing.id, buyerCharId: offer.buyerCharId, buyerName: offer.buyerName,
        by: 'seller', price, escrow: 0, createdAt: this.now, status: 'open',
      });
      const buyer = this.host.playerByCharacter(offer.buyerCharId);
      if (buyer) this.notify(buyer, `卖家对「${ITEMS[listing.stack.item].name}」还价为 ${price} 金币，可到「我的交易」里接受或继续还价。`);
      this.broadcast();
      return true;
    }
    if (offer.buyerCharId !== p.characterId) return this.refuse(p, 'market', 'permission');
    const escrow = marketTotalCost(price);
    if (p.bag.gold < escrow) return this.refuse(p, 'market', 'gold');
    p.bag.gold -= escrow;
    offer.escrow = 0;
    offer.status = 'countered';
    this.offers.set(this.nextIds.offer++, {
      id: this.nextIds.offer - 1, listingId: listing.id, buyerCharId: p.characterId, buyerName: p.name,
      by: 'buyer', price, escrow, createdAt: this.now, status: 'open',
    });
    this.host.commitInventory(p);
    const seller = this.host.playerByCharacter(listing.sellerCharId);
    if (seller) this.notify(seller, `${p.name} 对「${ITEMS[listing.stack.item].name}」还价为 ${price} 金币。`);
    this.broadcast();
    return true;
  }

  private marketStateFor(p: Player, now: number): MarketState {
    const mine = p.characterId;
    const listings: MarketListingView[] = [];
    const myListings: MyMarketListingView[] = [];
    for (const l of [...this.listings.values()].sort((a, b) => b.createdAt - a.createdAt)) {
      const viewBase = {
        id: l.id, sellerName: l.sellerName, stack: clonePlatformStack(l.stack), price: l.price,
        buyerPays: marketTotalCost(l.price), sellerGets: marketSellerIncome(l.price),
        createdAt: l.createdAt, expiresAt: l.expiresAt,
      };
      if (l.status === 'active') listings.push({ ...viewBase, mine: l.sellerCharId === mine });
      if (l.sellerCharId === mine && myListings.length < 40) {
        myListings.push({
          ...viewBase, active: l.status === 'active',
          status: l.status as MyMarketListingView['status'],
        });
      }
    }
    const grouped = new Map<string, { listing: StoredListing; buyerCharId: number; buyerName: string; offers: StoredOffer[]; lastAt: number }>();
    for (const o of this.offers.values()) {
      const listing = this.listings.get(o.listingId);
      if (!listing) continue;
      if (listing.sellerCharId !== mine && o.buyerCharId !== mine) continue;
      const key = `${o.listingId}:${o.buyerCharId}`;
      let group = grouped.get(key);
      if (!group) {
        group = { listing, buyerCharId: o.buyerCharId, buyerName: o.buyerName, offers: [], lastAt: 0 };
        grouped.set(key, group);
      }
      group.offers.push(o);
      group.lastAt = Math.max(group.lastAt, o.createdAt);
    }
    const threads: (MarketThreadView & { _lastAt: number })[] = [];
    for (const key of grouped.keys()) {
      const group = grouped.get(key)!;
      const offers = group.offers.slice().sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);
      const last = offers[offers.length - 1];
      if (!last) continue;
      const myRole: MarketThreadView['myRole'] = group.listing.sellerCharId === mine ? 'seller' : 'buyer';
      const pendingForMe = group.listing.status === 'active' && last.status === 'open' &&
        ((myRole === 'seller' && last.by === 'buyer') || (myRole === 'buyer' && last.by === 'seller'));
      const offerViews: MarketOfferView[] = offers.map(o => ({
        id: o.id, listingId: group.listing.id, item: group.listing.stack.item, count: group.listing.stack.count,
        price: o.price, by: o.by, byName: o.by === 'buyer' ? group.buyerName : group.listing.sellerName,
        createdAt: o.createdAt, status: o.status,
      }));
      threads.push({
        id: key, listingId: group.listing.id, item: group.listing.stack.item, count: group.listing.stack.count,
        listingPrice: group.listing.price, sellerName: group.listing.sellerName, buyerName: group.buyerName,
        myRole, listingStatus: group.listing.status, pendingForMe, offers: offerViews,
        _lastAt: group.lastAt,
      });
    }
    threads.sort((a, b) => b._lastAt - a._lastAt);
    const threadViews: MarketThreadView[] = threads.slice(0, 40).map(({ _lastAt, ...view }) => view);
    return {
      listings, myListings, threads: threadViews,
      systemGoods: platformSystemGoods(), feePercent: MARKET_FEE_PERCENT, taxPercent: MARKET_TAX_PERCENT, serverNow: now,
    };
  }

  // ---- 悬赏平台 ----

  private handleBounty(p: Player, msg: Extract<PlatformClientMsg, { t: 'bounty' }>): boolean {
    switch (msg.op) {
      case 'create': return this.bountyCreate(p, msg);
      case 'accept': return this.bountyAccept(p, msg.id);
      case 'abandon': return this.bountyAbandon(p, msg.id);
      case 'submit': return this.bountySubmit(p, msg.id);
      case 'cancel': return this.bountyCancel(p, msg.id);
    }
  }

  private refundBounty(b: StoredBounty): void {
    if (b.refunded) return;
    b.refunded = true;
    const items = b.rewardItem ? [clonePlatformStack(b.rewardItem)] : [];
    this.deliverSystemMail(
      b.creatorCharId, b.creatorName,
      `悬赏「${b.title}」已退回，冻结的奖励已通过邮箱返还。`, b.rewardGold, items,
    );
  }

  private payBounty(b: StoredBounty, charId: number, toName: string): void {
    if (b.paidOut) return;
    b.paidOut = true;
    const items = b.rewardItem ? [clonePlatformStack(b.rewardItem)] : [];
    this.deliverSystemMail(
      charId, toName || '冒险者',
      `悬赏「${b.title}」已完成，奖励已通过邮箱投递。`, b.rewardGold, items,
    );
  }

  private expireBounties(now: number): boolean {
    let changed = false;
    for (const b of this.bounties.values()) {
      if ((b.status === 'open' || b.status === 'accepted') && now >= b.expiresAt) {
        b.status = 'expired';
        this.refundBounty(b);
        changed = true;
      }
    }
    for (const [key, until] of this.killCooldowns) if (until <= now) this.killCooldowns.delete(key);
    return changed;
  }

  private bountyCreate(p: Player, msg: Extract<PlatformClientMsg, { t: 'bounty'; op: 'create' }>): boolean {
    const now = this.now;
    const activeByCreator = [...this.bounties.values()].filter(b =>
      b.creatorCharId === p.characterId && (b.status === 'open' || b.status === 'accepted'));
    if (activeByCreator.length >= 5) return this.refuse(p, 'bounty', 'limit');
    if (msg.rewardGold > 0 && p.bag.gold < msg.rewardGold) return this.refuse(p, 'bounty', 'gold');
    let rewardItem: BagStack | undefined;
    if (msg.rewardItemIndex !== undefined) {
      const stack = p.bag.slots[msg.rewardItemIndex];
      if (!stack) return this.refuse(p, 'bounty', 'missing');
      rewardItem = clonePlatformStack(stack);
    }
    if (msg.kind === 'kill') {
      const target = msg.targetName?.trim() ?? '';
      if (!target || target.toLowerCase() === p.name.toLowerCase()) return this.refuse(p, 'bounty', 'self');
      if (activeByCreator.some(b => b.kind === 'kill' && b.targetName?.toLowerCase() === target.toLowerCase()))
        return this.refuse(p, 'bounty', 'exists');
    }
    if (msg.kind === 'collect' && (!msg.item || !msg.required)) return this.refuse(p, 'bounty', 'invalid');
    if (msg.rewardGold > 0) p.bag.gold -= msg.rewardGold;
    if (msg.rewardItemIndex !== undefined) p.bag.slots[msg.rewardItemIndex] = null;
    const bounty: StoredBounty = {
      id: this.nextIds.bounty++, kind: msg.kind, title: msg.title, description: msg.description,
      creatorCharId: p.characterId, creatorName: p.name,
      ...(msg.kind === 'kill' ? { targetName: msg.targetName!.trim() } : { item: msg.item, required: msg.required }),
      rewardGold: msg.rewardGold, ...(rewardItem ? { rewardItem } : {}),
      createdAt: now, expiresAt: now + BOUNTY_DURATION_MS, status: 'open',
    };
    this.bounties.set(bounty.id, bounty);
    this.host.commitInventory(p);
    this.broadcast();
    return true;
  }

  private canAccept(p: Player, b: StoredBounty, now: number): PlatformErrorReason | null {
    if (b.status !== 'open') return 'notFound';
    if (b.creatorCharId === p.characterId) return 'self';
    if (b.kind === 'kill') {
      if (b.targetName?.toLowerCase() === p.name.toLowerCase()) return 'self';
      if (this.sameAlliance(p.characterId, b.creatorCharId)) return 'sameAlliance';
      if (this.host.sameParty(p.characterId, b.creatorCharId)) return 'sameParty';
      const until = this.killCooldowns.get(`${p.characterId}:${b.targetName?.toLowerCase() ?? ''}`);
      if (until !== undefined && until > now) return 'cooldown';
      const acceptedKills = [...this.bounties.values()].filter(x => x.kind === 'kill' && x.status === 'accepted' && x.acceptorCharId === p.characterId).length;
      if (acceptedKills >= 3) return 'limit';
    } else {
      const acceptedCollect = [...this.bounties.values()].filter(x => x.kind === 'collect' && x.status === 'accepted' && x.acceptorCharId === p.characterId).length;
      if (acceptedCollect >= 5) return 'limit';
    }
    return null;
  }

  private bountyAccept(p: Player, id: number): boolean {
    this.expireBounties(this.now);
    const b = this.bounties.get(id);
    if (!b) return this.refuse(p, 'bounty', 'notFound');
    const problem = this.canAccept(p, b, this.now);
    if (problem) return this.refuse(p, 'bounty', problem);
    b.status = 'accepted';
    b.acceptorCharId = p.characterId;
    b.acceptorName = p.name;
    b.acceptedAt = this.now;
    this.broadcast();
    return true;
  }

  private bountyAbandon(p: Player, id: number): boolean {
    const b = this.bounties.get(id);
    if (!b || b.status !== 'accepted' || b.acceptorCharId !== p.characterId) return this.refuse(p, 'bounty', 'notFound');
    b.status = 'open';
    b.acceptorCharId = undefined; b.acceptorName = undefined; b.acceptedAt = undefined;
    this.broadcast();
    return true;
  }

  private bountySubmit(p: Player, id: number): boolean {
    const b = this.bounties.get(id);
    if (!b || b.status !== 'accepted' || b.acceptorCharId !== p.characterId || b.kind !== 'collect' || !b.item || !b.required)
      return this.refuse(p, 'bounty', 'notFound');
    const copy = { gold: p.bag.gold, slots: cloneSlots(p.bag.slots), ...(p.bag.capacity ? { capacity: p.bag.capacity } : {}) };
    if (!takeFromBagCopy(copy, b.item as ItemId, b.required)) return this.refuse(p, 'bounty', 'missing');
    p.bag.slots = copy.slots;
    b.status = 'completed';
    b.completedBy = p.name;
    b.completedAt = this.now;
    this.payBounty(b, p.characterId, p.name);
    this.host.commitInventory(p);
    this.notify(p, `委托「${b.title}」已交付，奖励已通过邮箱投递。`);
    this.broadcast();
    return true;
  }

  private bountyCancel(p: Player, id: number): boolean {
    const b = this.bounties.get(id);
    if (!b || b.creatorCharId !== p.characterId) return this.refuse(p, 'bounty', 'notFound');
    if (b.status !== 'open') return this.refuse(p, 'bounty', 'invalid');
    b.status = 'cancelled';
    this.refundBounty(b);
    this.broadcast();
    return true;
  }

  private bountyStateFor(p: Player, now: number): BountyState {
    const mine = p.characterId;
    const active: BountyView[] = [];
    const my: BountyView[] = [];
    const accepted: BountyView[] = [];
    const history: BountyView[] = [];
    for (const b of [...this.bounties.values()].sort((a, c) => c.createdAt - a.createdAt)) {
      const relevant = b.creatorCharId === mine || b.acceptorCharId === mine;
      if (b.status === 'open' || b.status === 'accepted') active.push(this.bountyView(b, p, now));
      if (b.creatorCharId === mine) my.push(this.bountyView(b, p, now));
      if (b.acceptorCharId === mine && (b.status === 'accepted' || b.status === 'completed')) accepted.push(this.bountyView(b, p, now));
      if (relevant && (b.status === 'completed' || b.status === 'cancelled' || b.status === 'expired') && history.length < 30)
        history.push(this.bountyView(b, p, now));
    }
    return { bounties: active.slice(0, 100), mine: my.slice(0, 40), accepted: accepted.slice(0, 20), history, serverNow: now };
  }

  private bountyView(b: StoredBounty, p: Player, now: number): BountyView {
    const acceptedByMe = b.status === 'accepted' && b.acceptorCharId === p.characterId;
    const problem = b.status === 'open' ? this.canAccept(p, b, now) : 'notFound';
    return {
      id: b.id, kind: b.kind, title: b.title, description: b.description, creatorName: b.creatorName,
      mine: b.creatorCharId === p.characterId,
      ...(b.targetName ? { targetName: b.targetName } : {}),
      ...(b.item ? { item: b.item as BountyView['item'] } : {}),
      ...(b.required !== undefined ? { required: b.required } : {}),
      rewardGold: b.rewardGold, ...(b.rewardItem ? { rewardItem: clonePlatformStack(b.rewardItem) } : {}),
      createdAt: b.createdAt, expiresAt: b.expiresAt, status: b.status,
      ...(b.acceptorName ? { acceptorName: b.acceptorName } : {}),
      acceptedByMe,
      canAccept: b.status === 'open' && problem === null,
      canCancel: b.status === 'open' && b.creatorCharId === p.characterId,
      canAbandon: acceptedByMe,
      canSubmit: acceptedByMe && b.kind === 'collect',
      ...(b.completedBy ? { completedBy: b.completedBy } : {}),
      ...(b.completedAt !== undefined ? { completedAt: b.completedAt } : {}),
    };
  }

  /** 玩家在野外被另一名玩家实际击杀时调用。主城/安全区、单挑和同联盟击杀不计。 */
  onPvpKill(killer: { characterId: number; name: string; x: number; z: number },
    victim: { characterId: number; name: string; x: number; z: number }, now: number): void {
    if (this.host.inSafeZone(killer.x, killer.z) || this.host.inSafeZone(victim.x, victim.z)) return;
    let changed = this.settleWars(now);
    const killerAlliance = this.memberships.get(killer.characterId);
    const victimAlliance = this.memberships.get(victim.characterId);
    if (killerAlliance !== undefined && victimAlliance !== undefined && killerAlliance !== victimAlliance) {
      let warKill = false;
      for (const war of this.wars.values()) {
        if (war.ended || now < war.startedAt || now >= war.endsAt) continue;
        if (war.attackerId === killerAlliance && war.defenderId === victimAlliance) { war.attackerScore++; changed = true; warKill = true; }
        else if (war.defenderId === killerAlliance && war.attackerId === victimAlliance) { war.defenderScore++; changed = true; warKill = true; }
      }
      let leagueKill = false;
      for (const match of this.leagueMatches.values()) {
        if (match.status !== 'live' || now < match.startsAt || now >= match.endsAt) continue;
        const key = String(killer.characterId);
        if (match.aId === killerAlliance && match.bId === victimAlliance) {
          match.aScore++; match.aKills[key] = (match.aKills[key] ?? 0) + 1; changed = true; leagueKill = true;
        } else if (match.bId === killerAlliance && match.aId === victimAlliance) {
          match.bScore++; match.bKills[key] = (match.bKills[key] ?? 0) + 1; changed = true; leagueKill = true;
        }
      }
      const alliance = this.alliances.get(killerAlliance);
      const member = alliance?.members.find(m => m.characterId === killer.characterId);
      const kp = this.host.playerByCharacter(killer.characterId);
      const vp = this.host.playerByCharacter(victim.characterId);
      if (alliance && member && kp && vp && this.isEffective(member, now)) {
        this.resetMemberDay(member, allianceDayKey(now));
        const pairKey = String(victim.characterId);
        const valid = vp.level >= kp.level - ALLIANCE_PVP_LEVEL_GAP && (member.pairCooldown[pairKey] ?? 0) <= now;
        if (valid) {
          member.pairCooldown[pairKey] = now + ALLIANCE_PVP_PAIR_COOLDOWN_MS;
          this.progressTask(alliance, member, 'pvp', 1, now);
          const xp = Math.min(ALLIANCE_PVP_XP, Math.max(0, ALLIANCE_PVP_DAILY_CAP - member.dayPvpXp));
          if (xp > 0) { member.dayPvpXp += xp; this.addAllianceXp(alliance, xp, now); }
          const rep = this.addReputation(alliance, member, 5, now);
          if (xp > 0 || rep > 0) {
            this.notify(kp, `野战击杀有效：联盟 +${xp} 经验，你获得 ${rep} 声望。`);
            this.dirty = true;
          }
        }
      }
      if (warKill || leagueKill) {
        this.progressTask(alliance!, member!, 'war', 1, now);
        if (member) {
          const xp = Math.min(ALLIANCE_WAR_KILL_XP, Math.max(0, ALLIANCE_WAR_KILL_DAILY_CAP - member.dayWarXp));
          if (xp > 0) { member.dayWarXp += xp; this.addAllianceXp(alliance!, xp, now); }
          const rep = this.addReputation(alliance!, member, 10, now);
          if (kp && (xp > 0 || rep > 0)) this.notify(kp, `战功击杀：联盟 +${xp} 经验，你获得 ${rep} 声望。`);
        }
        this.dirty = true;
      }
    }
    for (const b of this.bounties.values()) {
      if (b.kind !== 'kill' || b.status !== 'accepted' || b.acceptorCharId !== killer.characterId) continue;
      if (b.targetName?.toLowerCase() !== victim.name.toLowerCase()) continue;
      if (b.creatorCharId === killer.characterId) continue;
      b.status = 'completed';
      b.completedBy = killer.name;
      b.completedAt = now;
      this.payBounty(b, killer.characterId, killer.name);
      this.killCooldowns.set(`${killer.characterId}:${victim.name.toLowerCase()}`, now + BOUNTY_KILL_COOLDOWN_MS);
      changed = true;
      const kp = this.host.playerByCharacter(killer.characterId);
      if (kp) this.notify(kp, `击杀悬赏「${b.title}」已完成，奖励已通过邮箱投递。`);
    }
    if (changed) this.broadcast();
  }

  // ---- 联盟 ----

  private handleAlliance(p: Player, msg: Extract<PlatformClientMsg, { t: 'alliance' }>): boolean {
    switch (msg.op) {
      case 'create': return this.allianceCreate(p, msg.name, msg.tag, msg.motto ?? '', msg.joinMode ?? 'open');
      case 'join': return this.allianceJoin(p, msg.id, msg.note ?? '');
      case 'cancelJoin': return this.allianceCancelJoin(p, msg.id);
      case 'setJoinMode': return this.allianceSetJoinMode(p, msg.joinMode);
      case 'review': return this.allianceReview(p, msg.characterId, msg.accept);
      case 'leave': return this.allianceLeave(p);
      case 'disband': return this.allianceDisband(p);
      case 'kick': return this.allianceKick(p, msg.characterId);
      case 'appoint': return this.allianceAppoint(p, msg.characterId, msg.role);
      case 'donate': return this.allianceDonate(p, msg.amount);
      case 'chat': return this.allianceChat(p, msg.text);
      case 'war': return this.allianceWar(p, msg.targetId);
      case 'buyShop': return this.allianceBuyShop(p, msg.item);
    }
  }

  /** 查询角色当前所属联盟编号，供世界过滤联盟 Boss 的索敌与伤害。 */
  allianceIdOf(characterId: number): number | undefined {
    return this.memberships.get(characterId);
  }

  private myAlliance(charId: number): StoredAlliance | undefined {
    const id = this.memberships.get(charId);
    return id === undefined ? undefined : this.alliances.get(id);
  }

  private removeApplicationsForChar(charId: number): void {
    for (const alliance of this.alliances.values()) {
      alliance.applications = alliance.applications.filter(app => app.characterId !== charId);
    }
  }

  private hasPendingApplication(charId: number): boolean {
    for (const alliance of this.alliances.values()) {
      if (alliance.applications.some(app => app.characterId === charId)) return true;
    }
    return false;
  }

  private allianceCreate(p: Player, rawName: string, rawTag: string, motto: string, joinMode: AllianceJoinMode): boolean {
    if (this.memberships.has(p.characterId)) return this.refuse(p, 'alliance', 'owned');
    if (p.level < ALLIANCE_CREATE_LEVEL) return this.refuse(p, 'alliance', 'level');
    if (p.bag.gold < ALLIANCE_CREATE_COST) return this.refuse(p, 'alliance', 'gold');
    if (!validAllianceName(rawName) || !validAllianceTag(rawTag)) return this.refuse(p, 'alliance', 'invalid');
    const name = rawName.trim(), tag = rawTag.trim();
    if ([...this.alliances.values()].some(a => a.name.toLowerCase() === name.toLowerCase() || a.tag.toLowerCase() === tag.toLowerCase()))
      return this.refuse(p, 'alliance', 'exists');
    if (this.alliances.size >= 100) return this.refuse(p, 'alliance', 'limit');
    p.bag.gold -= ALLIANCE_CREATE_COST;
    const now = this.now;
    this.removeApplicationsForChar(p.characterId);
    const alliance: StoredAlliance = {
      id: this.nextIds.alliance++, name, tag, motto, leaderCharId: p.characterId, level: 1, xp: 0, funds: 0,
      createdAt: now, joinMode: joinMode === 'approval' ? 'approval' : 'open',
      members: [this.newMember(p.characterId, p.name, p.level, 'leader', now)],
      applications: [],
      chat: [],
      points: 0, seasonPoints: 0, wins: 0, draws: 0, losses: 0, boss: null, reports: [],
    };
    this.alliances.set(alliance.id, alliance);
    this.memberships.set(p.characterId, alliance.id);
    this.host.commitInventory(p);
    this.notify(p, `联盟「${name}」创建成功，先去联盟页捐一点资金就能宣战。`);
    this.broadcast();
    return true;
  }

  private allianceJoin(p: Player, id: number, note: string): boolean {
    if (this.memberships.has(p.characterId)) return this.refuse(p, 'alliance', 'owned');
    const alliance = this.alliances.get(id);
    if (!alliance) return this.refuse(p, 'alliance', 'notFound');
    if (alliance.members.length >= allianceMemberCap(alliance.level)) return this.refuse(p, 'alliance', 'cap');
    const now = this.now;
    if (alliance.joinMode === 'approval') {
      if (alliance.applications.some(app => app.characterId === p.characterId) || this.hasPendingApplication(p.characterId))
        return this.refuse(p, 'alliance', 'pending');
      if (alliance.applications.length >= ALLIANCE_PENDING_LIMIT) return this.refuse(p, 'alliance', 'limit');
      alliance.applications.push({ characterId: p.characterId, name: p.name, level: p.level,
        note: note.trim().slice(0, ALLIANCE_APPLY_NOTE_MAX), createdAt: now });
      this.notify(p, `已向联盟「${alliance.name}」提交入盟申请，等待盟主或副盟主审核。`);
      this.broadcast();
      return true;
    }
    this.removeApplicationsForChar(p.characterId);
    alliance.members.push(this.newMember(p.characterId, p.name, p.level, 'member', now));
    this.memberships.set(p.characterId, alliance.id);
    this.pushAllianceSystem(alliance, `${p.name} 加入了联盟。`, now);
    this.notify(p, `已加入联盟「${alliance.name}」。`);
    this.broadcast();
    return true;
  }

  private allianceCancelJoin(p: Player, id: number): boolean {
    const alliance = this.alliances.get(id);
    if (!alliance) return this.refuse(p, 'alliance', 'notFound');
    const before = alliance.applications.length;
    alliance.applications = alliance.applications.filter(app => app.characterId !== p.characterId);
    if (alliance.applications.length === before) return this.refuse(p, 'alliance', 'notFound');
    this.notify(p, `已取消对「${alliance.name}」的入盟申请。`);
    this.broadcast();
    return true;
  }

  private allianceSetJoinMode(p: Player, joinMode: AllianceJoinMode): boolean {
    const alliance = this.myAlliance(p.characterId);
    if (!alliance) return this.refuse(p, 'alliance', 'noAlliance');
    if (alliance.leaderCharId !== p.characterId) return this.refuse(p, 'alliance', 'permission');
    const next: AllianceJoinMode = joinMode === 'approval' ? 'approval' : 'open';
    if (alliance.joinMode === next) return true;
    alliance.joinMode = next;
    this.pushAllianceSystem(alliance, `联盟加入方式已改为${next === 'open' ? '开放加入' : '需要审核'}。`, this.now);
    this.broadcast();
    return true;
  }

  private allianceReview(p: Player, characterId: number, accept: boolean): boolean {
    const alliance = this.myAlliance(p.characterId);
    if (!alliance) return this.refuse(p, 'alliance', 'noAlliance');
    const me = alliance.members.find(m => m.characterId === p.characterId);
    if (!me || me.role === 'member') return this.refuse(p, 'alliance', 'permission');
    const app = alliance.applications.find(item => item.characterId === characterId);
    if (!app) return this.refuse(p, 'alliance', 'notFound');
    const now = this.now;
    if (accept) {
      if (this.memberships.has(characterId)) {
        alliance.applications = alliance.applications.filter(item => item.characterId !== characterId);
        this.broadcast();
        return true;
      }
      if (alliance.members.length >= allianceMemberCap(alliance.level)) return this.refuse(p, 'alliance', 'cap');
      alliance.applications = alliance.applications.filter(item => item.characterId !== characterId);
      this.removeApplicationsForChar(characterId);
      alliance.members.push(this.newMember(characterId, app.name, app.level, 'member', now));
      this.memberships.set(characterId, alliance.id);
      this.pushAllianceSystem(alliance, `${app.name} 通过了入盟申请。`, now);
      const applicant = this.host.playerByCharacter(characterId);
      if (applicant) this.notify(applicant, `你加入联盟「${alliance.name}」的申请已通过。`);
    } else {
      alliance.applications = alliance.applications.filter(item => item.characterId !== characterId);
      const applicant = this.host.playerByCharacter(characterId);
      if (applicant) this.notify(applicant, `你加入联盟「${alliance.name}」的申请未通过。`);
    }
    this.broadcast();
    return true;
  }

  private allianceLeave(p: Player): boolean {
    const alliance = this.myAlliance(p.characterId);
    if (!alliance) return this.refuse(p, 'alliance', 'noAlliance');
    const member = alliance.members.find(m => m.characterId === p.characterId);
    if (!member) return this.refuse(p, 'alliance', 'noAlliance');
    if (member.role === 'leader') return this.refuse(p, 'alliance', 'permission');
    alliance.members = alliance.members.filter(m => m.characterId !== p.characterId);
    this.memberships.delete(p.characterId);
    this.pushAllianceSystem(alliance, `${p.name} 离开了联盟。`, this.now);
    this.broadcast();
    return true;
  }

  private allianceDisband(p: Player): boolean {
    const alliance = this.myAlliance(p.characterId);
    if (!alliance) return this.refuse(p, 'alliance', 'noAlliance');
    if (alliance.leaderCharId !== p.characterId) return this.refuse(p, 'alliance', 'permission');
    for (const app of alliance.applications) {
      const applicant = this.host.playerByCharacter(app.characterId);
      if (applicant) this.notify(applicant, `联盟「${alliance.name}」已解散。`);
    }
    for (const m of alliance.members) this.memberships.delete(m.characterId);
    for (const war of this.wars.values()) {
      if (war.ended || (war.attackerId !== alliance.id && war.defenderId !== alliance.id)) continue;
      war.ended = true; war.winner = 'draw';
    }
    this.alliances.delete(alliance.id);
    this.broadcast();
    return true;
  }

  private allianceKick(p: Player, characterId: number): boolean {
    const alliance = this.myAlliance(p.characterId);
    if (!alliance) return this.refuse(p, 'alliance', 'noAlliance');
    if (alliance.leaderCharId !== p.characterId) return this.refuse(p, 'alliance', 'permission');
    if (characterId === p.characterId) return this.refuse(p, 'alliance', 'self');
    const target = alliance.members.find(m => m.characterId === characterId);
    if (!target) return this.refuse(p, 'alliance', 'notFound');
    if (target.role === 'leader') return this.refuse(p, 'alliance', 'permission');
    alliance.members = alliance.members.filter(m => m.characterId !== characterId);
    this.memberships.delete(characterId);
    this.pushAllianceSystem(alliance, `${p.name} 将 ${target.name} 移出了联盟。`, this.now);
    this.broadcast();
    return true;
  }

  private allianceAppoint(p: Player, characterId: number, role: 'officer' | 'member'): boolean {
    const alliance = this.myAlliance(p.characterId);
    if (!alliance) return this.refuse(p, 'alliance', 'noAlliance');
    if (alliance.leaderCharId !== p.characterId) return this.refuse(p, 'alliance', 'permission');
    if (characterId === p.characterId) return this.refuse(p, 'alliance', 'self');
    const target = alliance.members.find(m => m.characterId === characterId);
    if (!target) return this.refuse(p, 'alliance', 'notFound');
    if (target.role === 'leader') return this.refuse(p, 'alliance', 'permission');
    target.role = role;
    this.pushAllianceSystem(alliance, `${target.name} 被任命为${role === 'officer' ? '副盟主' : '成员'}。`, this.now);
    this.broadcast();
    return true;
  }

  private allianceDonate(p: Player, amount: number): boolean {
    const alliance = this.myAlliance(p.characterId);
    if (!alliance) return this.refuse(p, 'alliance', 'noAlliance');
    if (p.bag.gold < amount) return this.refuse(p, 'alliance', 'gold');
    const member = alliance.members.find(m => m.characterId === p.characterId);
    if (!member) return this.refuse(p, 'alliance', 'noAlliance');
    const now = this.now;
    p.bag.gold -= amount;
    alliance.funds += amount;
    member.contributed += amount;
    this.resetMemberDay(member, allianceDayKey(now));
    member.weekContributed += amount;
    let xp = 0;
    if (this.isEffective(member, now)) {
      xp = Math.min(allianceDonateXp(amount), Math.max(0, ALLIANCE_DONATE_DAILY_XP_CAP - member.dayDonateXp));
      if (xp > 0) {
        member.dayDonateXp += xp;
        this.addAllianceXp(alliance, xp, now);
      }
    }
    this.progressTask(alliance, member, 'donate', amount, now);
    this.host.commitInventory(p);
    this.notify(p, `已向联盟捐赠 ${amount} 金币${xp > 0 ? `，联盟获得 ${xp} 经验` : ''}。`);
    this.broadcast();
    return true;
  }

  private pushAllianceSystem(alliance: StoredAlliance, text: string, now: number): void {
    alliance.chat.push({ id: this.nextIds.chat++, characterId: 0, name: '系统', text, at: now });
    if (alliance.chat.length > 80) alliance.chat.splice(0, alliance.chat.length - 80);
  }

  private allianceChat(p: Player, text: string): boolean {
    const alliance = this.myAlliance(p.characterId);
    if (!alliance) return this.refuse(p, 'alliance', 'noAlliance');
    alliance.chat.push({ id: this.nextIds.chat++, characterId: p.characterId, name: p.name, text, at: this.now });
    if (alliance.chat.length > 80) alliance.chat.splice(0, alliance.chat.length - 80);
    this.broadcast();
    return true;
  }

  private allianceWar(p: Player, targetId: number): boolean {
    const alliance = this.myAlliance(p.characterId);
    if (!alliance) return this.refuse(p, 'alliance', 'noAlliance');
    const member = alliance.members.find(m => m.characterId === p.characterId);
    if (!member || member.role === 'member') return this.refuse(p, 'alliance', 'permission');
    if (targetId === alliance.id) return this.refuse(p, 'alliance', 'self');
    const target = this.alliances.get(targetId);
    if (!target) return this.refuse(p, 'alliance', 'notFound');
    if (alliance.funds < ALLIANCE_WAR_COST) return this.refuse(p, 'alliance', 'funds');
    for (const w of this.wars.values()) {
      if (w.ended) continue;
      const pair = (w.attackerId === alliance.id && w.defenderId === target.id) || (w.attackerId === target.id && w.defenderId === alliance.id);
      if (pair) return this.refuse(p, 'alliance', 'war');
    }
    const active = [...this.wars.values()].filter(w => !w.ended && (w.attackerId === alliance.id || w.defenderId === alliance.id)).length;
    if (active >= 2) return this.refuse(p, 'alliance', 'limit');
    const now = this.now;
    alliance.funds -= ALLIANCE_WAR_COST;
    const war: StoredWar = {
      id: this.nextIds.war++, attackerId: alliance.id, defenderId: target.id, attackerScore: 0, defenderScore: 0,
      startedAt: now, endsAt: now + ALLIANCE_WAR_MS, pot: ALLIANCE_WAR_COST, ended: false,
    };
    this.wars.set(war.id, war);
    const text = `联盟「${alliance.name}」向「${target.name}」宣战，24 小时内野外击杀决定胜负，奖池 ${ALLIANCE_WAR_COST} 金币。`;
    this.pushAllianceSystem(alliance, text, now);
    this.pushAllianceSystem(target, `联盟「${alliance.name}」向本盟宣战，野外击杀敌方成员可累积战功。`, now);
    this.broadcast();
    return true;
  }

  // ---- 联盟成长 ----

  private resetMemberDay(member: StoredMember, day: string): void {
    if (member.dayKey === day) return;
    member.dayKey = day;
    member.dayProgress = {};
    member.dayClaimed = [];
    member.dayDonateXp = 0;
    member.dayPvpXp = 0;
    member.dayWarXp = 0;
    member.shopBought = {};
    member.bossDamage = 0;
  }

  private resetMemberWeek(member: StoredMember, week: number): void {
    const key = String(week);
    if (member.weekKey === key) return;
    member.weekKey = key;
    member.weekReputation = 0;
    member.weekContributed = 0;
  }

  private isEffective(member: StoredMember, now: number): boolean {
    return now - member.joinedAt >= ALLIANCE_JOIN_EFFECTIVE_MS;
  }

  private addAllianceXp(alliance: StoredAlliance, xp: number, now: number): void {
    if (xp <= 0) return;
    const before = alliance.level;
    alliance.xp += Math.floor(xp);
    alliance.level = allianceLevelForXp(alliance.xp).level;
    if (alliance.level > before) {
      this.pushAllianceSystem(alliance, `联盟升至 ${alliance.level} 级，成员上限提升至 ${allianceMemberCap(alliance.level)} 人。`, now);
    }
  }

  private addReputation(alliance: StoredAlliance, member: StoredMember, amount: number, now: number): number {
    if (amount <= 0) return 0;
    this.resetMemberWeek(member, allianceWeekIndex(now));
    const bonus = allianceWelfare(alliance.level).reputationPercent / 100;
    const total = Math.floor(amount * (1 + bonus));
    const room = Math.max(0, ALLIANCE_REPUTATION_WEEKLY_CAP - member.weekReputation);
    const gained = Math.min(total, room);
    member.reputation += gained;
    member.weekReputation += gained;
    return gained;
  }

  private progressTask(alliance: StoredAlliance, member: StoredMember, kind: AllianceTaskKind, amount: number, now: number): void {
    if (alliance.level < ALLIANCE_TASK_LEVEL) return;
    const day = allianceDayKey(now);
    this.resetMemberDay(member, day);
    this.resetMemberWeek(member, allianceWeekIndex(now));
    const tasks = rollAllianceTasks(member.characterId, day);
    if (!tasks.includes(kind) || member.dayClaimed.includes(kind)) return;
    const target = ALLIANCE_TASK_DEFS[kind].target;
    const before = member.dayProgress[kind] ?? 0;
    const next = Math.min(target, before + amount);
    if (next === before) return;
    member.dayProgress[kind] = next;
    this.dirty = true;
    if (next < target) return;
    member.dayClaimed.push(kind);
    const gained = this.addReputation(alliance, member, ALLIANCE_TASK_REPUTATION, now);
    const cleared = tasks.every(k => member.dayClaimed.includes(k));
    let xp = 0;
    if (cleared && this.isEffective(member, now)) {
      xp = ALLIANCE_TASK_CLEAR_XP;
      this.addAllianceXp(alliance, xp, now);
    }
    const player = this.host.playerByCharacter(member.characterId);
    if (player) {
      this.notify(player, `联盟任务「${ALLIANCE_TASK_DEFS[kind].name}」完成，获得 ${gained} 声望${cleared ? `；今日 ${ALLIANCE_TASK_COUNT} 项全部完成，联盟获得 ${xp} 经验` : ''}。`);
    }
  }

  onMonsterKill(p: Player, now: number): void {
    const alliance = this.myAlliance(p.characterId);
    const member = alliance?.members.find(m => m.characterId === p.characterId);
    if (!alliance || !member) return;
    this.progressTask(alliance, member, 'hunt', 1, now);
  }

  onGather(p: Player, count: number, now: number): void {
    if (count <= 0) return;
    const alliance = this.myAlliance(p.characterId);
    const member = alliance?.members.find(m => m.characterId === p.characterId);
    if (!alliance || !member) return;
    this.progressTask(alliance, member, 'gather', count, now);
  }

  onBountyDelivered(p: Player, now: number): void {
    const alliance = this.myAlliance(p.characterId);
    const member = alliance?.members.find(m => m.characterId === p.characterId);
    if (!alliance || !member) return;
    this.progressTask(alliance, member, 'bounty', 1, now);
  }

  /** 成员对联盟 Boss 造成伤害时调用，只计入入盟满 24 小时的有效成员。 */
  onAllianceBossDamage(characterId: number, damage: number, now: number): void {
    const alliance = this.myAlliance(characterId);
    const boss = alliance?.boss;
    if (!alliance || !boss || boss.settled || boss.dayKey !== allianceDayKey(now)) return;
    const member = alliance.members.find(m => m.characterId === characterId);
    if (!member || !this.isEffective(member, now)) return;
    const amount = Math.max(0, Math.floor(damage));
    if (amount <= 0) return;
    boss.hp = Math.max(0, boss.hp - amount);
    const entry = boss.damage.find(d => d.characterId === characterId);
    if (entry) entry.damage += amount;
    else boss.damage.push({ characterId, name: member.name, damage: amount });
    member.bossDamage += amount;
    this.progressTask(alliance, member, 'boss', 1, now);
    this.dirty = true;
    if (boss.hp <= 0) this.settleBoss(alliance, true, now);
  }

  /** 供 World 应用经验、金币与休息回复加成。 */
  memberWelfare(characterId: number): AllianceWelfare | null {
    const alliance = this.myAlliance(characterId);
    return alliance ? allianceWelfare(alliance.level) : null;
  }

  allianceXpBonus(characterId: number): number {
    return (this.memberWelfare(characterId)?.xpPercent ?? 0) / 100;
  }

  allianceGoldBonus(characterId: number): number {
    return (this.memberWelfare(characterId)?.goldPercent ?? 0) / 100;
  }

  /** L12 起本村与营火休息回复加成，L12 为 10%，之后每级 +2%，封顶 30%。 */
  allianceRestBonus(characterId: number): number {
    const alliance = this.myAlliance(characterId);
    if (!alliance || alliance.level < ALLIANCE_REST_LEVEL) return 0;
    return Math.min(0.3, 0.1 + (alliance.level - ALLIANCE_REST_LEVEL) * 0.02);
  }

  /** 由 World 定期调用，处理联赛、联盟 Boss、分红和赛季结算。 */
  tick(now: number): void {
    let changed = this.expireAll(now);
    changed = this.leagueTick(now) || changed;
    changed = this.bossTick(now) || changed;
    changed = this.dividendTick(now) || changed;
    if (changed || this.dirty) {
      this.dirty = false;
      this.broadcast();
    }
  }

  private leagueTick(now: number): boolean {
    let changed = false;
    const season = allianceSeasonIndex(now);
    if (this.seasonIndex !== season) {
      if (this.seasonIndex >= 0) changed = this.settleSeason(this.seasonIndex, now) || changed;
      this.seasonIndex = season;
      for (const alliance of this.alliances.values()) {
        alliance.points = 0;
        alliance.seasonPoints = 0;
        alliance.wins = 0;
        alliance.draws = 0;
        alliance.losses = 0;
      }
      for (const [id, match] of this.leagueMatches) if (match.season !== season) this.leagueMatches.delete(id);
      changed = true;
    }
    const win = allianceLeagueWindow(now);
    if (win) {
      const day = allianceDayKey(now);
      if (this.leaguePlannedDay !== day) {
        this.planLeagueDay(day, win);
        this.leaguePlannedDay = day;
        changed = true;
      }
      for (const match of this.leagueMatches.values()) {
        if (match.status === 'scheduled' && now >= match.startsAt && now < match.endsAt) {
          match.status = 'live';
          changed = true;
        }
      }
    }
    for (const match of this.leagueMatches.values()) {
      if (match.status !== 'ended' && now >= match.endsAt) {
        this.settleLeagueMatch(match, now);
        changed = true;
      }
    }
    return changed;
  }

  private planLeagueDay(day: string, win: { round: number; startsAt: number; endsAt: number }): void {
    const dayNumber = Math.floor((beijingDayStart(day) + 8 * 60 * 60 * 1000) / 86_400_000);
    const week = allianceWeekIndex(beijingDayStart(day) + 12 * 60 * 60 * 1000);
    const season = Math.floor(week / ALLIANCE_LEAGUE_SEASON_WEEKS);
    const eligible = [...this.alliances.values()]
      .filter(alliance => alliance.level >= ALLIANCE_LEAGUE_LEVEL && alliance.members.length >= ALLIANCE_LEAGUE_MIN_MEMBERS)
      .sort((a, b) => a.level - b.level || a.id - b.id);
    const rest = [...eligible];
    while (rest.length) {
      const a = rest.shift()!;
      const index = rest.findIndex(b => b.level - a.level <= 5);
      const b = index >= 0 ? rest.splice(index, 1)[0]! : null;
      const match: StoredLeagueMatch = {
        id: this.nextIds.match++, season, week, round: win.round, dayKey: day,
        aId: a.id, bId: b?.id ?? 0, aScore: 0, bScore: 0, startsAt: win.startsAt, endsAt: win.endsAt,
        status: 'scheduled', aKills: {}, bKills: {},
      };
      this.leagueMatches.set(match.id, match);
      void dayNumber;
    }
  }

  private settleLeagueMatch(match: StoredLeagueMatch, now: number): void {
    match.status = 'ended';
    const a = this.alliances.get(match.aId);
    const b = match.bId ? this.alliances.get(match.bId) : undefined;
    const roundLabel = `联赛第 ${match.week * 2 + match.round} 轮`;
    if (!b) {
      match.result = 'bye';
      if (a) {
        a.points += 1;
        a.seasonPoints += 1;
        this.pushReport(a, 'league', `${roundLabel} · 轮空`, '本轮没有匹配到对手，获得 1 积分。', now, []);
      }
      return;
    }
    match.result = match.aScore > match.bScore ? 'a' : match.bScore > match.aScore ? 'b' : 'draw';
    const side = (alliance: StoredAlliance | undefined, mine: 'a' | 'b') => {
      if (!alliance) return;
      const win = match.result === mine;
      const draw = match.result === 'draw';
      const points = win ? ALLIANCE_LEAGUE_WIN_POINTS : draw ? ALLIANCE_LEAGUE_DRAW_POINTS : 0;
      alliance.points += points;
      alliance.seasonPoints += points;
      if (win) alliance.wins++;
      else if (draw) alliance.draws++;
      else alliance.losses++;
      const kills = mine === 'a' ? match.aKills : match.bKills;
      const rep = win ? ALLIANCE_LEAGUE_WIN_REP : ALLIANCE_LEAGUE_LOSS_REP;
      for (const key of Object.keys(kills)) {
        const member = alliance.members.find(m => String(m.characterId) === key);
        if (member && this.isEffective(member, now)) this.addReputation(alliance, member, rep, now);
      }
      const top = Object.entries(kills)
        .map(([key, value]) => `${alliance.members.find(m => String(m.characterId) === key)?.name ?? '成员'} ${value} 杀`)
        .slice(0, 5);
      const opponent = mine === 'a' ? b : a;
      const score = mine === 'a' ? `${match.aScore} : ${match.bScore}` : `${match.bScore} : ${match.aScore}`;
      this.pushReport(alliance, 'league', `${roundLabel} · ${win ? '胜' : draw ? '平' : '负'} ${opponent?.name ?? '未知联盟'}`,
        `比分 ${score}，积分 +${points}。`, now, top);
    };
    side(a, 'a');
    side(b, 'b');
  }

  private settleSeason(season: number, now: number): boolean {
    const ranked = [...this.alliances.values()].filter(a => a.seasonPoints > 0)
      .sort((a, b) => b.seasonPoints - a.seasonPoints || a.id - b.id);
    if (!ranked.length) return false;
    ranked.forEach((alliance, index) => {
      const gold = index === 0 ? 3000 : index < 3 ? 1500 : 500;
      const rep = index === 0 ? 200 : index < 3 ? 100 : 50;
      alliance.funds += gold;
      for (const member of alliance.members) {
        if (!this.isEffective(member, now)) continue;
        this.addReputation(alliance, member, rep, now);
        this.createSystemMail(member.characterId, member.name,
          `联盟「${alliance.name}」在第 ${season + 1} 赛季联赛排名第 ${index + 1}，奖励 ${gold} 金币已入盟库，并获得 ${rep} 声望。`, 0, []);
      }
      this.pushReport(alliance, 'league', `第 ${season + 1} 赛季结算 · 第 ${index + 1} 名`,
        `联盟获得 ${gold} 金币（已入盟库），有效成员获得 ${rep} 声望。`, now, []);
    });
    return true;
  }

  private bossTick(now: number): boolean {
    let changed = false;
    const win = allianceBossWindow(now);
    const day = allianceDayKey(now);
    for (const alliance of this.alliances.values()) {
      if (alliance.boss && !alliance.boss.settled && now >= alliance.boss.endsAt) {
        this.settleBoss(alliance, false, now);
        changed = true;
      }
      if (alliance.level < ALLIANCE_BOSS_LEVEL) continue;
      if (!win || now < win.startsAt || now >= win.endsAt) continue;
      if (alliance.boss && alliance.boss.dayKey === day) continue;
      const effective = alliance.members.filter(m => this.isEffective(m, now)).length;
      const maxHp = ALLIANCE_BOSS_BASE_HP + ALLIANCE_BOSS_HP_PER_MEMBER * effective;
      alliance.boss = {
        dayKey: day, maxHp, hp: maxHp, damage: [], startedAt: win.startsAt, endsAt: win.endsAt,
        settled: false, cleared: false,
      };
      this.host.spawnAllianceBoss?.(alliance.id, maxHp);
      this.pushAllianceSystem(alliance, '联盟 Boss 讨伐已开启，入盟满 24 小时的成员可在今晚 22:00 前参战。', now);
      changed = true;
    }
    return changed;
  }

  private settleBoss(alliance: StoredAlliance, cleared: boolean, now: number): void {
    const boss = alliance.boss;
    if (!boss || boss.settled) return;
    boss.settled = true;
    boss.cleared = cleared;
    const ranked = boss.damage.slice().sort((a, b) => b.damage - a.damage);
    ranked.forEach((entry, index) => {
      const member = alliance.members.find(m => m.characterId === entry.characterId);
      if (!member || !this.isEffective(member, now)) return;
      const base = index === 0 ? ALLIANCE_BOSS_RANK_REP[0] : index < 3 ? ALLIANCE_BOSS_RANK_REP[1]
        : index < 10 ? ALLIANCE_BOSS_RANK_REP[2] : ALLIANCE_BOSS_RANK_REP[3];
      let rep = this.addReputation(alliance, member, cleared ? base : Math.ceil(base / 2), now);
      if (cleared) rep += this.addReputation(alliance, member, ALLIANCE_BOSS_CLEAR_REP, now);
      const player = this.host.playerByCharacter(member.characterId);
      if (player) this.notify(player, `联盟 Boss 讨伐${cleared ? '成功' : '结束'}，你获得 ${rep} 声望。`);
    });
    if (cleared) this.addAllianceXp(alliance, ALLIANCE_BOSS_CLEAR_XP, now);
    const lines = ranked.slice(0, 5).map((entry, index) => `${index + 1}. ${entry.name} · ${entry.damage}`);
    this.pushReport(alliance, 'boss', `联盟 Boss · ${cleared ? '讨伐成功' : '未讨伐成功'}`,
      cleared ? '全盟获得额外声望与联盟经验。' : '按剩余血量结算，排名声望减半。', now, lines);
    this.host.despawnAllianceBoss?.(alliance.id);
  }

  private dividendTick(now: number): boolean {
    const week = allianceWeekIndex(now);
    if (this.dividendWeek === -1) {
      this.dividendWeek = week;
      return true;
    }
    if (week <= this.dividendWeek) return false;
    this.dividendWeek = week;
    for (const alliance of this.alliances.values()) {
      if (alliance.level < ALLIANCE_DIVIDEND_LEVEL) continue;
      const percent = allianceWelfare(alliance.level).dividendPercent;
      const pool = Math.floor((alliance.funds * percent) / 100);
      if (pool <= 0) continue;
      const eligible = alliance.members.filter(m => this.isEffective(m, now) &&
        now - m.joinedAt >= ALLIANCE_DIVIDEND_MEMBER_DAYS * 86_400_000 &&
        m.weekContributed > 0 && m.lastDividendWeek !== week);
      const total = eligible.reduce((sum, m) => sum + m.weekContributed, 0);
      if (!total) continue;
      let paid = 0;
      for (const member of eligible) {
        const share = Math.min(ALLIANCE_DIVIDEND_MEMBER_CAP, Math.floor((pool * member.weekContributed) / total));
        if (share <= 0) continue;
        member.lastDividendWeek = week;
        paid += share;
        this.createSystemMail(member.characterId, member.name, `联盟「${alliance.name}」本周分红，已按贡献占比发放。`, share, []);
      }
      if (paid > 0) {
        alliance.funds -= paid;
        this.pushReport(alliance, 'dividend', '每周盟库分红',
          `按本周贡献占比发放 ${paid} 金币，盟库保留 ${alliance.funds} 金币。`, now, []);
      }
    }
    return true;
  }

  private pushReport(alliance: StoredAlliance, kind: 'league' | 'war' | 'boss' | 'dividend',
    title: string, summary: string, at: number, lines: string[]): void {
    alliance.reports.push({ id: this.nextIds.report++, kind, title, summary, at, lines });
    const limit = kind === 'boss' ? ALLIANCE_BOSS_REPORT_LIMIT : ALLIANCE_WAR_REPORT_LIMIT;
    const same = alliance.reports.filter(report => report.kind === kind);
    if (same.length > limit) {
      const drop = new Set(same.slice(0, same.length - limit).map(report => report.id));
      alliance.reports = alliance.reports.filter(report => !drop.has(report.id));
    }
  }

  private allianceBuyShop(p: Player, item: ItemId): boolean {
    const alliance = this.myAlliance(p.characterId);
    if (!alliance) return this.refuse(p, 'alliance', 'noAlliance');
    if (alliance.level < ALLIANCE_SHOP_LEVEL) return this.refuse(p, 'alliance', 'level');
    const now = this.now;
    const member = alliance.members.find(m => m.characterId === p.characterId);
    if (!member) return this.refuse(p, 'alliance', 'noAlliance');
    const day = allianceDayKey(now);
    this.resetMemberDay(member, day);
    const good = rollAllianceShop(day).find(entry => entry.item === item);
    if (!good) return this.refuse(p, 'alliance', 'notFound');
    if ((member.shopBought[item] ?? 0) >= ALLIANCE_SHOP_LIMIT) return this.refuse(p, 'alliance', 'limit');
    const price = allianceShopPrice(good.price, alliance.level);
    if (member.reputation < price) return this.refuse(p, 'alliance', 'funds');
    if (!this.fitsInBag(p, { item, count: good.count })) return this.refuse(p, 'alliance', 'full');
    member.reputation -= price;
    member.shopBought[item] = (member.shopBought[item] ?? 0) + 1;
    putInBag(p.bag, item, good.count);
    this.host.commitInventory(p);
    this.notify(p, `兑换了 ${ITEMS[item].name} ×${good.count}，消耗 ${price} 声望。`);
    this.broadcast();
    return true;
  }

  private leagueMatchView(alliance: StoredAlliance, match: StoredLeagueMatch, now: number): AllianceLeagueMatchView {
    const mine = match.aId === alliance.id;
    const opponentId = mine ? match.bId : match.aId;
    const opponent = this.alliances.get(opponentId);
    const status: 'scheduled' | 'live' | 'ended' = match.status === 'ended' ? 'ended'
      : now >= match.startsAt && now < match.endsAt ? 'live' : 'scheduled';
    let result: 'win' | 'draw' | 'loss' | 'bye' | undefined;
    if (match.result === 'bye') result = 'bye';
    else if (match.result === 'draw') result = 'draw';
    else if (match.result === 'a' || match.result === 'b') result = (match.result === 'a') === mine ? 'win' : 'loss';
    return {
      id: match.id, round: match.week * 2 + match.round,
      opponentId, opponentName: opponent?.name ?? '未知联盟', opponentTag: opponent?.tag ?? '—',
      myScore: mine ? match.aScore : match.bScore, oppScore: mine ? match.bScore : match.aScore,
      startsAt: match.startsAt, endsAt: match.endsAt, status, ...(result ? { result } : {}),
    };
  }

  private leaderboardRow(alliance: StoredAlliance, rank: number, charId: number): AllianceLeaderboardView {
    return {
      id: alliance.id, name: alliance.name, tag: alliance.tag, level: alliance.level,
      memberCount: alliance.members.length, xp: alliance.xp, points: alliance.seasonPoints,
      rank, mine: alliance.members.some(m => m.characterId === charId),
    };
  }

  private settleWars(now: number): boolean {
    let changed = false;
    const systemMessages: { text: string; allianceId: number }[] = [];
    for (const war of this.wars.values()) {
      if (war.ended || now < war.endsAt) continue;
      war.ended = true;
      const attacker = this.alliances.get(war.attackerId);
      const defender = this.alliances.get(war.defenderId);
      if (war.attackerScore > war.defenderScore) {
        war.winner = 'attacker';
        if (attacker) attacker.funds += war.pot;
        systemMessages.push({ allianceId: war.attackerId, text: `对「${defender?.name ?? '对手'}」的宣战获胜，奖池 ${war.pot} 金币已入盟库。` });
        if (defender) systemMessages.push({ allianceId: war.defenderId, text: `对「${attacker?.name ?? '对手'}」的宣战落败。` });
      } else if (war.defenderScore > war.attackerScore) {
        war.winner = 'defender';
        if (defender) defender.funds += war.pot;
        systemMessages.push({ allianceId: war.defenderId, text: `击退「${attacker?.name ?? '对手'}」的宣战，奖池 ${war.pot} 金币已入盟库。` });
        if (attacker) systemMessages.push({ allianceId: war.attackerId, text: `对「${defender?.name ?? '对手'}」的宣战落败。` });
      } else {
        war.winner = 'draw';
        if (attacker) attacker.funds += war.pot;
        systemMessages.push({ allianceId: war.attackerId, text: `与「${defender?.name ?? '对手'}」的宣战平局，奖池 ${war.pot} 金币已退回。` });
      }
      changed = true;
    }
    if (changed) {
      for (const msg of systemMessages) {
        const alliance = this.alliances.get(msg.allianceId);
        if (alliance) this.pushAllianceSystem(alliance, msg.text, now);
      }
    }
    return changed;
  }

  private warView(w: StoredWar): AllianceWarView {
    const attacker = this.alliances.get(w.attackerId);
    const defender = this.alliances.get(w.defenderId);
    return {
      id: w.id,
      attackerId: w.attackerId, attackerName: attacker?.name ?? '已解散联盟', attackerTag: attacker?.tag ?? '—',
      defenderId: w.defenderId, defenderName: defender?.name ?? '已解散联盟', defenderTag: defender?.tag ?? '—',
      attackerScore: w.attackerScore, defenderScore: w.defenderScore,
      startedAt: w.startedAt, endsAt: w.endsAt, pot: w.pot, ended: w.ended,
      ...(w.winner ? { winner: w.winner } : {}),
    };
  }

  private allianceStateFor(p: Player, now: number): AllianceState {
    const mine = this.memberships.get(p.characterId);
    const myAlliance = mine === undefined ? undefined : this.alliances.get(mine);
    const allWars = [...this.wars.values()].sort((a, b) => Number(a.ended) - Number(b.ended) || b.startedAt - a.startedAt);
    const season = allianceSeasonIndex(now);
    const summary = (a: StoredAlliance): AllianceSummary => ({
      id: a.id, name: a.name, tag: a.tag, level: a.level, motto: a.motto,
      leaderName: a.members.find(m => m.characterId === a.leaderCharId)?.name ?? '',
      memberCount: a.members.length, cap: allianceMemberCap(a.level), funds: a.funds, createdAt: a.createdAt,
      atWar: allWars.some(w => !w.ended && (w.attackerId === a.id || w.defenderId === a.id)),
      joinMode: a.joinMode, xp: a.xp, points: a.seasonPoints,
    });
    let my: AllianceState['my'] = null;
    if (myAlliance) {
      const me = myAlliance.members.find(m => m.characterId === p.characterId);
      if (me) {
        const day = allianceDayKey(now);
        this.resetMemberDay(me, day);
        this.resetMemberWeek(me, allianceWeekIndex(now));
        const levelInfo = allianceLevelForXp(myAlliance.xp);
        const welfare = allianceWelfare(levelInfo.level);
        const members: AllianceMemberView[] = myAlliance.members.map(m => {
          const online = this.host.playerByCharacter(m.characterId);
          return {
            characterId: m.characterId, name: m.name, level: online?.level ?? m.level, role: m.role,
            online: online !== undefined && online.disconnectedUntil === null,
            contributed: m.contributed, joinedAt: m.joinedAt, reputation: m.reputation,
          };
        }).sort((a, b) => (a.role === b.role ? b.contributed - a.contributed : a.role === 'leader' ? -1 : b.role === 'leader' ? 1 : a.role === 'officer' ? -1 : 1));
        const pending: AlliancePendingView[] = me.role === 'member' ? [] : myAlliance.applications
          .slice().sort((a, b) => a.createdAt - b.createdAt)
          .map(app => ({ characterId: app.characterId, name: app.name, level: app.level, note: app.note, createdAt: app.createdAt }));
        const tasks: AllianceTaskView[] = rollAllianceTasks(me.characterId, day).map(kind => {
          const def = ALLIANCE_TASK_DEFS[kind];
          const progress = Math.min(def.target, me.dayProgress[kind] ?? 0);
          return { kind, name: def.name, text: def.text, target: def.target, progress, done: me.dayClaimed.includes(kind) };
        });
        const goods: AllianceShopGoodView[] = levelInfo.level >= ALLIANCE_SHOP_LEVEL
          ? rollAllianceShop(day).map(good => ({
            item: good.item, count: good.count, basePrice: good.price,
            price: allianceShopPrice(good.price, levelInfo.level),
            bought: me.shopBought[good.item] ?? 0, limit: ALLIANCE_SHOP_LIMIT,
          }))
          : [];
        const myMatches = [...this.leagueMatches.values()]
          .filter(m => m.season === season && (m.aId === myAlliance.id || m.bId === myAlliance.id))
          .sort((a, b) => a.startsAt - b.startsAt)
          .map(m => this.leagueMatchView(myAlliance, m, now));
        const ranked = [...this.alliances.values()].filter(a => a.seasonPoints > 0)
          .sort((a, b) => b.seasonPoints - a.seasonPoints || a.id - b.id);
        const rank = ranked.findIndex(a => a.id === myAlliance.id) + 1;
        const seasonEndsAt = (season + 1) * ALLIANCE_LEAGUE_SEASON_WEEKS * 7 * 86_400_000 - 8 * 60 * 60 * 1000;
        const bossWin = allianceBossWindow(now);
        const boss = myAlliance.boss && myAlliance.boss.dayKey === day ? myAlliance.boss : null;
        const bossView: AllianceBossView = {
          unlocked: levelInfo.level >= ALLIANCE_BOSS_LEVEL,
          today: allianceBossToday(now),
          active: boss !== null && !boss.settled && now >= boss.startedAt && now < boss.endsAt,
          cleared: boss?.cleared ?? false,
          startsAt: boss?.startedAt ?? bossWin?.startsAt ?? 0,
          endsAt: boss?.endsAt ?? bossWin?.endsAt ?? 0,
          hp: boss?.hp ?? 0,
          maxHp: boss?.maxHp ?? 0,
          damage: (boss?.damage ?? []).slice().sort((a, b) => b.damage - a.damage).slice(0, 10)
            .map(entry => ({ name: entry.name, damage: entry.damage })),
        };
        const reports: AllianceReportView[] = myAlliance.reports.slice().sort((a, b) => b.at - a.at)
          .map(report => ({ id: report.id, kind: report.kind, title: report.title, summary: report.summary, at: report.at, lines: report.lines.slice() }));
        my = {
          id: myAlliance.id, name: myAlliance.name, tag: myAlliance.tag, level: levelInfo.level, xp: myAlliance.xp,
          into: levelInfo.into, need: levelInfo.need, motto: myAlliance.motto,
          leaderName: myAlliance.members.find(m => m.characterId === myAlliance.leaderCharId)?.name ?? '',
          funds: myAlliance.funds, cap: allianceMemberCap(levelInfo.level), role: me.role, joinMode: myAlliance.joinMode,
          pending, members,
          chat: myAlliance.chat.slice(-80).map(c => ({ ...c })),
          wars: allWars.filter(w => w.attackerId === myAlliance.id || w.defenderId === myAlliance.id).slice(0, 20).map(w => this.warView(w)),
          welfare, reputation: me.reputation, weekReputation: me.weekReputation,
          tasks: { dayKey: day, tasks },
          shop: { dayKey: day, goods },
          league: {
            unlocked: levelInfo.level >= ALLIANCE_LEAGUE_LEVEL, minMembers: ALLIANCE_LEAGUE_MIN_MEMBERS,
            season, week: allianceWeekIndex(now) - season * ALLIANCE_LEAGUE_SEASON_WEEKS,
            points: myAlliance.points, seasonPoints: myAlliance.seasonPoints, rank: rank > 0 ? rank : 0,
            seasonEndsAt, matches: myMatches,
          },
          boss: bossView,
          reports,
          season: { index: season, points: myAlliance.seasonPoints, wins: myAlliance.wins, draws: myAlliance.draws, losses: myAlliance.losses },
        };
      }
    }
    const pendingAllianceIds: number[] = [];
    for (const a of this.alliances.values()) {
      if (a.applications.some(app => app.characterId === p.characterId)) pendingAllianceIds.push(a.id);
    }
    const levelBoard: AllianceLeaderboardView[] = [...this.alliances.values()]
      .sort((a, b) => b.xp - a.xp || a.id - b.id).slice(0, 20)
      .map((a, index) => this.leaderboardRow(a, index + 1, p.characterId));
    const leagueBoard: AllianceLeaderboardView[] = [...this.alliances.values()]
      .filter(a => a.seasonPoints > 0).sort((a, b) => b.seasonPoints - a.seasonPoints || a.id - b.id).slice(0, 20)
      .map((a, index) => this.leaderboardRow(a, index + 1, p.characterId));
    return {
      my,
      list: [...this.alliances.values()].map(summary).sort((a, b) => Number(b.atWar) - Number(a.atWar) || b.level - a.level || b.memberCount - a.memberCount || a.id - b.id),
      wars: allWars.slice(0, 30).map(w => this.warView(w)),
      pendingAllianceIds,
      costs: {
        create: ALLIANCE_CREATE_COST, war: ALLIANCE_WAR_COST, minLevel: ALLIANCE_CREATE_LEVEL, cap: ALLIANCE_CAP_LEVEL1,
        leagueLevel: ALLIANCE_LEAGUE_LEVEL, leagueMinMembers: ALLIANCE_LEAGUE_MIN_MEMBERS,
        bossLevel: ALLIANCE_BOSS_LEVEL, shopLevel: ALLIANCE_SHOP_LEVEL, taskLevel: ALLIANCE_TASK_LEVEL,
      },
      leaderboards: { level: levelBoard, league: leagueBoard },
      serverNow: now,
    };
  }

  // ---- 供 World 使用的关系判定 ----

  sameAlliance(aCharId: number, bCharId: number): boolean {
    if (aCharId === bCharId) return false;
    const a = this.memberships.get(aCharId), b = this.memberships.get(bCharId);
    return a !== undefined && b !== undefined && a === b;
  }

  atWar(aCharId: number, bCharId: number, now: number): boolean {
    if (aCharId === bCharId) return false;
    const a = this.memberships.get(aCharId), b = this.memberships.get(bCharId);
    if (a === undefined || b === undefined || a === b) return false;
    for (const w of this.wars.values()) {
      if (w.ended || now < w.startedAt || now >= w.endsAt) continue;
      if ((w.attackerId === a && w.defenderId === b) || (w.attackerId === b && w.defenderId === a)) return true;
    }
    return false;
  }

  leave(charId: number): void {
    this.subscribers.delete(charId);
  }
}

function takeFromBagCopy(bag: { gold: number; slots: BagSlots; capacity?: number }, item: ItemId, count: number): boolean {
  let left = count;
  for (let i = 0; i < bag.slots.length && left > 0; i++) {
    const stack = bag.slots[i];
    if (!stack || stack.item !== item) continue;
    const moved = Math.min(left, stack.count);
    stack.count -= moved;
    left -= moved;
    if (stack.count <= 0) bag.slots[i] = null;
  }
  return left === 0;
}

export { PlatformsImpl as Platforms };
