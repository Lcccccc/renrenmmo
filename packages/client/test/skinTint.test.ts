import { expect, it } from 'vitest';
import { MeshStandardMaterial } from 'three';
import { SKIN_TONES, SKIN_TONE_IDS } from '@mmo/shared';
import { updateSkinTint } from '../src/skinTint';
import { crowdFigure } from '../src/crowd';

it('只更新人物自己的身体与衣甲露肤，不改衣物、金属或共享素材', () => {
  const source = new MeshStandardMaterial({ color: 0xffffff });
  const entries = ['Skin', 'Hands', 'MI_Regular_Male', 'MI_Regular_Female', 'Shirt', 'UpperSleeves', 'LowerSleeves', 'Hair', 'Metal'].map(name => {
    const material = source.clone(); material.name = name;
    return { material, color: material.color.clone() };
  });
  for (const skin of SKIN_TONE_IDS) {
    const tint = SKIN_TONES[skin].tint;
    updateSkinTint(entries, tint);
    for (const [index, { material, color }] of entries.entries()) {
      expect(material.color.getHex()).toBe(index < 4 ? tint : 0xffffff);
      expect(color.equals(material.color)).toBe(true);
    }
    expect(source.color.getHex()).toBe(0xffffff);
  }
});

it('远景的头手跟随肤色，阵营服装不变且同色复用几何体', () => {
  const light = crowdFigure('stonewatch', 'male', 'skin-1');
  const dark = crowdFigure('stonewatch', 'male', 'skin-8');
  expect(dark.geometry).toBe(crowdFigure('stonewatch', 'male', 'skin-8').geometry);
  expect(dark.geometry).not.toBe(light.geometry);
  const a = light.geometry.getAttribute('color'), b = dark.geometry.getAttribute('color');
  expect(a.getX(0)).toBe(b.getX(0));
  expect(Array.from(a.array)).not.toEqual(Array.from(b.array));
});
