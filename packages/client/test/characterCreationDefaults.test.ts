import { expect, it } from 'vitest';
import { defaultAppearance, skinToneFor } from '@mmo/shared';
import { defaultCreationAppearance } from '../src/characterCreationDefaults';

it('新角色始终使用浅米初始肤色，旧角色仍按名字还原原肤色', () => {
  const created = defaultCreationAppearance();
  expect(created.skinTone).toBe('skin-2');
  for (const name of ['冒险者', 'Alice', 'Bob']) {
    expect(skinToneFor(name, created)).toBe('skin-2');
  }
  expect(defaultAppearance('male').skinTone).toBeUndefined();
});
