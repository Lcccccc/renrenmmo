import type { GameMap } from './map';
import type { Point } from './pathfinding';
import type { QuestState } from './quests';
import { storyClue } from './story';
import type { WorldObject } from './worldObjects';

/** 传送一次消耗的符石与金币规则集中在这里，客户端报价和服务端结算共用。 */
export const TELEPORT_ITEM = 'teleport_sigil';
export const TELEPORT_SIGIL_COST = 1;
/** 距离价：基础价 + 每 100 米加价，封顶。 */
export const TELEPORT_BASE_GOLD = 20;
export const TELEPORT_GOLD_PER_100_M = 10;
export const TELEPORT_MAX_GOLD = 80;
/** 目的地附近有未调查的任务线索或地图调查点时，每处加价，最多算三处。 */
export const TELEPORT_QUEST_GOLD = 8;
export const TELEPORT_QUEST_MAX_POINTS = 3;
export const TELEPORT_QUEST_RADIUS = 45;
export const TELEPORT_COOLDOWN_MS = 4_000;

export const TELEPORT_ERRORS = {
  invalid: '传送阵暂时无法使用。',
  dead: '倒地时不能传送。',
  distance: '需要站在传送阵内。',
  combat: '战斗中不能传送，请先脱战。',
  busy: '正在保存上一笔操作，请稍后再试。',
  gold: '金币不足。',
  item: '缺少传送符石。',
  same: '已经在目的地了。',
  cooldown: '传送阵还在充能，请稍后再试。',
} as const;

export type TeleportError = keyof typeof TELEPORT_ERRORS;

/** 报价只依赖任务进度：剧情章节与已调查的线索。 */
export type TeleportQuestState = Pick<QuestState, 'storyChapter' | 'storyClues'>;

export interface TeleportCost {
  /** 距离价 + 任务点价，服务端按同一函数重算。 */
  readonly gold: number;
  readonly sigils: number;
  readonly distanceGold: number;
  readonly questGold: number;
  readonly points: number;
  /** 米，只用于报价显示。 */
  readonly distance: number;
}

export function teleportQuestPoints(map: GameMap, quests: TeleportQuestState | undefined, to: Point):
  { points: number; clue: boolean; discoveries: number } {
  const clue = storyClue(quests?.storyChapter ?? 0);
  const pending = !!clue && !(quests?.storyClues ?? []).includes(clue.id);
  const near = (p: Point) => Math.hypot(p.x - to.x, p.z - to.z) <= TELEPORT_QUEST_RADIUS;
  const clueNear = pending && (map.sites?.story ?? []).some(s => s.clue === clue.id && near(s));
  const discoveries = (map.expansion?.discoveries ?? []).filter(near).length;
  // 未调查的当前线索算两处，再加目的地附近的地图调查点，封顶三处。
  return { points: Math.min(TELEPORT_QUEST_MAX_POINTS, (clueNear ? 2 : 0) + discoveries), clue: clueNear, discoveries };
}

export function teleportCost(map: GameMap, from: Point, to: Point, quests: TeleportQuestState | undefined): TeleportCost {
  const distance = Math.hypot(to.x - from.x, to.z - from.z);
  const distanceGold = Math.min(TELEPORT_MAX_GOLD, TELEPORT_BASE_GOLD + Math.floor(distance / 100) * TELEPORT_GOLD_PER_100_M);
  const { points } = teleportQuestPoints(map, quests, to);
  return {
    gold: distanceGold + points * TELEPORT_QUEST_GOLD,
    sigils: TELEPORT_SIGIL_COST,
    distanceGold,
    questGold: points * TELEPORT_QUEST_GOLD,
    points,
    distance: Math.round(distance),
  };
}

export function portals(map: GameMap): WorldObject[] {
  return (map.sites?.objects ?? []).filter(o => o.kind === 'portal');
}

export function portalById(map: GameMap, id: string): WorldObject | undefined {
  return portals(map).find(o => o.id === id);
}
