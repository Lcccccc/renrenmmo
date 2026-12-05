import type { Color, MeshStandardMaterial } from 'three';
import { isOutfitSkinMaterial } from './equipmentModels';

/** 身体和服装露肤使用同一乘色，只改该人物的材质副本。 */
export function updateSkinTint(entries: readonly { material: MeshStandardMaterial; color: Color }[], tint: number): void {
  for (const { material, color } of entries) {
    if (!material.userData.entitySkin && material.name !== 'Skin' && material.name !== 'Hands' && !isOutfitSkinMaterial(material.name)) continue;
    material.color.setHex(tint);
    color.copy(material.color);
  }
}
