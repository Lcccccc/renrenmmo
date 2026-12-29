import { readBag } from './bag';
import type { BagStack } from './bag';
import { ITEM_IDS, ITEMS, isItemId } from './items';
import type { GemId, ItemId } from './items';

export const ALLIANCE_CREATE_LEVEL = 10;
export const ALLIANCE_CREATE_COST = 500;
export const ALLIANCE_CAP_LEVEL1 = 30;
export const ALLIANCE_WAR_COST = 300;
export const ALLIANCE_WAR_MS = 24 * 60 * 60 * 1000;
export const ALLIANCE_NAME_MAX = 12;
export const ALLIANCE_TAG_MAX = 4;
export const ALLIANCE_MOTTO_MAX = 60;
export const ALLIANCE_CHAT_MAX = 80;
export const ALLIANCE_PENDING_LIMIT = 50;
export const ALLIANCE_JOIN_MODES = ['open', 'approval'] as const;
export type AllianceJoinMode = (typeof ALLIANCE_JOIN_MODES)[number];

// ---- 联盟成长 ----
/** 每级所需经验 = 450 × 当前等级²，等级无上限。 */
export const ALLIANCE_XP_STEP = 450;
export const ALLIANCE_MEMBER_CAP_MAX = 60;
export const ALLIANCE_MEMBER_CAP_LEVEL = 16;
export const ALLIANCE_JOIN_EFFECTIVE_MS = 24 * 60 * 60 * 1000;
export const ALLIANCE_DONATE_GOLD_PER_XP = 20;
export const ALLIANCE_DONATE_DAILY_XP_CAP = 150;
export const ALLIANCE_PVP_XP = 10;
export const ALLIANCE_PVP_DAILY_CAP = 60;
export const ALLIANCE_WAR_KILL_XP = 15;
export const ALLIANCE_WAR_KILL_DAILY_CAP = 90;
export const ALLIANCE_PVP_PAIR_COOLDOWN_MS = 6 * 60 * 60 * 1000;
export const ALLIANCE_PVP_LEVEL_GAP = 5;
export const ALLIANCE_TASK_LEVEL = 2;
export const ALLIANCE_TASK_COUNT = 5;
export const ALLIANCE_TASK_REPUTATION = 10;
export const ALLIANCE_TASK_CLEAR_XP = 15;
export const ALLIANCE_REPUTATION_WEEKLY_CAP = 1000;
export const ALLIANCE_SHOP_LEVEL = 4;
export const ALLIANCE_SHOP_DAILY = 6;
export const ALLIANCE_SHOP_LIMIT = 2;
export const ALLIANCE_DIVIDEND_LEVEL = 6;
export const ALLIANCE_DIVIDEND_MEMBER_DAYS = 7;
export const ALLIANCE_DIVIDEND_MEMBER_CAP = 2000;
export const ALLIANCE_BOSS_LEVEL = 10;
export const ALLIANCE_REST_LEVEL = 12;
export const ALLIANCE_LEAGUE_LEVEL = 5;
export const ALLIANCE_LEAGUE_MIN_MEMBERS = 10;
export const ALLIANCE_LEAGUE_SEASON_WEEKS = 8;
export const ALLIANCE_LEAGUE_WIN_POINTS = 3;
export const ALLIANCE_LEAGUE_DRAW_POINTS = 1;
export const ALLIANCE_LEAGUE_WIN_REP = 30;
export const ALLIANCE_LEAGUE_LOSS_REP = 15;
export const ALLIANCE_LEAGUE_ROUND_DAYS = [3, 0] as const;
export const ALLIANCE_LEAGUE_START_HOUR = 19;
export const ALLIANCE_LEAGUE_END_HOUR = 20;
export const ALLIANCE_LEAGUE_REPORT_LIMIT = 20;
export const ALLIANCE_BOSS_DAYS = [1, 3, 5, 0] as const;
export const ALLIANCE_BOSS_START_HOUR = 20;
export const ALLIANCE_BOSS_END_HOUR = 22;
export const ALLIANCE_BOSS_RANK_REP = [100, 70, 50, 25] as const;
export const ALLIANCE_BOSS_CLEAR_REP = 40;
export const ALLIANCE_BOSS_CLEAR_XP = 30;
export const ALLIANCE_BOSS_BASE_HP = 30000;
export const ALLIANCE_BOSS_HP_PER_MEMBER = 4000;
export const ALLIANCE_BOSS_REPORT_LIMIT = 8;
export const ALLIANCE_APPLY_NOTE_MAX = 30;
export const ALLIANCE_WAR_REPORT_LIMIT = 20;

export type AllianceTaskKind = 'hunt' | 'pvp' | 'donate' | 'gather' | 'bounty' | 'boss' | 'war';
export const ALLIANCE_TASK_KINDS: readonly AllianceTaskKind[] = ['hunt', 'pvp', 'donate', 'gather', 'bounty', 'boss', 'war'];
export const ALLIANCE_TASK_DEFS: Record<AllianceTaskKind, { name: string; target: number; text: string }> = {
  hunt: { name: '狩猎', target: 30, text: '击败 30 只怪物' },
  pvp: { name: '野战', target: 8, text: '在安全区外有效击杀 8 名敌对阵营玩家' },
  donate: { name: '捐献', target: 300, text: '向盟库捐献 300 金币' },
  gather: { name: '采集', target: 20, text: '采矿获得 20 份矿石' },
  bounty: { name: '交付', target: 1, text: '交付 1 个悬赏或委托' },
  boss: { name: '讨伐', target: 1, text: '参与 1 次联盟 Boss 讨伐' },
  war: { name: '战功', target: 3, text: '在宣战或联赛中击杀 3 名敌方成员' },
};

export interface AllianceTaskView {
  kind: AllianceTaskKind;
  name: string;
  text: string;
  target: number;
  progress: number;
  done: boolean;
}

export interface AllianceWelfare {
  xpPercent: number;
  goldPercent: number;
  reputationPercent: number;
  shopDiscount: number;
  dividendPercent: number;
  tasks: boolean;
  shop: boolean;
  dividend: boolean;
  boss: boolean;
  rest: boolean;
}

export interface AllianceShopGoodView {
  item: ItemId;
  count: number;
  basePrice: number;
  price: number;
  bought: number;
  limit: number;
}

export interface AllianceLeagueMatchView {
  id: number;
  round: number;
  opponentId: number;
  opponentName: string;
  opponentTag: string;
  myScore: number;
  oppScore: number;
  startsAt: number;
  endsAt: number;
  status: 'scheduled' | 'live' | 'ended';
  result?: 'win' | 'draw' | 'loss' | 'bye';
}

export interface AllianceReportView {
  id: number;
  kind: 'league' | 'war' | 'boss' | 'dividend';
  title: string;
  summary: string;
  at: number;
  lines: string[];
}

export interface AllianceBossView {
  unlocked: boolean;
  today: boolean;
  active: boolean;
  cleared: boolean;
  startsAt: number;
  endsAt: number;
  hp: number;
  maxHp: number;
  damage: { name: string; damage: number }[];
}

export interface AllianceLeaderboardView {
  id: number;
  name: string;
  tag: string;
  level: number;
  memberCount: number;
  xp: number;
  points: number;
  rank: number;
  mine: boolean;
}

export function allianceLevelStep(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return ALLIANCE_XP_STEP * lv * lv;
}

export function allianceLevelForXp(xp: number): { level: number; into: number; need: number } {
  let level = 1;
  let rest = Math.max(0, Math.floor(Number.isFinite(xp) ? xp : 0));
  while (rest >= allianceLevelStep(level)) {
    rest -= allianceLevelStep(level);
    level++;
  }
  return { level, into: rest, need: allianceLevelStep(level) };
}

export function allianceMemberCap(level: number): number {
  return Math.min(ALLIANCE_MEMBER_CAP_MAX, ALLIANCE_CAP_LEVEL1 + 2 * (Math.max(1, Math.floor(level)) - 1));
}

export function allianceWelfare(level: number): AllianceWelfare {
  const lv = Math.max(1, Math.floor(level));
  return {
    xpPercent: Math.min(15, lv),
    goldPercent: Math.min(10, lv * 0.5),
    reputationPercent: Math.min(50, Math.max(0, lv - ALLIANCE_MEMBER_CAP_LEVEL) * 2),
    shopDiscount: lv < ALLIANCE_SHOP_LEVEL ? 0 : Math.min(30, 5 + Math.floor((lv - ALLIANCE_SHOP_LEVEL) / 2) * 2),
    dividendPercent: lv < ALLIANCE_DIVIDEND_LEVEL ? 0 : Math.min(40, 20 + (lv - ALLIANCE_DIVIDEND_LEVEL)),
    tasks: lv >= ALLIANCE_TASK_LEVEL,
    shop: lv >= ALLIANCE_SHOP_LEVEL,
    dividend: lv >= ALLIANCE_DIVIDEND_LEVEL,
    boss: lv >= ALLIANCE_BOSS_LEVEL,
    rest: lv >= ALLIANCE_REST_LEVEL,
  };
}

/** 北京时间（UTC+8）的日期键。 */
export function allianceDayKey(now: number): string {
  const time = Number.isFinite(now) ? now : Date.now();
  const date = new Date(time + 8 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** 北京时间（UTC+8）的星期，0 为周日。 */
export function beijingWeekday(now: number): number {
  const time = Number.isFinite(now) ? now : Date.now();
  return new Date(time + 8 * 60 * 60 * 1000).getUTCDay();
}

/** 北京时间某日 0 点的毫秒时间戳。 */
export function beijingDayStart(dayKey: string): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!) - 8 * 60 * 60 * 1000;
}

/** 北京时间自然周（周一起点）的序号，用于赛季和每周上限。 */
export function allianceWeekIndex(now: number): number {
  const day = Math.floor((beijingDayStart(allianceDayKey(now)) + 8 * 60 * 60 * 1000) / 86_400_000);
  const weekday = new Date(day * 86_400_000).getUTCDay();
  return Math.floor((day - ((weekday + 6) % 7)) / 7);
}

export function allianceSeasonIndex(now: number): number {
  return Math.floor(allianceWeekIndex(now) / ALLIANCE_LEAGUE_SEASON_WEEKS);
}

/** 当前时间是否处于某天的开放窗口（北京时间小时区间）。 */
export function inBeijingWindow(now: number, startHour: number, endHour: number): boolean {
  const date = new Date(now + 8 * 60 * 60 * 1000);
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  return minutes >= startHour * 60 && minutes < endHour * 60;
}

function hashUnit(seed: number, salt: number): number {
  let x = (seed ^ (salt * 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** 每天随机 5 项个人任务，结果只取决于角色编号与北京时间日期。 */
export function rollAllianceTasks(characterId: number, dayKey: string): AllianceTaskKind[] {
  const seed = hashString(`${characterId}:${dayKey}`);
  const pool = [...ALLIANCE_TASK_KINDS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(hashUnit(seed, i) * (i + 1));
    const swap = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = swap;
  }
  return pool.slice(0, ALLIANCE_TASK_COUNT);
}

export const ALLIANCE_SHOP_POOL: readonly { item: ItemId; count: number; price: number }[] = [
  { item: 'iron_ore', count: 5, price: 5 },
  { item: 'forge_ingot', count: 2, price: 15 },
  { item: 'refined_iron', count: 1, price: 25 },
  { item: 'raw_gem', count: 1, price: 30 },
  { item: 'battle_sigil', count: 1, price: 40 },
  { item: 'greater_potion', count: 2, price: 20 },
  { item: 'concentrated_potion', count: 1, price: 30 },
  { item: 'teleport_sigil', count: 1, price: 50 },
  { item: 'dragon_ember', count: 1, price: 60 },
  { item: 'rift_crystal', count: 1, price: 40 },
  { item: 'military_steel', count: 2, price: 30 },
];

/** 每日 0 点刷新 6 件商品，结果只取决于日期。 */
export function rollAllianceShop(dayKey: string): { item: ItemId; count: number; price: number }[] {
  const seed = hashString(`shop:${dayKey}`);
  const pool = [...ALLIANCE_SHOP_POOL];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(hashUnit(seed, i) * (i + 1));
    const swap = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = swap;
  }
  return pool.slice(0, ALLIANCE_SHOP_DAILY).map(entry => ({ ...entry }));
}

export function allianceShopPrice(basePrice: number, level: number): number {
  const discount = allianceWelfare(level).shopDiscount;
  return Math.max(1, Math.ceil((basePrice * (100 - discount)) / 100));
}

/** 某一天的联赛轮次：周三第 1 轮、周日第 2 轮，其他日子为 0。 */
export function allianceLeagueRound(now: number): number {
  const weekday = beijingWeekday(now);
  return weekday === ALLIANCE_LEAGUE_ROUND_DAYS[0] ? 1 : weekday === ALLIANCE_LEAGUE_ROUND_DAYS[1] ? 2 : 0;
}

/** 某天联赛对局的起止时间；非比赛日返回 null。 */
export function allianceLeagueWindow(now: number): { round: number; startsAt: number; endsAt: number } | null {
  const round = allianceLeagueRound(now);
  if (!round) return null;
  const start = beijingDayStart(allianceDayKey(now));
  return {
    round,
    startsAt: start + ALLIANCE_LEAGUE_START_HOUR * 60 * 60 * 1000,
    endsAt: start + ALLIANCE_LEAGUE_END_HOUR * 60 * 60 * 1000,
  };
}

/** 联盟 Boss 开放日：周一、三、五、日。 */
export function allianceBossToday(now: number): boolean {
  return (ALLIANCE_BOSS_DAYS as readonly number[]).includes(beijingWeekday(now));
}

export function allianceBossWindow(now: number): { startsAt: number; endsAt: number } | null {
  if (!allianceBossToday(now)) return null;
  const start = beijingDayStart(allianceDayKey(now));
  return {
    startsAt: start + ALLIANCE_BOSS_START_HOUR * 60 * 60 * 1000,
    endsAt: start + ALLIANCE_BOSS_END_HOUR * 60 * 60 * 1000,
  };
}

export function allianceDonateXp(amount: number): number {
  return Math.floor(Math.max(0, Math.floor(amount)) / ALLIANCE_DONATE_GOLD_PER_XP);
}
export const MARKET_FEE_PERCENT = 5;
export const MARKET_TAX_PERCENT = 2;
export const MARKET_DURATION_MS = 48 * 60 * 60 * 1000;
export const MARKET_MAX_PRICE = 9_999_999;
export const BOUNTY_DURATION_MS = 72 * 60 * 60 * 1000;
export const BOUNTY_MAX_GOLD = 9_999_999;
export const BOUNTY_TITLE_MAX = 24;
export const BOUNTY_DESC_MAX = 80;
export const BOUNTY_KILL_COOLDOWN_MS = 6 * 60 * 60 * 1000;
export const MAIL_GOLD_FEE_PERCENT = 8;
export const MAIL_ITEM_FEE = 30;
export const MAIL_DAILY_LIMIT = 20;
export const MAIL_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
export const MAIL_TEXT_MAX = 200;
export const MAIL_MAX_ITEM_STACKS = 3;
export const MAIL_MAX_GOLD = 9_999_999;
export const BOUNTY_KINDS = ['kill', 'collect'] as const;
export type BountyKind = (typeof BOUNTY_KINDS)[number];

export type PlatformFeature = 'market' | 'bounty' | 'alliance' | 'mail';

export type PlatformErrorReason =
  | 'dead' | 'busy' | 'invalid' | 'gold' | 'full' | 'missing' | 'notFound' | 'self' | 'owned'
  | 'price' | 'expired' | 'sold' | 'exists' | 'sameAlliance' | 'sameParty' | 'noAlliance'
  | 'permission' | 'level' | 'cap' | 'funds' | 'war' | 'cooldown' | 'limit'
  | 'pending' | 'dailyLimit' | 'changed' | 'goldCap';

export const PLATFORM_ERRORS: Record<PlatformErrorReason, string> = {
  dead: '需要存活才能使用平台。',
  busy: '正在保存上一笔操作，请稍后再试。',
  invalid: '输入内容不合法。',
  gold: '金币不足。',
  full: '背包放不下了。',
  missing: '背包里没有足够的物品。',
  notFound: '该条目已经不存在。',
  self: '不能对自己发起这项操作。',
  owned: '你已经有联盟了。',
  price: '价格不在允许范围内。',
  expired: '该条目已过期。',
  sold: '该商品已经成交或下架。',
  exists: '已经有相同的条目。',
  sameAlliance: '联盟成员之间不能互相攻击或领取悬赏。',
  sameParty: '同队成员之间不能领取这项击杀悬赏。',
  noAlliance: '你还没有加入联盟。',
  permission: '只有盟主或副盟主可以执行这个操作。',
  level: '角色等级不够。',
  cap: '联盟人数已满。',
  funds: '联盟资金不足。',
  war: '这两个联盟之间已经有进行中的宣战。',
  cooldown: '同一对玩家的击杀悬赏还在冷却中。',
  limit: '同时进行的数量已达上限。',
  pending: '已有待审核的入盟申请。',
  dailyLimit: '今日寄信次数已达上限。',
  changed: '原格物品已变化，请重新选择。',
  goldCap: '金币已达上限，无法继续出售。',
};

export interface MarketListingView {
  id: number;
  sellerName: string;
  stack: BagStack;
  price: number;
  buyerPays: number;
  sellerGets: number;
  createdAt: number;
  expiresAt: number;
  mine: boolean;
}

export type MarketOfferStatus = 'open' | 'accepted' | 'declined' | 'countered';

export interface MarketOfferView {
  id: number;
  listingId: number;
  item: ItemId;
  count: number;
  price: number;
  by: 'buyer' | 'seller';
  byName: string;
  createdAt: number;
  status: MarketOfferStatus;
}

export interface MarketThreadView {
  id: string;
  listingId: number;
  item: ItemId;
  count: number;
  listingPrice: number;
  sellerName: string;
  buyerName: string;
  myRole: 'buyer' | 'seller';
  listingStatus: 'active' | 'sold' | 'cancelled' | 'expired';
  pendingForMe: boolean;
  offers: MarketOfferView[];
}

export interface MyMarketListingView extends Omit<MarketListingView, 'mine'> {
  active: boolean;
  status: 'active' | 'sold' | 'cancelled' | 'expired';
}

export interface MarketState {
  listings: MarketListingView[];
  myListings: MyMarketListingView[];
  threads: MarketThreadView[];
  systemGoods: { id: ItemId; price: number }[];
  feePercent: number;
  taxPercent: number;
  serverNow: number;
}

export interface BountyView {
  id: number;
  kind: BountyKind;
  title: string;
  description: string;
  creatorName: string;
  mine: boolean;
  targetName?: string;
  item?: ItemId;
  required?: number;
  rewardGold: number;
  rewardItem?: BagStack;
  createdAt: number;
  expiresAt: number;
  status: 'open' | 'accepted' | 'completed' | 'cancelled' | 'expired';
  acceptorName?: string;
  acceptedByMe: boolean;
  canAccept: boolean;
  canCancel: boolean;
  canAbandon: boolean;
  canSubmit: boolean;
  completedBy?: string;
  completedAt?: number;
}

export interface BountyState {
  bounties: BountyView[];
  mine: BountyView[];
  accepted: BountyView[];
  history: BountyView[];
  serverNow: number;
}

export type AllianceRole = 'leader' | 'officer' | 'member';

export interface AllianceSummary {
  id: number;
  name: string;
  tag: string;
  level: number;
  motto: string;
  leaderName: string;
  memberCount: number;
  cap: number;
  funds: number;
  createdAt: number;
  atWar: boolean;
  joinMode: AllianceJoinMode;
  xp: number;
  points: number;
}

export interface AllianceMemberView {
  characterId: number;
  name: string;
  level: number;
  role: AllianceRole;
  online: boolean;
  contributed: number;
  reputation: number;
  joinedAt: number;
}

export interface AlliancePendingView {
  characterId: number;
  name: string;
  level: number;
  note: string;
  createdAt: number;
}

export interface AllianceChatView {
  id: number;
  characterId: number;
  name: string;
  text: string;
  at: number;
}

export interface AllianceWarView {
  id: number;
  attackerId: number;
  attackerName: string;
  attackerTag: string;
  defenderId: number;
  defenderName: string;
  defenderTag: string;
  attackerScore: number;
  defenderScore: number;
  startedAt: number;
  endsAt: number;
  pot: number;
  ended: boolean;
  winner?: 'attacker' | 'defender' | 'draw';
}

export interface AllianceState {
  my: {
    id: number;
    name: string;
    tag: string;
    level: number;
    xp: number;
    into: number;
    need: number;
    motto: string;
    leaderName: string;
    funds: number;
    cap: number;
    role: AllianceRole;
    joinMode: AllianceJoinMode;
    pending: AlliancePendingView[];
    members: AllianceMemberView[];
    chat: AllianceChatView[];
    wars: AllianceWarView[];
    welfare: AllianceWelfare;
    reputation: number;
    weekReputation: number;
    tasks: { dayKey: string; tasks: AllianceTaskView[] };
    shop: { dayKey: string; goods: AllianceShopGoodView[] };
    league: {
      unlocked: boolean;
      minMembers: number;
      season: number;
      week: number;
      points: number;
      seasonPoints: number;
      rank: number;
      seasonEndsAt: number;
      matches: AllianceLeagueMatchView[];
    };
    boss: AllianceBossView;
    reports: AllianceReportView[];
    season: { index: number; points: number; wins: number; draws: number; losses: number };
  } | null;
  list: AllianceSummary[];
  wars: AllianceWarView[];
  pendingAllianceIds: number[];
  costs: {
    create: number;
    war: number;
    minLevel: number;
    cap: number;
    leagueLevel: number;
    leagueMinMembers: number;
    bossLevel: number;
    shopLevel: number;
    taskLevel: number;
  };
  leaderboards: { level: AllianceLeaderboardView[]; league: AllianceLeaderboardView[] };
  serverNow: number;
}

export interface MailView {
  id: number;
  system: boolean;
  fromName: string;
  toName: string;
  text: string;
  gold: number;
  netGold: number;
  fee: number;
  items: BagStack[];
  createdAt: number;
  expiresAt?: number;
  claimed: boolean;
  expired: boolean;
  read: boolean;
}

export interface MailState {
  inbox: MailView[];
  sent: MailView[];
  unread: number;
  unclaimed: number;
  dailyLimit: number;
  dailyUsed: number;
  goldFeePercent: number;
  itemFee: number;
  serverNow: number;
}

export type PlatformClientMsg =
  | { t: 'platform'; op: 'sync' | 'close' }
  | { t: 'market'; op: 'list'; index: number; count: number; price: number }
  | { t: 'market'; op: 'cancel'; id: number }
  | { t: 'market'; op: 'buy'; id: number }
  | { t: 'market'; op: 'buySystem'; item: ItemId; count: number }
  | { t: 'market'; op: 'sellSystem'; index: number; item: ItemId; count: number;
      expectedCount: number; expectedEnhance?: number; expectedGem?: GemId }
  | { t: 'market'; op: 'offer'; id: number; price: number }
  | { t: 'market'; op: 'offerAccept'; id: number }
  | { t: 'market'; op: 'offerDecline'; id: number }
  | { t: 'market'; op: 'offerCounter'; id: number; price: number }
  | { t: 'bounty'; op: 'create'; kind: BountyKind; title: string; description: string;
      targetName?: string; item?: ItemId; required?: number; rewardGold: number; rewardItemIndex?: number }
  | { t: 'bounty'; op: 'accept' | 'abandon' | 'submit' | 'cancel'; id: number }
  | { t: 'alliance'; op: 'create'; name: string; tag: string; motto?: string; joinMode?: AllianceJoinMode }
  | { t: 'alliance'; op: 'join'; id: number; note?: string }
  | { t: 'alliance'; op: 'cancelJoin'; id: number }
  | { t: 'alliance'; op: 'setJoinMode'; joinMode: AllianceJoinMode }
  | { t: 'alliance'; op: 'review'; characterId: number; accept: boolean }
  | { t: 'alliance'; op: 'leave' | 'disband' }
  | { t: 'alliance'; op: 'kick'; characterId: number }
  | { t: 'alliance'; op: 'appoint'; characterId: number; role: 'officer' | 'member' }
  | { t: 'alliance'; op: 'donate'; amount: number }
  | { t: 'alliance'; op: 'chat'; text: string }
  | { t: 'alliance'; op: 'war'; targetId: number }
  | { t: 'alliance'; op: 'buyShop'; item: ItemId }
  | { t: 'mail'; op: 'sync' | 'read' | 'close' | 'claimAll' }
  | { t: 'mail'; op: 'claim'; id: number }
  | { t: 'mail'; op: 'send'; toName: string; text: string; gold: number; itemIndexes: number[] };

export function marketTotalCost(price: number): number {
  return price + Math.ceil((price * MARKET_TAX_PERCENT) / 100);
}

export function marketSellerIncome(price: number): number {
  return price - Math.ceil((price * MARKET_FEE_PERCENT) / 100);
}

export function mailGoldFee(gold: number): number {
  return gold <= 0 ? 0 : Math.ceil((gold * MAIL_GOLD_FEE_PERCENT) / 100);
}

export function mailGoldNet(gold: number): number {
  return gold - mailGoldFee(gold);
}

export function validPlatformPrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= MARKET_MAX_PRICE;
}

/** 读取交易行、悬赏、邮箱里的一份物品堆，严格限制数量、装备附加信息和符文掉落物。 */
export function readPlatformStack(raw: unknown): BagStack | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const stack = raw as Partial<BagStack>;
  if (!isItemId(stack.item) || stack.item === 'gold' || ITEMS[stack.item].runeDrop) return null;
  if (!Number.isSafeInteger(stack.count) || (stack.count as number) < 1 || (stack.count as number) > ITEMS[stack.item].stackSize) return null;
  if (ITEMS[stack.item].slot && stack.count !== 1) return null;
  return readBag({}, [stack], 1).slots[0] ?? null;
}

export function clonePlatformStack(stack: BagStack): BagStack {
  return {
    item: stack.item,
    count: stack.count,
    ...(stack.gem ? { gem: stack.gem } : {}),
    ...(stack.affixes?.length ? { affixes: stack.affixes.map(affix => ({ ...affix })) } : {}),
    ...(stack.enhance ? { enhance: stack.enhance } : {}),
  };
}

export function cleanPlatformText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text || /[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u.test(text)) return null;
  if (Array.from(text).length > max) return null;
  return text;
}

export function validAllianceName(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (Array.from(text).length < 2 || Array.from(text).length > ALLIANCE_NAME_MAX) return false;
  return /^[\p{Script=Han}A-Za-z0-9]+$/u.test(text);
}

export function validAllianceTag(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (Array.from(text).length < 1 || Array.from(text).length > ALLIANCE_TAG_MAX) return false;
  return /^[\p{Script=Han}A-Za-z0-9]+$/u.test(text);
}

export function platformSystemGoods(): { id: ItemId; price: number }[] {
  return ITEM_IDS.filter((id) => ITEMS[id].buyPrice !== undefined)
    .map((id) => ({ id, price: ITEMS[id].buyPrice as number }));
}

/**
 * 系统商人回收一件物品的价格。故意沿用很低的基础回收价：
 * 强化、宝石、符文和词条都不增值，避免玩家把交易行当成高价变现渠道。
 */
export function systemBuybackPrice(item: ItemId): number | undefined {
  const price = ITEMS[item].sellPrice;
  return price === undefined ? undefined : Math.max(1, Math.floor(price));
}
