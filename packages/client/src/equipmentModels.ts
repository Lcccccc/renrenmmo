import { ITEMS } from '@mmo/shared';
import type { ArmorSlot, AvatarModel, EquipSlot, ItemId } from '@mmo/shared';
import catalog from './outfitCatalog.json';

export type OutfitStyle = 'peasant' | 'ranger' | 'wizard' | 'knight';
export const BASE_OUTFIT_SLOTS = ['chest', 'hands', 'legs', 'feet'] as const;
export type BaseOutfitSlot = typeof BASE_OUTFIT_SLOTS[number];

export const BASE_BODY_LAYERS = ['Shirt', 'UpperSleeves', 'LowerSleeves', 'Hands', 'Pants', 'Boots'] as const;
export type BodyLayer = typeof BASE_BODY_LAYERS[number];
// 各套胸甲和上衣只替换躯干；完整手臂由 Arms 模块替换，不能随胸甲一起隐藏。
const COVERED_LAYERS: Partial<Record<EquipSlot, readonly BodyLayer[]>> = {
  chest: ['Shirt'], hands: ['UpperSleeves', 'LowerSleeves', 'Hands'], legs: ['Pants'], feet: ['Boots'],
};

export interface ItemModelRef {
  readonly file: string;
  /** 必须整组加载的服装节点；掉落、图标与穿戴使用同一套组合。 */
  readonly parts?: readonly string[];
}

export interface WornModelRef extends ItemModelRef {
  readonly parts: readonly string[];
  readonly covers: readonly BodyLayer[];
}

export function baseOutfitFile(model: AvatarModel): string {
  return `${catalog.directory}/${model}_peasant.glb`;
}

export function baseOutfitRef(model: AvatarModel, slot: BaseOutfitSlot): WornModelRef {
  return { file: baseOutfitFile(model), parts: [`Outfit_${slot}`], covers: COVERED_LAYERS[slot] ?? [] };
}

export function itemModelRef(id: ItemId): ItemModelRef {
  const def = ITEMS[id];
  // 青铜剑来自 Fantasy Props，手枪来自 Ultimate Gun Pack，其余武器与盾来自 Medieval Weapons。
  if (def.weapon || def.slot === 'offHand') return { file: `item_${id}.glb` };
  if (def.material && def.slot) {
    return wornModelRef(id, 'male')!;
  }
  // 卷起的 Quaternius 卷轴比程序拼出的布卷更接近绷带在地上的轮廓。
  if (id === 'bandage') return { file: 'item_scroll.glb' };
  return { file: `item_${id}.glb` };
}

export function wornModelRef(id: ItemId, model: AvatarModel): WornModelRef | null {
  const def = ITEMS[id];
  if (!def.material || !def.slot) return null;
  const definition = catalog.armor[def.material];
  // 法师套装没有帽子，沿用同包的兜帽；骑士头部使用真正的盔甲。
  const style = def.slot === 'head' ? definition.headStyle : definition.style;
  const parts = def.slot === 'chest' ? definition.chestParts[def.tier >= 2 ? 1 : 0]! : [def.slot as ArmorSlot];
  return {
    file: `${catalog.directory}/${model}_${style}.glb`,
    parts: parts.map(part => `Outfit_${part}`),
    covers: COVERED_LAYERS[def.slot] ?? [],
  };
}

const WEAPON_TINT: readonly [number, number, number][] = [
  [1.04, 0.91, 0.72], [1.02, 1.03, 1.07], [0.78, 1.02, 0.90], [1.10, 0.75, 0.62], [0.75, 0.98, 1.15],
];

/** 只改变 Quaternius 原材质的色调，不改变或生成网格。 */
export function equipmentTint(id: ItemId): [number, number, number] {
  const def = ITEMS[id];
  if (def.material) {
    const tint = catalog.armor[def.material].tints[def.tier >= 2 ? 1 : 0]!;
    return [tint[0]!, tint[1]!, tint[2]!];
  }
  if (def.weapon) return WEAPON_TINT[Math.min(WEAPON_TINT.length, def.tier) - 1]!;
  if (def.slot === 'offHand') return def.tier >= 3 ? [1.08, 0.96, 0.70] : def.tier === 2 ? [0.91, 1.02, 1.08] : [1, 1, 1];
  return [1, 1, 1];
}

/** 模块服装里裸露的手臂使用独立皮肤材质，不能跟随护甲染色或金属化。 */
export function isOutfitSkinMaterial(name: string): boolean {
  return /^MI_Regular_(?:Male|Female)$/.test(name);
}

/**
 * 一个 GLB 中合并了多套同名骨架，GLTFLoader 会从第二套起给节点追加 `_1`、`_2`。
 * 后缀以该套骨架的 root 名为准，不能直接用正则删末尾数字，否则会破坏原名 `spine_01`。
 */
export function outfitTargetBoneName(name: string, rootName: string): string {
  const suffix = /^root(_\d+)$/.exec(rootName)?.[1];
  return suffix && name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
}
