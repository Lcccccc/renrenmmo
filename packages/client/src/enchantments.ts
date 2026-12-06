import { ITEMS } from '@mmo/shared';
import type { ItemId, WeaponKind } from '@mmo/shared';

export interface Enchantment { name: string; color: number; core: number }
const rare: Record<WeaponKind, Enchantment> = {
  blade: { name: '霜纹', color: 0x42b9ef, core: 0xcbfcff },
  axe: { name: '火纹', color: 0xff6537, core: 0xffda89 },
  hammer: { name: '雷纹', color: 0x956bff, core: 0xe0daff },
  pistol: { name: '星纹', color: 0x5384ff, core: 0xbbecff },
};
const legendary: Record<WeaponKind, Enchantment> = {
  blade: { name: '烬冠流金', color: 0xff992f, core: 0xffecc1 },
  axe: { name: '龙焰', color: 0xf24931, core: 0xffcb55 },
  hammer: { name: '封印雷霆', color: 0xa958ff, core: 0xffde83 },
  pistol: { name: '龙息星火', color: 0x26cbbd, core: 0xffdb70 },
};

export function weaponEnchantment(id: ItemId): Enchantment | undefined {
  const { weapon, quality } = ITEMS[id];
  if (weapon && quality === 'legendary') return legendary[weapon.kind];
  if (weapon && quality === 'rare') return rare[weapon.kind];
}
