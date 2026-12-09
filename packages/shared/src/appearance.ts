import type { CharacterClass } from './classes';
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

export const SKIN_TONES = {
  'skin-1': { name: '瓷白', tint: 0xffffff },
  'skin-2': { name: '浅米', tint: 0xf6e5d5 },
  'skin-3': { name: '暖米', tint: 0xeccfb8 },
  'skin-4': { name: '蜜色', tint: 0xd6ae8a },
  'skin-5': { name: '浅棕', tint: 0xc0906c },
  'skin-6': { name: '古铜', tint: 0xa87853 },
  'skin-7': { name: '深棕', tint: 0x8f6247 },
  'skin-8': { name: '棕黑', tint: 0x68452f },
} as const;
export type SkinTone = keyof typeof SKIN_TONES;
export const SKIN_TONE_IDS = Object.keys(SKIN_TONES) as SkinTone[];
const LEGACY_SKIN_TONES: readonly SkinTone[] = ['skin-1', 'skin-3', 'skin-5', 'skin-7'];

export function isSkinTone(value: unknown): value is SkinTone {
  return typeof value === 'string' && Object.hasOwn(SKIN_TONES, value);
}

/** 旧人物的衣服、头发和肤色都取自这个种子，新增选项不能改变原来的映射。 */
export function appearanceSeed(name: string): number {
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 16777619);
  return hash >>> 0;
}

export function skinToneFor(name: string, appearance?: Pick<Appearance, 'skinTone'>): SkinTone {
  return appearance?.skinTone ?? LEGACY_SKIN_TONES[(appearanceSeed(name) >>> 1) % LEGACY_SKIN_TONES.length];
}

export interface Appearance {
  model: AvatarModel;
  body: BodyType;
  hair: string;
  /** 缺省表示旧存档，仍按名字解析原有四档肤色。 */
  skinTone?: SkinTone;
}

export function sameAppearance(a: Appearance | undefined, b: Appearance): boolean {
  return a?.model === b.model && a.body === b.body && a.hair === b.hair && a.skinTone === b.skinTone;
}

export interface CharacterProfile {
  classId?: CharacterClass;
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
  const { model, body, hair, skinTone } = value as Record<string, unknown>;
  if (model !== 'male' && model !== 'female') return null;
  if (body !== 'superhero' && body !== 'regular' && body !== 'teen') return null;
  if (typeof hair !== 'string' || !/^[a-z0-9-]{1,48}$/.test(hair)) return null;
  if (skinTone !== undefined && !isSkinTone(skinTone)) return null;
  return { model, body, hair, ...(skinTone === undefined ? {} : { skinTone }) };
}

export function appearanceAvailable(appearance: Appearance): boolean {
  return (appearance.skinTone === undefined || isSkinTone(appearance.skinTone)) &&
    bodyAvailable(appearance.model, appearance.body) &&
    hairAvailable(appearance.model, appearance.body, appearance.hair);
}
