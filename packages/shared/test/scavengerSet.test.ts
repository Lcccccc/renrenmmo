import { describe, expect, it } from 'vitest';
import {
  FIELD_LOOT,
  FORGE_RECIPES,
  EQUIPMENT_SETS,
  ITEMS,
  MERIT_OFFERS,
  PICKUP_RADIUS,
  SCAVENGER_ITEMS,
  SCAVENGER_PICKUPS_PER_REWARD,
  TREASURE_LOOT,
  SHOP_GOODS,
  creditScavengerPickup,
  pickupRadiusFor,
  setInfoFor,
  setOf,
  setPieces,
} from '../src';
import type { Equipment } from '../src';

const full: Equipment = {
  head: 'scavenger_head',
  chest: 'scavenger_chest',
  hands: 'scavenger_hands',
  legs: 'scavenger_legs',
  feet: 'scavenger_feet',
};

describe('拾荒者套装', () => {
  it('五件白值合计 46 护甲、12 回复，部位与材质按混搭登记', () => {
    expect(SCAVENGER_ITEMS).toHaveLength(5);
    expect(SCAVENGER_ITEMS.reduce((sum, id) => sum + (ITEMS[id].armor ?? 0), 0)).toBe(46);
    expect(SCAVENGER_ITEMS.reduce((sum, id) => sum + (ITEMS[id].regen ?? 0), 0)).toBe(12);
    expect(SCAVENGER_ITEMS.map(id => ITEMS[id].slot)).toEqual(['head', 'chest', 'hands', 'legs', 'feet']);
    expect(SCAVENGER_ITEMS.map(id => ITEMS[id].material)).toEqual(['cloth', 'leather', 'cloth', 'leather', 'cloth']);
    for (const id of SCAVENGER_ITEMS) {
      expect(ITEMS[id].set).toBe('scavenger');
      expect(ITEMS[id].craftLevel).toBe(25);
      expect(setOf(id)).toBe('scavenger');
    }
  });

  it('套装件数只按实际装备统计，3 件和 5 件分别点亮', () => {
    expect(setPieces(full, 'scavenger')).toBe(5);
    const three: Equipment = { head: 'scavenger_head', chest: 'scavenger_chest', hands: 'scavenger_hands', feet: 'cloth_feet_2' };
    expect(setPieces(three, 'scavenger')).toBe(3);
    expect(setPieces({}, 'scavenger')).toBe(0);

    const info = setInfoFor('scavenger_chest', three)!;
    expect(info).toMatchObject({ name: '拾荒者', pieces: 3, total: 5 });
    expect(info.bonuses.map(bonus => [bonus.pieces, bonus.active])).toEqual([[3, true], [5, false]]);
    const five = setInfoFor('scavenger_chest', full)!;
    expect(five.bonuses.every(bonus => bonus.active)).toBe(true);
    expect(setInfoFor('cloth_feet_2', full)).toBeNull();
  });

  it('3 件把拾取半径从 1.2 米扩到 3.2 米，褪装恢复', () => {
    expect(PICKUP_RADIUS).toBe(1.2);
    expect(pickupRadiusFor({})).toBe(PICKUP_RADIUS);
    expect(pickupRadiusFor({ head: 'scavenger_head', chest: 'scavenger_chest' })).toBe(PICKUP_RADIUS);
    expect(pickupRadiusFor({ head: 'scavenger_head', chest: 'scavenger_chest', hands: 'scavenger_hands' })).toBe(3.2);
  });

  it('5 件每 6 次拾取发一次奖励，3 件不累计', () => {
    expect(SCAVENGER_PICKUPS_PER_REWARD).toBe(6);
    let count = 0;
    for (let i = 1; i < SCAVENGER_PICKUPS_PER_REWARD; i++) {
      const credit = creditScavengerPickup(full, count);
      expect(credit).toEqual({ count: i, reward: false });
      count = credit.count;
    }
    expect(creditScavengerPickup(full, count)).toEqual({ count: 0, reward: true });
    expect(creditScavengerPickup({ head: 'scavenger_head', chest: 'scavenger_chest', hands: 'scavenger_hands' }, 5))
      .toEqual({ count: 5, reward: false });
  });

  it('三件都能用同部位精制品在 25 级打造，并各有龙心余烬替代配方', () => {
    const pairs = [
      ['cloth_head_2', 'scavenger_head'],
      ['leather_chest_2', 'scavenger_chest'],
      ['cloth_hands_2', 'scavenger_hands'],
      ['leather_legs_2', 'scavenger_legs'],
      ['cloth_feet_2', 'scavenger_feet'],
    ] as const;
    for (const [input, output] of pairs) {
      const recipes = FORGE_RECIPES.filter(recipe => recipe.output === output);
      expect(recipes).toHaveLength(2);
      const base = recipes.find(recipe => !recipe.id.endsWith('_ember'))!;
      expect(base).toMatchObject({ input, output, level: 25, gold: 340 });
      expect(base.materials).toEqual([
        { item: 'refined_iron', count: 3 },
        { item: 'guard_bone', count: 1 },
      ]);
    }
  });

  it('每件 70 功勋，且不进普通商店、野外套和珍藏箱随机池', () => {
    expect(Object.values(EQUIPMENT_SETS.scavenger.items)).toEqual(SCAVENGER_ITEMS);
    for (const id of SCAVENGER_ITEMS) {
      expect(MERIT_OFFERS.filter(offer => offer.id === id && offer.cost === 70)).toHaveLength(1);
      expect(SHOP_GOODS).not.toContain(id);
      expect(FIELD_LOOT).not.toContain(id);
      expect(TREASURE_LOOT).not.toContain(id);
    }
  });
});
