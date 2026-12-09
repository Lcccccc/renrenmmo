import { expect, it } from 'vitest';
import { MeshStandardMaterial, Texture } from 'three';
import { equipmentTint } from '../src/equipmentModels';
import { tintOutfitMaterial } from '../src/outfitMaterials';

it('金属分区与布料粗糙度沿用源贴图，换色不污染共享材质', () => {
  const source = new MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.9 });
  source.name = 'MI_Knight';
  source.metalnessMap = new Texture(); source.roughnessMap = new Texture(); source.normalMap = new Texture();
  const worn = source.clone();
  tintOutfitMaterial(worn, 'plate_chest_2', 0x68452f);
  expect(worn.metalnessMap).toBe(source.metalnessMap);
  expect(worn.roughnessMap).toBe(source.roughnessMap);
  expect(worn.normalMap).toBe(source.normalMap);
  expect(worn.metalness).toBe(1);
  expect(worn.roughness).toBe(0.9);
  expect(worn.color.equals(source.color)).toBe(false);
  expect(source.color.getHex()).toBe(0xffffff);
});

it('基础衣物保留原色，裸露皮肤只跟随肤色', () => {
  const material = new MeshStandardMaterial({ color: 0x4e7258 }); material.name = 'MI_Peasant';
  tintOutfitMaterial(material, undefined, 0x68452f);
  expect(material.color.getHex()).toBe(0x4e7258);
  material.name = 'MI_Regular_Male'; material.metalness = 1;
  tintOutfitMaterial(material, 'plate_hands_2', 0x68452f);
  expect(material.color.getHex()).toBe(0x68452f);
  expect(material.metalness).toBe(0);
});

it('拾荒者布件靛蓝、皮件土黄，与同材质同阶的普通套装不同色', () => {
  expect(equipmentTint('scavenger_head')).toEqual([0.64, 0.76, 1.14]);
  expect(equipmentTint('scavenger_hands')).toEqual([0.64, 0.76, 1.14]);
  expect(equipmentTint('scavenger_feet')).toEqual([0.64, 0.76, 1.14]);
  expect(equipmentTint('scavenger_chest')).toEqual([1.16, 0.94, 0.64]);
  expect(equipmentTint('scavenger_legs')).toEqual([1.16, 0.94, 0.64]);
  expect(equipmentTint('scavenger_hands')).not.toEqual(equipmentTint('cloth_hands_3'));
  expect(equipmentTint('scavenger_feet')).not.toEqual(equipmentTint('leather_feet_3'));
});
