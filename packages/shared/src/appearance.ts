import { AVATAR_BODIES, AVATAR_HAIRSTYLES } from './avatarCatalog';
import type { Faction } from './villages';

export { AVATAR_BODIES, AVATAR_HAIRSTYLES, AVATAR_HAIR_ANCHORS } from './avatarCatalog';

export const BODY_TYPES = ['superhero', 'regular', 'teen'] as const;
export type BodyType = typeof BODY_TYPES[number];
export const BODY_TYPE_NAMES: Record<BodyType, string> = { superhero: '健壮', regular: '常规', teen: '少年' };

export interface Appearance {
  faction: Faction;
  body: BodyType;
  hair: string;
}

export function defaultAppearance(faction: Faction): Appearance {
  return { faction, body: 'superhero', hair: faction === 'male' ? 'simple-parted' : 'long' };
}

export function bodyAvailable(faction: Faction, body: BodyType): boolean {
  return (AVATAR_BODIES as readonly string[]).includes(`${faction}-${body}`);
}

/** 已保存的造型和创建请求共用字段校验。素材缺失时，存档仍保留原造型。 */
export function readAppearance(value: unknown): Appearance | null {
  if (typeof value !== 'object' || value === null) return null;
  const { faction, body, hair } = value as Record<string, unknown>;
  if (faction !== 'male' && faction !== 'female') return null;
  if (body !== 'superhero' && body !== 'regular' && body !== 'teen') return null;
  if (typeof hair !== 'string' || !/^[a-z0-9-]{1,48}$/.test(hair)) return null;
  return { faction, body, hair };
}

export function appearanceAvailable(appearance: Appearance): boolean {
  return bodyAvailable(appearance.faction, appearance.body) && Object.hasOwn(AVATAR_HAIRSTYLES, appearance.hair);
}
