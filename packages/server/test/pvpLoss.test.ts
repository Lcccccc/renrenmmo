import { describe, expect, it, vi } from 'vitest';
import { bagTotals, readBag } from '@mmo/shared';
import { planPvpLoss } from '../src/pvpLoss';

describe('PvP 温和掉落', () => {
  it('最多损失 100 金和一种普通补给，原背包及格子顺序不变', () => {
    const bag = readBag({ gold: 5000, potion: 8, bandage: 7, dragon_blade: 1, iron_key: 3, refined_iron: 4 });
    const original = structuredClone(bag);
    const loss = planPvpLoss(bag, () => 0);
    expect(loss.drops).toEqual([{ item: 'gold', count: 100 }, { item: 'potion', count: 1 }]);
    expect(bag).toEqual(original);
    expect(bagTotals(loss.bag)).toMatchObject({
      gold: 4900, potion: 7, bandage: 7, dragon_blade: 1, iron_key: 3, refined_iron: 4,
    });
    expect(loss.bag.slots.map(stack => stack?.item)).toEqual(bag.slots.map(stack => stack?.item));
  });

  it('金币不足 10 时保留，补给至少留下两件且最多掉两件', () => {
    for (const [owned, dropped] of [[1, 0], [2, 0], [3, 1], [8, 1], [20, 2], [99, 2]]) {
      const loss = planPvpLoss(readBag({ gold: 9, battle_sigil: owned }), () => 0);
      expect(loss.drops).toEqual(dropped ? [{ item: 'battle_sigil', count: dropped }] : []);
      expect(bagTotals(loss.bag)).toMatchObject({ gold: 9, battle_sigil: owned - dropped });
    }
    expect(planPvpLoss(readBag({ gold: 10 }), () => 0).drops).toEqual([{ item: 'gold', count: 1 }]);
    expect(planPvpLoss(readBag({ gold: 290 }), () => 0).drops).toEqual([{ item: 'gold', count: 29 }]);
  });

  it('五种普通补给等概率选一种，材料、钥匙和高级药剂始终保留', () => {
    const bag = readBag({ potion: 3, bandage: 3, rations: 3, carrot: 3, battle_sigil: 3,
      greater_potion: 8, treasure_scroll: 8, whetstone: 8, gold_key: 8 });
    const chosen = [0, .2, .4, .6, .999].map(roll => planPvpLoss(bag, () => roll).drops[0]);
    expect(chosen).toEqual(['potion', 'bandage', 'rations', 'carrot', 'battle_sigil']
      .map(item => ({ item, count: 1 })));
    const noSupply = vi.fn(() => 0);
    expect(planPvpLoss(readBag({ gold: 2, greater_potion: 8, whetstone: 8 }), noSupply).drops).toEqual([]);
    expect(noSupply).not.toHaveBeenCalled();
  });
});
