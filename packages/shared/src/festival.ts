import type { ItemId } from './items';

/**
 * 长期盼头与元旦限时活动「岁启新元」的全部规则。
 * 服务端与客户端共用：时间窗口、每日任务、积分、奖励、商店与印记等级都只在这里定义。
 */

export const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

/** 2027 年元旦三天假期：2027-01-01 00:00 至 2027-01-04 00:00（北京时间），共 3 个自然日。 */
export const NEWYEAR_START = Date.UTC(2026, 11, 31, 16, 0, 0);
export const NEWYEAR_END = Date.UTC(2027, 0, 3, 16, 0, 0);
export const NEWYEAR_DAYS = 3;
export const NEWYEAR_SIGN_DAYS = 3;
export const NEWYEAR_DATE_RANGE = '2027-01-01 至 2027-01-03';
export const NEWYEAR_ID = 'newyear2027';
export const NEWYEAR_NAME = '岁启新元';

export type FrameId = 'newyear';
export type TitleId = 'newyear' | 'river';
export type MountId = 'newyear';
/** 坐骑只提供移速加成；不参与攻击、防御、生命、法力、回复、掉落或经验计算。 */
export const MOUNT_SPEED_FACTOR = 1.2;
export const MOUNT_NAMES: Record<MountId, string> = { newyear: '岁焰瑞牛' };
export const MOUNT_MODELS: Record<MountId, string> = { newyear: '/models/mount_newyear.glb' };
export const FRAME_NAMES: Record<FrameId, string> = { newyear: '岁启金环' };
export const TITLE_NAMES: Record<TitleId, string> = { newyear: '岁启新元', river: '河谷铭者' };
export const FRAME_ASSETS: Record<FrameId, string> = { newyear: '/ui/newyear-frame.png' };
export const TITLE_ASSETS: Record<TitleId, string | null> = { newyear: '/ui/newyear-title.png', river: null };

export interface RewardItem {
  id: ItemId;
  count: number;
}

/** 一处奖励：金币、战记徽记、龙心余烬、活动积分（字段名沿用 sparks）与额外物品。 */
export interface FestivalReward {
  gold?: number;
  sigils?: number;
  embers?: number;
  sparks?: number;
  items?: RewardItem[];
}

export const FESTIVAL_OPS = [
  'dailyGoal', 'dailyChest', 'dailyStreak', 'achieve', 'imprint', 'monthly', 'weeklyBonus',
  'newyearSign', 'newyearFortune', 'newyearTask', 'newyearClaimAll', 'newyearShop', 'newyearWorld',
  'selectFrame', 'selectTitle',
] as const;
export type FestivalOp = (typeof FESTIVAL_OPS)[number];

export type FestivalErrorReason =
  | 'unavailable' | 'notReady' | 'claimed' | 'notEnough' | 'bagFull'
  | 'dead' | 'busy' | 'inCombat' | 'notOwned' | 'notStarted' | 'eventEnded' | 'signEnded' | 'monthly';

export const FESTIVAL_ERRORS: Record<FestivalErrorReason, string> = {
  unavailable: '当前无法领取这份奖励，请查看最新进度。',
  notReady: '目标还没完成，再努把力。',
  claimed: '这份奖励已经领过了。',
  notEnough: '积分不够，去完成活动任务攒一攒。',
  bagFull: '背包放不下奖励，请先腾出空间。',
  dead: '倒下时无法操作，请复活后再试。',
  busy: '正在结算物品，请稍等片刻。',
  inCombat: '战斗中无法上坐骑，先脱离战斗。',
  notOwned: '还没有获得这个坐骑。',
  notStarted: '「岁启新元」活动尚未开启，将在 2027 年 1 月 1 日 00:00 准时开放。',
  eventEnded: '「岁启新元」活动已结束，明年再见。',
  signEnded: '签到已经结束。',
  monthly: '本月还没有完成足够的周常，无法领取月度大礼。',
};

// ---------- 文本与时间工具 ----------

export function beijingDayKey(now = Date.now()): string {
  const date = new Date((Number.isFinite(now) ? now : Date.now()) + BEIJING_OFFSET_MS);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function beijingMonthKey(now = Date.now()): string {
  return beijingDayKey(now).slice(0, 7);
}

function dayNumber(day: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return match ? Math.floor(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000) : 0;
}

function safeInt(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

/** 活动前、活动中、活动后。入口只在 activity 开始前和进行中显示。 */
export type NewyearPhase = 'before' | 'active' | 'ended';

export function newyearPhase(now = Date.now()): NewyearPhase {
  if (now < NEWYEAR_START) return 'before';
  if (now < NEWYEAR_END) return 'active';
  return 'ended';
}

export function newyearActive(now = Date.now()): boolean {
  return newyearPhase(now) === 'active';
}

/** 活动未开放时返回对应错误（区分「未开始」与「已结束」），开放中返回 null。 */
export function newyearClosedReason(now = Date.now()): 'notStarted' | 'eventEnded' | null {
  const phase = newyearPhase(now);
  return phase === 'before' ? 'notStarted' : phase === 'ended' ? 'eventEnded' : null;
}

export function newyearStartsAt(): number {
  return NEWYEAR_START;
}

export function newyearEndsAt(): number {
  return NEWYEAR_END;
}

export interface NewyearCountdown {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

/** 距离活动开启的整秒倒计时（向上取整，到点归零）。 */
export function newyearCountdown(now = Date.now()): NewyearCountdown {
  const seconds = Math.max(0, Math.ceil((NEWYEAR_START - now) / 1000));
  return {
    days: Math.floor(seconds / 86_400),
    hours: Math.floor(seconds % 86_400 / 3_600),
    minutes: Math.floor(seconds % 3_600 / 60),
    seconds: seconds % 60,
  };
}

/** 活动进行到第几天（0 起）；不在活动内返回 -1。 */
export function newyearDay(now = Date.now()): number {
  if (!newyearActive(now)) return -1;
  return Math.min(NEWYEAR_DAYS - 1, Math.max(0, Math.floor((now - NEWYEAR_START) / 86_400_000)));
}

// ---------- 每日「河谷晨钟」 ----------

export type DailyGoalKind = 'hunt' | 'collect' | 'skill';

export interface DailyGoalDef {
  kind: DailyGoalKind;
  name: string;
  desc: string;
  target: number;
  reward: FestivalReward;
}

export const DAILY_GOALS: readonly DailyGoalDef[] = [
  { kind: 'hunt', name: '讨伐怪物', desc: '击退 12 只怪物', target: 12, reward: { gold: 60 } },
  { kind: 'collect', name: '拾取物资', desc: '拾取 6 件物品', target: 6, reward: { gold: 50, sigils: 1 } },
  { kind: 'skill', name: '施放战技', desc: '施放 5 次技能', target: 5, reward: { gold: 50 } },
] as const;

/** 完成的晨钟目标达到 1 / 2 / 3 个时可领的活跃宝箱。 */
export const DAILY_CHEST_REWARDS: readonly { need: number; reward: FestivalReward }[] = [
  { need: 1, reward: { gold: 100, items: [{ id: 'potion', count: 2 }] } },
  { need: 2, reward: { gold: 160, sigils: 2 } },
  { need: 3, reward: { gold: 240, items: [{ id: 'greater_potion', count: 2 }] } },
] as const;

export const DAILY_STREAK_MILESTONES: readonly { day: number; reward: FestivalReward }[] = [
  { day: 7, reward: { gold: 300, sigils: 3, items: [{ id: 'forge_ingot', count: 1 }] } },
  { day: 28, reward: { gold: 888, sigils: 6, embers: 1, items: [{ id: 'gold_key', count: 1 }] } },
] as const;

export interface DailyState {
  day: string;
  progress: number[];
  claimedGoals: number[];
  claimedChests: number[];
}

export function createDailyState(now = Date.now()): DailyState {
  return { day: beijingDayKey(now), progress: DAILY_GOALS.map(() => 0), claimedGoals: [], claimedChests: [] };
}

export function readDailyState(value: unknown, now = Date.now()): DailyState {
  const day = beijingDayKey(now);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return createDailyState(now);
  const input = value as Partial<DailyState>;
  if (input.day !== day) return createDailyState(now);
  const progress = DAILY_GOALS.map((goal, i) => safeInt(Array.isArray(input.progress) ? input.progress[i] : 0, 0, goal.target, 0));
  const claimedGoals = DAILY_GOALS.map((_, i) => i).filter((i) => Array.isArray(input.claimedGoals) && input.claimedGoals.includes(i));
  const claimedChests = DAILY_CHEST_REWARDS.map((_, i) => i).filter((i) => Array.isArray(input.claimedChests) && input.claimedChests.includes(i));
  return { day, progress, claimedGoals, claimedChests };
}

export function dailyCompletedGoals(state: DailyState): number {
  return DAILY_GOALS.filter((goal, i) => (state.progress[i] ?? 0) >= goal.target).length;
}

export function dailyChestReady(state: DailyState, index: number): boolean {
  const chest = DAILY_CHEST_REWARDS[index];
  return !!chest && !state.claimedChests.includes(index) && dailyCompletedGoals(state) >= chest.need;
}

/** 只推进今日进度，不处理连续天数（连续天数由 meta 统一维护）。 */
export function creditDaily(state: DailyState, kind: DailyGoalKind, amount = 1): boolean {
  let changed = false;
  DAILY_GOALS.forEach((goal, i) => {
    if (goal.kind !== kind) return;
    const before = state.progress[i] ?? 0;
    const next = Math.min(goal.target, before + Math.max(0, amount));
    if (next !== before) { state.progress[i] = next; changed = true; }
  });
  return changed;
}

// ---------- 每日连续活跃（7 天 / 28 天礼包） ----------

export function milestoneAvailable(streak: number, claimed: readonly number[], day: number): boolean {
  return streak >= day && !claimed.includes(day);
}

/** 记录今天有过晨钟进度；返回是否更新了连续天数。 */
export function touchActiveDay(meta: MetaState, now = Date.now()): boolean {
  const today = beijingDayKey(now);
  if (meta.lastActiveDay === today) return false;
  const gap = dayNumber(today) - dayNumber(meta.lastActiveDay);
  meta.activeDays = Math.min(1_000_000, meta.activeDays + 1);
  if (gap === 1) meta.streak = Math.min(1_000, meta.streak + 1);
  else { meta.streak = 1; meta.streakClaimed = []; }
  meta.lastActiveDay = today;
  return true;
}

/** 跨日检查：昨天没有活跃则连续天数断掉，今天仍可从 1 重新开始。 */
export function refreshStreak(meta: MetaState, now = Date.now()): void {
  if (!meta.lastActiveDay) return;
  const gap = dayNumber(beijingDayKey(now)) - dayNumber(meta.lastActiveDay);
  if (gap > 1 && meta.streak !== 0) { meta.streak = 0; meta.streakClaimed = []; }
}

// ---------- 河谷印记（长期成就） ----------

export type AchievementCategory = 'hunt' | 'gather' | 'bounty' | 'trial' | 'forge' | 'persist';

export interface AchievementTierDef {
  target: number;
  points: number;
  reward: FestivalReward;
}

export interface AchievementDef {
  id: AchievementCategory;
  name: string;
  desc: string;
  icon: string;
  tiers: readonly AchievementTierDef[];
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  {
    id: 'hunt', name: '征战印记', desc: '累计击退怪物', icon: '⚔',
    tiers: [
      { target: 100, points: 1, reward: { gold: 200 } },
      { target: 400, points: 2, reward: { gold: 500, sigils: 2 } },
      { target: 1500, points: 3, reward: { gold: 1500, sigils: 5, embers: 1 } },
      { target: 4000, points: 5, reward: { gold: 3600, sigils: 10, embers: 2 } },
    ],
  },
  {
    id: 'gather', name: '拾遗印记', desc: '累计拾取物品', icon: '❖',
    tiers: [
      { target: 60, points: 1, reward: { gold: 180 } },
      { target: 300, points: 2, reward: { gold: 450, items: [{ id: 'potion', count: 5 }] } },
      { target: 1000, points: 3, reward: { gold: 1200, sigils: 4 } },
      { target: 2500, points: 5, reward: { gold: 3000, items: [{ id: 'forge_ingot', count: 3 }] } },
    ],
  },
  {
    id: 'bounty', name: '悬赏印记', desc: '累计交付周常悬赏', icon: '✦',
    tiers: [
      { target: 6, points: 1, reward: { gold: 300 } },
      { target: 30, points: 2, reward: { gold: 800, sigils: 4 } },
      { target: 90, points: 3, reward: { gold: 2000, sigils: 8, embers: 1 } },
      { target: 180, points: 5, reward: { gold: 4200, sigils: 12, embers: 2 } },
    ],
  },
  {
    id: 'trial', name: '秘境印记', desc: '累计开启宝箱', icon: '◈',
    tiers: [
      { target: 10, points: 1, reward: { gold: 220, items: [{ id: 'bandage', count: 5 }] } },
      { target: 40, points: 2, reward: { gold: 600, sigils: 3 } },
      { target: 150, points: 3, reward: { gold: 1600, items: [{ id: 'gold_key', count: 1 }] } },
      { target: 400, points: 5, reward: { gold: 3600, sigils: 8, embers: 2 } },
    ],
  },
  {
    id: 'forge', name: '锻造印记', desc: '累计强化成功', icon: '⚒',
    tiers: [
      { target: 1, points: 1, reward: { gold: 150, items: [{ id: 'forge_ingot', count: 1 }] } },
      { target: 8, points: 2, reward: { gold: 450, items: [{ id: 'forge_ingot', count: 2 }] } },
      { target: 30, points: 3, reward: { gold: 1200, sigils: 4, items: [{ id: 'forge_ingot', count: 4 }] } },
      { target: 100, points: 5, reward: { gold: 3000, sigils: 8, embers: 1 } },
    ],
  },
  {
    id: 'persist', name: '坚守印记', desc: '累计活跃天数', icon: '☀',
    tiers: [
      { target: 7, points: 1, reward: { gold: 200, items: [{ id: 'potion', count: 3 }] } },
      { target: 30, points: 2, reward: { gold: 600, sigils: 3 } },
      { target: 90, points: 3, reward: { gold: 1800, sigils: 6 } },
      { target: 180, points: 5, reward: { gold: 4800, sigils: 10, embers: 2 } },
    ],
  },
] as const;

export interface ImprintMilestoneDef {
  points: number;
  reward: FestivalReward;
  unlockTitle?: TitleId;
}

export const IMPRINT_MILESTONES: readonly ImprintMilestoneDef[] = [
  { points: 6, reward: { gold: 400, items: [{ id: 'greater_potion', count: 2 }] } },
  { points: 14, reward: { gold: 900, sigils: 4, items: [{ id: 'forge_ingot', count: 2 }] } },
  { points: 24, reward: { gold: 1800, sigils: 6, embers: 1 }, unlockTitle: 'river' },
  { points: 36, reward: { gold: 3200, sigils: 10, embers: 2, items: [{ id: 'gold_key', count: 1 }] } },
  { points: 48, reward: { gold: 6000, sigils: 15, embers: 3 } },
] as const;

export function achievementKey(id: AchievementCategory, tier: number): string {
  return `${id}:${tier}`;
}

export function achievementValue(meta: MetaState, id: AchievementCategory): number {
  switch (id) {
    case 'hunt': return meta.counters.kills;
    case 'gather': return meta.counters.collects;
    case 'bounty': return meta.counters.weekly;
    case 'trial': return meta.counters.chests;
    case 'forge': return meta.counters.enhances;
    case 'persist': return meta.activeDays;
  }
}

export function achievementTierReady(meta: MetaState, id: AchievementCategory, tier: number): boolean {
  const def = ACHIEVEMENTS.find((entry) => entry.id === id);
  const spec = def?.tiers[tier];
  return !!spec && !meta.achievements.includes(achievementKey(id, tier)) && achievementValue(meta, id) >= spec.target;
}

export function imprintPoints(meta: MetaState): number {
  let total = 0;
  for (const def of ACHIEVEMENTS) {
    def.tiers.forEach((tier, index) => {
      if (meta.achievements.includes(achievementKey(def.id, index))) total += tier.points;
    });
  }
  return total;
}

export function imprintMilestoneReady(meta: MetaState, index: number): boolean {
  const milestone = IMPRINT_MILESTONES[index];
  return !!milestone && !meta.imprintClaimed.includes(milestone.points) && imprintPoints(meta) >= milestone.points;
}

// ---------- 元旦限时活动「岁启新元」 ----------

export type NewYearTaskKind =
  | 'hunt' | 'collect' | 'skill' | 'chest' | 'weekly' | 'contract' | 'elite' | 'enhance' | 'dragon';

export interface NewYearTaskDef {
  id: string;
  name: string;
  desc: string;
  kind: NewYearTaskKind;
  target: number;
  /** 完成该项每日任务可领取的积分（字段名沿用 sparks）。 */
  sparks: number;
}

/** 每日活动任务：北京时间 0 点重置，每项每天完成一次并领取积分；做满一天合计 100 积分。 */
export const NEWYEAR_TASKS: readonly NewYearTaskDef[] = [
  { id: 'hunt', name: '踏岁除旧', desc: '击退 30 只普通怪物', kind: 'hunt', target: 30, sparks: 20 },
  { id: 'elite', name: '精锐试炼', desc: '击败 2 只精锐怪物', kind: 'elite', target: 2, sparks: 15 },
  { id: 'collect', name: '满载新礼', desc: '拾取 20 件物品', kind: 'collect', target: 20, sparks: 10 },
  { id: 'skill', name: '新岁试锋', desc: '施放 20 次技能', kind: 'skill', target: 20, sparks: 10 },
  { id: 'chest', name: '启岁开箱', desc: '开启 2 个宝箱', kind: 'chest', target: 2, sparks: 10 },
  { id: 'weekly', name: '悬赏贺岁', desc: '交付 2 条悬赏', kind: 'weekly', target: 2, sparks: 15 },
  { id: 'contract', name: '委托迎春', desc: '完成 1 次委托', kind: 'contract', target: 1, sparks: 10 },
  { id: 'enhance', name: '焕新装备', desc: '强化成功 1 次', kind: 'enhance', target: 1, sparks: 10 },
] as const;

/** 一天做满全部活动任务可获得的积分：100 分，够换头像框和称号；坐骑需三天全部做完才能换。 */
export const NEWYEAR_DAILY_POINTS = NEWYEAR_TASKS.reduce((total, task) => total + task.sparks, 0);

/** 今日已达成目标但还没领取积分的任务下标。 */
export function newYearReadyTaskIndexes(state: NewYearState): number[] {
  return NEWYEAR_TASKS.flatMap((_, index) => (newYearTaskReady(state, index) ? [index] : []));
}

/** 一键领取可拿到的积分合计；不改变状态。 */
export function newYearReadyTaskPoints(state: NewYearState): number {
  return newYearReadyTaskIndexes(state).reduce((total, index) => total + (NEWYEAR_TASKS[index]?.sparks ?? 0), 0);
}

export interface NewYearFortuneDef {
  title: string;
  line: string;
  reward: FestivalReward;
}

/** 每日瑞签：三天各一句新岁贺词和一份小礼，不发积分，不影响外观兑换节奏。 */
export const NEWYEAR_FORTUNES: readonly NewYearFortuneDef[] = [
  { title: '上上签 · 春风得意', line: '且看新岁，万事可期。', reward: { gold: 66, items: [{ id: 'refined_iron', count: 2 }] } },
  { title: '上签 · 灯火长明', line: '灯火长明，岁岁平安。', reward: { gold: 88, items: [{ id: 'greater_mana_potion', count: 2 }] } },
  { title: '好签 · 春山可望', line: '山高水长，来日可期。', reward: { gold: 128, items: [{ id: 'rift_crystal', count: 2 }] } },
] as const;

/** 当前活动天数对应的瑞签下标；不在活动窗口内返回 -1。 */
export function newYearFortuneIndex(now = Date.now()): number {
  const day = newyearDay(now);
  return day >= 0 && day < NEWYEAR_FORTUNES.length ? day : -1;
}

/** 三日签到只发金币与高级材料，不发积分，避免打乱每日任务和坐骑的兑换节奏。 */
export const NEWYEAR_SIGN_REWARDS: readonly FestivalReward[] = [
  { gold: 88, items: [{ id: 'greater_potion', count: 2 }] },
  { gold: 128, items: [{ id: 'refined_iron', count: 3 }] },
  { gold: 188, embers: 1, items: [{ id: 'gold_key', count: 1 }] },
] as const;

export interface NewYearShopItem {
  id: string;
  name: string;
  desc: string;
  cost: number;
  unique: boolean;
  icon: string;
  unlock?: 'frame' | 'title' | 'mount';
  reward?: FestivalReward;
}

/** 头像框和称号各 30 分（做满一天可换齐）；坐骑 210 分，超过两天满额 200 分，必须做到第三天。 */
export const NEWYEAR_SHOP: readonly NewYearShopItem[] = [
  { id: 'frame', name: FRAME_NAMES.newyear, desc: '头像框 · 金环松枝，永不过期', cost: 30, unique: true, icon: '环', unlock: 'frame' },
  { id: 'title', name: TITLE_NAMES.newyear, desc: '称号 · 金色书法字，永不过期', cost: 30, unique: true, icon: '匾', unlock: 'title' },
  { id: 'mount', name: MOUNT_NAMES.newyear, desc: '新年限定坐骑 · 骑乘移速 +20%', cost: 210, unique: true, icon: '牛', unlock: 'mount' },
  { id: 'ember', name: '龙心余烬', desc: '龙心余烬 × 1', cost: 40, unique: false, icon: '烬', reward: { embers: 1 } },
  { id: 'riftCrystal', name: '裂隙结晶', desc: '裂隙结晶 × 3', cost: 25, unique: false, icon: '晶', reward: { items: [{ id: 'rift_crystal', count: 3 }] } },
  { id: 'refinedIron', name: '精铁矿', desc: '精铁矿 × 3', cost: 20, unique: false, icon: '铁', reward: { items: [{ id: 'refined_iron', count: 3 }] } },
  { id: 'guardBone', name: '守军骨片', desc: '守军骨片 × 3', cost: 20, unique: false, icon: '骨', reward: { items: [{ id: 'guard_bone', count: 3 }] } },
  { id: 'forgeIngot', name: '锻铁锭', desc: '锻铁锭 × 3', cost: 25, unique: false, icon: '锭', reward: { items: [{ id: 'forge_ingot', count: 3 }] } },
  { id: 'goldKey', name: '镀金秘钥', desc: '镀金秘钥 × 1', cost: 35, unique: false, icon: '钥', reward: { items: [{ id: 'gold_key', count: 1 }] } },
  { id: 'greaterPotion', name: '强效治疗药水', desc: '强效治疗药水 × 3', cost: 25, unique: false, icon: '药', reward: { items: [{ id: 'greater_potion', count: 3 }] } },
  { id: 'greaterManaPotion', name: '强效法力药水', desc: '强效法力药水 × 3', cost: 25, unique: false, icon: '法', reward: { items: [{ id: 'greater_mana_potion', count: 3 }] } },
  { id: 'concentratedPotion', name: '浓缩治疗药', desc: '浓缩治疗药 × 2', cost: 30, unique: false, icon: '浓', reward: { items: [{ id: 'concentrated_potion', count: 2 }] } },
  { id: 'treasureScroll', name: '寻宝卷轴', desc: '寻宝卷轴 × 2', cost: 20, unique: false, icon: '图', reward: { items: [{ id: 'treasure_scroll', count: 2 }] } },
] as const;

export interface NewYearWorldTier {
  need: number;
  reward: FestivalReward;
  label: string;
}

export const NEWYEAR_WORLD_TIERS: readonly NewYearWorldTier[] = [
  { need: 60, label: '灯火初明', reward: { gold: 120 } },
  { need: 180, label: '万家添岁', reward: { items: [{ id: 'refined_iron', count: 3 }, { id: 'greater_potion', count: 2 }] } },
  { need: 360, label: '岁焰照野', reward: { gold: 240, items: [{ id: 'forge_ingot', count: 3 }] } },
  { need: 600, label: '河山同庆', reward: { items: [{ id: 'rift_crystal', count: 5 }, { id: 'gold_key', count: 1 }] } },
  { need: 900, label: '新元长明', reward: { gold: 480, embers: 1, items: [{ id: 'greater_potion', count: 3 }] } },
] as const;

export interface NewYearState {
  id: string;
  /** 当前可用积分；字段名沿用 sparks，界面统一显示为「积分」。 */
  sparks: number;
  /** 活动期间累计获得的积分，用于全服点亮进度，不因消费减少。 */
  earned: number;
  signDays: number[];
  /** 已领取瑞签的活动天下标（0 起），整个活动期间只增不减。 */
  fortuneDays: number[];
  /** 每日任务进度所属的北京时间自然日键。 */
  day: string;
  /** 当天各活动任务进度（不超过各自目标），跨日清空。 */
  tasks: number[];
  /** 当天已领取的活动任务下标，跨日清空。 */
  taskClaimed: number[];
  shopBought: string[];
  worldClaimed: number[];
}

export function createNewYearState(now = Date.now()): NewYearState {
  return {
    id: NEWYEAR_ID, sparks: 0, earned: 0, signDays: [], fortuneDays: [],
    day: beijingDayKey(now), tasks: NEWYEAR_TASKS.map(() => 0), taskClaimed: [], shopBought: [], worldClaimed: [],
  };
}

/** 跨到新的一天时重置每日活动任务，保留积分、签到与已兑换记录；返回是否发生了重置。 */
export function refreshNewYearDay(state: NewYearState, now = Date.now()): boolean {
  const day = beijingDayKey(now);
  if (state.day === day) return false;
  state.day = day;
  state.tasks = NEWYEAR_TASKS.map(() => 0);
  state.taskClaimed = [];
  return true;
}

export function readNewYearState(value: unknown, now = Date.now()): NewYearState {
  const day = beijingDayKey(now);
  const fresh = createNewYearState(now);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fresh;
  const input = value as Partial<NewYearState>;
  if (input.id !== NEWYEAR_ID) return fresh;
  const signDays = Array.from({ length: NEWYEAR_SIGN_DAYS }, (_, i) => i)
    .filter((i) => Array.isArray(input.signDays) && input.signDays.includes(i));
  const fortuneDays = Array.from({ length: NEWYEAR_FORTUNES.length }, (_, i) => i)
    .filter((i) => Array.isArray(input.fortuneDays) && input.fortuneDays.includes(i));
  const sameDay = input.day === day;
  const tasks = NEWYEAR_TASKS.map((task, i) =>
    sameDay ? safeInt(Array.isArray(input.tasks) ? input.tasks[i] : 0, 0, task.target, 0) : 0);
  const taskClaimed = sameDay
    ? NEWYEAR_TASKS.map((_, i) => i).filter((i) => Array.isArray(input.taskClaimed) && input.taskClaimed.includes(i))
    : [];
  const shopBought = Array.isArray(input.shopBought)
    ? NEWYEAR_SHOP.filter((item) => input.shopBought!.includes(item.id)).flatMap((item) =>
      input.shopBought!.filter((id) => id === item.id).slice(0, item.unique ? 1 : 1000)) : [];
  const worldClaimed = NEWYEAR_WORLD_TIERS.map((_, i) => i)
    .filter((i) => Array.isArray(input.worldClaimed) && input.worldClaimed.includes(i));
  return {
    id: NEWYEAR_ID,
    sparks: safeInt(input.sparks, 0, 10_000_000, 0),
    earned: safeInt(input.earned, 0, 10_000_000, 0),
    signDays, fortuneDays, day, tasks, taskClaimed, shopBought, worldClaimed,
  };
}

/** 当日任务进度（不超过目标）。 */
export function newYearTaskProgress(state: NewYearState, index: number): number {
  const task = NEWYEAR_TASKS[index];
  if (!task) return 0;
  return Math.min(task.target, state.tasks[index] ?? 0);
}

/** 每日任务达到目标且当天尚未领取时可领积分。 */
export function newYearTaskReady(state: NewYearState, index: number): boolean {
  const task = NEWYEAR_TASKS[index];
  return !!task && !state.taskClaimed.includes(index) && newYearTaskProgress(state, index) >= task.target;
}

/** 当天已领取的每日任务积分合计，用于面板显示今日 0 / 100 进度。 */
export function newYearDailyClaimedPoints(state: NewYearState): number {
  return state.taskClaimed.reduce((total, index) => total + (NEWYEAR_TASKS[index]?.sparks ?? 0), 0);
}

export function creditNewYear(state: NewYearState, kind: NewYearTaskKind, amount = 1, now = Date.now()): boolean {
  if (!newyearActive(now)) return false;
  refreshNewYearDay(state, now);
  let changed = false;
  NEWYEAR_TASKS.forEach((task, i) => {
    if (task.kind !== kind || state.taskClaimed.includes(i)) return;
    const before = state.tasks[i] ?? 0;
    const next = Math.min(task.target, before + Math.max(0, amount));
    if (next !== before) { state.tasks[i] = next; changed = true; }
  });
  return changed;
}

/** 三日签到覆盖整个活动窗口；不在活动内返回 -1。 */
export function newYearSignDay(now = Date.now()): number {
  const day = newyearDay(now);
  return day >= 0 && day < NEWYEAR_SIGN_DAYS ? day : -1;
}

export function newYearShopOwned(state: NewYearState, id: string): boolean {
  const item = NEWYEAR_SHOP.find((entry) => entry.id === id);
  return !!item && item.unique && state.shopBought.includes(id);
}

// ---------- 个人资料与成就元数据 ----------

export interface MetaCounters {
  kills: number;
  elites: number;
  collects: number;
  skills: number;
  chests: number;
  weekly: number;
  contracts: number;
  enhances: number;
  dragons: number;
}

export interface MonthlyState {
  month: string;
  /** 本月完成周常全清并已领取的周（weekKey 列表）。 */
  weeks: string[];
  claimed: boolean;
}

export const MONTHLY_GOAL_WEEKS = 2;

export interface MetaState {
  counters: MetaCounters;
  activeDays: number;
  streak: number;
  lastActiveDay: string;
  streakClaimed: number[];
  achievements: string[];
  imprintClaimed: number[];
  /** 已解锁的头像框与称号；frame / title 是当前佩戴的。 */
  frames: FrameId[];
  titles: TitleId[];
  frame: FrameId | null;
  title: TitleId | null;
  mounts: MountId[];
  mount: MountId | null;
  monthly: MonthlyState;
  daily: DailyState;
}

export function createMetaState(now = Date.now()): MetaState {
  return {
    counters: { kills: 0, elites: 0, collects: 0, skills: 0, chests: 0, weekly: 0, contracts: 0, enhances: 0, dragons: 0 },
    activeDays: 0, streak: 0, lastActiveDay: '', streakClaimed: [],
    achievements: [], imprintClaimed: [],
    frames: [], titles: [], frame: null, title: null, mounts: [], mount: null,
    monthly: { month: beijingMonthKey(now), weeks: [], claimed: false },
    daily: createDailyState(now),
  };
}

function readCounters(value: unknown): MetaCounters {
  const input = value && typeof value === 'object' ? value as Partial<MetaCounters> : {};
  return {
    kills: safeInt(input.kills, 0, 10_000_000, 0),
    elites: safeInt(input.elites, 0, 10_000_000, 0),
    collects: safeInt(input.collects, 0, 10_000_000, 0),
    skills: safeInt(input.skills, 0, 10_000_000, 0),
    chests: safeInt(input.chests, 0, 10_000_000, 0),
    weekly: safeInt(input.weekly, 0, 10_000_000, 0),
    contracts: safeInt(input.contracts, 0, 10_000_000, 0),
    enhances: safeInt(input.enhances, 0, 10_000_000, 0),
    dragons: safeInt(input.dragons, 0, 10_000_000, 0),
  };
}

export function readMetaState(value: unknown, now = Date.now()): MetaState {
  const fresh = createMetaState(now);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fresh;
  const input = value as Partial<MetaState>;
  const validAchievements = new Set<string>();
  for (const def of ACHIEVEMENTS) def.tiers.forEach((_, i) => validAchievements.add(achievementKey(def.id, i)));
  const achievements = Array.isArray(input.achievements) ? [...new Set(input.achievements.filter((k) => validAchievements.has(k)))] : [];
  const imprintClaimed = IMPRINT_MILESTONES.map((m) => m.points)
    .filter((points) => Array.isArray(input.imprintClaimed) && input.imprintClaimed.includes(points));
  const mounts = (Array.isArray(input.mounts) ? input.mounts : []).filter((id, i, list): id is MountId => id === 'newyear' && list.indexOf(id) === i);
  const frames: FrameId[] = Array.isArray(input.frames) && input.frames.includes('newyear') ? ['newyear'] : (input.frame === 'newyear' ? ['newyear'] : []);
  const titles: TitleId[] = (['newyear', 'river'] as const).filter((id) => Array.isArray(input.titles) && input.titles.includes(id));
  const lastActiveDay = typeof input.lastActiveDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.lastActiveDay) ? input.lastActiveDay : '';
  const meta: MetaState = {
    counters: readCounters(input.counters),
    activeDays: safeInt(input.activeDays, 0, 1_000_000, 0),
    streak: safeInt(input.streak, 0, 1_000, 0),
    lastActiveDay,
    streakClaimed: DAILY_STREAK_MILESTONES.map((m) => m.day).filter((day) => Array.isArray(input.streakClaimed) && input.streakClaimed.includes(day)),
    achievements, imprintClaimed, frames, titles,
    frame: input.frame === 'newyear' ? 'newyear' : null,
    title: input.title === 'newyear' || input.title === 'river' ? input.title : null,
    mounts,
    mount: input.mount === 'newyear' ? 'newyear' : null,
    monthly: readMonthlyState(input.monthly, now),
    daily: readDailyState(input.daily, now),
  };
  // 未解锁的外观不允许被旧档或伪造数据装备。
  if (meta.frame && !frameUnlocked(meta)) meta.frame = null;
  if (meta.title && !titleUnlocked(meta, meta.title)) meta.title = null;
  if (meta.mount && !mountOwned(meta)) meta.mount = null;
  refreshStreak(meta, now);
  return meta;
}

export function readMonthlyState(value: unknown, now = Date.now()): MonthlyState {
  const month = beijingMonthKey(now);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { month, weeks: [], claimed: false };
  const input = value as Partial<MonthlyState>;
  if (input.month !== month) return { month, weeks: [], claimed: false };
  const weeks = Array.isArray(input.weeks) ? [...new Set(input.weeks.filter((week): week is string => typeof week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(week)))].slice(0, 6) : [];
  return { month, weeks, claimed: input.claimed === true && weeks.length >= MONTHLY_GOAL_WEEKS };
}

export function frameUnlocked(meta: MetaState): boolean {
  return meta.frames.includes('newyear');
}

export function titleUnlocked(meta: MetaState, id: TitleId): boolean {
  if (id === 'river') return imprintPoints(meta) >= 24;
  return meta.titles.includes(id);
}

export function mountOwned(meta: MetaState): boolean {
  return meta.mounts.includes('newyear');
}

/** 记录一次事件：同时累积印记计数、今日晨钟进度与元旦每日活动任务；返回是否有变化。 */
export function creditEvent(
  meta: MetaState,
  newyear: NewYearState,
  kind: 'hunt' | 'elite' | 'collect' | 'skill' | 'chest' | 'weekly' | 'contract' | 'enhance' | 'dragon',
  now = Date.now(),
): boolean {
  let changed = false;
  const addCounter = (key: keyof MetaCounters, amount = 1) => {
    meta.counters[key] = Math.min(10_000_000, meta.counters[key] + amount);
    changed = true;
  };
  switch (kind) {
    case 'hunt': addCounter('kills'); changed = creditDaily(meta.daily, 'hunt') || changed; break;
    case 'elite': addCounter('elites'); addCounter('kills'); changed = creditDaily(meta.daily, 'hunt') || changed; break;
    case 'collect': addCounter('collects'); changed = creditDaily(meta.daily, 'collect') || changed; break;
    case 'skill': addCounter('skills'); changed = creditDaily(meta.daily, 'skill') || changed; break;
    case 'chest': addCounter('chests'); break;
    case 'weekly': addCounter('weekly'); break;
    case 'contract': addCounter('contracts'); break;
    case 'enhance': addCounter('enhances'); break;
    case 'dragon': addCounter('dragons'); break;
  }
  if (changed) {
    touchActiveDay(meta, now);
    if (creditNewYear(newyear, kind, 1, now)) changed = true;
  }
  return changed;
}


