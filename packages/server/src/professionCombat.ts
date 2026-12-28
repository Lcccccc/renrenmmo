import { hasSetEffect, professionSpeed, MAX_FOCUS, SKILLS, attackProfile, isRangerWeapon, isPistol, isStaff, MOVING_PISTOL_DAMAGE_MULTIPLIER, SPARK_PVP_MULTIPLIER, isTwoHandedMelee, ITEMS, levelDamage, VOLLEY_RANGE, VOLLEY_TARGETS, PIERCING_RANGE, PIERCING_TARGETS,
  WARRIOR_SHIELD_BASH_SHOUT_MULTIPLIER, REND_BLEED_SYNERGY_MULTIPLIER, KNIGHT_HOLY_SHOCK_STUN_MULTIPLIER,
  RANGER_CONTROLLED_MULTIPLIER, RANGER_HASTE_DAMAGE_MULTIPLIER } from '@mmo/shared';
import type { Point, SkillErrorReason, SkillId, SetEffects } from '@mmo/shared';
import type { Character, Player } from './entity';

export type Technique = 'shieldBash' | 'holyShock' | 'whirlwind' | 'powerShot' | 'flurry' | 'arrowRain' | 'multiShot' | 'volleyShot' | 'piercingShot';
export interface Sequence {
  skill: Technique;
  center: Point;
  target: number;
  next: number;
  remaining: number;
  budget: number;
  /** 扇形与直线技能在出手时锁定的瞄准方向。 */
  direction?: Point;
  /** 接受技能时锁定，后续各段共享这次加成。 */
  sparkBonus: number;
  /** 接受技能时锁定的联动倍率，后续各段共享。 */
  synergyMultiplier?: number;
  /** 联动命中标记，只用于表现。 */
  synergyFx?: { shoutBonus?: boolean; bleedBonus?: boolean; controlledBonus?: boolean; haste?: boolean };
  weapon: Player['equipment']['mainHand'];
}
export interface Protection {
  from: number;
  until: number;
  amount: number;
}
export interface ProfessionState {
  shields?: Partial<Record<'pledge' | 'bastion', Protection>>;
  guard?: number;
  pursuit?: number;
  pursuitReady?: number;
  spin?: number;
  flow?: { next: number; remaining: number };
  marked?: { target: number; until: number };
  frostHit?: { target: number; until: number };
  survival?: number;
  survivalReady?: number;
  globalUntil?: number;
  sequence?: Sequence;
  /** 冲锋命中在位移结束时结算；打断、换武器或死亡会清空。 */
  chargeTarget?: number;
  /** 冲锋命中后的短时余势：期间施放战吼可延长持续时间。 */
  chargeFollowUntil?: number;
  /** 圣骑士圣光祝福：由骑士施放，提升目标的伤害与承伤能力。 */
  blessing?: { from: number; until: number; damage: number; reduction: number };
  /** 游侠猎手急速的截止时间。 */
  hasteUntil?: number;
}

export const TECHNIQUES = {
  shieldBash: { power: 1.2, radius: 2, targets: 1, count: 1, interval: 0 },
  holyShock: { power: 1.3, radius: 4, targets: 5, count: 1, interval: 0 },
  whirlwind: { power: .75, radius: 3, targets: 5, count: 3, interval: 500 },
  powerShot: { power: 1.5, radius: 0, targets: 1, count: 1, interval: 0 },
  multiShot: { power: 1.1, radius: 0, targets: 3, count: 1, interval: 0 },
  volleyShot: { power: .9, radius: VOLLEY_RANGE, targets: VOLLEY_TARGETS, count: 1, interval: 0 },
  flurry: { power: .75, radius: 0, targets: 1, count: 3, interval: 400 },
  piercingShot: { power: 1.5, radius: PIERCING_RANGE, targets: PIERCING_TARGETS, count: 1, interval: 0 },
  arrowRain: { power: .55, radius: 4, targets: 6, count: 4, interval: 750 },
} as const;

export function checkGear(p: Player, skill: SkillId): SkillErrorReason | undefined {
  const gear = p.publishedEquipment;
  if ((skill === 'shieldBash' || skill === 'holyGuard') && !gear.offHand) return 'weapon';
  if (p.classId === 'archer' && skill !== 'backstep' && !isRangerWeapon(gear)) return 'weapon';
  if (skill === 'rend' && (!gear.mainHand || isPistol(gear) || isStaff(gear))) return 'weapon';
  if (skill === 'whirlwind' && !(gear.mainHand && isTwoHandedMelee(ITEMS[gear.mainHand]))) return 'weapon';
  if ((SKILLS[skill].focusCost ?? 0) > p.focus) return 'focus';
}

export function setFocus(p: Player, focus: number): void {
  const value = Math.max(0, Math.min(MAX_FOCUS, focus));
  if (p.focus === value) return;
  p.focus = value;
  p.conn.send({ t: 'focusState', focus: value });
}

export function rangerMultiplier(p: Player, target: Character, now: number, sets: SetEffects): number {
  const mark = p.profession.marked;
  const marked = mark && mark.target === target.id && mark.until > now;
  const base = isPistol(p.publishedEquipment) ? MOVING_PISTOL_DAMAGE_MULTIPLIER : .9;
  const moving = p.moving ? (base + (p.level >= 25 ? .1 : 0)) : 1;
  const controlled = (target.stunnedUntil ?? 0) > now || (target.frostUntil ?? 0) > now;
  const haste = (p.profession.hasteUntil ?? 0) > now;
  return moving
    * (marked ? hasSetEffect(sets, 'falcon', 5) ? 1.2 : 1.15 : 1)
    * (controlled ? RANGER_CONTROLLED_MULTIPLIER : 1)
    * (haste ? RANGER_HASTE_DAMAGE_MULTIPLIER : 1);
}

export function techniqueDamage(p: Player, target: Character, skill: Technique, now: number, sets: SetEffects, sparkBonus: number,
  synergyMultiplier = 1): number {
  const def = TECHNIQUES[skill];
  let multiplier: number = def.power;
  if (p.classId === 'archer') multiplier *= rangerMultiplier(p, target, now, sets);
  if (synergyMultiplier !== 1) multiplier *= synergyMultiplier;
  if (sparkBonus) multiplier *= 1 + sparkBonus * (target.kind === 'player' ? SPARK_PVP_MULTIPLIER : 1);
  if (skill === 'shieldBash' && hasSetEffect(sets, 'dragonvow', 5)) multiplier *= 1.25;
  if (skill === 'shieldBash' && p.classId === 'adventurer' && p.battleShoutUntil > now) multiplier *= WARRIOR_SHIELD_BASH_SHOUT_MULTIPLIER;
  if ((skill === 'shieldBash' || skill === 'whirlwind') && p.classId === 'adventurer' && (target.bleed?.until ?? 0) > now) {
    multiplier *= REND_BLEED_SYNERGY_MULTIPLIER;
  }
  if (skill === 'holyShock' && hasSetEffect(sets, 'templar', 5)) multiplier *= 1.2;
  if (skill === 'holyShock' && (target.stunnedUntil ?? 0) > now) multiplier *= KNIGHT_HOLY_SHOCK_STUN_MULTIPLIER;
  if (skill === 'flurry' && hasSetEffect(sets, 'shadow', 5)) multiplier *= 1.15;
  if (target.kind === 'player' && def.targets > 1) multiplier *= .75;
  return Math.max(1, Math.round(levelDamage(p.stats.damage, p.level) * multiplier));
}

export function attackDistance(p: Player) {
  return attackProfile(p.publishedEquipment, p.level).range;
}

export function playerSpeed(p: Player, now: number) {
  return professionSpeed(p.classId, (p.profession.pursuit ?? 0) > now, (p.profession.spin ?? 0) > now);
}
