import { PICKUP_RADIUS } from './constants';
import { SET_IDS } from './items';
import type { Equipment, ItemId, SetId } from './items';

export interface SetBonusDef {
  readonly pieces: 3 | 5;
  readonly name: string;
  readonly description: string;
}

export interface SetDef {
  readonly id: SetId;
  readonly name: string;
  readonly items: readonly ItemId[];
  readonly bonuses: readonly SetBonusDef[];
}

export const SCAVENGER_ITEMS = [
  'scavenger_head', 'scavenger_chest', 'scavenger_hands', 'scavenger_legs', 'scavenger_feet',
] as const satisfies readonly ItemId[];

export const SCAVENGER_PICKUP_BONUS = 2;
export const SCAVENGER_PICKUPS_PER_REWARD = 6;
export const SCAVENGER_REWARD_SIGILS = 1;
export const SCAVENGER_REWARD_GOLD = 5;

export const SETS: Readonly<Record<SetId, SetDef>> = {
  scavenger: {
    id: 'scavenger',
    name: '拾荒者',
    items: SCAVENGER_ITEMS,
    bonuses: [
      {
        pieces: 3,
        name: '捡漏',
        description: '拾取半径 +2 米（1.2 → 3.2 米）；不穿墙，不碰 PvP 保护期的战利品。',
      },
      {
        pieces: 5,
        name: '破烂换饷',
        description: '每拾取 6 次掉落，获得 1 枚战技徽记和 5 金币；背包满时落在脚边。',
      },
    ],
  },
};

const ITEM_SET = new Map<ItemId, SetId>();
for (const id of SET_IDS)
  for (const item of SETS[id].items) ITEM_SET.set(item, id);

export function setOf(item: ItemId): SetId | undefined {
  return ITEM_SET.get(item);
}

export function setPieces(gear: Equipment, id: SetId): number {
  let count = 0;
  for (const item of Object.values(gear)) if (item && ITEM_SET.get(item) === id) count++;
  return count;
}

export interface ActiveSetBonus extends SetBonusDef {
  readonly active: boolean;
}

export interface ActiveSetInfo {
  readonly id: SetId;
  readonly name: string;
  readonly pieces: number;
  readonly total: number;
  readonly bonuses: readonly ActiveSetBonus[];
}

/** 只看实际装备；试穿比较由调用方先算出候选装备再传进来。 */
export function setInfoFor(item: ItemId, gear: Equipment): ActiveSetInfo | null {
  const id = ITEM_SET.get(item);
  if (!id) return null;
  return activeSetInfo(id, gear);
}

export function activeSetInfo(id: SetId, gear: Equipment): ActiveSetInfo {
  const definition = SETS[id];
  const pieces = setPieces(gear, id);
  return {
    id,
    name: definition.name,
    pieces,
    total: definition.items.length,
    bonuses: definition.bonuses.map(bonus => ({ ...bonus, active: pieces >= bonus.pieces })),
  };
}

/** 3 件起生效；半径由服务端计算，客户端不预测拾取。 */
export function pickupRadiusFor(gear: Equipment): number {
  return PICKUP_RADIUS + (setPieces(gear, 'scavenger') >= 3 ? SCAVENGER_PICKUP_BONUS : 0);
}

/** 返回下一次计数和是否应当发放奖励；不足 5 件时原样返回，不累计。 */
export function creditScavengerPickup(
  gear: Equipment,
  count: number,
): { readonly count: number; readonly reward: boolean } {
  if (setPieces(gear, 'scavenger') < 5) return { count, reward: false };
  const next = (count || 0) + 1;
  return next >= SCAVENGER_PICKUPS_PER_REWARD ? { count: 0, reward: true } : { count: next, reward: false };
}
