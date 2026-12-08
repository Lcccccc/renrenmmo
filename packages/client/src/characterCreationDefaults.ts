import { defaultAppearance } from '@mmo/shared';
import type { Appearance, SkinTone } from '@mmo/shared';

export const DEFAULT_CREATION_SKIN_TONE: SkinTone = 'skin-2';

/** 新角色显式保存浅米色；旧角色缺少肤色时仍沿用按名字还原的颜色。 */
export function defaultCreationAppearance(): Appearance & { skinTone: SkinTone } {
  return { ...defaultAppearance('male'), skinTone: DEFAULT_CREATION_SKIN_TONE };
}
