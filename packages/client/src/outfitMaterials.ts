import { Color } from 'three';
import type { MeshStandardMaterial } from 'three';
import type { ItemId } from '@mmo/shared';
import { equipmentTint, isOutfitSkinMaterial } from './equipmentModels';

/** 穿戴和掉落共用原素材的 PBR 分区，不能把布料、皮带也变成整片金属。 */
export function tintOutfitMaterial(material: MeshStandardMaterial, item?: ItemId, skinTint?: number): void {
  if (isOutfitSkinMaterial(material.name)) {
    if (skinTint !== undefined) material.color.setHex(skinTint);
    material.roughness = Math.max(material.roughness, 0.5);
    material.metalness = 0;
  } else if (item) {
    material.color.multiply(new Color().setRGB(...equipmentTint(item)));
  }
}
