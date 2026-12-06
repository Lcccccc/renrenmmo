import { BAG_SIZE, EQUIP_SLOTS, ITEM_IDS, ITEMS, equipmentWithItem, isItemId, sanitizeInventory } from './items';
import type { Equipment, EquipSlot, Inventory, ItemId } from './items';

export interface BagStack {
  item: ItemId;
  count: number;
}
export type BagSlots = (BagStack | null)[];
export interface Bag {
  gold: number;
  slots: BagSlots;
}

export function bagTotals({ gold, slots }: Bag): Inventory {
  const total: Inventory = gold ? { gold } : {};
  for (const stack of slots) if (stack) total[stack.item] = (total[stack.item] ?? 0) + stack.count;
  return total;
}
export function bagRoom(bag: Bag, item: ItemId): number {
  if (item === 'gold') return ITEMS.gold.maxCount - bag.gold;
  const size = ITEMS[item].stackSize;
  let room = BAG_SIZE * size;
  for (const stack of bag.slots) if (stack) room -= stack.item === item ? stack.count : size;
  return room;
}
/** 先补已有堆栈，再占空格。返回实际放入的数量。 */
export function putInBag(bag: Bag, item: ItemId, count: number): number {
  if (!Number.isSafeInteger(count) || count < 1) return 0;
  if (item === 'gold') {
    const added = Math.min(count, bagRoom(bag, item));
    bag.gold += added;
    return added;
  }
  const size = ITEMS[item].stackSize;
  let left = count;
  for (const stack of bag.slots) {
    if (!left) break;
    if (stack?.item !== item) continue;
    const moved = Math.min(left, size - stack.count);
    stack.count += moved;
    left -= moved;
  }
  for (let i = 0; i < BAG_SIZE && left; i++) {
    if (bag.slots[i]) continue;
    const moved = Math.min(left, size);
    bag.slots[i] = { item, count: moved };
    left -= moved;
  }
  return count - left;
}
export function takeFromBag(bag: Bag, item: ItemId, count: number, index?: number): boolean {
  if (!Number.isSafeInteger(count) || count < 1) return false;
  if (item === 'gold') {
    if (bag.gold < count) return false;
    bag.gold -= count;
    return true;
  }
  if (index !== undefined) {
    const stack = bag.slots[index];
    if (!stack || stack.item !== item || stack.count < count) return false;
    stack.count -= count;
    if (!stack.count) bag.slots[index] = null;
    return true;
  }
  if ((bagTotals(bag)[item] ?? 0) < count) return false;
  for (let i = bag.slots.length - 1; i >= 0 && count; i--) {
    const stack = bag.slots[i];
    if (stack?.item !== item) continue;
    const moved = Math.min(stack.count, count);
    stack.count -= moved;
    count -= moved;
    if (!stack.count) bag.slots[i] = null;
  }
  return true;
}
export function readBag(items: unknown, slots?: unknown): Bag {
  const counts = sanitizeInventory(items);
  const bag: Bag = { gold: counts.gold ?? 0, slots: [] };
  if (Array.isArray(slots)) {
    bag.slots = slots.slice(0, BAG_SIZE).map((s: unknown) => {
      const stack = s as Partial<BagStack> | null;
      if (
        !stack ||
        !isItemId(stack.item) ||
        stack.item === 'gold' ||
        !Number.isSafeInteger(stack.count) ||
        stack.count! < 1
      )
        return null;
      return { item: stack.item, count: Math.min(stack.count!, ITEMS[stack.item].stackSize) };
    });
  } else {
    for (const id of ITEM_IDS) if (id !== 'gold' && counts[id]) putInBag(bag, id, counts[id]!);
  }
  return bag;
}
/** 先在副本里归还冲突装备，容量不足时原背包和装备都不变。 */
export function prepareEquipFromBag(
  bag: Bag,
  gear: Equipment,
  item: ItemId,
  index = bag.slots.findIndex((s) => s?.item === item),
): { bag: Bag; equipment: Equipment } | null {
  const slot = ITEMS[item].slot;
  if (!slot || bag.slots[index]?.item !== item || gear[slot] === item) return null;
  const next: Bag = { gold: bag.gold, slots: cloneSlots(bag.slots) };
  const equipment = equipmentWithItem(gear, item);
  const old = gear[slot];
  next.slots[index] = old ? { item: old, count: 1 } : null;
  for (const other of EQUIP_SLOTS) {
    if (other !== slot && gear[other] && !equipment[other] && putInBag(next, gear[other]!, 1) !== 1) return null;
  }
  return { bag: next, equipment };
}
export function equipFromBag(bag: Bag, gear: Equipment, item: ItemId,
  index = bag.slots.findIndex(s => s?.item === item)): boolean {
  const result = prepareEquipFromBag(bag, gear, item, index);
  if (!result) return false;
  bag.slots = result.bag.slots;
  for (const slot of EQUIP_SLOTS) delete gear[slot];
  Object.assign(gear, result.equipment);
  return true;
}
export function unequipToBag(bag: Bag, gear: Equipment, slot: EquipSlot, expected = gear[slot]): boolean {
  const id = gear[slot];
  if (!id || id !== expected || !putInBag(bag, id, 1)) return false;
  delete gear[slot];
  return true;
}
const qualityOrder = { legendary: 0, rare: 1, fine: 2, common: 3 };
function slotOrder(item: ItemId): number {
  const slot = ITEMS[item].slot;
  return slot ? EQUIP_SLOTS.indexOf(slot) : EQUIP_SLOTS.length;
}
export function sortBag(bag: Bag): void {
  const totals = bagTotals(bag);
  const ids = ITEM_IDS.filter((id) => id !== 'gold' && totals[id]);
  ids.sort(
    (a, b) =>
      slotOrder(a) - slotOrder(b) ||
      qualityOrder[ITEMS[a].quality] - qualityOrder[ITEMS[b].quality] ||
      ITEMS[b].tier - ITEMS[a].tier ||
      a.localeCompare(b),
  );
  bag.slots = [];
  for (const id of ids) putInBag(bag, id, totals[id]!);
}
/** 交换两个真实格子。只移动整堆，不合并或拆分；空的源格不算有效操作。 */
export function swapBagSlots(bag: Bag, from: number, to: number): boolean {
  if (!Number.isInteger(from) || from < 0 || from >= BAG_SIZE ||
      !Number.isInteger(to) || to < 0 || to >= BAG_SIZE || from === to) return false;
  const source = bag.slots[from];
  if (!source) return false;
  const target = bag.slots[to] ?? null;
  while (bag.slots.length <= Math.max(from, to)) bag.slots.push(null);
  bag.slots[from] = target;
  bag.slots[to] = source;
  return true;
}
export function cloneSlots(slots: BagSlots): BagSlots {
  return slots.map((stack) => stack && { ...stack });
}
