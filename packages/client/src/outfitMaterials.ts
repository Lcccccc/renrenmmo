import { Color } from 'three';
import type { MeshStandardMaterial } from 'three';
import { militaryFabric } from './militaryFabric';
import { ITEMS, MILITARY_STYLES, type ItemId } from '@mmo/shared';
import { equipmentTint, isOutfitSkinMaterial } from './equipmentModels';

/** 穿戴和掉落共用原素材的 PBR 分区，不能把布料、皮带也变成整片金属。 */
export function tintOutfitMaterial(material: MeshStandardMaterial, item?: ItemId, skinTint?: number): void {
  // 新版贴图已包含纹章、材质分色和部位细节。套装光效仍由角色独立计算。
  if (material.name === 'RRA_Armor') {
    if (item && ITEMS[item].set) material.userData.militaryTier = ITEMS[item].tier;
    return;
  }
  if (isOutfitSkinMaterial(material.name)) {
    if (skinTint !== undefined) material.color.setHex(skinTint);
    material.roughness = Math.max(material.roughness, 0.5);
    material.metalness = 0;
  } else if (item) {
    const def = ITEMS[item];
    if (def.set && def.set !== 'scavenger') militaryFabric(material, MILITARY_STYLES[def.tier - 1]!, def.tier, def.slot!);
    else material.color.multiply(new Color().setRGB(...equipmentTint(item)));
  }
}
