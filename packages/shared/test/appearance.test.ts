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
} from '../src';

describe('人物造型目录', () => {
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
