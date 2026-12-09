import { describe, expect, it } from 'vitest';
import {
  attackProfile, BAG_SIZE, carriedItems, bagTotals, decodeClientMsg, equipFromBag, equipmentWithItem,
  FIELD_LOOT, FORGE_RECIPES, GAME_PROTOCOL_VERSION, MAP_LAYOUT_VERSION, ITEMS, prepareEquipFromBag,
} from '../src/index';
import type { AffixMap, Bag, Equipment } from '../src/index';

describe('手枪规则与互斥换装', () => {
  it('射程保留客户端余量，商店可购买且不混入野外随机掉落或打造', () => {
    const ranged = attackProfile({ mainHand: 'pistol_1' }), melee = attackProfile({ mainHand: 'sword' });
    expect(ranged.stopRange).toBeLessThan(ranged.holdRange);
    expect(ranged.holdRange).toBeLessThan(ranged.range);
    expect(melee.range).toBe(2);
    expect(ranged.range).toBe(10);
    expect(ITEMS.pistol_1.buyPrice).toBe(120);
    expect(FIELD_LOOT).not.toContain('pistol_1');
    expect(FORGE_RECIPES.find(r => r.id === 'pistol_2')).toMatchObject({ input: 'pistol_1', output: 'pistol_2', level: 5 });
  });

  it('刀盾换手枪保留所有物品并与试穿预览一致', () => {
    const gear: Equipment = { mainHand: 'sword', offHand: 'shield_1', chest: 'leather_chest_1' };
    const affixes: AffixMap = {};
    const bag: Bag = { gold: 7, slots: [{ item: 'pistol_1', count: 1 }, null, { item: 'potion', count: 4 }] };
    const before = carriedItems(bagTotals(bag), gear);
    const preview = equipmentWithItem(gear, 'pistol_1');
    expect(equipFromBag(bag, gear, affixes, 'pistol_1', 0)).toBe(true);
    expect(gear).toEqual(preview);
    expect(gear.offHand).toBeUndefined();
    expect(bag.slots.slice(0, 2)).toEqual([{ item: 'sword', count: 1 }, { item: 'shield_1', count: 1 }]);
    expect(carriedItems(bagTotals(bag), gear)).toEqual(before);
    expect(equipFromBag(bag, gear, affixes, 'shield_1', 1)).toBe(true);
    expect(gear.mainHand).toBeUndefined();
    expect(carriedItems(bagTotals(bag), gear)).toEqual(before);
  });

  it('满包放不下旧刀和盾时整笔拒绝，空主手则可用手枪原格收盾', () => {
    const bag: Bag = { gold: 0, slots: Array.from({ length: BAG_SIZE }, () => ({ item: 'sword', count: 1 })) };
    bag.slots[3] = { item: 'pistol_1', count: 1 };
    const gear: Equipment = { mainHand: 'axe_1', offHand: 'shield_1' };
    const affixes: AffixMap = {};
    const before = JSON.parse(JSON.stringify({ bag, gear }));
    expect(prepareEquipFromBag(bag, gear, affixes, 'pistol_1', 3)).toBeNull();
    expect(equipFromBag(bag, gear, affixes, 'pistol_1', 3)).toBe(false);
    expect({ bag, gear }).toEqual(before);
    delete gear.mainHand;
    expect(equipFromBag(bag, gear, affixes, 'pistol_1', 3)).toBe(true);
    expect(bag.slots[3]).toEqual({ item: 'shield_1', count: 1 });
    expect(gear).toEqual({ mainHand: 'pistol_1' });
  });

  it('换弹意图不接受客户端上报弹量，协议版本可区分旧客户端', () => {
    expect(decodeClientMsg(JSON.stringify({ t: 'reload' }))).toEqual({ t: 'reload' });
    for (const fields of [{ rounds: 6 }, { reloadUntil: 0 }, { damage: 999 }])
      expect(decodeClientMsg(JSON.stringify({ t: 'reload', ...fields }))).toBeNull();
    for (const protocolVersion of [0, -1, '1', 1.5, Number.MAX_SAFE_INTEGER + 1])
      expect(decodeClientMsg(JSON.stringify({ t: 'join', token: 'token', protocolVersion }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({ t: 'join', token: 'token', mapVersion: MAP_LAYOUT_VERSION, protocolVersion: GAME_PROTOCOL_VERSION })))
      .toMatchObject({ protocolVersion: GAME_PROTOCOL_VERSION });
  });
});
