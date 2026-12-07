import { MOVE_SPEED, PLAYER_MAX_HP } from './constants';

export const MAX_LEVEL = 30;
export const MAX_TOTAL_XP = 95_700;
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

export const SKILL_IDS = ['chargedStrike', 'guard', 'battleFury', 'dodge', 'armorBreak', 'firstAid', 'repel', 'jump'] as const;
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
  dodge: { name: '闪避翻滚', level: 5, cost: 0, cooldownMs: 8_000, durationMs: 450 },
  jump: { name: '跳跃', level: 1, cost: 0, cooldownMs: 1_000, durationMs: 800 },
  armorBreak: { name: '破甲打击', level: 10, cost: 1, cooldownMs: 12_000, durationMs: 5_000 },
  firstAid: { name: '战地急救', level: 6, cost: 0, cooldownMs: 30_000, durationMs: 2_500 },
  repel: { name: '震退', level: 12, cost: 1, cooldownMs: 18_000, durationMs: 300 },
};

export const JUMP_HEIGHT = 1.8;
export const JUMP_DISTANCE = 2;
export const RUNNING_JUMP_DISTANCE = MOVE_SPEED * SKILLS.jump.durationMs / 1000;
export const JUMP_AIRBORNE_FROM_MS = 180;
export const JUMP_AIRBORNE_UNTIL_MS = 620;

export const SKILL_DESCRIPTIONS: Record<SkillId, string> = {
  chargedStrike: '5 秒内的下一击伤害提高 60%。', guard: '5 秒内受到的伤害降低 35%。',
  battleFury: '6 秒内伤害提高 25%，攻击间隔缩短 20%。',
  dodge: '向面朝方向翻滚最多 3 米，前 0.25 秒免疫伤害。',
  jump: `最高跃起 ${JUMP_HEIGHT} 米。站定时向前跳最多 ${JUMP_DISTANCE} 米，跑动时沿当前方向跳最多 ${RUNNING_JUMP_DISTANCE} 米。腾空时可躲避近战与巨龙震地。`,
  armorBreak: '5 秒内下一次近战命中破甲 6 秒：玩家护甲降低 35%，怪物受到伤害增加 15%。',
  firstAid: '站定施救 2.5 秒，恢复 30% 最大生命；行动或受伤会中断。',
  repel: '近距离攻击当前目标，造成 60% 伤害并推开最多 3 米；巨龙免疫位移。',
};
export const DODGE_DISTANCE = 3;
export const DODGE_IMMUNITY_MS = 250;
export const ARMOR_BREAK_MS = 6_000;
export const ARMOR_BREAK_MULTIPLIER = 0.65;
export const ARMOR_BREAK_MONSTER_MULTIPLIER = 1.15;
export const FIRST_AID_RATIO = 0.3;
export const REPEL_RANGE = 2.8;
export const REPEL_DISTANCE = 3;
export const REPEL_DAMAGE_MULTIPLIER = 0.6;
export type SkillEffectId = SkillId | 'armorBroken';
export type SkillErrorReason = 'locked' | 'cooldown' | 'missingItem' | 'dead' | 'busy' | 'target' | 'weapon' | 'fullHealth' | 'blocked';

export interface CombatMotion {
  skill: 'dodge' | 'repel' | 'jump';
  from: { x: number; z: number };
  to: { x: number; z: number };
  start: number;
  until: number;
}

/** 两端使用相同的短距离位移曲线，避免服务端技能移动和本地预测相互纠正。 */
export function sampleCombatMotion(motion: CombatMotion, now: number): { x: number; z: number } {
  const t = Math.max(0, Math.min(1, (now - motion.start) / (motion.until - motion.start)));
  return { x: motion.from.x + (motion.to.x - motion.from.x) * t, z: motion.from.z + (motion.to.z - motion.from.z) * t };
}

export function isSkillId(value: unknown): value is SkillId {
  return typeof value === 'string' && SKILL_IDS.some((id) => id === value);
}

export interface ActiveEffect {
  id: SkillEffectId;
  until: number;
}

export interface SkillState {
  cooldowns: Partial<Record<SkillId, number>>;
  effects: ActiveEffect[];
}
