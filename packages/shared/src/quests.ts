import type { ItemId } from './items';
import type { GameMap } from './map';
import type { MonsterKind, RegularMonsterKind } from './monsters';
import { MONSTERS, REGULAR_MONSTER_KINDS } from './monsters';
import type { Point } from './pathfinding';
import { MAX_LEVEL, xpForNextLevel } from './progression';
import type { Faction } from './villages';
import { villagePosition } from './villages';
import { storyClue } from './story';
import type { StoryClueId } from './story';

export const QUEST_INTERACTION_RANGE = 3;
export const CLIENT_QUEST_INTERACTION_RANGE = 2.5;
/** 导航停在交互点旁，给网络延迟与模型占地留出余量。 */
export const CLIENT_QUEST_STAND_DISTANCE = 1.4;
export const CONTRACT_SLOTS = 5;
export const MAX_ACTIVE_CONTRACTS = 3;
export const MAX_CONTRACT_REVISION = 1_000_000;
export const MAX_CONTRACT_OFFER_ID = MAX_CONTRACT_REVISION * CONTRACT_SLOTS + CONTRACT_SLOTS;

export interface StoryChapter {
  readonly target: MonsterKind;
  readonly count: number;
  readonly xp: number;
}

export const STORY_CHAPTERS: readonly StoryChapter[] = [
  { target: 'wolf', count: 8, xp: 600 },
  { target: 'slime', count: 10, xp: 900 },
  { target: 'mushroom', count: 12, xp: 1_400 },
  { target: 'bull', count: 14, xp: 2_200 },
  { target: 'ghost', count: 16, xp: 3_000 },
  { target: 'skullGhost', count: 18, xp: 3_800 },
  { target: 'demon', count: 20, xp: 4_800 },
  { target: 'ancientDragon', count: 1, xp: 3_200 },
] as const;

export const DAILY_SLOTS = 3;
export const DAILY_BONUS_GOLD = 50;
export const DAILY_BONUS_SIGILS = 1;
export const DAILY_BONUS_XP_RATIO = 0.10;
/** 三条全清额外给战团功勋；功勋能在导师处换装备和套装件，避免日常奖励只是数字。 */
export const DAILY_BONUS_MERIT = 3;
export const BOUNTY_POINTS_PER_TASK = 10;
export const BOUNTY_POINTS_PER_CLEAR = 5;
export const BOUNTY_MILESTONES = [
  { points: 30, merit: 3 },
  { points: 90, merit: 6 },
  { points: 180, merit: 10 },
] as const;

export type DailyTaskKind = 'hunt' | 'patrol' | 'chest' | 'skill' | 'collect' | 'contract';

export interface DailyTask {
  slot: number;
  kind: DailyTaskKind;
  title: string;
  detail: string;
  required: number;
  target?: RegularMonsterKind;
  sites?: PatrolSiteId[];
  xp: number;
  gold: number;
  sigils: number;
  merit: number;
}

export interface DailyState {
  /** 本地日历日，按 UTC+8 的 0 点换日。 */
  day: string;
  tasks: DailyTask[];
  counts: [number, number, number];
  claimed: [boolean, boolean, boolean];
  bonusClaimed: boolean;
  visited: PatrolSiteId[];
}

/** 周悬赏跨日保留；每周一 0 点（UTC+8）清零。 */
export interface BountyState {
  week: string;
  points: number;
  claimed: [boolean, boolean, boolean];
}

export type ContractKind = 'hunt' | 'patrol' | 'supply';
export type ContractDifficulty = 'easy' | 'normal' | 'hard';
export const PATROL_SITE_IDS = ['forest', 'meadow', 'ruins', 'outpost', 'northBridge', 'middleBridge', 'southBridge'] as const;
export type PatrolSiteId = (typeof PATROL_SITE_IDS)[number];
const SITE_NAMES: Record<PatrolSiteId, string> = {
  forest: '松影林', meadow: '南风草甸', ruins: '东岸遗迹', outpost: '西岸旧哨站',
  northBridge: '北桥', middleBridge: '中桥', southBridge: '南桥',
};

const DIFFICULTY = {
  easy: { required: 12, patrol: 2, supply: 2, xp: 0.12, gold: 30, sigils: 2 },
  normal: { required: 18, patrol: 3, supply: 3, xp: 0.18, gold: 60, sigils: 3 },
  hard: { required: 24, patrol: 4, supply: 4, xp: 0.25, gold: 100, sigils: 5 },
} as const;

const SUPPLY_ITEMS: readonly ItemId[] = ['carrot', 'old_book', 'scroll', 'bottle', 'pouch', 'rope', 'whetstone'];
const SLOT_KINDS: readonly ContractKind[] = ['hunt', 'hunt', 'patrol', 'patrol', 'supply'];

export interface ContractOffer {
  id: number;
  slot: number;
  kind: ContractKind;
  difficulty: ContractDifficulty;
  required: number;
  xp: number;
  gold: number;
  sigils: number;
  target?: RegularMonsterKind;
  /** 高阶讨伐需要达到此等级，旧委托缺省时保留原有计数。 */
  minLevel?: number;
  sites?: PatrolSiteId[];
  item?: ItemId;
}

export interface ContractProgress {
  offerId: number;
  slot: number;
  count: number;
  visited?: PatrolSiteId[];
}

export interface QuestState {
  mageInitiationClaimed?: boolean;
  storyChapter: number;
  storyCount: number;
  storyVersion: 1;
  storyAccepted: boolean;
  storyClues: StoryClueId[];
  contractRevisions: [number, number, number, number, number];
  contractLevels: [number, number, number, number, number];
  /** 0 沿用原始委托，1 使用备用目标；随存档保留，避免另一栏刷新时改变已接任务。 */
  contractVariants: [number, number, number, number, number];
  active: ContractProgress[];
  daily: DailyState;
  bounty: BountyState;
}

export interface QuestSnapshot extends QuestState {
  offers: ContractOffer[];
}

function safeInt(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function tuple(value: unknown, min: number, max: number, fallback: number): [number, number, number, number, number] {
  const source = Array.isArray(value) ? value : [];
  return Array.from({ length: CONTRACT_SLOTS }, (_, i) => safeInt(source[i], min, max, fallback)) as [number, number, number, number, number];
}

const DAILY_ROAM_KINDS = ['patrol', 'chest'] as const;
const DAILY_SIDE_KINDS = ['skill', 'collect', 'contract'] as const;
const DAILY_TASK_KINDS: readonly DailyTaskKind[] = ['hunt', 'patrol', 'chest', 'skill', 'collect', 'contract'];

/** 每日任务按北京时间 0 点换日；服务端与客户端都不依赖进程时区。 */
export function dailyKey(now = Date.now()): string {
  const time = Number.isFinite(now) ? now : Date.now();
  const date = new Date(time + 8 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function dailyDayNumber(day: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return 0;
  return Math.floor(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000);
}

/** 30 级没有下一级，仍用 29→30 的经验作为满级日常奖励的基数。 */
export function dailyXpBase(level: number): number {
  return xpForNextLevel(Math.min(MAX_LEVEL - 1, Math.max(1, Math.floor(level)))) || 1;
}

export function dailyBonusXp(level: number): number {
  return Math.max(1, Math.round(dailyXpBase(level) * DAILY_BONUS_XP_RATIO));
}

function dailyHuntTarget(level: number, roll: number): RegularMonsterKind {
  const eligible = REGULAR_MONSTER_KINDS.filter((kind) => MONSTERS[kind].minLevel <= level + 2);
  const pool = eligible.length ? eligible : REGULAR_MONSTER_KINDS;
  const ranked = [...pool].sort((a, b) => {
    const da = Math.abs((MONSTERS[a].minLevel + MONSTERS[a].maxLevel) / 2 - level);
    const db = Math.abs((MONSTERS[b].minLevel + MONSTERS[b].maxLevel) / 2 - level);
    return da - db;
  });
  return ranked[roll % Math.min(2, ranked.length)]!;
}

function dailyReward(kind: DailyTaskKind, level: number): Pick<DailyTask, 'xp' | 'gold' | 'sigils' | 'merit'> {
  const ratio = {'hunt': .10, 'patrol': .08, 'chest': .08, 'skill': .06, 'collect': .06, 'contract': .10}[kind];
  return {
    xp: Math.max(1, Math.round(dailyXpBase(level) * ratio)),
    gold: 25 + level * 2 + (kind === 'hunt' ? 12 : 0),
    sigils: 1,
    merit: 2 + Math.floor((Math.max(1, Math.min(MAX_LEVEL, level)) - 1) / 15),
  };
}

/** 同一天、同一等级生成同一块悬赏牌；三个槽位固定为战斗、探索、杂项。 */
export function createDailyState(level: number, day = dailyKey()): DailyState {
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  const dayNo = dailyDayNumber(day);
  const huntSeed = mix(dayNo ^ 0x9e3779b1);
  const roamSeed = mix(dayNo ^ 0x85ebca6b);
  const sideSeed = mix(dayNo ^ 0xc2b2ae35);
  const huntTarget = dailyHuntTarget(lv, huntSeed >>> 8);
  const huntRequired = 8 + Math.min(4, Math.floor((lv - 1) / 6));
  const huntReward = dailyReward('hunt', lv);
  const huntName = MONSTERS[huntTarget].name;
  const huntDetails = [
    `村外的${huntName}最近太吵，清掉 ${huntRequired} 只，今晚酒馆能睡个安稳觉。`,
    `巡夜队被${huntName}堵了回来，清掉 ${huntRequired} 只，路才通。`,
    `猎场边的${huntName}又翻垃圾，清掉 ${huntRequired} 只，别让它们进村。`,
    `告示牌写着“${huntName} ${huntRequired} 只，酬金面议”，去把它们清掉。`,
  ] as const;
  const hunt: DailyTask = {
    slot: 0, kind: 'hunt', title: `猎场悬赏 · ${huntName}`,
    detail: huntDetails[huntSeed % huntDetails.length]!,
    required: huntRequired, target: huntTarget, ...huntReward,
  };
  const roamKind = DAILY_ROAM_KINDS[roamSeed & 1]!;
  const roamRequired = 2 + ((roamSeed >>> 3) & 1);
  const roamReward = dailyReward(roamKind, lv);
  let roam: DailyTask;
  if (roamKind === 'patrol') {
    const ranked = PATROL_SITE_IDS.map((id, index) => ({ id, roll: mix(roamSeed ^ ((index + 1) * 0x9e3779b1)) }))
      .sort((a, b) => a.roll - b.roll).map(({ id }) => id);
    const sites = ranked.slice(0, roamRequired);
    const names = sites.map((site) => SITE_NAMES[site]).join('、');
    const patrolDetails = [
      `巡路员今天请假，替他把${names}走一遍，脚下别踩空。`,
      `桥头灯笼灭了几盏，走完${names}，顺手看看路。`,
      `商队不敢单独过路，替他们巡查${names}。`,
    ] as const;
    roam = {
      slot: 1, kind: 'patrol', title: '巡路悬赏 · 把路走亮',
      detail: patrolDetails[roamSeed % patrolDetails.length]!,
      required: sites.length, sites, ...roamReward,
    };
  } else {
    const chestDetails = [
      `补给箱、铁锁箱、珍藏箱都算，钥匙自备，${roamRequired} 口旧箱等你开。`,
      `旧仓管说箱子里没鬼，只是锁有点旧；开 ${roamRequired} 口。`,
      `商队把钥匙丢在半路，撬开 ${roamRequired} 口旧箱，别把锁弄坏。`,
    ] as const;
    roam = {
      slot: 1, kind: 'chest', title: `开箱悬赏 · ${roamRequired} 口旧箱`,
      detail: chestDetails[roamSeed % chestDetails.length]!,
      required: roamRequired, ...roamReward,
    };
  }
  const sideKind = DAILY_SIDE_KINDS[(sideSeed >>> 5) % DAILY_SIDE_KINDS.length]!;
  const sideReward = dailyReward(sideKind, lv);
  let side: DailyTask;
  if (sideKind === 'skill') {
    const required = 3 + ((sideSeed >>> 7) % 3);
    const skillDetails = [
      `训练场教头要看你的手艺，成功施展 ${required} 次战技，别光摆架势。`,
      `新兵在台下看着，成功施展 ${required} 次战技，给他们开开眼。`,
      `战技手册落灰了，成功施展 ${required} 次，把招式捡回来。`,
    ] as const;
    side = { slot: 2, kind: 'skill', title: `战技悬赏 · ${required} 次施展`,
      detail: skillDetails[sideSeed % skillDetails.length]!, required, ...sideReward };
  } else if (sideKind === 'collect') {
    const required = 6 + ((sideSeed >>> 7) % 5);
    const collectDetails = [
      `铁匠的料筐漏了，沿途捡 ${required} 件非金币战利品回来。`,
      `炼金师缺边角料，捡 ${required} 件非金币战利品，宝箱里的也算。`,
      `营火快灭了，捡 ${required} 件非金币战利品回来添把火。`,
    ] as const;
    side = { slot: 2, kind: 'collect', title: `拾荒悬赏 · ${required} 件战利品`,
      detail: collectDetails[sideSeed % collectDetails.length]!, required, ...sideReward };
  } else {
    side = { slot: 2, kind: 'contract', title: '委托悬赏 · 完成 1 份',
      detail: '告示牌压着一份急单，接一份做完再走。', required: 1, ...sideReward };
  }
  return {
    day, tasks: [hunt, roam, side],
    counts: [0, 0, 0], claimed: [false, false, false], bonusClaimed: false, visited: [],
  };
}

function validDailyTask(value: unknown, slot: number): value is DailyTask {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const task = value as Partial<DailyTask>;
  if (task.slot !== slot || !DAILY_TASK_KINDS.includes(task.kind as DailyTaskKind)) return false;
  if (typeof task.title !== 'string' || task.title.length > 80 || typeof task.detail !== 'string' || task.detail.length > 160) return false;
  if (!Number.isSafeInteger(task.required) || (task.required as number) < 1 || (task.required as number) > 1_000) return false;
  for (const field of ['xp', 'gold', 'sigils', 'merit'] as const)
    if (!Number.isSafeInteger(task[field]) || (task[field] as number) < 0) return false;
  if (task.kind === 'hunt' && !REGULAR_MONSTER_KINDS.includes(task.target as RegularMonsterKind)) return false;
  if (task.kind === 'patrol' && (!Array.isArray(task.sites) || !task.sites.length || task.sites.length > PATROL_SITE_IDS.length ||
      !task.sites.every((site) => PATROL_SITE_IDS.includes(site)))) return false;
  return true;
}

function readDailyState(value: unknown, level: number, now: number): DailyState {
  const key = dailyKey(now);
  const input = value && typeof value === 'object' ? value as Partial<DailyState> : {};
  if (input.day !== key || !Array.isArray(input.tasks) || input.tasks.length !== DAILY_SLOTS ||
      !input.tasks.every((task, slot) => validDailyTask(task, slot)))
    return createDailyState(level, key);
  const tasks = input.tasks.map((task) => ({ ...task, ...(task.sites ? { sites: [...task.sites] } : {}) })) as DailyTask[];
  const counts = tasks.map((task, slot) => safeInt(Array.isArray(input.counts) ? input.counts[slot] : undefined,
    0, task.required, 0)) as [number, number, number];
  const claimed = tasks.map((task, slot) => input.claimed?.[slot] === true && counts[slot] >= task.required) as
    [boolean, boolean, boolean];
  const visited = Array.isArray(input.visited) ? PATROL_SITE_IDS.filter((id) => input.visited!.includes(id)) : [];
  return {
    day: key, tasks, counts, claimed,
    bonusClaimed: input.bonusClaimed === true && claimed.every(Boolean),
    visited,
  };
}

/** 在线跨过 0 点时由服务端调用；当天保持不变。 */
export function refreshDailyState(state: QuestState, level: number, now = Date.now()): boolean {
  const key = dailyKey(now);
  if (state.daily.day === key) return false;
  state.daily = createDailyState(level, key);
  return true;
}

/** 周一作为一周起点；返回值是这一周周一在北京时间的日期。 */
export function bountyWeekKey(now = Date.now()): string {
  const dayNo = dailyDayNumber(dailyKey(now));
  const weekday = new Date(dayNo * 86_400_000).getUTCDay();
  const monday = dayNo - ((weekday + 6) % 7);
  const date = new Date(monday * 86_400_000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function createBountyState(now = Date.now()): BountyState {
  return { week: bountyWeekKey(now), points: 0, claimed: [false, false, false] };
}

function readBountyState(value: unknown, now: number): BountyState {
  const week = bountyWeekKey(now);
  const input = value && typeof value === 'object' ? value as Partial<BountyState> : {};
  if (input.week !== week) return createBountyState(now);
  const points = safeInt(input.points, 0, 1_000_000, 0);
  const claimed = BOUNTY_MILESTONES.map((milestone, index) =>
    input.claimed?.[index] === true && points >= milestone.points) as [boolean, boolean, boolean];
  return { week, points, claimed };
}

export function refreshBountyState(state: QuestState, now = Date.now()): boolean {
  const week = bountyWeekKey(now);
  if (state.bounty?.week === week) return false;
  state.bounty = createBountyState(now);
  return true;
}

export function readQuestState(value: unknown, level: number, now = Date.now()): QuestState {
  const input = value && typeof value === 'object' ? value as Partial<QuestState> : {};
  const storyChapter = safeInt(input.storyChapter, 0, STORY_CHAPTERS.length, 0);
  const story = STORY_CHAPTERS[storyChapter];
  const storyCount = story ? safeInt(input.storyCount, 0, story.count, 0) : 0;
  const clue = storyClue(storyChapter);
  // 旧版待领奖的角色不能被新调查条件拦住。已经完成的章节由章节号解锁回顾。
  const legacy = input.storyVersion === undefined;
  const legacyReady = legacy && !!story && storyCount >= story.count;
  const storyAccepted = !!clue && (legacy ? storyCount > 0 : input.storyAccepted === true);
  const storyClues = clue && storyAccepted && (legacyReady || Array.isArray(input.storyClues) && input.storyClues.includes(clue.id))
    ? [clue.id] : [];
  const contractRevisions = tuple(input.contractRevisions, 0, MAX_CONTRACT_REVISION, 0);
  const contractLevels = tuple(input.contractLevels, 1, MAX_LEVEL, level);
  const contractVariants = tuple(input.contractVariants, 0, 1, 0);
  const active: ContractProgress[] = [];
  if (Array.isArray(input.active)) {
    for (const raw of input.active) {
      if (!raw || typeof raw !== 'object' || active.length >= MAX_ACTIVE_CONTRACTS) continue;
      const p = raw as Partial<ContractProgress>;
      const slot = safeInt(p.slot, 0, CONTRACT_SLOTS - 1, -1);
      if (slot < 0) continue;
      const expected = contractRevisions[slot] * CONTRACT_SLOTS + slot + 1;
      if (p.offerId !== expected || active.some((entry) => entry.slot === slot)) continue;
      const visited = Array.isArray(p.visited)
        ? PATROL_SITE_IDS.filter((id) => p.visited?.includes(id)).slice(0, PATROL_SITE_IDS.length)
        : undefined;
      active.push({ offerId: expected, slot, count: safeInt(p.count, 0, 1_000_000, 0), ...(visited ? { visited } : {}) });
    }
  }
  return { ...(input.mageInitiationClaimed === true ? { mageInitiationClaimed: true } : {}),
    storyChapter, storyCount, storyVersion: 1, storyAccepted, storyClues,
    contractRevisions, contractLevels, contractVariants, active,
    daily: readDailyState(input.daily, level, now), bounty: readBountyState(input.bounty, now) };
}

export function storyReady(state: QuestState): boolean {
  const chapter = STORY_CHAPTERS[state.storyChapter], clue = storyClue(state.storyChapter);
  return !!chapter && state.storyCount >= chapter.count && (!clue || state.storyAccepted && state.storyClues.includes(clue.id));
}

function mix(seed: number): number {
  let n = seed | 0;
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return (n ^ (n >>> 16)) >>> 0;
}

function nearestMonster(level: number, roll: number): RegularMonsterKind {
  const ranked = [...REGULAR_MONSTER_KINDS].sort((a, b) => {
    const da = Math.abs((MONSTERS[a].minLevel + MONSTERS[a].maxLevel) / 2 - level);
    const db = Math.abs((MONSTERS[b].minLevel + MONSTERS[b].maxLevel) / 2 - level);
    return da - db;
  });
  return ranked[roll % Math.min(2, ranked.length)]!;
}

export function contractOffer(characterId: number, slot: number, revision: number, offerLevel: number, variant = 0): ContractOffer {
  const seed = mix(characterId ^ Math.imul(slot + 1, 0x9e3779b1) ^ Math.imul(revision + 1, 0x85ebca6b));
  const difficulties: readonly ContractDifficulty[] = ['easy', 'normal', 'hard'];
  const difficulty = difficulties[seed % difficulties.length]!;
  const values = DIFFICULTY[difficulty];
  const kind = SLOT_KINDS[slot] ?? 'hunt';
  const base: ContractOffer = {
    id: revision * CONTRACT_SLOTS + slot + 1,
    slot,
    kind,
    difficulty,
    required: kind === 'hunt' ? values.required : kind === 'patrol' ? values.patrol : values.supply,
    xp: Math.round(xpForNextLevel(offerLevel) * values.xp),
    gold: values.gold,
    sigils: values.sigils,
  };
  if (kind === 'hunt' && offerLevel >= 21) {
    const choices: readonly RegularMonsterKind[] = offerLevel < 26
      ? ['ghost', 'skullGhost'] : ['skullGhost', 'demon'];
    return { ...base, target: choices[((seed >>> 8) + variant) % choices.length]!, minLevel: offerLevel < 26 ? 21 : 26 };
  }
  if (kind === 'hunt') return { ...base, target: nearestMonster(offerLevel, (seed >>> 8) + variant) };
  if (kind === 'supply') return { ...base, item: SUPPLY_ITEMS[(seed >>> 8) % SUPPLY_ITEMS.length] };
  const sites = [...PATROL_SITE_IDS].sort((a, b) => mix(seed ^ a.length ^ a.charCodeAt(0)) - mix(seed ^ b.length ^ b.charCodeAt(0)));
  return { ...base, sites: [...sites.slice(variant), ...sites.slice(0, variant)].slice(0, values.patrol) };
}

/** 同目标的讨伐不因难度或奖励不同变成另一份任务；巡查顺序不影响完成条件。 */
export function contractObjective(offer: ContractOffer): string {
  if (offer.kind === 'hunt') return `hunt:${offer.target}:${offer.minLevel ?? 0}`;
  if (offer.kind === 'supply') return `supply:${offer.item}`;
  return `patrol:${[...offer.sites!].sort().join(',')}`;
}

/** 仅在进入世界或委托栏变化时调用；快照和击杀计数必须读取已固定的目标。 */
export function refreshContractBoard(state: QuestState, characterId: number, refreshed: readonly number[] = []): boolean {
  const active = new Set(state.active.map(p => p.slot));
  const fresh = new Set(refreshed.filter(slot => !active.has(slot)));
  let changed = false;
  for (const slot of fresh) {
    changed ||= state.contractVariants[slot] !== 0;
    state.contractVariants[slot] = 0;
  }
  const offers = state.contractRevisions.map((revision, slot) =>
    contractOffer(characterId, slot, revision, state.contractLevels[slot], state.contractVariants[slot]));
  // 旧档中已接受的重复任务全部保留；稳定栏位优先，新刷新的栏位负责避让。
  const used = new Set(state.active.map(p => contractObjective(offers[p.slot])));
  const slots = offers.map(o => o.slot).filter(slot => !active.has(slot))
    .sort((a, b) => Number(fresh.has(a)) - Number(fresh.has(b)));
  for (const slot of slots) {
    let offer = offers[slot];
    if (used.has(contractObjective(offer))) {
      // 已经发布过的栏位换内容时也换编号，拒绝旧页面迟到的领取请求。
      if (!fresh.has(slot)) state.contractRevisions[slot] = Math.min(MAX_CONTRACT_REVISION, state.contractRevisions[slot] + 1);
      state.contractVariants[slot] = 0;
      offer = contractOffer(characterId, slot, state.contractRevisions[slot], state.contractLevels[slot]);
      if (used.has(contractObjective(offer))) {
        // 同类只有两个栏位：备用讨伐目标或轮换后的巡查地点组合必定与原方案不同。
        state.contractVariants[slot] = 1;
        offer = contractOffer(characterId, slot, state.contractRevisions[slot], state.contractLevels[slot], 1);
      }
      changed = true;
    }
    used.add(contractObjective(offer));
  }
  return changed;
}

export function questSnapshot(state: QuestState, characterId: number): QuestSnapshot {
  return {
    ...state,
    storyClues: [...state.storyClues],
    contractRevisions: [...state.contractRevisions],
    contractLevels: [...state.contractLevels],
    contractVariants: [...state.contractVariants],
    daily: {
      ...state.daily,
      tasks: state.daily.tasks.map((task) => ({ ...task, ...(task.sites ? { sites: [...task.sites] } : {}) })),
      counts: [...state.daily.counts],
      claimed: [...state.daily.claimed],
      visited: [...state.daily.visited],
    },
    bounty: { ...state.bounty, claimed: [...state.bounty.claimed] },
    active: state.active.map((p) => ({ ...p, ...(p.visited ? { visited: [...p.visited] } : {}) })),
    offers: state.contractRevisions.map((revision, slot) =>
      contractOffer(characterId, slot, revision, state.contractLevels[slot], state.contractVariants[slot])),
  };
}

export function mentorPosition(size: number, faction: Faction): Point {
  const home = villagePosition(size, faction);
  return { x: home.x + (faction === 'stonewatch' ? -5.5 : 5.5), z: home.z - 4.5 };
}

export function contractBoardPosition(size: number, faction: Faction): Point {
  const home = villagePosition(size, faction);
  return { x: home.x, z: home.z + 5.5 };
}

export function patrolSites(map: GameMap): Record<PatrolSiteId, Point> {
  const landmark = (kind: 'forest' | 'meadow' | 'ruins' | 'outpost') => map.landmarks.find((site) => site.kind === kind);
  const fallback = { x: map.size / 2, z: map.size / 2 };
  const bridge = (index: number) => {
    const b = map.bridges[index];
    return b ? { x: b.x + b.w / 2, z: b.z + b.d / 2 } : fallback;
  };
  return {
    forest: landmark('forest') ?? fallback,
    meadow: landmark('meadow') ?? fallback,
    ruins: landmark('ruins') ?? fallback,
    outpost: landmark('outpost') ?? fallback,
    northBridge: bridge(0),
    middleBridge: bridge(1),
    southBridge: bridge(2),
  };
}
