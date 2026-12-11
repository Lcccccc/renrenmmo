import { describe, expect, it } from 'vitest';
import { buildItemTooltip, equipmentSlotTooltipRequest } from '../src/itemTooltip';

describe('物品属性提示数据', () => {
  it('稀有与传奇武器明示附魔，传奇护甲只标品质和真实来源', () => {
    const blade = buildItemTooltip({ item: 'dragon_blade' });
    expect(blade).toMatchObject({ quality: 'legendary', meta: '传奇 · 8 阶 · 主手', description: '中桥远古巨龙专属战利品。' });
    expect(blade.stats).toContainEqual({ label: '附魔', value: '烬冠流金' });
    expect(buildItemTooltip({ item: 'pistol_5' }).stats).toContainEqual({ label: '附魔', value: '星纹' });
    for (const item of ['dragon_plate', 'pistol_3'] as const) {
      expect(buildItemTooltip({ item }).stats.some(stat => stat.label === '附魔')).toBe(false);
    }
  });
  it('手枪显示弹匣和射程，试穿比较会计入卸盾造成的护甲损失', () => {
    const tooltip = buildItemTooltip({ item: 'pistol_1' }, { mainHand: 'sword', offHand: 'shield_1' });
    expect(tooltip.stats).toContainEqual({ label: '射程', value: '10 米' });
    expect(tooltip.stats).toContainEqual({ label: '弹匣', value: '6 发 · 无限备用弹药' });
    expect(tooltip.comparisons).toContainEqual(expect.objectContaining({ label: '减伤', tone: 'bad' }));
    expect(equipmentSlotTooltipRequest('offHand', { offHand: 'shield_1' }, 'pistol_1')).toBeNull();
    expect(equipmentSlotTooltipRequest('mainHand', { mainHand: 'pistol_1' }, 'shield_1')).toBeNull();
  });
  it('补给展示数量、堆叠、治疗和买卖价格', () => {
    expect(buildItemTooltip({ item: 'potion', count: 3 })).toMatchObject({
      name: '治疗药水',
      meta: '普通 · 1 阶 · 补给',
      count: '3',
      stackSize: '20',
      stats: [{ label: '使用效果', value: '恢复 40 点生命' }],
      buyPrice: '15 金币',
      sellPrice: '5 金币',
    });
  });

  it('武器同时比较攻击力和攻击间隔，慢武器的间隔差值标为下降', () => {
    const model = buildItemTooltip({ item: 'hammer_2' }, { mainHand: 'blade_1' }, 10);
    expect(model.stats).toEqual([
      { label: '攻击力', value: '+21' },
      { label: '攻击间隔', value: '1.1 秒' },
    ]);
    expect(model.comparisons.find(row => row.label === '攻击力')).toMatchObject({ tone: 'good' });
    expect(model.comparisons.find(row => row.label === '攻击间隔')).toMatchObject({
      delta: '+0.4秒',
      tone: 'bad',
    });
  });

  it('更换不同材质护甲时分别标出减伤提升和回复下降', () => {
    const model = buildItemTooltip({ item: 'plate_chest_1' }, { chest: 'cloth_chest_1' });
    expect(model.comparisons.find(row => row.label === '减伤')?.tone).toBe('good');
    expect(model.comparisons.find(row => row.label === '脱战回复')?.tone).toBe('bad');
  });

  it('区分当前穿戴、背包里的同款和无战斗属性变化', () => {
    expect(buildItemTooltip({ item: 'shield_1', equipped: true }, { offHand: 'shield_1' }).status)
      .toBe('当前已装备');
    expect(buildItemTooltip({ item: 'shield_1' }, { offHand: 'shield_1' }).status)
      .toBe('已装备同款');
    expect(buildItemTooltip({ item: 'cloth_head_1' }, { head: 'cloth_head_2' }).comparisons.length)
      .toBeGreaterThan(0);
  });

  it('战利品展示品质、说明和售价，不伪造战斗属性', () => {
    expect(buildItemTooltip({ item: 'sealed_scroll', count: 2 })).toMatchObject({
      meta: '稀有 · 1 阶 · 战利品',
      description: '蜡封仍然完整，没人知道里面记载了什么。',
      stats: [],
      sellPrice: '22 金币',
    });
  });

  it('套装提示按试穿后的件数点亮 3 件和 5 件效果', () => {
    const three = buildItemTooltip({ item: 'scavenger_chest' },
      { head: 'scavenger_head', hands: 'scavenger_hands', feet: 'scavenger_feet' });
    expect(three.set).toMatchObject({ name: '拾荒者', pieces: 4, total: 5 });
    expect(three.set!.bonuses.map(bonus => [bonus.pieces, bonus.active])).toEqual([[3, true], [5, false]]);

    const full = buildItemTooltip({ item: 'scavenger_chest' }, {
      head: 'scavenger_head', chest: 'scavenger_chest', hands: 'scavenger_hands',
      legs: 'scavenger_legs', feet: 'scavenger_feet',
    });
    expect(full.set).toMatchObject({ pieces: 5 });
    expect(full.set!.bonuses.every(bonus => bonus.active)).toBe(true);
    expect(buildItemTooltip({ item: 'cloth_feet_2' }).set).toBeUndefined();
  });

  it('法师套装提示按 2／4／5 件点亮并显示法力效果', () => {
    const model = buildItemTooltip({ item: 'firststar_head' }, {
      head: 'firststar_head',
      chest: 'firststar_chest',
    });
    expect(model.set).toMatchObject({ name: '初星', pieces: 2, total: 5 });
    expect(model.set!.bonuses.map(bonus => [bonus.pieces, bonus.active])).toEqual([[2, true], [4, false], [5, false]]);
    expect(model.set!.bonuses[0]!.description).toContain('法力回复 +2/秒');
  });

  it('装备槽浮层跟随试穿候选，并且不把候选误标为已装备', () => {
    const equipment = { chest: 'plate_chest_1', mainHand: 'sword' } as const;
    expect(equipmentSlotTooltipRequest('chest', equipment, 'cloth_chest_1')).toEqual({
      item: 'cloth_chest_1',
      equipped: false,
    });
    expect(equipmentSlotTooltipRequest('mainHand', equipment, 'cloth_chest_1')).toEqual({
      item: 'sword',
      equipped: true,
    });
    expect(equipmentSlotTooltipRequest('head', equipment, 'potion')).toBeNull();
  });
});
