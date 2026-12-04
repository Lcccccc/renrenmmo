import { ITEMS } from '@mmo/shared';
import type { ArmorMaterial, AvatarModel, EquipSlot, ItemId } from '@mmo/shared';

export type OutfitStyle = 'peasant' | 'ranger';

export const BASE_BODY_LAYERS = ['Shirt', 'UpperSleeves', 'LowerSleeves', 'Hands', 'Pants', 'Boots'] as const;
export type BodyLayer = typeof BASE_BODY_LAYERS[number];
// 胸甲的短袖和肩甲只盖住局部；整条手臂由四套素材各自的 Arms 模块提供。
const COVERED_LAYERS: Partial<Record<EquipSlot, readonly BodyLayer[]>> = {
  chest: ['Shirt'], hands: ['UpperSleeves', 'LowerSleeves', 'Hands'], legs: ['Pants'], feet: ['Boots'],
};

export interface ItemModelRef {
  readonly file: string;
  /** 合并服装包里的节点；普通单件模型没有这个字段。 */
  readonly part?: string;
}

export interface WornModelRef extends ItemModelRef {
  readonly shoulders: boolean;
  readonly covers: readonly BodyLayer[];
}

function outfitStyle(id: ItemId): OutfitStyle {
  const def = ITEMS[id];
  // 免费包没有单独的农夫帽，所有头部装备都使用官方游侠兜帽并按材质调色。
  return def.slot === 'head' || def.material !== 'cloth' ? 'ranger' : 'peasant';
}

export function itemModelRef(id: ItemId): ItemModelRef {
  const def = ITEMS[id];
  // 青铜剑来自 Fantasy Props，手枪来自 Ultimate Gun Pack，其余武器与盾来自 Medieval Weapons。
  if (def.weapon || def.slot === 'offHand') return { file: `item_${id}.glb` };
  if (def.material && def.slot) {
    return { file: `outfits/male_${outfitStyle(id)}.glb`, part: `Outfit_${def.slot}` };
  }
  // 卷起的 Quaternius 卷轴比程序拼出的布卷更接近绷带在地上的轮廓。
  if (id === 'bandage') return { file: 'item_scroll.glb' };
  return { file: `item_${id}.glb` };
}

export function wornModelRef(id: ItemId, model: AvatarModel): WornModelRef | null {
  const def = ITEMS[id];
  if (!def.material || !def.slot) return null;
  const style = outfitStyle(id);
  return {
    file: `outfits/${model}_${style}.glb`,
    part: `Outfit_${def.slot}`,
    shoulders: def.slot === 'chest' && style === 'ranger' && (def.material === 'plate' || def.tier >= 2),
    covers: COVERED_LAYERS[def.slot] ?? [],
  };
}

const ARMOR_TINT: Record<ArmorMaterial, [[number, number, number], [number, number, number]]> = {
  cloth: [[0.70, 0.82, 1.15], [0.85, 0.65, 1.20]],
  leather: [[1.05, 0.72, 0.40], [0.62, 0.95, 0.62]],
  plate: [[0.95, 1.05, 1.15], [1.20, 0.95, 0.50]],
};
const WEAPON_TINT: readonly [number, number, number][] = [
  [1.04, 0.91, 0.72], [1.02, 1.03, 1.07], [0.78, 1.02, 0.90], [1.10, 0.75, 0.62], [0.75, 0.98, 1.15],
];

/** 只改变 Quaternius 原材质的色调，不改变或生成网格。 */
export function equipmentTint(id: ItemId): [number, number, number] {
  const def = ITEMS[id];
  if (def.material) return ARMOR_TINT[def.material][def.tier >= 2 ? 1 : 0];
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
