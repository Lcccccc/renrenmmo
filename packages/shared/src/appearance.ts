import { AVATAR_BODIES, AVATAR_HAIRSTYLES } from './avatarCatalog';
import type { Faction } from './villages';

export { AVATAR_BODIES, AVATAR_HAIRSTYLES, AVATAR_HAIR_ANCHORS } from './avatarCatalog';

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

export function defaultAppearance(model: AvatarModel): Appearance {
  return { model, body: 'superhero', hair: model === 'male' ? 'simple-parted' : 'long' };
}

export function bodyAvailable(model: AvatarModel, body: BodyType): boolean {
  return (AVATAR_BODIES as readonly string[]).includes(`${model}-${body}`);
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
  return bodyAvailable(appearance.model, appearance.body) && Object.hasOwn(AVATAR_HAIRSTYLES, appearance.hair);
}
