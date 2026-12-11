import type { CharacterClass } from './classes';
import { ATTACK_RANGE, CLIENT_ATTACK_RANGE, CLIENT_HOLD_RANGE, CLIENT_PISTOL_HOLD_RANGE, CLIENT_PISTOL_RANGE,
  EQUIPMENT_DROP_TIERS, PISTOL_MAGAZINE_SIZE, PISTOL_RANGE, PISTOL_RELOAD_MS,
  PLAYER_ATTACK_DAMAGE, PLAYER_ATTACK_INTERVAL_MS, POTION_HEAL, REGEN_PER_SECOND } from './constants';
import { AFFIX_CAPS, BASE_CRIT_DAMAGE, BASE_CRIT_RATE, affixValue, readAffixList, rollAffixList } from './affixes';
import type { Affix } from './affixes';
import { EQUIPMENT_SETS, MAGE_TIER_SET_IDS, SET_PIECE_SLOTS, WARRIOR_TIER_SET_IDS, setStatBonuses } from './sets';
import type { SetId } from './sets';

export const BAG_SIZE = 40;
export const EQUIP_SLOTS = ['head', 'chest', 'hands', 'mainHand', 'offHand', 'legs', 'feet'] as const;
export type EquipSlot = (typeof EQUIP_SLOTS)[number];
export const SLOT_NAMES: Record<EquipSlot, string> = {
  head: '头部',
  chest: '胸部',
  hands: '手部',
  mainHand: '主手',
  offHand: '副手',
  legs: '腿部',
  feet: '足部',
};
export const ARMOR_SLOTS = ['head', 'chest', 'hands', 'legs', 'feet'] as const;
export type ArmorSlot = (typeof ARMOR_SLOTS)[number];
export type ArmorMaterial = 'cloth' | 'leather' | 'plate';
export type MeleeWeaponKind = 'blade' | 'axe' | 'hammer';
export type WeaponKind = MeleeWeaponKind | 'pistol';
export type Quality = 'common' | 'fine' | 'rare' | 'legendary';
export const QUALITY_NAMES = { common: '普通', fine: '精良', rare: '稀有', legendary: '传奇' } as const;
export const DRAGON_LEGENDARIES = ['dragon_blade', 'dragon_axe', 'dragon_hammer', 'dragon_pistol', 'dragon_shield', 'dragon_plate'] as const;
export type DragonLegendary = typeof DRAGON_LEGENDARIES[number];
/** 七套套装各五个防具位，共 35 件。 */
export type SetItemId = `${SetId}_${ArmorSlot}`;
export type ItemId =
  | DragonLegendary
  | 'apprentice_pistol' | 'mana_potion' | 'greater_mana_potion'
  | SetItemId
  | 'gold'
  | 'potion'
  | 'battle_sigil'
  | 'sword'
  | 'bandage'
  | 'greater_potion'
  | 'carrot'
  | 'coin_relic'
  | 'iron_key'
  | 'gold_key'
  | 'chalice'
  | 'old_book'
  | 'spellbook'
  | 'scroll'
  | 'sealed_scroll'
  | 'bottle'
  | 'small_bottles'
  | 'pouch'
  | 'rope'
  | 'chain'
  | 'whetstone'
  | 'torch'
  | 'candle'
  | 'metal_bucket'
  | 'wooden_bucket'
  | 'iron_pot'
  | 'bronze_vase'
  | 'royal_vase'
  | 'mug'
  | 'cutlery'
  | 'adventurer_bag'
  | `${MeleeWeaponKind}_${1 | 2 | 3 | 4 | 5 | 6 | 7}`
  | `pistol_${1 | 2 | 3 | 4 | 5 | 6 | 7}`
  | `shield_${1 | 2 | 3 | 4 | 5}`
  | `${ArmorMaterial}_${ArmorSlot}_${1 | 2}`
  | 'cloth_hands_3' | 'leather_feet_3' | 'plate_head_3'
  | 'cloth_chest_4' | 'leather_chest_4' | 'plate_chest_4'
  | 'rations' | 'concentrated_potion' | 'treasure_scroll' | 'fire_resist_potion'
  | 'refined_iron' | 'guard_bone' | 'rift_crystal' | 'dragon_ember';

/** PvP 战败时可能损失的普通补给；钥匙、材料和高级药剂不在其中。 */
export const PVP_LOSS_SUPPLIES = ['potion', 'bandage', 'rations', 'carrot', 'battle_sigil', 'mana_potion'] as const satisfies readonly ItemId[];

export interface ItemDef {
  readonly id: ItemId;
  readonly name: string;
  readonly quality: Quality;
  readonly tier: number;
  /** 只限制铁匠打造，拾取与穿戴不检查此等级。 */
  readonly craftLevel?: number;
  readonly stackSize: number;
  readonly maxCount: number;
  readonly usable: boolean;
  readonly slot?: EquipSlot;
  /** 套装归属；由 shared/sets.ts 的 EQUIPMENT_SETS 派生。 */
  readonly set?: SetId;
  /** 套装件最多保留一条随机词条。 */
  readonly maxAffixes?: 1;
  readonly material?: ArmorMaterial;
  readonly weapon?: { readonly kind: WeaponKind; readonly damage: number; readonly interval: number;
    readonly range?: number; readonly magazineSize?: number; readonly reloadMs?: number;
    readonly brokenMonsterBonus?: number };
  readonly armor?: number;
  readonly regen?: number;
  readonly heal?: number;
  readonly manaRestore?: number;
  readonly discardable?: boolean;
  readonly useEffect?: 'rations' | 'treasure' | 'fireResist';
  readonly description?: string;
  readonly buyPrice?: number;
  readonly sellPrice?: number;
}

function defineItems(): Record<ItemId, ItemDef> {
  const table = {} as Record<ItemId, ItemDef>;
  const add = (id: ItemId, name: string, extra: Partial<ItemDef>) => {
    const stackSize = extra.stackSize ?? (extra.heal || extra.manaRestore || extra.useEffect ? 20 : 1);
    table[id] = {
      id,
      name,
      tier: 1,
      quality: 'common',
      stackSize,
      maxCount: BAG_SIZE * stackSize,
      usable: !!(extra.heal || extra.manaRestore || extra.useEffect),
      ...extra,
    };
  };
  add('gold', '金币', { maxCount: 999_999_999 });
  add('potion', '治疗药水', { heal: POTION_HEAL, buyPrice: 15, sellPrice: 5 });
  add('battle_sigil', '战技徽记', {
    stackSize: 99,
    buyPrice: 4,
    sellPrice: 1,
    description: '镌有古老战纹，施展战技时会消耗。',
  });
  add('sword', '青铜剑', {
    slot: 'mainHand',
    weapon: { kind: 'blade', damage: 8, interval: PLAYER_ATTACK_INTERVAL_MS },
    buyPrice: 100,
    sellPrice: 25,
  });
  add('apprentice_pistol', '练习手枪', { slot: 'mainHand', discardable: false,
    weapon: { kind: 'pistol', damage: 0, interval: 800, range: PISTOL_RANGE, magazineSize: PISTOL_MAGAZINE_SIZE, reloadMs: PISTOL_RELOAD_MS },
    description: '导师授予的魔铳入门武器，仅法师可装备，不能出售、丢弃或打造。' });
  add('mana_potion', '法力药水', { manaRestore: 40, buyPrice: 20, sellPrice: 6, description: '恢复 40 点法力，仅法师可用；与生命补给共用 5 秒冷却。' });
  add('greater_mana_potion', '强效法力药水', { quality: 'fine', manaRestore: 80, buyPrice: 45, sellPrice: 14, description: '恢复 80 点法力，仅法师可用；与生命补给共用 5 秒冷却。' });
  add('pistol_1', '工坊手枪', {
    slot: 'mainHand',
    weapon: { kind: 'pistol', damage: 8, interval: 800, range: PISTOL_RANGE,
      magazineSize: PISTOL_MAGAZINE_SIZE, reloadMs: PISTOL_RELOAD_MS },
    buyPrice: 120, sellPrice: 30,
    description: '双手持握的工坊火器。无限备弹，弹匣打空后站定换弹；不能同时装备盾牌。',
  });
  const pistols = [
    { name: '巡路手枪', level: 5, damage: 12, interval: 800, reloadMs: 1900, quality: 'common' },
    { name: '护卫手枪', level: 10, damage: 15, interval: 800, reloadMs: 1850, quality: 'fine' },
    { name: '哨卫短铳', level: 15, damage: 19, interval: 800, reloadMs: 1800, quality: 'fine' },
    { name: '守誓手铳', level: 20, damage: 23, interval: 800, reloadMs: 1750, quality: 'rare' },
    { name: '斥候快铳', level: 25, damage: 22, interval: 750, reloadMs: 1400, quality: 'rare' },
    { name: '裂隙重铳', level: 30, damage: 31, interval: 850, reloadMs: 1650, quality: 'rare' },
  ] as const;
  pistols.forEach((spec, i) => add(`pistol_${(i + 2) as 2 | 3 | 4 | 5 | 6 | 7}`, spec.name, {
    tier: i + 2, craftLevel: spec.level, quality: spec.quality, slot: 'mainHand', sellPrice: 40 + i * 22,
    weapon: { kind: 'pistol', damage: spec.damage, interval: spec.interval, range: PISTOL_RANGE,
      magazineSize: PISTOL_MAGAZINE_SIZE, reloadMs: spec.reloadMs },
    description: '双手持握的工坊火器。无限备弹，站定换弹；不能同时装备盾牌。',
  }));
  const weapons = {
    blade: ['巡路短剑', '细钢佩剑', '碧纹长剑', '赤焰军刀', '霜星之刃'],
    axe: ['林卫手斧', '镶铁战斧', '荒牙月斧', '烬锋裂斧', '苍狼之牙'],
    hammer: ['矿卫战镐', '铸铁方锤', '山脊战锤', '熔心重锤', '雷鸣之誓'],
  };
  for (const kind of ['blade', 'axe', 'hammer'] as const) {
    const interval = { blade: 700, axe: 900, hammer: 1100 }[kind];
    for (const tier of [1, 2, 3, 4, 5] as const) {
      const damage = Math.round(((20 + tier * 5) * interval) / 1000) - PLAYER_ATTACK_DAMAGE;
      add(`${kind}_${tier}`, weapons[kind][tier - 1], {
        tier,
        slot: 'mainHand',
        quality: tier >= 4 ? 'rare' : tier >= 2 ? 'fine' : 'common',
        weapon: { kind, damage, interval },
        buyPrice: tier === 1 ? 80 : undefined,
        sellPrice: 16 * tier,
      });
    }
    for (const [tier, level, dps, name] of [
      [6, 25, 52, { blade: '守桥长剑', axe: '裂痕战斧', hammer: '哨站重锤' }[kind]],
      [7, 30, 58, { blade: '裂隙誓刃', axe: '余烬战斧', hammer: '裂隙战锤' }[kind]],
    ] as const) {
      add(`${kind}_${tier}`, name, {
        tier, craftLevel: level, slot: 'mainHand', quality: 'rare', sellPrice: 20 * tier,
        weapon: { kind, damage: Math.round(dps * interval / 1000) - PLAYER_ATTACK_DAMAGE, interval,
          ...(kind === 'axe' ? { brokenMonsterBonus: 0.1 } : {}) },
      });
    }
  }
  const sets = {
    cloth: { names: ['旅法', '星纹'], parts: ['兜帽', '法衣', '护腕', '长裤', '软靴'] },
    leather: { names: ['斥候', '苍隼'], parts: ['皮帽', '皮甲', '手套', '护腿', '猎靴'] },
    plate: { names: ['铁卫', '狮心'], parts: ['战盔', '胸铠', '护手', '腿铠', '战靴'] },
  };
  for (const material of ['cloth', 'leather', 'plate'] as const) {
    for (const tier of [1, 2] as const) {
      ARMOR_SLOTS.forEach((slot, i) => {
        const weight = [2, 4, 1, 3, 2][i]!;
        add(`${material}_${slot}_${tier}`, sets[material].names[tier - 1] + sets[material].parts[i], {
          tier,
          slot,
          material,
          quality: tier === 2 ? 'fine' : 'common',
          armor: weight * { cloth: 1, leather: 2, plate: 4 }[material] * tier,
          regen: { cloth: 1, leather: 0.5, plate: 0 }[material] * tier,
          buyPrice: tier === 1 ? 12 + 8 * weight : undefined,
          sellPrice: (4 + weight * 2) * tier,
        });
      });
    }
  }
  add('shield_1', '橡木圆盾', { slot: 'offHand', armor: 6, buyPrice: 45, sellPrice: 12 });
  add('shield_2', '铁箍鸢盾', { tier: 2, quality: 'fine', slot: 'offHand', armor: 12, sellPrice: 26 });
  add('shield_3', '黎明塔盾', { tier: 3, quality: 'rare', slot: 'offHand', armor: 20, sellPrice: 45 });
  add('shield_4', '守桥鸢盾', { tier: 4, craftLevel: 25, quality: 'fine', slot: 'offHand', armor: 25, sellPrice: 60 });
  add('shield_5', '遗迹塔盾', { tier: 5, craftLevel: 30, quality: 'rare', slot: 'offHand', armor: 32, sellPrice: 75 });
  const advancedArmor = [
    ['cloth_hands_3', '灰烬法护腕', 'cloth', 'hands', 25, 'fine', 4, 3],
    ['leather_feet_3', '裂纹猎靴', 'leather', 'feet', 25, 'fine', 11, 1.5],
    ['plate_head_3', '守桥战盔', 'plate', 'head', 25, 'fine', 26, 0],
    ['cloth_chest_4', '余烬法袍', 'cloth', 'chest', 30, 'rare', 13, 5],
    ['leather_chest_4', '影痕皮甲', 'leather', 'chest', 30, 'rare', 28, 2],
    ['plate_chest_4', '裂隙胸铠', 'plate', 'chest', 30, 'rare', 58, 0],
  ] as const;
  for (const [id, name, material, slot, craftLevel, quality, armor, regen] of advancedArmor) {
    add(id, name, { tier: craftLevel === 25 ? 3 : 4, craftLevel, quality,
      slot, material, armor, regen, sellPrice: craftLevel * 2 });
  }
  // 布皮混搭的套装：五个部位按材质分别取布/皮模型，不需要新素材。
  const scavenger = [
    ['scavenger_head', '拾荒者布帽', 'cloth', 'head', 7, 3],
    ['scavenger_chest', '拾荒者皮甲', 'leather', 'chest', 18, 1.5],
    ['scavenger_hands', '拾荒者布腕', 'cloth', 'hands', 4, 3],
    ['scavenger_legs', '拾荒者皮裤', 'leather', 'legs', 11, 1.5],
    ['scavenger_feet', '拾荒者布靴', 'cloth', 'feet', 6, 3],
  ] as const;
  for (const [id, name, material, slot, armor, regen] of scavenger) {
    add(id, name, {
      tier: 3, craftLevel: 25, quality: 'fine', slot, material, armor, regen, sellPrice: 50,
      set: 'scavenger',
      description: '拾荒者套装：3 件拾取半径 +2 米；5 件每拾取 6 次掉落获得 1 枚战技徽记和 5 金币。',
    });
  }
  // 六套按人物阶级铺开的防具。套装件只覆盖五个防具位，武器与副手不参与计数。
  const setArmor = [
    { set: 'pioneer', material: 'cloth', quality: 'common', tier: 1, parts: ['兜帽', '旅装', '护手', '长裤', '软靴'],
      armor: [8, 16, 4, 12, 8], regen: 0.2, buy: [20, 35, 20, 30, 20], sell: [10, 15, 10, 12, 10] },
    { set: 'garrison', material: 'plate', quality: 'fine', tier: 2, craftLevel: 5,
      parts: ['战盔', '胸铠', '护手', '腿铠', '战靴'], armor: [16, 32, 8, 24, 16], sell: [20, 25, 18, 24, 20] },
    { set: 'windstalker', material: 'leather', quality: 'fine', tier: 3, craftLevel: 10,
      parts: ['皮帽', '皮甲', '手套', '护腿', '猎靴'], armor: [15, 30, 7, 22, 16], regen: 0.2, sell: [24, 30, 20, 28, 24] },
    { set: 'breaker', material: 'plate', quality: 'rare', tier: 4, craftLevel: 15,
      parts: ['战盔', '胸铠', '护手', '腿铠', '战靴'], armor: [17, 34, 8, 26, 20], sell: [28, 36, 24, 32, 28] },
    { set: 'oathkeeper', material: 'plate', quality: 'rare', tier: 5, craftLevel: 20,
      parts: ['头盔', '胸甲', '护手', '腿甲', '战靴'], armor: [20, 40, 10, 30, 20], sell: [36, 44, 30, 40, 36] },
    { set: 'dragonspawn', material: 'plate', quality: 'rare', tier: 6, craftLevel: 25,
      parts: ['头盔', '胸甲', '护手', '腿甲', '战靴'], armor: [22, 44, 11, 33, 25], sell: [44, 52, 38, 48, 44] },
    // 法师六套：全部布甲，护甲低于同阶战士套，靠回复、护盾和法术效果补足。
    { set: 'firststar', material: 'cloth', quality: 'common', tier: 1,
      parts: ['兜帽', '法衣', '护腕', '长裤', '软靴'], armor: [7, 14, 4, 10, 7], regen: 0.4,
      buy: [20, 35, 20, 30, 20], sell: [10, 15, 10, 12, 10] },
    { set: 'frostwhisper', material: 'cloth', quality: 'fine', tier: 2, craftLevel: 5,
      parts: ['头冠', '法衣', '护腕', '长裤', '软靴'], armor: [12, 24, 6, 18, 12], regen: 0.5,
      sell: [20, 25, 18, 24, 20] },
    { set: 'firefly', material: 'cloth', quality: 'fine', tier: 3, craftLevel: 10,
      parts: ['兜帽', '法袍', '手套', '护腿', '步履'], armor: [12, 24, 6, 18, 12], regen: 0.5,
      sell: [24, 30, 20, 28, 24] },
    { set: 'riftweaver', material: 'cloth', quality: 'rare', tier: 4, craftLevel: 15,
      parts: ['面纱', '法袍', '护手', '腿衣', '行靴'], armor: [14, 28, 7, 21, 16], regen: 0.6,
      sell: [28, 36, 24, 32, 28] },
    { set: 'moonveil', material: 'cloth', quality: 'rare', tier: 5, craftLevel: 20,
      parts: ['头纱', '法衣', '护手', '长裤', '软靴'], armor: [16, 32, 8, 24, 16], regen: 0.8,
      sell: [36, 44, 30, 40, 36] },
    { set: 'sundrake', material: 'cloth', quality: 'rare', tier: 6, craftLevel: 25,
      parts: ['头冠', '法袍', '护手', '腿衣', '软靴'], armor: [18, 36, 9, 27, 20], regen: 1.0,
      sell: [44, 52, 38, 48, 44] },
  ] as const;
  for (const spec of setArmor) {
    const name = EQUIPMENT_SETS[spec.set].name;
    SET_PIECE_SLOTS.forEach((slot, i) => {
      const price = 'buy' in spec ? spec.buy[i]! : undefined;
      add(`${spec.set}_${slot}` as ItemId, name + spec.parts[i], {
        set: spec.set, maxAffixes: 1, tier: spec.tier, craftLevel: 'craftLevel' in spec ? spec.craftLevel : undefined,
        quality: spec.quality, slot, material: spec.material, armor: spec.armor[i]!,
        ...('regen' in spec ? { regen: spec.regen } : {}),
        ...(price === undefined ? {} : { buyPrice: price }),
        sellPrice: spec.sell[i]!,
      });
    });
  }
  add('bandage', '亚麻绷带', { heal: 20, buyPrice: 6, sellPrice: 2 });
  add('greater_potion', '强效治疗药水', { tier: 2, quality: 'fine', heal: 65, sellPrice: 14 });
  add('rations', '行军口粮', { useEffect: 'rations', buyPrice: 18, sellPrice: 5,
    description: '脱战后食用，移动中持续恢复生命，受击后中断。' });
  add('concentrated_potion', '浓缩治疗药', { quality: 'fine', heal: 90, sellPrice: 22 });
  add('treasure_scroll', '寻宝卷轴', { quality: 'fine', useEffect: 'treasure', sellPrice: 20,
    description: '标记最近一处可开启的已刷新宝箱。没有目标时不会消耗。' });
  add('fire_resist_potion', '抗灼药剂', { quality: 'fine', useEffect: 'fireResist', buyPrice: 90, sellPrice: 22,
    description: '30 秒内降低高阶裂隙恶魔灼热伤害的 30%。' });
  add('refined_iron', '精铁矿', { stackSize: 20, sellPrice: 8, description: '铁锁箱中的高级锻造材料。' });
  add('guard_bone', '守军骨片', { quality: 'fine', stackSize: 20, sellPrice: 12,
    description: '击败旧哨站骷髅幽魂获得的锻造材料。' });
  add('rift_crystal', '裂隙结晶', { quality: 'fine', stackSize: 20, sellPrice: 16,
    description: '裂隙恶魔和高阶精锐掉落的锻造材料。' });
  add('dragon_ember', '龙心余烬', { quality: 'rare', stackSize: 20, sellPrice: 20,
    description: '完成 25 级以上讨伐委托或在巨龙挑战中贡献达标可获得，可代替部分高阶锻造材料。' });

  // 野外杂物与珍藏品可堆叠，不占用稀缺的装备格。它们不带战斗属性，
  // 但让怪物掉落不再只是装备；卖价是它们的主要用途。
  const trade = (
    id: ItemId,
    name: string,
    quality: Quality,
    stackSize: number,
    sellPrice: number,
    description: string,
  ) => add(id, name, { quality, stackSize, sellPrice, description });
  add('carrot', '田园胡萝卜', {
    stackSize: 20,
    heal: 8,
    sellPrice: 1,
    description: '新鲜的野外食物，可以恢复少量生命。',
  });
  trade('iron_key', '旧铁钥匙', 'common', 10, 3, '开启野外铁锁箱时消耗一把。');
  trade('old_book', '旧旅行笔记', 'common', 5, 3, '记着褪色的路线和旅人传闻。');
  trade('scroll', '手抄卷轴', 'common', 10, 4, '写满难以辨认的手抄文字。');
  trade('bottle', '旧玻璃瓶', 'common', 20, 1, '炼金术师会收购的空瓶。');
  trade('pouch', '旅人皮袋', 'common', 10, 2, '结实的小皮袋，可以换些金币。');
  trade('rope', '麻绳卷', 'common', 10, 2, '冒险者总能给它找到用途。');
  trade('whetstone', '磨刀石', 'common', 10, 4, '铁匠打造进阶武器与盾牌的材料。');
  trade('candle', '黄铜烛台', 'common', 10, 3, '能为旅店的夜晚增添一点光亮。');
  trade('wooden_bucket', '箍木水桶', 'common', 5, 3, '村庄中常见的结实水桶。');
  trade('mug', '旧木杯', 'common', 10, 2, '杯沿已被岁月磨得光滑。');
  trade('cutlery', '旧餐刀', 'common', 10, 2, '刀口已钝，但仍有回收价值。');
  trade('adventurer_bag', '旅行背囊', 'common', 5, 4, '布面缝补过多次，背带依然牢固。');

  trade('coin_relic', '古币小堆', 'fine', 10, 12, '不再流通的古老铸币，收藏家愿意高价收购。');
  trade('gold_key', '镀金秘钥', 'fine', 10, 15, '开启野外珍藏箱时消耗一把。');
  trade('chalice', '白银圣杯', 'fine', 5, 18, '精心抛光的仪式器皿。');
  trade('spellbook', '铜扣秘典', 'fine', 5, 14, '封面的铜扣锁着无人能读懂的符文。');
  trade('small_bottles', '炼金瓶组', 'fine', 10, 8, '成套的小药瓶，玻璃完好无损。');
  trade('chain', '锻造铁链', 'fine', 5, 10, '铁匠打造进阶武器与盾牌的材料，来自野外掉落或宝箱。');
  trade('torch', '卫队火把', 'fine', 10, 8, '金属灯篮能在风雨中保住火苗。');
  trade('metal_bucket', '铸铁水桶', 'fine', 5, 7, '厚重耐用，金属表面有新鲜敲打痕。');
  trade('iron_pot', '炼金铁釜', 'fine', 5, 7, '釜底残留着奇怪的药草气味。');
  trade('bronze_vase', '铜纹花瓶', 'fine', 5, 11, '深色釉面下隐约可见铜质纹路。');

  trade('sealed_scroll', '封印卷轴', 'rare', 5, 22, '蜡封仍然完整，没人知道里面记载了什么。');
  trade('royal_vase', '王庭彩釉瓶', 'rare', 5, 28, '保存完好的王庭陈设，十分罕见。');
  const dragon = { quality: 'legendary', tier: 8, sellPrice: 185, description: '中桥远古巨龙专属战利品。' } as const;
  add('dragon_blade', '烬冠誓刃', { ...dragon, slot: 'mainHand', weapon: { kind: 'blade', damage: 45 - PLAYER_ATTACK_DAMAGE, interval: 700 } });
  add('dragon_axe', '断翼龙斧', { ...dragon, slot: 'mainHand', weapon: { kind: 'axe', damage: 58 - PLAYER_ATTACK_DAMAGE, interval: 900, brokenMonsterBonus: .1 } });
  add('dragon_hammer', '封印雷锤', { ...dragon, slot: 'mainHand', weapon: { kind: 'hammer', damage: 71 - PLAYER_ATTACK_DAMAGE, interval: 1100 } });
  add('dragon_pistol', '龙息手铳', { ...dragon, slot: 'mainHand', weapon: { kind: 'pistol', damage: 35, interval: 820,
    range: PISTOL_RANGE, magazineSize: PISTOL_MAGAZINE_SIZE, reloadMs: 1500 } });
  add('dragon_shield', '中桥守护之盾', { ...dragon, slot: 'offHand', armor: 38 });
  add('dragon_plate', '余烬龙鳞胸铠', { ...dragon, slot: 'chest', material: 'plate', armor: 68 });
  return table;
}

export const ITEMS: Readonly<Record<ItemId, ItemDef>> = defineItems();
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
/** 装备不再进随机杂物池，改由 equipmentDrop 按怪物等级分档掉落。 */
export const FIELD_LOOT = ITEM_IDS.filter(
  (id) => id !== 'gold' && id !== 'sword' && id !== 'potion' && id !== 'battle_sigil' &&
    !id.startsWith('pistol_') && !ITEMS[id].craftLevel && !ITEMS[id].slot &&
    !['rations', 'refined_iron', 'mana_potion'].includes(id) && ITEMS[id].quality === 'common',
);
export const TREASURE_LOOT = ITEM_IDS.filter((id) => id !== 'battle_sigil' &&
  !ITEMS[id].craftLevel && !ITEMS[id].slot && !['mana_potion', 'greater_mana_potion', 'concentrated_potion', 'treasure_scroll', 'fire_resist_potion',
    'guard_bone', 'rift_crystal', 'dragon_ember'].includes(id) && (ITEMS[id].quality === 'fine' || ITEMS[id].quality === 'rare'));

/**
 * 各档装备的掉落池。1、2 阶是商店同款与精制防具，3 阶以上只有武器、盾牌和 25/30 级防具；
 * 青铜剑和工坊手枪仍然只在商店出售。
 */
export type EquipmentDropTier = (typeof EQUIPMENT_DROP_TIERS)[number]['tier'];
const meleeOf = (tier: number) => (['blade', 'axe', 'hammer'] as const).map((kind) => `${kind}_${tier}` as ItemId);
const armorOf = (tier: 1 | 2) => ITEM_IDS.filter((id) => ITEMS[id].material && ITEMS[id].tier === tier);
export const EQUIPMENT_DROP_POOLS: Readonly<Record<EquipmentDropTier, readonly ItemId[]>> = {
  1: [...meleeOf(1), 'shield_1', ...armorOf(1)],
  2: [...meleeOf(2), 'pistol_2', 'shield_2', ...armorOf(2)],
  3: [...meleeOf(3), 'pistol_3', 'shield_3'],
  4: [...meleeOf(4), 'pistol_4'],
  5: [...meleeOf(5), 'pistol_5'],
  6: [...meleeOf(6), 'pistol_6', 'shield_4', 'cloth_hands_3', 'leather_feet_3', 'plate_head_3'],
  7: [...meleeOf(7), 'pistol_7', 'shield_5', 'cloth_chest_4', 'leather_chest_4', 'plate_chest_4'],
};

/** 一、二阶通用护甲池里仍有套装件；按职业去掉对方的套装，避免套装判定被普通装备池绕过。 */
function equipmentDropPool(tier: EquipmentDropTier, classId: CharacterClass): readonly ItemId[] {
  const pool = EQUIPMENT_DROP_POOLS[tier];
  if (tier !== 1 && tier !== 2) return pool;
  const allowed = classId === 'mage' ? MAGE_TIER_SET_IDS : WARRIOR_TIER_SET_IDS;
  return pool.filter((id) => {
    const set = ITEMS[id].set;
    return !set || allowed.some((candidate) => candidate === set);
  });
}

/** 怪物等级对应的套装阶位；六级之后不再有套装。 */
export function setForLevel(level: number, classId: CharacterClass = 'adventurer'): SetId | null {
  const sets = classId === 'mage' ? MAGE_TIER_SET_IDS : WARRIOR_TIER_SET_IDS;
  if (level <= 4) return sets[0];
  if (level <= 9) return sets[1];
  if (level <= 14) return sets[2];
  if (level <= 19) return sets[3];
  if (level <= 24) return sets[4];
  if (level <= 30) return sets[5];
  return null;
}

/**
 * 怪物等级决定它能掉哪些档位；roll 依次扣掉各档概率，命中后从该档池里等概率取一件。
 * 套装用独立的 setRandom 单独判定，概率来自该套装的 dropChance；没有命中套装时，
 * 通用装备的随机序列保持原样。classId 只决定同一次套装判定使用战士池还是法师池。
 */
export function equipmentDrop(level: number, random: () => number, setRandom: () => number = () => 1,
  classId: CharacterClass = 'adventurer'): ItemId | null {
  const setId = setForLevel(level, classId);
  if (setId) {
    if (setRandom() < EQUIPMENT_SETS[setId].dropChance) {
      const slot = SET_PIECE_SLOTS[Math.floor(setRandom() * SET_PIECE_SLOTS.length)]!;
      return EQUIPMENT_SETS[setId].items[slot];
    }
  }
  let roll = random();
  for (const band of EQUIPMENT_DROP_TIERS) {
    if (level < band.minLevel || level > band.maxLevel) continue;
    if (roll < band.chance) {
      const pool = equipmentDropPool(band.tier, classId);
      return pool[Math.floor(random() * pool.length)]!;
    }
    roll -= band.chance;
  }
  return null;
}
export function isItemId(value: unknown): value is ItemId {
  return typeof value === 'string' && Object.hasOwn(ITEMS, value);
}
export function isEquipSlot(value: unknown): value is EquipSlot {
  return EQUIP_SLOTS.some((slot) => slot === value);
}
export type Inventory = Partial<Record<ItemId, number>>;
export type Equipment = Partial<Record<EquipSlot, ItemId>>;
/** 装备位词条与装备位平行保存：Equipment 仍是物品 ID 映射，词条单独一份。 */
export type AffixMap = Partial<Record<EquipSlot, readonly Affix[]>>;

/** 品质决定词条档位上限：普通 1 档、精良 2 档、稀有与传奇 3 档。 */
export function affixMaxTier(item: ItemId): 1 | 2 | 3 {
  const quality = ITEMS[item].quality;
  return quality === 'common' ? 1 : quality === 'fine' ? 2 : 3;
}
/** 生成装备时抽词条；非装备不抽。套装件最多 1 条。 */
export function rollAffixes(item: ItemId, random: () => number): Affix[] {
  return ITEMS[item].slot ? rollAffixList(affixMaxTier(item), random, ITEMS[item].maxAffixes) : [];
}
/** 读存档或协议里的词条；非装备、非法值与超量一律丢弃。 */
export function readAffixes(value: unknown, item: ItemId): Affix[] {
  return ITEMS[item].slot ? readAffixList(value, affixMaxTier(item), ITEMS[item].maxAffixes) : [];
}
/** 读整份装备位词条：只保留当前穿着的装备位，其余一律丢弃。 */
export function readAffixMap(value: unknown, gear: Equipment): AffixMap {
  const map: AffixMap = {};
  if (!value || typeof value !== 'object') return map;
  for (const slot of EQUIP_SLOTS) {
    const item = gear[slot];
    if (!item) continue;
    const affixes = readAffixes((value as Record<string, unknown>)[slot], item);
    if (affixes.length) map[slot] = affixes;
  }
  return map;
}

/** 试穿和正式换装共用副手互斥规则；背包容量由 prepareEquipFromBag 校验。 */
export function equipmentWithItem(gear: Equipment, item: ItemId): Equipment {
  const result = { ...gear };
  const slot = ITEMS[item].slot;
  if (!slot) return result;
  if (ITEMS[item].weapon?.kind === 'pistol') delete result.offHand;
  if (slot === 'offHand' && result.mainHand && ITEMS[result.mainHand].weapon?.kind === 'pistol') delete result.mainHand;
  result[slot] = item;
  return result;
}

/** 词条跟随装备位搬运：换上的格子词条进装备位，被互斥替下的装备位词条清掉。 */
export function equipmentAffixesWithItem(gear: Equipment, affixes: AffixMap, item: ItemId,
  itemAffixes: readonly Affix[] = []): AffixMap {
  const result: AffixMap = { ...affixes };
  const slot = ITEMS[item].slot;
  if (!slot) return result;
  const next = equipmentWithItem(gear, item);
  for (const key of EQUIP_SLOTS) if (!next[key]) delete result[key];
  if (itemAffixes.length) result[slot] = [...itemAffixes];
  else delete result[slot];
  return result;
}

export function isPistol(gear: Equipment): boolean {
  return !!gear.mainHand && ITEMS[gear.mainHand].weapon?.kind === 'pistol';
}

/** 客户端必须提前停步；距离回差避免目标轻微移动时不断追停。 */
export function attackProfile(gear: Equipment) {
  return isPistol(gear)
    ? { range: PISTOL_RANGE, stopRange: CLIENT_PISTOL_RANGE, holdRange: CLIENT_PISTOL_HOLD_RANGE }
    : { range: ATTACK_RANGE, stopRange: CLIENT_ATTACK_RANGE, holdRange: CLIENT_HOLD_RANGE };
}
export function sanitizeInventory(value: unknown): Inventory {
  const out: Inventory = {};
  if (!value || typeof value !== 'object') return out;
  for (const id of ITEM_IDS) {
    const n = (value as Inventory)[id];
    if (typeof n === 'number' && Number.isFinite(n) && n >= 1)
      out[id] = Math.min(ITEMS[id].maxCount, Math.floor(n));
  }
  return out;
}
export function sameInventory(a: Inventory, b: Inventory): boolean {
  return ITEM_IDS.every((id) => (a[id] ?? 0) === (b[id] ?? 0));
}
export function sanitizeWeapon(value: unknown): ItemId | null {
  return isItemId(value) && ITEMS[value].weapon ? value : null;
}
export function readEquipment(value: unknown, oldWeapon?: unknown): Equipment {
  const gear: Equipment = {};
  if (!value || typeof value !== 'object') {
    const weapon = sanitizeWeapon(oldWeapon);
    return weapon ? { mainHand: weapon } : {};
  }
  for (const slot of EQUIP_SLOTS) {
    const item = (value as Equipment)[slot];
    if (isItemId(item) && ITEMS[item].slot === slot) gear[slot] = item;
  }
  return gear;
}
export function attackDamage(weapon: ItemId | null): number {
  return PLAYER_ATTACK_DAMAGE + (weapon ? (ITEMS[weapon].weapon?.damage ?? 0) : 0);
}
export function combatStats(gear: Equipment, affixes: AffixMap = {}) {
  const weapon = gear.mainHand ?? null;
  let armor = 0;
  let regen = REGEN_PER_SECOND;
  let critRate = BASE_CRIT_RATE;
  let critDamage = BASE_CRIT_DAMAGE;
  let lifesteal = 0;
  let thorns = 0;
  const setStats = setStatBonuses(gear);
  for (const slot of EQUIP_SLOTS) {
    const id = gear[slot];
    if (!id) continue;
    armor += ITEMS[id].armor ?? 0;
    regen += ITEMS[id].regen ?? 0;
    for (const affix of affixes[slot] ?? []) {
      const value = affixValue(affix);
      if (affix.kind === 'critRate') critRate += value;
      else if (affix.kind === 'critDamage') critDamage += value;
      else if (affix.kind === 'lifesteal') lifesteal += value;
      else thorns += value;
    }
  }
  armor = Math.round(armor * setStats.armorMultiplier);
  regen += setStats.regen;
  critRate += setStats.critRate;
  lifesteal += setStats.lifesteal;
  thorns *= setStats.thornsMultiplier;
  return {
    damage: attackDamage(weapon),
    interval: (weapon && ITEMS[weapon].weapon?.interval) || PLAYER_ATTACK_INTERVAL_MS,
    armor,
    regen,
    critRate: Math.min(AFFIX_CAPS.critRate, critRate),
    critDamage: Math.min(AFFIX_CAPS.critDamage, critDamage),
    lifesteal: Math.min(AFFIX_CAPS.lifesteal, lifesteal),
    thorns: Math.min(AFFIX_CAPS.thorns, thorns),
    mage: setStats.mage,
  };
}
export function armoredDamage(raw: number, armor: number): number {
  return Math.max(1, Math.round((raw * 100) / (100 + armor)));
}
export function carriedItems(items: Inventory, gear: Equipment): Inventory {
  const total = { ...items };
  for (const id of Object.values(gear)) total[id] = (total[id] ?? 0) + 1;
  return total;
}

/** 拾取与交易不限制职业；所有穿戴和试穿入口共用此判定。 */
export function canEquipClass(classId: CharacterClass, item: ItemId): boolean {
  const def = ITEMS[item];
  if (!def.slot || (item === 'apprentice_pistol' && classId !== 'mage')) return false;
  return classId !== 'mage' || def.weapon?.kind === 'pistol' || def.material === 'cloth';
}
