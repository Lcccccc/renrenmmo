import { PLAYER_MAX_HP } from './constants';

export const MAX_LEVEL = 20;
export const MAX_TOTAL_XP = 43_700;
export const CHARGED_STRIKE_DAMAGE_MULTIPLIER = 1.6;
export const GUARD_DAMAGE_MULTIPLIER = 0.65;
export const BATTLE_FURY_DAMAGE_MULTIPLIER = 1.25;
export const BATTLE_FURY_INTERVAL_MULTIPLIER = 0.8;

export function xpForNextLevel(level: number): number {
  const current = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  return current >= MAX_LEVEL ? 0 : 500 + 200 * (current - 1);
}

export function totalXpForLevel(level: number): number {
  const target = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  let total = 0;
  for (let current = 1; current < target; current++) total += xpForNextLevel(current);
  return total;
}

export function sanitizeXp(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value)
    ? Math.max(0, Math.min(MAX_TOTAL_XP, value))
    : 0;
}

export function levelForXp(value: number): number {
  const xp = sanitizeXp(value);
  for (let level = MAX_LEVEL; level > 1; level--) {
    if (xp >= totalXpForLevel(level)) return level;
  }
  return 1;
}

export function levelMultiplier(level: number): number {
  return 1 + 0.018 * (Math.max(1, Math.min(MAX_LEVEL, Math.floor(level))) - 1);
}

export function playerMaxHp(level: number): number {
  return Math.round(PLAYER_MAX_HP * levelMultiplier(level));
}

export function levelDamage(damage: number, level: number): number {
  return Math.max(1, Math.round(damage * levelMultiplier(level)));
}

export const SKILL_IDS = ['chargedStrike', 'guard', 'battleFury'] as const;
export type SkillId = (typeof SKILL_IDS)[number];

export interface SkillDefinition {
  readonly name: string;
  readonly level: number;
  readonly cost: number;
  readonly cooldownMs: number;
  readonly durationMs: number;
}

export const SKILLS: Readonly<Record<SkillId, SkillDefinition>> = {
  chargedStrike: { name: '蓄力重击', level: 3, cost: 1, cooldownMs: 8_000, durationMs: 5_000 },
  guard: { name: '坚守', level: 8, cost: 1, cooldownMs: 24_000, durationMs: 5_000 },
  battleFury: { name: '战意爆发', level: 15, cost: 2, cooldownMs: 30_000, durationMs: 6_000 },
};

export function isSkillId(value: unknown): value is SkillId {
  return typeof value === 'string' && SKILL_IDS.some((id) => id === value);
}

export interface ActiveEffect {
  id: SkillId;
  until: number;
}

export interface SkillState {
  cooldowns: Partial<Record<SkillId, number>>;
  effects: ActiveEffect[];
}
