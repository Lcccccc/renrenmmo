import { expect, it } from 'vitest';
import { MeshStandardMaterial, Texture } from 'three';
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
