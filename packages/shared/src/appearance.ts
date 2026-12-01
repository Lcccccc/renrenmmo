import {
  AVATAR_BODIES,
  AVATAR_HAIRSTYLES,
  AVATAR_HAIR_COMPATIBILITY,
  AVATAR_HAIR_FAMILIES,
} from './avatarCatalog';
import type { Faction } from './villages';

export {
  AVATAR_BODIES,
  AVATAR_BODY_SCALES,
  AVATAR_HAIRSTYLES,
  AVATAR_HAIR_ANCHORS,
  AVATAR_HAIR_COMPATIBILITY,
  AVATAR_HAIR_FAMILIES,
} from './avatarCatalog';

export const AVATAR_MODELS = ['male', 'female'] as const;
export type AvatarModel = typeof AVATAR_MODELS[number];
export const MODEL_NAMES: Record<AvatarModel, string> = { male: '男性', female: '女性' };
export const BODY_TYPES = ['superhero', 'regular', 'teen'] as const;
export type BodyType = typeof BODY_TYPES[number];
export const BODY_TYPE_NAMES: Record<BodyType, string> = { superhero: '健壮', regular: '常规', teen: '少年' };

export interface Appearance {
  model: AvatarModel;
  body: BodyType;
  hair: string;
}

export interface CharacterProfile {
  faction: Faction;
  appearance: Appearance;
}

export function defaultAppearance(model: AvatarModel, body: BodyType = 'superhero'): Appearance {
  const family = model === 'male' ? 'simple-parted' : 'long';
  return { model, body, hair: body === 'teen' ? `${family}-teen` : family };
}

export function bodyAvailable(model: AvatarModel, body: BodyType): boolean {
  return (AVATAR_BODIES as readonly string[]).includes(`${model}-${body}`);
}

export function hairAvailable(model: AvatarModel, body: BodyType, hair: string): boolean {
  const metadata: Readonly<Record<string, { readonly model: AvatarModel; readonly bodies: readonly BodyType[] }>> =
    AVATAR_HAIR_COMPATIBILITY;
  const entry = metadata[hair];
  return entry?.model === model && entry.bodies.includes(body);
}

export function availableHairstyles(model: AvatarModel, body: BodyType): string[] {
  return Object.keys(AVATAR_HAIRSTYLES).filter((hair) => hairAvailable(model, body, hair));
}

/** 换体型时保留同一发型家族；该家族不适用时回到人物默认发型。 */
export function matchingHairstyle(model: AvatarModel, body: BodyType, current: string): string {
  const families: Readonly<Record<string, string>> = AVATAR_HAIR_FAMILIES;
  const family = families[current];
  const match = availableHairstyles(model, body).find((hair) => families[hair] === family);
  return match ?? defaultAppearance(model, body).hair;
}

/** 已保存的造型和创建请求共用字段校验。素材缺失时，存档仍保留原造型。 */
export function readAppearance(value: unknown): Appearance | null {
  if (typeof value !== 'object' || value === null) return null;
  const { model, body, hair } = value as Record<string, unknown>;
  if (model !== 'male' && model !== 'female') return null;
  if (body !== 'superhero' && body !== 'regular' && body !== 'teen') return null;
  if (typeof hair !== 'string' || !/^[a-z0-9-]{1,48}$/.test(hair)) return null;
  return { model, body, hair };
}

export function appearanceAvailable(appearance: Appearance): boolean {
  return bodyAvailable(appearance.model, appearance.body) &&
    hairAvailable(appearance.model, appearance.body, appearance.hair);
}
