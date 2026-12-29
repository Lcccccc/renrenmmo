import { WAREHOUSE_BASE_SIZE, WAREHOUSE_MAX_SIZE, WAREHOUSE_OFFSET_X, WAREHOUSE_OFFSET_Z, WAREHOUSE_SLOT_PRICE_STEP } from './constants';
import { ITEMS } from './items';
import type { ItemId } from './items';
import type { Point } from './pathfinding';
import { capitalServicePoint, villagePosition } from './villages';
import { CAPITAL_CITY } from './capital';
import type { Faction } from './villages';

export const WAREHOUSE_CATEGORIES = ['all', 'weapon', 'armor', 'supply', 'loot'] as const;
export type WarehouseCategory = (typeof WAREHOUSE_CATEGORIES)[number];
export const WAREHOUSE_CATEGORY_NAMES: Record<WarehouseCategory, string> = {
  all: '全部',
  weapon: '武器',
  armor: '护甲',
  supply: '补给',
  loot: '战利品',
};

/** 仓库面板的分类只看物品本身，不改变真实格子顺序。金币单列，不进分类。 */
export function warehouseCategory(item: ItemId): Exclude<WarehouseCategory, 'all'> {
  const def = ITEMS[item];
  if (def.weapon) return 'weapon';
  if (def.slot) return 'armor';
  if (def.usable || item === 'battle_sigil') return 'supply';
  return 'loot';
}

/** 仓库管理员站在村庄中心的另一侧，和商人、导师分开。 */
export function warehousePosition(mapSize: number, faction: Faction = 'stonewatch'): Point {
  const center = villagePosition(mapSize, faction);
  if (capitalServicePoint(mapSize)) return { ...CAPITAL_CITY.servicePoints.warehouse };
  return {
    x: center.x + (faction === 'tidebound' ? -WAREHOUSE_OFFSET_X : WAREHOUSE_OFFSET_X),
    z: center.z + WAREHOUSE_OFFSET_Z,
  };
}

/** 下一格扩容的价格。基础 60 格时第一格 100，之后每格递增 100。 */
export function warehouseSlotPrice(capacity: number): number {
  const current = Math.max(WAREHOUSE_BASE_SIZE, Math.min(WAREHOUSE_MAX_SIZE, Math.floor(capacity)));
  return (current - WAREHOUSE_BASE_SIZE + 1) * WAREHOUSE_SLOT_PRICE_STEP;
}

export type WarehouseUpgradeProblem = 'max' | 'gold';
export function warehouseUpgradeProblem(gold: number, capacity: number): WarehouseUpgradeProblem | null {
  if (capacity >= WAREHOUSE_MAX_SIZE) return 'max';
  return gold < warehouseSlotPrice(capacity) ? 'gold' : null;
}
