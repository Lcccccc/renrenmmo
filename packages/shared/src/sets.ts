import { PICKUP_RADIUS } from './constants';
import type { ArmorSlot, Equipment, ItemId } from './items';

/** 套装只覆盖五个防具位；武器和副手不参与计数。 */
export const SET_PIECE_SLOTS = ['head', 'chest', 'hands', 'legs', 'feet'] as const satisfies readonly ArmorSlot[];
export type SetPieceSlot = (typeof SET_PIECE_SLOTS)[number];

export const TIER_SET_IDS = ['pioneer', 'garrison', 'windstalker', 'breaker', 'oathkeeper', 'dragonspawn'] as const;
export const SET_IDS = [...TIER_SET_IDS, 'scavenger'] as const;
export type SetId = (typeof SET_IDS)[number];

export type SetPieceCount = 2 | 3 | 4 | 5;
export const SCAVENGER_ITEMS = [
  'scavenger_head', 'scavenger_chest', 'scavenger_hands', 'scavenger_legs', 'scavenger_feet',
] as const satisfies readonly ItemId[];
export const SCAVENGER_PICKUP_BONUS = 2;
export const SCAVENGER_PICKUPS_PER_REWARD = 6;
export const SCAVENGER_REWARD_SIGILS = 1;
export const SCAVENGER_REWARD_GOLD = 5;
export type SetFxKind =
  | 'ambush'
  | 'block'
  | 'windExtra'
  | 'windHaste'
  | 'breakerSpread'
  | 'oathShield'
  | 'lastStand'
  | 'dragonBlood';

export interface SetEffectDef {
  readonly pieces: SetPieceCount;
  readonly name: string;
  readonly text: string;
}

export interface SetGlowDef {
  /** 基础自发光强度；Ⅰ 阶不发光。 */
  readonly intensity: number;
  /** 发光层数：基础层之外，5 件套再额外加一层。 */
  readonly layers: number;
  readonly color: number;
  readonly particles: number;
  /** 0 无地面环，1 单环，2 双环。 */
  readonly rings: 0 | 1 | 2;
}

export interface EquipmentSetDef {
  readonly id: SetId;
  readonly name: string;
  /** 人物阶级 Ⅰ–Ⅵ；拾荒者是功能套装，用 0 表示无阶级。 */
  readonly tier: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  readonly levelRange: readonly [number, number];
  /** 击杀该等级段普通怪时，任意一件套装的判定概率；命中后五部位等概率。 */
  readonly dropChance: number;
  readonly quality: 'common' | 'fine' | 'rare' | 'legendary';
  readonly description: string;
  readonly color: number;
  readonly glow: SetGlowDef;
  readonly items: Readonly<Record<SetPieceSlot, ItemId>>;
  readonly effects: readonly SetEffectDef[];
}

const slots = (set: SetId): Record<SetPieceSlot, ItemId> => ({
  head: `${set}_head` as ItemId,
  chest: `${set}_chest` as ItemId,
  hands: `${set}_hands` as ItemId,
  legs: `${set}_legs` as ItemId,
  feet: `${set}_feet` as ItemId,
});

export const EQUIPMENT_SETS: Readonly<Record<SetId, EquipmentSetDef>> = {
  pioneer: {
    id: 'pioneer', name: '拓荒者', tier: 1, levelRange: [1, 4], dropChance: 0.4, quality: 'common',
    description: '为新旅人准备的轻便装束，强调恢复与第一次出手的时机。',
    color: 0xd8c7a4,
    glow: { intensity: 0, layers: 0, color: 0xd8c7a4, particles: 0, rings: 0 },
    items: slots('pioneer'),
    effects: [
      { pieces: 2, name: '旅途休整', text: '脱战回复速度 +1.5/秒。' },
      { pieces: 4, name: '野外经验', text: '治疗药水、绷带和口粮的恢复效果 +20%。' },
      { pieces: 5, name: '拓荒一击', text: '脱战满 5 秒后的下一次普攻伤害 +25%，攻击后消耗，12 秒冷却。' },
    ],
  },
  garrison: {
    id: 'garrison', name: '守备军', tier: 2, levelRange: [5, 9], dropChance: 0.3, quality: 'fine',
    description: '旧哨站守军的制式护甲，以盾牌和稳定防线为核心。',
    color: 0x9aa7b3,
    glow: { intensity: 0.08, layers: 1, color: 0x9fb6c8, particles: 0, rings: 1 },
    items: slots('garrison'),
    effects: [
      { pieces: 2, name: '列阵', text: '护甲 +8%。' },
      { pieces: 4, name: '持盾训练', text: '装备盾牌时，受到的近战伤害 -6%。' },
      { pieces: 5, name: '盾墙', text: '每 30 秒自动格挡一次攻击，减免 50% 最终伤害；首领震地与吐息不可格挡，PvP 为 35%、45 秒冷却。' },
    ],
  },
  windstalker: {
    id: 'windstalker', name: '猎风者', tier: 3, levelRange: [10, 14], dropChance: 0.16, quality: 'fine',
    description: '猎手在裂隙边缘总结出的轻甲，奖励翻滚后的连续进攻。',
    color: 0x79bfa7,
    glow: { intensity: 0.14, layers: 2, color: 0x74d9c0, particles: 4, rings: 1 },
    items: slots('windstalker'),
    effects: [
      { pieces: 2, name: '追风', text: '暴击率 +4%。' },
      { pieces: 4, name: '翻滚节奏', text: '闪避翻滚后 3 秒内攻击间隔 -10%。' },
      { pieces: 5, name: '疾风连斩', text: '近战暴击时 30% 概率追加一次 50% 伤害斩击，1.5 秒冷却；追加伤害不暴击、不触发吸血、反甲和词条。PvP 为 35%、2 秒冷却。' },
    ],
  },
  breaker: {
    id: 'breaker', name: '破军者', tier: 4, levelRange: [15, 19], dropChance: 0.06, quality: 'rare',
    description: '从裂隙战场回收的重甲，专门撕开已经破碎的防线。',
    color: 0xd07a45,
    glow: { intensity: 0.2, layers: 3, color: 0xff7545, particles: 8, rings: 1 },
    items: slots('breaker'),
    effects: [
      { pieces: 2, name: '乘隙', text: '对破甲目标造成的伤害 +8%。' },
      { pieces: 4, name: '裂甲', text: '破甲打击的破甲持续时间 +2 秒。' },
      { pieces: 5, name: '碎甲连锁', text: '对破甲目标造成伤害时，25% 概率让 4 米内另一个敌人破甲 3 秒，6 秒冷却；切磋中不扩散。' },
    ],
  },
  oathkeeper: {
    id: 'oathkeeper', name: '守誓者', tier: 5, levelRange: [20, 24], dropChance: 0.02, quality: 'rare',
    description: '守桥者留下的誓约重甲，在濒死时替佩戴者承受一次命运。',
    color: 0xd8b25f,
    glow: { intensity: 0.28, layers: 4, color: 0xffd76a, particles: 12, rings: 2 },
    items: slots('oathkeeper'),
    effects: [
      { pieces: 2, name: '守桥誓约', text: '受到首领和精锐的伤害 -8%。' },
      { pieces: 4, name: '誓约护盾', text: '每 12 秒获得可吸收 6% 最大生命的护盾，持续 10 秒，不叠加。' },
      { pieces: 5, name: '不屈誓约', text: '受到致命伤害时免疫本次伤害，生命恢复到 15%，并获得 2 秒 30% 减伤；90 秒冷却。只对 PvE 生效，切磋和 PvP 不触发。' },
    ],
  },
  dragonspawn: {
    id: 'dragonspawn', name: '龙裔', tier: 6, levelRange: [25, 30], dropChance: 0.01, quality: 'rare',
    description: '以巨龙余烬锻造的鳞甲，生命越低，龙血越沸腾。',
    color: 0xa83b36,
    glow: { intensity: 0.38, layers: 5, color: 0xff3d32, particles: 18, rings: 2 },
    items: slots('dragonspawn'),
    effects: [
      { pieces: 2, name: '龙血', text: '吸血 +3%。' },
      { pieces: 4, name: '逆鳞', text: '反甲伤害 +50%，反甲造成的破甲 +1 秒。' },
      { pieces: 5, name: '龙血觉醒', text: '生命低于 35% 时进入 6 秒龙血：吸血 +8%、反甲 +100%、攻击间隔 -10%；60 秒冷却。PvP 效果减半，切磋不触发。' },
    ],
  },
  scavenger: {
    id: 'scavenger', name: '拾荒者', tier: 0, levelRange: [25, 25], dropChance: 0, quality: 'fine',
    description: '收集战场遗留物资的布皮混搭防具。', color: 0x8c9b74,
    glow: { intensity: 0, layers: 0, color: 0x8c9b74, particles: 0, rings: 0 },
    items: slots('scavenger'),
    effects: [
      { pieces: 3, name: '捡漏', text: '拾取半径 +2 米（1.2 → 3.2 米）；仍需视线可达。' },
      { pieces: 5, name: '破烂换饷', text: '每拾取 6 次普通掉落，获得 1 枚战技徽记和 5 金币。' },
    ],
  },
};

const ITEM_TO_SET = new Map<ItemId, SetId>();
for (const id of SET_IDS) {
  for (const slot of SET_PIECE_SLOTS) ITEM_TO_SET.set(EQUIPMENT_SETS[id].items[slot], id);
}

export type SetCounts = Readonly<Record<SetId, number>>;

export function emptySetCounts(): Record<SetId, number> {
  return { pioneer: 0, garrison: 0, windstalker: 0, breaker: 0, oathkeeper: 0, dragonspawn: 0, scavenger: 0 };
}

export function setForItem(item: ItemId | undefined): SetId | undefined {
  return item ? ITEM_TO_SET.get(item) : undefined;
}

/** 只统计五个防具位，混搭时每套分别计数。 */
export function setCounts(gear: Equipment): Record<SetId, number> {
  const counts = emptySetCounts();
  for (const slot of SET_PIECE_SLOTS) {
    const id = setForItem(gear[slot]);
    if (id) counts[id]++;
  }
  return counts;
}

export function activeSetBonuses(gear: Equipment): { set: SetId; pieces: SetPieceCount }[] {
  const counts = setCounts(gear), active: { set: SetId; pieces: SetPieceCount }[] = [];
  for (const id of SET_IDS) {
    for (const effect of EQUIPMENT_SETS[id].effects) if (counts[id] >= effect.pieces) active.push({ set: id, pieces: effect.pieces });
  }
  return active;
}

export const setOf = setForItem;
export function setPieces(gear: Equipment, id: SetId): number { return setCounts(gear)[id]; }
export function setInfoFor(item: ItemId, gear: Equipment) {
  const id = setForItem(item);
  if (!id) return null;
  const def = EQUIPMENT_SETS[id], pieces = setPieces(gear, id);
  return { id, name: def.name, pieces, total: 5,
    bonuses: def.effects.map(effect => ({ pieces: effect.pieces, name: effect.name,
      description: effect.text, active: pieces >= effect.pieces })) };
}

export function pickupRadiusFor(gear: Equipment): number {
  return PICKUP_RADIUS + (setPieces(gear, 'scavenger') >= 3 ? SCAVENGER_PICKUP_BONUS : 0);
}

export function creditScavengerPickup(gear: Equipment, count: number): { count: number; reward: boolean } {
  if (setPieces(gear, 'scavenger') < 5) return { count, reward: false };
  const next = (count || 0) + 1;
  return next >= SCAVENGER_PICKUPS_PER_REWARD ? { count: 0, reward: true } : { count: next, reward: false };
}

/** 只返回能直接并入 combatStats 的被动；触发式效果由服务器维护。 */
export function setStatBonuses(gear: Equipment): {
  armorMultiplier: number; regen: number; critRate: number; lifesteal: number; thornsMultiplier: number;
} {
  const counts = setCounts(gear);
  let armorMultiplier = 1, regen = 0, critRate = 0, lifesteal = 0, thornsMultiplier = 1;
  if (counts.pioneer >= 2) regen += 1.5;
  if (counts.garrison >= 2) armorMultiplier *= 1.08;
  if (counts.windstalker >= 2) critRate += 0.04;
  if (counts.dragonspawn >= 2) lifesteal += 0.03;
  if (counts.dragonspawn >= 4) thornsMultiplier *= 1.5;
  return { armorMultiplier, regen, critRate, lifesteal, thornsMultiplier };
}

export interface SetTooltipLine {
  readonly set: SetId;
  readonly name: string;
  readonly pieces: number;
  readonly total: 5;
  readonly text: string;
  readonly active: boolean;
  readonly kind: 'header' | 'effect';
}

/** 提示框按套装分组；同一套的 2/4/5 件效果逐条给出，未达到的也能看到。 */
export function setTooltipLines(gear: Equipment): SetTooltipLine[] {
  const counts = setCounts(gear), lines: SetTooltipLine[] = [];
  for (const id of SET_IDS) {
    const count = counts[id];
    if (count <= 0) continue;
    const def = EQUIPMENT_SETS[id];
    lines.push({ set: id, name: def.name, pieces: count, total: 5, text: `${def.name} ${count}/5`, active: count >= 5, kind: 'header' });
    for (const effect of def.effects) {
      lines.push({ set: id, name: effect.name, pieces: effect.pieces, total: 5, text: effect.text,
        active: count >= effect.pieces, kind: 'effect' });
    }
  }
  return lines;
}
