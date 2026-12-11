/** 职业与法力的权威参数，客户端只复用计算和展示。 */
export const CHARACTER_CLASSES = ['adventurer', 'mage'] as const;
export type CharacterClass = typeof CHARACTER_CLASSES[number];
/** adventurer 是旧存档与协议的稳定 ID，对玩家显示为战士。 */
export const CLASS_NAMES: Record<CharacterClass, string> = { adventurer: '战士', mage: '法师' };
export function isCharacterClass(value: unknown): value is CharacterClass {
  return value === 'adventurer' || value === 'mage';
}
export const MAGE_SPELLS = ['fireBolt', 'frostBolt', 'arcaneShield', 'arcaneBurst'] as const;
export type MageSpell = typeof MAGE_SPELLS[number];
export function isMageSpell(value: unknown): value is MageSpell {
  return typeof value === 'string' && (MAGE_SPELLS as readonly string[]).includes(value);
}
export const MAGE = {
  globalCooldownMs: 800, cancelRecoveryMs: 500, range: 10,
  fireDamage: 1.6, frostDamage: 1.1, burstDamage: 1.8, pvpDamage: .8,
  burstRadius: 3, burstTargets: 5, shieldFraction: .3,
  frostMonster: .2, frostPlayer: .15, frostMonsterMs: 3000, frostPlayerMs: 2000,
  combatRegen: 2, idleRegen: 8, manaDropChance: .08,
} as const;
export function maxMana(classId: CharacterClass, level: number): number {
  return classId === 'mage' ? 100 + 3 * (Math.max(1, Math.min(30, Math.floor(level))) - 1) : 0;
}
export function readMana(value: unknown, classId: CharacterClass, level: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(maxMana(classId, level), Math.floor(value))) : 0;
}
export function frostSpeedFactor(player: boolean, until: number | undefined, now: number): number {
  return (until ?? 0) > now ? 1 - (player ? MAGE.frostPlayer : MAGE.frostMonster) : 1;
}
export interface MageCast {
  id: number;
  skill: 'arcaneBurst';
  start: number;
  until: number;
  center: { x: number; z: number };
  /** 读条开始时的法力消耗与初星状态；客户端忽略，服务器完成时沿用。 */
  cost?: number;
  firstStar?: boolean;
}
