import {
  bagTotals, cloneSlots, PVP_GOLD_LOSS_MAX, PVP_GOLD_LOSS_PERCENT, PVP_LOSS_SUPPLIES,
  PVP_SUPPLY_LOSS_MAX, PVP_SUPPLY_LOSS_PERCENT, PVP_SUPPLY_RETAIN_MIN, takeFromBag,
} from '@mmo/shared';
import type { Bag, ItemId } from '@mmo/shared';

export interface PvpLoss {
  bag: Bag;
  drops: { item: ItemId; count: number }[];
}

/** 在背包副本上算好整次损失，事务重试时不重新选择补给。 */
export function planPvpLoss(bag: Bag, random: () => number): PvpLoss {
  const next: Bag = { gold: bag.gold, slots: cloneSlots(bag.slots) };
  const drops: PvpLoss['drops'] = [];
  const gold = Math.min(PVP_GOLD_LOSS_MAX, Math.floor(next.gold * PVP_GOLD_LOSS_PERCENT / 100));
  if (gold > 0) {
    next.gold -= gold;
    drops.push({ item: 'gold', count: gold });
  }

  const totals = bagTotals(next);
  const candidates = PVP_LOSS_SUPPLIES.filter(item => (totals[item] ?? 0) > PVP_SUPPLY_RETAIN_MIN);
  if (candidates.length) {
    const index = Math.min(candidates.length - 1, Math.floor(random() * candidates.length));
    const item = candidates[index]!;
    const owned = totals[item]!;
    const count = Math.min(PVP_SUPPLY_LOSS_MAX,
      Math.ceil(owned * PVP_SUPPLY_LOSS_PERCENT / 100), owned - PVP_SUPPLY_RETAIN_MIN);
    takeFromBag(next, item, count);
    drops.push({ item, count });
  }
  return { bag: next, drops };
}
