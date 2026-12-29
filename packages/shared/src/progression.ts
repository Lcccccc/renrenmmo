import { CLASS_INFO, MAGE_SPELLS } from './classes';
import type { CharacterClass } from './classes';
import type { AttributePoints } from './attributes';
import { PLAYER_MAX_HP } from './constants';
import type { Point } from './pathfinding';
import { TAUNT_MS } from './threat';

export const MAX_LEVEL = 30;
export const MAX_TOTAL_XP = 95_700;
export const CHARGED_STRIKE_DAMAGE_MULTIPLIER = 1.6;
export const GUARD_DAMAGE_MULTIPLIER = 0.65;
export const BATTLE_FURY_DAMAGE_MULTIPLIER = 1.25;
export const BATTLE_FURY_INTERVAL_MULTIPLIER = 0.8;
export const BATTLE_SHOUT_ARMOR_MULTIPLIER = 1.3;
export const BATTLE_SHOUT_DAMAGE_MULTIPLIER = 0.85;
export const CHARGE_MIN_RANGE = 4;
export const CHARGE_MAX_RANGE = 12;
export const CHARGE_STOP_DISTANCE = 1.2;
export const CHARGE_HIT_RANGE = 2.6;
export const CHARGE_DAMAGE_MULTIPLIER = 0.8;
export const CHARGE_STUN_MS = 800;
export const BLOCK_DAMAGE_MULTIPLIER = 0.5;
export const BLOCK_COUNTER_WINDOW_MS = 5_000;
export const COUNTER_RANGE = 2.8;
export const COUNTER_DAMAGE_MULTIPLIER = 1.5;
export const COUNTER_EMPOWERED_MULTIPLIER = 2;
export const COUNTER_COMBO_MULTIPLIER = 1.25;
export const COUNTER_STUN_MS = 800;
// 动态联动：不再要求固定出手顺序，只检查施法时的状态、目标减益与队友增益。
export const WARRIOR_SHIELD_BASH_SHOUT_MULTIPLIER = 1.2;
export const WARRIOR_CHARGE_FOLLOW_MS = 6_000;
export const WARRIOR_CHARGE_SHOUT_BONUS_MS = 2_000;
export const REND_TICK_MS = 2_000;
export const REND_INITIAL_MULTIPLIER = .6;
export const REND_TICK_MULTIPLIER = .25;
export const REND_BLEED_SYNERGY_MULTIPLIER = 1.15;
export const KNIGHT_BLESSING_DAMAGE_MULTIPLIER = 1.15;
export const KNIGHT_BLESSING_DAMAGE_TAKEN_MULTIPLIER = .9;
export const KNIGHT_HOLY_SHOCK_STUN_MULTIPLIER = 1.25;
export const RANGER_CONTROLLED_MULTIPLIER = 1.2;
export const RANGER_HASTE_INTERVAL_MULTIPLIER = .75;
export const RANGER_HASTE_DAMAGE_MULTIPLIER = 1.15;
export const VOLLEY_RANGE = 8;
export const VOLLEY_HALF_ANGLE = Math.PI / 6;
export const VOLLEY_TARGETS = 6;
export const PIERCING_RANGE = 12;
export const PIERCING_HALF_WIDTH = .65;
export const PIERCING_TARGETS = 6;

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

export function playerMaxHp(level: number, classId: CharacterClass = 'adventurer', points?: AttributePoints): number {
  return Math.round(PLAYER_MAX_HP * levelMultiplier(level) * CLASS_INFO[classId].hp) + 2 * (points?.strength ?? 0);
}

export function levelDamage(damage: number, level: number): number {
  return Math.max(1, Math.round(damage * levelMultiplier(level)));
}

export const CLASS_SKILLS = {
  adventurer: ['chargedStrike', 'battleShout', 'repel', 'warTaunt', 'charge', 'block', 'guard', 'counter', 'armorBreak', 'battleFury', 'whirlwind', 'shieldBash', 'rend'],
  knight: ['shieldBash', 'taunt', 'holyGuard', 'holyShock', 'pledge', 'bastion', 'blessing'],
  mage: ['fireBolt', 'frostBolt', 'arcaneShield', 'manaFlow', 'arcaneBurst', 'starfall', 'frostStorm'],
  archer: ['powerShot', 'mark', 'backstep', 'multiShot', 'volleyShot', 'flurry', 'piercingShot', 'arrowRain', 'haste'],
} as const satisfies Record<CharacterClass, readonly string[]>;
export const SKILL_IDS = [...CLASS_SKILLS.adventurer.filter(id => id !== 'shieldBash'), ...CLASS_SKILLS.knight,
  ...MAGE_SPELLS, ...CLASS_SKILLS.archer, 'dodge', 'jump'] as const;
export type SkillId = (typeof SKILL_IDS)[number];

export interface SkillDefinition {
  readonly name: string;
  readonly level: number;
  readonly cost: number;
  readonly manaCost?: number;
  readonly focusCost?: number;
  readonly castMs?: number;
  readonly cooldownMs: number;
  readonly durationMs: number;
}

export const SKILLS: Readonly<Record<SkillId, SkillDefinition>> = {
  fireBolt: { name: '灼焰弹', level: 2, cost: 0, manaCost: 15, cooldownMs: 6000, durationMs: 0 },
  frostBolt: { name: '寒霜弹', level: 2, cost: 0, manaCost: 20, cooldownMs: 10000, durationMs: 0 },
  arcaneShield: { name: '奥术护盾', level: 8, cost: 0, manaCost: 25, cooldownMs: 24000, durationMs: 5000 },
  arcaneBurst: { name: '奥术爆破', level: 10, cost: 0, manaCost: 35, castMs: 1200, cooldownMs: 18000, durationMs: 0 },
  chargedStrike: { name: '蓄力重击', level: 2, cost: 0, cooldownMs: 8_000, durationMs: 5_000 },
  battleShout: { name: '战吼', level: 2, cost: 0, cooldownMs: 20_000, durationMs: 8_000 },
  warTaunt: { name: '嘲讽', level: 5, cost: 0, cooldownMs: 12_000, durationMs: TAUNT_MS },
  charge: { name: '冲锋', level: 6, cost: 0, cooldownMs: 12_000, durationMs: 350 },
  block: { name: '格挡', level: 7, cost: 0, cooldownMs: 12_000, durationMs: 4_000 },
  guard: { name: '坚守', level: 10, cost: 0, cooldownMs: 24_000, durationMs: 5_000 },
  counter: { name: '反击', level: 9, cost: 0, cooldownMs: 8_000, durationMs: 500 },
  battleFury: { name: '战意爆发', level: 5, cost: 0, cooldownMs: 30_000, durationMs: 6_000 },
  dodge: { name: '闪避翻滚', level: 1, cost: 0, cooldownMs: 1_000, durationMs: 450 },
  jump: { name: '跳跃', level: 1, cost: 0, cooldownMs: 1_000, durationMs: 800 },
  armorBreak: { name: '破甲打击', level: 10, cost: 0, cooldownMs: 12_000, durationMs: 5_000 },
  repel: { name: '震退', level: 8, cost: 0, cooldownMs: 18_000, durationMs: 300 },
  whirlwind: { name: '旋风斩', level: 15, cost: 1, cooldownMs: 35000, durationMs: 1500 },
  rend: { name: '割裂', level: 4, cost: 0, cooldownMs: 10_000, durationMs: 8_000 },
  shieldBash: { name: '盾击', level: 2, cost: 0, cooldownMs: 5000, durationMs: 1000 },
  holyGuard: { name: '圣盾防御', level: 8, cost: 0, cooldownMs: 24000, durationMs: 5000 },
  holyShock: { name: '圣光冲击', level: 5, cost: 0, cooldownMs: 12000, durationMs: 0 },
  pledge: { name: '守护誓言', level: 12, cost: 0, cooldownMs: 18000, durationMs: 5000 },
  blessing: { name: '圣光祝福', level: 6, cost: 0, cooldownMs: 20_000, durationMs: 10_000 },
  bastion: { name: '神圣壁垒', level: 18, cost: 1, cooldownMs: 60000, durationMs: 8000 },
  manaFlow: { name: '魔力回流', level: 5, cost: 0, manaCost: 0, cooldownMs: 35000, durationMs: 5000 },
  starfall: { name: '星辰陨落', level: 18, cost: 0, manaCost: 50, castMs: 1800, cooldownMs: 45000, durationMs: 0 },
  frostStorm: { name: '寒霜风暴', level: 18, cost: 0, manaCost: 50, castMs: 1800, cooldownMs: 45000, durationMs: 0 },
  powerShot: { name: '强力射击', level: 2, cost: 0, focusCost: 15, cooldownMs: 5000, durationMs: 0 },
  mark: { name: '猎人印记', level: 5, cost: 0, cooldownMs: 18000, durationMs: 8000 },
  backstep: { name: '后跃', level: 5, cost: 0, cooldownMs: 12000, durationMs: 400 },
  multiShot: { name: '多重射击', level: 8, cost: 0, focusCost: 25, cooldownMs: 10000, durationMs: 0 },
  volleyShot: { name: '箭雨齐射', level: 8, cost: 0, focusCost: 20, cooldownMs: 12000, durationMs: 0 },
  flurry: { name: '疾风连射', level: 12, cost: 0, focusCost: 30, cooldownMs: 25000, durationMs: 1200 },
  piercingShot: { name: '破空射击', level: 15, cost: 0, focusCost: 30, cooldownMs: 16000, durationMs: 0 },
  arrowRain: { name: '箭雨', level: 12, cost: 0, focusCost: 45, cooldownMs: 45000, durationMs: 3000 },
  haste: { name: '猎手急速', level: 12, cost: 0, cooldownMs: 24_000, durationMs: 6_000 },
  taunt: { name: '群体嘲讽', level: 5, cost: 0, cooldownMs: 15000, durationMs: TAUNT_MS },
};

export const JUMP_HEIGHT = 2.2;
export const JUMP_DISTANCE = 6;
export const RUNNING_JUMP_DISTANCE = JUMP_DISTANCE;
export const JUMP_AIRBORNE_FROM_MS = 100;
export const JUMP_AIRBORNE_UNTIL_MS = 650;
/** 本人等待网络确认时在预览落点额外停留的时间，避免短暂回拉。 */
export const JUMP_REPLY_GRACE_MS = 400;

/** 客户端预览与服务端落点共用逐段阻挡检查，跳跃不能穿过墙或河岸。 */
export function straightMotionDestination(
  from: Point, direction: Point, distance: number,
  lineOfSight: (fromX: number, fromZ: number, toX: number, toZ: number) => boolean,
  blocked?: (point: Point) => boolean,
): Point {
  const length = Math.hypot(direction.x, direction.z);
  let point = { x: from.x, z: from.z };
  if (length < .001) return point;
  const steps = Math.ceil(distance / .15);
  for (let i = 1; i <= steps; i++) {
    const step = Math.min(i * .15, distance);
    const next = { x: from.x + direction.x / length * step, z: from.z + direction.z / length * step };
    if (!lineOfSight(from.x, from.z, next.x, next.z) || blocked?.(next)) break;
    point = next;
  }
  return point;
}

export const SKILL_DESCRIPTIONS: Record<SkillId, string> = {
  fireBolt: '使用法杖造成 160% 法术伤害，消耗 15 法力；命中被寒霜弹标记的目标时额外提高 20%。',
  frostBolt: '造成 110% 法术伤害并减速目标，巨龙免疫减速；为后续火焰法术创造破冰条件。消耗 20 法力。',
  arcaneShield: '吸收相当于最大生命 30% 的伤害，持续 5 秒。消耗 25 法力。',
  arcaneBurst: '站定读条 1.2 秒，在目标原位置爆破，对 3 米内最多 5 个敌人造成 180% 法术伤害。消耗 35 法力。',
  chargedStrike: '5 秒内的下一击伤害提高 60%。',
  battleShout: '持续 8 秒，护甲提高 30%，受到的伤害降低 15%；期间盾击伤害提高 20%。',
  warTaunt: '吸引周围 6 米内最多 5 只普通怪或精锐，持续 3 秒。巨龙和玩家免疫。',
  charge: '冲向 4–12 米内的当前目标，造成 80% 伤害并眩晕普通怪 0.8 秒；巨龙和精锐免疫眩晕。',
  block: '格挡 4 秒，受到的近战与远程伤害降低 50%；5 秒内可接反击，成功格挡会强化下一次反击。',
  counter: '需要先格挡，反击近处敌人造成 150% 伤害；成功格挡后提高到 200% 并眩晕普通怪。',
  guard: '5 秒内受到的伤害降低 35%。',
  battleFury: '6 秒内伤害提高 25%，攻击间隔缩短 20%。',
  dodge: '向面朝方向翻滚最多 3 米，前 0.25 秒免疫伤害。',
  jump: `最高跃起 ${JUMP_HEIGHT} 米，沿面朝或跑动方向前进最多 ${JUMP_DISTANCE} 米。腾空时可躲避近战与巨龙震地。`,
  armorBreak: '5 秒内下一次近战命中破甲 6 秒：玩家护甲降低 35%，怪物受到伤害增加 15%。',
  repel: '近距离攻击当前目标，造成 80% 伤害并推开最多 3 米；巨龙免疫位移。',
  taunt: '吸引周围 6 米内最多 5 只普通怪或精锐，持续 3 秒。巨龙和玩家免疫。',
  whirlwind: '1.5 秒内横扫 3 次，每次对 3 米内最多 5 人造成 75% 伤害，期间移速为 70%；目标带有割裂流血时每次伤害提高 15%。',
  rend: '近战攻击造成 60% 伤害并挂上 8 秒割裂流血，每 2 秒造成 25% 伤害；流血期间盾击与旋风斩伤害提高 15%。',
  shieldBash: '需要盾牌。造成 120% 伤害，普通怪眩晕 1 秒；自身处于战吼期间伤害提高 20%，目标流血时再提高 15%。',
  holyGuard: '需要盾牌。5 秒内减伤 45%。',
  holyShock: '对 4 米内最多 5 名敌人造成 130% 伤害并产生额外仇恨；命中眩晕目标时伤害提高 25%。',
  blessing: '为 8 米内生命比例最低的队友施加 10 秒圣光祝福：其伤害提高 15%，受到的伤害降低 10%；无队友时祝福自己。',
  pledge: '保护 8 米内生命比例最低的队友 5 秒，护盾为其最大生命的 20%。无队友时保护自己。',
  bastion: '自身与 8 米内队友获得最大生命 25% 的护盾，持续 8 秒。',
  manaFlow: '5 秒内累计恢复最大法力的 25%。',
  starfall: '消耗 50 法力，站定读条 1.8 秒，对落点周围 5 米内最多 6 人造成 250% 伤害。',
  frostStorm: '消耗 50 法力，站定读条 1.8 秒，在落点召唤寒霜风暴，对 5 米内最多 6 名敌人造成 200% 法术伤害并减速 3 秒；巨龙免疫减速。',
  powerShot: '造成 150% 远程伤害；命中被眩晕或寒冷减速的目标时伤害提高 20%。',
  mark: '标记目标 8 秒，自己对其伤害提高 15%。只能标记一个目标。',
  backstep: '向后跃出最多 4 米，解除减速，不提供免伤。',
  multiShot: '攻击射程内最多 3 名敌人，各造成 110% 伤害；命中被眩晕或寒冷减速的目标时伤害提高 20%。',
  volleyShot: '向目标方向射出 7 发箭，对前方 8 米内最多 6 名敌人各造成 90% 伤害。消耗 20 专注。',
  flurry: '1.2 秒内对同一目标连续攻击 3 次，每次 75% 伤害；对受控目标及自身急速期间伤害更高。',
  piercingShot: '向目标方向射出一发破空箭，对前方直线 12 米内最多 6 名敌人各造成 150% 伤害。消耗 30 专注。',
  arrowRain: '3 秒内落下 4 波箭雨，每波对落点 4 米内最多 6 人造成 55% 伤害。',
  haste: '6 秒内攻击间隔缩短 25%，所有远程技能伤害提高 15%；与冰法、战士的控制效果配合可集中爆发。',
};
export const DODGE_DISTANCE = 3;
export const DODGE_IMMUNITY_MS = 250;
export const ARMOR_BREAK_MS = 6_000;
export const ARMOR_BREAK_MULTIPLIER = 0.65;
export const ARMOR_BREAK_MONSTER_MULTIPLIER = 1.15;
export const REPEL_RANGE = 2.8;
export const REPEL_DISTANCE = 3;
export const REPEL_DAMAGE_MULTIPLIER = 0.8;
export type SkillEffectId = SkillId | 'pursuit' | 'stunned' | 'armorBroken' | 'frostSlow' | 'counterReady' | 'bleed' | 'blessing' | 'haste';
export type SynergyId =
  | 'chargeShout' | 'shoutShieldBash' | 'rendBleed' | 'rendWhirlwind'
  | 'blessing' | 'holyShockStun' | 'frostFire' | 'rangerControlled' | 'hasteControlled';
export interface SynergyHint {
  readonly id: SynergyId;
  readonly name: string;
  readonly description: string;
  readonly skills: readonly SkillId[];
}
/** 各职业的联动提示：只列条件与增益，不规定固定出手顺序。 */
export function classSynergies(classId: CharacterClass): readonly SynergyHint[] {
  if (classId === 'adventurer') return [
    { id: 'chargeShout', name: '冲锋号令', description: '冲锋命中后 6 秒内施放战吼，持续时间延长 2 秒', skills: ['charge', 'battleShout'] },
    { id: 'shoutShieldBash', name: '战吼盾击', description: '战吼持续期间盾击伤害 +20%', skills: ['battleShout', 'shieldBash'] },
    { id: 'rendBleed', name: '撕裂血流', description: '割裂使目标流血 8 秒，盾击与旋风斩对流血目标 +15%', skills: ['rend', 'shieldBash', 'whirlwind'] },
  ];
  if (classId === 'knight') return [
    { id: 'blessing', name: '圣光祝福', description: '祝福队友伤害 +15%、承伤 -10%，持续 10 秒', skills: ['blessing'] },
    { id: 'holyShockStun', name: '圣光破绽', description: '圣光冲击命中眩晕目标时伤害 +25%', skills: ['shieldBash', 'taunt', 'holyShock'] },
  ];
  if (classId === 'mage') return [
    { id: 'frostFire', name: '寒霜破冰', description: '灼焰弹命中寒霜弹标记的目标时伤害 +20%', skills: ['frostBolt', 'fireBolt'] },
  ];
  if (classId === 'archer') return [
    { id: 'rangerControlled', name: '猎杀控制', description: '目标被眩晕或寒冷减速时，游侠技能伤害 +20%', skills: ['mark', 'powerShot', 'multiShot', 'flurry', 'piercingShot', 'arrowRain'] },
    { id: 'hasteControlled', name: '急速集火', description: '开启猎手急速后攻速 +25%、伤害 +15%，与控制链叠加', skills: ['haste', 'flurry'] },
  ];
  return [];
}
export function isRangerShot(skill: SkillId): boolean {
  return skill === 'powerShot' || skill === 'multiShot' || skill === 'volleyShot' ||
    skill === 'flurry' || skill === 'piercingShot' || skill === 'arrowRain';
}

export type SkillErrorReason = 'ammo' | 'reloading' | 'locked' | 'unlearned' | 'cooldown' | 'missingItem' | 'dead' | 'busy' | 'target' | 'weapon' | 'blocked' | 'range' | 'close' | 'obstructed' | 'class' | 'focus' | 'mana' | 'manaFull' | 'moving' | 'combo';
export type SkillBusyReason = 'saving' | 'delayed' | 'motion' | 'casting' | 'item' | 'interaction';

export interface CombatMotion {
  skill: 'dodge' | 'repel' | 'jump' | 'backstep' | 'charge';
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
  amount?: number;
  id: SkillEffectId;
  until: number;
}

export interface SkillState {
  spellReadyAt?: number;
  cooldowns: Partial<Record<SkillId, number>>;
  effects: ActiveEffect[];
}

export function skillForClass(classId: CharacterClass, skill: SkillId): boolean {
  return skill === 'jump' || skill === 'dodge' || CLASS_SKILLS[classId].some(id => id === skill);
}
