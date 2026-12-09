import { describe, expect, it } from 'vitest';
import {
  EQUIPMENT_SETS,
  EQUIP_SLOTS,
  ITEM_IDS,
  ITEMS,
  SET_IDS,
  SET_PIECE_SLOTS,
  activeSetBonuses,
  equipmentDrop,
  readAffixes,
  rollAffixes,
  setCounts,
  setForItem,
  setForLevel,
  setStatBonuses,
  setTooltipLines,
} from '../src';
import type { Equipment, SetId } from '../src';

const gear = (set: SetId, pieces: number, extra: Equipment = {}): Equipment => ({
  ...Object.fromEntries(SET_PIECE_SLOTS.slice(0, pieces).map(slot => [slot, EQUIPMENT_SETS[set].items[slot]])),
  ...extra,
});

describe('按人物阶级的套装', () => {
  it('六套各五件，物品、槽位与套装标记一一对应', () => {
    const ids = SET_IDS.flatMap(set => SET_PIECE_SLOTS.map(slot => EQUIPMENT_SETS[set].items[slot]));
    expect(ids).toHaveLength(30);
    expect(new Set(ids).size).toBe(30);
    for (const id of ids) {
      const item = ITEMS[id];
      expect(item.set).toBeDefined();
      expect(item.maxAffixes).toBe(1);
      expect(item.slot).toBeDefined();
      expect(SET_PIECE_SLOTS).toContain(item.slot as never);
      expect(setForItem(id)).toBe(item.set);
      expect(EQUIPMENT_SETS[item.set!].quality).toBe(item.quality);
    }
    // 武器和副手不属于任何套装，不能靠它们凑齐件数。
    expect(setForItem('blade_5')).toBeUndefined();
    expect(setForItem('shield_4')).toBeUndefined();
    expect(ITEM_IDS.filter(id => ITEMS[id].set)).toHaveLength(30);
    expect(EQUIP_SLOTS).toContain('offHand');
  });

  it('只统计五个防具位，阈值和混搭分别计数', () => {
    expect(setCounts(gear('breaker', 5))).toMatchObject({ breaker: 5 });
    const mixed: Equipment = {
      head: 'garrison_head', chest: 'garrison_chest', hands: 'windstalker_hands',
      legs: 'windstalker_legs', feet: 'windstalker_feet', offHand: 'shield_3',
    };
    expect(setCounts(mixed)).toMatchObject({ garrison: 2, windstalker: 3 });
    expect(activeSetBonuses(mixed)).toEqual([
      { set: 'garrison', pieces: 2 },
      { set: 'windstalker', pieces: 2 },
    ]);
  });

  it('2/4/5 件效果逐级给出，提示行包含未激活说明', () => {
    const four = gear('oathkeeper', 4);
    expect(activeSetBonuses(four).map(effect => effect.pieces)).toEqual([2, 4]);
    const lines = setTooltipLines(four);
    expect(lines[0]).toMatchObject({ set: 'oathkeeper', pieces: 4, active: false, kind: 'header' });
    expect(lines.filter(line => line.kind === 'effect')).toHaveLength(3);
    expect(lines.filter(line => line.active)).toHaveLength(2);
    expect(setTooltipLines({}).filter(line => line.kind === 'header')).toHaveLength(0);
  });

  it('可并入属性面板的被动只在达到件数后生效', () => {
    expect(setStatBonuses(gear('pioneer', 1))).toEqual({
      armorMultiplier: 1, regen: 0, critRate: 0, lifesteal: 0, thornsMultiplier: 1,
    });
    expect(setStatBonuses(gear('pioneer', 2)).regen).toBe(1.5);
    expect(setStatBonuses(gear('garrison', 2)).armorMultiplier).toBeCloseTo(1.08);
    expect(setStatBonuses(gear('windstalker', 2)).critRate).toBeCloseTo(.04);
    expect(setStatBonuses(gear('dragonspawn', 2)).lifesteal).toBeCloseTo(.03);
    expect(setStatBonuses(gear('dragonspawn', 4)).thornsMultiplier).toBe(1.5);
    expect(setStatBonuses(gear('dragonspawn', 5)).thornsMultiplier).toBe(1.5);
  });

  it('等级边界对应六套，30 级以后没有套装', () => {
    expect([1, 4, 5, 9, 10, 14, 15, 19, 20, 24, 25, 30].map(setForLevel)).toEqual([
      'pioneer', 'pioneer', 'garrison', 'garrison', 'windstalker', 'windstalker',
      'breaker', 'breaker', 'oathkeeper', 'oathkeeper', 'dragonspawn', 'dragonspawn',
    ]);
    expect(setForLevel(31)).toBeNull();
    expect(setForLevel(0)).toBe('pioneer');
  });

  it('套装件最多保留一条词条，普通装备不受影响', () => {
    expect(rollAffixes('dragonspawn_head', () => 0.9)).toHaveLength(1);
    expect(rollAffixes('blade_5', () => 0.9)).toHaveLength(2);
    const input = [
      { kind: 'critRate', tier: 1 },
      { kind: 'thorns', tier: 2 },
    ];
    expect(readAffixes(input, 'dragonspawn_head')).toEqual([{ kind: 'critRate', tier: 1 }]);
  });

  it('套装使用独立随机源，按当前怪物等级段选部位', () => {
    const level = 12;
    const plain = equipmentDrop(level, () => 0, () => 1);
    expect(plain).not.toBeNull();
    expect(ITEMS[plain!].slot).toBeDefined();
    expect(ITEMS[plain!].set).toBeUndefined();
    const setItem = equipmentDrop(level, () => 0, () => 0);
    expect(setItem).toBe('windstalker_head');
    const noSet = equipmentDrop(31, () => 0, () => 0);
    expect(noSet).toBeNull();
  });

  it('套装最终掉率按 20 倍放大，等级边界使用对应档位的总装备概率', () => {
    const seq = (...values: number[]) => {
      let index = 0;
      return () => values[Math.min(index++, values.length - 1)]!;
    };
    // 12 级：2 阶 3% + 3 阶 1% = 4%，20 倍后套装判定为 16%。
    expect(equipmentDrop(12, () => 0.99, seq(0.159, 0))).toBe('windstalker_head');
    expect(equipmentDrop(12, () => 0.99, seq(0.161, 0))).toBeNull();
    // 20 级：4 阶 0.2% + 5 阶 0.08% = 0.28%，20 倍后为 1.12%。
    expect(equipmentDrop(20, () => 0.99, seq(0.0111, 0))).toBe('oathkeeper_head');
    expect(equipmentDrop(20, () => 0.99, seq(0.0113, 0))).toBeNull();
    // 30 级：5 阶 0.08% + 6 阶 0.02% + 7 阶 0.02% = 0.12%，20 倍后为 0.48%。
    expect(equipmentDrop(30, () => 0.99, seq(0.0047, 0))).toBe('dragonspawn_head');
    expect(equipmentDrop(30, () => 0.99, seq(0.0049, 0))).toBeNull();
  });

  it('拓荒者和守备军按 10 倍判定，5–6 级的 1 阶叠加仍高于 7–9 级', () => {
    const seq = (...values: number[]) => {
      let index = 0;
      return () => values[Math.min(index++, values.length - 1)]!;
    };
    // 1 级：只有 1 阶 10%，20% × 10 倍 = 20%。
    expect(equipmentDrop(1, () => 0.99, seq(0.199, 0))).toBe('pioneer_head');
    expect(equipmentDrop(1, () => 0.99, seq(0.201, 0))).toBeNull();
    // 4 级：1 阶 10% + 2 阶 3% = 13%，20% × 10 倍 = 26%。
    expect(equipmentDrop(4, () => 0.99, seq(0.259, 0))).toBe('pioneer_head');
    expect(equipmentDrop(4, () => 0.99, seq(0.261, 0))).toBeNull();
    // 5 级仍有 1 阶叠加，26%；7 级只剩 2 阶 3%，20% × 10 倍 = 6%。
    expect(equipmentDrop(5, () => 0.99, seq(0.259, 0))).toBe('garrison_head');
    expect(equipmentDrop(7, () => 0.99, seq(0.059, 0))).toBe('garrison_head');
    expect(equipmentDrop(7, () => 0.99, seq(0.061, 0))).toBeNull();
  });
});
