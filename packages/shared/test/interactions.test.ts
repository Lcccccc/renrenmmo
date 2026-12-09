import { describe, expect, it } from 'vitest';
import { BAG_SIZE, ITEMS } from '../src/items';
import { CHESTS, FORGE_RECIPES, chestRewards, prepareForge } from '../src/interactions';
import type { Bag } from '../src/bag';

describe('营地交互规则', () => {
  it('三档宝箱奖励范围与钥匙概率边界正确', () => {
    for (const kind of ['supply', 'iron', 'treasure'] as const) {
      const low = chestRewards(kind, () => 0);
      const high = chestRewards(kind, () => 0.999999);
      expect(low[0].count).toBe({ supply: 10, iron: 30, treasure: 80 }[kind]);
      expect(high[0].count).toBe({ supply: 20, iron: 50, treasure: 120 }[kind]);
      expect(high.some((r) => r.item === 'iron_key' || r.item === 'gold_key')).toBe(false);
      expect(CHESTS[kind].cooldownMs).toBeGreaterThan(0);
    }
    expect(chestRewards('supply', () => 0.25).some((r) => r.item === 'iron_key')).toBe(false);
    expect(chestRewards('iron', () => 0.2).some((r) => r.item === 'gold_key')).toBe(false);
    // 8% 的套装奖励按 20 倍放大后平均每箱 1.6 件：最低 1 件，最高 2 件。
    expect(chestRewards('treasure', () => 0).filter((r) => ITEMS[r.item].set)).toHaveLength(2);
    expect(chestRewards('treasure', () => 0.999999).filter((r) => ITEMS[r.item].set)).toHaveLength(1);
  });
  for (const recipe of FORGE_RECIPES) {
    it(`${recipe.id} 满包也可原格打造，重复请求不能再消费`, () => {
      const bag: Bag = {
        gold: recipe.gold,
        slots: Array.from({ length: BAG_SIZE }, () => ({ item: 'mug', count: 10 })),
      };
      bag.slots[0] = { item: recipe.input, count: 1 };
      recipe.materials.forEach((m, i) => {
        bag.slots[i + 1] = { ...m };
      });
      const before = JSON.parse(JSON.stringify(bag));
      const result = prepareForge(bag, recipe.level, recipe.id, 0, recipe.input);
      expect(result.problem).toBeUndefined();
      expect(result.bag?.slots[0]).toEqual({ item: recipe.output, count: 1 });
      expect(result.bag?.gold).toBe(0);
      expect(bag).toEqual(before);
      expect(prepareForge(result.bag!, recipe.level, recipe.id, 0, recipe.input).problem).toBe('input');
      expect(ITEMS[recipe.output].sellPrice).toBeLessThan(recipe.gold);
    });
  }
  it('等级、金币、材料、原格与非法配方失败均不扣物品', () => {
    const bag: Bag = {
      gold: 100,
      slots: [
        { item: 'blade_1', count: 1 },
        { item: 'whetstone', count: 2 },
      ],
    };
    const before = JSON.parse(JSON.stringify(bag));
    expect(prepareForge(bag, 4, 'blade_2', 0, 'blade_1').problem).toBe('level');
    expect(prepareForge({ ...bag, gold: 99 }, 5, 'blade_2', 0, 'blade_1').problem).toBe('gold');
    expect(prepareForge({ ...bag, slots: bag.slots.slice(0, 1) }, 5, 'blade_2', 0, 'blade_1').problem).toBe(
      'materials',
    );
    expect(prepareForge(bag, 5, 'blade_2', 2, 'blade_1').problem).toBe('input');
    expect(prepareForge(bag, 5, 'missing', 0, 'blade_1').problem).toBe('invalid');
    expect(prepareForge(bag, 5, 'blade_2', NaN, 'blade_1').problem).toBe('invalid');
    expect(bag).toEqual(before);
  });
});
