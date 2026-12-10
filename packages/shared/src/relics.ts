import { bagRoom, cloneSlots, putInBag, takeFromBag } from './bag';
import type { Bag } from './bag';
import { ITEM_IDS, ITEMS, isItemId, rollAffixes } from './items';
import { SCAVENGER_ITEMS } from './sets';
import type { ItemId } from './items';
import type { Point } from './pathfinding';
import type { Faction } from './villages';
import { WAREHOUSE_BASE_SIZE, WAREHOUSE_MAX_SIZE } from './constants';

export const RELIC = {
  minLevel: 15, stock: 2, refillMs: 300_000, warningMs: 30_000, guardLevel: 18,
  takeMs: 8000, pickupMs: 3000, deliveryMs: 3000, peaceMs: 15_000, lifetimeMs: 600_000,
  speed: .85, markerMs: 2000, cell: 8, gold: 60, merit: 10,
} as const;

export interface VillageAssets { bank: Bag; merit: number; earned: number }
export function newVillageAssets(): VillageAssets {
  return { bank: { gold: 0, slots: [], capacity: WAREHOUSE_BASE_SIZE }, merit: 0, earned: 0 };
}
export function copyBag(bag: Bag): Bag {
  return { gold: bag.gold, slots: cloneSlots(bag.slots), ...(bag.capacity !== undefined ? { capacity: bag.capacity } : {}) };
}
export function honorTitle(earned: number): string {
  return earned >= 800 ? '裂隙守卫' : earned >= 300 ? '战团先锋' : earned >= 100 ? '遗迹行者' : '';
}
export type WarehouseRequest = { t: 'warehouse'; direction: 'deposit' | 'withdraw'; item: ItemId; count: number; index?: number };
export function validWarehouse(r: Partial<WarehouseRequest>): boolean {
  return (r.direction === 'deposit' || r.direction === 'withdraw') && isItemId(r.item) &&
    Number.isSafeInteger(r.count) && r.count! >= 1 && r.count! <= (r.item === 'gold' ? ITEMS.gold.maxCount : ITEMS[r.item].stackSize) &&
    (r.item === 'gold' ? r.index === undefined :
      Number.isInteger(r.index) && r.index! >= 0 && r.index! < WAREHOUSE_MAX_SIZE);
}
export function warehouseTransfer(bag: Bag, bank: Bag, r: WarehouseRequest): { bag: Bag; bank: Bag } | null {
  if (!validWarehouse(r)) return null;
  const next = { bag: copyBag(bag), bank: copyBag(bank) };
  const [from, to] = r.direction === 'deposit' ? [next.bag, next.bank] : [next.bank, next.bag];
  // 带词条的装备整格搬移，词条跟着走。
  const source = r.index === undefined ? null : from.slots[r.index];
  const affixes = source?.affixes?.length ? source.affixes : undefined;
  if (affixes && r.count !== 1) return null;
  if (bagRoom(to, r.item) < r.count || !takeFromBag(from, r.item, r.count, r.index)) return null;
  if (putInBag(to, r.item, r.count, affixes) !== r.count) return null;
  return next;
}
export interface MeritOffer { id: string; cost: number; items: { item: ItemId; count: number }[] }
export const MERIT_OFFERS: MeritOffer[] = [
  { id: 'supplies', cost: 10, items: [{ item: 'greater_potion', count: 3 }, { item: 'battle_sigil', count: 5 }] },
];
for (const item of ITEM_IDS) {
  const d = ITEMS[item];
  // 套装件只走掉落和打造，不能用功勋直接换齐，避免跳过阶级成长。
  if (d.set) continue;
  const melee = d.weapon && ['blade', 'axe', 'hammer'].includes(d.weapon.kind);
  const cost = melee ? ([0, 0, 0, 30, 60, 120][d.tier]) :
    item === 'shield_3' ? 60 : item === 'shield_2' || (d.material && d.tier === 2) ? 30 : undefined;
  if (cost) MERIT_OFFERS.push({ id: item, cost, items: [{ item, count: 1 }] });
}
// 套装件不进自动档位表：逐件 70 功勋，和 25 级打造形成两条独立路线。
for (const item of SCAVENGER_ITEMS) MERIT_OFFERS.push({ id: item, cost: 70, items: [{ item, count: 1 }] });
MERIT_OFFERS.sort((a, b) => a.cost - b.cost);

export function exchangeMerit(bag: Bag, merit: number, id: string,
  random: () => number = Math.random): { bag: Bag; merit: number } | null {
  const offer = MERIT_OFFERS.find(o => o.id === id);
  if (!offer || merit < offer.cost) return null;
  const next = copyBag(bag);
  for (const { item, count } of offer.items) {
    // 兑换的装备每件单独抽词条；补给按数量一次放入。
    if (ITEMS[item].slot) {
      for (let i = 0; i < count; i++) if (putInBag(next, item, 1, rollAffixes(item, random)) !== 1) return null;
    } else if (putInBag(next, item, count) !== count) return null;
  }
  return { bag: next, merit: merit - offer.cost };
}
export type RelicRequest =
  | { t: 'relic'; action: 'take' | 'deliver' | 'drop' | 'cancel' }
  | { t: 'relic'; action: 'pickup'; cargo: string };
export type RelicChannel = 'take' | 'pickup' | 'deliver';
export interface RelicGround extends Point { id: string; expires: number }
export interface RelicStatus {
  stock: number; guard: boolean; nextRefill: number; ground: RelicGround[];
}
export interface CarrierMarker extends Point { faction: Faction }
export type VillageMessage = WarehouseRequest | RelicRequest | { t: 'openWarehouse' } | { t: 'buyWarehouseSlot' } | { t: 'meritExchange'; offer: string };
