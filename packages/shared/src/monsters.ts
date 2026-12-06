export const MONSTER_KINDS = [
  'wolf', 'slime', 'mushroom', 'bull', 'ghost', 'skullGhost', 'demon', 'ancientDragon',
] as const;
export type MonsterKind = (typeof MONSTER_KINDS)[number];
export type RegularMonsterKind = Exclude<MonsterKind, 'ancientDragon'>;

export interface MonsterDefinition {
  readonly name: string;
  readonly minLevel: number;
  readonly maxLevel: number;
  /** 原有野外生态配额；村外新增配额独立计算。 */
  readonly count: number;
  readonly hpMultiplier: number;
  readonly damageMultiplier: number;
  readonly speed: number;
  readonly separationRadius: number;
  readonly combatRadius: number;
}

export const MONSTERS: Readonly<Record<RegularMonsterKind, MonsterDefinition>> = {
  wolf: { name: '灰脊狼', minLevel: 1, maxLevel: 3, count: 24, hpMultiplier: 0.9, damageMultiplier: 0.9, speed: 3.5, separationRadius: 0.45, combatRadius: 0 },
  slime: { name: '沼泽软泥', minLevel: 4, maxLevel: 6, count: 18, hpMultiplier: 1.15, damageMultiplier: 0.85, speed: 2.8, separationRadius: 0.45, combatRadius: 0 },
  mushroom: { name: '孢子菇怪', minLevel: 7, maxLevel: 9, count: 16, hpMultiplier: 1, damageMultiplier: 1, speed: 3, separationRadius: 0.45, combatRadius: 0 },
  bull: { name: '荒原蛮牛', minLevel: 10, maxLevel: 12, count: 16, hpMultiplier: 1.35, damageMultiplier: 1.1, speed: 3.2, separationRadius: 0.7, combatRadius: 0.25 },
  ghost: { name: '游荡幽魂', minLevel: 13, maxLevel: 15, count: 16, hpMultiplier: 0.85, damageMultiplier: 1.2, speed: 3.8, separationRadius: 0.5, combatRadius: 0 },
  skullGhost: { name: '骷髅幽魂', minLevel: 16, maxLevel: 18, count: 18, hpMultiplier: 1.1, damageMultiplier: 1.15, speed: 3.5, separationRadius: 0.55, combatRadius: 0.1 },
  demon: { name: '裂隙恶魔', minLevel: 19, maxLevel: 20, count: 12, hpMultiplier: 1.3, damageMultiplier: 1.25, speed: 3.6, separationRadius: 0.65, combatRadius: 0.2 },
};

export const REGULAR_MONSTER_KINDS = Object.keys(MONSTERS) as RegularMonsterKind[];
export const WILD_MONSTER_COUNT = REGULAR_MONSTER_KINDS.reduce((sum, kind) => sum + MONSTERS[kind].count, 0);
export const ELITE_MONSTER_COUNT = 20;
export const STARTER_MONSTERS = [
  { kind: 'wolf', perVillage: 18, minRadius: 22, preferredRadius: 48, maxRadius: 56 },
  { kind: 'slime', perVillage: 12, minRadius: 42, preferredRadius: 68, maxRadius: 76 },
] as const;
export const STARTER_MONSTERS_PER_VILLAGE = STARTER_MONSTERS.reduce((sum, entry) => sum + entry.perVillage, 0);
export function monsterPopulation(villages: number): number {
  return WILD_MONSTER_COUNT + STARTER_MONSTERS_PER_VILLAGE * villages + (villages === 2 ? ELITE_MONSTER_COUNT : 0);
}
export const MONSTER_SPAWN_SPACING = 8;
export const MONSTER_SPAWN_SAFE_MARGIN = 6;
export const MONSTER_SPAWN_OBJECT_MARGIN = 2;
export const MONSTER_HABITAT_RADIUS = 46;
export const STARTER_HIGH_LEVEL_MARGIN = 12;
export const STARTER_SECTOR_OFFSET = 6;
export const STARTER_DISTANCE_BAND = 8;
export const MONSTER_CONTRIBUTION_WINDOW_MS = 60_000;
export const MONSTER_QUEST_CREDIT_RATIO = 0.2;
export const ANCIENT_DRAGON = {
  name: '远古巨龙', level: 20, lastLevel: 30, maxHp: 18_000, damage: 32, attackIntervalMs: 1_600,
  combatRadius: 1.8, aggroRadius: 18, respawnMs: 30 * 60_000, skillIntervalMs: 10_000,
  breath: { warningMs: 1_200, range: 12, halfAngle: Math.PI / 6, damage: 28 },
  slam: { warningMs: 1_500, radius: 4, damage: 36 },
  reward: {
    contributionRatio: 0.01, xp: 1_200, goldMin: 100, goldMax: 160, sigils: 6,
    embers: 1, privateDropMs: 120_000,
  },
} as const;

export function isMonsterKind(value: unknown): value is MonsterKind {
  return typeof value === 'string' && MONSTER_KINDS.some((kind) => kind === value);
}

export function monsterMaxHp(kind: RegularMonsterKind, level: number): number {
  return Math.max(1, Math.round((54 + 13 * level) * MONSTERS[kind].hpMultiplier));
}

export function monsterDamage(kind: RegularMonsterKind, level: number): number {
  return Math.max(1, Math.round((7.8 + 1.1 * level) * MONSTERS[kind].damageMultiplier));
}

export function monsterXp(level: number): number {
  return 12 + 3 * Math.max(1, Math.floor(level));
}

export type BossSkill = 'breath' | 'slam';
export interface BossCast {
  skill: BossSkill;
  x: number;
  z: number;
  yaw: number;
  resolvesAt: number;
}

export type BossStatus = { round: number; level: number } & (
  | { phase: 'alive' }
  | { phase: 'settling' }
  | { phase: 'cooldown'; respawnAt: number }
);

/** 冷却中使用已确认的击败次数，直接推算下一只龙，停机不会跳过等级。 */
export function dragonStage(defeats: number): { round: number; level: number } {
  const length = ANCIENT_DRAGON.lastLevel - ANCIENT_DRAGON.level + 1;
  return { round: 1 + Math.floor(defeats / length), level: ANCIENT_DRAGON.level + defeats % length };
}

/** 每场只抽一件装备。这里的百分比是品质概率，独立于个人的贡献抽奖权重。 */
export function dragonLegendaryPercent(level: number): number {
  if (level >= ANCIENT_DRAGON.lastLevel) return 100;
  return level >= 25 ? 10 + (level - 25) * 5 : 0;
}

export function dragonStats(level: number) {
  const step = level - ANCIENT_DRAGON.level;
  return {
    maxHp: ANCIENT_DRAGON.maxHp + step * 2400,
    damage: ANCIENT_DRAGON.damage + step * 2,
    breath: ANCIENT_DRAGON.breath.damage + step * 2,
    slam: ANCIENT_DRAGON.slam.damage + step * 2,
    xp: ANCIENT_DRAGON.reward.xp + step * 100,
    goldMin: ANCIENT_DRAGON.reward.goldMin + step * 10,
    goldMax: ANCIENT_DRAGON.reward.goldMax + step * 10,
  };
}

/** 日常活动使用独立配置，追击速度和战斗规则保持独立。 */
export const MONSTER_AMBIENT: Record<RegularMonsterKind, { mode: 'wander' | 'patrol'; radius: number; speed: number; pause: readonly [number, number] }> = {
  wolf: { mode: 'wander', radius: 6, speed: .65, pause: [2000, 5000] },
  slime: { mode: 'wander', radius: 3, speed: .6, pause: [3000, 6000] },
  mushroom: { mode: 'wander', radius: 3, speed: .6, pause: [4000, 7000] },
  bull: { mode: 'wander', radius: 4, speed: .6, pause: [4000, 8000] },
  ghost: { mode: 'wander', radius: 6, speed: .65, pause: [2000, 4000] },
  skullGhost: { mode: 'patrol', radius: 6, speed: .65, pause: [1000, 3000] },
  demon: { mode: 'patrol', radius: 5, speed: .6, pause: [2000, 4000] },
};
export const AMBIENT_PATH_BUDGET = 2;
export const AMBIENT_PATH_EXPANSIONS = 500;
export const AMBIENT_PATH_TIMEOUT = 15_000;
export const AMBIENT_CANDIDATES = 6;
