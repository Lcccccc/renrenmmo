import { describe, expect, it } from 'vitest';
import { BAG_SIZE, FORGE_RECIPES, prepareForge, readBag } from '@mmo/shared';
import { ForgeSelection, forgeAvailability, forgeComparison, forgeStatDelta } from '../src/forgeModel';

const blade = FORGE_RECIPES.find(r => r.id === 'blade_2')!;
describe('铁匠配方选择与条件', () => {
  it('首次优先可打造，其次已有原装备，不因库存变化跳走', () => {
    const selection = new ForgeSelection();
    const bag = readBag({ blade_1: 1, shield_1: 1, chain: 1, gold: 70 });
    selection.ensure(bag, 5, {});
    expect(selection.recipeId).toBe('shield_2');
    selection.ensure(readBag({ blade_1: 1, whetstone: 2, gold: 100 }), 5, {});
    expect(selection.recipeId).toBe('shield_2');
    const noMaterials = new ForgeSelection();
    noMaterials.ensure(readBag({ hammer_1: 1 }), 1, {});
    expect(noMaterials.recipeId).toBe('hammer_2');
    const empty = new ForgeSelection();
    empty.ensure(readBag({}), 1, {});
    expect(empty.recipeId).toBe('blade_2');
  });
  it('分类保持有效选择，并记住每个配方选过的真实格子', () => {
    const selection = new ForgeSelection();
    const bag = readBag({ blade_1: 2, whetstone: 4, gold: 200 });
    selection.ensure(bag, 10, {});
    const indices = selection.availability(bag, 10, {}).indices;
    selection.chooseSlot(indices[1]);
    selection.filter = 'shield';
    selection.ensure(bag, 10, {});
    expect(selection.recipes.map(r => r.id)).toContain('shield_5');
    expect(selection.recipes.every(r => r.output.startsWith('shield_'))).toBe(true);
    selection.choose('blade_2');
    expect(selection.recipeId).toBe('shield_2');
    selection.filter = 'all';
    selection.choose('blade_2');
    expect(selection.availability(bag, 10, {}).index).toBe(indices[1]);
    bag.slots[indices[1]] = { item: 'potion', count: 1 };
    expect(selection.availability(bag, 10, {}).index).toBe(indices[0]);
    bag.slots[indices[0]] = null;
    expect(selection.availability(bag, 10, {}).index).toBe(-1);
  });
  it('区分已穿戴与背包缺失，卸下后的权威库存可以立即用于打造', () => {
    const bag = readBag({ gold: 100, whetstone: 2 });
    expect(forgeAvailability(blade, bag, 5, { mainHand: 'blade_1' }))
      .toMatchObject({ index: -1, wearing: true, canForge: false, reason: '原装备正在穿戴' });
    expect(forgeAvailability(blade, bag, 5, {}).reason).toBe('缺少原装备');
    bag.slots[8] = { item: 'blade_1', count: 1 };
    expect(forgeAvailability(blade, bag, 5, {})).toMatchObject({ index: 8, canForge: true });
  });
  it('同时计算分散堆栈数量和材料缺口，不因第一个失败条件隐藏其他条件', () => {
    const recipe = FORGE_RECIPES.find(r => r.id === 'blade_3')!;
    const bag = readBag({ gold: 100, blade_2: 1, whetstone: 1 });
    bag.slots[8] = { item: 'whetstone', count: 1 };
    const state = forgeAvailability(recipe, bag, 5, {});
    expect(state).toMatchObject({ canForge: false, reason: '需要等级 10' });
    expect(state.materials).toEqual([{ item: 'whetstone', count: 3, owned: 2 }, { item: 'chain', count: 1, owned: 0 }]);
  });
  it('满背包原格升级仍可用，成功后原配方不会跳到下一阶', () => {
    const bag = readBag({ gold: 100 });
    bag.slots = Array.from({ length: BAG_SIZE }, () => ({ item: 'potion' as const, count: 20 }));
    bag.slots[5] = { item: 'blade_1', count: 1 };
    bag.slots[6] = { item: 'whetstone', count: 3 };
    const selection = new ForgeSelection();
    selection.ensure(bag, 10, {});
    expect(selection.availability(bag, 10, {}).canForge).toBe(true);
    const after = prepareForge(bag, 10, blade.id, 5, blade.input).bag!;
    selection.ensure(after, 10, {});
    expect(selection.recipeId).toBe('blade_2');
    expect(selection.availability(after, 10, {}).canForge).toBe(false);
  });
  it('比较原装备与成品属性，不把人物等级加成当成升级收益', () => {
    expect(forgeComparison('blade_1', 'blade_2')).toEqual([
      { label: '装备攻击加成', before: 6, after: 9, unit: '' },
      { label: '攻击间隔', before: 0.7, after: 0.7, unit: '秒' },
    ]);
    expect(forgeComparison('shield_1', 'shield_2')).toEqual([{ label: '护甲', before: 6, after: 12, unit: '' }]);
  });
  it('手枪攻击间隔的秒数差值不显示浮点尾数', () => {
    const [attack, interval] = forgeComparison('pistol_6', 'pistol_7');
    expect(forgeStatDelta(attack.before, attack.after)).toBe(9);
    expect(interval).toMatchObject({ before: 0.75, after: 0.85, unit: '秒' });
    expect(forgeStatDelta(interval.before, interval.after)).toBe(0.1);
    expect(forgeStatDelta(interval.after, interval.before)).toBe(-0.1);
  });
});
