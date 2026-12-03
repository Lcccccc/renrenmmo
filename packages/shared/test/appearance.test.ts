import { describe, expect, it } from 'vitest';
import {
  appearanceAvailable,
  availableHairstyles,
  AVATAR_BODIES,
  AVATAR_HAIRSTYLES,
  AVATAR_HAIR_FAMILIES,
  AVATAR_MODELS,
  BODY_TYPES,
  defaultAppearance,
  matchingHairstyle,
  readAppearance, sameAppearance, skinToneFor, SKIN_TONES, SKIN_TONE_IDS,
} from '../src';

describe('人物造型目录', () => {
  it('所有身体都接受八种肤色，旧存档保留缺省字段和原来的四档映射', () => {
    const old = defaultAppearance('male');
    expect(readAppearance(old)).toEqual(old);
    expect(SKIN_TONE_IDS).toHaveLength(8);
    for (const model of AVATAR_MODELS) for (const body of BODY_TYPES) for (const skinTone of SKIN_TONE_IDS) {
      const appearance = { ...defaultAppearance(model, body), skinTone };
      expect(appearanceAvailable(appearance)).toBe(true);
      expect(readAppearance(appearance)).toEqual(appearance);
      expect(skinToneFor('冒险者', appearance)).toBe(skinTone);
    }
    // 旧客户端按名字 FNV 的第二位开始取四档，扩容后不能改成取八档。
    for (const name of ['张三', '李四', 'Alice', 'Bob', '冒险者', '测试😀']) {
      let hash = 2166136261;
      for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 16777619);
      expect(SKIN_TONES[skinToneFor(name, old)].tint).toBe([0xffffff, 0xeccfb8, 0xc0906c, 0x8f6247][(hash >>> 1) % 4]);
    }
    expect(sameAppearance(old, { ...old, skinTone: 'skin-8' })).toBe(false);
    expect(sameAppearance({ ...old, skinTone: 'skin-8' }, { ...old, skinTone: 'skin-8' })).toBe(true);
  });
  it('导出 6 种身体和 32 种发型，并且每种体型都有可用发型', () => {
    expect(AVATAR_BODIES).toHaveLength(6);
    expect(Object.keys(AVATAR_HAIRSTYLES)).toHaveLength(32);
    for (const model of AVATAR_MODELS) {
      for (const body of BODY_TYPES) {
        const styles = availableHairstyles(model, body);
        expect(styles.length, `${model}-${body}`).toBeGreaterThan(0);
        for (const hair of styles) expect(appearanceAvailable({ model, body, hair })).toBe(true);
      }
    }
  });

  it('少年体型只用少年发型，换体型时保留同一家族', () => {
    expect(availableHairstyles('male', 'teen').every((hair) => hair.endsWith('-teen'))).toBe(true);
    expect(availableHairstyles('female', 'regular').every((hair) => !hair.endsWith('-teen'))).toBe(true);
    const adult = defaultAppearance('female', 'regular');
    const teen = matchingHairstyle('female', 'teen', adult.hair);
    const families: Readonly<Record<string, string>> = AVATAR_HAIR_FAMILIES;
    expect(families[teen]).toBe(families[adult.hair]);
    expect(appearanceAvailable({ model: 'female', body: 'teen', hair: teen })).toBe(true);
    expect(appearanceAvailable({ model: 'female', body: 'teen', hair: adult.hair })).toBe(false);
  });
});
