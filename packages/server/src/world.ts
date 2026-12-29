import { randomInt } from 'node:crypto';
import { attributeAccuracy, attributeStats, autoAttributesForLevel, monsterHitPercent, sumAttributes, learnedSkills, talentEffects, talentAvailable, talentSpent, talentPointsForLevel, nodeRank, dominantTalentSpec, learnTalentProblem, autoLearnTalentState, EMPTY_TALENT_STATE } from '@mmo/shared';
import type { TalentState, TalentStateMessage, AttributeAllocation } from '@mmo/shared';
import { MilitaryService } from './militaryService';
import type { Results } from './military';
import { militarySupplyItems, type BagStack, type MilitaryRequest } from '@mmo/shared';
import { TECHNIQUES, rangerMultiplier, checkGear, techniqueDamage, setFocus, playerSpeed, attackDistance, type Technique } from './professionCombat';
import { CLASS_INFO, readFocus, STARTING_ITEMS, isBow, AFFIX_CAPS, MAGE, maxMana, readMana, isMageSpell, skillForClass, canEquipClass, frostSpeedFactor } from '@mmo/shared';
import { equipmentAttributes, weaponGem, prepareSmith, rollWildRune } from '@mmo/shared';
import type { CampRequest, GemId, Pickaxe, ChestState, SmithRequest, MemeMonsterSpawn, MonsterQuadrantId, RareMonsterSpawn } from '@mmo/shared';
import type { EnhanceProblem, EnhanceMap, MageSpell, TeleportError } from '@mmo/shared';
import { prepareEnhance, readEnhanceMap, rollMageWeaponDrop, isStaff, staffSpec, isRangerShot,
  SPARK_MAX_STACKS, SPARK_LIFETIME_MS, MOVING_STAFF_DAMAGE_MULTIPLIER } from '@mmo/shared';
import { LOOT_RESERVE_MS, lootOwnerParty, pickBlendOwner, pickRandomOwner } from '@mmo/shared';
import type { LootMode, ScoredLootCandidate } from '@mmo/shared';
import { RELIC, newVillageAssets, copyBag, honorTitle, warehouseTransfer, exchangeMerit } from '@mmo/shared';
import type { VillageAssets, VillageMessage } from '@mmo/shared';
import { RelicTransport } from './relicTransport';
import type { RelicChange } from './relicStore';
import { ARMOR_BREAK_MS, ARMOR_BREAK_MULTIPLIER, ARMOR_BREAK_MONSTER_MULTIPLIER, DODGE_DISTANCE, DODGE_IMMUNITY_MS, JUMP_DISTANCE, RUNNING_JUMP_DISTANCE, JUMP_AIRBORNE_FROM_MS, JUMP_AIRBORNE_UNTIL_MS, REPEL_RANGE, REPEL_DISTANCE, REPEL_DAMAGE_MULTIPLIER, sampleCombatMotion, straightMotionDestination,
  BATTLE_SHOUT_ARMOR_MULTIPLIER, BATTLE_SHOUT_DAMAGE_MULTIPLIER,
  CHARGE_MIN_RANGE, CHARGE_MAX_RANGE, CHARGE_STOP_DISTANCE, CHARGE_HIT_RANGE, CHARGE_DAMAGE_MULTIPLIER, CHARGE_STUN_MS,
  BLOCK_DAMAGE_MULTIPLIER, BLOCK_COUNTER_WINDOW_MS, COUNTER_RANGE, COUNTER_DAMAGE_MULTIPLIER, COUNTER_EMPOWERED_MULTIPLIER,
  COUNTER_STUN_MS, WARRIOR_CHARGE_FOLLOW_MS, WARRIOR_CHARGE_SHOUT_BONUS_MS,
  REND_TICK_MS, REND_INITIAL_MULTIPLIER, REND_TICK_MULTIPLIER,
  KNIGHT_BLESSING_DAMAGE_MULTIPLIER, KNIGHT_BLESSING_DAMAGE_TAKEN_MULTIPLIER,
  RANGER_HASTE_INTERVAL_MULTIPLIER,
  VOLLEY_RANGE, VOLLEY_HALF_ANGLE, VOLLEY_TARGETS, PIERCING_RANGE, PIERCING_HALF_WIDTH, PIERCING_TARGETS } from '@mmo/shared';
import type { CombatMotion, SkillBusyReason, SkillErrorReason } from '@mmo/shared';
import { GrowthStats } from './growthStats';
import { WorldInteractions } from './worldInteractions';
import { DragonChallenge, dragonWorldKey } from './dragonChallenge';
import { dragonDropKey, dragonMageDropKey } from './dragonChallenge';
import type { DragonBattle, DragonCycle, DragonReward } from './dragonChallenge';
import { discardPosition } from './discard';
import { MonsterHabitatPlanner } from './monsterSpawns';
import type { MonsterHabitat, MonsterSpawn } from './monsterSpawns';
import {
  ANCIENT_DRAGON, bridgeById, dragonLevelFor, dragonStats, dragonWindowStart, nextDragonSpawnAt,
  APPEARANCE_CHANGE_COOLDOWN_MS, appearanceAvailable, sameAppearance, EQUIP_SLOTS,
  BATTLE_FURY_DAMAGE_MULTIPLIER, BATTLE_FURY_INTERVAL_MULTIPLIER, BATTLE_SIGIL_DROP_CHANCE,
  CHARGED_STRIKE_DAMAGE_MULTIPLIER, GUARD_DAMAGE_MULTIPLIER,
  CHESTS,
  AOI_CELL_SIZE,
  ATTACK_RANGE,
  attackProfile, firearmProblem, isPistol, GAME_PROTOCOL_VERSION, PISTOL_MAGAZINE_SIZE, PISTOL_RELOAD_MS,
  MANUAL_ATTACK_TIMEOUT_MS,
  armoredDamage, bagRoom, bagTotals, cloneSlots, combatStats, contractBoardPosition,
  lifestealHeal, thornsDamage, THORNS_ARMOR_BREAK_MS,
  equipFromBag, equipmentDrop, FIELD_LOOT,
  putInBag, readAffixMap, readBag, readEquipment, sameAffixes, sortBag, swapBagSlots, takeFromBag, TREASURE_LOOT, unequipToBag,
  portalById, portals, teleportCost, TELEPORT_COOLDOWN_MS, TELEPORT_ITEM, TELEPORT_SIGIL_COST,
  buyProblem,
  DISCARD_COOLDOWN_MS, prepareDiscard, readDiscardRequestId,
  levelDamage, levelForXp,
  DROP_LIFETIME_MS,
  DROP_PICKUP_DELAY_MS,
  DROP_SCATTER_RADIUS,
  FIELD_LOOT_ITEM_CHANCE, FIRE_LOOT_RADIUS, FIRE_TREASURE_LOOT_ITEM_CHANCE, TREASURE_LOOT_ITEM_CHANCE,
  GOLD_DROP_MAX,
  GOLD_DROP_MIN,
  QUEST_INTERACTION_RANGE,
  AFK_HUNTER,
  MONSTER_RARE_SPAWNS, MONSTER_RARE_GOLD_MULTIPLIER, MEME_MONSTER_ATTACKS, MEME_MONSTER_TUNING, MONSTER_ATTACKS, memeMonsterPool, RIFT_SURGE, nextRiftSurgeAt, mulberry32,
  isValidMoveTarget,
  isWalkable,
  ITEMS,
  MAP_LAYOUT_VERSION, valleyPhase,
  MAX_TOTAL_XP,
  MAX_DIRECT_MOVES_PER_TICK,
  MAX_PATHFINDS_PER_TICK,
  MONSTERS,
  MONSTER_AGGRO_RADIUS, MONSTER_LOSE_RADIUS, TAUNT_RANGE,
  MONSTER_LEASH_RADIUS,
  MONSTER_ATTACK_INTERVAL_MS,
  MONSTER_CONTRIBUTION_WINDOW_MS,
  MONSTER_QUEST_CREDIT_RATIO,
  MONSTER_RESPAWN_PLAYER_MARGIN, MONSTER_SPAWN_SPACING, STARTER_HIGH_LEVEL_MARGIN,
  MONSTER_STOP_DISTANCE,
  monsterDamage,
  monsterMaxHp,
  monsterXpMilli, XP_SCALE, storyXp, canEquip, duplicateSeriesChance,
  MOVE_MIN_INTERVAL_MS,
  SHORT_DIRECT_MOVE_RANGE,
  keyboardDistance,
  MOVE_SPEED,
  runningJumpWaypoint,
  merchantPosition,
  warehousePosition,
  warehouseSlotPrice,
  warehouseUpgradeProblem,
  WAREHOUSE_BASE_SIZE,
  WAREHOUSE_MAX_SIZE,
  WAREHOUSE_RANGE,
  Pathfinder,
  PICKUP_RADIUS,
  pickupRadiusFor,
  SCAVENGER_PICKUP_BONUS,
  creditScavengerPickup,
  SCAVENGER_ITEMS,
  SCAVENGER_REWARD_GOLD,
  SCAVENGER_REWARD_SIGILS,
  playerMaxHp,
  PLAYER_RESPAWN_MS,
  PARTY_LOOT_PRIORITY_MS,
  PARTY_SHARE_RADIUS,
  PARTY_XP_BONUS,
  PARTY_XP_BONUS_MAX,
  ITEM_USE_LOCKOUT_MS,
  POTION_COOLDOWN_MS,
  POTION_DROP_CHANCE,
  PVP_DISCONNECT_MS,
  PVP_LOOT_EXCLUSIVE_MS,
  questSnapshot,
  readQuestState,
  contractObjective, refreshContractBoard,
  bountyOfficerPosition, refreshWeeklyBoard, refreshWeeklyState, weeklyOffers, weeklyReward, weeklySlotFree,
  WEEKLY_SLOTS, WEEKLY_INTERACTION_RANGE, MAX_WEEKLY_REVISION, WEEKLY_UNLOCK_LEVEL, WEEKLY_UNLOCK_STORY,
  WEEKLY_DRAGON_STORY, WEEKLY_FREE_REFRESHES, WEEKLY_REFRESH_COSTS, WEEKLY_CLEAR_MERIT, WEEKLY_CLEAR_EMBER,
  storyClue, storyReady, placeStorySites, chestWorldKey,
  REGEN_DELAY_MS,
  SET_BREAKER_SPREAD_CHANCE, SET_BREAKER_SPREAD_COOLDOWN_MS, SET_BREAKER_SPREAD_MS, SET_BREAKER_SPREAD_RADIUS,
  SET_DRAGON_BLOOD_COOLDOWN_MS, SET_DRAGON_BLOOD_INTERVAL_MULTIPLIER, SET_DRAGON_BLOOD_LIFESTEAL,
  SET_DRAGON_BLOOD_MS, SET_DRAGON_BLOOD_THORNS_MULTIPLIER, SET_DRAGON_BLOOD_THRESHOLD,
  SET_LAST_STAND_COOLDOWN_MS, SET_LAST_STAND_DAMAGE_MULTIPLIER, SET_LAST_STAND_DURATION_MS, SET_LAST_STAND_HEAL_FRACTION,
  SET_MOON_REVIVE_COOLDOWN_MS, SET_MOON_REVIVE_HEAL_FRACTION, SET_MOON_REVIVE_MANA,
  SET_MOON_SHIELD_BONUS, SET_MOON_SHIELD_DURATION_MS,
  SET_OATH_SHIELD_FRACTION, SET_OATH_SHIELD_INTERVAL_MS, SET_OATH_SHIELD_MS,
  SET_RIFT_ECHO_DAMAGE_MULTIPLIER, SET_RIFT_ECHO_MIN_TARGETS, SET_RIFT_ECHO_PVP_DAMAGE_MULTIPLIER,
  SET_RIFT_RADIUS_BONUS, SET_RIFT_TARGET_BONUS,
  SET_SPELL_POWER_CAP,
  SET_SUNDRAKE_COOLDOWN_MS, SET_SUNDRAKE_COST_MULTIPLIER, SET_SUNDRAKE_CRIT_RATE,
  SET_SUNDRAKE_LOW_HP_BONUS, SET_SUNDRAKE_LOW_HP_THRESHOLD, SET_SUNDRAKE_MS,
  SET_SUNDRAKE_PVP_COST_MULTIPLIER, SET_SUNDRAKE_PVP_CRIT_RATE, SET_SUNDRAKE_PVP_SPELL_POWER,
  SET_SUNDRAKE_SPELL_POWER, SET_SUNDRAKE_THRESHOLD,
  INTERACTION_RANGE,
  SAFE_ZONE_RADIUS,
  setEffects, hasSetEffect, craftMilitary, militarySteelDrop, rollWolfGuard,
  SHOP_RANGE,
  sanitizeName,
  sellProblem,
  SKILLS,
  setPath,
  SPAWN_RADIUS,
  stepMover,
  SWORD_DROP_CHANCE, SWORD_DROP_MAX_LEVEL,
  TICK_RATE, TICK_MS,
  STORY_CHAPTERS,
  MAX_ACTIVE_CONTRACTS,
  MAX_CONTRACT_REVISION,
  mentorPosition,
  patrolSites,
  villageAt,
  villagePvpProblem,
  villagePosition,
  villagePositions,
} from '@mmo/shared';
import { addRune, readRunePouch, socketProblem, socketRune, unsocketProblem, unsocketRune } from '@mmo/shared';
import {
  ACHIEVEMENTS, DAILY_CHEST_REWARDS, DAILY_GOALS, DAILY_STREAK_MILESTONES, IMPRINT_MILESTONES,
  MONTHLY_GOAL_WEEKS, MOUNT_SPEED_FACTOR, NEWYEAR_FORTUNES, NEWYEAR_SHOP, NEWYEAR_SIGN_REWARDS, NEWYEAR_TASKS, NEWYEAR_WORLD_TIERS,
  WEEKLY_BONUS_THRESHOLDS, achievementKey, achievementTierReady, beijingDayKey, beijingMonthKey,
  createDailyState, creditEvent, dailyChestReady, frameUnlocked, imprintMilestoneReady, milestoneAvailable,
  mountOwned, newYearFortuneIndex, newYearReadyTaskIndexes, newYearReadyTaskPoints, newYearShopOwned, newYearSignDay, newYearTaskReady, newyearClosedReason, readMonthlyState, refreshNewYearDay, refreshStreak, titleUnlocked,
  touchActiveDay, weekKey,
} from '@mmo/shared';
import type { FestivalErrorReason, FestivalOp, FestivalReward } from '@mmo/shared';
import type { RuneErrorReason, RunePouch, RuneTarget } from '@mmo/shared';
import {
  addThreat, chooseThreatTarget, decayThreat, HEAL_THREAT_RATIO_ATTACKED, HEAL_THREAT_RATIO_OTHER,
  CONTRIBUTION_ELIGIBLE_RATIO, THREAT_ENABLED, THREAT_INITIAL, THREAT_MULTIPLIER_BLAST,
  THREAT_PER_DAMAGE, threatRuneBonus, validThreatIds,
} from '@mmo/shared';
import { applyTaunt, clearThreat, forgetThreat, isAttackedBy, threatSummary } from './threat';
import { BattleContributions } from './contributions';
import type { Contribution } from './contributions';
import type {
  Appearance, CharacterProfile, ClientMsg, BagSlots, Equipment, EquipSlot, DiscardRequest, DiscardErrorReason, Affix, AffixMap,
  EntityInfo,
  ContractOffer,
  ContractProgress,
  WeeklyErrorReason,
  WeeklyKind,
  PatrolSiteId,
  Faction,
  GameMap,
  Inventory,
  ItemId,
  Point,
  QuestState,
  StorySite, StoryErrorReason,
  RegularMonsterKind,
  SkillId,
  ServerMsg,
  SetFxKind,
  SetId,
  SetEffects, ArmorSeriesId, MilitaryCraft,
  Village,
} from '@mmo/shared';
import { AoiGrid } from './aoi';
import { WorldChat } from './chat';
import { carriesTwoHandedMelee, info, round2 } from './entityProjection';
import { MessageDispatcher } from './messageDispatcher';
import { VisibilityManager } from './visibilityManager';
import { ReplicationService } from './replicationService';
import { SnapshotPublisher } from './snapshotPublisher';
import { DropGrid } from './drops';
import { activeEffects } from './entity';
import type { Character, Connection, Drop, Entity, Monster, MonsterAiState, Player } from './entity';
import { MonsterAi } from './monsterAi';
import type { AiHost } from './monsterAi';
import type { CharacterState } from './characters';
import { lootKey } from './pvpLoot';
import type { LootStack, LootTransfer, SavedLootStack } from './pvpLoot';
import { planPvpLoss } from './pvpLoss';
import type { WorldCompute, PathJob, PathResult } from './compute';
import { Durations, WorldProfile } from './metrics';
import { Parties } from './parties';
import { Duels } from './duels';
import { Platforms } from './platforms';
import type { PlatformSnapshot } from './platforms';
import type { DuelRequest, PlatformClientMsg } from '@mmo/shared';

export type { Connection } from './entity';

export interface WorldStats {
  spellsStarted: number; spellsCompleted: number; spellsCancelled: number; spellHits: number; shieldAbsorbed: number; manaPotionsUsed: number;
  /** 累计完成的玩家寻路次数。 */
  pathfinds: number;
  /** 因为每 tick 上限或个人间隔而推迟到后面 tick 的次数。 */
  deferredPathfinds: number;
  /** 没通过校验的 moveTo 数量。 */
  rejectedMoves: number;
  /** 累计的命中次数（玩家打怪物和怪物打玩家）。 */
  hits: number;
  /** 累计掉到地上的物品堆数。 */
  dropped: number;
  /** 累计被捡起的物品堆数。 */
  pickedUp: number;
  /** 累计从商人那里买的、卖给商人的物品个数。 */
  bought: number;
  sold: number;
  pistolShots: number;
  reloadsStarted: number;
  reloadsCompleted: number;
  /** 累计写入的仇恨条目数。 */
  threatEntries: number;
  /** 累计因仇恨切换怪物目标的次数。 */
  threatSwitches: number;
  /** 同步累计轮次、实际计算的怪物数、接收人数，以及最近一轮和峰值耗时。 */
  threatSyncRounds: number;
  threatSyncMonsters: number;
  threatSyncRecipients: number;
  threatSyncMs: number;
  threatSyncMaxMs: number;
}

export interface PlayerState {
  weaponGem?: GemId;
  pickaxe?: Pickaxe;
  mana: number;
  focus?: number;
  assets: VillageAssets;
  name: string;
  x: number;
  z: number;
  moving: boolean;
  hp: number;
  dead: boolean;
  /** 背包内容的一份拷贝。 */
  items: Inventory;
  slots: BagSlots;
  equipment: Equipment;
  /** 装备位词条必须和 equipment 一起交给存档，否则下线时会被写成空对象。 */
  equipmentAffixes: AffixMap;
  /** 装备位强化等级和词条同理，必须随装备一起存档。 */
  equipmentEnhance: EnhanceMap;
  /** 符文袋；和背包一样只能由服务器改。 */
  runes: RunePouch;
  /** 手里拿的武器，空手是 null。 */
  weapon: ItemId | null;
  xp: number;
  quests: QuestState;
}

interface PlayerProfile extends CharacterProfile {
  weaponGem?: GemId;
  pickaxe?: Pickaxe;
  mines?: ChestState[];
  attributes?: AttributeAllocation;
  talents?: TalentState;
  respawning?: boolean;
  mana?: number;
  focus?: number;
  assets?: VillageAssets;
  slots?: BagSlots;
  equipment?: Equipment;
  equipmentAffixes?: AffixMap;
  equipmentEnhance?: EnhanceMap;
  runes?: RunePouch;
  characterId: number;
  xp?: number;
  quests?: QuestState;
}

export interface WorldPersistence {
  platform?(state: PlatformSnapshot): void;
  results?(result: Results, confirm: () => void): void;
  relic?(change: RelicChange, confirm: () => void): void;
  save(characterId: number, state: CharacterState): void;
  settleDragon?(battle: DragonBattle, confirm: (settledAt: number | null) => void): void;
  appearance?(characterId: number, appearance: Appearance): void;
  transfer(
    characterId: number,
    state: CharacterState,
    change: LootTransfer,
    confirm: (id: string, settledAt: number, conflict?: TalentState) => void,
  ): void;
}

export interface MonsterState {
  x: number;
  z: number;
  homeX: number;
  homeZ: number;
  respawnAt: number;
  habitatId: string | null;
  moving: boolean;
  hp: number;
  maxHp: number;
  dead: boolean;
  ai: MonsterAiState;
  monsterKind: Monster['monsterKind'];
  level: number;
  /** 是否还在场上。尸体消失之后到重生之前为 false。 */
  inWorld: boolean;
}

const DT = 1 / TICK_RATE;
/** 这个格宽让一次拾取最多跨三个横格和三个纵格。 */
const DROP_CELL_SIZE = Math.max(2, PICKUP_RADIUS);
/** 掉落物离尸体至少这么远，免得和尸体叠在一起看不清。 */
const DROP_SCATTER_MIN = 0.5;
const DISCONNECTED: Connection = { send() {} };

/**
 * 权威的游戏世界：所有位置、血量、物品和金币都由这里计算，
 * 客户端只能提交移动、战斗、使用、换装、整理和买卖意图，最终状态都由服务器计算。
 */
export class World {
  private nextMageCastId = 1;
  private readonly duels: Duels;
  private readonly parties: Parties;
  readonly platforms: Platforms;
  private readonly dragon: DragonChallenge;
  private boss?: Monster;
  /** 下一次固定钟点刷新的世界时间；到点移除旧龙并刷新。 */
  private dragonNextSpawnAt = 0;
  /** 最近一次有玩家在仇恨范围内的时间；超过脱战时间就回满血。 */
  private dragonLastEngagedAt: number | null = null;
  /** 本轮刷新是否已经预告过。 */
  private dragonWarned = false;
  /** 稀有精英的驻点定义，复活时按实体编号查公告里的地名。 */
  private readonly rareById = new Map<number, RareMonsterSpawn>();
  /** 梗怪刷新位抽签用的随机源，跟地图种子走，刷新顺序可复现。 */
  private memeRandom: () => number = Math.random;
  /** 复读机分裂出的分身：不复活，尸体消失后要移除，避免长局不断堆积。 */
  private readonly memeClones = new Set<number>();
  /** 裂隙涌动：调度由启动入口开启，测试和单世界对局不调用就不会触发。 */
  private riftSurgeNextAt = 0;
  private riftSurgeWarned = false;
  private riftSurgeIds: number[] = [];
  private riftSurgeUntil = 0;
  private riftSurgeRounds = 0;
  /** 挂机猎手：调度只由启动入口开启，测试和单世界对局不调用就不会触发。 */
  private afkHunterEnabled = false;
  /** 空闲多久算挂机。只有本地预览会传更短的值，正式服沿用 AFK_HUNTER.idleMs。 */
  private afkHunterIdleMs: number = AFK_HUNTER.idleMs;
  private afkHunterScanAt = 0;
  /** 猎手实体编号 → 目标玩家与消散时间。 */
  private readonly afkHunters = new Map<number, { playerId: number; until: number }>();
  /** 玩家实体编号 → 下一次可以刷出猎手的世界时间。 */
  private readonly afkHunterCooldowns = new Map<number, number>();
  /** 全服积分累计：活动期间所有玩家获得积分都会推进，用于全服点亮档位。 */
  private festivalWorldSparks = 0;
  readonly interactions: WorldInteractions;
  readonly relics: RelicTransport;
  readonly military: MilitaryService;
  private relicGuard?: Monster;
  readonly chat: WorldChat;
  readonly map: GameMap;
  readonly growth = new GrowthStats();
  readonly stats: WorldStats = {
    pathfinds: 0,
    deferredPathfinds: 0,
    rejectedMoves: 0,
    hits: 0,
    dropped: 0,
    pickedUp: 0,
    bought: 0,
    sold: 0,
    spellsStarted: 0, spellsCompleted: 0, spellsCancelled: 0, spellHits: 0, shieldAbsorbed: 0, manaPotionsUsed: 0,
    pistolShots: 0, reloadsStarted: 0, reloadsCompleted: 0,
    threatEntries: 0, threatSwitches: 0, threatSyncRounds: 0, threatSyncMonsters: 0,
    threatSyncRecipients: 0, threatSyncMs: 0, threatSyncMaxMs: 0,
  };
  private readonly sentSetState = new WeakSet<Player>();
  /** 已确认装备对象不变时复用套装效果来源，避免每次命中都重新遍历五个防具位。 */
  private readonly setEffectCache = new WeakMap<Equipment, SetEffects>();
  private readonly skillHistory = new Map<number, {
    expiresAt: number;
    active: Partial<Record<SkillId, number>>;
    pursuitReady?: number;
    survivalReady?: number;
  }>();
  private skillCursor?: MapIterator<number>;
  private readonly pathfinder: Pathfinder;
  /** 怪物用的寻路器：安全区里的格子在它眼里也是障碍。 */
  private readonly monsterPathfinder: Pathfinder;
  private readonly villages: Village[];
  private readonly merchants: Point[];
  /** 每个村庄安全区的仓库管理员；和商人一样是固定位置，不是网络实体。 */
  private readonly warehouses: Point[];
  private readonly questSites: ReturnType<typeof patrolSites>;
  private readonly patrolPoints: [PatrolSiteId, Point][];
  private readonly aoi: AoiGrid;
  private readonly view: VisibilityManager;
  private readonly messages: MessageDispatcher;
  private readonly publisher: SnapshotPublisher;
  private readonly replication: ReplicationService;
  /** 驻点与怪物当前位置分开索引，追击离家后也不能让另一只怪占据它的家。 */
  private readonly monsterHomes: AoiGrid;
  private habitatPlanner?: MonsterHabitatPlanner;
  /** 登录欢迎包携带的怪物刷新点，供客户端任务日志点击怪物名时寻路；不参与服务端判定。 */
  private spawnHints: MonsterSpawn[] = [];
  /** 所有实体，包括玩家、怪物和地上的物品。AOI 里的 id 都能在这里找到。 */
  private readonly entities = new Map<number, Entity>();
  private readonly players = new Map<number, Player>();
  private readonly characters = new Map<number, Player>();
  private readonly monsters: Monster[] = [];
  private readonly monstersById = new Map<number, Monster>();
  /** 普通战利品按出现时间排列。PvP 战利品可能较晚从数据库确认，单独检查它们的时限。 */
  private readonly drops = new Map<number, Drop>();
  private readonly persistentDrops = new Set<Drop>();
  private readonly discardRequests = new WeakMap<Connection, { session: string; sequence: number }>();
  private readonly workshopRequests = new WeakMap<Connection, number>();
  private readonly talentRequests = new WeakMap<Connection, number>();
  private readonly teleportRequests = new WeakMap<Connection, number>();
  private readonly craftRequests = new WeakMap<Connection, number>();
  private readonly equipRequests = new WeakMap<Connection, { last: number; confirmed?: number }>();
  private readonly dropGrid: DropGrid;
  /** 最大拾取范围覆盖到的玩家格子和重叠的掉落堆数。 */
  private readonly pickupCells = new Map<number, number>();
  readonly storySites: readonly StorySite[];
  private readonly ai: MonsterAi;
  private readonly lootRandom: () => number;
  private readonly nearbyDrops: Drop[] = [];
  /** 这个 tick 里每堆掉落最近的合法拾取者，以及对应的距离。 */
  private readonly nearestPickers = new Map<number, Player>();
  private readonly nearestPickerDist = new Map<number, number>();
  private readonly plannedPickers = new Set<Player>();
  private readonly pickupRadii = new WeakMap<Equipment, number>();
  /** 最近拾取者是按哪个时刻算的；只有同一个时刻的拾取才按距离让位。 */
  private pickPlanAt = -1;
  private pathQueue: Player[] = [];
  /** 已结束但还没结算完的键盘或摇杆路段。Map 保留先来顺序，超出检查额度的玩家下一步优先。 */
  private readonly keyboardSteps = new Map<Player, {
    segments: { from: number; until: number; goal: Point }[];
    until: number;
    stopSeq?: number;
  }>();
  private completedPaths: { paths: PathResult[]; receivedAt: number }[] = [];
  private clock = 0;
  readonly moveWait = new Durations();
  readonly pathDispatch = new Durations();
  readonly pathApply = new Durations();
  readonly profile = process.env.WORLD_PROFILE === '1' ? new WorldProfile() : undefined;
  readonly phases = {
    tickPaths: new Durations(), tickMonsters: new Durations(), tickPickupPlan: new Durations(),
    tickPlayers: new Durations(), tickEvents: new Durations(), syncCollect: new Durations(),
  };
  get syncStats() { return this.replication.syncStats; }
  stopReplication(): void { this.publisher.close(); }
  get syncWait() { return this.publisher.syncWait; }
  get syncDelivery() { return this.replication.syncDelivery; }
  private nextId = 1;
  private tickCount = 0;

  /** 正式服与本地预览共用掉落开关。单测、测算仍可通过构造函数独立控制随机序列。 */
  static withRandomDrops(map: GameMap, persistence?: WorldPersistence, compute?: WorldCompute, wallClock?: () => number): World {
    return new World(map, Math.random, persistence, compute, undefined, undefined, undefined,
      wallClock ?? (() => performance.timeOrigin + performance.now()), Math.random, undefined, undefined, undefined,
      Math.random, () => randomInt(10_000) / 10_000, Math.random, Math.random);
  }

  /** lootRandom 决定掉什么、掉在哪，返回 [0, 1) 的随机数。测试里可以换成固定的序列。 */
  constructor(map: GameMap, lootRandom: () => number = Math.random, private readonly persistence?: WorldPersistence,
    private readonly compute?: WorldCompute, interactionRandom: () => number = Math.random,
    /** 抽符文候选与暴击各自独立，不能复用掉落随机序列，否则掉落测试的固定序列会变。 */
    affixRandom: () => number = Math.random,
    private readonly critRandom: () => number = Math.random,
    private readonly wallClock: () => number = () => performance.timeOrigin + performance.now(),
    /** 职业散件与军装碎甲使用独立于通用掉落的随机源，实服与预览由 withRandomDrops 启用。 */
    private readonly setRandom: () => number = () => 1,
    /** 铁匠强化独立随机源；失败重试沿用已算好的结果，不重新抽取。 */
    private readonly enhanceRandom: () => number = Math.random,
    /** 法师武器掉落独立随机源；没有在线法师参与时不消耗。 */
    private readonly mageRandom: () => number = Math.random,
    private readonly duplicateRandom: () => number = Math.random,
    /** 军用钢锭独立判定，实服与预览由 withRandomDrops 启用。 */
    private readonly steelRandom: () => number = () => 1,
    /** 命中独立抽取。实服与预览启用随机，单测可指定命中或落空，不干扰掉落与暴击。 */
    private readonly accuracyRandom: () => number = () => 0,
    private readonly runeRandom: () => number = () => 1,
    private readonly wolfRandom: () => number = () => 1) {
    this.map = map;
    this.dragon = new DragonChallenge(dragonWorldKey(map.seed));
    this.lootRandom = lootRandom;
    this.villages = villagePositions(map.size);
    this.merchants = this.villages.map(({ faction }) => merchantPosition(map.size, faction));
    this.warehouses = this.villages.map(({ faction }) => warehousePosition(map.size, faction));
    this.questSites = patrolSites(map);
    this.patrolPoints = Object.entries(this.questSites) as [PatrolSiteId, Point][];
    this.storySites = map.sites?.story ?? placeStorySites(map);
    this.pathfinder = new Pathfinder(map);
    this.monsterPathfinder = new Pathfinder(withSafeZonesBlocked(map, this.villages));
    this.aoi = new AoiGrid(map.size, AOI_CELL_SIZE);
    this.monsterHomes = new AoiGrid(map.size, AOI_CELL_SIZE);
    this.parties = new Parties({
      player: id => this.players.get(id),
      playerByCharacter: characterId => this.characters.get(characterId),
      players: () => this.players.values(),
    });
    this.platforms = new Platforms({
      now: () => this.wallClock(),
      playerByCharacter: characterId => this.characters.get(characterId),
      onlinePlayers: () => [...this.players.values()],
      commitInventory: p => this.commitInventory(p),
      sameParty: (a, b) => this.parties.sameParty(a, b),
      inSafeZone: (x, z) => this.inSafeZone(x, z),
      persist: snapshot => this.persistence?.platform?.(snapshot),
      spawnAllianceBoss: (allianceId, bossHp) => this.spawnAllianceBoss(allianceId, bossHp),
      despawnAllianceBoss: allianceId => this.despawnAllianceBoss(allianceId),
    });
    this.chat = new WorldChat(this.players, this.aoi, characterId => {
      const party = this.parties.partyOf(characterId);
      return party ? { id: party.id, members: this.parties.members(characterId) } : null;
    });
    this.duels = new Duels({
      player: id => this.players.get(id),
      sameParty: (a, b) => this.parties.sameParty(a.characterId, b.characterId) || this.platforms.sameAlliance(a.characterId, b.characterId),
      safe: p => this.inSafeZone(p.x, p.z),
      visible: (a, b) => this.pathfinder.lineOfSight(a.x, a.z, b.x, b.z),
      start: (p, other) => {
        this.stopPlayer(p); this.interactions.cancel(p); this.relics.cancel(p);
        this.view.pinPlayer(p, other);
      },
      finish: (p, other, now) => {
        if (p.targetId === other.id) this.stopPlayer(p);
        this.broadcastEffects(p, now);
        this.checkpoint(p);
      },
    });
    this.view = new VisibilityManager(this.aoi, this.players, this.entities, this.duels, this.profile);
    this.messages = new MessageDispatcher(this.players, this.view, this.profile);
    const clock = () => this.clock;
    this.replication = new ReplicationService(this.players, this.entities, this.view, clock, this.profile);
    this.publisher = new SnapshotPublisher(this.players, this.monsters, this.view, this.replication,
      clock, this.phases.syncCollect, this.compute);
    this.military = new MilitaryService({
      find: id => this.characters.get(id),
      players: () => this.players.values(),
      badge: (p, badge) => this.messages.broadcastNear(p.id, { t: 'militaryBadge', id: p.id, badge }),
      notice: (faction, text) => {
        const msg = this.chat.systemNotice(text);
        for (const p of this.players.values()) if (p.faction === faction && p.disconnectedUntil === null) p.conn.send(msg);
      },
      save: (result, done) => this.persistence?.results ? this.persistence.results(result, done) : done(),
      nearMentor: p => !!p.faction && this.nearQuestPoint(p, mentorPosition(this.map.size, p.faction)),
      supply: (p, bag, rank, military) => {
        p.bag = bag;
        this.transferLoot(p, { kind: 'inventory', military }, this.clock, () => {
          for (const [item, count] of militarySupplyItems(rank)) this.growth.produced(p, 'military', item, count);
        });
      },
    }, this.wallClock);
    this.relics = new RelicTransport(map, {
      character: id => this.characters.get(id),
      near: (p, at) => this.nearQuestPoint(p, at),
      broadcast: msg => this.messages.broadcastAll(msg),
      notice: text => this.messages.broadcastAll(this.chat.systemNotice(text)),
      carrier: (p, until) => this.messages.broadcastNear(p.id, { t: 'relicCarrier', id: p.id, until }),
      guard: point => this.spawnRelicGuard(point),
      escorts: (p, now) => this.parties.members(p.characterId).filter(m => m !== p && m.faction === p.faction &&
        !m.dead && m.disconnectedUntil === null && Math.hypot(m.x - p.x, m.z - p.z) <= 25 &&
        (now === undefined || this.parties.shareReady(p.characterId, m.characterId, now))),
      save: (change, p, reward, confirm, escorts) => {
        const at = this.wallClock();
        const military = p && reward ? [...this.military.ledger.reserve(p, 'delivery', at),
          ...escorts.flatMap(m => this.military.ledger.reserve(m, 'escort', at))] : [];
        if (p) this.transferLoot(p, { kind: 'relic', change, ...(reward && { assets: p.assets, military }) }, this.clock, () => {
          if (reward) {
            this.growth.gold(p, 'relic', RELIC.gold);
            this.publishMerit(p);
            // 远征进度在交付确认之后才记，和功勋一起发布。
            if (this.creditWeekly(p, 'expedition')) p.questUpdatePending = true;
          }
          confirm();
        });
        else if (this.persistence?.relic) this.persistence.relic(change, confirm);
        else confirm();
      },
    });
    this.dropGrid = new DropGrid(map.size, DROP_CELL_SIZE);
    const host: AiHost = {
      pathfinder: this.monsterPathfinder,
      playersNear: (m) => this.playersNear(m),
      findPlayer: (id) => this.players.get(id),
      inSafeZone: (x, z) => this.inSafeZone(x, z),
      canRespawn: (m, point) => this.canRespawnMonster(m, point),
      dealDamage: (attacker, target, amount, now, fx) => this.dealDamage(attacker, target, amount, now, undefined, fx ?? {}),
      healed: (m, amount) => this.messages.broadcastNear(m.id, { t: 'heal', id: m.id, amount }),
      // 黏糊和孢子复用寒霜减速，同时广播状态让受击者和其他玩家看到减速图标。
      slowed: (p, until, now) => {
        if (until <= (p.frostUntil ?? 0)) return;
        p.frostUntil = until;
        this.broadcastEffects(p, now);
      },
      // 范围出手：孢子云、横扫和裂地打到落点周围的玩家，安全区里和墙后的不受伤。
      areaDamage: (m, center, radius, damage, now, fx, slowMs) => {
        for (const p of this.playersNear(m)) {
          if (p.dead || p.disconnectedUntil !== null || this.inSafeZone(p.x, p.z)) continue;
          if (Math.hypot(p.x - center.x, p.z - center.z) > radius) continue;
          if (!this.monsterPathfinder.lineOfSight(center.x, center.z, p.x, p.z)) continue;
          const dealt = this.dealDamage(m, p, damage, now, undefined, fx ?? {});
          if (typeof dealt === 'number' && dealt > 0 && slowMs > 0) {
            if (now + slowMs > (p.frostUntil ?? 0)) {
              p.frostUntil = now + slowMs;
              this.broadcastEffects(p, now);
            }
          }
        }
      },
      moved: (m) => this.view.afterMove(m),
      hide: (m) => {
        this.removeFromView(m, false);
        m.inWorld = false;
      },
      show: (m) => {
        this.monsterHomes.move(m.id, m.homeX, m.homeZ);
        m.inWorld = true;
        this.view.addToView(m);
      },
      targetChanged: (m, previousId) => this.monsterTargetChanged(m, previousId),
      rareSpawned: (m) => {
        const rare = this.rareById.get(m.id);
        if (!rare) return;
        this.announceSystem(`${rare.meme ? '梗怪' : '稀有精英'}「${rare.name}」在${rare.zone}刷新了。`);
      },
      memeAggroed: (m) => {
        if (m.memeTaunt) this.tellNear(m, m.memeTaunt);
        // 奥利给：开打时给自己打气，只提高这只怪的普攻。
        if (m.meme === 'cheer' && !m.cheered) {
          m.cheered = true;
          m.attackDamage = Math.max(1, Math.round((m.baseDamage ?? m.attackDamage) * MEME_MONSTER_TUNING.cheer.damageMultiplier));
          this.tellNear(m, '「奥利给」给自己打了口气：普攻 +25%。');
        }
      },
      memeFled: (m) => this.tellNear(m, `「${m.name}」血量见底，掉头就跑！`),
      memeStrike: (m, text) => this.memeStrike(m, text),
      memeReroll: (m) => this.dressMemeSlot(m),
    };
    this.ai = new MonsterAi(host, map.seed);
    this.memeRandom = mulberry32(map.seed ^ 0x51ed270b);
    this.interactions = new WorldInteractions({
      seed: map.seed,
      blocked: p => !!this.duels.opponentId(p.id) || this.keyboardSteps.has(p) || this.relics.channeling(p),
      work: (p, object, startedAt = this.clock) => {
        p.work = object ? { objectId: object.id, startedAt, x: object.x, z: object.z, tool: object.mine ? p.publishedPickaxe : 'axe' } : undefined;
        this.messages.broadcastNear(p.id, { t: 'workPose', id: p.id, pose: p.work ?? null });
      },
      worldKey: chestWorldKey(map.seed), objects: map.sites?.objects ?? [],
      reachable: (p, o) => this.pathfinder.lineOfSight(p.x, p.z, o.at.x, o.at.z),
      broadcast: msg => this.messages.broadcastAll(msg),
      notice: text => this.messages.broadcastAll(this.chat.systemNotice(text)),
      rest: (p, facing) => {
        p.restAt = facing ? { x: facing.x, z: facing.z } : undefined;
        this.messages.broadcastNear(p.id, { t: 'restPose', id: p.id, at: p.restAt ?? null });
      },
      transfer: (p, change, now, done) => {
        if (change.kind === 'chest') for (const stack of change.stacks)
          this.growth.produced(p, 'chest', stack.item, stack.count);
        this.transferLoot(p, change, now, done);
      },
      gather: (p, at) => this.platforms.onGather(p, 1, at),
      drops: (stacks, id, at) => { stacks.forEach((stack, index) => this.restoreLoot({ ...stack, key: lootKey(id, stack.item, index),
        settledAt: at, publicAt: at + stack.exclusiveMs!, expiresAt: at + stack.lifetimeMs! })); },
      chestOpened: (p) => this.chestOpened(p),
    }, interactionRandom, affixRandom);

  }

  get playerCount(): number {
    return this.players.size;
  }

  /** 活着的怪物数。 */
  get monsterCount(): number {
    let alive = 0;
    for (const m of this.monsters) if (!m.dead) alive++;
    return alive;
  }

  /** 累计的怪物寻路次数。 */
  get monsterPathfinds(): number {
    return this.ai.pathfinds;
  }

  /** 现在地上的物品堆数。 */
  get dropCount(): number {
    return this.drops.size + this.persistentDrops.size;
  }

  getPlayer(id: number): PlayerState | undefined {
    const p = this.players.get(id);
    return p
      ? {
          name: p.name, mana: p.mana, ...(p.classId === 'archer' && { focus: p.focus }),
          assets: { ...p.assets, bank: copyBag(p.assets.bank) },
          x: p.x,
          z: p.z,
          moving: p.moving,
          hp: p.hp,
          dead: p.dead,
          items: bagTotals(p.bag),
          slots: cloneSlots(p.bag.slots),
          equipment: { ...p.equipment },
          equipmentAffixes: { ...p.equipmentAffixes },
          equipmentEnhance: { ...p.equipmentEnhance }, weaponGem: p.socket.gem, pickaxe: p.pickaxe,
          runes: { ...p.runes },
          weapon: p.equipment.mainHand ?? null,
          xp: p.xp,
          quests: readQuestState(p.quests, p.level),
        }
      : undefined;
  }

  getMonster(id: number): MonsterState | undefined {
    const m = this.monstersById.get(id);
    return m ? {
      x: m.x, z: m.z, moving: m.moving, hp: m.hp, maxHp: m.maxHp, dead: m.dead, ai: m.ai,
      homeX: m.homeX, homeZ: m.homeZ, respawnAt: m.respawnAt, habitatId: m.habitat?.id ?? null,
      monsterKind: m.monsterKind, level: m.level, inWorld: m.inWorld,
    } : undefined;
  }

  /**
   * (x, z) 是否在出生点周围的安全区里。
   * 按格子算，供怪物寻路、PvE 和单挑使用；阵营 PvP 另按双方身份判断庇护。
   */
  inSafeZone(x: number, z: number): boolean {
    return Boolean(villageAt(this.villages, x, z));
  }

  /** 造型只在己方新手村、活着且站定时修改；位置和移动仍完全由普通 moveTo 驱动。 */
  changeAppearance(id: number, appearance: Appearance, now: number): boolean {
    const p = this.players.get(id);
    const home = p && villageAt(this.villages, p.x, p.z);
    if (!p || p.dead || p.moving || p.path || p.pendingTarget || home?.faction !== p.faction ||
      !appearanceAvailable(appearance)) {
      p?.conn.send({ t: 'appearanceError', reason: 'unavailable' });
      return false;
    }
    // 旧标签页没有肤色控件，修改发型时不能把新客户端保存的肤色抹掉。
    if (appearance.skinTone === undefined && p.appearance?.skinTone !== undefined) {
      appearance = { ...appearance, skinTone: p.appearance.skinTone };
    }
    if (sameAppearance(p.appearance, appearance)) {
      p.conn.send({ t: 'appearance', id: p.id, appearance: { ...appearance } });
      return true;
    }
    if (now < p.nextAppearanceAt) {
      p.conn.send({ t: 'appearanceError', reason: 'cooldown', retryMs: Math.ceil(p.nextAppearanceAt - now) });
      return false;
    }
    p.appearance = { ...appearance };
    p.nextAppearanceAt = now + APPEARANCE_CHANGE_COOLDOWN_MS;
    this.messages.broadcastNear(p.id, { t: 'appearance', id: p.id, appearance: { ...appearance } });
    this.persistence?.appearance?.(p.characterId, appearance);
    return true;
  }

  /**
   * 玩家进入世界。spawn、hp、items、weapon 是存档里的位置、血量、背包和手里的武器；
   * 不传时在出生点附近随机一个位置、满血、空背包、空手。
   */
  join(
    name: string,
    conn: Connection,
    now: number,
    spawn?: Point,
    hp?: number,
    items?: Inventory,
    weapon?: ItemId | null,
    profile?: PlayerProfile,
  ): number {
    const id = this.nextId++;
    const pos = spawn ? this.restoreWalkableSpawn(spawn) ?? this.randomSpawn(profile?.faction)
      : this.randomSpawn(profile?.faction);
    const xp = profile?.xp ?? 0;
    const level = levelForXp(xp);
    const classId = profile?.classId ?? 'adventurer';
    const talentStrict = profile?.talents !== undefined;
    const talents: TalentState = talentStrict
      ? { spec: profile.talents!.spec, investment: { ...profile.talents!.investment }, revision: profile.talents!.revision }
      : { ...EMPTY_TALENT_STATE, investment: {} };
    const armorBonus = talentEffects(classId, talents).armorPct;
    const attributes = profile?.attributes
      ? { ...profile.attributes }
      : { ...sumAttributes(autoAttributesForLevel(classId, level), talentEffects(classId, talents).attributes), revision: talents.revision };
    const equipment = readEquipment(profile?.equipment, weapon);
    const gem = weaponGem(equipment.mainHand, profile?.weaponGem);
    const pickaxe = profile?.pickaxe ?? 'bronze';
    const equipmentPoints = equipmentAttributes(classId, attributes, equipment, gem);
    const activePoints = sumAttributes(attributes, equipmentPoints);
    const maxHp = playerMaxHp(level, classId, activePoints);
    const quests = readQuestState(profile?.quests, level);
    const characterId = profile?.characterId ?? id;
    const previous = this.skillHistory.get(characterId);
    const cooldowns = previous && previous.expiresAt > now ? previous : undefined;
    if (previous) this.skillHistory.delete(characterId);
    const repairedBoard = refreshContractBoard(quests, characterId);
    refreshWeeklyBoard(quests.weekly, characterId, level);
    const equipmentAffixes = readAffixMap(profile?.equipmentAffixes, equipment);
    const equipmentEnhance = readEnhanceMap(profile?.equipmentEnhance, equipment);
    const player: Player = {
      kind: 'player',
      id,
      name: sanitizeName(name, `玩家${id}`),
      conn,
      characterId,
      faction: profile?.faction,
      appearance: profile?.appearance,
      nextAppearanceAt: now,
      disconnectedUntil: null,
      // 先固定高频可选字段的布局，避免首次移动、战斗、拾取的顺序让玩家对象产生不同形状。
      sampledViewSize: 0, viewReset: undefined, pendingEntries: undefined, pendingSnapshot: undefined,
      keyboardAt: undefined, keyboardSettledThrough: now, keyboardRemainingMs: undefined, jumpLandedAt: undefined,
      jumpMoveTarget: undefined, targetSeq: undefined, motion: undefined, combatStanceUntil: undefined,
      brokenArmorUntil: undefined, frostUntil: undefined, armorBreakUntil: undefined, repelUntil: undefined,
      lootPendingSince: undefined, warehouseChange: undefined, discarded: undefined, military: undefined,
      rationsUntil: undefined, nextRationAt: undefined, fireResistUntil: undefined, restAt: undefined,
      partyId: undefined, mageCast: undefined, spellLifestealBudget: undefined, work: undefined,
      villageRest: undefined, relicId: undefined, relicUntil: undefined, stunnedUntil: undefined,
      mount: quests.meta.mount && mountOwned(quests.meta) ? quests.meta.mount : undefined,
      dodgeUntil: undefined, trialId: undefined, runeOffer: undefined, scavengerPicks: undefined, awaitingWarehouse: undefined,
      lastPvpAt: -Infinity,
      lastAttacker: 0, attackedAt: -Infinity, lastInputAt: now, enteredWorldAt: now,
      visiblePlayers: new Set(), observers: new Set(), viewRevision: 0, sentViewRevision: -1, monstersChanged: false,
      lastFrame: 0, nextKeyframe: 0,
      moveSeq: 0, requestedAt: now, publishedEquipment: { ...equipment }, publishedAffixes: { ...equipmentAffixes },
      publishedEnhance: { ...equipmentEnhance }, socket: { gem }, publishedGem: gem,
      pickaxe, publishedPickaxe: pickaxe,
      mines: new Map(profile?.mines?.map(node => [node.id, { ...node }])),

      xp,
      level,
      publishedLevel: level,
      quests,
      classId, attributes, equipmentPoints, activePoints,
      talents, talentStrict,
      learnedSkills: new Set(learnedSkills(classId, talents)),
      profession: {
        pursuitReady: cooldowns?.pursuitReady,
        survivalReady: cooldowns?.survivalReady,
      }, focus: readFocus(profile?.focus),
      mana: profile?.mana === undefined ? maxMana(classId, level, activePoints) : readMana(profile.mana, classId, level, activePoints),
      nextManaRegenAt: now + 1000, spellReadyAt: 0, shieldUntil: 0, shieldAmount: 0,
      skillCooldowns: { ...cooldowns?.active },
      chargedStrikeUntil: 0,
      guardUntil: 0,
      battleFuryUntil: 0,
      battleShoutUntil: 0,
      blockUntil: 0,
      counterReadyUntil: 0,
      counterEmpoweredUntil: 0,
      questUpdatePending: false,
      questCheckpointPending: false,
      lootWrites: 0,
      dragonClaims: new Set(),
      nextDiscardAt: now,
      diedInPvp: false,
      x: pos.x,
      z: pos.z,
      path: null,
      pathIndex: 0,
      maxHp,
      hp: hp === undefined ? maxHp : Math.min(maxHp, Math.max(1, Math.round(hp))),
      moving: false,
      dead: false,
      targetId: 0,
      nextAttackAt: 0,
      manualAttack: false,
      manualAttackUntil: 0,
      attackDirection: { x: 0, z: 1 },
      firearm: { rounds: 0, reloadUntil: null, charge: 0, chargeUntil: null },
      firearmBlockedUntil: 0,
      staffStillSince: now,
      respawnAt: 0,
      pendingTarget: null,
      pathJobSeq: null,
      queued: false,
      lastPathAt: -Infinity,
      // 重新登录不能跳过绷带、休息等操作的脱战等待。
      lastCombatAt: now,
      assets: profile?.assets ? { ...profile.assets, bank: copyBag(profile.assets.bank) } : newVillageAssets(),
      publishedHonor: honorTitle(profile?.assets?.earned ?? 0),
      publishedMerit: { balance: profile?.assets?.merit ?? 0, earned: profile?.assets?.earned ?? 0 },
      bag: readBag(items, profile?.slots),
      runes: readRunePouch(profile?.runes),
      equipment,
      equipmentAffixes,
      equipmentEnhance,
      setRuntime: {
        breakerSpreadReadyAt: 0, oathShield: 0, oathShieldUntil: 0, nextOathShieldAt: now,
        lastStandUntil: 0, lastStandReadyAt: 0, dragonBloodUntil: 0, dragonBloodReadyAt: 0,
        moonReviveReadyAt: 0, sundrakeUntil: 0, sundrakeReadyAt: 0,
      },
      stats: combatStats(equipment, equipmentAffixes, equipmentEnhance, classId, level, armorBonus),
      // 药水也一样，刚上线先走一轮冷却，不能靠重新登录连着喝。
      nextPotionAt: now + POTION_COOLDOWN_MS,
    };
    this.players.set(id, player);
    this.characters.set(characterId, player);
    this.chat.add(player);
    this.entities.set(id, player);
    if (profile?.respawning) this.military.respawn(player, now);
    this.sendWelcome(player, now);
    this.platforms.playerJoined(player);
    this.view.addToView(player);
    this.parties.online(player, now);
    this.grantPendingDragonRewards(player, now);
    this.sendSetState(player, now);
    if (repairedBoard) this.checkpoint(player);
    if (spawn && (spawn.x !== pos.x || spawn.z !== pos.z))
      this.persistence?.save(characterId, this.getSaveState(id)!);
    return id;
  }

  disconnect(id: number, now = this.clock): void {
    const p = this.players.get(id);
    if (!p) return;
    this.duels.interrupt(id, 'disconnected', now);
    this.cancelReload(p);
    p.firearm.charge = 0;
    p.firearm.chargeUntil = null;
    this.interactions.cancel(p);
    this.relics.cancel(p);
    this.parties.offline(p, now);
    p.pendingSnapshot = undefined;
    p.conn = DISCONNECTED;
    this.cancelTechnique(p, now);
    p.disconnectedUntil = p.dead ? p.respawnAt : p.lastPvpAt + PVP_DISCONNECT_MS;
    if (this.relics.hasOrAcquiring(p)) p.disconnectedUntil = Math.max(p.disconnectedUntil, now + PVP_DISCONNECT_MS);
    this.stopPlayer(p);
    this.forgetThreat(p.id);
  }

  canLeave(id: number, now: number): boolean {
    const p = this.players.get(id);
    if (p && p.disconnectedUntil !== null && now >= p.disconnectedUntil && this.relics.hasOrAcquiring(p)) {
      this.relics.lose(p);
      return false;
    }
    return !p || (p.disconnectedUntil !== null && now >= p.disconnectedUntil && p.lootWrites === 0 && !p.motion);
  }

  reconnect(id: number, conn: Connection, now: number): void {
    const p = this.players.get(id);
    if (!p) return;
    this.duels.interrupt(id, 'disconnected', now);
    // 顶号会直接替换连接，可能没有经过 disconnect。
    this.interactions.endVillageRest(p);
    this.cancelTechnique(p, now);
    this.cancelReload(p);
    p.firearm.charge = 0;
    p.firearm.chargeUntil = null;
    // 连接能在两次 tick 之间恢复，超时后的重连也必须兑现已经到期的落地规则。
    if (p.disconnectedUntil !== null && now >= p.disconnectedUntil) this.relics.lose(p);
    else this.relics.cancel(p);
    p.conn = conn;
    p.nextManaRegenAt = now + 1000;
    p.disconnectedUntil = null;
    this.parties.online(p, now);
    p.viewReset ??= 'reconnect';
    p.viewRevision++;
    p.pendingSnapshot = undefined;
    p.lastFrame = 0;
    this.stopPlayer(p);
    p.keyboardSettledThrough = Math.max(p.keyboardSettledThrough, now);
    // 新客户端的目标序号从 0 开始，旧连接的受击提示不能延续到新会话。
    p.targetSeq = undefined;
    this.sendWelcome(p, now);
    this.platforms.playerJoined(p);
    this.sendSetState(p, now);
    const cell = this.aoi.cellOf(id);
    if (cell !== undefined) {
      const entities: EntityInfo[] = [];
      for (const near of this.aoi.neighbors(cell)) {
        for (const otherId of this.aoi.idsIn(near)) {
          const entity = this.entities.get(otherId);
          if (entity && this.view.canSee(p, entity) && (entity.kind !== 'player' || entity === p || p.visiblePlayers.has(otherId))) entities.push(info(entity, p));
        }
      }
      conn.send({ t: 'enter', entities });
    }
    this.grantPendingDragonRewards(p, now);
  }

  private stopPlayer(p: Player, reason: 'reset' | 'motion' | 'input' = 'reset'): void {
    this.cancelCast(p.id, this.clock);
    p.moveSeq++;
    p.jumpMoveTarget = undefined;
    p.jumpLandedAt = undefined;
    p.keyboardAt = undefined;
    p.keyboardRemainingMs = undefined;
    if (reason !== 'input') {
      this.keyboardSteps.delete(p);
      p.keyboardSettledThrough = Math.max(p.keyboardSettledThrough, this.clock);
    }
    p.pendingTarget = null;
    p.pathJobSeq = null;
    p.path = null;
    p.moving = false;
    p.staffStillSince = this.clock;
    if (reason === 'reset') this.setPlayerTarget(p, 0);
  }

  private setPlayerTarget(p: Player, targetId: number): void {
    if (targetId === 0) { p.manualAttack = false; p.manualAttackUntil = 0; }
    if (p.targetId === targetId) return;
    this.cancelCast(p.id, this.clock);
    p.manualAttackUntil = 0;
    p.targetId = targetId;
    this.messages.broadcastNear(p.id, { t: 'combatTarget', id: p.id, targetId });
  }

  requestKeyframe(id: number): void {
    const p = this.players.get(id);
    if (p) { p.lastFrame = 0; p.viewRevision++; p.viewReset ??= 'keyframe'; }
  }

  getVitals(id: number) {
    const p = this.players.get(id);
    if (!p) return;
    let hp = this.duels.savedHp(p), mana = p.mana;
    // 周期存档可能排在换装事务之后。两者都按即将落库的装备截断，不能反过来影响当前战斗。
    if (p.lootWrites && (p.socket.gem !== p.publishedGem || EQUIP_SLOTS.some(slot => p.equipment[slot] !== p.publishedEquipment[slot]))) {
      const points = sumAttributes(p.attributes, equipmentAttributes(p.classId, p.attributes, p.equipment, p.socket.gem));
      hp = Math.min(hp, playerMaxHp(p.level, p.classId, points));
      mana = Math.min(mana, maxMana(p.classId, p.level, points));
    }
    return { x: p.x, z: p.z, hp, mana, ...(p.classId === 'archer' && { focus: p.focus }) };
  }

  /** 存档与实时战斗状态分开，临时切磋伤势不能随物品事务或离线保存落库。 */
  getSaveState(id: number): PlayerState | undefined {
    const state = this.getPlayer(id);
    return state && Object.assign(state, this.getVitals(id));
  }

  duel(id: number, request: DuelRequest, now = this.clock): void {
    const p = this.players.get(id);
    if (p) this.duels.request(p, request, now);
  }

  /** 队伍邀请、招募板与掉落分配模式入口。 */
  party(id: number, request: Extract<ClientMsg, { t: 'partySync' | 'partyCreate' | 'partyInvite' | 'partyReply' | 'partyLeave' | 'partyKick' | 'partyTransfer' | 'partyRecruitCreate' | 'partyRecruitCancel' | 'partyRecruitApply' | 'partyRecruitJoin' | 'partyRecruitDecide' | 'lootMode' }>, now = this.clock): void {
    const p = this.players.get(id);
    if (p) this.parties.request(p, request, now);
  }

  /** 旧档和原实体重连共用校验。只处理套装，保留散件原有位置和旧档等级豁免。 */
  private checkWornSets(p: Player, now: number): boolean {
    const rank = p.faction ? this.military.ledger.status(p.characterId, this.wallClock()).rank : undefined;
    const returnedGear: BagStack[] = [];
    let removed = 0;
    for (const slot of EQUIP_SLOTS) {
      const item = p.equipment[slot];
      if (!item || !ITEMS[item].set || canEquip(p.classId, p.publishedLevel, item, rank)) continue;
      removed++;
      if (!unequipToBag(p.bag, p.equipment, p.equipmentAffixes, slot, item, p.equipmentEnhance)) {
        returnedGear.push({ item, count: 1, affixes: p.equipmentAffixes[slot], enhance: p.equipmentEnhance[slot] });
        delete p.equipment[slot];
        delete p.equipmentAffixes[slot];
        delete p.equipmentEnhance[slot];
      }
      // 进入视野前排除无效部位，不发布其他尚未确认的变动。
      const published = { ...p.publishedEquipment };
      delete published[slot];
      p.publishedEquipment = published;
      delete p.publishedEnhance[slot];
      delete p.publishedAffixes[slot];
    }
    if (!removed) return false;
    p.stats = combatStats(p.publishedEquipment, p.publishedAffixes, p.publishedEnhance, p.classId, p.publishedLevel, talentEffects(p.classId, p.talents).armorPct);
    this.refreshAttributes(p);
    this.syncSetRuntime(p, now);
    if (this.aoi.cellOf(p.id) !== undefined)
      this.messages.broadcastNear(p.id, { t: 'equipment', id: p.id, equipment: p.publishedEquipment, equipmentEnhance: p.publishedEnhance });
    // 退回和卸下写入同一幂等事务。待领区在下次有空间登录时自动补发。
    this.transferLoot(p, { kind: 'inventory', returnedGear }, now, () => {
      p.conn.send({ t: 'villageHint', text: '已卸下 ' + removed + ' 件不满足穿戴条件的套装。' +
        (returnedGear.length ? returnedGear.length + ' 件暂存待领区，腾出行囊后重新登录领取。' : '已退回行囊。') });
    });
    return true;
  }

  private sendWelcome(p: Player, now: number): void {
    p.conn.send({ t: 'welcome', selfId: p.id, seed: this.map.seed, mapVersion: MAP_LAYOUT_VERSION,
      protocolVersion: GAME_PROTOCOL_VERSION, serverTime: now, dayPhaseMs: valleyPhase(this.wallClock()),
      monsterSpawns: this.spawnHints,
      ...(p.conn.chatVersion ? { chatVersion: p.conn.chatVersion } : {}) });
    if (!this.checkWornSets(p, now)) this.sendInventory(p);
    this.sendFirearmState(p);
    this.sendMana(p);
    this.sendProgression(p);
    this.sendAttributes(p);
    this.sendTalents(p);
    this.sendQuests(p);
    this.sendSkillState(p, now);
    this.interactions.welcome(p);
    this.relics.welcome(p);
    p.conn.send({ t: 'merit', ...p.publishedMerit });
    this.military.publish(p);
    if (this.boss) p.conn.send({ t: 'bossStatus', status: this.dragon.status });
  }

  leave(id: number): void {
    const player = this.players.get(id);
    if (!player) return;
    this.keyboardSteps.delete(player);
    this.duels.interrupt(id, 'disconnected', this.clock);
    this.parties.offline(player, this.clock);
    this.platforms.leave(player.characterId);
    this.dragon.leave(player.characterId, onDragonChapter(player), player);
    this.characters.delete(player.characterId);
    this.interactions.cancel(player);
    this.relics.lose(player);
    this.removeFromView(player, false);
    this.forgetThreat(player.id);
    const { pursuitReady, survivalReady } = player.profession;
    const expiresAt = Math.max(pursuitReady ?? 0, survivalReady ?? 0, ...Object.values(player.skillCooldowns));
    if (expiresAt > this.clock) this.skillHistory.set(player.characterId, {
      expiresAt, active: { ...player.skillCooldowns }, survivalReady, pursuitReady,
    });
    this.players.delete(id);
    this.chat.remove(player);
    this.entities.delete(id);
  }

  /**
   * 玩家请求移动到 (x, z)。校验通过后排队等待寻路，返回是否接受。
   * 寻路放到 tick 里做，并且每个 tick 有次数上限，避免很多人同时点击时卡住整个世界。
   */
  moveTo(id: number, x: number, z: number, now = this.clock, directional = false): boolean {
    const p = this.players.get(id);
    if (!p || p.dead || p.disconnectedUntil !== null || (p.motion && p.motion.skill !== 'jump')) return false;
    const from = p.motion?.to ?? p;
    if (!isValidMoveTarget(this.map, from.x, from.z, x, z)) {
      this.stats.rejectedMoves++;
      return false;
    }
    if (directional) this.closeKeyboardSegment(p, now);
    else {
      this.keyboardSteps.delete(p);
      p.keyboardSettledThrough = Math.max(p.keyboardSettledThrough, now);
    }
    // 网关收包和世界步进可交错。保留未结算的轻点，不能把开始时刻一律推到当前模拟步。
    const keyboardAt = directional ? Math.max(now, p.keyboardSettledThrough) : undefined;
    if (p.motion) {
      p.jumpMoveTarget = { x, z, keyboardAt };
      return true;
    }
    p.keyboardAt = keyboardAt;
    this.cancelCast(p.id, now);
    this.interactions.cancel(p);
    this.relics.cancel(p);
    p.staffStillSince = now;
    p.jumpLandedAt = undefined;
    p.pendingTarget = { x, z };
    p.moveSeq++;
    p.pathJobSeq = null;
    p.requestedAt = now;
    if (!p.queued) {
      p.queued = true;
      this.pathQueue.push(p);
    }
    return true;
  }

  /**
   * 玩家选择攻击目标，targetId 为 0 表示取消。目标必须是活着的怪物或可交战的敌方玩家。
   * 这里只记下目标；能不能打到（距离、视线和冷却）在 tick 里判定。
   */
  setTarget(id: number, targetId: number, seq?: number, stopMove = false, manual = false, now = this.clock): boolean {
    const p = this.players.get(id);
    if (!p || p.dead) return false;
    // 指令按发送顺序到达。点选时要求停步，即使已落地或寻路仍在后台也应撤销。
    if (stopMove) {
      this.closeKeyboardSegment(p, now, seq);
      if (p.motion) p.jumpMoveTarget = undefined;
      else this.stopPlayer(p, 'input');
    }
    p.targetSeq = seq;
    if (targetId === 0) {
      this.setPlayerTarget(p, 0);
      return true;
    }
    if (!this.attackTarget(p, targetId)) {
      this.rejectTarget(p, targetId);
      return false;
    }
    // WASD 停步会重发原目标。锁定本身只中断主动交互，不重置本村休息计时。
    this.interactions.cancelAction(p);
    this.relics.cancel(p);
    this.setPlayerTarget(p, targetId);
    if (p.manualAttack !== manual) p.manualAttackUntil = 0;
    p.manualAttack = manual;
    const target = this.players.get(targetId);
    if (target) this.view.pinPlayer(p, target);
    return true;
  }

  /** 鼠标按下只提交出手意图；是否空挥、伤害、冷却和弹药都由服务器判定。 */
  attackInput(id: number, pressed: boolean, now: number, direction?: Point): void {
    const p = this.players.get(id);
    if (!p) return;
    if (!pressed) { p.manualAttackUntil = 0; return; }
    if (p.dead || p.disconnectedUntil !== null) return;
    if (p.manualAttackUntil <= now) this.cancelCast(p.id, now);
    if (direction) p.attackDirection = direction;
    if (p.targetId && !p.manualAttack) {
      // 右键选中的目标仍自动攻击；左键只尝试提前出手一次，不改变持续攻击状态。
      this.interactions.cancelAction(p);
      this.relics.cancel(p);
      this.playerAttack(p, now);
      return;
    }
    const wasHeld = p.manualAttackUntil > now;
    p.manualAttackUntil = now + MANUAL_ATTACK_TIMEOUT_MS;
    if (wasHeld) return;
    this.interactions.cancelAction(p);
    this.relics.cancel(p);
    if (p.targetId) this.playerAttack(p, now);
    else this.playerMissAttack(p, now);
  }

  private rejectTarget(p: Player, id: number, reason?: 'evading'): void {
    this.setPlayerTarget(p, 0);
    if (p.targetSeq !== undefined) p.conn.send({ t: 'targetCleared', id, seq: p.targetSeq, ...(reason ? { reason } : {}) });
  }

  interact(id: number, objectId: string, now: number): boolean {
    const p = this.players.get(id);
    if (p?.motion) return false;
    const started = !!p && this.interactions.start(p, objectId, now);
    if (p && started) { this.cancelCast(p.id, now); this.relics.cancel(p); this.cancelReload(p); }
    return started;
  }
  private acceptTeleport(p: Player, requestId: number): boolean {
    if (!Number.isSafeInteger(requestId) || requestId <= (this.teleportRequests.get(p.conn) ?? 0)) return false;
    this.teleportRequests.set(p.conn, requestId);
    return true;
  }

  /**
   * 传送阵是服务端权威操作：确认目的地与费用后扣金币和符石，再移动角色。
   * 先扣费再移动，断线或迟到请求都不会免费送达；失败只回原因，客户端须重新确认。
   */
  teleport(id: number, to: string, requestId: number, now: number): boolean {
    const p = this.players.get(id);
    if (!p || !this.acceptTeleport(p, requestId)) return false;
    const conn = p.conn;
    const reject = (reason: TeleportError) => { conn.send({ t: 'teleportError', reason, requestId }); return false; };
    if (p.dead || p.disconnectedUntil !== null) return reject('dead');
    if (p.lootWrites) return reject('busy');
    if (p.motion || p.mageCast || p.profession.sequence || this.interactions.busy(id) ||
        this.relics.channeling(p) || this.keyboardSteps.has(p) || p.path || p.pathJobSeq !== null ||
        p.pendingTarget || p.firearm.reloadUntil !== null || this.duels.opponentId(id)) return reject('busy');
    if (p.teleportReadyAt !== undefined && now < p.teleportReadyAt) return reject('cooldown');
    if (now - p.lastCombatAt < REGEN_DELAY_MS) return reject('combat');
    const source = portals(this.map).find(o => Math.hypot(o.at.x - p.x, o.at.z - p.z) <= INTERACTION_RANGE);
    if (!source) return reject('distance');
    const dest = portalById(this.map, to);
    if (!dest) return reject('invalid');
    if (dest.id === source.id) return reject('same');
    const cost = teleportCost(this.map, source.at, dest.at, p.quests);
    if (p.bag.gold < cost.gold) return reject('gold');
    if ((bagTotals(p.bag)[TELEPORT_ITEM] ?? 0) < TELEPORT_SIGIL_COST) return reject('item');
    if (!takeFromBag(p.bag, 'gold', cost.gold) || !takeFromBag(p.bag, TELEPORT_ITEM, TELEPORT_SIGIL_COST))
      return reject('item');
    this.stopPlayer(p);
    this.interactions.cancel(p);
    this.relics.cancel(p);
    this.cancelReload(p);
    this.forgetThreat(p.id);
    this.removeFromView(p, true);
    p.x = dest.at.x;
    p.z = dest.at.z;
    p.teleportReadyAt = now + TELEPORT_COOLDOWN_MS;
    this.view.addToView(p);
    this.commitInventory(p, () => {
      if (p.conn === conn) conn.send({ t: 'teleported', x: p.x, z: p.z, portal: dest.id, requestId });
    });
    return true;
  }
  cancelInteraction(id: number): void { const p = this.players.get(id); if (p) this.interactions.cancel(p); }
  private acceptWorkshop(p: Player, requestId: number): boolean {
    if (!Number.isSafeInteger(requestId) || requestId <= (this.workshopRequests.get(p.conn) ?? 0)) return false;
    this.workshopRequests.set(p.conn, requestId);
    return true;
  }

  campAction(id:number, msg:CampRequest, now:number):boolean {
    const p=this.players.get(id);
    if (!p || !this.acceptWorkshop(p,msg.requestId)) return false;
    return this.interactions.camp(p,msg.id,msg.action,now);
  }

  smith(id: number, msg: SmithRequest, now: number): void {
    const p = this.players.get(id);
    if (!p || !this.acceptWorkshop(p, msg.requestId)) return;
    const conn = p.conn;
    const reply = (ok: boolean, text: string) => {
      if (p.conn === conn) conn.send({ t: 'smithResult', requestId: msg.requestId, ok, text });
    };
    if (this.interactions.forgeProblem(p, msg.id, now) || this.keyboardSteps.has(p) ||
      this.duels.opponentId(id) || this.relics.channeling(p) || p.profession.sequence)
      return reply(false, '请在本村铁匠旁脱战站定，等待上一笔操作完成。');
    if ('item' in msg && !canEquipClass(p.classId, msg.item)) return reply(false, '不能操作其他职业的武器。');
    const result = prepareSmith(p.bag, p.pickaxe, msg);
    if (typeof result === 'string') return reply(false, result);
    p.bag = result.bag;
    p.pickaxe = result.pickaxe;
    this.commitInventory(p, () => {
      if (p.publishedPickaxe !== result.pickaxe) {
        p.publishedPickaxe = result.pickaxe;
        p.conn.send({ t: 'mines', states: [], pickaxe: p.publishedPickaxe });
      }
      reply(true, result.text);
    });
  }

  private enhanceError(p: Player, reason: EnhanceProblem, requestId: number): false {
    p.conn.send({ t: 'enhanceError', reason, requestId });
    return false;
  }

  /** 铁匠强化：整笔在背包副本上结算，落库确认后才发结果；失败最多降 1 级，不破碎。 */
  enhance(id: number, objectId: string, index: number, item: ItemId, target: number, now: number,
    mode: 'gold' | 'ingot', requestId: number, gem?: GemId): boolean {
    const p = this.players.get(id);
    if (!p || !this.acceptWorkshop(p, requestId)) return false;
    const conn = p.conn;
    const reject = (reason: EnhanceProblem) => this.enhanceError(p, reason, requestId);
    if (mode !== 'gold' && mode !== 'ingot') return reject('invalid');
    if (p.bag.slots[index]?.gem !== gem) return reject('item');
    if (this.keyboardSteps.has(p) || this.duels.opponentId(id) || this.relics.channeling(p)) return reject('busy');
    if (p.dead || p.disconnectedUntil !== null) return reject('combat');
    if (p.lootWrites) return reject('busy');
    const problem = this.interactions.forgeProblem(p, objectId, now);
    if (problem) return reject(problem);
    if (!canEquipClass(p.classId, item)) return reject('item');
    const result = prepareEnhance(p.bag, index, item, target, this.enhanceRandom, mode);
    if (typeof result === 'string') return reject(result);
    p.bag = result.bag;
    if (result.success && this.touchFestivalEvent(p, 'enhance')) p.questUpdatePending = true;
    this.growth.gold(p, 'enhance', -result.gold);
    this.cancelCast(p.id, now);
    this.relics.cancel(p);
    this.cancelReload(p);
    this.commitInventory(p, () => p.conn === conn && conn.send({
      t: 'enhanceResult', requestId, ...(result.ingots && { ingots: result.ingots }), index, item, from: result.from, to: result.to,
      success: result.success, downgraded: result.downgraded, gold: result.gold,
    }));
    return true;
  }

  /** 刻符文：付一次材料换三个候选符文；距离、阵营与忙碌校验和打造共用。 */
  runeRoll(id: number, objectId: string, recipe: string, now: number): boolean {
    const p = this.players.get(id);
    const before = p?.bag.gold ?? 0;
    const started = !!p && this.interactions.rollRunes(p, objectId, recipe, now);
    if (p && started) {
      this.growth.gold(p, 'rune', p.bag.gold - before);
      this.cancelCast(p.id, now);
      this.relics.cancel(p);
      this.cancelReload(p);
    }
    return started;
  }

  private runeError(p: Player, reason: RuneErrorReason): false {
    p.conn.send({ t: 'runeError', reason });
    return false;
  }

  /** 三选一：选中的候选存进符文袋，其余作废；落库确认后才通知客户端清空候选。 */
  runeChoose(id: number, offerId: number, pick: number): boolean {
    const p = this.players.get(id);
    if (!p) return false;
    const offer = p.runeOffer;
    const rune = offer?.id === offerId ? offer.candidates[pick] : undefined;
    if (!offer || !rune) return this.runeError(p, 'offer');
    if (p.dead || p.disconnectedUntil !== null) return this.runeError(p, 'dead');
    if (p.lootWrites) return this.runeError(p, 'busy');
    const pouch = addRune(p.runes, rune);
    if (!pouch) return this.runeError(p, 'full');
    p.runeOffer = undefined;
    p.runes = pouch;
    this.commitInventory(p, () => p.conn.send({ t: 'runeOffer', offerId: 0, recipe: offer.recipe, candidates: [] }));
    return true;
  }

  /** 符文要镶到哪件装备上：背包里的某一格，或者已经穿在身上的部位；目标对不上就返回 null。 */
  private runeTarget(p: Player, target: RuneTarget):
    { affixes: readonly Affix[]; apply: (affixes: readonly Affix[]) => void } | null {
    if ('index' in target) {
      const stack = p.bag.slots[target.index];
      if (!stack || stack.item !== target.item || stack.count !== 1) return null;
      return {
        affixes: stack.affixes ?? [],
        apply: (affixes) => {
          if (affixes.length) stack.affixes = affixes;
          else delete stack.affixes;
        },
      };
    }
    if (p.equipment[target.slot] !== target.item) return null;
    return {
      affixes: p.equipmentAffixes[target.slot] ?? [],
      apply: (affixes) => {
        if (affixes.length) p.equipmentAffixes[target.slot] = affixes;
        else delete p.equipmentAffixes[target.slot];
      },
    };
  }

  /** 镶嵌免费、随时可换；结果随已确认的背包与装备一起发布。 */
  runeSocket(id: number, target: RuneTarget, rune: Affix): boolean {
    const p = this.players.get(id);
    if (!p) return false;
    if (p.dead || p.disconnectedUntil !== null) return this.runeError(p, 'dead');
    if (p.lootWrites) return this.runeError(p, 'busy');
    const slot = this.runeTarget(p, target);
    if (!slot) return this.runeError(p, 'invalid');
    const problem = socketProblem(target.item, slot.affixes, rune, p.runes);
    if (problem) return this.runeError(p, problem);
    const next = socketRune(target.item, slot.affixes, rune, p.runes)!;
    slot.apply(next.affixes);
    p.runes = next.pouch;
    this.commitInventory(p);
    return true;
  }

  /** 拆卸同样免费：符文回到符文袋，装备上的词条少一条。 */
  runeUnsocket(id: number, target: RuneTarget, rune: Affix): boolean {
    const p = this.players.get(id);
    if (!p) return false;
    if (p.dead || p.disconnectedUntil !== null) return this.runeError(p, 'dead');
    if (p.lootWrites) return this.runeError(p, 'busy');
    const slot = this.runeTarget(p, target);
    if (!slot) return this.runeError(p, 'invalid');
    const problem = unsocketProblem(target.item, slot.affixes, rune, p.runes);
    if (problem) return this.runeError(p, problem);
    const next = unsocketRune(target.item, slot.affixes, rune, p.runes)!;
    slot.apply(next.affixes);
    p.runes = next.pouch;
    this.commitInventory(p);
    return true;
  }

  private sendFirearmState(p: Player): void {
    p.conn.send({ t: 'firearmState', ...p.firearm });
  }

  private expireSpark(p: Player, now: number): boolean {
    if (!p.firearm.charge || (p.firearm.chargeUntil ?? 0) > now) return false;
    p.firearm.charge = 0;
    p.firearm.chargeUntil = null;
    return true;
  }

  private spendRound(p: Player, now: number): void {
    // 手动攻击可能在两个模拟步之间立刻命中，不得续上刚过期的星火。
    this.expireSpark(p, now);
    p.firearm.rounds--;
    this.stats.pistolShots++;
    this.sendFirearmState(p);
  }

  private cancelReload(p: Player): void {
    if (p.firearm.reloadUntil === null) return;
    p.firearm.reloadUntil = null;
    this.sendFirearmState(p);
    this.messages.broadcastNear(p.id, { t: 'reloadPose', id: p.id, until: null });
  }

  private canHandleFirearm(p: Player, now: number): boolean {
    return p.classId === 'archer' && !p.dead && p.disconnectedUntil === null && isPistol(p.publishedEquipment)
      && !p.motion && !p.mageCast
      && !this.interactions.busy(p.id) && now >= p.firearmBlockedUntil;
  }

  /** 装填只改变本次会话的战斗状态，切枪不能赠送一匣子弹。 */
  reload(id: number, now = this.clock): boolean {
    const p = this.players.get(id);
    const gun = p?.publishedEquipment.mainHand && ITEMS[p.publishedEquipment.mainHand].weapon;
    if (!p || p.lootWrites || !this.canHandleFirearm(p, now) || now < p.nextAttackAt
      || p.firearm.reloadUntil !== null || p.firearm.rounds >= (gun?.magazineSize ?? PISTOL_MAGAZINE_SIZE)) return false;
    this.interactions.endVillageRest(p);
    p.firearm.reloadUntil = now + (gun?.reloadMs ?? PISTOL_RELOAD_MS);
    this.stats.reloadsStarted++;
    this.sendFirearmState(p);
    this.messages.broadcastNear(p.id, { t: 'reloadPose', id: p.id, until: p.firearm.reloadUntil });
    return true;
  }

  private updateFirearm(p: Player, now: number): void {
    if (this.expireSpark(p, now)) this.sendFirearmState(p);
    if (!this.canHandleFirearm(p, now)) { this.cancelReload(p); return; }
    if (p.lootWrites) return;
    if (p.firearm.reloadUntil !== null) {
      if (now < p.firearm.reloadUntil) return;
      const gun = p.publishedEquipment.mainHand && ITEMS[p.publishedEquipment.mainHand].weapon;
      p.firearm.rounds = gun?.magazineSize ?? PISTOL_MAGAZINE_SIZE;
      p.firearm.reloadUntil = null;
      this.stats.reloadsCompleted++;
      this.sendFirearmState(p);
      this.messages.broadcastNear(p.id, { t: 'reloadPose', id: p.id, until: null, completed: true });
    } else if (p.firearm.rounds === 0) this.reload(p.id, now);
  }

  private storyPlayer(id: number, chapter: number): Player | undefined {
    const p = this.players.get(id);
    if (!p || p.dead || p.lootWrites || !p.faction || !STORY_CHAPTERS[chapter] || p.quests.storyChapter !== chapter) {
      this.storyError(p, chapter, 'unavailable'); return;
    }
    if (p.moving || p.path || p.pendingTarget) { this.storyError(p, chapter, 'moving'); return; }
    return p;
  }

  private storyError(p: Player | undefined, chapter: number, reason: StoryErrorReason): false {
    p?.conn.send({ t: 'storyError', chapter, reason });
    return false;
  }

  acceptStory(id: number, chapter: number): boolean {
    const p = this.storyPlayer(id, chapter);
    if (!p) return false;
    if (!storyClue(chapter) || p.quests.storyAccepted) return this.storyError(p, chapter, 'unavailable');
    if (!this.nearQuestPoint(p, mentorPosition(this.map.size, p.faction!))) return this.storyError(p, chapter, 'outOfRange');
    this.interactions.cancel(p); this.cancelReload(p);
    if (chapter === 0 && !p.quests.mageInitiationClaimed) {
      const equipment = STARTING_ITEMS[p.classId];
      if (bagRoom(p.bag, equipment[0]!) < equipment.length) return this.storyError(p, chapter, 'bagFull');
      for (const item of equipment) putInBag(p.bag, item, 1);
      p.quests.mageInitiationClaimed = true; p.quests.storyAccepted = true;
      p.questUpdatePending = true; this.commitInventory(p);
      return true;
    }
    p.quests.storyAccepted = true;
    this.checkpoint(p); this.sendQuests(p);
    return true;
  }

  inspectStory(id: number, chapter: number, siteId: string): boolean {
    const p = this.storyPlayer(id, chapter);
    if (!p) return false;
    const site = this.storySites.find(s => s.id === siteId), clue = storyClue(chapter);
    if (!site || !clue || site.faction !== p.faction || site.clue !== clue.id || !p.quests.storyAccepted || p.quests.storyClues.includes(clue.id))
      return this.storyError(p, chapter, 'notReady');
    if (!this.nearQuestPoint(p, site)) return this.storyError(p, chapter, 'outOfRange');
    this.interactions.cancel(p); this.cancelReload(p);
    p.quests.storyClues.push(clue.id);
    this.checkpoint(p); this.sendQuests(p);
    return true;
  }

  claimStory(id: number, expectedChapter: number): boolean {
    const p = this.storyPlayer(id, expectedChapter);
    if (!p) return false;
    if (!storyReady(p.quests)) return this.storyError(p, expectedChapter, 'notReady');
    if (!this.nearQuestPoint(p, mentorPosition(this.map.size, p.faction!))) return this.storyError(p, expectedChapter, 'outOfRange');
    const xp = storyXp(p.quests);
    this.interactions.cancel(p); this.cancelReload(p);
    delete p.quests.legacyStory;
    p.quests.storyChapter++;
    p.quests.storyCount = 0;
    p.quests.storyAccepted = false;
    p.quests.storyClues = [];
    this.awardXp(p, xp, 'story');
    this.sendQuests(p);
    this.checkpoint(p);
    return true;
  }

  contract(id: number, action: 'accept' | 'abandon' | 'turnIn', offerId: number): boolean {
    const p = this.players.get(id);
    if (!p || p.dead || p.lootWrites || !p.faction || !this.nearQuestPoint(p, contractBoardPosition(this.map.size, p.faction))) return false;
    const offers = questSnapshot(p.quests, p.characterId, p.level).offers;
    const offer = offers.find((entry) => entry.id === offerId);
    const active = p.quests.active.find((entry) => entry.offerId === offerId);
    if (action === 'accept') {
      if (!offer || active || p.quests.active.length >= MAX_ACTIVE_CONTRACTS) return false;
      if (p.quests.active.some(entry => contractObjective(offers[entry.slot]) === contractObjective(offer))) return false;
      p.quests.active.push({ offerId, slot: offer.slot, count: 0, ...(offer.kind === 'patrol' ? { visited: [] } : {}) });
      this.refreshSupplyProgress(p);
      this.sendQuests(p);
      this.checkpoint(p);
      return true;
    }
    if (!offer || !active) return false;
    if (action === 'abandon') {
      p.quests.active = p.quests.active.filter((entry) => entry !== active);
      if (active.legacyReward) {
        p.quests.contractRevisions[offer.slot] = Math.min(MAX_CONTRACT_REVISION, p.quests.contractRevisions[offer.slot] + 1);
        p.quests.contractLevels[offer.slot] = p.level;
        p.quests.contractVariants[offer.slot] = 0;
      }
      refreshContractBoard(p.quests, p.characterId);
      this.sendQuests(p);
      this.checkpoint(p);
      return true;
    }
    this.refreshSupplyProgress(p);
    if (!this.contractComplete(active, offer)) return false;
    // 先在副本里完成整笔交付：补给物资可能正好腾出奖励徽记所需的背包格。
    const rewardBag = { gold: p.bag.gold, slots: cloneSlots(p.bag.slots) };
    if (offer.kind === 'supply' && offer.item && !takeFromBag(rewardBag, offer.item, offer.required)) return false;
    const ember = offer.kind === 'hunt' && offer.minLevel && p.level >= 25 ? 1 : 0;
    if (bagRoom(rewardBag, 'battle_sigil') < offer.sigils) return false;
    rewardBag.gold += offer.gold;
    putInBag(rewardBag, 'battle_sigil', offer.sigils);
    if (ember && putInBag(rewardBag, 'dragon_ember', ember) !== ember) return false;
    p.bag = rewardBag;
    p.quests.active = p.quests.active.filter((entry) => entry !== active);
    const levelBeforeReward = p.level;
    this.growth.gold(p, 'contract', offer.gold);
    this.growth.produced(p, 'contract', 'battle_sigil', offer.sigils);
    this.growth.produced(p, 'contract', 'dragon_ember', ember);
    this.awardXp(p, offer.xp, 'contract');
    // 升级时 awardXp 已把所有空栏刷新到新等级；没有升级时只刷新本次完成的栏位。
    // 两边不能都递增，否则“完成委托同时升级”会无故跳过一个确定性委托版本。
    if (p.level === levelBeforeReward) {
      p.quests.contractRevisions[offer.slot] = Math.min(
        MAX_CONTRACT_REVISION,
        p.quests.contractRevisions[offer.slot] + 1,
      );
      p.quests.contractLevels[offer.slot] = p.level;
      refreshContractBoard(p.quests, p.characterId, [offer.slot]);
    }
    this.creditWeekly(p, 'contract');
    this.sendQuests(p);
    this.commitInventory(p);
    return true;
  }

  private chestOpened(p: Player): void {
    if (this.creditWeekly(p, 'chest') || p.questUpdatePending) {
      this.sendQuests(p);
      this.checkpoint(p);
    }
  }

  private weeklyError(p: Player | undefined, offerId: number | undefined, reason: WeeklyErrorReason): false {
    p?.conn.send({ t: 'weeklyError', reason, ...(offerId === undefined ? {} : { offerId }) });
    return false;
  }

  private nearBountyOfficer(p: Player): boolean {
    const at = bountyOfficerPosition(this.map.size, p.faction!);
    return Math.hypot(at.x - p.x, at.z - p.z) <= WEEKLY_INTERACTION_RANGE &&
      this.pathfinder.lineOfSight(p.x, p.z, at.x, at.z);
  }

  /** 接取、放弃、刷新和交付都在本村悬赏官旁站定进行。 */
  private weeklyPlayer(p: Player | undefined, offerId?: number): p is Player {
    if (!p || p.dead || p.lootWrites || !p.faction) return this.weeklyError(p, offerId, 'unavailable');
    if (!this.nearBountyOfficer(p)) return this.weeklyError(p, offerId, 'outOfRange');
    if (p.moving || p.path || p.pendingTarget || p.motion || p.mageCast) return this.weeklyError(p, offerId, 'moving');
    return true;
  }

  weekly(id: number, action: 'accept' | 'abandon' | 'turnIn', offerId: number): boolean {
    const p = this.players.get(id);
    if (!this.weeklyPlayer(p, offerId)) return false;
    const weekly = p.quests.weekly;
    // 交付资格和全清军功必须使用同一时刻，避免周一零点跨到下一份悬赏。
    const at = this.wallClock();
    refreshWeeklyState(weekly, p.level, at);
    refreshWeeklyBoard(weekly, p.characterId, p.level);
    this.interactions.cancel(p); this.cancelReload(p);
    if (action === 'accept') return this.acceptWeekly(p, offerId);
    if (action === 'abandon') return this.abandonWeekly(p, offerId);
    return this.turnInWeekly(p, offerId, at);
  }

  private acceptWeekly(p: Player, offerId: number): boolean {
    const weekly = p.quests.weekly;
    const offer = weeklyOffers(weekly, p.characterId).find((entry) => entry?.id === offerId);
    if (!offer) return this.weeklyError(p, offerId, 'unavailable');
    if (!weeklySlotFree(weekly, offer.slot)) return this.weeklyError(p, offerId, 'limit');
    if (p.level < WEEKLY_UNLOCK_LEVEL) return this.weeklyError(p, offerId, 'level');
    if (p.quests.storyChapter < WEEKLY_UNLOCK_STORY) return this.weeklyError(p, offerId, 'story');
    if (offer.minLevel !== undefined && p.level < offer.minLevel) return this.weeklyError(p, offerId, 'level');
    if (offer.kind === 'dragon' && p.quests.storyChapter < WEEKLY_DRAGON_STORY) return this.weeklyError(p, offerId, 'story');
    weekly.accepted.push({
      offerId, slot: offer.slot, offer: { ...offer, ...(offer.sites ? { sites: [...offer.sites] } : {}) },
      count: 0, ...(offer.kind === 'patrol' ? { visited: [] } : {}),
    });
    this.refreshWeeklyProgress(p);
    this.sendQuests(p);
    this.checkpoint(p);
    return true;
  }

  private abandonWeekly(p: Player, offerId: number): boolean {
    const weekly = p.quests.weekly;
    const index = weekly.accepted.findIndex((entry) => entry.offerId === offerId);
    if (index < 0) return this.weeklyError(p, offerId, 'unavailable');
    const [entry] = weekly.accepted.splice(index, 1);
    // 放弃不返还名额：本周该槽位作废，全清奖励也随之失效。
    weekly.abandoned.push(entry!.slot);
    this.sendQuests(p);
    this.checkpoint(p);
    return true;
  }

  private turnInWeekly(p: Player, offerId: number, at: number): boolean {
    const weekly = p.quests.weekly;
    const acceptedIndex = weekly.accepted.findIndex((entry) => entry.offerId === offerId);
    const carriedIndex = weekly.carried.findIndex((entry) => entry.offerId === offerId);
    const entry = acceptedIndex >= 0 ? weekly.accepted[acceptedIndex]! : carriedIndex >= 0 ? weekly.carried[carriedIndex]! : null;
    if (!entry) return this.weeklyError(p, offerId, 'unavailable');
    this.refreshWeeklyProgress(p);
    const offer = entry.offer;
    if (entry.count < offer.required) return this.weeklyError(p, offerId, 'notReady');
    const carried = acceptedIndex < 0;
    // 上周遗留的条目按 Ⅰ 档发奖，不给余烬，也不计入本周全清。
    const reward = carried
      ? weeklyReward(offer.kind, 1, p.level)
      : { xp: offer.xp, gold: offer.gold, sigils: offer.sigils, merit: offer.merit, ember: offer.ember };
    const clear = !carried && !weekly.clearClaimed && weekly.delivered.length + 1 >= WEEKLY_SLOTS;
    // 先在副本里完成整笔交付：征集物资可能正好腾出奖励所需的背包格。
    const rewardBag = { gold: p.bag.gold, slots: cloneSlots(p.bag.slots) };
    if (offer.kind === 'supply' && offer.item && !takeFromBag(rewardBag, offer.item, offer.required)) {
      return this.weeklyError(p, offerId, 'notReady');
    }
    const ember = reward.ember + (clear ? WEEKLY_CLEAR_EMBER : 0);
    if (bagRoom(rewardBag, 'battle_sigil') < reward.sigils) return this.weeklyError(p, offerId, 'bagFull');
    rewardBag.gold += reward.gold;
    putInBag(rewardBag, 'battle_sigil', reward.sigils);
    if (ember > 0 && putInBag(rewardBag, 'dragon_ember', ember) !== ember) return this.weeklyError(p, offerId, 'bagFull');
    p.bag = rewardBag;
    if (carried) weekly.carried.splice(carriedIndex, 1);
    else {
      weekly.accepted.splice(acceptedIndex, 1);
      weekly.delivered.push(offerId);
      if (this.touchFestivalEvent(p, 'weekly', at)) p.questUpdatePending = true;
      if (clear) weekly.clearClaimed = true;
    }
    const merit = reward.merit + (clear ? WEEKLY_CLEAR_MERIT : 0);
    if (merit > 0) p.assets = { ...p.assets, merit: p.assets.merit + merit, earned: p.assets.earned + merit };
    this.growth.gold(p, 'weekly', reward.gold);
    this.growth.produced(p, 'weekly', 'battle_sigil', reward.sigils);
    this.growth.produced(p, 'weekly', 'dragon_ember', ember);
    this.addXp(p, reward.xp, 'weekly');
    this.platforms.onBountyDelivered(p, at);
    p.questUpdatePending = true;
    // 功勋、经验、任务和背包随同一笔事务确认；确认前不能显示可花费的奖励。
    const military = clear ? this.military.ledger.reserve(p, 'weekly', at) : [];
    this.transferLoot(p, { kind: 'village', assets: p.assets, ...(military.length && { military }) }, this.clock, () => {
      if (merit > 0) this.publishMerit(p);
      this.publishLevel(p);
      this.sendProgression(p);
    });
    return true;
  }

  /** 手动刷新：只换未接且未放弃的槽位；免费次数用完后按次收金币。 */
  weeklyRefresh(id: number): boolean {
    const p = this.players.get(id);
    if (!this.weeklyPlayer(p)) return false;
    const weekly = p.quests.weekly;
    refreshWeeklyState(weekly, p.level);
    const paid = weekly.refreshes - WEEKLY_FREE_REFRESHES;
    if (paid >= WEEKLY_REFRESH_COSTS.length) return this.weeklyError(p, undefined, 'refreshLimit');
    const cost = paid < 0 ? 0 : WEEKLY_REFRESH_COSTS[paid]!;
    const free: number[] = [];
    for (let slot = 0; slot < WEEKLY_SLOTS; slot++) if (weeklySlotFree(weekly, slot)) free.push(slot);
    if (!free.length) return this.weeklyError(p, undefined, 'unavailable');
    if (p.bag.gold < cost) return this.weeklyError(p, undefined, 'gold');
    this.interactions.cancel(p); this.cancelReload(p);
    for (const slot of free) weekly.revisions[slot] = Math.min(MAX_WEEKLY_REVISION, weekly.revisions[slot]! + 1);
    weekly.refreshes++;
    p.bag.gold -= cost;
    this.growth.gold(p, 'refresh', -cost);
    refreshWeeklyBoard(weekly, p.characterId, p.level);
    p.questUpdatePending = true;
    this.commitInventory(p);
    return true;
  }

  /** 推进本周已接任务；巡查按地点去重，其余按次累计。 */
  private creditWeekly(p: Player, kind: WeeklyKind, options: { target?: RegularMonsterKind; site?: PatrolSiteId } = {}): boolean {
    let changed = false;
    for (const entry of [...p.quests.weekly.accepted, ...p.quests.weekly.carried]) {
      const offer = entry.offer;
      if (offer.kind !== kind) continue;
      if (kind === 'hunt' && offer.target !== options.target) continue;
      if (kind === 'patrol') {
        const site = options.site;
        if (!site || !offer.sites?.includes(site)) continue;
        entry.visited ??= [];
        if (entry.visited.includes(site)) continue;
        entry.visited.push(site);
        entry.count = Math.min(offer.required, entry.visited.length);
        changed = true;
        continue;
      }
      const before = entry.count;
      entry.count = Math.min(offer.required, before + 1);
      if (entry.count !== before) changed = true;
    }
    // 周常进度和长期盼头在同一事件点推进；返回值保持周常语义，盼头进度通过 questUpdatePending 通知调用方补发。
    const festivalKind = kind === 'hunt' ? 'hunt' : kind === 'elite' ? 'elite' : kind === 'collect' ? 'collect'
      : kind === 'skill' ? 'skill' : kind === 'chest' ? 'chest' : kind === 'contract' ? 'contract'
        : kind === 'dragon' ? 'dragon' : undefined;
    if (festivalKind) this.touchFestivalEvent(p, festivalKind);
    return changed;
  }

  /** 征集进度由服务器背包推导，和补给委托一致。 */
  private refreshWeeklyProgress(p: Player): boolean {
    let changed = false;
    const totals = bagTotals(p.bag);
    for (const entry of [...p.quests.weekly.accepted, ...p.quests.weekly.carried]) {
      const offer = entry.offer;
      if (offer.kind !== 'supply' || !offer.item) continue;
      const count = Math.min(offer.required, totals[offer.item] ?? 0);
      if (entry.count !== count) { entry.count = count; changed = true; }
    }
    return changed;
  }

  // ---------- 长期盼头与元旦活动「岁启新元」 ----------

  /** 玩家每次打开相关界面、操作或发生事件前，对齐自然日与自然月。 */
  private refreshFestivalClock(p: Player, now: number): void {
    const meta = p.quests.meta;
    if (meta.daily.day !== beijingDayKey(now)) meta.daily = createDailyState(now);
    if (meta.monthly.month !== beijingMonthKey(now)) meta.monthly = readMonthlyState(undefined, now);
    refreshNewYearDay(p.quests.newyear, now);
    refreshStreak(meta, now);
  }

  /** 把奖励放进背包副本；背包放不下时整个不发。积分同时累计到全服（字段沿用 sparks）。 */
  private applyFestivalReward(p: Player, reward: FestivalReward, _now: number): boolean {
    const bag = { gold: p.bag.gold, slots: cloneSlots(p.bag.slots) };
    bag.gold += reward.gold ?? 0;
    const sigils = reward.sigils ?? 0;
    if (sigils > 0 && putInBag(bag, 'battle_sigil', sigils) !== sigils) return false;
    const embers = reward.embers ?? 0;
    if (embers > 0 && putInBag(bag, 'dragon_ember', embers) !== embers) return false;
    for (const entry of reward.items ?? []) {
      if (putInBag(bag, entry.id, entry.count) !== entry.count) return false;
    }
    p.bag = bag;
    const sparks = reward.sparks ?? 0;
    if (sparks > 0) {
      p.quests.newyear.sparks += sparks;
      p.quests.newyear.earned += sparks;
      this.addWorldSparks(sparks);
    }
    return true;
  }

  private festivalChanged(p: Player, after?: () => void): void {
    p.questUpdatePending = true;
    this.commitInventory(p, after ?? (() => {}));
  }

  private addWorldSparks(amount: number): void {
    if (amount <= 0) return;
    this.festivalWorldSparks = Math.min(10_000_000, this.festivalWorldSparks + amount);
    this.messages.broadcastAll({ t: 'festivalWorld', sparks: this.festivalWorldSparks });
  }

  private broadcastStyle(p: Player): void {
    this.messages.broadcastNear(p.id, { t: 'styleState', id: p.id, frame: p.quests.meta.frame, title: p.quests.meta.title });
  }

  private broadcastMount(p: Player): void {
    this.messages.broadcastNear(p.id, { t: 'mountState', id: p.id, mount: p.mount ?? null });
  }

  /** 记录一次活动事件：推进河谷印记、今日晨钟与元旦每日活动任务。时间取墙钟毫秒。 */
  private touchFestivalEvent(p: Player, kind: 'hunt' | 'elite' | 'collect' | 'skill' | 'chest' | 'weekly' | 'contract' | 'enhance' | 'dragon', wall = this.wallClock()): boolean {
    this.refreshFestivalClock(p, wall);
    const changed = creditEvent(p.quests.meta, p.quests.newyear, kind, wall);
    if (changed) p.questUpdatePending = true;
    return changed;
  }

  /** 当前全服积分累计（字段沿用 festivalWorldSparks），供测试与外部展示读取。 */
  getFestivalWorldSparks(): number {
    return this.festivalWorldSparks;
  }

  /** 领奖、兑换与外观选择统一入口；所有奖励先过背包校验再落库。时间取墙钟毫秒。 */
  festivalAction(id: number, op: FestivalOp, a?: number, b?: number, now = this.wallClock()): boolean {
    const p = this.players.get(id);
    if (!p) return false;
    const fail = (reason: FestivalErrorReason): false => {
      p.conn.send({ t: 'festivalError', reason });
      return false;
    };
    if (p.dead) return fail('dead');
    if (p.lootWrites) return fail('busy');
    this.refreshFestivalClock(p, now);
    const meta = p.quests.meta;
    const ny = p.quests.newyear;
    const newyearClosed = newyearClosedReason(now);
    switch (op) {
      case 'dailyGoal': {
        const def = a === undefined ? undefined : DAILY_GOALS[a];
        if (a === undefined || !def) return fail('unavailable');
        if ((meta.daily.progress[a] ?? 0) < def.target) return fail('notReady');
        if (meta.daily.claimedGoals.includes(a)) return fail('claimed');
        if (!this.applyFestivalReward(p, def.reward, now)) return fail('bagFull');
        meta.daily.claimedGoals.push(a);
        touchActiveDay(meta, now);
        this.festivalChanged(p);
        return true;
      }
      case 'dailyChest': {
        const chest = a === undefined ? undefined : DAILY_CHEST_REWARDS[a];
        if (a === undefined || !chest) return fail('unavailable');
        if (meta.daily.claimedChests.includes(a)) return fail('claimed');
        if (!dailyChestReady(meta.daily, a)) return fail('notReady');
        if (!this.applyFestivalReward(p, chest.reward, now)) return fail('bagFull');
        meta.daily.claimedChests.push(a);
        this.festivalChanged(p);
        return true;
      }
      case 'dailyStreak': {
        const def = a === undefined ? undefined : DAILY_STREAK_MILESTONES[a];
        if (a === undefined || !def) return fail('unavailable');
        if (!milestoneAvailable(meta.streak, meta.streakClaimed, def.day)) return fail('notReady');
        if (!this.applyFestivalReward(p, def.reward, now)) return fail('bagFull');
        meta.streakClaimed.push(def.day);
        this.festivalChanged(p);
        return true;
      }
      case 'achieve': {
        const def = a === undefined ? undefined : ACHIEVEMENTS[a];
        const tier = def && b !== undefined ? def.tiers[b] : undefined;
        if (a === undefined || b === undefined || !def || !tier) return fail('unavailable');
        if (!achievementTierReady(meta, def.id, b)) return fail('notReady');
        if (!this.applyFestivalReward(p, tier.reward, now)) return fail('bagFull');
        meta.achievements.push(achievementKey(def.id, b));
        this.festivalChanged(p);
        return true;
      }
      case 'imprint': {
        const milestone = a === undefined ? undefined : IMPRINT_MILESTONES[a];
        if (a === undefined || !milestone) return fail('unavailable');
        if (!imprintMilestoneReady(meta, a)) return fail('notReady');
        if (!this.applyFestivalReward(p, milestone.reward, now)) return fail('bagFull');
        meta.imprintClaimed.push(milestone.points);
        if (milestone.unlockTitle && !meta.titles.includes(milestone.unlockTitle)) meta.titles.push(milestone.unlockTitle);
        this.festivalChanged(p, () => this.broadcastStyle(p));
        return true;
      }
      case 'monthly': {
        const monthly = meta.monthly;
        if (monthly.claimed || monthly.month !== beijingMonthKey(now) || monthly.weeks.length < MONTHLY_GOAL_WEEKS) return fail('monthly');
        const reward: FestivalReward = {
          gold: 888, sigils: 8, embers: 2,
          items: [{ id: 'gold_key', count: 1 }, { id: 'forge_ingot', count: 3 }],
        };
        if (!this.applyFestivalReward(p, reward, now)) return fail('bagFull');
        monthly.claimed = true;
        this.festivalChanged(p);
        return true;
      }
      case 'weeklyBonus': {
        if (a === undefined || !(WEEKLY_BONUS_THRESHOLDS as readonly number[]).includes(a)) return fail('unavailable');
        const threshold = a as 3 | 6;
        const weekly = p.quests.weekly;
        if (weekly.delivered.length < threshold) return fail('notReady');
        if (weekly.bonusClaimed.includes(threshold)) return fail('claimed');
        const reward: FestivalReward = threshold === 3
          ? { gold: 140 + p.level * 6, sigils: 3 }
          : { gold: 260 + p.level * 10, sigils: 5, embers: 1 };
        if (!this.applyFestivalReward(p, reward, now)) return fail('bagFull');
        weekly.bonusClaimed.push(threshold);
        if (threshold === 6) {
          const month = beijingMonthKey(now);
          if (meta.monthly.month !== month) meta.monthly = { month, weeks: [], claimed: false };
          const key = weekKey(now);
          if (!meta.monthly.weeks.includes(key)) meta.monthly.weeks.push(key);
        }
        this.festivalChanged(p);
        return true;
      }
      case 'newyearSign': {
        if (newyearClosed) return fail(newyearClosed);
        const day = newYearSignDay(now);
        const reward = day >= 0 ? NEWYEAR_SIGN_REWARDS[day] : undefined;
        if (!reward) return fail('signEnded');
        if (ny.signDays.includes(day)) return fail('claimed');
        if (!this.applyFestivalReward(p, reward, now)) return fail('bagFull');
        ny.signDays.push(day);
        ny.signDays.sort((x, y) => x - y);
        touchActiveDay(meta, now);
        this.festivalChanged(p);
        return true;
      }
      case 'newyearFortune': {
        if (newyearClosed) return fail(newyearClosed);
        const day = newYearFortuneIndex(now);
        const fortune = day >= 0 ? NEWYEAR_FORTUNES[day] : undefined;
        if (!fortune) return fail('signEnded');
        if (ny.fortuneDays.includes(day)) return fail('claimed');
        if (!this.applyFestivalReward(p, fortune.reward, now)) return fail('bagFull');
        ny.fortuneDays.push(day);
        ny.fortuneDays.sort((x, y) => x - y);
        touchActiveDay(meta, now);
        this.festivalChanged(p);
        return true;
      }
      case 'newyearTask': {
        if (newyearClosed) return fail(newyearClosed);
        const task = a === undefined ? undefined : NEWYEAR_TASKS[a];
        if (a === undefined || !task) return fail('unavailable');
        if (ny.taskClaimed.includes(a)) return fail('claimed');
        if (!newYearTaskReady(ny, a)) return fail('notReady');
        if (!this.applyFestivalReward(p, { sparks: task.sparks }, now)) return fail('bagFull');
        ny.taskClaimed.push(a);
        ny.taskClaimed.sort((x, y) => x - y);
        this.festivalChanged(p);
        return true;
      }
      case 'newyearClaimAll': {
        if (newyearClosed) return fail(newyearClosed);
        const ready = newYearReadyTaskIndexes(ny);
        if (!ready.length) return fail(ny.taskClaimed.length >= NEWYEAR_TASKS.length ? 'claimed' : 'notReady');
        const sparks = newYearReadyTaskPoints(ny);
        if (!this.applyFestivalReward(p, { sparks }, now)) return fail('bagFull');
        ny.taskClaimed.push(...ready);
        ny.taskClaimed.sort((x, y) => x - y);
        this.festivalChanged(p);
        return true;
      }
      case 'newyearShop': {
        if (newyearClosed) return fail(newyearClosed);
        const item = a === undefined ? undefined : NEWYEAR_SHOP[a];
        if (a === undefined || !item) return fail('unavailable');
        if (item.unique && newYearShopOwned(ny, item.id)) return fail('claimed');
        if (ny.sparks < item.cost) return fail('notEnough');
        if (item.unlock) {
          ny.sparks -= item.cost;
          ny.shopBought.push(item.id);
          if (item.unlock === 'frame') {
            if (!meta.frames.includes('newyear')) meta.frames.push('newyear');
            meta.frame = 'newyear';
          } else if (item.unlock === 'title') {
            if (!meta.titles.includes('newyear')) meta.titles.push('newyear');
            meta.title = 'newyear';
          } else if (item.unlock === 'mount' && !meta.mounts.includes('newyear')) {
            meta.mounts.push('newyear');
          }
          this.festivalChanged(p, item.unlock === 'mount' ? undefined : () => this.broadcastStyle(p));
          return true;
        }
        const reward = item.reward ?? {};
        if (!this.applyFestivalReward(p, reward, now)) return fail('bagFull');
        ny.sparks -= item.cost;
        ny.shopBought.push(item.id);
        this.festivalChanged(p);
        return true;
      }
      case 'newyearWorld': {
        if (newyearClosed) return fail(newyearClosed);
        const tier = a === undefined ? undefined : NEWYEAR_WORLD_TIERS[a];
        if (a === undefined || !tier) return fail('unavailable');
        if (ny.worldClaimed.includes(a)) return fail('claimed');
        if (this.festivalWorldSparks < tier.need) return fail('notReady');
        if (!this.applyFestivalReward(p, tier.reward, now)) return fail('bagFull');
        ny.worldClaimed.push(a);
        this.festivalChanged(p);
        return true;
      }
      case 'selectFrame': {
        if (a === 0) meta.frame = null;
        else if (a === 1) {
          if (!frameUnlocked(meta)) return fail('notOwned');
          meta.frame = 'newyear';
        } else return fail('unavailable');
        this.checkpoint(p);
        this.sendQuests(p);
        this.broadcastStyle(p);
        return true;
      }
      case 'selectTitle': {
        if (a === 0) meta.title = null;
        else if (a === 1) {
          if (!meta.titles.includes('newyear')) return fail('notOwned');
          meta.title = 'newyear';
        } else if (a === 2) {
          if (!titleUnlocked(meta, 'river')) return fail('notOwned');
          meta.title = 'river';
        } else return fail('unavailable');
        this.checkpoint(p);
        this.sendQuests(p);
        this.broadcastStyle(p);
        return true;
      }
      default:
        return fail('unavailable');
    }
  }

  /** 上下坐骑：需要已拥有、存活、站定且脱战。 */
  mountAction(id: number, on: boolean, now = this.clock): boolean {
    const p = this.players.get(id);
    if (!p) return false;
    const fail = (reason: FestivalErrorReason): false => {
      p.conn.send({ t: 'festivalError', reason });
      return false;
    };
    if (p.dead) return fail('dead');
    if (on) {
      if (!mountOwned(p.quests.meta)) return fail('notOwned');
      if (p.mount) return true;
      if (p.lootWrites) return fail('busy');
      if (p.moving || p.path || p.pendingTarget || p.motion || p.mageCast || p.work) return fail('inCombat');
      if (p.lastCombatAt !== p.enteredWorldAt && now - p.lastCombatAt < REGEN_DELAY_MS) return fail('inCombat');
      p.mount = 'newyear';
    } else {
      if (!p.mount) return true;
      delete p.mount;
    }
    p.quests.meta.mount = p.mount ?? null;
    this.broadcastMount(p);
    this.checkpoint(p);
    this.sendQuests(p);
    return true;
  }

  private skillBusy(p: Player, skill: SkillId, busyReason: SkillBusyReason): false {
    p.conn.send({ t: 'skillError', skill, reason: 'busy', busyReason });
    return false;
  }

  useSkill(id: number, skill: SkillId, now: number, direction?: Point): boolean {
    const p = this.players.get(id);
    const definition = SKILLS[skill];
    const reject = (reason: SkillErrorReason) => { p?.conn.send({ t: 'skillError', skill, reason }); return false; };
    if (!p || p.dead || p.disconnectedUntil !== null) return reject('dead');
    if (!skillForClass(p.classId, skill)) return reject('class');
    if (p.talentStrict) {
      if (!p.learnedSkills.has(skill)) return reject('unlearned');
    } else if (!definition || p.level < definition.level) return reject('locked');
    if (p.lootWrites) return this.skillBusy(p, skill, now - (p.lootPendingSince ?? now) >= 5000 ? 'delayed' : 'saving');
    if (p.motion) return this.skillBusy(p, skill, 'motion');
    if (skill === 'dodge' || skill === 'jump') this.cancelCast(p.id, now);
    if (p.mageCast) return this.skillBusy(p, skill, 'casting');
    if ((p.skillCooldowns[skill] ?? 0) > now) return reject('cooldown');
    if (skill === 'rend') return this.useRend(p, now);
    if (skill === 'blessing') return this.useBlessing(p, now);
    if (skill === 'haste') return this.useHaste(p, now);
    if (skill !== 'dodge' && skill !== 'jump' && (p.classId === 'knight' || p.classId === 'archer' || skill === 'whirlwind' || skill === 'shieldBash' ||
      (p.classId === 'adventurer' && (skill === 'battleShout' || skill === 'warTaunt' || skill === 'charge' || skill === 'block' || skill === 'counter'))))
      return this.castTechnique(p, skill, now, direction);
    if (isMageSpell(skill)) return this.useMageSpell(p, skill, now);
    if ((skill === 'armorBreak' || skill === 'repel') && isPistol(p.publishedEquipment)) return reject('weapon');
    let target: Character | undefined;
    let destination: Point | undefined;
    if (skill === 'dodge' || skill === 'jump') {
      if (!direction || !Number.isFinite(direction.x + direction.z) || Math.abs(direction.x) > 1 ||
        Math.abs(direction.z) > 1 || Math.hypot(direction.x, direction.z) < .5) return reject('blocked');
      const next = skill === 'jump' ? runningJumpWaypoint(p) : undefined;
      if (next) {
        destination = this.skillDestination(p, { x: next.x - p.x, z: next.z - p.z }, RUNNING_JUMP_DISTANCE * (p.relicId ? RELIC.speed : 1), false);
      } else {
        destination = this.skillDestination(p, direction, (skill === 'jump' ? JUMP_DISTANCE : DODGE_DISTANCE) * (p.relicId ? RELIC.speed : 1), false);
      }
      if (Math.hypot(destination.x - p.x, destination.z - p.z) < .3) return reject('blocked');
    }
    if (skill === 'repel') {
      target = this.attackTarget(p, p.targetId, now);
      if (target && this.evadingMonster(target)) {
        this.rejectTarget(p, target.id, 'evading');
        return false;
      }
      if (!target || (target.kind === 'monster' && this.inSafeZone(p.x, p.z)) || target.motion ||
        p.path || p.pendingTarget || p.pathJobSeq !== null ||
        Math.hypot(target.x - p.x, target.z - p.z) > REPEL_RANGE + (target.kind === 'monster' ? target.combatRadius : 0) ||
        !this.pathfinder.lineOfSight(p.x, p.z, target.x, target.z)) return reject('target');
    }
    if (definition.cost && !takeFromBag(p.bag, 'battle_sigil', definition.cost)) return reject('missingItem');
    this.interactions.cancel(p);
    this.relics.cancel(p);
    this.cancelReload(p);
    p.skillCooldowns[skill] = now + definition.cooldownMs;
    if (skill === 'chargedStrike') p.chargedStrikeUntil = now + definition.durationMs;
    else if (skill === 'guard') p.guardUntil = now + definition.durationMs;
    else if (skill === 'battleFury') p.battleFuryUntil = now + definition.durationMs;
    else if (skill === 'armorBreak') p.armorBreakUntil = now + definition.durationMs;
    else if (skill === 'jump') {
      this.startCombatMotion(p, destination!, 'jump', now);
    } else if (skill === 'dodge') {
      p.dodgeUntil = now + DODGE_IMMUNITY_MS;
      this.startCombatMotion(p, destination!, 'dodge', now);
    } else if (target) {
      p.repelUntil = now + SKILLS.repel.durationMs;
      this.dealDamage(p, target, Math.max(1, Math.round(levelDamage(p.stats.damage, p.level) * REPEL_DAMAGE_MULTIPLIER)), now, undefined, { repel: true });
      if (this.attackTarget(p, target.id, now) && !target.dead && !(target.kind === 'monster' && target.monsterKind === 'ancientDragon') && !((target.kind === 'player' ? target.dodgeUntil ?? 0 : 0) > now)) {
        const point = this.skillDestination(target, { x: target.x - p.x, z: target.z - p.z }, REPEL_DISTANCE, true);
        this.startCombatMotion(target, point, 'repel', now);
      }
      p.nextAttackAt = Math.max(p.nextAttackAt, now + p.stats.interval);
    }
    this.sendSkillState(p, now);
    this.broadcastEffects(p, now);
    if (this.creditWeekly(p, 'skill') || p.questUpdatePending) {
      this.sendQuests(p);
      this.checkpoint(p);
    }
    if (definition.cost) this.commitInventory(p);
    return true;
  }

  /** 只从周围 AOI 取候选。技能开始和每一段伤害分别核实目标与遮挡。 */
  private nearbyTargets(p: Player, center: Point, radius: number, now: number): Character[] {
    const targets: Character[] = [];
    for (const cell of this.aoi.neighbors(this.aoi.cellAt(center.x, center.z))) {
      for (const id of this.aoi.idsIn(cell)) {
        const t = this.mageTarget(p, id, now);
        if (!t || Math.hypot(t.x - center.x, t.z - center.z) > radius + (t.kind === 'monster' ? t.combatRadius : 0)) continue;
        if (this.pathfinder.lineOfSight(center.x, center.z, t.x, t.z) && this.pathfinder.lineOfSight(p.x, p.z, t.x, t.z)) targets.push(t);
      }
    }
    return targets.sort((a,b) => Math.hypot(a.x - center.x, a.z - center.z) - Math.hypot(b.x - center.x, b.z - center.z) || a.id - b.id);
  }

  /** 扇形与直线技能按出手方向筛选目标，不依赖当前选中目标；每个目标仍逐次校验视线与可攻击性。 */
  private techniqueShapeTargets(p: Player, skill: 'volleyShot' | 'piercingShot', direction: Point, now: number): Character[] {
    const candidates = this.nearbyTargets(p, p, Math.max(VOLLEY_RANGE, PIERCING_RANGE) + 1, now);
    const found: { target: Character; distance: number; along: number }[] = [];
    for (const t of candidates) {
      const dx = t.x - p.x, dz = t.z - p.z, distance = Math.hypot(dx, dz);
      if (distance < .001) continue;
      const radius = t.kind === 'monster' ? t.combatRadius : .45;
      if (skill === 'volleyShot') {
        if (distance > VOLLEY_RANGE + radius) continue;
        const dot = (dx * direction.x + dz * direction.z) / distance;
        if (dot < Math.cos(VOLLEY_HALF_ANGLE + Math.atan2(radius, distance))) continue;
        found.push({ target: t, distance, along: distance });
      } else {
        const along = dx * direction.x + dz * direction.z;
        const side = Math.abs(dx * direction.z - dz * direction.x);
        if (along < -radius || along > PIERCING_RANGE + radius || side > PIERCING_HALF_WIDTH + radius) continue;
        found.push({ target: t, distance, along });
      }
    }
    if (skill === 'volleyShot') found.sort((a, b) => a.distance - b.distance || a.target.id - b.target.id);
    else found.sort((a, b) => a.along - b.along || a.target.id - b.target.id);
    return found.slice(0, skill === 'volleyShot' ? VOLLEY_TARGETS : PIERCING_TARGETS).map(entry => entry.target);
  }

  private allies(p: Player): Player[] {
    if (this.duels.opponentId(p.id)) return [];
    return this.parties.members(p.characterId).filter(t => t !== p && !t.dead && t.disconnectedUntil === null &&
      !this.duels.opponentId(t.id) && Math.hypot(t.x - p.x, t.z - p.z) <= 8 &&
      this.pathfinder.lineOfSight(p.x, p.z, t.x, t.z));
  }

  private castTechnique(p: Player, skill: SkillId, now: number, direction?: Point): boolean {
    const reject = (reason: SkillErrorReason) => { p.conn.send({ t: 'skillError', skill, reason }); return false; };
    const def = SKILLS[skill], state = p.profession;
    const issue = checkGear(p, skill);
    if (issue) return reject(issue);
    if ((state.globalUntil ?? 0) > now) return reject('cooldown');
    if (state.sequence && skill !== 'backstep') return this.skillBusy(p, skill, 'motion');
    if (skill === 'counter' && p.blockUntil <= now && p.counterReadyUntil <= now) return reject('combo');
    const hand = p.publishedEquipment.mainHand;
    const pistol = isPistol(p.publishedEquipment);
    const shoot = pistol && isRangerShot(skill);
    if (shoot) {
      if (now < p.firearmBlockedUntil) return this.skillBusy(p, skill, 'item');
      if (!this.canHandleFirearm(p, now)) return this.skillBusy(p, skill, 'interaction');
      const problem = firearmProblem(p.firearm);
      if (problem) return reject(problem);
    }
    let center: Point = { x: p.x, z: p.z }, target: Character | undefined;
    let aimDirection: Point | undefined;
    let enemies: Character[] = [];
    if (skill === 'backstep') {
      if (!direction || !Number.isFinite(direction.x + direction.z) || Math.hypot(direction.x, direction.z) < .5) return reject('blocked');
      center = this.skillDestination(p, { x: -direction.x, z: -direction.z }, 4 * (p.relicId ? RELIC.speed : 1), false);
      if (Math.hypot(center.x - p.x, center.z - p.z) < .3) return reject('blocked');
    } else if (skill === 'taunt' || skill === 'warTaunt') {
      enemies = this.nearbyTargets(p, p, TAUNT_RANGE, now).filter(t => t.kind === 'monster' &&
        t.monsterKind !== 'ancientDragon' && Math.hypot(t.x-p.x,t.z-p.z) <= TAUNT_RANGE).slice(0,5);
      if (!THREAT_ENABLED || !enemies.length) return reject('target');
    } else if (skill === 'charge') {
      target = this.mageTarget(p, p.targetId, now);
      if (!target) return reject('target');
      if (this.evadingMonster(target)) { this.rejectTarget(p, target.id, 'evading'); return false; }
      const radius = target.kind === 'monster' ? target.combatRadius : .45;
      const distance = Math.hypot(target.x - p.x, target.z - p.z);
      if (distance > CHARGE_MAX_RANGE + radius) return reject('range');
      if (distance - radius < CHARGE_MIN_RANGE) return reject('close');
      if (!this.pathfinder.lineOfSight(p.x, p.z, target.x, target.z)) return reject('obstructed');
      const dx = target.x - p.x, dz = target.z - p.z, length = Math.hypot(dx, dz) || 1;
      const travel = Math.max(1, distance - radius - CHARGE_STOP_DISTANCE);
      center = this.skillDestination(p, { x: dx / length, z: dz / length }, travel, false);
      if (Math.hypot(center.x - p.x, center.z - p.z) < Math.max(1, travel - .5)) return reject('blocked');
    } else if (skill === 'counter') {
      target = this.mageTarget(p, p.targetId, now) ?? this.nearbyTargets(p, p, COUNTER_RANGE, now)[0];
      if (!target) return reject('target');
      if (this.evadingMonster(target)) { this.rejectTarget(p, target.id, 'evading'); return false; }
      const radius = target.kind === 'monster' ? target.combatRadius : .45;
      if (Math.hypot(target.x - p.x, target.z - p.z) > COUNTER_RANGE + radius) return reject('range');
      if (!this.pathfinder.lineOfSight(p.x, p.z, target.x, target.z)) return reject('obstructed');
      center = { x: target.x, z: target.z };
    } else if (skill === 'whirlwind' || skill === 'holyShock') {
      if (!this.nearbyTargets(p, p, TECHNIQUES[skill].radius, now).length) return reject('target');
    } else if (skill === 'volleyShot' || skill === 'piercingShot') {
      if (direction && Number.isFinite(direction.x + direction.z) && Math.hypot(direction.x, direction.z) >= .5) {
        const length = Math.hypot(direction.x, direction.z);
        aimDirection = { x: direction.x / length, z: direction.z / length };
      } else {
        const selected = this.mageTarget(p, p.targetId, now);
        if (selected) {
          const dx = selected.x - p.x, dz = selected.z - p.z, length = Math.hypot(dx, dz);
          if (length >= .001) aimDirection = { x: dx / length, z: dz / length };
        }
      }
      if (!aimDirection) return reject('target');
      center = this.skillDestination(p, aimDirection, TECHNIQUES[skill].radius, false);
      if (!this.techniqueShapeTargets(p, skill, aimDirection, now).length) return reject('target');
    } else if (skill === 'shieldBash' || p.classId === 'archer') {
      target = this.mageTarget(p, p.targetId, now);
      if (!target) return reject('target');
      if (Math.hypot(target.x - p.x, target.z - p.z) > attackDistance(p) + (target.kind === 'monster' ? target.combatRadius : 0)) return reject('range');
      if (!this.pathfinder.lineOfSight(p.x, p.z, target.x, target.z)) return reject('obstructed');
      center = { x: target.x, z: target.z };
    }
    if (def.cost && !takeFromBag(p.bag, 'battle_sigil', def.cost)) return reject('missingItem');
    this.interactions.cancel(p);
    this.relics.cancel(p);
    p.skillCooldowns[skill] = now + def.cooldownMs;
    // 所有校验结束后再扣费，多段、群攻只结算一次。过期与否按出手时刻判定。
    let sparkBonus = 0;
    if (shoot) {
      if (hand && (p.firearm.charge ?? 0) >= SPARK_MAX_STACKS && (p.firearm.chargeUntil ?? 0) > now) {
        sparkBonus = ITEMS[hand].sparkBonus ?? 0;
        p.firearm.charge = 0;
        p.firearm.chargeUntil = null;
      }
      this.spendRound(p, now);
    }
    if (def.focusCost) setFocus(p, p.focus - def.focusCost);
    state.globalUntil = now + 400;
    if (skill === 'backstep') {
      p.frostUntil = undefined;
      state.sequence = undefined;
      this.startCombatMotion(p, center, skill, now);
    } else if (skill === 'taunt' || skill === 'warTaunt') {
      for (const monster of enemies) {
        if (monster.kind !== 'monster') continue;
        applyTaunt(monster, p, now, validThreatIds(monster.threat, id => {
          const other = this.players.get(id);
          return !!other && !other.dead && other.disconnectedUntil === null && !this.inSafeZone(other.x, other.z)
            && Math.hypot(other.x - monster.x, other.z - monster.z) <= MONSTER_LOSE_RADIUS;
        }));
        monster.rewards?.taunt(p.characterId);
        monster.nextThinkAt = 0;
      }
      p.lastCombatAt = now;
    } else if (skill === 'battleShout') {
      const followUp = (state.chargeFollowUntil ?? 0) > now;
      p.battleShoutUntil = now + def.durationMs + (followUp ? WARRIOR_CHARGE_SHOUT_BONUS_MS : 0);
      state.chargeFollowUntil = undefined;
    } else if (skill === 'block') {
      p.blockUntil = now + def.durationMs;
      p.counterReadyUntil = Math.max(p.counterReadyUntil, now + BLOCK_COUNTER_WINDOW_MS);
      p.counterEmpoweredUntil = 0;
    } else if (skill === 'charge') {
      state.chargeTarget = target!.id;
      this.startCombatMotion(p, center, 'charge', now);
    } else if (skill === 'counter') {
      const empowered = p.counterEmpoweredUntil > now;
      const multiplier = empowered ? COUNTER_EMPOWERED_MULTIPLIER : COUNTER_DAMAGE_MULTIPLIER;
      this.dealDamage(p, target!, Math.max(1, Math.round(levelDamage(p.stats.damage, p.level) * multiplier)), now, undefined,
        { counter: true, ...(empowered ? { counterEmpowered: true } : {}) }, 'melee');
      if (empowered && !target!.dead && target!.kind === 'monster' && !target!.elite && target !== this.boss && !target!.relicGuard) {
        target!.stunnedUntil = now + COUNTER_STUN_MS;
        target!.moving = false;
        this.broadcastEffects(target!, now);
      }
      p.blockUntil = 0;
      p.counterReadyUntil = 0;
      p.counterEmpoweredUntil = 0;
      p.nextAttackAt = Math.max(p.nextAttackAt, now + p.stats.interval);
      p.lastCombatAt = now;
    } else if (skill === 'mark') {
      state.marked = { target: target!.id, until: now + def.durationMs + (this.setActive(p,'falcon',4) ? 2000 : 0) };
    } else if (skill === 'holyGuard') {
      state.guard = now + def.durationMs;
    } else if (skill === 'pledge' || skill === 'bastion') {
      const mates = this.allies(p).sort((a,b) => a.hp / a.maxHp - b.hp / b.maxHp || a.id - b.id);
      for (const recipient of skill === 'pledge' ? [mates[0] ?? p] : [p, ...mates]) {
        const shields = recipient.profession.shields ??= {};
        const amount = Math.round(recipient.maxHp * (skill === 'pledge' ? .2 : .25) * (this.setActive(p,'dawn',5) ? 1.2 : 1));
        const old = shields[skill];
        if (!old || old.until <= now || old.amount <= amount) shields[skill] = { from: p.id, until: now + def.durationMs, amount };
        this.broadcastEffects(recipient, now);
        if (skill === 'pledge') target = recipient;
      }
    } else if (Object.hasOwn(TECHNIQUES, skill)) {
      const id = skill as Technique;
      state.sequence = { skill: id, center, target: target?.id ?? 0, next: now + (id === 'arrowRain' ? 750 : 0),
        remaining: TECHNIQUES[id].count, sparkBonus, synergyMultiplier: 1,
        budget: Math.floor(p.maxHp * .04), weapon: p.publishedEquipment.mainHand,
        ...(aimDirection ? { direction: aimDirection } : {}) };
      if (skill === 'whirlwind') state.spin = now + def.durationMs;
      p.nextAttackAt = Math.max(p.nextAttackAt, now + Math.max(p.stats.interval, skill === 'arrowRain' ? 0 : def.durationMs));
    }
    this.messages.broadcastNear(p.id, { t: 'technique', id: p.id, skill, target: target?.id, center, at: now,
      ...(pistol ? { weapon: 'pistol' as const } : isBow(p.publishedEquipment) ? { weapon: 'bow' as const } : {}),
      ...(sparkBonus ? { overcharge: true as const } : {}) });
    this.sendSkillState(p, now);
    this.broadcastEffects(p, now);
    if (this.creditWeekly(p, 'skill') || p.questUpdatePending) { this.sendQuests(p); this.checkpoint(p); }
    if (def.cost) this.commitInventory(p);
    this.tickTechnique(p, now);
    return true;
  }

  /** 更换主手或连接时清掉余段，避免换回同款或重连后继续结算。保留已付消耗和冷却。 */
  private cancelTechnique(p: Player, now: number): void {
    const state = p.profession;
    state.sequence = undefined;
    state.chargeTarget = undefined;
    state.chargeFollowUntil = undefined;
    const spinning = (state.spin ?? 0) > now;
    state.spin = undefined;
    if (spinning) this.broadcastEffects(p, now);
  }

  /** 割裂：近战命中挂流血，流血期间战士的盾击与旋风斩获得联动增伤。 */
  private useRend(p: Player, now: number): boolean {
    const skill = 'rend' as const, def = SKILLS.rend, state = p.profession;
    const reject = (reason: SkillErrorReason) => { p.conn.send({ t: 'skillError', skill, reason }); return false; };
    const issue = checkGear(p, skill);
    if (issue) return reject(issue);
    if ((state.globalUntil ?? 0) > now) return reject('cooldown');
    if (state.sequence) return this.skillBusy(p, skill, 'motion');
    const target = this.mageTarget(p, p.targetId, now);
    if (!target) return reject('target');
    if (this.evadingMonster(target)) { this.rejectTarget(p, target.id, 'evading'); return false; }
    const radius = target.kind === 'monster' ? target.combatRadius : .45;
    if (Math.hypot(target.x - p.x, target.z - p.z) > attackDistance(p) + radius) return reject('range');
    if (!this.pathfinder.lineOfSight(p.x, p.z, target.x, target.z)) return reject('obstructed');
    this.interactions.cancel(p);
    this.relics.cancel(p);
    this.cancelReload(p);
    p.skillCooldowns[skill] = now + def.cooldownMs;
    state.globalUntil = now + 400;
    const hitDamage = Math.max(1, Math.round(levelDamage(p.stats.damage, p.level) * REND_INITIAL_MULTIPLIER));
    const tickDamage = Math.max(1, Math.round(levelDamage(p.stats.damage, p.level) * REND_TICK_MULTIPLIER));
    const dealt = this.dealDamage(p, target, hitDamage, now, undefined, { technique: 'rend', bleed: true }, 'melee');
    if (dealt !== false && !target.dead) {
      target.bleed = { from: p.id, until: now + def.durationMs, nextAt: now + REND_TICK_MS, damage: tickDamage };
      this.broadcastEffects(target, now);
    }
    p.nextAttackAt = Math.max(p.nextAttackAt, now + p.stats.interval);
    p.lastCombatAt = now;
    this.messages.broadcastNear(p.id, { t: 'technique', id: p.id, skill, target: target.id,
      center: { x: target.x, z: target.z }, at: now });
    this.sendSkillState(p, now);
    this.broadcastEffects(p, now);
    if (this.creditWeekly(p, 'skill')) { this.sendQuests(p); this.checkpoint(p); }
    return true;
  }

  /** 圣光祝福：优先祝福生命比例最低的队友，无队友时祝福自己。 */
  private useBlessing(p: Player, now: number): boolean {
    const skill = 'blessing' as const, def = SKILLS.blessing, state = p.profession;
    const reject = (reason: SkillErrorReason) => { p.conn.send({ t: 'skillError', skill, reason }); return false; };
    if ((state.globalUntil ?? 0) > now) return reject('cooldown');
    if (state.sequence) return this.skillBusy(p, skill, 'motion');
    this.interactions.cancel(p);
    this.relics.cancel(p);
    p.skillCooldowns[skill] = now + def.cooldownMs;
    state.globalUntil = now + 400;
    const mates = this.allies(p).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || a.id - b.id);
    const recipient = mates[0] ?? p;
    recipient.profession.blessing = {
      from: p.id, until: now + def.durationMs,
      damage: KNIGHT_BLESSING_DAMAGE_MULTIPLIER, reduction: KNIGHT_BLESSING_DAMAGE_TAKEN_MULTIPLIER,
    };
    p.lastCombatAt = now;
    this.messages.broadcastNear(p.id, { t: 'technique', id: p.id, skill, target: recipient.id,
      center: { x: p.x, z: p.z }, at: now });
    this.broadcastEffects(recipient, now);
    this.sendSkillState(p, now);
    this.broadcastEffects(p, now);
    if (this.creditWeekly(p, 'skill')) { this.sendQuests(p); this.checkpoint(p); }
    return true;
  }

  /** 猎手急速：短时间缩短攻击间隔并提高游侠技能伤害。 */
  private useHaste(p: Player, now: number): boolean {
    const skill = 'haste' as const, def = SKILLS.haste, state = p.profession;
    const reject = (reason: SkillErrorReason) => { p.conn.send({ t: 'skillError', skill, reason }); return false; };
    const issue = checkGear(p, skill);
    if (issue) return reject(issue);
    if ((state.globalUntil ?? 0) > now) return reject('cooldown');
    if (state.sequence) return this.skillBusy(p, skill, 'motion');
    this.interactions.cancel(p);
    this.relics.cancel(p);
    this.cancelReload(p);
    p.skillCooldowns[skill] = now + def.cooldownMs;
    state.globalUntil = now + 400;
    state.hasteUntil = now + def.durationMs;
    p.lastCombatAt = now;
    this.messages.broadcastNear(p.id, { t: 'technique', id: p.id, skill, center: { x: p.x, z: p.z }, at: now });
    this.sendSkillState(p, now);
    this.broadcastEffects(p, now);
    if (this.creditWeekly(p, 'skill')) { this.sendQuests(p); this.checkpoint(p); }
    return true;
  }

  /** 割裂流血按 2 秒一跳结算；到期、施法者离线或目标死亡时清理。 */
  private tickBleed(target: Character, now: number): void {
    const bleed = target.bleed;
    if (!bleed) return;
    if (target.dead || bleed.until <= now) {
      target.bleed = undefined;
      this.broadcastEffects(target, now);
      return;
    }
    if (now < bleed.nextAt) return;
    const attacker = this.players.get(bleed.from);
    if (!attacker || attacker.dead || attacker.disconnectedUntil !== null) {
      target.bleed = undefined;
      this.broadcastEffects(target, now);
      return;
    }
    bleed.nextAt += REND_TICK_MS;
    this.dealDamage(attacker, target, bleed.damage, now, undefined, { bleed: true }, 'melee');
    if (target.dead || bleed.nextAt >= bleed.until) {
      target.bleed = undefined;
      this.broadcastEffects(target, now);
    }
  }

  private resolveCharge(p: Player, now: number): void {
    const state = p.profession;
    const targetId = state.chargeTarget;
    state.chargeTarget = undefined;
    if (!targetId || p.dead) return;
    const target = this.attackTarget(p, targetId, now);
    if (!target) return;
    const radius = target.kind === 'monster' ? target.combatRadius : .45;
    if (Math.hypot(target.x - p.x, target.z - p.z) > CHARGE_HIT_RANGE + radius ||
      !this.pathfinder.lineOfSight(p.x, p.z, target.x, target.z)) return;
    this.dealDamage(p, target, Math.max(1, Math.round(levelDamage(p.stats.damage, p.level) * CHARGE_DAMAGE_MULTIPLIER)), now,
      undefined, { charge: true }, 'melee');
    if (!target.dead && target.kind === 'monster' && !target.elite && target !== this.boss && !target.relicGuard) {
      target.stunnedUntil = now + CHARGE_STUN_MS;
      target.moving = false;
      this.broadcastEffects(target, now);
    }
    if (!target.dead && p.classId === 'adventurer') state.chargeFollowUntil = now + WARRIOR_CHARGE_FOLLOW_MS;
    p.nextAttackAt = Math.max(p.nextAttackAt, now + p.stats.interval);
    p.lastCombatAt = now;
    if (p.classId === 'adventurer') this.broadcastEffects(p, now);
  }

  private tickTechnique(p: Player, now: number): void {
    const state = p.profession, seq = state.sequence;
    if (!seq || now < seq.next) return;
    const { skill } = seq;
    if (p.dead || p.disconnectedUntil !== null || p.publishedEquipment.mainHand !== seq.weapon ||
      (p.motion && skill !== 'arrowRain')) {
      this.cancelTechnique(p, now);
      return;
    }
    const def = TECHNIQUES[skill];
    const center = skill === 'arrowRain' ? seq.center : p;
    const ranged = p.classId === 'archer';
    let targets: Character[];
    if (skill === 'volleyShot' || skill === 'piercingShot') {
      if (!seq.direction) { state.sequence = undefined; return; }
      targets = this.techniqueShapeTargets(p, skill, seq.direction, now);
      if (!targets.length) { state.sequence = undefined; return; }
    } else {
      const range = def.radius || attackDistance(p);
      targets = this.nearbyTargets(p, center, range, now);
      if (seq.target && skill !== 'arrowRain') {
        const primary = targets.find(t => t.id === seq.target);
        if (!primary) { state.sequence = undefined; return; }
        targets = [primary, ...targets.filter(t => t !== primary)];
      }
    }
    const limit = def.targets;
    const pistol = (skill === 'flurry' || skill === 'multiShot') && isPistol(p.publishedEquipment);
    p.spellLifestealBudget = seq.budget;
    try {
      for (const t of targets.slice(0, limit)) {
        if (p.dead || !this.mageTarget(p, t.id, now)) continue;
        const crit = this.critRandom() < p.stats.critRate;
        const damage = techniqueDamage(p, t, skill, now, this.effectsFor(p), seq.sparkBonus, seq.synergyMultiplier);
        const shoutBonus = skill === 'shieldBash' && p.classId === 'adventurer' && p.battleShoutUntil > now;
        const bleedBonus = (skill === 'shieldBash' || skill === 'whirlwind') && p.classId === 'adventurer' && (t.bleed?.until ?? 0) > now;
        const controlledBonus = p.classId === 'archer' && ((t.stunnedUntil ?? 0) > now || (t.frostUntil ?? 0) > now);
        const haste = p.classId === 'archer' && (p.profession.hasteUntil ?? 0) > now;
        const landed = this.dealDamage(p, t, Math.round(damage * (crit ? p.stats.critDamage : 1)), now, undefined,
          { technique: skill, ...(crit ? { crit: true } : {}),
            ...(pistol ? { pistolShot: seq.remaining === def.count && t.id === seq.target ? 'primary' : 'extra' } : {}),
            ...(skill === 'flurry' && !pistol ? { flurryIndex: def.count - seq.remaining } : {}),
            ...(seq.sparkBonus ? { overcharge: true } : {}),
            ...(shoutBonus ? { shoutBonus: true } : {}),
            ...(bleedBonus ? { bleedBonus: true } : {}),
            ...(controlledBonus ? { controlledBonus: true } : {}),
            ...(haste ? { haste: true } : {}) }, skill === 'arrowRain' ? 'ground' : ranged ? 'ranged' : 'melee');
        if (landed !== false && !t.dead && skill === 'shieldBash' && t.kind === 'monster' && !t.elite && t !== this.boss && !t.relicGuard) {
          t.stunnedUntil = now + 1000;
          t.moving = false;
          this.broadcastEffects(t, now);
        }
      }
    } finally { seq.budget = p.spellLifestealBudget; p.spellLifestealBudget = undefined; }
    seq.next += def.interval;
    if (--seq.remaining <= 0) state.sequence = undefined;
  }

  private tickProfession(p: Player, now: number): void {
    if (p.dead || p.disconnectedUntil !== null) return;
    const s = p.profession;
    if (s.sequence) this.tickTechnique(p, now);
    if (s.flow && !p.lootWrites && now >= s.flow.next) {
      this.gainMana(p, maxMana(p.classId, p.level, p.activePoints) * .05);
      s.flow.next += 1000;
      if (--s.flow.remaining <= 0) s.flow = undefined;
      this.sendMana(p);
    }
    if (p.classId === 'archer' && now >= p.nextManaRegenAt) {
      p.nextManaRegenAt = now + 1000;
      setFocus(p, p.focus + 4);
    }
  }

  private protect(p: Player, damage: number, pvp: boolean, now: number): number {
    const s = p.profession;
    if (!s.shields) return damage;
    for (const kind of ['pledge','bastion'] as const) {
      const shield = s.shields[kind];
      if (!shield || shield.until <= now) continue;
      if (shield.from !== p.id && this.duels.opponentId(p.id)) continue;
      const absorbed = Math.min(damage, Math.floor(shield.amount / (pvp ? 2 : 1)));
      damage -= absorbed;
      shield.amount -= absorbed * (pvp ? 2 : 1);
      if (shield.amount <= 0) delete s.shields[kind];
      if (absorbed) this.broadcastEffects(p, now);
    }
    return damage;
  }

  private sendMana(p: Player): void {
    if (p.classId === 'archer' && !p.lootWrites) p.conn.send({ t: 'focusState', focus: p.focus });
    if (p.classId === 'mage' && !p.lootWrites) p.conn.send({ t: 'manaState', mana: p.mana, maxMana: maxMana(p.classId, p.publishedLevel, p.activePoints) });
  }

  cancelCast(id: number, now = this.clock, castId?: number): void {
    const p = this.players.get(id), cast = p?.mageCast;
    if (!p || !cast || (castId !== undefined && castId !== cast.id)) return;
    p.mageCast = undefined;
    p.spellReadyAt = Math.max(p.spellReadyAt, now + MAGE.cancelRecoveryMs);
    this.stats.spellsCancelled++;
    this.messages.broadcastNear(id, { t: 'castState', id, castId: cast.id, cast: null });
    this.sendSkillState(p, now);
  }

  private mageTarget(p: Player, id: number, now: number): Character | undefined {
    const target = this.attackTarget(p, id, now);
    if (!target || target === p || this.evadingMonster(target) ||
      (target.kind === 'monster' && (this.inSafeZone(p.x, p.z) || this.inSafeZone(target.x, target.z)))) return;
    return target;
  }

  private useMageSpell(p: Player, skill: MageSpell, now: number): boolean {
    const reject = (reason: SkillErrorReason) => { p.conn.send({ t: 'skillError', skill, reason }); return false; };
    const def = SKILLS[skill];
    if (now < p.spellReadyAt) return reject('cooldown');
    if (now < p.firearmBlockedUntil) return this.skillBusy(p, skill, 'item');
    if (this.interactions.busy(p.id)) return this.skillBusy(p, skill, 'interaction');
    let target: Character | undefined;
    const staffBonusRange = staffSpec(p.publishedEquipment)?.spellRange ?? 0;
    if (skill === 'manaFlow') {
      if (p.mana >= maxMana(p.classId, p.level, p.activePoints)) return reject('manaFull');
      this.interactions.endVillageRest(p);
      p.profession.flow = { next: now + 1000, remaining: 5 };
      p.spellReadyAt = now + MAGE.globalCooldownMs;
      p.skillCooldowns[skill] = now + def.cooldownMs;
      this.messages.broadcastNear(p.id, { t:'technique', id:p.id, skill, center:{x:p.x,z:p.z}, at:now });
      this.sendSkillState(p, now);
      this.broadcastEffects(p, now);
      if (this.creditWeekly(p, 'skill') || p.questUpdatePending) { this.sendQuests(p); this.checkpoint(p); }
      return true;
    }
    if (skill !== 'arcaneShield') {
      if (!isStaff(p.publishedEquipment)) return reject('weapon');
      target = this.mageTarget(p, p.targetId, now);
      if (!target || Math.hypot(target.x - p.x, target.z - p.z) > MAGE.range + staffBonusRange + (target.kind === 'monster' ? target.combatRadius : 0) ||
        !this.pathfinder.lineOfSight(p.x, p.z, target.x, target.z)) return reject('target');
    }
    if (def.castMs && (p.moving || p.path || p.pendingTarget || p.pathJobSeq !== null || p.queued)) return reject('moving');
    const duel = target?.kind === 'player' ? Boolean(this.duels.pair(p.id, target.id, now)) : false;
    const cost = this.mageManaCost(p, skill, now, target?.kind === 'player', duel);
    if (p.mana < cost) return reject('mana');
    this.interactions.cancel(p); this.relics.cancel(p); this.cancelReload(p);
    this.stats.spellsStarted++;
    if (skill === 'arcaneBurst' || skill === 'starfall' || skill === 'frostStorm') {
      p.mageCast = { id: this.nextMageCastId++, skill, start: now, until: now + def.castMs!, center: { x: target!.x, z: target!.z }, cost };
      p.spellReadyAt = now + MAGE.globalCooldownMs;
      this.messages.broadcastNear(p.id, { t: 'castState', id: p.id, castId: p.mageCast.id, cast: p.mageCast });
      this.sendSkillState(p, now);
    } else this.releaseMageSpell(p, skill, now, target ? { x: target.x, z: target.z } : p, target ? [target] : [], cost);
    return true;
  }

  private releaseMageSpell(p: Player, skill: MageSpell, now: number, center: Point, targets: Character[],
    manaCost = SKILLS[skill].manaCost!): void {
    p.mana -= manaCost;
    p.skillCooldowns[skill] = now + SKILLS[skill].cooldownMs;
    p.spellReadyAt = now + MAGE.globalCooldownMs;
    p.nextAttackAt = Math.max(p.nextAttackAt, now + p.stats.interval);
    p.firearmBlockedUntil = Math.max(p.firearmBlockedUntil, p.spellReadyAt);
    this.stats.spellsCompleted++;
    this.messages.broadcastNear(p.id, { t: 'spellRelease', id: p.id, skill, from: { x: p.x, z: p.z }, to: { x: center.x, z: center.z },
      ...(isStaff(p.publishedEquipment) ? { staff: true as const } : {}) });
    if (skill === 'arcaneShield') {
      const shieldBonus = this.setActive(p, 'moonveil', 4) ? SET_MOON_SHIELD_BONUS : 0;
      const durationBonus = this.setActive(p, 'moonveil', 4) ? SET_MOON_SHIELD_DURATION_MS : 0;
      p.shieldAmount = Math.round(p.maxHp * (MAGE.shieldFraction + shieldBonus));
      p.shieldUntil = now + SKILLS.arcaneShield.durationMs + durationBonus;
      this.broadcastEffects(p, now);
    } else {
      p.lastCombatAt = now;
      p.spellLifestealBudget = Math.floor(p.maxHp * .04);
      const landedHits: { target: Character; amount: number; pvp: boolean }[] = [];
      let critRefund = false;
      try {
        for (const target of targets) {
          // 前一个目标可能结束了切磋，必须逐个重新检查敌对关系。
          if (!this.mageTarget(p, target.id, now)) continue;
          const duel = target.kind === 'player' ? this.duels.pair(p.id, target.id, now) : undefined;
          const pvp = target.kind === 'player';
          const effects = talentEffects(p.classId, p.talents);
          const multiplier = skill === 'fireBolt' ? MAGE.fireDamage : skill === 'frostBolt' ? MAGE.frostDamage
            : skill === 'starfall' ? 2.5 : skill === 'frostStorm' ? 2 : MAGE.burstDamage;
          let amount = levelDamage(p.stats.damage, p.level) * multiplier * (pvp ? skill === 'starfall' || skill === 'frostStorm' ? .75 : MAGE.pvpDamage : 1);
          const frost = p.profession.frostHit;
          const frostFire = skill === 'fireBolt' && frost?.target === target.id && frost.until > now;
          if (frostFire) amount *= 1.2;
          if (skill !== 'arcaneBurst' && p.moving) amount *= MOVING_STAFF_DAMAGE_MULTIPLIER;
          amount *= (1 + this.spellPower(p, skill, now, pvp, Boolean(duel))) * (1 + effects.damagePct);
          const critical = this.critRandom() < this.spellCritChance(p, now, pvp, Boolean(duel));
          if (critical) amount *= this.spellCritDamage(p);
          const rounded = Math.max(1, Math.round(amount));
          const dealt = this.dealDamage(p, target, rounded, now, undefined,
            { spell: skill, ...(critical ? { crit: true as const } : {}),
              ...(frostFire ? { comboStep: true as const } : {}) },
            SKILLS[skill].castMs ? 'ground' : 'ranged');
          if (dealt === false) continue;
          if (skill === 'frostBolt' && p.level >= 20) p.profession.frostHit = { target: target.id, until: now + 4000 };
          if (critical && p.level >= 25 && !critRefund) { this.gainMana(p, 5); critRefund = true; }
          this.stats.spellHits++;
          landedHits.push({ target, amount: dealt, pvp });
          if (!target.dead && (skill === 'frostBolt' || skill === 'frostStorm') &&
            !(target.kind === 'monster' && target.monsterKind === 'ancientDragon') &&
            (!duel || this.duels.pair(p.id, target.id, now))) {
            target.frostUntil = now + (pvp ? MAGE.frostPlayerMs : MAGE.frostMonsterMs) * (1 + effects.controlPct);
            this.broadcastEffects(target, now);
          }
        }
      } finally { p.spellLifestealBudget = undefined; }
      // 全额吸收仍算命中，但该目标没有实际扣血，不能再消耗它的护盾或触发最低 1 点回响。
      if (skill === 'arcaneBurst' && this.setActive(p, 'riftweaver', 5) && landedHits.length >= SET_RIFT_ECHO_MIN_TARGETS) {
        for (const hit of landedHits) {
          if (hit.target.dead || hit.amount === 0) continue;
          const echo = Math.max(1, Math.round(hit.amount * (hit.pvp ? SET_RIFT_ECHO_PVP_DAMAGE_MULTIPLIER : SET_RIFT_ECHO_DAMAGE_MULTIPLIER)));
          const dealt = this.applySetDamage(p, hit.target, echo, now, 'riftEcho');
          if (dealt > 0) this.setFx(p, 5, 'riftEcho', dealt);
        }
      }
    }
    this.sendMana(p); this.sendSkillState(p, now);
  }

  private gainMana(p: Player, amount: number): void {
    p.mana = Math.min(maxMana(p.classId, p.level, p.activePoints), p.mana + amount);
  }

  private tickMage(p: Player, now: number): void {
    if (p.frostUntil && p.frostUntil <= now) { p.frostUntil = undefined; this.broadcastEffects(p, now); }
    if (p.shieldUntil && p.shieldUntil <= now) {
      p.shieldUntil = p.shieldAmount = 0; this.broadcastEffects(p, now);
    }
    if (p.dead || p.disconnectedUntil !== null || p.classId !== 'mage') return;
    if (!p.lootWrites && now >= p.nextManaRegenAt) {
      p.nextManaRegenAt = now + 1000;
      const old = p.mana;
      p.mana = Math.min(maxMana(p.classId, p.level, p.activePoints), p.mana +
        (now - p.lastCombatAt >= REGEN_DELAY_MS ? MAGE.idleRegen : MAGE.combatRegen) + p.stats.mage.manaRegen);
      if (p.mana !== old) this.sendMana(p);
    }
    const cast = p.mageCast;
    if (!cast || now < cast.until) return;
    if (p.lootWrites || p.motion || p.moving || p.path || !isStaff(p.publishedEquipment) ||
      !this.pathfinder.lineOfSight(p.x, p.z, cast.center.x, cast.center.z)) { this.cancelCast(p.id, now); return; }
    const radius = cast.skill === 'starfall' || cast.skill === 'frostStorm' ? 5 : MAGE.burstRadius + (this.setActive(p, 'riftweaver', 4) ? SET_RIFT_RADIUS_BONUS : 0);
    const targets: Character[] = [];
    for (const cell of this.aoi.neighbors(this.aoi.cellAt(cast.center.x, cast.center.z))) for (const id of this.aoi.idsIn(cell)) {
      const target = this.mageTarget(p, id, now);
      if (target && Math.hypot(target.x - cast.center.x, target.z - cast.center.z) <= radius + (target.kind === 'monster' ? target.combatRadius : 0) &&
        this.pathfinder.lineOfSight(cast.center.x, cast.center.z, target.x, target.z) &&
        this.pathfinder.lineOfSight(p.x, p.z, target.x, target.z)) targets.push(target);
    }
    targets.sort((a, b) => Math.hypot(a.x - cast.center.x, a.z - cast.center.z) - Math.hypot(b.x - cast.center.x, b.z - cast.center.z) || a.id - b.id);
    const selected = targets.slice(0, cast.skill === 'starfall' || cast.skill === 'frostStorm' ? 6 : MAGE.burstTargets + (this.setActive(p, 'riftweaver', 4) ? SET_RIFT_TARGET_BONUS : 0));
    const pvp = selected.some(target => target.kind === 'player');
    const duel = selected.some(target => target.kind === 'player' && this.duels.pair(p.id, target.id, now));
    const cost = cast.cost ?? this.mageManaCost(p, cast.skill, now, pvp, duel);
    if (p.mana < cost) { this.cancelCast(p.id, now); return; }
    p.mageCast = undefined;
    this.messages.broadcastNear(p.id, { t: 'castState', id: p.id, castId: cast.id, cast: null });
    this.releaseMageSpell(p, cast.skill, now, cast.center, selected, cost);
  }

  private skillDestination(e: Character, direction: Point, distance: number, repel: boolean): Point {
    const finder = e.kind === 'monster' ? this.monsterPathfinder : this.pathfinder;
    const village = repel && e.kind === 'player' && e.faction ? villageAt(this.villages, e.x, e.z) : undefined;
    const invaded = village && e.kind === 'player' && village.faction !== e.faction ? village : undefined;
    return straightMotionDestination(e, direction, distance, (x, z, nx, nz) => finder.lineOfSight(x, z, nx, nz),
      repel ? point => {
        const nextVillage = villageAt(this.villages, point.x, point.z);
        // 已经入侵的玩家可在当前村内被推开或推出；不能从外面推进新的村区。
        return !!nextVillage && nextVillage !== invaded;
      } : undefined);
  }

  private startCombatMotion(e: Character, to: Point, skill: CombatMotion['skill'], now: number): void {
    if (e.kind === 'player') {
      // 位移只暂停追击与攻击，保留选敌意图，避免与在途的选敌请求相互覆盖。
      this.stopPlayer(e, 'motion'); this.cancelReload(e); this.interactions.cancel(e);
    } else { e.path = null; e.nextPathAt = now; }
    e.motion = { skill, from: { x: e.x, z: e.z }, to, start: now, until: now + SKILLS[skill].durationMs };
    if (e.kind === 'player') {
      e.staffStillSince = now;
      e.keyboardSettledThrough = Math.max(e.keyboardSettledThrough, e.motion.until);
    }
    e.moving = true;
    this.messages.broadcastNear(e.id, { t: 'combatMotion', id: e.id, motion: e.motion });
  }

  private updateCombatMotion(e: Character, now: number): void {
    const motion = e.motion;
    if (!motion) return;
    Object.assign(e, sampleCombatMotion(motion, now));
    e.moving = now < motion.until;
    if (!e.moving) {
      e.motion = undefined;
      // 位移期间不换目标，结束后立刻按最新仇恨重选，不等下一次决策。
      if (e.kind === 'monster') e.nextThinkAt = 0;
      if (e.kind === 'player' && motion.skill === 'charge') this.resolveCharge(e, now);
    }
    this.view.afterMove(e);
    if (!e.moving && e.kind === 'player' && motion.skill === 'jump') {
      const target = e.jumpMoveTarget;
      e.jumpMoveTarget = undefined;
      if (target && this.moveTo(e.id, target.x, target.z, now, target.keyboardAt !== undefined)) {
        e.jumpLandedAt = motion.until;
        e.keyboardAt = target.keyboardAt;
      }
    }
  }

  private nearQuestPoint(p: Player, point: Point): boolean {
    return Math.hypot(point.x - p.x, point.z - p.z) <= QUEST_INTERACTION_RANGE &&
      this.pathfinder.lineOfSight(p.x, p.z, point.x, point.z);
  }

  private contractComplete(progress: ContractProgress, offer: ContractOffer): boolean {
    return progress.count >= offer.required;
  }

  private refreshSupplyProgress(p: Player): boolean {
    let changed = false;
    const offers = questSnapshot(p.quests, p.characterId, p.level).offers;
    const totals = bagTotals(p.bag);
    for (const progress of p.quests.active) {
      const offer = offers[progress.slot];
      if (offer?.kind !== 'supply' || !offer.item) continue;
      const count = Math.min(offer.required, totals[offer.item] ?? 0);
      if (progress.count !== count) { progress.count = count; changed = true; }
    }
    return changed;
  }

  /** 永久敏捷改变时装备可用的余量也会改变。只截断超限值，不因加点或换装回复生命、法力。 */
  private refreshAttributes(p: Player): void {
    p.equipmentPoints = equipmentAttributes(p.classId, p.attributes, p.publishedEquipment, p.publishedGem);
    p.activePoints = sumAttributes(p.attributes, p.equipmentPoints);
    const oldMax = p.maxHp;
    p.maxHp = playerMaxHp(p.level, p.classId, p.activePoints);
    p.hp = Math.min(p.hp, p.maxHp);
    p.mana = Math.min(p.mana, maxMana(p.classId, p.level, p.activePoints));
    if (oldMax !== p.maxHp) this.messages.broadcastNear(p.id, { t: 'maxHpChanged', id: p.id,
      maxHp: playerMaxHp(p.publishedLevel, p.classId, p.activePoints) });
  }

  private sendAttributes(p: Player, requestId?: number): void {
    p.conn.send({ t: 'attributeState', classId: p.classId, level: p.publishedLevel, allocation: { ...p.attributes },
      ...(p.publishedGem && { weaponGem: p.publishedGem }),
      ...attributeStats(p.classId, p.publishedLevel, p.attributes, p.equipmentPoints),
      ...(requestId !== undefined && { requestId }) });
  }

  private sendTalents(p: Player, requestId?: number): void {
    const spent = Object.values(p.talents.investment).reduce((sum, rank) => sum + (rank || 0), 0);
    const maxPoints = talentPointsForLevel(p.publishedLevel);
    const message: TalentStateMessage = {
      t: 'talentState', classId: p.classId, level: p.publishedLevel,
      spec: p.talents.spec, investment: { ...p.talents.investment },
      spent, available: Math.max(0, maxPoints - spent), revision: p.talents.revision,
      learned: [...p.learnedSkills],
      ...(requestId !== undefined && { requestId }),
    };
    p.conn.send(message);
  }

  /** 天赋变更只在数据库确认后生效；属性和护甲上限按新状态重算，不回填生命或法力。 */
  private applyTalents(p: Player, next: TalentState): void {
    p.talents = { spec: next.spec, investment: { ...next.investment }, revision: next.revision };
    const effects = talentEffects(p.classId, p.talents);
    p.attributes = { ...sumAttributes(autoAttributesForLevel(p.classId, p.level), effects.attributes), revision: next.revision };
    p.learnedSkills = new Set(learnedSkills(p.classId, p.talents));
    this.refreshAttributes(p);
    p.stats = combatStats(p.publishedEquipment, p.publishedAffixes, p.publishedEnhance, p.classId, p.publishedLevel, effects.armorPct);
  }

  private talentBusy(p: Player, now: number, reject: (text: string) => void): boolean {
    if (p.dead || p.moving || p.motion || p.path || p.pendingTarget || p.queued || p.pathJobSeq !== null ||
      this.keyboardSteps.has(p) || now - p.lastCombatAt < REGEN_DELAY_MS ||
      now - p.lastPvpAt < PVP_DISCONNECT_MS || this.duels.opponentId(p.id)) {
      reject('请在存活、脱战并站定后学习天赋。');
      return true;
    }
    if (p.mageCast || p.profession.sequence || this.interactions.busy(p.id) || this.relics.channeling(p) ||
      p.firearm.reloadUntil !== null) {
      reject('请先完成当前动作。');
      return true;
    }
    if (p.lootWrites || p.level !== p.publishedLevel || p.dragonClaims.size || this.military.ledger.busy(p.characterId)) {
      reject('正在保存角色，请稍后再试。');
      return true;
    }
    return false;
  }

  resetTalents(id: number, msg: import('@mmo/shared').ResetTalents, now = this.clock): void {
    const p = this.players.get(id);
    if (!p || p.disconnectedUntil !== null) return;
    const { conn } = p, { requestId } = msg;
    if (requestId <= (this.talentRequests.get(conn) ?? 0)) return;
    this.talentRequests.set(conn, requestId);
    const reject = (text: string) => { if (p.conn === conn) conn.send({ t: 'talentError', requestId, text }); };
    if (!p.talentStrict) return reject('当前角色使用旧技能规则，无法学习天赋。');
    if (this.talentBusy(p, now, reject)) return;
    if (msg.revision !== p.talents.revision) {
      this.sendTalents(p);
      return reject('天赋状态已变化，请重新学习。');
    }
    if (talentSpent(p.talents) <= 0) return reject('当前没有已投入的天赋点。');
    const next: TalentState = { spec: null, investment: {}, revision: p.talents.revision + 1 };
    this.transferLoot(p, { kind: 'talents', classId: p.classId, revision: p.talents.revision,
      spec: null, investment: {} }, now, (_id, _at, conflict) => {
      if (conflict) {
        this.applyTalents(p, conflict);
        this.sendTalents(p);
        this.sendAttributes(p);
        reject('天赋状态已变化，请重新学习。');
        return;
      }
      this.applyTalents(p, next);
      this.sendTalents(p, p.conn === conn ? requestId : undefined);
      this.sendAttributes(p);
    });
  }

  learnTalent(id: number, msg: import('@mmo/shared').LearnTalent, now = this.clock): void {
    const p = this.players.get(id);
    if (!p || p.disconnectedUntil !== null) return;
    const { conn } = p, { requestId } = msg;
    if (requestId <= (this.talentRequests.get(conn) ?? 0)) return;
    this.talentRequests.set(conn, requestId);
    const reject = (text: string) => { if (p.conn === conn) conn.send({ t: 'talentError', requestId, text }); };
    if (!p.talentStrict) return reject('当前角色使用旧技能规则，无法学习天赋。');
    if (this.talentBusy(p, now, reject)) return;
    if (msg.revision !== p.talents.revision) {
      this.sendTalents(p);
      return reject('天赋状态已变化，请重新学习。');
    }
    const problem = learnTalentProblem(p.classId, p.publishedLevel, p.talents, msg.nodeId, msg.count);
    if (problem) return reject(problem);
    const current = nodeRank(p.talents, msg.nodeId);
    const investment = { ...p.talents.investment, ...(current + msg.count > 0 && { [msg.nodeId]: current + msg.count }) };
    const next: TalentState = {
      spec: dominantTalentSpec(p.classId, investment), revision: p.talents.revision + 1, investment,
    };
    this.transferLoot(p, { kind: 'talents', classId: p.classId, revision: p.talents.revision,
      spec: next.spec, investment: next.investment }, now, (_id, _at, conflict) => {
      if (conflict) {
        this.applyTalents(p, conflict);
        this.sendTalents(p);
        this.sendAttributes(p);
        reject('天赋状态已变化，请重新学习。');
        return;
      }
      this.applyTalents(p, next);
      this.sendTalents(p, p.conn === conn ? requestId : undefined);
      this.sendAttributes(p);
    });
  }

  autoLearnTalents(id: number, msg: import('@mmo/shared').AutoLearnTalents, now = this.clock): void {
    const p = this.players.get(id);
    if (!p || p.disconnectedUntil !== null) return;
    const { conn } = p, { requestId } = msg;
    if (requestId <= (this.talentRequests.get(conn) ?? 0)) return;
    this.talentRequests.set(conn, requestId);
    const reject = (text: string) => { if (p.conn === conn) conn.send({ t: 'talentError', requestId, text }); };
    if (!p.talentStrict) return reject('当前角色使用旧技能规则，无法学习天赋。');
    if (this.talentBusy(p, now, reject)) return;
    if (msg.revision !== p.talents.revision) {
      this.sendTalents(p);
      return reject('天赋状态已变化，请重新学习。');
    }
    if (talentAvailable(p.classId, p.publishedLevel, p.talents) <= 0) return reject('没有可用的天赋点。');
    const learned = autoLearnTalentState(p.classId, p.publishedLevel, p.talents);
    if (!learned) return reject('没有可学习的推荐天赋。');
    const next: TalentState = {
      spec: dominantTalentSpec(p.classId, learned.investment), investment: { ...learned.investment }, revision: p.talents.revision + 1,
    };
    this.transferLoot(p, { kind: 'talents', classId: p.classId, revision: p.talents.revision,
      spec: next.spec, investment: next.investment }, now, (_id, _at, conflict) => {
      if (conflict) {
        this.applyTalents(p, conflict);
        this.sendTalents(p);
        this.sendAttributes(p);
        reject('天赋状态已变化，请重新学习。');
        return;
      }
      this.applyTalents(p, next);
      this.sendTalents(p, p.conn === conn ? requestId : undefined);
      this.sendAttributes(p);
    });
  }

  private sendProgression(p: Player): void {
    if (p.dragonClaims.size || p.level !== p.publishedLevel) return;
    p.conn.send({ t: 'progression', level: p.level, xp: p.xp });
    this.sendMana(p);
  }

  private sendQuests(p: Player): void {
    refreshWeeklyState(p.quests.weekly, p.level);
    refreshWeeklyBoard(p.quests.weekly, p.characterId, p.level);
    if (p.lootWrites) {
      p.questUpdatePending = true;
      return;
    }
    p.questUpdatePending = false;
    this.refreshSupplyProgress(p);
    this.refreshWeeklyProgress(p);
    p.conn.send({ t: 'quests', state: questSnapshot(p.quests, p.characterId, p.level) });
    p.conn.send({ t: 'festivalWorld', sparks: this.festivalWorldSparks });
  }

  private sendSkillState(p: Player, now: number): void {
    const cooldowns: Partial<Record<SkillId, number>> = {};
    for (const skill of Object.keys(SKILLS) as SkillId[]) {
      const until = p.skillCooldowns[skill];
      if (until && until > now) cooldowns[skill] = until;
    }
    p.conn.send({ t: 'skillState', cooldowns, ...(p.classId === 'mage' ? { spellReadyAt: p.spellReadyAt } : {}), effects: activeEffects(p, now) });
  }

  private broadcastEffects(p: Character, now: number): void {
    this.messages.broadcastNear(p.id, { t: 'effects', id: p.id, effects: activeEffects(p, now) });
  }

  private checkpoint(p: Player): void {
    this.persistence?.save(p.characterId, this.getSaveState(p.id)!);
  }

  useItem(id: number, item: ItemId, now: number, index?: number): boolean {
    const p = this.players.get(id);
    const def = ITEMS[item];
    if (!p || p.dead || p.lootWrites || !def.usable || now < p.nextPotionAt) return false;
    if (def.manaRestore && (p.classId !== 'mage' || p.mana >= maxMana(p.classId, p.level, p.activePoints))) return false;
    if ((def.heal || def.useEffect === 'rations') && p.hp >= p.maxHp) return false;
    if (item === 'bandage' && (p.path || p.pendingTarget || p.moving || now - p.lastCombatAt < REGEN_DELAY_MS)) return false;
    if (def.useEffect === 'rations' && now - p.lastCombatAt < REGEN_DELAY_MS) return false;
    let treasure: Point | undefined;
    if (def.useEffect === 'treasure') {
      treasure = this.map.sites?.objects
        .filter(o => o.kind === 'chest' && this.interactions.chests.get(o.id)?.phase === 'ready'
          && (!CHESTS[o.chest!].key || (bagTotals(p.bag)[CHESTS[o.chest!].key!] ?? 0) > 0))
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]?.at;
      if (!treasure) { p.conn.send({ t: 'useError', item, reason: 'noTreasure' }); return false; }
    }
    if (!takeFromBag(p.bag, item, 1, index)) return false;
    this.cancelCast(p.id, now);
    this.interactions.cancel(p);
    this.relics.cancel(p);
    this.cancelReload(p);
    p.firearmBlockedUntil = Math.max(p.firearmBlockedUntil, now + ITEM_USE_LOCKOUT_MS);
    let healAmount = 0;
    if (def.manaRestore) {
      const restored = Math.round(def.manaRestore * (1 + p.stats.mage.manaPotionBonus));
      p.mana = Math.min(maxMana(p.classId, p.level, p.activePoints), p.mana + restored); this.stats.manaPotionsUsed++;
    } else if (def.heal) {
      const amount = Math.min(def.heal, p.maxHp - p.hp);
      p.hp += amount;
      healAmount = amount;
      this.addHealThreat(p, p, amount, now);
    } else if (def.useEffect === 'rations') {
      p.rationsUntil = now + 10_000;
      p.nextRationAt = now + 1_000;
    } else if (def.useEffect === 'fireResist') {
      p.fireResistUntil = now + 30_000;
    }
    p.nextPotionAt = now + POTION_COOLDOWN_MS;
    if (treasure) this.transferLoot(p, { kind: 'inventory' }, now, () => {
      p.conn.send({ t: 'treasureHint', x: treasure.x, z: treasure.z, until: now + 60_000 });
    });
    else if (def.useEffect === 'rations' || def.useEffect === 'fireResist') {
      const until = def.useEffect === 'rations' ? p.rationsUntil! : p.fireResistUntil!;
      this.transferLoot(p, { kind: 'inventory' }, now, () => p.conn.send({ t: 'itemEffect', item, until }));
    }
    else this.commitInventory(p);
    if (healAmount) {
      // 绷带、食物与治疗药水共用回血逻辑，只有药水需要播放举瓶动作。
      const potion = item === 'potion' || item === 'greater_potion' || item === 'concentrated_potion';
      this.messages.broadcastNear(id, { t: 'heal', id, amount: healAmount, ...(potion ? { source: 'potion' as const } : {}) });
    }
    return true;
  }

  equip(id: number, item: ItemId, index?: number, requestId?: number): boolean {
    const p = this.players.get(id);
    if (!p) return false;
    // 同款互换后原格物品编号不变，重放会换回旧装备。回执只发给原连接。
    const requests = this.equipRequests.get(p.conn) ?? { last: 0 };
    if (requestId !== undefined) {
      if (requestId <= requests.last) return false;
      requests.last = requestId;
      this.equipRequests.set(p.conn, requests);
    }
    const mainBefore = p.equipment.mainHand;
    if (p.dead || p.lootWrites || !canEquip(p.classId, p.publishedLevel, item, p.military?.rank) ||
      !equipFromBag(p.bag, p.equipment, p.equipmentAffixes, item, index, p.equipmentEnhance, p.socket)) {
      if (requestId !== undefined) p.conn.send({ t: 'equipError', requestId,
        reason: p.dead ? 'dead' : p.lootWrites ? 'busy' : 'unavailable' });
      return false;
    }
    this.cancelCast(p.id);
    this.cancelReload(p);
    if (ITEMS[item].slot === 'mainHand' || p.equipment.mainHand !== mainBefore) this.mainHandChanged(p);
    this.commitInventory(p, () => {
      if (requestId !== undefined) requests.confirmed = requestId;
      this.sendFirearmState(p);
    });
    return true;
  }

  unequip(id: number, slot: EquipSlot = 'mainHand', expected?: ItemId): boolean {
    const p = this.players.get(id);
    const mainBefore = p?.equipment.mainHand;
    if (!p || p.dead || p.lootWrites ||
      !unequipToBag(p.bag, p.equipment, p.equipmentAffixes, slot, expected, p.equipmentEnhance, p.socket)) return false;
    this.cancelCast(p.id);
    this.cancelReload(p);
    if (p.equipment.mainHand !== mainBefore) this.mainHandChanged(p);
    this.commitInventory(p, () => this.sendFirearmState(p));
    return true;
  }

  /** 换装成功时立即打断余段，不能等到下一段再比较物品编号，同款也可能是另一件。 */
  private mainHandChanged(p: Player): void {
    this.cancelTechnique(p, this.clock);
    p.firearm.charge = 0;
    p.firearm.chargeUntil = null;
    p.staffStillSince = this.clock;
  }

  sortInventory(id: number): void {
    const p = this.players.get(id);
    if (!p || p.dead || p.lootWrites) return;
    const before = p.bag.slots;
    sortBag(p.bag);
    if (before.length === p.bag.slots.length && p.bag.slots.every((slot, i) =>
      before[i]?.item === slot?.item && before[i]?.count === slot?.count &&
      before[i]?.gem === slot?.gem && (before[i]?.enhance ?? 0) === (slot?.enhance ?? 0) && sameAffixes(before[i]?.affixes, slot?.affixes))) {
      this.sendInventory(p);
    } else this.commitInventory(p);
  }

  /** 只交换两个完整格子。无效请求也回发权威背包，让客户端结束等待状态。 */
  swapInventory(id: number, from: number, to: number): boolean {
    const p = this.players.get(id);
    if (!p) return false;
    if (p.lootWrites) return false;
    if (p.dead || !swapBagSlots(p.bag, from, to)) {
      this.sendInventory(p);
      return false;
    }
    this.commitInventory(p);
    return true;
  }

  discard(id: number, request: DiscardRequest, now: number): boolean {
    const p = this.players.get(id), key = readDiscardRequestId(request.requestId);
    if (!p || !key) return false;
    const previous = this.discardRequests.get(p.conn);
    // 同一连接不允许换会话前缀或倒退序号，重复请求不会再次扣物品或重复确认。
    if (previous && (previous.session !== key.session || key.sequence <= previous.sequence)) return false;
    this.discardRequests.set(p.conn, key);
    const reject = (reason: DiscardErrorReason): false => {
      p.conn.send({ t: 'discardError', requestId: request.requestId, reason });
      return false;
    };
    if (p.dead) return reject('dead');
    if (p.lootWrites) return reject('busy');
    if (p.path || p.moving || p.pendingTarget || p.queued || p.pathJobSeq !== null) return reject('moving');
    if (now - p.lastCombatAt < REGEN_DELAY_MS || now - p.lastPvpAt < PVP_DISCONNECT_MS) return reject('combat');
    if (now < p.nextDiscardAt) return reject('cooldown');
    const bag = prepareDiscard(p.bag, request);
    if (!bag) return reject('changed');
    const point = discardPosition(this.map, p, (x, z) => this.pathfinder.lineOfSight(p.x, p.z, x, z));
    if (!point) return reject('noSpace');
    p.nextDiscardAt = now + DISCARD_COOLDOWN_MS;
    const discarded = p.bag.slots[request.index];
    p.bag = bag;
    const stack: LootStack = { ownerId: p.characterId, item: request.item, count: request.count,
      ...(discarded?.affixes?.length ? { affixes: [...discarded.affixes] } : {}),
      ...(discarded?.gem && { gem: discarded.gem }),
      ...(discarded?.enhance ? { enhance: discarded.enhance } : {}),
      ...point, exclusiveMs: 0, lifetimeMs: DROP_LIFETIME_MS };
    this.transferLoot(p, { kind: 'discard', stacks: [stack] }, now, (transferId, settledAt) => {
      this.restoreLoot({ ...stack, key: lootKey(transferId, stack.item), settledAt,
        publicAt: settledAt, expiresAt: settledAt + DROP_LIFETIME_MS });
      p.discarded = { requestId: request.requestId, item: request.item, count: request.count };
    });
    return true;
  }

  /**
   * 玩家向商人买 count 个 item，返回是否买成了。
   * 要活着、站在商人旁边、金币够、背包放得下；要么全买成，要么一个都不买。
   */
  buy(id: number, item: ItemId, count: number): boolean {
    const p = this.players.get(id);
    if (!p || !this.canTrade(p) || buyProblem(bagTotals(p.bag), item, count, p.bag.slots) !== null) return false;
    p.bag.gold -= ITEMS[item].buyPrice! * count;
    this.growth.gold(p, 'shop', -ITEMS[item].buyPrice! * count);
    this.growth.produced(p, 'shop', item, count);
    putInBag(p.bag, item, count);
    this.stats.bought += count;
    this.commitInventory(p);
    return true;
  }

  /** 玩家把背包里的物品卖给商人；右键出售可以指定准确的格子。 */
  sell(id: number, item: ItemId, count: number, index?: number, expectedEnhance = 0): boolean {
    const p = this.players.get(id);
    if (!p || !this.canTrade(p) || sellProblem(bagTotals(p.bag), item, count) !== null) return false;
    const stack = index === undefined ? null : p.bag.slots[index];
    if (ITEMS[item].slot && (index === undefined || count !== 1 || stack?.item !== item ||
      (stack.enhance ?? 0) !== expectedEnhance)) return false;
    if (stack && expectedEnhance !== 0 && (stack.enhance ?? 0) !== expectedEnhance) return false;
    if (!takeFromBag(p.bag, item, count, index)) return false;
    // 装备一次只卖一件，空出的原格保证容得下退回的宝石。
    if (stack?.gem) putInBag(p.bag, stack.gem, 1);
    p.bag.gold += ITEMS[item].sellPrice! * count;
    this.growth.gold(p, 'shop', ITEMS[item].sellPrice! * count);
    this.stats.sold += count;
    this.commitInventory(p);
    return true;
  }

  militaryCraft(id: number, msg: MilitaryCraft, now = this.clock): void {
    const p = this.players.get(id);
    if (!p || p.disconnectedUntil !== null) return;
    const { conn } = p, { requestId } = msg;
    if (requestId <= (this.craftRequests.get(conn) ?? 0)) return;
    this.craftRequests.set(conn, requestId);
    const reply = (text: string, ok = false) => {
      if (conn === p.conn) conn.send({ t: 'militaryCraftResult', requestId, ok, text });
    };
    if (p.dead || !p.faction || !this.nearQuestPoint(p, mentorPosition(this.map.size, p.faction)))
      return reply('请到本村战团导师身边制作。');
    if (p.moving || p.motion || p.path || p.pendingTarget || p.queued || p.pathJobSeq !== null || p.mageCast ||
      now - p.lastCombatAt < REGEN_DELAY_MS) return reply('请先脱战并站定。');
    if (p.lootWrites || this.military.ledger.busy(p.characterId)) return reply('正在保存上一笔操作，请稍后再试。');
    const result = craftMilitary({ bag: p.bag, merit: p.assets.merit, classId: p.classId,
      level: p.publishedLevel, rank: p.military?.rank }, msg);
    if (typeof result === 'string') return reply(result);
    const goldChange = result.bag.gold - p.bag.gold;
    const stage = { classId: p.classId, level: p.publishedLevel };
    p.bag = result.bag;
    p.assets = { ...p.assets, merit: result.merit };
    this.transferLoot(p, { kind: 'village', assets: p.assets }, now, () => {
      this.growth.gold(stage, 'militaryCraft', goldChange);
      this.growth.produced(stage, 'militaryCraft', msg.item);
      this.publishMerit(p);
      reply(result.action + '成功，' + ITEMS[msg.item].name + '已放入行囊。', true);
    });
  }

  militaryAction(id: number, msg: MilitaryRequest): void {
    const p = this.players.get(id);
    if (p && p.disconnectedUntil === null) this.military.request(p, msg);
  }

  villageAction(id: number, msg: VillageMessage, now = this.clock): void {
    const p = this.players.get(id);
    if (!p?.faction || p.dead || p.disconnectedUntil !== null) return;
    this.cancelCast(p.id, now);
    if (msg.t === 'relic') {
      this.interactions.cancel(p);
      this.relics.request(p, msg, now);
      return;
    }
    const hint = (text: string) => p.conn.send({ t: 'villageHint', text });
    if (msg.t !== 'openWarehouse' && p.lootWrites) { hint('正在保存上一笔操作，请稍后再试。'); return; }
    if (msg.t === 'meritExchange') {
      if (!this.nearQuestPoint(p, mentorPosition(this.map.size, p.faction))) { hint('请到本村导师身边兑换。'); return; }
      const next = exchangeMerit(p.bag, p.assets.merit, msg.offer, p.classId, p.publishedLevel, p.military?.rank);
      if (!next) { hint('请检查职业、等级、军衔、功勋和行囊空间。'); return; }
      for (const {item, count} of next.offer.items) this.growth.produced(p, 'merit', item, count);
      p.bag = next.bag;
      p.assets = { ...p.assets, merit: next.merit };
      this.transferLoot(p, { kind: 'village', assets: p.assets }, now, () => {
        this.publishMerit(p); hint('兑换成功，物品已放入行囊。');
      });
      return;
    }
    const warehouse = this.warehouses.find(
      (w) => Math.hypot(p.x - w.x, p.z - w.z) <= WAREHOUSE_RANGE,
    );
    if (!warehouse) { hint('请到仓库管理员身边使用仓库。'); return; }
    const sendBank = () => p.conn.send({ t: 'warehouseState', bank: copyBag(p.assets.bank) });
    if (msg.t === 'openWarehouse') {
      if (p.lootWrites) p.awaitingWarehouse = true;
      else sendBank();
      return;
    }
    if (msg.t === 'buyWarehouseSlot') {
      const capacity = p.assets.bank.capacity ?? WAREHOUSE_BASE_SIZE;
      const problem = warehouseUpgradeProblem(p.bag.gold, capacity);
      if (problem === 'max') { hint(`仓库已达到 ${WAREHOUSE_MAX_SIZE} 格上限。`); return; }
      if (problem === 'gold') { hint(`金币不足，扩容下一格需要 ${warehouseSlotPrice(capacity)} 金币。`); return; }
      const price = warehouseSlotPrice(capacity);
      p.bag.gold -= price;
      this.growth.gold(p, 'warehouse', -price);
      p.assets = { ...p.assets, bank: { ...p.assets.bank, capacity: capacity + 1 } };
      this.transferLoot(p, { kind: 'village', assets: p.assets }, now, () => {
        p.warehouseChange = { item: 'gold', amount: -price };
        sendBank();
        hint(`仓库扩容成功，当前 ${capacity + 1} 格。`);
      });
      return;
    }
    const next = warehouseTransfer(p.bag, p.assets.bank, msg);
    if (!next) { hint('格子内容已变动，或剩余容量不足。'); return; }
    p.bag = next.bag;
    p.assets = { ...p.assets, bank: next.bank };
    this.transferLoot(p, { kind: 'village', assets: p.assets }, now, () => {
      p.warehouseChange = { item: msg.item, amount: msg.direction === 'deposit' ? -msg.count : msg.count };
      sendBank();
    });
  }

  private publishMerit(p: Player): void {
    p.publishedMerit = { balance: p.assets.merit, earned: p.assets.earned };
    p.conn.send({ t: 'merit', ...p.publishedMerit });
    const title = honorTitle(p.assets.earned);
    if (title === p.publishedHonor) return;
    p.publishedHonor = title;
    this.messages.broadcastNear(p.id, { t: 'honor', id: p.id, title });
  }

  private canTrade(p: Player): boolean {
    return !p.dead && p.lootWrites === 0 && this.merchants.some((m) => Math.hypot(m.x - p.x, m.z - p.z) <= SHOP_RANGE);
  }

  /**
   * 在 (x, z) 的地上放一堆物品，返回它的 id。
   * 过一小会儿才能捡，没人捡的话到时间自己消失。
   */
  spawnDrop(item: ItemId, count: number, x: number, z: number, now: number,
    affixes?: readonly Affix[], noCredit = false, partyEligibleIds?: readonly number[],
    reservedFor?: { characterId: number; until: number }, enhance = 0): number {
    // 贴墙的回退点取整后可能越过墙角。即使斜对面的格子可走，也要能从原位直达。
    const rx = round2(x), rz = round2(z);
    const canRound = isWalkable(this.map, rx, rz) && this.pathfinder.lineOfSight(x, z, rx, rz);
    const drop: Drop = {
      kind: 'drop',
      id: this.nextId++,
      x: canRound ? rx : x,
      z: canRound ? rz : z,
      item,
      count,
      ...(affixes?.length ? { affixes: [...affixes] } : {}),
      ...(enhance > 0 ? { enhance } : {}),
      pickableAt: now + DROP_PICKUP_DELAY_MS,
      expireAt: now + DROP_LIFETIME_MS,
      ...(noCredit ? { noCredit: true } : {}),
      ...(partyEligibleIds?.length ? { partyEligibleIds: [...partyEligibleIds], partyPublicAt: now + PARTY_LOOT_PRIORITY_MS } : {}),
      ...(reservedFor ? { reservedFor: { ...reservedFor } } : {}),
    };
    this.addDrop(drop);
    return drop.id;
  }

  restoreLoot(stack: SavedLootStack): void {
    const { key, ownerId, item, count, x, z, settledAt, affixes, enhance } = stack;
    const publicAt = stack.publicAt ?? settledAt + PVP_LOOT_EXCLUSIVE_MS;
    const expiresAt = stack.expiresAt ?? settledAt + DROP_LIFETIME_MS;
    // 新落地的堆只带相对时长，读库的堆带绝对时间；两条路径都换算成服务器时钟。
    const partyIds = stack.partyEligibleIds ?? stack.party?.eligibleIds;
    const partyPublicAt = stack.partyPublicAt ?? (stack.party ? settledAt + stack.party.publicMs : undefined);
    const reservedFor = stack.reservedFor
      ?? (stack.party?.reserved ? { characterId: stack.party.reserved.characterId, until: settledAt + stack.party.reserved.reservedMs } : undefined);
    this.addDrop({
      kind: 'drop', id: this.nextId++, x, z, item, count,
      ...(affixes?.length ? { affixes: [...affixes] } : {}),
      ...(enhance ? { enhance } : {}), ...(stack.gem && { gem: stack.gem }),
      pickableAt: settledAt + DROP_PICKUP_DELAY_MS,
      expireAt: expiresAt,
      persistent: { key, ownerId, publicAt, reserved: false, ownerOnly: publicAt >= expiresAt },
      ...(partyIds?.length ? { partyEligibleIds: [...partyIds] } : {}),
      ...(partyIds?.length && partyPublicAt !== undefined ? { partyPublicAt } : {}),
      ...(reservedFor ? { reservedFor: { ...reservedFor } } : {}),
    });
  }

  private addDrop(drop: Drop): void {
    if (drop.persistent) this.persistentDrops.add(drop);
    else this.drops.set(drop.id, drop);
    this.dropGrid.add(drop, this.clock);
    this.trackPickupCells(drop, 1);
    this.entities.set(drop.id, drop);
    this.stats.dropped++;
    this.view.addToView(drop);
  }

  /** 手动放置时建立局部固定栖息地；世界初始化传入共享的生态区候选表。 */
  spawnMonster(x: number, z: number, monsterKind: RegularMonsterKind = 'wolf', level = 1,
    habitat?: MonsterHabitat | null, elite = false, relicGuard = false,
    special?: { rare?: boolean; rareId?: string; memeSlot?: MonsterQuadrantId; surge?: boolean; hunter?: boolean; clone?: boolean; cloneOf?: string; allianceBoss?: number; bossHp?: number }): number {
    const id = this.nextId++;
    const definition = MONSTERS[monsterKind];
    const rare = special?.rare === true, surge = special?.surge === true, hunter = special?.hunter === true;
    const clone = special?.clone === true;
    // 梗怪刷新位每次入场都随机抽一只：物种由刷新位定下，名字、机制和等级随抽到的名册走。
    const rareSpawn = rare ? (special?.rareId ? MONSTER_RARE_SPAWNS.find(entry => entry.id === special.rareId)
      : special?.memeSlot ? this.drawMemeSlot(special.memeSlot, monsterKind) : undefined) : undefined;
    const safeLevel = Math.max(definition.minLevel, Math.min(30, Math.floor(rareSpawn?.level ?? level)));
    const maxHp = monsterMaxHp(monsterKind, safeLevel);
    const meme = rareSpawn?.meme;
    const ranged = meme === 'ranged';
    // 键盘侠和蓝瘦香菇都能隔着一段距离出手，停步距离要跟着放宽，不能贴到近战位才停。
    const memeReach = meme ? Math.max(MEME_MONSTER_ATTACKS[meme].reach ?? 0, ranged ? MEME_MONSTER_TUNING.ranged.reach : 0) : 0;
    // 普通怪按物种轮换招式，停步距离取轮换里最长的一段射程，免得只有远程那一下够得着。
    const reach = meme ? memeReach : Math.max(...MONSTER_ATTACKS[monsterKind].map(step => step.reach ?? 0));
    // 稀有精英沿用精锐的奖励与掉落路径，生命和伤害再高一档；涌动怪保持普通数值。
    const hpScale = rare ? 1.6 : hunter ? AFK_HUNTER.hpMultiplier : elite ? 1.35 : 1;
    const damageScale = (rare ? 1.25 : hunter ? AFK_HUNTER.damageMultiplier : elite ? 1.2 : 1) *
      (ranged ? MEME_MONSTER_TUNING.ranged.damageMultiplier : 1) *
      (meme === 'boast' ? MEME_MONSTER_TUNING.boast.damageMultiplier : 1);
    // 显眼包的满血加成不算进基础伤害，挨一下后按 baseDamage 恢复。
    const boast = meme === 'boast' ? MEME_MONSTER_TUNING.boast.damageMultiplier : 1;
    // 复读机分身按原怪的同级数值打折，重生、公告和独特机制都不继承。
    const cloneHp = clone ? MEME_MONSTER_TUNING.split.hpRatio : 1;
    const cloneDamage = clone ? MEME_MONSTER_TUNING.split.damageRatio : 1;
    const hp = special?.bossHp ? Math.max(1, Math.floor(special.bossHp)) : Math.round(maxHp * hpScale * cloneHp);
    const damage = Math.round(monsterDamage(monsterKind, safeLevel) * damageScale * cloneDamage);
    const monster: Monster = {
      kind: 'monster',
      id,
      ...(relicGuard && { relicGuard: true as const }),
      ...(rare && { rare: true as const }),
      ...(surge && { surge: true as const }),
      ...(hunter && { hunter: true as const }),
      ...(clone && { clone: true as const }),
      ...(special?.allianceBoss !== undefined && { allianceBoss: special.allianceBoss }),
      ...(rareSpawn?.meme ? { meme: rareSpawn.meme, memeTaunt: rareSpawn.taunt } : {}),
      ...(special?.memeSlot && rareSpawn ? { memeSlot: special.memeSlot, memeId: rareSpawn.id } : {}),
      ...(meme === 'ambush' ? { ambushReady: true } : {}),
      ...(meme === 'boast' ? { boasting: true } : {}),
      name: relicGuard ? '北二桥遗迹守卫'
        : clone ? `${special?.cloneOf ?? '复读机'}·分身`
        : rare ? `${rareSpawn?.meme ? '梗怪' : '稀有'}·${rareSpawn?.name ?? definition.name}`
        : hunter ? AFK_HUNTER.name
        : elite ? `精锐·${definition.name}` : definition.name,
      monsterKind,
      level: safeLevel,
      ...(elite || rare ? { elite: true, rewards: new BattleContributions() } : {}),
      x,
      z,
      path: null,
      pathIndex: 0,
      maxHp: hp,
      hp,
      attackDamage: damage,
      baseDamage: Math.round(damage / boast),
      attackIntervalMs: MONSTER_ATTACK_INTERVAL_MS,
      moveSpeed: hunter ? AFK_HUNTER.speed : definition.speed,
      aggroRadius: hunter ? AFK_HUNTER.aggroRadius : meme === 'ambush' ? MEME_MONSTER_TUNING.ambush.aggroRadius : MONSTER_AGGRO_RADIUS,
      // 键盘侠的射程同时作用于停步距离，免得它贴到近战位才出手。
      stopDistance: MONSTER_STOP_DISTANCE + definition.combatRadius + reach,
      reach: reach || undefined,
      combatRadius: definition.combatRadius,
      separationRadius: definition.separationRadius,
      habitat: relicGuard || surge || hunter || clone ? null : habitat ?? (this.habitatPlanner ??= new MonsterHabitatPlanner(this.map)).local({ x, z }),
      // 提前声明，避免首次交战或死亡后给部分怪物动态加字段，拖慢整批 AI 更新。
      recovery: undefined,
      contributions: new Map(),
      threat: new Map(), lastAttacked: new Map(), threatSwitchAt: 0, tauntUntil: 0, tauntBy: null,
      bossCast: null,
      nextBossSkillAt: 0,
      nextBossSkill: 'breath',
      moving: false,
      dead: false,
      targetId: 0,
      nextAttackAt: 0,
      attackStep: 0,
      respawnAt: 0,
      homeX: x,
      homeZ: z,
      ai: 'idle',
      inWorld: true,
      nextThinkAt: -1,
      nextPathAt: 0,
      chaseX: x,
      chaseZ: z,
      hideAt: 0,
    };
    this.monsters.push(monster);
    this.monstersById.set(id, monster);
    this.entities.set(id, monster);
    this.monsterHomes.add(id, x, z);
    this.view.addToView(monster);
    if (rareSpawn) this.rareById.set(id, rareSpawn);
    return id;
  }

  private spawnRelicGuard(at: Point): number {
    const old = this.relicGuard;
    if (old) {
      if (old.inWorld) this.removeFromView(old, false);
      this.monsterHomes.remove(old.id);
      this.entities.delete(old.id);
      this.monstersById.delete(old.id);
      this.monsters.splice(this.monsters.indexOf(old), 1);
    }
    const id = this.spawnMonster(at.x, at.z, 'skullGhost', RELIC.guardLevel, undefined, false, true);
    this.relicGuard = this.monstersById.get(id);
    return id;
  }

  /** 远古巨龙守在南三桥，不参与普通怪物配额。 */
  spawnWorldBoss(cycle: DragonCycle = { defeats: 0, defeatedAt: null }, now = this.clock,
    level = this.dragonLevelForSpawn()): number | undefined {
    if (this.boss) return this.boss.id;
    if (!bridgeById(this.map, this.map.expansion ? 'south3' : 'middle')) return undefined;
    this.dragon.restore(cycle);
    const wall = this.wallClock();
    // 本窗口已经被击败过就等到下一个钟点；否则（包括重启打断的战斗）直接开一场新的。
    const sleeping = cycle.defeatedAt !== null && cycle.defeatedAt >= dragonWindowStart(wall);
    this.dragon.awaken(level);
    if (sleeping) this.dragon.sleep(this.toWorldTime(nextDragonSpawnAt(wall)));
    return this.createDragon(now, level, sleeping);
  }

  /** 按墙钟推导下一个刷新钟点并开启调度。启动入口调用；测试不调用就不会触发刷新。 */
  scheduleDragonByClock(): number {
    this.dragonNextSpawnAt = this.toWorldTime(nextDragonSpawnAt(this.wallClock()));
    return this.dragonNextSpawnAt;
  }

  /** 世界难度：在线玩家等级前几名的平均；没有玩家在线时沿用上一场的等级。 */
  private dragonLevelForSpawn(): number {
    const levels = [...this.players.values()].map((p) => p.level);
    return levels.length ? dragonLevelFor(levels) : this.dragon.status.level;
  }

  /** 墙钟时间换算成世界时间，两边都以毫秒计。 */
  private toWorldTime(wall: number): number {
    return wall - this.wallClock() + this.clock;
  }

  private createDragon(now: number, level: number, sleeping: boolean): number {
    const bridge = bridgeById(this.map, this.map.expansion ? 'south3' : 'middle')!;
    const stats = dragonStats(level);
    const id = this.nextId++;
    const x = bridge.x + bridge.w / 2;
    const z = bridge.z + bridge.d / 2;
    const monster: Monster = {
      kind: 'monster', id, name: ANCIENT_DRAGON.name, monsterKind: 'ancientDragon', level,
      x, z, homeX: x, homeZ: z, path: null, pathIndex: 0,
      maxHp: stats.maxHp, hp: sleeping ? 0 : stats.maxHp,
      attackDamage: stats.damage, attackIntervalMs: ANCIENT_DRAGON.attackIntervalMs,
      moveSpeed: 0, aggroRadius: ANCIENT_DRAGON.aggroRadius, stopDistance: ATTACK_RANGE + ANCIENT_DRAGON.combatRadius,
      combatRadius: ANCIENT_DRAGON.combatRadius, separationRadius: 1.4, habitat: null,
      contributions: new Map(), rewards: this.dragon.contributions, bossCast: null,
      threat: new Map(), lastAttacked: new Map(), threatSwitchAt: 0, tauntUntil: 0, tauntBy: null,
      nextBossSkillAt: now + ANCIENT_DRAGON.skillIntervalMs, nextBossSkill: 'breath',
      moving: false, dead: sleeping, targetId: 0, nextAttackAt: 0, attackStep: 0, respawnAt: 0,
      ai: 'idle', inWorld: !sleeping, nextThinkAt: Infinity, nextPathAt: Infinity,
      chaseX: x, chaseZ: z, hideAt: 0,
    };
    this.boss = monster;
    this.monsters.push(monster);
    this.monstersById.set(id, monster);
    this.entities.set(id, monster);
    this.monsterHomes.add(id, x, z);
    if (!sleeping) this.view.addToView(monster);
    return id;
  }

  /** 到点刷新：移除旧龙（包括没打完的那场），按当前世界难度生成新的一只并全图公告。 */
  private updateDragonSchedule(now: number): void {
    if (!(this.dragonNextSpawnAt > 0) || !bridgeById(this.map, this.map.expansion ? 'south3' : 'middle')) return;
    if (now < this.dragonNextSpawnAt) {
      if (!this.dragonWarned && now >= this.dragonNextSpawnAt - ANCIENT_DRAGON.warnMs) {
        this.dragonWarned = true;
        this.messages.broadcastAll(this.chat.systemNotice(`${ANCIENT_DRAGON.name}将在 5 分钟后刷新。`));
      }
      return;
    }
    // 旧场次还在等数据库确认时不能覆盖状态或贡献；确认后再补开当前窗口。
    if (this.dragon.status.phase === 'settling') return;
    this.dragonWarned = false;
    this.dragonNextSpawnAt = this.toWorldTime(nextDragonSpawnAt(this.wallClock()));
    this.removeDragon();
    const level = this.dragonLevelForSpawn();
    this.dragon.awaken(level);
    this.createDragon(now, level, false);
    const status = this.dragon.status;
    this.messages.broadcastAll({ t: 'bossStatus', status, notice: this.chat.systemNotice(`${ANCIENT_DRAGON.name}已在南三桥刷新（${level} 级）。`) });
  }

  private removeDragon(): void {
    const boss = this.boss;
    if (!boss) return;
    if (boss.bossCast) this.messages.broadcastNear(boss.id, { t: 'bossCast', id: boss.id, cast: null });
    if (boss.inWorld) this.removeFromView(boss, false);
    this.monsterHomes.remove(boss.id);
    this.entities.delete(boss.id);
    this.monstersById.delete(boss.id);
    this.monsters.splice(this.monsters.indexOf(boss), 1);
    this.boss = undefined;
    this.dragon.reset();
    this.dragonLastEngagedAt = null;
  }

  /** 脱战回满血：本场贡献和仇恨作废，狂暴计时重新开始。 */
  private resetDragonFight(boss: Monster): void {
    const amount = boss.maxHp - boss.hp;
    boss.hp = boss.maxHp;
    boss.targetId = 0;
    clearThreat(boss);
    this.dragonLastEngagedAt = null;
    if (this.dragon.reset()) this.messages.broadcastAll({ t: 'bossStatus', status: this.dragon.status });
    if (amount > 0) this.messages.broadcastNear(boss.id, { t: 'heal', id: boss.id, amount });
  }

  restoreDragonRewards(rewards: readonly DragonReward[]): void {
    this.dragon.remember(rewards);
  }

  /** 按墙钟推导下一次涌动钟点并开启调度；只有启动入口调用，测试不调用就不会触发。 */
  scheduleRiftSurge(): number {
    this.riftSurgeNextAt = this.toWorldTime(nextRiftSurgeAt(this.wallClock()));
    return this.riftSurgeNextAt;
  }

  /** 裂隙涌动：到点在裂隙石阵刷出一批临时恶魔，持续一段时间后全部移除。 */
  private updateRiftSurge(now: number): void {
    if (!(this.riftSurgeNextAt > 0)) return;
    if (this.riftSurgeIds.length && now >= this.riftSurgeUntil) this.endRiftSurge();
    if (now >= this.riftSurgeNextAt) {
      this.startRiftSurge(now);
      this.riftSurgeNextAt = this.toWorldTime(nextRiftSurgeAt(this.wallClock()));
      this.riftSurgeWarned = false;
      return;
    }
    if (!this.riftSurgeWarned && now >= this.riftSurgeNextAt - RIFT_SURGE.warnMs) {
      this.riftSurgeWarned = true;
      this.announceSystem(`${RIFT_SURGE.name}将在 ${Math.round(RIFT_SURGE.warnMs / 60_000)} 分钟后出现在${RIFT_SURGE.site}。`);
    }
  }

  private startRiftSurge(now: number): void {
    const site = this.map.expansion?.discoveries.find(entry => entry.name === RIFT_SURGE.site);
    if (!site) return;
    const random = mulberry32(this.map.seed ^ Math.imul(++this.riftSurgeRounds, 0x9e3779b1));
    const candidates: Point[] = [];
    for (let z = Math.max(0, Math.floor(site.z - RIFT_SURGE.radius)); z <= Math.min(this.map.size - 1, site.z + RIFT_SURGE.radius); z++) {
      for (let x = Math.max(0, Math.floor(site.x - RIFT_SURGE.radius)); x <= Math.min(this.map.size - 1, site.x + RIFT_SURGE.radius); x++) {
        const point = { x: x + .5, z: z + .5 };
        if (Math.hypot(point.x - site.x, point.z - site.z) > RIFT_SURGE.radius
          || !isWalkable(this.map, point.x, point.z) || this.inSafeZone(point.x, point.z)) continue;
        candidates.push(point);
      }
    }
    // 用地图种子推导的随机源打乱，位置可复现，也不占用掉落随机序列。
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j]!, candidates[i]!];
    }
    const taken: Point[] = [];
    for (const point of candidates) {
      if (taken.length >= RIFT_SURGE.count) break;
      if (taken.some(p => Math.hypot(p.x - point.x, p.z - point.z) < 4)) continue;
      taken.push(point);
      const level = RIFT_SURGE.minLevel + Math.floor(random() * (RIFT_SURGE.maxLevel - RIFT_SURGE.minLevel + 1));
      this.riftSurgeIds.push(this.spawnMonster(point.x, point.z, 'demon', level, null, false, false, { surge: true }));
    }
    if (!this.riftSurgeIds.length) return;
    this.riftSurgeUntil = now + RIFT_SURGE.durationMs;
    this.announceSystem(`${RIFT_SURGE.name}：${taken.length} 只裂隙恶魔出现在${RIFT_SURGE.site}（${RIFT_SURGE.minLevel}–${RIFT_SURGE.maxLevel} 级）。`);
  }

  private endRiftSurge(): void {
    for (const id of this.riftSurgeIds) {
      const monster = this.monstersById.get(id);
      if (!monster) continue;
      if (monster.inWorld) this.removeFromView(monster, false);
      this.monsterHomes.remove(id);
      this.entities.delete(id);
      this.monstersById.delete(id);
      const index = this.monsters.indexOf(monster);
      if (index >= 0) this.monsters.splice(index, 1);
      monster.inWorld = false;
    }
    const count = this.riftSurgeIds.length;
    this.riftSurgeIds = [];
    this.riftSurgeUntil = 0;
    if (count) this.announceSystem(`${RIFT_SURGE.name}已经平息。`);
  }

  /** 开启挂机猎手调度；只有启动入口调用，测试和单世界对局不调用就不会触发。 */
  scheduleAfkHunter(idleMs: number = AFK_HUNTER.idleMs): void {
    this.afkHunterEnabled = true;
    this.afkHunterIdleMs = idleMs;
  }

  /** 记录一次玩家操作。挂机猎手只按服务器时钟判断，不信客户端上报的活跃状态。 */
  noteInput(playerId: number, now: number = this.clock): void {
    const p = this.players.get(playerId);
    if (p) p.lastInputAt = now;
  }

  /** 挂机猎手：玩家连续没有操作时，在他附近刷一只主动索敌的怪，直到它被击败或到点消散。 */
  private updateAfkHunter(now: number): void {
    if (!this.afkHunterEnabled) return;
    for (const [id, state] of this.afkHunters) {
      const monster = this.monstersById.get(id);
      const target = this.players.get(state.playerId);
      const stale = !monster || now >= state.until || !target || target.dead || target.disconnectedUntil !== null
        // 玩家跑到别处就别再跟着，避免猎手跟着一路追进村庄或过河。
        || Math.hypot(target.x - monster.x, target.z - monster.z) > MONSTER_LEASH_RADIUS
        || (monster.dead && now >= monster.hideAt);
      if (stale) this.removeAfkHunter(id);
    }
    if (now < this.afkHunterScanAt) return;
    this.afkHunterScanAt = now + 2000;
    if (this.afkHunters.size >= AFK_HUNTER.maxActive) return;
    const hunted = new Set([...this.afkHunters.values()].map(state => state.playerId));
    for (const p of this.players.values()) {
      if (p.dead || p.disconnectedUntil !== null || hunted.has(p.id)) continue;
      if (now - p.lastInputAt < this.afkHunterIdleMs) continue;
      if ((this.afkHunterCooldowns.get(p.id) ?? 0) > now) continue;
      // 安全区里的玩家不受影响：本村休息是正常玩法，不算挂机。
      if (this.inSafeZone(p.x, p.z)) continue;
      const point = this.afkHunterPoint(p);
      if (!point) continue;
      const id = this.spawnMonster(point.x, point.z, 'wolf', p.level, null, false, false, { hunter: true });
      this.afkHunters.set(id, { playerId: p.id, until: now + AFK_HUNTER.durationMs });
      this.afkHunterCooldowns.set(p.id, now + AFK_HUNTER.cooldownMs);
      p.conn.send(this.chat.systemNotice(`${AFK_HUNTER.name}出现了：长时间没有操作。`));
      if (this.afkHunters.size >= AFK_HUNTER.maxActive) break;
    }
  }

  /** 刷出点必须可走、能直视玩家且不在安全区，否则玩家会被卡在墙后的怪身上。 */
  private afkHunterPoint(p: Player): Point | undefined {
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2 + (p.id % 7) * .37;
      const radius = AFK_HUNTER.minRadius + (i % 3) * (AFK_HUNTER.maxRadius - AFK_HUNTER.minRadius) / 2;
      const x = p.x + Math.cos(angle) * radius, z = p.z + Math.sin(angle) * radius;
      if (x < 1 || z < 1 || x >= this.map.size - 1 || z >= this.map.size - 1) continue;
      if (!isWalkable(this.map, x, z) || this.inSafeZone(x, z)) continue;
      if (!this.pathfinder.lineOfSight(x, z, p.x, p.z)) continue;
      if (this.monsters.some(m => !m.dead && Math.hypot(m.x - x, m.z - z) < 2)) continue;
      return { x, z };
    }
    return undefined;
  }

  /** 梗怪台词只发给能看到它的连接，不让整张地图刷屏。 */
  private tellNear(m: Monster, text: string): void {
    for (const p of this.playersNear(m)) p.conn.send(this.chat.systemNotice(text));
  }

  /** 梗怪的特殊出手喊一句；同一只怪 6 秒内只喊一次，连击不会刷屏。 */
  private memeStrike(m: Monster, text: string): void {
    if ((m.memeLineAt ?? 0) > this.clock) return;
    m.memeLineAt = this.clock + 6000;
    this.tellNear(m, text);
  }

  /**
   * 梗怪刷新位随机抽一只：同象限同物种里优先抽当前不在场的，全部在场时才允许重复。
   * 物种由刷新位固定，换的只是名字、机制和等级，模型和位置不受影响。
   */
  private drawMemeSlot(quadrant: MonsterQuadrantId, kind: RegularMonsterKind, exclude?: Monster): MemeMonsterSpawn {
    const pool = memeMonsterPool(quadrant, kind);
    const alive = new Set<string>();
    for (const m of this.monsters) {
      if (m === exclude || m.dead || !m.memeId || m.memeSlot !== quadrant) continue;
      alive.add(m.memeId);
    }
    const free = pool.filter(entry => !alive.has(entry.id));
    const list = free.length ? free : pool;
    return list[Math.min(list.length - 1, Math.floor(this.memeRandom() * list.length))]!;
  }

  /** 梗怪的数值：生命和伤害按稀有精英加成，射程、索敌和停步距离随机制变化。 */
  private memeStats(kind: RegularMonsterKind, entry: MemeMonsterSpawn):
    { maxHp: number; damage: number; baseDamage: number; reach: number; aggroRadius: number; stopDistance: number } {
    const tuning = MEME_MONSTER_TUNING;
    const reach = Math.max(MEME_MONSTER_ATTACKS[entry.meme].reach ?? 0, entry.meme === 'ranged' ? tuning.ranged.reach : 0);
    const boast = entry.meme === 'boast' ? tuning.boast.damageMultiplier : 1;
    const damage = Math.round(monsterDamage(kind, entry.level) * 1.25 *
      (entry.meme === 'ranged' ? tuning.ranged.damageMultiplier : 1) * boast);
    return {
      maxHp: Math.round(monsterMaxHp(kind, entry.level) * 1.6),
      damage,
      baseDamage: Math.round(damage / boast),
      reach,
      aggroRadius: entry.meme === 'ambush' ? tuning.ambush.aggroRadius : MONSTER_AGGRO_RADIUS,
      stopDistance: MONSTER_STOP_DISTANCE + MONSTERS[kind].combatRadius + reach,
    };
  }

  /** 梗怪重生时换一只：名字、机制、等级和数值按新抽到的名册重算，位置由栖息地随机点给出。 */
  private dressMemeSlot(m: Monster): void {
    const slot = m.memeSlot;
    // 巨龙没有刷新位；梗怪位只会是普通物种。
    if (!slot || m.monsterKind === 'ancientDragon') return;
    const entry = this.drawMemeSlot(slot, m.monsterKind, m);
    const stats = this.memeStats(m.monsterKind, entry);
    m.memeId = entry.id;
    m.name = `梗怪·${entry.name}`;
    m.meme = entry.meme;
    m.memeTaunt = entry.taunt;
    m.level = entry.level;
    m.maxHp = stats.maxHp;
    m.hp = stats.maxHp;
    m.attackDamage = stats.damage;
    m.baseDamage = stats.baseDamage;
    m.aggroRadius = stats.aggroRadius;
    m.stopDistance = stats.stopDistance;
    m.reach = stats.reach || undefined;
    m.ambushReady = entry.meme === 'ambush';
    m.boasting = entry.meme === 'boast';
    m.laststood = false;
    m.laststandUntil = undefined;
    m.lazyAt = 0;
    m.lazyUntil = undefined;
    m.woken = false;
    m.clumsyStrikes = 0;
    m.nightowlAt = undefined;
    this.rareById.set(m.id, entry);
  }

  /** 受击后的梗怪反应：显眼包挨打就萜，电子木鱼敲四下回一点血。 */
  private memeOnDamaged(m: Monster): void {
    if (m.clone || m.dead || m.hp <= 0) return;
    if (m.meme === 'boast' && m.boasting) {
      m.boasting = false;
      m.attackDamage = m.baseDamage ?? m.attackDamage;
      this.memeStrike(m, `「${m.name}」挨了一下就不吹了。`);
    } else if (m.meme === 'bounce') {
      const tuning = MEME_MONSTER_TUNING.bounce;
      m.taps = (m.taps ?? 0) + 1;
      if (m.taps % tuning.everyHits !== 0) return;
      const before = m.hp;
      m.hp = Math.min(m.maxHp, m.hp + Math.round(m.maxHp * tuning.healRatio));
      if (m.hp <= before) return;
      this.messages.broadcastNear(m.id, { t: 'heal', id: m.id, amount: m.hp - before });
      this.memeStrike(m, `「${m.name}」敲了一下木鱼：功德+1，生命回复。`);
    }
  }

  /**
   * 复读机和芭比Q的死亡效果。分身只出现在可走、能直视且不在安全区的位置；
   * 爆炸走普通伤害结算，安全区里的玩家不会被炸到。
   */
  private memeDeath(m: Monster, now: number): void {
    if (m.clone || m.monsterKind === 'ancientDragon') return;
    if (m.meme === 'split') {
      const tuning = MEME_MONSTER_TUNING.split;
      for (let i = 0; i < tuning.count; i++) {
        const angle = (i / tuning.count) * Math.PI * 2 + (m.id % 7) * .37;
        const x = m.x + Math.cos(angle) * tuning.radius, z = m.z + Math.sin(angle) * tuning.radius;
        if (!isWalkable(this.map, x, z) || this.inSafeZone(x, z)) continue;
        if (!this.pathfinder.lineOfSight(m.x, m.z, x, z)) continue;
        if (this.monsters.some(other => !other.dead && Math.hypot(other.x - x, other.z - z) < 1)) continue;
        const id = this.spawnMonster(x, z, m.monsterKind, m.level, null, false, false, { clone: true, cloneOf: m.name });
        this.memeClones.add(id);
      }
    } else if (m.meme === 'explode') {
      const tuning = MEME_MONSTER_TUNING.explode;
      const damage = Math.max(1, Math.round(m.maxHp * tuning.damageRatio));
      for (const p of this.playersNear(m)) {
        if (p.dead || p.disconnectedUntil !== null) continue;
        if (Math.hypot(p.x - m.x, p.z - m.z) > tuning.radius) continue;
        if (!this.pathfinder.lineOfSight(m.x, m.z, p.x, p.z)) continue;
        this.dealDamage(m, p, damage, now, undefined, {}, 'ground');
      }
    }
  }

  /**
   * 梗怪的生命阈值事件：破防、真香干饭、难受想哭、躺平。每次刷新只触发一次，
   * 只改这只怪自己的普攻和周围玩家，不改变伤害计算本身。
   */
  private memeThreshold(m: Monster, now: number): void {
    if (m.clone || m.dead || m.hp <= 0) return;
    const ratio = m.hp / m.maxHp;
    if (m.meme === 'enrage' && !m.enraged && ratio <= MEME_MONSTER_TUNING.enrage.hpRatio) {
      m.enraged = true;
      m.attackDamage = Math.max(1, Math.round((m.baseDamage ?? m.attackDamage) * MEME_MONSTER_TUNING.enrage.damageMultiplier));
      this.tellNear(m, `「${m.name}」破防了：普攻更痛，别再站桩。`);
    } else if (m.meme === 'feast' && !m.feasted && ratio <= MEME_MONSTER_TUNING.feast.hpRatio) {
      const tuning = MEME_MONSTER_TUNING.feast;
      m.feasted = true;
      const before = m.hp;
      m.hp = Math.min(m.maxHp, m.hp + Math.round(m.maxHp * tuning.healRatio));
      this.messages.broadcastNear(m.id, { t: 'heal', id: m.id, amount: m.hp - before });
      m.attackDamage = Math.max(1, Math.round((m.baseDamage ?? m.attackDamage) * tuning.damageMultiplier));
      this.tellNear(m, `「${m.name}」真香：当场干了一碗饭，生命回复、普攻更痛。`);
    } else if (m.meme === 'wail' && !m.wailed && ratio <= MEME_MONSTER_TUNING.wail.hpRatio) {
      const tuning = MEME_MONSTER_TUNING.wail;
      m.wailed = true;
      this.tellNear(m, `「${m.name}」哭了出来：附近的你蓝瘦香菇，走不动道。`);
      for (const p of this.playersNear(m)) {
        if (p.dead || p.disconnectedUntil !== null) continue;
        if (Math.hypot(p.x - m.x, p.z - m.z) > tuning.radius) continue;
        p.frostUntil = Math.max(p.frostUntil ?? 0, now + tuning.slowMs);
        p.conn.send(this.chat.systemNotice(`你被「${m.name}」哭得难受想哭：移动减速 ${Math.round(tuning.slowMs / 1000)} 秒。`));
      }
    } else if (m.meme === 'slack' && !m.slacked && ratio <= MEME_MONSTER_TUNING.slack.hpRatio) {
      const tuning = MEME_MONSTER_TUNING.slack;
      m.slacked = true;
      m.slackUntil = now + tuning.durationMs;
      this.tellNear(m, `「${m.name}」就地躺平：${Math.round(tuning.durationMs / 1000)} 秒不还手，但打它更痛。`);
    } else if (m.meme === 'laststand' && !m.laststood && ratio <= MEME_MONSTER_TUNING.laststand.hpRatio) {
      const tuning = MEME_MONSTER_TUNING.laststand;
      m.laststood = true;
      m.laststandUntil = now + tuning.durationMs;
      this.tellNear(m, `「${m.name}」硬气了：${(tuning.durationMs / 1000).toFixed(1)} 秒内不吃伤害。`);
    }
  }

  /** 杠精反伤：按减伤前的近战伤害计算，封顶攻击者最大生命的 5%，不递归触发反甲。 */
  private reflectMemeThorns(m: Monster, attacker: Player, raw: number, now: number): void {
    const damage = thornsDamage(raw, MEME_MONSTER_TUNING.thorns.rate, attacker.maxHp, false, false);
    // 挨了近战就安排一次抬杠反击，冷却期间不重复安排。
    const riposte = MEME_MONSTER_TUNING.thorns.riposte;
    if ((m.nextRiposteAt ?? 0) <= now) {
      m.riposteAt = now + riposte.delayMs;
      m.nextRiposteAt = now + riposte.cooldownMs;
    }
    if (damage <= 0 || attacker.dead || this.inSafeZone(attacker.x, attacker.z)) return;
    attacker.hp = Math.max(0, attacker.hp - damage);
    attacker.lastAttacker = m.id;
    attacker.attackedAt = attacker.lastCombatAt = now;
    this.stats.hits++;
    this.messages.broadcastNear(attacker.id, { t: 'hit', from: m.id, to: attacker.id, damage, skillFx: { thorns: true } });
    if (attacker.hp === 0) this.kill(attacker, m, now);
  }

  /** 复读机分身不复活，尸体消失后直接移除，避免长局里不断堆积。 */
  private updateMemeClones(now: number): void {
    if (!this.memeClones.size) return;
    for (const id of this.memeClones) {
      const monster = this.monstersById.get(id);
      if (monster && (!monster.dead || now < monster.hideAt)) continue;
      if (monster) {
        if (monster.inWorld) this.removeFromView(monster, false);
        this.monsterHomes.remove(id);
        this.entities.delete(id);
        this.monstersById.delete(id);
        const index = this.monsters.indexOf(monster);
        if (index >= 0) this.monsters.splice(index, 1);
        monster.inWorld = false;
      }
      this.memeClones.delete(id);
    }
  }

  private removeAfkHunter(id: number): void {
    const monster = this.monstersById.get(id);
    if (monster) {
      if (monster.inWorld) this.removeFromView(monster, false);
      this.monsterHomes.remove(id);
      this.entities.delete(id);
      this.monstersById.delete(id);
      const index = this.monsters.indexOf(monster);
      if (index >= 0) this.monsters.splice(index, 1);
      monster.inWorld = false;
    }
    this.afkHunters.delete(id);
  }

  /** 位置规划只在初始化执行；返回实际生成数量，由启动入口报告缺额。 */
  spawnMonsters(count: number, seed: number = this.map.seed): number {
    const { spawns, habitats } = (this.habitatPlanner ??= new MonsterHabitatPlanner(this.map)).plan(count, seed);
    this.spawnHints = spawns.map(({ kind, x, z, level, elite }) => ({ kind, x, z, level, ...(elite ? { elite: true as const } : {}) }));
    for (const point of spawns) this.spawnMonster(point.x, point.z, point.kind, point.level,
      point.habitatId ? habitats.get(point.habitatId) : undefined, point.elite === true, false,
      point.rare ? { rare: true, rareId: point.rareId, memeSlot: point.memeSlot } : undefined);
    return spawns.length;
  }

  private canRespawnMonster(monster: Monster, point: Point): boolean {
    const close = (x: number, z: number, margin: number) => (x - point.x) ** 2 + (z - point.z) ** 2 < margin ** 2;
    const spacing = (other: Monster) => (monster.habitat?.starterVillage && other.level >= 7)
      || (other.habitat?.starterVillage && monster.level >= 7) ? STARTER_HIGH_LEVEL_MARGIN : MONSTER_SPAWN_SPACING;
    // 从候选点查完整 AOI，死亡位置与新位置可能相距很远，也不能漏掉第 97 名玩家。
    for (const cell of this.aoi.neighbors(this.aoi.cellAt(point.x, point.z))) for (const id of this.aoi.idsIn(cell)) {
      const entity = this.entities.get(id);
      if (!entity || entity.kind === 'drop' || entity.dead || id === monster.id) continue;
      if (close(entity.x, entity.z, entity.kind === 'player' ? MONSTER_RESPAWN_PLAYER_MARGIN : spacing(entity))) return false;
    }
    for (const cell of this.monsterHomes.neighbors(this.monsterHomes.cellAt(point.x, point.z))) for (const id of this.monsterHomes.idsIn(cell)) {
      const other = this.monstersById.get(id)!;
      if (id === monster.id) continue;
      const margin = spacing(other);
      // 死亡期间也保留驻点间距，避免先刷新的怪占满后来者的栖息地，造成永久缺额。
      if (close(other.homeX, other.homeZ, margin)) return false;
    }
    return true;
  }

  /** 推进一个固定步长（1 / TICK_RATE 秒）。now 是这个 tick 对应的服务器时间。 */
  tick(now: number): void {
    this.simulate(now);
    this.publisher.publish(now, this.tickCount);
  }

  private simulate(now: number): void {
    const start = performance.now();
    if (now - this.clock > TICK_MS + .001) this.skipKeyboardTime(now - TICK_MS);
    this.clock = now;
    if (this.skillHistory.size || this.skillCursor) this.expireCooldowns(now);
    this.tickCount++;
    if (this.tickCount % 20 === 1) this.military.roll(now);
    this.duels.tick(now);
    this.parties.tick(now);
    if (this.tickCount % 100 === 1) this.platforms.tick(now);
    for (const m of this.monsters) {
      if (!m.dead) this.updateCombatMotion(m, now);
      if (!m.dead) this.tickBleed(m, now);
      if (m.frostUntil && m.frostUntil <= now) { m.frostUntil = undefined; this.broadcastEffects(m, now); }
      if (m.brokenArmorUntil && m.brokenArmorUntil <= now) { m.brokenArmorUntil = undefined; this.broadcastEffects(m, now); }
    }
    for (const p of this.players.values()) if (!p.dead) this.updateCombatMotion(p, now);
    this.processPathQueue(now);
    const pathsDone = performance.now();
    this.updateDragonSchedule(now);
    this.updateRiftSurge(now);
    this.updateAfkHunter(now);
    this.updateMemeClones(now);
    this.updateBosses(now);
    this.ai.update(this.monsters, now);
    if (this.tickCount % 10 === 0) { this.pruneThreat(); this.sendThreatStates(now); }
    const monstersDone = performance.now();
    this.dropGrid.publishDue(now);
    this.planPickUps(now);
    const pickupsDone = performance.now();

    const profile = this.profile;
    for (const p of this.players.values()) {
      const stateAt = profile?.playerState.start() ?? -1;
      if (p.disconnectedUntil === null && this.tickCount % TICK_RATE === p.id % TICK_RATE)
        this.growth.sample(p, !p.dead && (!!p.path || !!p.motion || p.moving || now - p.lastCombatAt < 5000));
      this.expireEffects(p, now);
      if (!p.dead) this.tickBleed(p, now);
      this.tickMage(p, now);
      this.tickProfession(p, now);
      if (p.dead) {
        if (now >= p.respawnAt && p.lootWrites === 0) this.respawn(p, now);
        profile?.playerState.finish(stateAt);
        continue;
      }
      const sets = this.effectsFor(p);
      if (sets[4]) this.updateSetShield(p, now);
      if (sets[5]) this.updateDragonBlood(p, now);
      if (p.setRuntime.oathShieldUntil > 0 && p.setRuntime.oathShieldUntil <= now) {
        p.setRuntime.oathShield = 0;
        p.setRuntime.oathShieldUntil = 0;
        this.sendSetState(p, now);
      }
      if (p.setRuntime.dragonBloodUntil > 0 && p.setRuntime.dragonBloodUntil <= now) {
        p.setRuntime.dragonBloodUntil = 0;
        this.sendSetState(p, now);
      }
      if (p.setRuntime.sundrakeUntil > 0 && p.setRuntime.sundrakeUntil <= now) {
        p.setRuntime.sundrakeUntil = 0;
        this.sendSetState(p, now);
      }
      profile?.playerState.finish(stateAt);
      if (p.disconnectedUntil !== null || p.motion) continue;
      if (p.rationsUntil && now >= (p.nextRationAt ?? Infinity)) {
        if (now <= p.rationsUntil) {
          const amount = Math.min(3, p.maxHp - p.hp);
          if (amount > 0) { p.hp += amount; this.messages.broadcastNear(p.id, { t: 'heal', id: p.id, amount }); }
        }
        p.nextRationAt = now + 1000;
        if (now >= p.rationsUntil || p.hp >= p.maxHp) p.rationsUntil = p.nextRationAt = undefined;
      }
      if (p.path && (!this.keyboardSteps.size || !this.keyboardSteps.has(p))) {
        const movedAt = profile?.movement.start() ?? -1;
        // 落地可能发生在两个 tick 之间，空中的那部分时间已经算进了跳跃。
        const speed = this.playerSpeedFactor(p, now);
        if (p.keyboardAt !== undefined) {
          const until = Math.min(now, p.keyboardAt + (p.keyboardRemainingMs ?? TICK_MS));
          p.moving = stepMover(p, keyboardDistance(p.keyboardAt, until, speed));
          p.keyboardAt = until;
          p.keyboardSettledThrough = Math.max(p.keyboardSettledThrough, until);
        } else {
          const dt = p.jumpLandedAt === undefined ? DT : Math.min(DT, (now - p.jumpLandedAt) / 1000);
          p.moving = stepMover(p, MOVE_SPEED * speed * dt);
        }
        profile?.movement.finish(movedAt);
        this.view.afterMove(p);
      }
      if (p.keyboardRemainingMs !== undefined) p.keyboardRemainingMs = undefined;
      if (p.jumpLandedAt !== undefined) p.jumpLandedAt = undefined;
      // 本步只有计划中的胜者能捡到；仍按移动后的真实位置重新核对距离与视线。
      if (this.plannedPickers.size && p.lootWrites === 0 && this.plannedPickers.has(p)) this.pickUpNearby(p, now);
      const combatAt = profile?.combat.start() ?? -1;
      if (p.firearm.reloadUntil !== null || p.firearm.charge || isPistol(p.publishedEquipment)) this.updateFirearm(p, now);
      if (p.targetId !== 0 && (!p.manualAttack || p.manualAttackUntil > now)) this.playerAttack(p, now);
      else if (p.targetId === 0 && p.manualAttackUntil > now) this.playerMissAttack(p, now);
      profile?.combat.finish(combatAt);
      if (this.tickCount % 10 === p.id % 10) this.checkPatrols(p, now);
    }

    const playersDone = performance.now();
    // 本帧的所有攻击结算后再检查到期，避免恰好第六秒命中时先松手再握紧。
    for (const p of this.players.values()) {
      if (p.combatStanceUntil !== undefined && p.combatStanceUntil <= now) this.setCombatStance(p, undefined);
      this.interactions.tickVillageRest(p, now, this.villages);
    }
    this.duels.tick(now);
    this.relics.tick(now);
    this.interactions.tick(now);
    this.expireDrops(now);
    if (this.tickCount % 60 === 0) {
      const wallNow = Date.now();
      for (const p of this.players.values()) {
        if (!refreshWeeklyState(p.quests.weekly, p.level, wallNow)) continue;
        if (p.lootWrites > 0) {
          p.questUpdatePending = true;
          p.questCheckpointPending = true;
        } else {
          this.sendQuests(p);
          this.checkpoint(p);
        }
      }
    }
    this.phases.tickPaths.add(pathsDone - start);
    this.phases.tickMonsters.add(monstersDone - pathsDone);
    this.phases.tickPickupPlan.add(pickupsDone - monstersDone);
    this.phases.tickPlayers.add(playersDone - pickupsDone);
    this.phases.tickEvents.add(performance.now() - playersDone);
  }

  private setCombatStance(p: Player, until: number | undefined): void {
    // 反甲可能先击倒攻击者。同一击的套装追加结算不能重新激活死者的姿势，倒地清理仍须广播。
    if (p.classId !== 'adventurer' || (p.dead && until !== undefined)) return;
    const changed = (p.combatStanceUntil === undefined) !== (until === undefined);
    p.combatStanceUntil = until;
    if (changed && carriesTwoHandedMelee(p))
      this.messages.broadcastNear(p.id, { t: 'combatStance', id: p.id, active: until !== undefined });
  }

  private expireEffects(p: Player, now: number): void {
    let changed = false;
    if (p.repelUntil && p.repelUntil <= now) { p.repelUntil = undefined; changed = true; }
    if (p.brokenArmorUntil && p.brokenArmorUntil <= now) { p.brokenArmorUntil = undefined; changed = true; }
    if (p.armorBreakUntil && p.armorBreakUntil <= now) { p.armorBreakUntil = undefined; changed = true; }
    if (p.chargedStrikeUntil && p.chargedStrikeUntil <= now) { p.chargedStrikeUntil = 0; changed = true; }
    if (p.guardUntil && p.guardUntil <= now) { p.guardUntil = 0; changed = true; }
    if (p.battleFuryUntil && p.battleFuryUntil <= now) { p.battleFuryUntil = 0; changed = true; }
    if (p.battleShoutUntil && p.battleShoutUntil <= now) { p.battleShoutUntil = 0; changed = true; }
    if (p.blockUntil && p.blockUntil <= now) { p.blockUntil = 0; changed = true; }
    if (p.counterReadyUntil && p.counterReadyUntil <= now) { p.counterReadyUntil = 0; changed = true; }
    if (p.counterEmpoweredUntil && p.counterEmpoweredUntil <= now) { p.counterEmpoweredUntil = 0; changed = true; }
    if (p.profession.chargeFollowUntil && p.profession.chargeFollowUntil <= now) { p.profession.chargeFollowUntil = undefined; changed = true; }
    if (p.profession.blessing && p.profession.blessing.until <= now) { p.profession.blessing = undefined; changed = true; }
    if (p.profession.hasteUntil && p.profession.hasteUntil <= now) { p.profession.hasteUntil = undefined; changed = true; }
    if (changed) {
      this.sendSkillState(p, now);
      this.broadcastEffects(p, now);
    }
  }

  private checkPatrols(p: Player, now: number): void {
    let changed = false;
    for (const [site, point] of this.patrolPoints) {
      if (Math.hypot(point.x - p.x, point.z - p.z) > QUEST_INTERACTION_RANGE) continue;
      if (this.creditPatrolSite(p, site)) changed = true;
      if (this.creditWeekly(p, 'patrol', { site })) changed = true;
      for (const mate of this.parties.members(p.characterId)) {
        if (mate === p || mate.dead || mate.trialId !== undefined) continue;
        if (Math.hypot(point.x - mate.x, point.z - mate.z) > PARTY_SHARE_RADIUS) continue;
        if (!this.parties.shareReady(p.characterId, mate.characterId, now)) continue;
        const contractChanged = this.creditPatrolSite(mate, site);
        const weeklyChanged = this.creditWeekly(mate, 'patrol', { site });
        if (!contractChanged && !weeklyChanged) continue;
        this.sendQuests(mate);
        this.checkpoint(mate);
      }
    }
    if (changed) {
      this.sendQuests(p);
      this.checkpoint(p);
    }
  }

  /** 只对这名玩家当前可接的巡查委托记一次；周悬赏进度由 creditWeekly 单独处理。 */
  private creditPatrolSite(p: Player, site: PatrolSiteId): boolean {
    const offers = questSnapshot(p.quests, p.characterId, p.level).offers;
    let changed = false;
    for (const progress of p.quests.active) {
      const offer = offers[progress.slot];
      if (offer?.kind !== 'patrol' || !offer.sites?.includes(site)) continue;
      progress.visited ??= [];
      if (progress.visited.includes(site)) continue;
      progress.visited.push(site);
      progress.count = progress.visited.length;
      changed = true;
    }
    return changed;
  }

  /** 坐骑只乘在移速倍率上，不改变任何战斗属性、伤害、回复、掉落或经验。 */
  private playerSpeedFactor(p: Player, now: number): number {
    return (p.relicId ? RELIC.speed : 1) * (p.mount ? MOUNT_SPEED_FACTOR : 1) * frostSpeedFactor(true, p.frostUntil, now) * playerSpeed(p, now);
  }

  /** 离场只写本人。按角色号轮转，始终以当前记录的截止时间为准。 */
  private expireCooldowns(now: number): void {
    const cursor = this.skillCursor ??= this.skillHistory.keys();
    for (let i = 0; i < 64; i++) {
      const next = cursor.next();
      if (next.done) { this.skillCursor = undefined; break; }
      if (this.skillHistory.get(next.value)!.expiresAt <= now) this.skillHistory.delete(next.value);
    }
  }

  /** 主循环放弃追赶时，只扣掉与跳过区间重叠的时间，保留之前已排队的按键时长。 */
  private skipKeyboardTime(resume: number): void {
    const skip = (from: number, until = resume) =>
      from + Math.max(0, Math.min(resume, until) - Math.max(this.clock, from));
    for (const p of this.players.values()) {
      // 已入队的路段在下方单独扣除重叠时间，尚在网关的输入也不能补走跳过的区间。
      p.keyboardSettledThrough = Math.max(p.keyboardSettledThrough, resume);
      if (p.keyboardAt !== undefined) p.keyboardAt = skip(p.keyboardAt);
      if (p.jumpMoveTarget?.keyboardAt !== undefined) p.jumpMoveTarget.keyboardAt = skip(p.jumpMoveTarget.keyboardAt);
    }
    for (const step of this.keyboardSteps.values()) {
      for (const segment of step.segments) segment.from = skip(segment.from, segment.until);
      step.segments = step.segments.filter(segment => segment.from < segment.until);
    }
  }

  /** 换向或松键前记下还没走完的时间。不能把不到一个 tick 的轻点随 pendingTarget 一起丢掉。 */
  private closeKeyboardSegment(p: Player, now: number, stopSeq?: number): void {
    // 收包时跳跃可能已经结束，但主循环还没推进到落地的那一步。
    const start = p.jumpMoveTarget?.keyboardAt ?? p.keyboardAt;
    if (start === undefined || (p.motion && now < p.motion.until)) return;
    let step = this.keyboardSteps.get(p);
    if (!step) {
      step = { segments: [], until: now };
      this.keyboardSteps.set(p, step);
    }
    const goal = p.jumpMoveTarget ?? p.pendingTarget ?? p.path?.[p.pathIndex];
    if (goal && now > start) step.segments.push({ from: start, until: now, goal });
    step.until = now;
    step.stopSeq = stopSeq;
  }

  /** 每次换向都从上一段的实际终点检查直达，保留墙角转折，不追加 A*。 */
  private applyKeyboardSteps(now: number): number {
    let budget = MAX_DIRECT_MOVES_PER_TICK;
    for (const [p, step] of this.keyboardSteps) {
      if (p.dead || p.disconnectedUntil !== null) {
        this.keyboardSteps.delete(p);
        continue;
      }
      if (p.motion) continue; // 跳跃续行只在落地后结算。新技能和断线均已由 stopPlayer 清理。
      const { segments, stopSeq } = step;
      let remaining = TICK_MS;
      if (segments.length && segments[0].from < now) {
        if (!budget) break;
        const probe = { x: p.x, z: p.z, path: null as Point[] | null, pathIndex: 1 };
        const speed = this.playerSpeedFactor(p, now);
        let done = 0;
        for (const segment of segments) {
          const { from, until, goal } = segment;
          if (!budget || remaining <= 0 || from >= now) break;
          const end = Math.min(now, until, from + remaining);
          budget--;
          if (Math.hypot(goal.x - probe.x, goal.z - probe.z) <= SHORT_DIRECT_MOVE_RANGE &&
              this.pathfinder.lineOfSight(probe.x, probe.z, goal.x, goal.z)) {
            setPath(probe, [p, goal]);
            stepMover(probe, keyboardDistance(from, end, speed));
          }
          remaining -= end - from;
          p.keyboardSettledThrough = Math.max(p.keyboardSettledThrough, end);
          if (end < until) {
            segment.from = end;
            break;
          }
          done++;
        }
        segments.splice(0, done);
        if (p.x !== probe.x || p.z !== probe.z) {
          p.x = probe.x; p.z = probe.z;
          this.view.afterMove(p);
        }
      }
      // 等待检查的时间不计入移动，未结算的片段也不能提前确认。
      if (segments.length || step.until > now) continue;
      this.keyboardSteps.delete(p);
      if (p.keyboardAt !== undefined) p.keyboardRemainingMs = remaining;
      else if (stopSeq !== undefined) {
        p.conn.send({ t: 'moveStopped', seq: stopSeq, time: now, x: p.x, z: p.z });
      }
    }
    return budget;
  }

  private processPathQueue(now: number): void {
    let directBudget = this.applyKeyboardSteps(now);
    for (const batch of this.completedPaths) {
      this.pathApply.add(performance.now() - batch.receivedAt);
      for (const result of batch.paths) {
        const p = this.pathOwner(result);
        if (!p) continue;
        const next = result.path?.[1];
        if (next && (p.x !== result.from.x || p.z !== result.from.z) && !this.pathfinder.lineOfSight(p.x, p.z, next.x, next.z)) {
          // 原路线已把角色带到墙另一侧。从当前位置重算，保持原命令的等待计时。
          this.retryPath(result);
        } else {
          p.pathJobSeq = null;
          if (result.path) { setPath(p, result.path); p.moving = p.path !== null; }
          this.moveWait.add(Math.max(0, now - p.requestedAt));
        }
      }
    }
    this.completedPaths.length = 0;
    const queue = this.pathQueue;
    if (queue.length === 0) return;
    this.pathQueue = [];
    let budget = MAX_PATHFINDS_PER_TICK;
    const threaded = this.compute?.hasPaths;
    let capacity = this.compute?.pathCapacity ?? 0;
    const jobs: PathJob[] = [];
    for (const p of queue) {
      // 已经离线的玩家直接丢掉。
      if (this.players.get(p.id) !== p) continue;
      const target = p.pendingTarget;
      if (!target) {
        p.queued = false;
        continue;
      }
      if (p.keyboardAt !== undefined) {
        // 旧路线的有效时间已经记入上一段方向输入，不能在等待新路线时再次推进。
        p.path = null;
        p.moving = false;
        if (p.keyboardAt > now || this.keyboardSteps.has(p) || !directBudget) {
          this.pathQueue.push(p);
          continue;
        }
      }
      const due = now - p.lastPathAt >= MOVE_MIN_INTERVAL_MS;
      // 按键改向可以在下一个模拟步替换直线路径。同一玩家只检查最后一个落点，
      // 隔墙、超距或检查额度用尽时仍按原间隔排队，不能借此增加 A* 次数。
      const short = !due && Math.hypot(target.x - p.x, target.z - p.z) <= SHORT_DIRECT_MOVE_RANGE;
      // 同一掉落旁有许多人重复点脚下时，这些停步不占其他人的直线或绕墙额度。
      let direct = target.x === p.x && target.z === p.z;
      if (!direct && directBudget > 0 && ((threaded && due) || short)) {
        directBudget--;
        direct = this.pathfinder.lineOfSight(p.x, p.z, target.x, target.z);
      }
      if ((!due && !direct) || (threaded ? !direct && capacity === 0 : budget === 0)) {
        this.stats.deferredPathfinds++;
        this.pathQueue.push(p);
        continue;
      }
      p.queued = false;
      p.pendingTarget = null;
      p.lastPathAt = now;
      this.stats.pathfinds++;
      if (threaded && !direct) {
        capacity--;
        this.pathDispatch.add(now - p.requestedAt);
        p.pathJobSeq = p.moveSeq;
        jobs.push({ id: p.id, seq: p.moveSeq, from: { x: p.x, z: p.z }, to: target });
        continue;
      }
      if (!threaded) budget--;
      const path = direct ? [{ x: p.x, z: p.z }, target] : this.pathfinder.findPath(p.x, p.z, target.x, target.z);
      this.moveWait.add(Math.max(0, now - p.requestedAt));
      // 找不到路时保持原来的移动。客户端预测用的是同一套规则。
      if (path) {
        setPath(p, path);
        p.moving = p.path !== null;
      }
    }
    if (jobs.length) this.compute!.submit(jobs, (batch, result) => {
      if (result) this.completedPaths.push({ paths: result, receivedAt: performance.now() });
      else for (const job of batch) this.retryPath(job);
    }, job => !!this.pathOwner(job));
  }

  private pathOwner(job: PathJob): Player | undefined {
    const p = this.players.get(job.id);
    return p && p.moveSeq === job.seq && p.pathJobSeq === job.seq && !p.dead && p.disconnectedUntil === null ? p : undefined;
  }

  private retryPath(job: PathJob): void {
    const p = this.players.get(job.id);
    if (!p || p.moveSeq !== job.seq || p.queued || p.dead || p.disconnectedUntil !== null) return;
    p.pathJobSeq = null;
    p.pendingTarget = job.to;
    p.queued = true;
    this.pathQueue.push(p);
  }

  // ---- 战斗 ----

  private updateBosses(now: number): void {
    const boss = this.boss;
    if (!boss || boss.dead || !boss.inWorld) return;
    const scale = this.dragonEnraged(now) ? ANCIENT_DRAGON.enrageMultiplier : 1;
    if (boss.bossCast && now >= boss.bossCast.resolvesAt) {
      this.resolveBossCast(boss, boss.bossCast, now, scale);
      boss.bossCast = null;
      boss.nextBossSkillAt = now + ANCIENT_DRAGON.skillIntervalMs;
      this.messages.broadcastNear(boss.id, { t: 'bossCast', id: boss.id, cast: null });
    }
    const ready = !boss.bossCast && now >= boss.nextBossSkillAt;
    const { engaged, melee: target, breath } = this.bossTargets(boss, now, ready && boss.nextBossSkill === 'breath');
    if ((target?.id ?? 0) !== boss.targetId) {
      const previous = boss.targetId;
      boss.targetId = target?.id ?? 0;
      boss.threatSwitchAt = now;
      this.monsterTargetChanged(boss, previous);
    }
    if (!engaged) {
      if (this.dragonLastEngagedAt !== null && now - this.dragonLastEngagedAt >= ANCIENT_DRAGON.resetMs) {
        this.resetDragonFight(boss);
      }
      return;
    }
    this.dragonLastEngagedAt = now;
    if (ready && (boss.nextBossSkill === 'slam' || breath)) {
      // 吐息只在预警开始时决定朝向。之后玩家可以离开扇形。
      const aim = breath ?? target;
      const yaw = aim ? Math.atan2(aim.x - boss.x, aim.z - boss.z) : 0;
      const delay = boss.nextBossSkill === 'breath'
        ? ANCIENT_DRAGON.breath.warningMs
        : ANCIENT_DRAGON.slam.warningMs;
      boss.bossCast = { skill: boss.nextBossSkill, x: boss.x, z: boss.z, yaw, resolvesAt: now + delay };
      boss.nextBossSkill = boss.nextBossSkill === 'breath' ? 'slam' : 'breath';
      this.messages.broadcastNear(boss.id, { t: 'bossCast', id: boss.id, cast: boss.bossCast });
      return;
    }
    if (!target || boss.bossCast || now < boss.nextAttackAt) return;
    boss.nextAttackAt = now + boss.attackIntervalMs;
    this.dealDamage(boss, target, Math.round(boss.attackDamage * scale), now);
  }

  /** 开战超过狂暴时间后伤害翻倍。 */
  private dragonEnraged(now: number): boolean {
    const status = this.dragon.status;
    return status.phase === 'alive' && status.enrageAt !== undefined && now >= status.enrageAt;
  }

  /** 巨龙挨打或出手都算交战：第一次交战开始狂暴计时。 */
  private engageDragon(now: number): void {
    if (!this.boss || this.boss.hp <= 0) return;
    if (this.dragon.engage(now)) this.messages.broadcastAll({ t: 'bossStatus', status: this.dragon.status });
    this.dragonLastEngagedAt = now;
  }

  /** 是否维持交战、普攻击打谁、吐息朝哪里，分别按感知圈、近战范围和扇形射程判断。 */
  private bossTargets(boss: Monster, now: number, aimBreath: boolean) {
    const meleeIds: number[] = [];
    let nearest: Player | undefined, nearestMelee: Player | undefined, breath: Player | undefined;
    let nearestD = Infinity, meleeD = Infinity, breathD = Infinity, breathThreat = -1, hasThreat = false;
    for (const p of this.playersNear(boss)) {
      if (p.disconnectedUntil !== null || this.inSafeZone(p.x, p.z)) continue;
      const d = Math.hypot(p.x - boss.x, p.z - boss.z);
      if (d > boss.aggroRadius) continue;
      if (d < nearestD) { nearest = p; nearestD = d; }
      const entry = boss.threat.get(p.id);
      if (entry) hasThreat = true;
      if (d > boss.stopDistance && (!aimBreath || d > ANCIENT_DRAGON.breath.range)) continue;
      if (!this.pathfinder.lineOfSight(boss.x, boss.z, p.x, p.z)) continue;
      if (d <= boss.stopDistance) {
        if (d < meleeD) { nearestMelee = p; meleeD = d; }
        if (entry) meleeIds.push(p.id);
      }
      if (aimBreath) {
        const value = entry ? decayThreat(entry, now) : 0;
        // 有仇恨时平局按编号，所有人都没有仇恨时取最近者。
        if (!breath || value > breathThreat || (value === breathThreat &&
          (value > 0 ? p.id < breath.id : d < breathD))) {
          breath = p; breathThreat = value; breathD = d;
        }
      }
    }
    const meleeId = chooseThreatTarget(boss.threat, meleeIds, now, boss.targetId, boss.threatSwitchAt);
    const melee = meleeId ? this.players.get(meleeId) : nearestMelee;
    const initial = melee ?? (!hasThreat ? nearest : undefined);
    if (initial && !boss.threat.has(initial.id)) addThreat(boss.threat, initial.id, THREAT_INITIAL, now);
    return { engaged: !!nearest, melee, breath };
  }

  private resolveBossCast(boss: Monster, cast: NonNullable<Monster['bossCast']>, now: number, scale = 1): void {
    const damage = Math.round(dragonStats(boss.level)[cast.skill] * scale);
    for (const p of this.playersNear(boss)) {
      if (p.disconnectedUntil !== null || this.inSafeZone(p.x, p.z)) continue;
      const dx = p.x - cast.x, dz = p.z - cast.z;
      const distance = Math.hypot(dx, dz);
      if (cast.skill === 'slam') {
        if (distance <= ANCIENT_DRAGON.slam.radius) {
          this.dealDamage(boss, p, damage, now, undefined, {}, 'ground');
        }
        continue;
      }
      if (distance > ANCIENT_DRAGON.breath.range) continue;
      const angle = Math.atan2(dx, dz);
      const delta = Math.atan2(Math.sin(angle - cast.yaw), Math.cos(angle - cast.yaw));
      if (Math.abs(delta) <= ANCIENT_DRAGON.breath.halfAngle &&
        this.pathfinder.lineOfSight(cast.x, cast.z, p.x, p.z)) {
        this.dealDamage(boss, p, damage, now, undefined, {}, 'breath');
      }
    }
  }

  /** 只读已落库的装备快照，混穿的三个阈值分别缓存。 */
  private effectsFor(p: Player): SetEffects {
    let effects = this.setEffectCache.get(p.publishedEquipment);
    if (!effects) {
      effects = setEffects(p.publishedEquipment);
      this.setEffectCache.set(p.publishedEquipment, effects);
    }
    return effects;
  }

  private setActive(p: Player, key: ArmorSeriesId, pieces: 2 | 4 | 5): boolean {
    return hasSetEffect(this.effectsFor(p), key, pieces);
  }

  /** 曜龙觉醒时的法力折扣；PvP 只减 25%，切磋不享受。 */
  private mageManaCost(p: Player, skill: MageSpell, now: number, pvpTarget = false, duel = false): number {
    const base = SKILLS[skill].manaCost!;
    if (!this.setActive(p, 'sundrake', 5) || p.setRuntime.sundrakeUntil <= now) return base;
    const multiplier = duel ? 1 : pvpTarget ? SET_SUNDRAKE_PVP_COST_MULTIPLIER : SET_SUNDRAKE_COST_MULTIPLIER;
    return Math.max(1, Math.round(base * multiplier));
  }

  private sundrakeActive(p: Player, now: number): boolean {
    return this.setActive(p, 'sundrake', 5) && p.setRuntime.sundrakeUntil > now;
  }

  private spellCritChance(p: Player, now: number, pvpTarget: boolean, duel: boolean): number {
    const awakened = this.sundrakeActive(p, now) && !duel;
    return Math.min(AFFIX_CAPS.critRate,
      p.stats.critRate + p.stats.mage.spellCritRate + (awakened ? (pvpTarget ? SET_SUNDRAKE_PVP_CRIT_RATE : SET_SUNDRAKE_CRIT_RATE) : 0));
  }

  private spellCritDamage(p: Player): number {
    return Math.min(AFFIX_CAPS.critDamage, p.stats.critDamage + p.stats.mage.spellCritDamage);
  }

  /** 法术增伤按加算汇总，再统一乘到主伤害上。 */
  private spellPower(p: Player, skill: MageSpell, now: number, pvpTarget: boolean, duel: boolean): number {
    let power = p.stats.mage.spellPower;
    if (this.setActive(p, 'sundrake', 4) && p.hp > 0 && p.hp / p.maxHp < SET_SUNDRAKE_LOW_HP_THRESHOLD) {
      power += SET_SUNDRAKE_LOW_HP_BONUS;
    }
    if (this.sundrakeActive(p, now) && !duel) {
      power += pvpTarget ? SET_SUNDRAKE_PVP_SPELL_POWER : SET_SUNDRAKE_SPELL_POWER;
    }
    if (skill === 'arcaneBurst') power += p.stats.mage.burstPower;
    const staff = staffSpec(p.publishedEquipment);
    if (staff && now - p.staffStillSince >= staff.stillMs) {
      power += staff.stillSpellPower * (pvpTarget ? .6 : 1);
    }
    return Math.min(SET_SPELL_POWER_CAP, power);
  }

  /** 换装后清理已经不满足件数的临时状态，避免脱下一件后还保留护盾或龙血。 */
  private syncSetRuntime(p: Player, now: number): void {
    if (!this.setActive(p, 'oathkeeper', 4)) {
      p.setRuntime.oathShield = 0;
      p.setRuntime.oathShieldUntil = 0;
      p.setRuntime.nextOathShieldAt = Math.max(p.setRuntime.nextOathShieldAt, now + SET_OATH_SHIELD_INTERVAL_MS);
    }
    if (!this.setActive(p, 'oathkeeper', 5)) p.setRuntime.lastStandUntil = 0;
    if (!this.setActive(p, 'dragonspawn', 5)) p.setRuntime.dragonBloodUntil = 0;
    if (!this.setActive(p, 'sundrake', 5)) p.setRuntime.sundrakeUntil = 0;
    this.sendSetState(p, now);
  }

  private setFx(p: Player, pieces: 4 | 5, effect: SetFxKind, amount?: number, nearby = false): void {
    const source = this.effectsFor(p)[pieces];
    if (!source) return;
    const msg: Extract<ServerMsg, { t: 'setFx' }> = { t: 'setFx', id: p.id, set: source.id, effect,
      ...(amount === undefined ? {} : { amount }) };
    if (nearby) this.messages.broadcastNear(p.id, msg);
    else p.conn.send(msg);
  }

  /** 脱下最后一件也要发送空状态，及时移除护盾和觉醒提示。 */
  private sendSetState(p: Player, now: number): void {
    const runtime = p.setRuntime, five = this.effectsFor(p)[5];
    const effects: { set: SetId; effect: SetFxKind; until: number }[] = [];
    if (five) {
      if (runtime.lastStandUntil > now) effects.push({ set: five.id, effect: 'lastStand', until: runtime.lastStandUntil });
      if (runtime.dragonBloodUntil > now) effects.push({ set: five.id, effect: 'dragonBlood', until: runtime.dragonBloodUntil });
      if (runtime.sundrakeUntil > now) effects.push({ set: five.id, effect: 'sundrake', until: runtime.sundrakeUntil });
    }
    if (effects.length || runtime.oathShield > 0) this.sentSetState.add(p);
    else if (!this.sentSetState.delete(p)) return;
    p.conn.send({ t: 'setState', id: p.id, ...(runtime.oathShield > 0 ? { shield: runtime.oathShield } : {}), effects });
  }

  private dragonBloodActive(p: Player, now: number): boolean {
    return this.setActive(p, 'dragonspawn', 5) && p.setRuntime.dragonBloodUntil > now;
  }

  private updateDragonBlood(p: Player, now: number): void {
    if (!this.setActive(p, 'dragonspawn', 5) || p.dead) return;
    if (p.setRuntime.dragonBloodUntil > now) return;
    if (p.setRuntime.dragonBloodReadyAt > now || p.hp <= 0 || p.hp / p.maxHp >= SET_DRAGON_BLOOD_THRESHOLD) return;
    // 切磋中的临时伤势不能触发龙血，即使受击者尚未选中对手或已取消选敌。
    if (this.duels.opponentId(p.id)) return;
    p.setRuntime.dragonBloodUntil = now + SET_DRAGON_BLOOD_MS;
    p.setRuntime.dragonBloodReadyAt = now + SET_DRAGON_BLOOD_COOLDOWN_MS;
    this.setFx(p, 5, 'dragonBlood', undefined, true);
    this.sendSetState(p, now);
  }

  /** 曜龙 5 件：受伤后仍存活且低于 35% 生命时进入觉醒；切磋不触发。 */
  private updateSundrake(p: Player, now: number): void {
    if (!this.setActive(p, 'sundrake', 5) || p.dead) return;
    if (p.setRuntime.sundrakeUntil > now) return;
    if (p.setRuntime.sundrakeReadyAt > now || p.hp <= 0 || p.hp / p.maxHp >= SET_SUNDRAKE_THRESHOLD) return;
    if (this.duels.pair(p.id, p.targetId, now) || this.duels.opponentId(p.id) !== 0) return;
    p.setRuntime.sundrakeUntil = now + SET_SUNDRAKE_MS;
    p.setRuntime.sundrakeReadyAt = now + SET_SUNDRAKE_COOLDOWN_MS;
    this.setFx(p, 5, 'sundrake', undefined, true);
    this.sendSetState(p, now);
  }

  /** 誓约护盾每 12 秒补充一次；已有护盾时不叠加，等它自然到期。 */
  private updateSetShield(p: Player, now: number): void {
    if (!this.setActive(p, 'oathkeeper', 4) || p.dead) return;
    const expired = p.setRuntime.oathShield > 0 && p.setRuntime.oathShieldUntil <= now;
    if (expired) {
      p.setRuntime.oathShield = 0;
      this.sendSetState(p, now);
    }
    if (now < p.setRuntime.nextOathShieldAt || p.setRuntime.oathShield > 0) return;
    p.setRuntime.oathShield = Math.max(1, Math.round(p.maxHp * SET_OATH_SHIELD_FRACTION));
    p.setRuntime.oathShieldUntil = now + SET_OATH_SHIELD_MS;
    p.setRuntime.nextOathShieldAt = now + SET_OATH_SHIELD_INTERVAL_MS;
    this.setFx(p, 4, 'oathShield', p.setRuntime.oathShield);
    this.sendSetState(p, now);
  }

  /** 套装护盾先吸收伤害，再走护甲和免死；返回剩余伤害。 */
  private absorbSetShield(target: Player, amount: number, now: number): number {
    const runtime = target.setRuntime;
    if (runtime.oathShieldUntil <= now) {
      runtime.oathShield = 0;
      return amount;
    }
    if (runtime.oathShield <= 0) return amount;
    const absorbed = Math.min(runtime.oathShield, amount);
    runtime.oathShield -= absorbed;
    if (absorbed > 0) this.sendSetState(target, now);
    return amount - absorbed;
  }

  /**
   * 玩家对目标的一次攻击判定。客户端负责把角色走到目标旁边，
   * 移动不阻断普通攻击；目标、距离、视线、冷却和技能硬直仍由服务器判定。
   */
  private playerAttack(p: Player, now: number): void {
    // 爆破已锁定地点，普通攻击清理失效目标不能取消读条；主动操作仍走各自的取消入口。
    if (p.mageCast) return;
    const target = this.attackTarget(p, p.targetId, now);
    if (!target) {
      this.rejectTarget(p, p.targetId);
      return;
    }
    if (this.evadingMonster(target)) {
      this.rejectTarget(p, target.id, 'evading');
      return;
    }
    if (p.motion || now < p.nextAttackAt) return;
    const pistol = isPistol(p.publishedEquipment);
    const staff = isStaff(p.publishedEquipment);
    if ((pistol || isPistol(p.equipment)) && (p.lootWrites || !this.canHandleFirearm(p, now)
      || p.firearm.rounds === 0 || p.firearm.reloadUntil !== null ||
      (target.kind === 'monster' && this.inSafeZone(p.x, p.z)))) return;
    const bow = isBow(p.publishedEquipment);
    if ((staff || bow) && p.lootWrites) return;
    if ((pistol || staff || bow) && target.kind === 'monster' && this.inSafeZone(p.x, p.z)) return;
    const reach = attackProfile(p.publishedEquipment, p.level).range + (target.kind === 'monster' ? target.combatRadius : 0);
    if (Math.hypot(target.x - p.x, target.z - p.z) > reach) return;
    if (!this.pathfinder.lineOfSight(p.x, p.z, target.x, target.z)) return;
    // 通过射程、视线与冷却校验才算出手，起身通知要先于命中或落空。
    this.interactions.endVillageRest(p);
    // 第三方出手先结束切磋，再施加本次破甲；结束时清理旧破甲不能吞掉外来攻击的效果。
    this.duels.beforeDamage(p, target, now);
    const pvpTarget = target.kind === 'player';
    const dragonBlood = this.dragonBloodActive(p, now);
    p.nextAttackAt = now + p.stats.interval *
      (p.battleFuryUntil > now ? BATTLE_FURY_INTERVAL_MULTIPLIER : 1) *
      ((p.profession.hasteUntil ?? 0) > now ? RANGER_HASTE_INTERVAL_MULTIPLIER : 1) *
      (dragonBlood ? (pvpTarget ? 0.95 : SET_DRAGON_BLOOD_INTERVAL_MULTIPLIER) : 1);
    if (target.kind === 'monster') {
      const accuracy = attributeAccuracy(p.classId, p.activePoints);
      const chance = monsterHitPercent(accuracy, target.level,
        target.monsterKind === 'ancientDragon' ? 'dragon' : target.elite ? 'elite' : 'regular');
      // 出手消耗时间和弹药。重击、破甲及命中收益留到真正命中时才结算。
      if (chance < 100 && this.accuracyRandom() >= chance / 100) {
        p.lastCombatAt = now;
        this.setCombatStance(p, now + REGEN_DELAY_MS);
        if (pistol) this.spendRound(p, now);
        const dx = target.x - p.x, dz = target.z - p.z, distance = Math.hypot(dx, dz);
        this.broadcastMiss(p, p.nextAttackAt - now,
          distance ? { x: dx / distance, z: dz / distance } : { x: 0, z: 1 }, target.id);
        return;
      }
    }
    let damage = levelDamage(p.stats.damage, p.level);
    // 重击先消耗并广播状态，再发送 hit；必须把本次强化带到命中，不能让客户端猜。
    const skillFx: NonNullable<Extract<ServerMsg, { t: 'hit' }>['skillFx']> = {};
    if (p.battleFuryUntil > now) {
      skillFx.battleFury = true;
      damage = Math.max(1, Math.round(damage * BATTLE_FURY_DAMAGE_MULTIPLIER));
    }
    if (p.chargedStrikeUntil > now) {
      skillFx.chargedStrike = true;
      damage = Math.max(1, Math.round(damage * CHARGED_STRIKE_DAMAGE_MULTIPLIER));
      p.chargedStrikeUntil = 0;
      this.sendSkillState(p, now);
      this.broadcastEffects(p, now);
    }
    if ((p.armorBreakUntil ?? 0) > now && !pistol && !staff && !(target.kind === 'player' && (target.dodgeUntil ?? 0) > now) &&
      !this.jumpAvoids(target, now, 'melee')) {
      p.armorBreakUntil = undefined;
      target.brokenArmorUntil = now + ARMOR_BREAK_MS + (this.setActive(p, 'breaker', 4) ? 2_000 : 0);
      skillFx.armorBreak = true;
      this.sendSkillState(p, now); this.broadcastEffects(p, now); this.broadcastEffects(target, now);
    }
    const weapon = p.publishedEquipment.mainHand && ITEMS[p.publishedEquipment.mainHand].weapon;
    if (target.kind === 'monster' && (target.brokenArmorUntil ?? 0) > now && weapon?.brokenMonsterBonus) {
      damage = Math.max(1, Math.round(damage * (1 + weapon.brokenMonsterBonus)));
    }
    if ((target.brokenArmorUntil ?? 0) > now && this.setActive(p, 'breaker', 2)) {
      damage = Math.max(1, Math.round(damage * 1.08));
    }
    if (staff && p.moving) damage = Math.max(1, Math.round(damage * MOVING_STAFF_DAMAGE_MULTIPLIER));
    if (bow || pistol) damage = Math.max(1, Math.round(damage * rangerMultiplier(p, target, now, this.effectsFor(p))));
    // 暴击在所有加成之后结算，所以蓄力重击、战意爆发和破甲都能被暴击放大。
    const crit = this.critRandom() < p.stats.critRate;
    if (crit) {
      damage = Math.max(1, Math.round(damage * p.stats.critDamage));
      skillFx.crit = true;
    }
    if (pistol) this.spendRound(p, now);
    const hpBefore = target.hp;
    const landed = this.dealDamage(p, target, damage, now, (pistol || staff || bow) ? {
      origin: { x: p.x, z: p.z }, target: { x: target.x, z: target.z }, interval: p.nextAttackAt - now,
      ...(bow ? { bow: true as const } : staff ? { staff: true as const } : {}),
    } : undefined, skillFx, (pistol || staff || bow) ? 'ranged' : 'melee');
    if (landed === false) return;
    if (target.hp < hpBefore) this.spreadBreakerArmor(p, target, now);
  }

  /** 只在远程普攻实际扣血时调用。切磋制胜一击也要在恢复双方血量前结算。 */
  private rewardRangerHit(p: Player, now: number): void {
    setFocus(p, p.focus + (this.setActive(p, 'dragonfang', 4) ? 8 : 6));
    const hand = p.publishedEquipment.mainHand;
    if (!hand || !ITEMS[hand].sparkBonus) return;
    p.firearm.charge = Math.min(SPARK_MAX_STACKS, (p.firearm.charge ?? 0) + 1);
    p.firearm.chargeUntil = now + SPARK_LIFETIME_MS;
    this.sendFirearmState(p);
  }

  /** 空挥与命中共用冷却，手枪空射同样消耗弹药，但没有伤害或命中消息。 */
  private playerMissAttack(p: Player, now: number): void {
    if (p.motion || p.mageCast || now < p.nextAttackAt) return;
    const pistol = isPistol(p.publishedEquipment);
    const staff = isStaff(p.publishedEquipment);
    const dry = pistol && this.inSafeZone(p.x, p.z);
    if ((pistol || isPistol(p.equipment)) && (p.lootWrites || !this.canHandleFirearm(p, now)
      || (!dry && p.firearm.rounds === 0) || p.firearm.reloadUntil !== null)) return;
    const bow = isBow(p.publishedEquipment);
    if ((staff || bow) && p.lootWrites) return;
    const interval = p.stats.interval * (p.battleFuryUntil > now ? BATTLE_FURY_INTERVAL_MULTIPLIER : 1) *
      ((p.profession.hasteUntil ?? 0) > now ? RANGER_HASTE_INTERVAL_MULTIPLIER : 1) *
      (this.dragonBloodActive(p, now) ? SET_DRAGON_BLOOD_INTERVAL_MULTIPLIER : 1);
    this.interactions.endVillageRest(p);
    p.nextAttackAt = now + interval;
    if (pistol && !dry) this.spendRound(p, now);
    this.broadcastMiss(p, interval, { ...p.attackDirection }, undefined, dry);
  }

  private broadcastMiss(p: Player, interval: number, direction: Point, targetId?: number, dry = false): void {
    const bow = isBow(p.publishedEquipment), staff = isStaff(p.publishedEquipment);
    this.messages.broadcastNear(p.id, { t: 'attackMiss', id: p.id, direction, ...(targetId !== undefined && { targetId }),
      ...(bow || staff || isPistol(p.publishedEquipment) ? { shot: { interval,
        ...(bow ? { bow: true as const } : staff ? { staff: true as const } : {}), ...(dry ? { dry: true as const } : {}) } } : {}) });
  }

  private attackTarget(p: Player, targetId: number, now = this.clock): Character | undefined {
    const target = this.entities.get(targetId);
    if (!target || target.kind === 'drop' || target.dead) return undefined;
    if (target.kind === 'monster') return target.inWorld ? target : undefined;
    return this.canFightPlayer(p, target, now) ? target : undefined;
  }

  private canFightPlayer(attacker: Player, target: Player, now: number): boolean {
    if (!attacker.faction || !target.faction || attacker === target) return false;
    if (this.platforms.sameAlliance(attacker.characterId, target.characterId)) return false;
    const outsideSafe = !this.inSafeZone(attacker.x, attacker.z) && !this.inSafeZone(target.x, target.z);
    if (this.platforms.atWar(attacker.characterId, target.characterId, now)) return outsideSafe;
    if (attacker.faction === target.faction) return !!this.duels.pair(attacker.id, target.id, now) && outsideSafe;
    return villagePvpProblem(this.villages, attacker, target) === null;
  }

  /** 平台类消息（交易行、悬赏、联盟）的统一入口。 */
  platformAction(id: number, msg: PlatformClientMsg): boolean {
    const player = this.players.get(id);
    return player ? this.platforms.handle(player, msg) : false;
  }

  /** 越过硬边界的怪物继续回家；边界内的返家怪可以受击并重新追敌。 */
  private evadingMonster(e: Entity | undefined): boolean {
    return e?.kind === 'monster' && e.ai === 'return' &&
      Math.hypot(e.x - e.homeX, e.z - e.homeZ) > MONSTER_LEASH_RADIUS;
  }

  // ---- 仇恨 ----

  /** 怪物的攻击目标变了：统计切换次数，并可靠通知能看到它的连接。 */
  private monsterTargetChanged(m: Monster, previousId: number): void {
    if (THREAT_ENABLED && previousId && m.targetId) this.stats.threatSwitches++;
    this.messages.broadcastNear(m.id, { t: 'monsterTarget', id: m.id, targetId: m.targetId || null });
  }

  /** 给怪记一笔仇恨；玩家自己的仇恨符文乘在它产生的全部仇恨上。 */
  private addThreat(m: Monster, p: Player, amount: number, now: number): void {
    if (!THREAT_ENABLED || m.dead || !(amount > 0)) return;
    addThreat(m.threat, p.id, amount * CLASS_INFO[p.classId].threat * (1 + threatRuneBonus(p.equipmentAffixes)), now);
    this.stats.threatEntries++;
  }

  /** 职业和装备倍率只调整仇恨，不影响奖励贡献。 */
  private addDamageThreat(m: Monster, p: Player, damage: number, now: number,
    fx: { technique?: SkillId; repel?: true; spell?: MageSpell; counter?: true } = {}): void {
    const multiplier = fx.technique === 'holyShock' ? 1.5 : fx.spell === 'arcaneBurst' ? THREAT_MULTIPLIER_BLAST : fx.counter ? 1.5 : 1;
    this.addThreat(m, p, damage * THREAT_PER_DAMAGE * multiplier * (this.setActive(p,'templar',4) ? 1.15 : 1), now);
  }

  /** 普攻、法术、反甲和套装追加命中共用一次实际扣血。经验与任务保留原有实体口径。 */
  private recordMonsterHit(m: Monster, p: Player, amount: number, now: number,
    fx: { technique?: SkillId; repel?: true; spell?: MageSpell; counter?: true } = {}): void {
    if (amount <= 0) return;
    // 濒死反甲在倒地清理之后结算，保留真实贡献，但不能让怪物重新锁定已倒地的人。
    const canProvoke = !p.dead && p.disconnectedUntil === null;
    if (canProvoke) this.addDamageThreat(m, p, amount, now, fx);
    if (m === this.boss) {
      this.engageDragon(now);
      this.dragon.hit(p.characterId, amount, now, onDragonChapter(p));
      return;
    }
    const previous = m.contributions.get(p.id);
    m.contributions.set(p.id, { damage: (previous?.damage ?? 0) + amount, lastAt: now });
    m.rewards?.hit(p.characterId, amount, now, { classId: p.classId });
    if (canProvoke) this.ai.onDamaged(m, p, now);
  }

  /** 有效治疗给正在交战的怪记仇恨：被治疗者正被这只怪攻击时高一档，其他低一档。 */
  private addHealThreat(healer: Player, healed: Player, amount: number, now: number): void {
    if (!THREAT_ENABLED || !(amount > 0) || healed.dead || healed.disconnectedUntil !== null ||
      this.inSafeZone(healed.x, healed.z)) return;
    // 治疗都是自己给自己用，只看视野内的怪；远处的怪够不着，也不会因为一口药换目标。
    const cell = this.aoi.cellOf(healed.id);
    if (cell === undefined) return;
    for (const c of this.aoi.neighbors(cell)) for (const id of this.aoi.idsIn(c)) {
      const m = this.monstersById.get(id);
      if (!m || m.dead || !m.inWorld) continue;
      if (m === this.boss ? this.dragonLastEngagedAt === null : m.ai !== 'chase') continue;
      const attacked = isAttackedBy(m, healed.id, now);
      if (!attacked && !m.threat.has(healed.id)) continue;
      if (Math.hypot(healed.x - m.x, healed.z - m.z) > (m === this.boss ? m.aggroRadius : MONSTER_LOSE_RADIUS)) continue;
      this.addThreat(m, healer, amount * (attacked ? HEAL_THREAT_RATIO_ATTACKED : HEAL_THREAT_RATIO_OTHER), now);
    }
  }

  /** 玩家死亡、离场或断线：把他从所有怪物的仇恨表里删掉。 */
  private forgetThreat(playerId: number): void {
    for (const m of this.monsters) if (m.threat.size || m.lastAttacked.size) forgetThreat(m, playerId);
  }

  /** 定期清掉已经失效的条目：玩家进安全区后，旧仇恨不能在他出来时重新生效。 */
  private pruneThreat(): void {
    const valid = (id: number): boolean => {
      const p = this.players.get(id);
      return !!p && !p.dead && p.disconnectedUntil === null && !this.inSafeZone(p.x, p.z);
    };
    for (const m of this.monsters) {
      if (!m.threat.size && !m.lastAttacked.size) continue;
      for (const id of m.threat.keys()) if (!valid(id)) forgetThreat(m, id);
      for (const id of m.lastAttacked.keys()) if (!valid(id)) m.lastAttacked.delete(id);
    }
  }

  /** 2 Hz。每轮按选中的怪物复用计算，巨龙危险度只针对它的普攻目标。 */
  private sendThreatStates(now: number): void {
    const start = performance.now();
    const summaries = new Map<number, ReturnType<typeof threatSummary>>();
    for (const p of this.players.values()) {
      if (p.dead || p.disconnectedUntil !== null || !p.targetId) continue;
      const m = this.monstersById.get(p.targetId);
      if (!m || m.dead || !m.inWorld || !m.threat.size || !m.targetId || !this.view.near(p, m)) continue;
      let summary = summaries.get(m.id);
      if (!summary) {
        summary = threatSummary(m, now, id => {
          const other = this.players.get(id);
          if (!other || other.dead || other.disconnectedUntil !== null || this.inSafeZone(other.x, other.z)) return false;
          const distance = Math.hypot(other.x - m.x, other.z - m.z);
          if (m !== this.boss) return distance <= MONSTER_LOSE_RADIUS;
          return distance <= m.stopDistance && this.pathfinder.lineOfSight(m.x, m.z, other.x, other.z);
        });
        summaries.set(m.id, summary);
      }
      p.conn.send({ t: 'threatState', id: m.id, targetId: m.targetId,
        top: summary.top, tauntUntil: summary.tauntUntil, you: summary.own(p.id) });
      this.stats.threatSyncRecipients++;
    }
    this.stats.threatSyncRounds++;
    this.stats.threatSyncMonsters += summaries.size;
    this.stats.threatSyncMs = performance.now() - start;
    this.stats.threatSyncMaxMs = Math.max(this.stats.threatSyncMs, this.stats.threatSyncMaxMs);
  }

  /** 未命中返回 false，命中返回本次实际扣血量（含 0），在切磋恢复血量前结算。 */
  private dealDamage(attacker: Character, target: Character, amount: number, now: number,
    shot?: Extract<ServerMsg, { t: 'hit' }>['shot'],
    skillFx: NonNullable<Extract<ServerMsg, { t: 'hit' }>['skillFx']> = {},
    damageKind: 'melee' | 'ranged' | 'ground' | 'breath' = 'melee'): number | false {
    if (target.dead) return false;
    if (target.kind === 'monster' && target.allianceBoss !== undefined && attacker.kind === 'player' &&
      this.platforms.allianceIdOf(attacker.characterId) !== target.allianceBoss) return false;
    // 在扣盾、挂负面状态和打断交互之前复查，范围伤害也不能绕过本村庇护。
    if (attacker.kind === 'player' && target.kind === 'player' && !this.canFightPlayer(attacker, target, now)) return false;
    const duel = this.duels.beforeDamage(attacker, target, now);
    // 失效的友方攻击不能在取消单挑后继续结算。
    if (!duel && attacker.kind === 'player' && target.kind === 'player' && attacker.faction === target.faction &&
      !this.platforms.atWar(attacker.characterId, target.characterId, now)) return false;
    if (attacker.kind === 'player') this.setCombatStance(attacker, now + REGEN_DELAY_MS);
    if (attacker.kind === 'player' && attacker.profession.blessing && attacker.profession.blessing.until > now) {
      amount = Math.max(1, Math.round(amount * attacker.profession.blessing.damage));
      skillFx.blessing = true;
    }
    /** 减伤前的伤害，反甲按它结算。 */
    const raw = amount;
    /** 坚守状态要在击杀重置之前读出来，否则濒死一击的反甲会丢掉翻倍。 */
    const guarded = target.kind === 'player' && target.guardUntil > now;
    const shouted = target.kind === 'player' && target.battleShoutUntil > now;
    const blocking = target.kind === 'player' && target.blockUntil > now && attacker !== target &&
      (damageKind === 'melee' || damageKind === 'ranged');
    if (this.jumpAvoids(target, now, damageKind)) {
      if (!duel && attacker.kind === 'player' && target.kind === 'player') attacker.lastPvpAt = target.lastPvpAt = now;
      return false;
    }
    if (target.kind === 'player' && (target.dodgeUntil ?? 0) > now) {
      if (!duel && attacker.kind === 'player') attacker.lastPvpAt = target.lastPvpAt = now;
      return false;
    }
    if (target.kind === 'monster' && (target.brokenArmorUntil ?? 0) > now) amount = Math.round(amount * ARMOR_BREAK_MONSTER_MULTIPLIER);
    // 绝绝子：濒死硬气的 1.5 秒内完全不吃伤害。
    if (target.kind === 'monster' && (target.laststandUntil ?? 0) > now) return 0;
    if (target.kind === 'player') {
      this.setCombatStance(target, now + REGEN_DELAY_MS);
      this.interactions.cancel(target);
      this.relics.cancel(target, '受到攻击，物资读条已中断。');
      target.rationsUntil = target.nextRationAt = undefined;
      // 已排除闪避、跳跃，按减伤前的定向普攻记录。护甲、护盾和免死不会惩罚前排。
      if (attacker.kind === 'monster' && damageKind === 'melee' && attacker.targetId === target.id) {
        attacker.rewards?.take(target.characterId, raw, now);
      }
      // 守桥誓约只挡首领/精锐的伤害，普通怪不触发。
      if (this.setActive(target, 'oathkeeper', 2) && attacker.kind === 'monster' &&
        (attacker === this.boss || attacker.elite)) amount = Math.max(1, Math.round(amount * .92));
      if (target.setRuntime.lastStandUntil > now) amount = Math.max(1, Math.round(amount * SET_LAST_STAND_DAMAGE_MULTIPLIER));
      if (attacker.kind === 'monster' && attacker.monsterKind === 'demon' && attacker.level >= 26 &&
          (target.fireResistUntil ?? 0) > now) amount = Math.max(1, Math.round(amount * .7));
      if (target.guardUntil > now) {
        amount = Math.max(1, Math.round(amount * GUARD_DAMAGE_MULTIPLIER));
        skillFx.guarded = true;
      }
      const s = target.profession;
      if ((s.guard ?? 0) > now) {
        amount = Math.max(1, Math.round(amount * .55));
        skillFx.guarded = true;
      }
      if ((s.survival ?? 0) > now) amount = Math.max(1, Math.round(amount * .5));
      if (s.blessing && s.blessing.until > now) {
        amount = Math.max(1, Math.round(amount * s.blessing.reduction));
        skillFx.blessing = true;
      }
      if (shouted) {
        amount = Math.max(1, Math.round(amount * BATTLE_SHOUT_DAMAGE_MULTIPLIER));
        skillFx.shouted = true;
      }
      if (blocking) {
        amount = Math.max(1, Math.round(amount * BLOCK_DAMAGE_MULTIPLIER));
        skillFx.blocked = true;
        target.counterReadyUntil = Math.max(target.counterReadyUntil, now + BLOCK_COUNTER_WINDOW_MS);
        target.counterEmpoweredUntil = Math.max(target.counterEmpoweredUntil, now + BLOCK_COUNTER_WINDOW_MS);
        this.broadcastEffects(target, now);
      }
      if (attacker === this.boss && this.setActive(target,'dragonvow',2)) amount = Math.round(amount * .92);
      const aura = (target.classId === 'knight' && target.level >= 20) ||
        this.allies(target).some(m => m.classId === 'knight' && m.level >= 20);
      amount = armoredDamage(amount, target.stats.armor * (shouted ? BATTLE_SHOUT_ARMOR_MULTIPLIER : 1) * (aura ? 1.08 : 1) * ((target.brokenArmorUntil ?? 0) > now ? ARMOR_BREAK_MULTIPLIER : 1));
      amount = this.protect(target, this.absorbSetShield(target, amount, now), attacker.kind === 'player', now);
    }
    if (target.kind === 'player' && target.shieldUntil > now && target.shieldAmount > 0) {
      const absorbed = Math.min(amount, target.shieldAmount);
      target.shieldAmount -= absorbed; amount -= absorbed; skillFx.absorbed = absorbed;
      this.stats.shieldAbsorbed += absorbed;
      this.broadcastEffects(target, now);
    }
    if (target.kind === 'player' && target.classId === 'knight' && target.level >= 25 && !duel &&
        !this.duels.opponentId(target.id) && attacker.kind === 'monster' && amount >= target.hp && now >= (target.profession.survivalReady ?? 0)) {
      target.profession.survivalReady = now + 90000;
      target.profession.survival = now + 2000;
      amount = target.hp - 1;
    }
    // 两种护盾都先吸收，余下仍致命时才触发不屈誓约或月幕回生。
    if (target.kind === 'player' && this.setActive(target, 'moonveil', 5) && !duel &&
      this.duels.opponentId(target.id) === 0 && attacker.kind === 'monster' && amount >= target.hp &&
      target.mana >= SET_MOON_REVIVE_MANA && now >= target.setRuntime.moonReviveReadyAt) {
      const before = target.hp;
      target.hp = Math.max(1, Math.round(target.maxHp * SET_MOON_REVIVE_HEAL_FRACTION));
      target.mana -= SET_MOON_REVIVE_MANA;
      target.setRuntime.moonReviveReadyAt = now + SET_MOON_REVIVE_COOLDOWN_MS;
      target.lastCombatAt = now;
      this.sendMana(target);
      this.messages.broadcastNear(target.id, { t: 'heal', id: target.id, amount: target.hp - before });
      this.setFx(target, 5, 'moonRevive', target.hp - before, true);
      this.sendSetState(target, now);
      return 0;
    }
    if (target.kind === 'player' && this.setActive(target, 'oathkeeper', 5) && !duel &&
      attacker.kind === 'monster' && amount >= target.hp && now >= target.setRuntime.lastStandReadyAt) {
      const before = target.hp;
      target.hp = Math.max(1, Math.round(target.maxHp * SET_LAST_STAND_HEAL_FRACTION));
      target.setRuntime.lastStandUntil = now + SET_LAST_STAND_DURATION_MS;
      target.setRuntime.lastStandReadyAt = now + SET_LAST_STAND_COOLDOWN_MS;
      target.lastCombatAt = now;
      this.messages.broadcastNear(target.id, { t: 'heal', id: target.id, amount: target.hp - before });
      this.setFx(target, 5, 'lastStand', target.hp - before, true);
      this.sendSetState(target, now);
      return 0;
    }
    const defeated = duel && amount >= target.hp - 1;
    // 摸鱼佬：摸鱼期间挨打更疼，鼓励趁它停手时打完。
    if (target.kind === 'monster' && (target.lazyUntil ?? 0) > now)
      amount = Math.max(1, Math.round(amount * MEME_MONSTER_TUNING.lazy.damageTakenMultiplier));
    // 躺平：摆烂期间受到更多伤害，鼓励趁它躺下时打完。
    if (target.kind === 'monster' && (target.slackUntil ?? 0) > now)
      amount = Math.max(1, Math.round(amount * MEME_MONSTER_TUNING.slack.damageTakenMultiplier));
    // 尊嘟假嘟：每第 3 次受击装傻，只吃一半伤害。
    if (target.kind === 'monster' && target.meme === 'dodge' && amount > 0) {
      const tuning = MEME_MONSTER_TUNING.dodge;
      target.dodges = (target.dodges ?? 0) + 1;
      if (target.dodges % tuning.everyHits === 0) {
        amount = Math.max(1, Math.round(amount * tuning.damageMultiplier));
        this.memeStrike(target, `「${target.name}」装傻：尊嘟假嘟，这一下没完全打到。`);
      }
    }
    amount = Math.min(duel ? Math.max(0, target.hp - 1) : target.hp, amount);
    target.hp = Math.max(0, target.hp - amount);
    if (target.kind === 'monster') {
      this.memeThreshold(target, now);
      if (amount > 0) this.memeOnDamaged(target);
    }
    if (amount > 0 && shot && attacker.kind === 'player' && attacker.classId === 'archer') {
      this.rewardRangerHit(attacker, now);
    }
    if (target.kind === 'player' && amount > 0 && !duel) this.updateSundrake(target, now);
    this.stats.hits++;
    if (attacker.kind === 'player') attacker.lastCombatAt = now;
    if (attacker === this.boss) this.engageDragon(now);
    if (target.kind === 'player') target.lastCombatAt = now;
    if (attacker.kind === 'player' && target.kind === 'player') {
      if (!duel) {
        attacker.lastPvpAt = target.lastPvpAt = now;
        this.military.hit(attacker, target, amount, now);
      }
      target.lastAttacker = attacker.id;
      target.attackedAt = now;
      this.view.pinPlayer(target, attacker);
    }

    this.messages.broadcastNear(target.id, { t: 'hit', from: attacker.id, to: target.id, damage: amount,
      ...(shot ? { shot } : {}), ...(Object.keys(skillFx).length ? { skillFx } : {}) });

    // hit 会在拥堵时丢弃，选敌不能依赖它。这里只提示本人，不代替客户端选敌或追击。
    if (attacker.kind === 'monster' && target.kind === 'player' && amount > 0 && target.hp > 0 &&
      target.disconnectedUntil === null && !target.targetId && !target.moving && !target.path &&
      !target.pendingTarget && target.pathJobSeq === null && !this.inSafeZone(target.x, target.z)) {
      target.conn.send({ t: 'retaliationHint', from: attacker.id, time: now, targetSeq: target.targetSeq ?? 0 });
    }

    if (target.kind === 'monster' && attacker.kind === 'player') {
      this.recordMonsterHit(target, attacker, amount, now, skillFx);
      if (target.allianceBoss !== undefined && amount > 0) this.platforms.onAllianceBossDamage(attacker.characterId, amount, now);
      // 杠精：近战反伤，走独立的 hit，不再递归触发反甲。
      if (target.meme === 'thorns' && amount > 0 && damageKind === 'melee' && target.hp > 0)
        this.reflectMemeThorns(target, attacker, raw, now);
    } else if (attacker.kind === 'monster' && target.kind === 'player') {
      // 命中就记时刻，治疗仇恨靠它判断「正被这只怪攻击」。
      attacker.lastAttacked.set(target.id, now);
    }
    // 吸血：按实际造成的伤害回血，PvP 减半，单次不超过最大生命的 4%。
    if (attacker.kind === 'player' && amount > 0) {
      const s = attacker.profession;
      if (attacker.classId === 'adventurer' && attacker.level >= 20 && (target.brokenArmorUntil ?? 0) > now && (s.pursuitReady ?? 0) <= now) {
        s.pursuit = now + 3000;
        s.pursuitReady = now + 8000;
        this.broadcastEffects(attacker, now);
      }
      const blood = attacker.classId === 'adventurer' && attacker.level >= 25 && attacker.hp < attacker.maxHp * .4 ? .05 : 0;
      const rate = Math.min(AFFIX_CAPS.lifesteal, attacker.stats.lifesteal + blood) + (this.dragonBloodActive(attacker, now) ? SET_DRAGON_BLOOD_LIFESTEAL : 0);
      let heal = lifestealHeal(amount, rate, attacker.maxHp, target.kind === 'player');
      if (attacker.spellLifestealBudget !== undefined) {
        heal = Math.min(heal, attacker.spellLifestealBudget); attacker.spellLifestealBudget -= heal;
      }
      if (heal > 0) {
        const before = attacker.hp;
        attacker.hp = Math.min(attacker.maxHp, attacker.hp + heal);
        if (target.kind === 'monster') this.addHealThreat(attacker, attacker, attacker.hp - before, now);
        this.messages.broadcastNear(attacker.id, { t: 'heal', id: attacker.id, amount: heal, source: 'lifesteal' });
      }
    }
    if (!duel && target.hp === 0) this.kill(target, attacker, now);
    // 反甲只对可交战的近战目标生效；反弹伤害不会递归触发吸血和反甲。
    if (target.kind === 'player' && damageKind === 'melee' && attacker !== target &&
      (attacker.kind !== 'player' || this.canFightPlayer(target, attacker, now))) {
      let thornsRate = target.stats.thorns;
      if (this.dragonBloodActive(target, now)) thornsRate *= attacker.kind === 'player' ? 1.5 : SET_DRAGON_BLOOD_THORNS_MULTIPLIER;
      const reflect = thornsDamage(raw, thornsRate, target.maxHp, guarded, attacker.kind === 'player');
      if (reflect > 0) {
        attacker.brokenArmorUntil = now + THORNS_ARMOR_BREAK_MS + (this.setActive(target, 'dragonspawn', 4) ? 1_000 : 0);
        this.broadcastEffects(attacker, now);
        this.applyReflectedDamage(attacker, reflect, now, target);
      }
    }
    // 反甲仍属于这次切磋：先结算反弹，再结束单挑，避免获胜一击把反伤变成真实 PvP 伤害。
    if (duel && defeated && attacker.kind === 'player' && target.kind === 'player' &&
        this.duels.pair(attacker.id, target.id, now)) this.duels.defeated(attacker, target, now);
    return amount;
  }

  /** 反甲反弹：直接扣血并广播，不走 dealDamage，因此不递归，也不会触发吸血与反甲。 */
  private applyReflectedDamage(attacker: Character, amount: number, now: number, source: Player): void {
    if (attacker.dead || amount <= 0) return;
    if (attacker.kind === 'player' && !this.canFightPlayer(source, attacker, now)) return;
    // 切磋中同样只打到剩 1 点血，由单挑判定胜负而不是真的击杀。
    const duel = attacker.kind === 'player' && this.duels.pair(attacker.id, source.id, now);
    let absorbed = 0;
    if (attacker.kind === 'player') amount = this.absorbSetShield(attacker, amount, now);
    if (attacker.kind === 'player' && attacker.shieldUntil > now && attacker.shieldAmount > 0) {
      absorbed = Math.min(amount, attacker.shieldAmount); attacker.shieldAmount -= absorbed; amount -= absorbed;
      this.stats.shieldAbsorbed += absorbed; this.broadcastEffects(attacker, now);
    }
    const defeated = duel && amount >= attacker.hp - 1;
    const dealt = Math.min(duel ? Math.max(0, attacker.hp - 1) : attacker.hp, amount);
    attacker.hp = Math.max(0, attacker.hp - dealt);
    if (attacker.kind === 'player' && dealt > 0 && !duel) this.updateSundrake(attacker, now);
    this.stats.hits++;
    if (attacker.kind === 'player') attacker.lastCombatAt = now;
    if (source.kind === 'player') source.lastCombatAt = now;
    if (attacker.kind === 'player' && source.kind === 'player') {
      if (!duel) {
        attacker.lastPvpAt = source.lastPvpAt = now;
        this.military.hit(source, attacker, dealt, now);
      }
      attacker.lastAttacker = source.id;
      attacker.attackedAt = now;
      this.view.pinPlayer(attacker, source);
    }
    this.messages.broadcastNear(attacker.id, { t: 'hit', from: source.id, to: attacker.id, damage: dealt, skillFx: { thorns: true, ...(absorbed ? { absorbed } : {}) } });
    if (attacker.kind === 'monster') {
      this.recordMonsterHit(attacker, source, dealt, now);
    }
    if (duel && attacker.kind === 'player') {
      if (defeated) this.duels.defeated(source, attacker, now);
    } else if (attacker.hp === 0) this.kill(attacker, source, now);
  }

  /** 套装追加伤害：不走 dealDamage，避免再次触发吸血、反甲、词条和套装本身。 */
  private applySetDamage(attacker: Player, target: Character, amount: number, now: number, effect: SetFxKind): number {
    if (target.dead || amount <= 0) return 0;
    if (target.kind === 'player' && !this.canFightPlayer(attacker, target, now)) return 0;
    const duel = this.duels.pair(attacker.id, target.id, now);
    if (!duel && target.kind === 'player' && attacker.faction === target.faction &&
      !this.platforms.atWar(attacker.characterId, target.characterId, now)) return 0;
    this.setCombatStance(attacker, now + REGEN_DELAY_MS);
    if (target.kind === 'player') {
      this.setCombatStance(target, now + REGEN_DELAY_MS);
      amount = this.protect(target, this.absorbSetShield(target, amount, now), attacker.kind === 'player', now);
      if (target.shieldUntil > now && target.shieldAmount > 0) {
        const absorbed = Math.min(amount, target.shieldAmount);
        target.shieldAmount -= absorbed;
        amount -= absorbed;
        this.stats.shieldAbsorbed += absorbed;
        this.broadcastEffects(target, now);
      }
    }
    const defeated = Boolean(duel) && amount >= target.hp - 1;
    const dealt = Math.min(duel ? Math.max(0, target.hp - 1) : target.hp, amount);
    if (dealt <= 0) return 0;
    target.hp = Math.max(0, target.hp - dealt);
    if (target.kind === 'player' && !duel) this.updateSundrake(target, now);
    this.stats.hits++;
    attacker.lastCombatAt = now;
    if (target.kind === 'player') {
      target.lastCombatAt = now;
      if (!duel) {
        attacker.lastPvpAt = target.lastPvpAt = now;
        this.military.hit(attacker, target, dealt, now);
      }
      target.lastAttacker = attacker.id;
      target.attackedAt = now;
      this.view.pinPlayer(target, attacker);
    }
    this.messages.broadcastNear(target.id, { t: 'hit', from: attacker.id, to: target.id, damage: dealt,
      skillFx: { set: effect } });
    if (target.kind === 'monster') {
      this.recordMonsterHit(target, attacker, dealt, now);
    }
    if (duel && defeated && attacker.kind === 'player' && target.kind === 'player') this.duels.defeated(attacker, target, now);
    else if (target.hp === 0) this.kill(target, attacker, now);
    return dealt;
  }

  /** 碎甲连锁把破甲扩散给 4 米内另一个敌人；切磋中不扩散。 */
  private spreadBreakerArmor(p: Player, target: Character, now: number): void {
    if (!this.setActive(p, 'breaker', 5) || this.duels.pair(p.id, target.id, now)) return;
    if ((target.brokenArmorUntil ?? 0) <= now || now < p.setRuntime.breakerSpreadReadyAt) return;
    if (this.setRandom() >= SET_BREAKER_SPREAD_CHANCE) return;
    let other: Monster | undefined;
    let nearest = SET_BREAKER_SPREAD_RADIUS;
    for (const entity of this.entities.values()) {
      if (entity.kind !== 'monster' || entity === target || entity.dead || !entity.inWorld) continue;
      const distance = Math.hypot(entity.x - target.x, entity.z - target.z);
      if (distance > nearest || !this.pathfinder.lineOfSight(target.x, target.z, entity.x, entity.z)) continue;
      other = entity;
      nearest = distance;
    }
    if (!other) return;
    other.brokenArmorUntil = now + SET_BREAKER_SPREAD_MS;
    p.setRuntime.breakerSpreadReadyAt = now + SET_BREAKER_SPREAD_COOLDOWN_MS;
    this.broadcastEffects(other, now);
    this.setFx(p, 5, 'breakerSpread', undefined, true);
  }


  private jumpAvoids(target: Character, now: number, damageKind: 'melee' | 'ranged' | 'ground' | 'breath'): boolean {
    return target.kind === 'player' && target.motion?.skill === 'jump' &&
      now >= target.motion.start + JUMP_AIRBORNE_FROM_MS && now < target.motion.start + JUMP_AIRBORNE_UNTIL_MS &&
      (damageKind === 'melee' || damageKind === 'ground');
  }

  private kill(e: Character, attacker: Character, now: number): void {
    this.duels.interrupt(e.id, 'interrupted', now);
    e.hp = 0;
    e.motion = undefined; e.brokenArmorUntil = undefined;
    e.dead = true;
    e.path = null;
    e.moving = false;
    e.frostUntil = e.stunnedUntil = undefined;
    e.bleed = undefined;
    if (e.kind === 'player') {
      this.cancelCast(e.id, now);
      // 清除持续效果与未完成的攻击，倒地不能重置被动技能的冷却。
      const { survivalReady, pursuitReady } = e.profession;
      e.profession = { survivalReady, pursuitReady };
      e.shieldUntil = e.shieldAmount = 0;
    }
    if (e.kind === 'player') {
      this.setCombatStance(e, undefined);
      if (e.mount) {
        delete e.mount;
        e.quests.meta.mount = null;
        this.broadcastMount(e);
      }
      this.setPlayerTarget(e, 0);
      e.repelUntil = e.armorBreakUntil = e.dodgeUntil = undefined;
      e.rationsUntil = e.nextRationAt = e.fireResistUntil = undefined;
      e.firearm.rounds = 0;
      e.firearm.charge = 0;
      e.firearm.chargeUntil = null;
      e.staffStillSince = now;
      this.cancelReload(e);
      this.sendFirearmState(e);
      this.stopPlayer(e);
      e.respawnAt = now + PLAYER_RESPAWN_MS;
      e.chargedStrikeUntil = e.guardUntil = e.battleFuryUntil = 0;
      e.battleShoutUntil = e.blockUntil = e.counterReadyUntil = e.counterEmpoweredUntil = 0;
      e.setRuntime = {
        breakerSpreadReadyAt: 0, oathShield: 0, oathShieldUntil: 0, nextOathShieldAt: now + SET_OATH_SHIELD_INTERVAL_MS,
        lastStandUntil: 0, lastStandReadyAt: 0, dragonBloodUntil: 0, dragonBloodReadyAt: 0,
        moonReviveReadyAt: 0, sundrakeUntil: 0, sundrakeReadyAt: 0,
      };
      this.sendSetState(e, now);
      this.broadcastEffects(e, now);
      this.relics.lose(e);
      e.diedInPvp = attacker.kind === 'player';
      if (e.disconnectedUntil !== null) {
        e.disconnectedUntil = this.relics.hasOrAcquiring(e) ? Math.max(e.disconnectedUntil, e.respawnAt) : e.respawnAt;
      }
      if (attacker.kind === 'player') this.dropPlayerLoot(e, attacker.characterId, now);
      if (attacker.kind === 'player') this.platforms.onPvpKill(attacker, e, now);
      this.forgetThreat(e.id);
    } else {
      // 死亡立即清除战斗仇恨，结算只读独立的奖励贡献。
      this.ai.onDeath(e, now);
      if (e.bossCast) this.messages.broadcastNear(e.id, { t: 'bossCast', id: e.id, cast: null });
      e.bossCast = null;
      if (this.relics.guardDied(e.id)) { e.contributions.clear(); return; }
      if (e.allianceBoss !== undefined) {
        e.rewards?.clear();
        e.contributions.clear();
      } else if (e.monsterKind === 'ancientDragon') {
        this.settleDragon(e, now);
      } else {
        this.memeDeath(e, now);
        this.rewardRegularMonster(e, now);
        this.dropLoot(e, now);
        e.rewards?.clear();
        e.contributions.clear();
      }
    }
  }

  /**
   * 玩家在出生点满血复活。
   * 用“离开再进入”实现：周围的人和玩家自己都按普通的 leave、enter 处理，不需要专门的传送消息。
   */
  private respawn(p: Player, now: number): void {
    this.military.respawn(p, now);
    p.focus = 100;
    p.mana = maxMana(p.classId, p.level, p.activePoints); this.sendMana(p);
    this.removeFromView(p, true);
    const pos = this.randomSpawn(p.faction);
    p.x = pos.x;
    p.z = pos.z;
    p.hp = p.maxHp;
    p.dead = false;
    p.diedInPvp = false;
    p.lastCombatAt = now;
    p.lastPvpAt = -Infinity;
    p.lastAttacker = 0;
    p.enteredWorldAt = now;
    p.setRuntime.nextOathShieldAt = now + SET_OATH_SHIELD_INTERVAL_MS;
    this.view.addToView(p);
    this.sendSetState(p, now);
  }

  private rewardRegularMonster(monster: Monster, now: number): void {
    let killer: Player | undefined, killerDamage = 0;
    const credited = new Set<number>();
    // 途中恢复的血量可能被再次打掉。按全场实际伤害分摊同一份经验，保留超时者的分母份额。
    let totalDamage = 0;
    for (const contribution of monster.contributions.values()) totalDamage += contribution.damage;
    const xpBasis = Math.max(monster.maxHp, totalDamage);
    for (const [id, contribution] of monster.contributions) {
      if (now - contribution.lastAt > MONSTER_CONTRIBUTION_WINDOW_MS) continue;
      const p = this.players.get(id);
      if (!p) continue;
      this.platforms.onMonsterKill(p, now);
      if (contribution.damage > killerDamage) { killerDamage = contribution.damage; killer = p; }
      const base = monsterXpMilli(monster.level, !!monster.elite, p.level,
        contribution.damage / xpBasis, this.partyXpBonus(p));
      const milli = monster.surge ? Math.round(base * RIFT_SURGE.xpMultiplier)
        : monster.hunter ? Math.round(base * AFK_HUNTER.xpMultiplier) : base;
      if (milli > 0 && p.xp < MAX_TOTAL_XP) {
        this.growth.xp(p, monster.elite ? 'elite' : 'monster',
          Math.min(milli, (MAX_TOTAL_XP - p.xp) * XP_SCALE - p.quests.xpRemainder));
        const sum = p.quests.xpRemainder + milli;
        p.quests.xpRemainder = sum % XP_SCALE;
        if (sum >= XP_SCALE) this.awardXp(p, Math.floor(sum / XP_SCALE));
        else this.checkpoint(p);
      }
      if (contribution.damage >= monster.maxHp * MONSTER_QUEST_CREDIT_RATIO) {
        this.creditMonsterQuest(p, monster.monsterKind as RegularMonsterKind, monster.level, { elite: monster.elite === true });
        credited.add(p.characterId);
      }
    }
    // 击杀者的队伍共享周悬赏击杀；委托击杀要求队友至少造成过 1 点伤害。
    if (killer) for (const mate of this.parties.members(killer.characterId)) {
      if (mate === killer || credited.has(mate.characterId) || mate.dead || mate.trialId !== undefined) continue;
      if (Math.hypot(mate.x - monster.x, mate.z - monster.z) > PARTY_SHARE_RADIUS) continue;
      if (!this.parties.shareReady(killer.characterId, mate.characterId, now)) continue;
      const damage = monster.contributions.get(mate.id)?.damage ?? 0;
      this.creditMonsterQuest(mate, monster.monsterKind as RegularMonsterKind, monster.level,
        damage >= 1 ? { contract: true, story: false, elite: monster.elite === true } : { contract: false, story: false, elite: monster.elite === true });
    }
  }

  /** 附近每名队友 +5%，最多 +15%；只给实际造成伤害的人。 */
  private partyXpBonus(p: Player): number {
    let count = 0;
    for (const mate of this.parties.members(p.characterId)) {
      if (mate === p || mate.dead || mate.trialId !== undefined) continue;
      if (Math.hypot(mate.x - p.x, mate.z - p.z) <= PARTY_SHARE_RADIUS) count++;
    }
    return Math.min(PARTY_XP_BONUS_MAX, count * PARTY_XP_BONUS);
  }

  private settleDragon(boss: Monster, now: number): void {
    const defeatedAt = this.wallClock();
    const battle = this.dragon.finish(now, this.lootRandom, characterId => {
      const p = this.characters.get(characterId);
      return p && onDragonChapter(p);
    }, defeatedAt, (id, departed) => {
      const actor = this.characters.get(id) ?? departed;
      return actor ? this.military.ledger.reserve(actor, 'dragon', defeatedAt) : [];
    });
    battle.ownerCharacterId = this.lootOwner(this.lootCandidates(battle.candidates, [battle.equipment]),
      this.ownerPartyMode(battle.contributors));
    battle.drop = this.dragonEquipmentStack(boss, battle);
    battle.mageDrop = this.dragonMageWeaponStack(boss, battle);
    for (const drop of [battle.drop, battle.mageDrop]) {
      const owner = drop && this.characters.get(drop.ownerId);
      if (owner && drop) this.growth.produced(owner, 'dragon', drop.item, drop.count);
    }
    this.messages.broadcastAll({ t: 'bossStatus', status: this.dragon.status });
    this.dragon.remember(battle.rewards);
    // 固定钟点刷新：击败后不再单独计时，等下一个刷新钟点。
    boss.respawnAt = Infinity;
    let settled = false;
    const confirm = (settledAt: number | null): void => {
      if (settled) return;
      settled = true;
      const nextSpawnAt = this.dragonNextSpawnAt > 0
        ? this.dragonNextSpawnAt : this.toWorldTime(nextDragonSpawnAt(this.wallClock()));
      this.dragon.confirm(battle.encounter, nextSpawnAt);
      if (battle.military) this.military.confirm(battle.military);
      this.messages.broadcastAll({ t: 'bossStatus', status: this.dragon.status });
      this.dropDragonEquipment(battle, settledAt);
      this.dropDragonMageWeapon(battle, settledAt);
    };
    if (this.persistence) {
      if (!this.persistence.settleDragon) throw new Error('存档缺少巨龙结算接口');
      this.persistence.settleDragon(battle, confirm);
    } else confirm(now);

    // 整场记录已在队首。随后的 PvP 死亡从更新后的背包扣除，发送与存档都遵循同一顺序。
    for (const reward of battle.rewards) {
      const p = this.characters.get(reward.characterId);
      if (p) this.grantDragonReward(p, reward, now);
    }
  }

  private topDamage(battle: DragonBattle): { characterId: number; damage: number } {
    return battle.candidates.reduce((best, entry) => entry.damage > best.damage ? entry : best);
  }

  /** 巨龙装备与场次共用一笔事务；同一份冻结数据用于落库和内存发布。 */
  private dragonEquipmentStack(boss: Monster, battle: DragonBattle): LootStack {
    const owner = battle.ownerCharacterId;
    return {
      // 全员拾取用候选中伤害最高者的编号落库，落地即对名单内的人公开。
      ownerId: owner ?? this.topDamage(battle).characterId,
      item: battle.equipment, count: 1, x: boss.x, z: boss.z,
      ...(battle.equipmentAffixes.length ? { affixes: [...battle.equipmentAffixes] } : {}),
      exclusiveMs: owner === null ? 0 : LOOT_RESERVE_MS,
      lifetimeMs: DROP_LIFETIME_MS,
      party: {
        eligibleIds: battle.candidates.map(entry => entry.characterId), publicMs: PARTY_LOOT_PRIORITY_MS,
        ...(owner === null ? {} : { reserved: { characterId: owner, reservedMs: LOOT_RESERVE_MS } }),
      },
    };
  }

  private dropDragonEquipment(battle: DragonBattle, settledAt: number | null): void {
    if (settledAt === null || !battle.drop || settledAt + DROP_LIFETIME_MS <= this.clock) return;
    const stack = battle.drop;
    this.restoreLoot({ ...stack, key: dragonDropKey(battle), settledAt,
      publicAt: settledAt + (stack.exclusiveMs ?? 0), expiresAt: settledAt + DROP_LIFETIME_MS });
  }

  /** 2% 单独判定；没有在线法师参与时不消耗随机数。结果必须在场次提交前冻结。 */
  private dragonMageWeaponStack(boss: Monster, battle: DragonBattle): LootStack | null {
    let mage: Player | undefined;
    let top = -1;
    for (const candidate of battle.contributors) {
      const p = this.characters.get(candidate.characterId);
      if (!p || p.dead || p.disconnectedUntil !== null || p.classId !== 'mage' || candidate.damage <= 0) continue;
      if (candidate.damage > top) { mage = p; top = candidate.damage; }
    }
    if (!mage) return null;
    const weapon = rollMageWeaponDrop(30, this.mageRandom, false, true);
    if (!weapon) return null;
    return { ownerId: mage.characterId, item: weapon, count: 1, x: boss.x, z: boss.z,
      exclusiveMs: 10_000, lifetimeMs: DROP_LIFETIME_MS,
      party: { eligibleIds: [mage.characterId], publicMs: 10_000,
        reserved: { characterId: mage.characterId, reservedMs: 10_000 } } };
  }

  private dropDragonMageWeapon(battle: DragonBattle, settledAt: number | null): void {
    if (settledAt === null || !battle.mageDrop || settledAt + DROP_LIFETIME_MS <= this.clock) return;
    const stack = battle.mageDrop;
    this.restoreLoot({ ...stack, key: dragonMageDropKey(battle), settledAt,
      publicAt: settledAt + 10_000, expiresAt: settledAt + DROP_LIFETIME_MS });
  }

  private grantPendingDragonRewards(p: Player, now: number): void {
    for (const reward of this.dragon.pending(p.characterId)) this.grantDragonReward(p, reward, now);
  }

  private grantDragonReward(p: Player, reward: DragonReward, now: number): void {
    // 断线滞留期间保留领奖凭据，原角色重连时可能仍在等上一次领取的回执。
    if (p.disconnectedUntil !== null || p.dragonClaims.has(reward)) return;
    p.dragonClaims.add(reward);
    const overflow: LootStack[] = [];
    const give = (item: ItemId, count: number, affixes?: readonly Affix[]): void => {
      if (count <= 0) return;
      this.growth.produced(p, 'dragon', item, count);
      const remaining = count - putInBag(p.bag, item, count, affixes);
      if (remaining > 0) overflow.push({ ownerId: p.characterId, item, count: remaining, x: p.x, z: p.z,
        ...(affixes?.length ? { affixes: [...affixes] } : {}),
        exclusiveMs: ANCIENT_DRAGON.reward.privateDropMs, lifetimeMs: ANCIENT_DRAGON.reward.privateDropMs });
    };
    this.addXp(p, reward.xp, 'dragon');
    give('gold', reward.gold);
    give('battle_sigil', reward.sigils);
    give('dragon_ember', reward.embers);
    for (const { item, count } of reward.items) give(item, count);
    if (reward.story && onDragonChapter(p)) p.quests.storyCount++;
    if (reward.equipment) give(reward.equipment, 1, reward.equipmentAffixes);
    // 军功已随击败场次结算。补领只处理个人奖励，旧版装备凭据不推进悬赏。
    const hasPersonalReward = reward.xp > 0 || reward.gold > 0 || reward.sigils > 0 ||
      reward.embers > 0 || reward.items.length > 0;
    this.transferLoot(p, { kind: 'dragon', worldKey: reward.worldKey, encounter: reward.encounter, stacks: overflow },
      now, (id, settledAt) => {
        overflow.forEach((stack, index) => this.restoreLoot({
          ...stack, key: lootKey(id, stack.item, index), settledAt, publicAt: settledAt + ANCIENT_DRAGON.reward.privateDropMs,
          expiresAt: settledAt + ANCIENT_DRAGON.reward.privateDropMs,
        }));
        this.dragon.claimed(reward);
        p.dragonClaims.delete(reward);
        if (hasPersonalReward && this.creditWeekly(p, 'dragon')) p.questUpdatePending = true;
        if (!p.dragonClaims.size) {
          this.publishLevel(p);
          this.sendProgression(p);
          this.sendQuests(p);
        }
      });
  }

  private creditMonsterQuest(p: Player, kind: RegularMonsterKind | 'ancientDragon', level = 0,
    options: { contract?: boolean; story?: boolean; elite?: boolean } = {}): void {
    let changed = false;
    if (options.story !== false) {
      const story = STORY_CHAPTERS[p.quests.storyChapter];
      if (story?.target === kind && p.quests.storyCount < story.count) {
        p.quests.storyCount++;
        changed = true;
      }
    }
    if (options.contract !== false) {
      const offers = questSnapshot(p.quests, p.characterId, p.level).offers;
      for (const progress of p.quests.active) {
        const offer = offers[progress.slot];
        if (offer?.kind === 'hunt' && offer.target === kind && level >= (offer.minLevel ?? 0) && progress.count < offer.required) {
          progress.count++;
          changed = true;
        }
      }
    }
    // 巨龙不计入普通讨伐；猎首进度在贡献奖励确认后才记。
    const weeklyChanged = kind === 'ancientDragon' ? false
      : this.creditWeekly(p, options.elite ? 'elite' : 'hunt', { target: kind });
    if (changed || weeklyChanged || p.questUpdatePending) {
      this.sendQuests(p);
      this.checkpoint(p);
    }
  }

  private addXp(p: Player, amount: number, source?: 'weekly' | 'dragon' | 'story' | 'contract'): boolean {
    if (amount <= 0 || p.xp >= MAX_TOTAL_XP) return false;
    const allianceBonus = this.platforms.allianceXpBonus(p.characterId);
    if (allianceBonus > 0) amount = Math.round(amount * (1 + allianceBonus));
    if (source) this.growth.xp(p, source, Math.min(amount * XP_SCALE, (MAX_TOTAL_XP - p.xp) * XP_SCALE - p.quests.xpRemainder));
    const oldLevel = p.level;
    p.xp = Math.min(MAX_TOTAL_XP, p.xp + amount);
    if (p.xp === MAX_TOTAL_XP) p.quests.xpRemainder = 0;
    p.level = levelForXp(p.xp);
    if (p.level !== oldLevel) {
      const oldMax = p.maxHp;
      p.maxHp = playerMaxHp(p.level, p.classId, p.activePoints);
      p.stats = combatStats(p.publishedEquipment, p.publishedAffixes, p.publishedEnhance, p.classId, p.level, talentEffects(p.classId, p.talents).armorPct);
      if (!p.dead) p.hp = Math.min(p.maxHp, p.hp + p.maxHp - oldMax);
      const activeSlots = new Set(p.quests.active.map((entry) => entry.slot));
      const refreshed: number[] = [];
      for (let slot = 0; slot < p.quests.contractLevels.length; slot++) {
        if (activeSlots.has(slot)) continue;
        refreshed.push(slot);
        p.quests.contractLevels[slot] = p.level;
        p.quests.contractRevisions[slot] = Math.min(
          MAX_CONTRACT_REVISION,
          p.quests.contractRevisions[slot] + 1,
        );
      }
      refreshContractBoard(p.quests, p.characterId, refreshed);
      refreshWeeklyBoard(p.quests.weekly, p.characterId, p.level);
    }
    return true;
  }

  private publishLevel(p: Player): void {
    if (p.level === p.publishedLevel || p.dragonClaims.size) return;
    p.publishedLevel = p.level;
    this.messages.broadcastNear(p.id, { t: 'level', id: p.id, level: p.level, maxHp: p.maxHp });
    this.sendAttributes(p);
    this.sendTalents(p);
  }

  private awardXp(p: Player, amount: number, source?: 'story' | 'contract'): void {
    if (!this.addXp(p, amount, source)) return;
    if (p.level !== p.publishedLevel) {
      this.publishLevel(p);
      this.sendQuests(p);
    }
    this.sendProgression(p);
    this.checkpoint(p);
  }

  // ---- 掉落和拾取 ----

  /** 同职业队友中有人缺这件就保留。普通怪只考虑附近队友，试炼和精锐沿用冻结名单。 */
  private keepEquipment(item: ItemId, killer: Player, monster: Monster, eligibleIds?: number[]): boolean {
    const chance = duplicateSeriesChance(item);
    if (chance === 1) return true;
    const owns = (p: Player) => p.equipment[ITEMS[item].slot!] === item ||
      p.bag.slots.some(s => s?.item === item) || p.assets.bank.slots.some(s => s?.item === item);
    if (!owns(killer)) return true;
    for (const mate of this.parties.members(killer.characterId)) {
      if (mate === killer || mate.classId !== killer.classId || mate.dead || mate.disconnectedUntil !== null) continue;
      if (eligibleIds ? !eligibleIds.includes(mate.characterId) :
        mate.trialId !== undefined || Math.hypot(mate.x - monster.x, mate.z - monster.z) > PARTY_SHARE_RADIUS) continue;
      if (!owns(mate)) return true;
    }
    return this.duplicateRandom() < chance;
  }

  /** 怪物死后掉东西：金币必掉，药水和剑看运气。普通怪的掉落谁都能捡，先到先得。 */
  private dropLoot(m: Monster, now: number): void {
    let killerId = 0, killerDamage = 0;
    for (const [id, contribution] of m.contributions) {
      if (contribution.damage > killerDamage) { killerDamage = contribution.damage; killerId = id; }
    }
    let killer = this.players.get(killerId);
    let lootClass = killer?.classId;
    let eligibleIds: number[] | undefined;
    let contributors: { characterId: number; damage: number; score: number }[] = [];
    if (m.trialId !== undefined && killer) {
      eligibleIds = [killer.characterId];
      contributors = [{ characterId: killer.characterId, damage: killerDamage, score: killerDamage }];
    } else if (m.trialId === undefined && m.rewards && m.elite) {
      // 永久角色编号合并断线前后的贡献；最高伤害者的队友仍享有原有资格。
      const { active, total } = m.rewards.freeze(m.maxHp, now);
      let lead: Contribution | undefined;
      for (const c of active.values()) {
        contributors.push(c);
        if (!lead || c.damage > lead.damage) lead = c;
      }
      if (lead) {
        killer = this.characters.get(lead.characterId);
        lootClass = lead.classId ?? killer?.classId;
        eligibleIds = [...new Set([lead.characterId, ...this.parties.memberCharacterIds(lead.characterId),
          ...contributors.filter(c => c.score >= total * CONTRIBUTION_ELIGIBLE_RATIO).map(c => c.characterId)])];
      }
    }
    // 先按原有顺序把整批掉落定下来，再抽归属人：归属人必须和整批掉落一起确定。
    const batch: { item: ItemId; count: number; x: number; z: number }[] = [];
    const add = (item: ItemId, count: number, angle: number): void => {
      batch.push({ item, count, ...this.scatterPoint(m, angle) });
    };
    const gold = GOLD_DROP_MIN + Math.floor(this.lootRandom() * (GOLD_DROP_MAX - GOLD_DROP_MIN + 1));
    // 稀有精英、涌动怪与挂机猎手给更多金币；直接放大已抽好的数量，不额外消耗随机数。
    const goldCount = m.rare ? gold * MONSTER_RARE_GOLD_MULTIPLIER
      : m.surge ? gold * RIFT_SURGE.goldMultiplier
      : m.hunter ? gold * AFK_HUNTER.goldMultiplier : gold;
    // 几样东西落在尸体周围不同的方向上，不会叠在一起。
    const angle = this.lootRandom() * Math.PI * 2;
    add('gold', goldCount, angle);
    if (this.lootRandom() < POTION_DROP_CHANCE) add('potion', 1, angle + Math.PI);
    // 青铜剑只从低等级怪物身上掉；随机数照读，高等级怪物只是永远不会命中。
    if (this.lootRandom() < SWORD_DROP_CHANCE && m.level <= SWORD_DROP_MAX_LEVEL) {
      add('sword', 1, angle + Math.PI / 2);
    }
    const nearFire = Object.values(this.questSites).some((site) => Math.hypot(site.x - m.x, site.z - m.z) <= FIRE_LOOT_RADIUS);
    const roll = this.lootRandom();
    const treasureChance = (nearFire ? FIRE_TREASURE_LOOT_ITEM_CHANCE : TREASURE_LOOT_ITEM_CHANCE) * TREASURE_LOOT.length;
    const pool = roll < treasureChance ? TREASURE_LOOT
      : roll < treasureChance + FIELD_LOOT_ITEM_CHANCE * FIELD_LOOT.length ? FIELD_LOOT : null;
    if (pool) add(pool[Math.floor(this.lootRandom() * pool.length)]!, 1, angle - Math.PI / 2);
    // 新掉落放在最后，保持原有随机数读取顺序，旧测试和既有掉落概率不变。
    if (this.lootRandom() < BATTLE_SIGIL_DROP_CHANCE) add('battle_sigil', 1, angle + Math.PI / 4);
    const material: ItemId | null = m.monsterKind === 'skullGhost' ? 'guard_bone'
      : m.monsterKind === 'demon' || m.level > 20 ? 'rift_crystal' : null;
    if (material && this.lootRandom() < (m.level > 20 ? 0.15 : 0.12)) add(material, 1, angle - Math.PI / 3);
    // 稀有精英额外必掉两枚裂隙结晶，仍放在原有随机数读取之后。
    if (m.rare) add('rift_crystal', 2, angle + Math.PI / 7);
    // 装备按怪物等级分档掉落，低等级怪物不会掉出高阶装备。
    const equipment = equipmentDrop(m.level, this.lootRandom, this.setRandom, lootClass);
    if (equipment) add(equipment, 1, angle + Math.PI / 6);
    if (this.lootRandom() < MAGE.manaDropChance) add(m.level >= 15 ? 'greater_mana_potion' : 'mana_potion', 1, angle + Math.PI / 5);
    // 新奖池只放在原有掉落之后，不改变已有随机数读取顺序。
    if (m.elite && m.level === 25 && this.lootRandom() < 0.015) {
      add(SCAVENGER_ITEMS[Math.floor(this.lootRandom() * SCAVENGER_ITEMS.length)]!, 1, angle + Math.PI / 3);
    }

    // 连散落位置也按原序抽完，剔除的重复件不能改变其他掉落或参与归属抽签。
    if (equipment && killer && !this.keepEquipment(equipment, killer, m, eligibleIds)) {
      this.growth.duplicateSkipped(killer);
      batch.splice(batch.findIndex(entry => entry.item === equipment), 1);
    }
    // 独立判定战士锁甲，精锐仍按本批装备的可穿戴职业分配归属。
    const guard = rollWolfGuard(m.level, !!m.elite, lootClass, this.wolfRandom);
    if (guard) batch.push({ item: guard, count: 1,
      ...this.scatterPoint(m, angle - Math.PI * .65, this.wolfRandom) });
    let reservedFor: { characterId: number; until: number } | undefined;
    if (eligibleIds) {
      const byId = new Map(contributors.map(c => [c.characterId, c]));
      const gear = batch.map(entry => entry.item).filter(item => ITEMS[item].slot);
      const candidates = eligibleIds.map(characterId => byId.get(characterId) ?? { characterId, damage: 0, score: 0 });
      const owner = this.lootOwner(this.lootCandidates(candidates, gear), this.ownerPartyMode(contributors));
      if (owner !== null) reservedFor = { characterId: owner, until: now + LOOT_RESERVE_MS };
    }
    // 归属沿用整批抽签。钢锭在原有奖池和归属结算完毕后才判定。
    const steel = militarySteelDrop(m.level, this.steelRandom);
    if (steel) batch.push({ item: 'military_steel', count: steel,
      ...this.scatterPoint(m, angle - Math.PI * .75, this.steelRandom) });
    for (const { item, count, x, z } of batch) {
      if (killer) this.growth.produced(killer, m.elite ? 'elite' : 'monster', item, count);
      this.spawnDrop(item, count, x, z, now, undefined, false, eligibleIds, reservedFor);
    }
    if (m.trialId === undefined && m.monsterKind !== 'ancientDragon') {
      const rune = rollWildRune(!!m.elite, this.runeRandom);
      if (rune) {
        const point = this.scatterPoint(m, angle + Math.PI * .75, this.runeRandom);
        this.spawnDrop(rune, 1, point.x, point.z, now, undefined, false, eligibleIds, reservedFor);
      }
    }
    // 法师武器只判定一次；没有在线法师贡献时完全不读随机数，普通掉落序列不受影响。
    let mage: Player | undefined;
    let mageDamage = -1;
    for (const [id, contribution] of m.contributions) {
      const p = this.players.get(id);
      if (!p || p.dead || p.disconnectedUntil !== null || p.classId !== 'mage' ||
        contribution.damage <= 0 || now - contribution.lastAt > MONSTER_CONTRIBUTION_WINDOW_MS) continue;
      if (contribution.damage > mageDamage) { mage = p; mageDamage = contribution.damage; }
    }
    if (mage) {
      const weapon = rollMageWeaponDrop(m.level, this.mageRandom, m.elite,
        m.monsterKind === 'ancientDragon');
      if (weapon) {
        this.growth.produced(mage, m.elite ? 'elite' : 'monster', weapon);
        const point = this.scatterPoint(m, angle - Math.PI / 4);
        this.spawnDrop(weapon, 1, point.x, point.z, now, undefined, false, undefined,
          { characterId: mage.characterId, until: now + 10_000 });
      }
    }
  }

  /** 按有效参战成员的贡献总分选队伍，仅决定分配模式。 */
  private ownerPartyMode(contributors: readonly { characterId: number; score: number }[]): LootMode | null {
    const sums = new Map<number, { partyId: number; score: number; member: number }>();
    for (const { characterId, score } of contributors) {
      const partyId = this.parties.partyOf(characterId)?.id;
      if (partyId === undefined || score <= 0) continue;
      const party = sums.get(partyId) ?? { partyId, score: 0, member: characterId };
      party.score += score;
      sums.set(partyId, party);
    }
    const id = lootOwnerParty([...sums.values()]);
    return id === null ? null : this.parties.lootModeOf(sums.get(id)!.member);
  }

  private lootOwner(candidates: readonly ScoredLootCandidate[], mode: LootMode | null): number | null {
    if (!candidates.length || mode === 'free') return null;
    return mode === 'random' ? pickRandomOwner(candidates, this.lootRandom())
      : pickBlendOwner(candidates, this.lootRandom);
  }

  private lootCandidates(contributors: readonly { characterId: number; damage: number; score: number }[],
    equipment: readonly ItemId[]): ScoredLootCandidate[] {
    return contributors.map(({ characterId, damage, score }) => {
      const p = this.characters.get(characterId);
      return { characterId, damage, score,
        canEquip: !equipment.length || (!!p && equipment.every(item => canEquipClass(p.classId, item))) };
    });
  }

  /** 物品落在尸体旁边 angle 方向上的位置。那里是墙或者被墙隔开时，就落在尸体的位置。 */
  private scatterPoint(m: Monster, angle: number, random = this.lootRandom): { x: number; z: number } {
    const r = DROP_SCATTER_MIN + random() * (DROP_SCATTER_RADIUS - DROP_SCATTER_MIN);
    // 以实际下发的精度检查落点和整条路径，避免通过校验后再跨进墙内。
    const x = round2(m.x + Math.cos(angle) * r);
    const z = round2(m.z + Math.sin(angle) * r);
    return isWalkable(this.map, x, z) && this.pathfinder.lineOfSight(m.x, m.z, x, z) ? { x, z } : { x: m.x, z: m.z };
  }

  private dropPlayerLoot(victim: Player, ownerId: number, now: number): void {
    const stacks: LootStack[] = [];
    const loss = planPvpLoss(victim.bag, this.lootRandom);
    for (const { item, count } of loss.drops) {
      const angle = stacks.length * Math.PI * (3 - Math.sqrt(5));
      let x = round2(victim.x + Math.cos(angle) * DROP_SCATTER_MIN);
      let z = round2(victim.z + Math.sin(angle) * DROP_SCATTER_MIN);
      if (!isWalkable(this.map, x, z) || this.inSafeZone(x, z) ||
        !this.pathfinder.lineOfSight(victim.x, victim.z, x, z)) {
        x = victim.x;
        z = victim.z;
      }
      stacks.push({ item, count, ownerId, x, z });
    }
    victim.bag = loss.bag;
    const military = this.military.defeat(victim, now);
    this.transferLoot(victim, { kind: 'death', stacks, ...(military.length && { military }) }, now, (id, settledAt) => {
      stacks.forEach((stack, index) => this.restoreLoot({
        ...stack, key: lootKey(id, stack.item, index), settledAt,
        publicAt: settledAt + PVP_LOOT_EXCLUSIVE_MS,
        expiresAt: settledAt + DROP_LIFETIME_MS,
      }));
    });
  }

  private transferLoot(
    p: Player,
    change: LootTransfer,
    now: number,
    onCommit: (id: string, settledAt: number, conflict?: TalentState) => void,
  ): void {
    // 补给进度只由服务器背包推导。先刷新再截取事务快照，确保物品与任务进度同一次落库；
    // 多笔事务并行确认时把通知合并到最后一笔，客户端不会先看到过时的完成状态。
    if (this.refreshSupplyProgress(p)) p.questUpdatePending = true;
    if (!p.lootWrites) p.lootPendingSince = now;
    p.lootWrites++;
    const confirm = (id: string, settledAt: number, conflict?: TalentState): void => {
      onCommit(id, settledAt, conflict);
      if (change.military) this.military.confirm(change.military);
      p.lootWrites--;
      if (p.lootWrites > 0) return;
      p.lootPendingSince = undefined;
      const gearChanged = EQUIP_SLOTS.some(slot => p.equipment[slot] !== p.publishedEquipment[slot]);
      const hadTwoHandedMelee = carriesTwoHandedMelee(p);
      if (gearChanged) p.publishedEquipment = { ...p.equipment };
      if (gearChanged || p.publishedGem !== p.socket.gem) {
        p.publishedGem = p.socket.gem;
        this.refreshAttributes(p);
        this.sendAttributes(p);
      }
      this.sendInventory(p);
      if (p.awaitingWarehouse) {
        p.awaitingWarehouse = undefined;
        this.villageAction(p.id, { t: 'openWarehouse' });
      }
      if (p.questUpdatePending) this.sendQuests(p);
      if (p.questCheckpointPending) {
        p.questCheckpointPending = false;
        this.checkpoint(p);
      }
      if (gearChanged || EQUIP_SLOTS.some(slot => !sameAffixes(p.equipmentAffixes[slot], p.publishedAffixes[slot])
        || (p.equipmentEnhance[slot] ?? 0) !== (p.publishedEnhance[slot] ?? 0))) {
        p.publishedAffixes = { ...p.equipmentAffixes };
        p.publishedEnhance = { ...p.equipmentEnhance };
        p.stats = combatStats(p.equipment, p.equipmentAffixes, p.equipmentEnhance, p.classId, p.level, talentEffects(p.classId, p.talents).armorPct);
        this.syncSetRuntime(p, this.clock);
        this.messages.broadcastNear(p.id, { t: 'equipment', id: p.id, equipment: { ...p.equipment },
          ...(Object.keys(p.equipmentEnhance).length ? { equipmentEnhance: { ...p.equipmentEnhance } } : {}) });
        if (p.combatStanceUntil !== undefined && hadTwoHandedMelee !== carriesTwoHandedMelee(p))
          this.messages.broadcastNear(p.id, { t: 'combatStance', id: p.id, active: !hadTwoHandedMelee });
      }
    };
    if (this.persistence) this.persistence.transfer(p.characterId, this.getSaveState(p.id)!, change, confirm);
    else confirm(String(this.nextId), now);
  }

  /** 掉落不移动。只在出现或消失时登记可能够得着它的格子，含边界外侧的套装玩家。 */
  private trackPickupCells(drop: Drop, delta: 1 | -1): void {
    const range = PICKUP_RADIUS + SCAVENGER_PICKUP_BONUS;
    const first = this.aoi.cellAt(drop.x - range, drop.z - range);
    const last = this.aoi.cellAt(drop.x + range, drop.z + range);
    const cols = this.aoi.cols;
    const width = last % cols - first % cols;
    for (let row = first; row <= last; row += cols) {
      for (let c = row; c <= row + width; c++) {
        const count = (this.pickupCells.get(c) ?? 0) + delta;
        if (count > 0) this.pickupCells.set(c, count);
        else this.pickupCells.delete(c);
      }
    }
  }

  /**
   * 先算出这个 tick 里每堆掉落最近的合法拾取者。
   * 自由拾取时几只手同时够得着很常见，按玩家遍历顺序决定会让先进场的人一直占便宜。
   */
  private planPickUps(now: number): void {
    this.nearestPickers.clear();
    this.nearestPickerDist.clear();
    this.plannedPickers.clear();
    this.pickPlanAt = now;
    // 只缩小候选范围。使用完整玩家索引，仍按个人半径、归属、视线和距离判定。
    for (const cell of this.pickupCells.keys()) {
      const players = this.view.playersIn(cell);
      if (players?.size) this.planCellPickUps(players, now);
    }
    for (const picker of this.nearestPickers.values()) this.plannedPickers.add(picker);
  }

  private planCellPickUps(players: ReadonlySet<Player>, now: number): void {
    for (const p of players) {
      if (p.dead || p.disconnectedUntil !== null || p.motion || p.lootWrites !== 0) continue;
      let radius = this.pickupRadii.get(p.publishedEquipment);
      if (radius === undefined) {
        radius = pickupRadiusFor(p.publishedEquipment);
        this.pickupRadii.set(p.publishedEquipment, radius);
      }
      for (const drop of this.dropGrid.near(p.x, p.z, radius, p.characterId, this.nearbyDrops)) {
        if (!this.canPickUp(p, drop, radius, now)) continue;
        const dist = Math.hypot(drop.x - p.x, drop.z - p.z);
        const best = this.nearestPickerDist.get(drop.id);
        const holder = this.nearestPickers.get(drop.id);
        if (best === undefined || dist < best || (dist === best && holder !== undefined && p.characterId < holder.characterId)) {
          this.nearestPickerDist.set(drop.id, dist);
          this.nearestPickers.set(drop.id, p);
        }
      }
    }
  }

  /** 这堆掉落现在能不能被 p 捡起来，不含“是不是离得最近的人”。 */
  private canPickUp(p: Player, drop: Drop, radius: number, now: number): boolean {
    if (now < drop.pickableAt || now >= drop.expireAt || drop.persistent?.reserved) return false;
    if (drop.reservedFor && now < drop.reservedFor.until && p.characterId !== drop.reservedFor.characterId) return false;
    if (drop.partyEligibleIds && !drop.partyEligibleIds.includes(p.characterId) && now < (drop.partyPublicAt ?? 0)) return false;
    const dx = drop.x - p.x, dz = drop.z - p.z;
    if (dx * dx + dz * dz > radius * radius) return false;
    const rune = ITEMS[drop.item].runeDrop;
    if (rune ? !addRune(p.runes, rune) : bagRoom(p.bag, drop.item, drop.enhance ?? 0) <= 0) return false;
    return this.pathfinder.lineOfSight(p.x, p.z, drop.x, drop.z);
  }

  /**
   * 活着的玩家自动捡起脚边的物品。
   * 这种物品带满了就留在地上；隔着墙也捡不到。
   */
  private pickUpNearby(p: Player, now: number): void {
    // 3 件套把拾取半径从 1.2 米扩到 3.2 米；仍然逐堆检查视线，不能隔墙吸。
    const radius = pickupRadiusFor(p.publishedEquipment);
    const near = this.dropGrid.near(p.x, p.z, radius, p.characterId, this.nearbyDrops);
    // 只有 tick 里先算过最近拾取者才让位；测试直接调用时保持旧行为。
    const planned = this.pickPlanAt === now;
    let changed = false;
    let weeklyChanged = false;
    for (const drop of near) {
      if (!this.canPickUp(p, drop, radius, now)) continue;
      if (planned && this.nearestPickers.get(drop.id) !== p) continue;
      const rune = ITEMS[drop.item].runeDrop;
      if (rune) {
        const pouch = addRune(p.runes, rune);
        if (!pouch) continue;
        p.runes = pouch;
        this.consumeDrop(drop, 1);
        this.stats.pickedUp++;
        changed = true;
        if (this.creditWeekly(p, 'collect') || p.questUpdatePending) weeklyChanged = true;
        this.scavengerPickup(p, now);
        continue;
      }
      const room = bagRoom(p.bag, drop.item, drop.enhance ?? 0);
      if (drop.persistent) {
        this.pickUpPersistent(p, drop, Math.min(room, drop.count), now);
        // 这次交易的快照也包含刚捡到的普通物品，一起在确认后发送。
        if (drop.item !== 'gold' && (this.creditWeekly(p, 'collect') || p.questUpdatePending)) this.sendQuests(p);
        return;
      }
      this.consumeDrop(drop, putInBag(p.bag, drop.item, drop.count, drop.affixes, drop.enhance ?? 0, drop.gem));
      this.stats.pickedUp++;
      changed = true;
      if (drop.item !== 'gold' && (this.creditWeekly(p, 'collect') || p.questUpdatePending)) weeklyChanged = true;
      // 奖励落在脚边的那一份不再计数，避免“捡奖励又触发下一次奖励”。
      if (!drop.noCredit) this.scavengerPickup(p, now);
    }
    if (weeklyChanged) this.sendQuests(p);
    if (changed) this.commitInventory(p);
  }

  /** 5 件套每 6 次普通拾取发一次奖励；背包放不下时落在脚边，不丢奖励。 */
  private scavengerPickup(p: Player, now: number): void {
    const credit = creditScavengerPickup(p.publishedEquipment, p.scavengerPicks ?? 0);
    p.scavengerPicks = credit.count;
    if (!credit.reward) return;
    if (putInBag(p.bag, 'battle_sigil', SCAVENGER_REWARD_SIGILS) < SCAVENGER_REWARD_SIGILS)
      this.spawnDrop('battle_sigil', SCAVENGER_REWARD_SIGILS, p.x, p.z, now, undefined, true);
    this.growth.gold(p, 'scavenger', SCAVENGER_REWARD_GOLD);
    this.growth.produced(p, 'scavenger', 'battle_sigil', SCAVENGER_REWARD_SIGILS);
    if (putInBag(p.bag, 'gold', SCAVENGER_REWARD_GOLD) < SCAVENGER_REWARD_GOLD)
      this.spawnDrop('gold', SCAVENGER_REWARD_GOLD, p.x, p.z, now, undefined, true);
  }

  private pickUpPersistent(p: Player, drop: Drop, count: number, now: number): void {
    const persistent = drop.persistent!;
    persistent.reserved = true;
    putInBag(p.bag, drop.item, count, drop.affixes, drop.enhance ?? 0, drop.gem);
    this.transferLoot(p, { kind: 'pickup', key: persistent.key, before: drop.count, count }, now, () => {
      persistent.reserved = false;
      this.stats.pickedUp++;
      if (!this.persistentDrops.has(drop)) return;
      this.consumeDrop(drop, count);
    });
  }

  private consumeDrop(drop: Drop, count: number): void {
    drop.count -= count;
    if (drop.count === 0) this.removeDrop(drop);
    else {
      this.removeFromView(drop, false);
      this.view.addToView(drop);
    }
  }

  private expireDrops(now: number): void {
    for (const drop of this.drops.values()) {
      if (drop.expireAt > now) break;
      this.removeDrop(drop);
    }
    for (const drop of this.persistentDrops) {
      if (drop.expireAt <= now) this.removeDrop(drop);
    }
  }

  /** 物品从地上消失（被捡走或过期），看得到它的玩家收到 leave。 */
  private removeDrop(drop: Drop): void {
    this.removeFromView(drop, false);
    this.drops.delete(drop.id);
    this.persistentDrops.delete(drop);
    this.dropGrid.remove(drop);
    this.trackPickupCells(drop, -1);
    this.entities.delete(drop.id);
  }

  private sendInventory(p: Player): void {
    if (p.lootWrites > 0) return;
    const equip = this.equipRequests.get(p.conn);
    p.conn.send({ t: 'inv', gold: p.bag.gold, slots: cloneSlots(p.bag.slots), equipment: { ...p.equipment },
      ...(p.socket.gem && { weaponGem: p.socket.gem }),
      ...(equip?.confirmed !== undefined ? { equipRequestId: equip.confirmed } : {}),
      ...(Object.keys(p.equipmentAffixes).length ? { equipmentAffixes: { ...p.equipmentAffixes } } : {}),
      ...(Object.keys(p.equipmentEnhance).length ? { equipmentEnhance: { ...p.equipmentEnhance } } : {}),
      ...(Object.keys(p.runes).length ? { runes: { ...p.runes } } : {}),
      ...(p.diedInPvp ? { lostInPvp: true } : {}), ...(p.discarded ? { discarded: p.discarded } : {}),
      ...(p.warehouseChange ? { warehouseChange: p.warehouseChange } : {}) });
    if (equip) equip.confirmed = undefined;
    p.discarded = undefined;
    p.warehouseChange = undefined;
    this.sendMana(p);
  }

  private commitInventory(p: Player, done: () => void = () => {}): void {
    this.transferLoot(p, { kind: 'inventory' }, this.clock, done);
  }

  /** 运维公告与游戏事件共用编号和系统频道，返回在线接收连接数。 */
  announceSystem(text: string): number {
    return this.messages.broadcastAll(this.chat.systemNotice(text));
  }

  private playersNear(m: Monster): readonly Player[] {
    const near = this.view.playersNear(m);
    const allianceId = m.allianceBoss;
    if (allianceId === undefined) return near;
    return near.filter(p => this.platforms.allianceIdOf(p.characterId) === allianceId);
  }

  private spawnAllianceBoss(allianceId: number, bossHp: number): void {
    this.despawnAllianceBoss(allianceId);
    const point = this.allianceBossPoint();
    if (!point) return;
    this.spawnMonster(point.x, point.z, 'demon', 30, null, true, false, { allianceBoss: allianceId, bossHp });
  }

  private despawnAllianceBoss(allianceId: number): void {
    const monster = this.monsters.find(m => m.allianceBoss === allianceId);
    if (!monster) return;
    if (monster.inWorld) this.removeFromView(monster, false);
    this.monsterHomes.remove(monster.id);
    this.entities.delete(monster.id);
    this.monstersById.delete(monster.id);
    const index = this.monsters.indexOf(monster);
    if (index >= 0) this.monsters.splice(index, 1);
    this.forgetThreat(monster.id);
  }

  private allianceBossPoint(): Point | null {
    const size = this.map.size;
    const cx = size / 2, cz = size / 2;
    for (let radius = 80; radius <= 320; radius += 8) {
      for (let step = 0; step < 16; step++) {
        const angle = (step / 16) * Math.PI * 2;
        const x = Math.round((cx + Math.cos(angle) * radius) * 100) / 100;
        const z = Math.round((cz + Math.sin(angle) * radius) * 100) / 100;
        if (isWalkable(this.map, x, z) && !this.inSafeZone(x, z)) return { x, z };
      }
    }
    return null;
  }

  private removeFromView(e: Entity, notifySelf: boolean): void {
    this.view.removeFromView(e, notifySelf);
  }

  private randomSpawn(faction: Faction = 'stonewatch'): Point {
    const center = villagePosition(this.map.size, faction);
    for (let i = 0; i < 50; i++) {
      const angle = Math.random() * Math.PI * 2;
      const r = SPAWN_RADIUS * Math.sqrt(Math.random());
      const x = center.x + Math.cos(angle) * r;
      const z = center.z + Math.sin(angle) * r;
      if (isWalkable(this.map, x, z)) return { x, z };
    }
    return { x: center.x + 0.5, z: center.z + 0.5 };
  }

  /** 地图版本更新后，旧存档可能位于新房屋的墙体里；优先移到附近室外。 */
  private restoreWalkableSpawn(saved: Point): Point | null {
    if (isWalkable(this.map, saved.x, saved.z)) return saved;
    if (!Number.isFinite(saved.x) || !Number.isFinite(saved.z)) return null;
    const sx = Math.floor(saved.x), sz = Math.floor(saved.z);
    let nearest: Point | null = null;
    let best = Infinity;
    for (let dz = -8; dz <= 8; dz++) for (let dx = -8; dx <= 8; dx++) {
      const x = sx + dx + .5, z = sz + dz + .5;
      if (!isWalkable(this.map, x, z) || this.map.obstacles.some(o => o.kind === 'house'
        && x >= o.x && x < o.x + o.w && z >= o.z && z < o.z + o.d)) continue;
      const distance = (x - saved.x) ** 2 + (z - saved.z) ** 2;
      if (distance < best) { best = distance; nearest = { x, z }; }
    }
    return nearest;
  }
}

/**
 * 怪物眼里的地图：安全区里的格子也当作障碍。
 * 这样怪物的任何路线（追击、脱战回家）都不会穿过安全区，不需要在 AI 里到处单独判断。
 */
function withSafeZonesBlocked(map: GameMap, villages: readonly Village[]): GameMap {
  const size = map.size;
  const blocked = map.blocked.slice();
  const reach = Math.max(Math.ceil(SAFE_ZONE_RADIUS) + 1, 52);
  for (const { x, z } of villages) {
    for (let cz = Math.max(0, z - reach); cz <= Math.min(size - 1, z + reach); cz++) {
      for (let cx = Math.max(0, x - reach); cx <= Math.min(size - 1, x + reach); cx++) {
        if (villageAt(villages, cx, cz)) blocked[cz * size + cx] = 1;
      }
    }
  }
  return { ...map, blocked };
}

function onDragonChapter(p: Player): boolean {
  const story = STORY_CHAPTERS[p.quests.storyChapter];
  return story?.target === 'ancientDragon' && p.quests.storyCount < story.count;
}

