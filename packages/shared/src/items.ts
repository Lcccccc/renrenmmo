import { PLAYER_ATTACK_DAMAGE, PLAYER_ATTACK_INTERVAL_MS, POTION_HEAL, REGEN_PER_SECOND } from './constants';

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
export type WeaponKind = 'blade' | 'axe' | 'hammer';
export type Quality = 'common' | 'fine' | 'rare';
export const QUALITY_NAMES = { common: '普通', fine: '精良', rare: '稀有' } as const;
export type ItemId =
  | 'gold'
  | 'potion'
  | 'sword'
  | 'bandage'
  | 'greater_potion'
  | `${WeaponKind}_${1 | 2 | 3 | 4 | 5}`
  | `shield_${1 | 2 | 3}`
  | `${ArmorMaterial}_${ArmorSlot}_${1 | 2}`;

export interface ItemDef {
  readonly id: ItemId;
  readonly name: string;
  readonly quality: Quality;
  readonly tier: number;
  readonly stackSize: number;
  readonly maxCount: number;
  readonly usable: boolean;
  readonly slot?: EquipSlot;
  readonly material?: ArmorMaterial;
  readonly weapon?: { readonly kind: WeaponKind; readonly damage: number; readonly interval: number };
  readonly armor?: number;
  readonly regen?: number;
  readonly heal?: number;
  readonly buyPrice?: number;
  readonly sellPrice?: number;
}

function defineItems(): Record<ItemId, ItemDef> {
  const table = {} as Record<ItemId, ItemDef>;
  const add = (id: ItemId, name: string, extra: Partial<ItemDef>) => {
    const stackSize = extra.heal ? 20 : 1;
    table[id] = {
      id,
      name,
      tier: 1,
      quality: 'common',
      stackSize,
      maxCount: BAG_SIZE * stackSize,
      usable: !!extra.heal,
      ...extra,
    };
  };
  add('gold', '金币', { maxCount: 999_999_999 });
  add('potion', '治疗药水', { heal: POTION_HEAL, buyPrice: 15, sellPrice: 5 });
  add('sword', '青铜剑', {
    slot: 'mainHand',
    weapon: { kind: 'blade', damage: 8, interval: PLAYER_ATTACK_INTERVAL_MS },
    buyPrice: 100,
    sellPrice: 25,
  });
  const weapons = {
    blade: ['巡路短剑', '细钢佩剑', '碧纹长剑', '赤焰军刀', '霜星之刃'],
    axe: ['林卫手斧', '镶铁战斧', '荒牙月斧', '烬锋裂斧', '苍狼之牙'],
    hammer: ['守夜钉锤', '铸铁方锤', '山脊战锤', '熔心重锤', '雷鸣之誓'],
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
  add('bandage', '亚麻绷带', { heal: 20, buyPrice: 6, sellPrice: 2 });
  add('greater_potion', '强效治疗药水', { tier: 2, quality: 'fine', heal: 65, sellPrice: 14 });
  return table;
}

export const ITEMS: Readonly<Record<ItemId, ItemDef>> = defineItems();
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
export const FIELD_LOOT = ITEM_IDS.filter(
  (id) => id !== 'gold' && id !== 'sword' && id !== 'potion' && ITEMS[id].quality === 'common',
);
export const TREASURE_LOOT = ITEM_IDS.filter((id) => ITEMS[id].quality !== 'common');
export function isItemId(value: unknown): value is ItemId {
  return typeof value === 'string' && Object.hasOwn(ITEMS, value);
}
export function isEquipSlot(value: unknown): value is EquipSlot {
  return EQUIP_SLOTS.some((slot) => slot === value);
}
export type Inventory = Partial<Record<ItemId, number>>;
export type Equipment = Partial<Record<EquipSlot, ItemId>>;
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
export function combatStats(gear: Equipment) {
  const weapon = gear.mainHand ?? null;
  let armor = 0;
  let regen = REGEN_PER_SECOND;
  for (const id of Object.values(gear)) {
    armor += ITEMS[id].armor ?? 0;
    regen += ITEMS[id].regen ?? 0;
  }
  return {
    damage: attackDamage(weapon),
    interval: (weapon && ITEMS[weapon].weapon?.interval) || PLAYER_ATTACK_INTERVAL_MS,
    armor,
    regen,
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
