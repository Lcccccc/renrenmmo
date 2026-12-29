import type { AttributeAllocation, AttributePoints, CharacterClass, MageCast } from '@mmo/shared';
import type {
  ActiveEffect, Appearance, Bag, BossCast, CHAT_VERSION, Equipment, Faction, ItemId,
  MonsterKind, QuestState, SkillId, combatStats, Mover, Point, ServerMsg, FirearmState,
  DiscardReceipt, CombatMotion, ThreatTable, WarehouseBagChange,
} from '@mmo/shared';
import type { Affix, AffixMap, RunePouch } from '@mmo/shared';
import type { BattleContributions } from './contributions';
import type { DragonReward } from './dragonChallenge';
import type { MonsterHabitat } from './monsterSpawns';

/** 世界向某个玩家发消息的出口。世界本身不关心底层是 WebSocket 还是别的。 */
export interface Connection {
  readonly chatVersion?: typeof CHAT_VERSION;
  /** 传输层在投递前检查连接。纯内存连接总是可写。 */
  canSend?(): boolean;
  /** 返回 true 表示已进入此连接的有序发送队列。 */
  sendSnapshot?(frame: Uint8Array): boolean;
  /** 远端写入结果只能异步确认；排入线程队列不代表已提交给 WebSocket。 */
  sendSnapshotAsync?(frame: Uint8Array, complete: (sent: boolean) => void): void;
  /** 只读指定投递的写入结果，不等待、不提前释放批次额度。 */
  snapshotWritten?(complete: (sent: boolean) => void): boolean;
  /** 这次投递是否仍在主线程组批，尚未交给网关。 */
  snapshotPendingPost?(complete: (sent: boolean) => void): boolean;
  send(msg: ServerMsg): void;
}

interface EntityBase extends Mover {
  motion?: CombatMotion;
  brokenArmorUntil?: number;
  frostUntil?: number;
  stunnedUntil?: number;
  /** 割裂流血：按 nextAt 周期结算，until 到期后移除。 */
  bleed?: { from: number; until: number; nextAt: number; damage: number };
  readonly id: number;
  /** 梗怪刷新位重生时换名，其余实体保持创建时的名字。 */
  name: string;
  maxHp: number;
  hp: number;
  moving: boolean;
  dead: boolean;
  /** 正在攻击的实体，0 表示没有目标。 */
  targetId: number;
  nextAttackAt: number;
  /** 复活（玩家）或重生（怪物）的时间，只在 dead 时有意义。 */
  respawnAt: number;
}

export interface SetRuntime {
  /** 破军者 5 件碎甲连锁的冷却。 */
  breakerSpreadReadyAt: number;
  /** 守誓者 4 件护盾值与到期时间。 */
  oathShield: number;
  oathShieldUntil: number;
  nextOathShieldAt: number;
  /** 守誓者 5 件免死的减伤窗口与冷却。 */
  lastStandUntil: number;
  lastStandReadyAt: number;
  /** 龙裔 5 件龙血觉醒的持续与冷却。 */
  dragonBloodUntil: number;
  dragonBloodReadyAt: number;
  /** 月幕 5 件回生的冷却。 */
  moonReviveReadyAt: number;
  /** 曜龙 5 件觉醒的持续与冷却。 */
  sundrakeUntil: number;
  sundrakeReadyAt: number;
}

/** 休息只按整秒结算，百分之一点的余量不跨次保留。 */
export interface RestRecovery {
  nextHeal: number;
  healRemainder?: number;
}

export interface Player extends EntityBase {
  attributes: AttributeAllocation;
  /** 已确认的成长路线和天赋加点。真实角色始终启用学习校验；测试直接 join 时可走旧技能等级兼容。 */
  talents: import('@mmo/shared').TalentState;
  /** 是否按已学技能限制施放。登录角色始终为 true。 */
  talentStrict: boolean;
  learnedSkills: Set<import('@mmo/shared').SkillId>;
  /** 只在进场、装备或永久点确认时重算；未确认的换装不能参与战斗。 */
  equipmentPoints: AttributePoints;
  activePoints: AttributePoints;
  readonly classId: CharacterClass;
  mana: number;
  focus: number;
  profession: import('./professionCombat').ProfessionState;
  nextManaRegenAt: number;
  spellReadyAt: number;
  mageCast?: MageCast;
  shieldUntil: number;
  shieldAmount: number;
  spellLifestealBudget?: number;
  assets: import('@mmo/shared').VillageAssets;
  /** 套装触发状态的服务器权威计时；不落库，重登和死亡时重置。 */
  setRuntime: SetRuntime;
  military?: import('@mmo/shared').MilitaryBadge;
  publishedHonor: string;
  publishedMerit: { balance: number; earned: number };
  awaitingWarehouse?: true;
  /** 当前骑乘的坐骑；脱战、站定才可上下马，移动时提供速度加成。 */
  mount?: import('@mmo/shared').MountId;
  relicId?: string;
  relicUntil?: number;
  firearm: FirearmState;
  /** 补给和施法共用的动作截止时间，不能提前射击、开始换弹或施法。 */
  firearmBlockedUntil: number;
  work?: import('@mmo/shared').WorkPose;
  /** pickaxe 随背包事务保存，重连和采集只使用已确认的工具。 */
  pickaxe: import('@mmo/shared').Pickaxe;
  publishedPickaxe: import('@mmo/shared').Pickaxe;
  mines: Map<string, import('@mmo/shared').ChestState>;
  socket: import('@mmo/shared').WeaponSocket;
  publishedGem?: import('@mmo/shared').GemId;
  restAt?: Point;
  villageRest?: RestRecovery;
  readonly kind: 'player';
  conn: Connection;
  readonly characterId: number;
  readonly faction?: Faction;
  appearance?: Appearance;
  nextAppearanceAt: number;
  /** null 表示有连接。断线后的截止时间固定，后续命中不延长留场。 */
  disconnectedUntil: number | null;
  lastPvpAt: number;
  lastAttacker: number;
  attackedAt: number;
  /** 最近一次收到这个连接的操作意图；挂机猎手据此判断玩家是否长时间没有动作。 */
  lastInputAt: number;
  enteredWorldAt: number;
  readonly visiblePlayers: Set<number>;
  readonly observers: Set<Player>;
  viewRevision: number;
  /** 每个观察者至多一帧在途。与版本差一起判断是否只有单向进出。 */
  sampledViewSize?: number;
  /** 自上次采样以来首次使观察者自身基线失效的原因。 */
  viewReset?: 'reconnect' | 'respawn' | 'crossCell' | 'keyframe';
  /** 在途增量帧之后可靠进场的编号，可能包括离开后又返回的同一人。 */
  pendingEntries?: number[];
  sentViewRevision: number;
  /** 上次采样以来有怪物进出，需独立刷新怪物段，不能让玩家增量失效。 */
  monstersChanged: boolean;
  lastFrame: number;
  pendingSnapshot?: (sent: boolean, baselineOnly?: boolean) => void;
  nextKeyframe: number;
  moveSeq: number;
  requestedAt: number;
  xp: number;
  level: number;
  quests: QuestState;
  skillCooldowns: Partial<Record<SkillId, number>>;
  chargedStrikeUntil: number;
  armorBreakUntil?: number;
  repelUntil?: number;
  dodgeUntil?: number;
  guardUntil: number;
  battleFuryUntil: number;
  /** 战士战吼、格挡与格挡后反击的权威时间窗口。 */
  battleShoutUntil: number;
  blockUntil: number;
  counterReadyUntil: number;
  counterEmpoweredUntil: number;
  /** 背包写入期间的任务通知合并到最后一笔确认，重连也走同一顺序。 */
  questUpdatePending: boolean;
  /** 跨天刷新若发生在背包写入期间，确认后还需补存任务状态。 */
  questCheckpointPending: boolean;
  lootWrites: number;
  /** 连续等待物品确认的起点，后续入队不重置。 */
  lootPendingSince?: number;
  /** 当前队伍编号；无队伍时省略。 */
  partyId?: number;
  /** 当前试炼会话编号；开放世界时省略。 */
  trialId?: number;
  /** 已进入当前角色背包快照、正在等待存档确认的巨龙奖励。 */
  readonly dragonClaims: Set<DragonReward>;
  publishedLevel: number;
  nextDiscardAt: number;
  /** 只随已确认的完整背包发布一次；其他排队事务结束前保留。 */
  discarded?: DiscardReceipt;
  /** 仓库事务确认后随下一份完整背包发布一次，排除误判的用药与拾取反馈。 */
  warehouseChange?: WarehouseBagChange;
  /** 倒地时保留死因，重连的玩家也能收到 PvP 战败提示。 */
  diedInPvp: boolean;
  targetSeq?: number;
  /** 手动选敌由鼠标按住出手；手机与自动索敌继续按 tick 自动攻击。 */
  manualAttack: boolean;
  manualAttackUntil: number;
  /** 客户端提交的空挥方向，只参与动画与弹道表现。 */
  attackDirection: Point;
  /** 已通过校验、还没寻路的目标。新的 moveTo 会覆盖旧的。 */
  pendingTarget: Point | null;
  /** 空中接到的最后一条移动指令，落地时才提交寻路。 */
  jumpMoveTarget?: Point & { keyboardAt?: number };
  /** 当前键盘或摇杆路线尚未结算的起点时间。只使用服务端的单调时钟。 */
  keyboardAt?: number;
  /** 迟到的方向输入只能从已结算区间之后开始，松键不清除此下限。 */
  keyboardSettledThrough: number;
  /** 本步扣除先前方向输入的路段后，还能用于当前路线的时间。 */
  keyboardRemainingMs?: number;
  /** 只在落地的 tick 内保留，用来计算可以用于地面移动的剩余时间。 */
  jumpLandedAt?: number;
  /** 当前移动命令尚未应用的后台寻路任务；收到结果后仍须等 tick 处理。 */
  pathJobSeq: number | null;
  queued: boolean;
  lastPathAt: number;
  /** 最近一次打人或挨打的时间，用来判断是否脱离战斗。 */
  lastCombatAt: number;
  /** 下一次可以再次使用传送阵的时间；只存内存，重连不保留。 */
  teleportReadyAt?: number;
  /** 只用于交战握姿。出生和复活的脱战等待不触发握姿。 */
  combatStanceUntil?: number;
  bag: Bag;
  /** 符文袋：按「种类_档位」计数，不占背包格子。 */
  runes: RunePouch;
  /** 铁匠刚刻出的候选符文；保存一枚或重新刻之后清空。 */
  runeOffer?: { id: number; recipe: string; candidates: readonly Affix[] };
  equipment: Equipment;
  /** 装备位的随机词条，与 equipment 平行保存。 */
  equipmentAffixes: AffixMap;
  /** 装备位的铁匠强化等级，与 equipment 平行保存。 */
  equipmentEnhance: import('@mmo/shared').EnhanceMap;
  publishedEquipment: Equipment;
  /** 已对外发布的词条快照，用来判断是否需要重算战斗属性。 */
  publishedAffixes: AffixMap;
  publishedEnhance: import('@mmo/shared').EnhanceMap;
  /** 站定起点；移动、寻路、翻滚、震退和换武器时重置。 */
  staffStillSince: number;
  stats: ReturnType<typeof combatStats>;
  /** 下一次能喝药水的时间。 */
  nextPotionAt: number;
  /** 行军口粮和抗灼只在本次在线期间持续，退出后不保留计时。 */
  rationsUntil?: number;
  nextRationAt?: number;
  fireResistUntil?: number;
  /** 拾荒者 5 件的拾取计数；不足 5 件时不累计，重新登录后从零开始。 */
  scavengerPicks?: number;
}

/**
 * 怪物的行为状态：
 * - idle：停留并等待下次日常活动，同时索敌；
 * - wander / patrol：在驻点附近闲逛或沿短路线巡逻，无人时沿日常路线归位；
 * - chase：追击并攻击 targetId 指向的玩家；
 * - return：放弃追击并返回驻点，仍在活动边界内时可以受击。
 */
export type MonsterAiState = 'idle' | 'wander' | 'patrol' | 'chase' | 'return';

/** 一次出手：前摇等待或连击段之间的等待，到点由 AI 结算。 */
export interface MemeBurst {
  nextHitAt: number;
  remaining: number;
  damage: number;
  gapMs: number;
  lifesteal: number;
  stepBack: number;
  /** 命中后的减速时长，复用寒霜减速。 */
  slowMs: number;
  /** 范围伤害半径，0 表示只打当前目标。 */
  aoe: number;
  /** 范围伤害的中心：围着怪物自己，还是落在目标身上。 */
  aoeAt: 'self' | 'target';
  /** 前摇结束前先朝目标扑出的距离，0 表示不冲。 */
  lunge: number;
  /** 这一串连击已经扑过，扑咬只在第一下之前冲一次。 */
  lunged: boolean;
  fx: { crit?: true };
}

export interface Monster extends EntityBase {
  readonly kind: 'monster';
  /** 联盟 Boss 所属联盟；只有该联盟成员可以索敌和造成伤害。 */
  allianceBoss?: number;
  /** 试炼场怪物所属的独立会话；开放世界怪物省略。 */
  trialId?: number;
  readonly elite?: true;
  /** 稀有精英：长冷却、刷新公告、掉落与经验加成，按精锐结算奖励。 */
  readonly rare?: true;
  /** 网络梗机制；复读机的分身不继承，梗怪每次刷新换一只时重新抽。 */
  meme?: import('@mmo/shared').MemeMonsterTrait;
  /** 索敌时喊给附近玩家的梗台词。 */
  memeTaunt?: string;
  /** 所在象限的梗怪刷新位；这一格每次刷新随机抽一只。 */
  memeSlot?: import('@mmo/shared').MonsterQuadrantId;
  /** 当前抽到的名册编号，同一象限内避免重复。 */
  memeId?: string;
  /** 卷王：命中后累积的出手加速。 */
  intervalScale?: number;
  /** 电子木鱼：累计受击次数。 */
  taps?: number;
  /** 尊嘟假嘟：累计受击次数。 */
  dodges?: number;
  /** 喷嚏精：已经出手的次数。 */
  sneezes?: number;
  /** 打卡机：下一次打卡回血的时间。 */
  kpiAt?: number;
  /** 显眼包：还在满血嚣张。 */
  boasting?: boolean;
  /** 绝绝子：濒死硬气的到期时间。 */
  laststandUntil?: number;
  /** 绝绝子已经硬气过，重生后恢复。 */
  laststood?: boolean;
  /** 台词每次刷新只喊一次。 */
  memeTaunted?: boolean;
  /** 加班牛马破防：普攻和移速提高，重生后恢复。 */
  enraged?: boolean;
  /** 真香干饭：已经吃过一次，重生后恢复。 */
  feasted?: boolean;
  /** 蓝瘦香菇：已经哭过一次，重生后恢复。 */
  wailed?: boolean;
  /** 奥利给：已经给自己打过气，重生后恢复。 */
  cheered?: boolean;
  /** 老六：下一次出手打出双倍以上的背刺伤害，重生后恢复。 */
  ambushReady?: boolean;
  /** 躺平：到这个时间之前不还手、不移动，受到的伤害提高。 */
  slackUntil?: number;
  /** 躺平已经用过、诈尸也预告过，重生后恢复。 */
  slacked?: boolean;
  /** 躺平结束后的诈尸一击还没打出去。 */
  reviveReady?: boolean;
  /** 诈尸已经预告过，重生后恢复。 */
  revived?: boolean;
  /** 梗怪一次出手：前摇等待或连击的剩余段数，到点由 AI 结算。 */
  burst?: MemeBurst;
  /** 杠精抬杠反击的到期时间与冷却，由世界在反伤时安排。 */
  riposteAt?: number;
  nextRiposteAt?: number;
  /** 老六已经出手的次数，用来判断第几次再摸到你身后。 */
  strikes?: number;
  /** 普通怪本轮出手轮换到第几步；梗怪不用，死亡和重生归零。 */
  attackStep?: number;
  /** 摸鱼佬：下一次开始摸鱼的时间，以及摸鱼结束时间。 */
  lazyAt?: number;
  lazyUntil?: number;
  /** 早八：已经挨过打，醒来后下一击提前到点。 */
  woken?: boolean;
  /** 手滑：已经抡出去的次数，每第 4 下打到自己。 */
  clumsyStrikes?: number;
  /** 熬夜：已经进入过越熬越精神的状态。 */
  nightowlAt?: number;
  /** 梗怪特殊出手的喊话节流，避免连击刷屏。 */
  memeLineAt?: number;
  /** 退退退掉头返家：返家途中移速提高，到家休息后解除。 */
  fleeing?: boolean;
  /** 复读机死亡时分裂出的分身：不继承机制、不复活，尸体消失后移除。 */
  readonly clone?: true;
  /** 梗怪破防、干饭、打气前的普攻，重生时用来恢复。 */
  baseDamage?: number;
  /** 键盘侠、蓝瘦香菇：近战距离之外多出来的射程。 */
  reach?: number;
  /** 键盘侠、蓝瘦香菇和绝绝子换刷时的停步距离。 */
  stopDistance: number;
  /** 显眼包、老六换刷后的索敌半径。 */
  aggroRadius: number;
  /** 裂隙涌动的临时怪：没有栖息地，涌动结束由世界统一移除。 */
  readonly surge?: true;
  /** 挂机猎手：在长时间没有操作的玩家附近刷出，不复活，到点或目标恢复操作后由世界移除。 */
  readonly hunter?: true;
  readonly relicGuard?: true;
  /** 本轮出生驻点；巡逻和脱战返回围绕它，固定栖息地不随它移动。 */
  homeX: number;
  homeZ: number;
  readonly habitat: MonsterHabitat | null;
  readonly monsterKind: MonsterKind;
  level: number;
  attackDamage: number;
  readonly attackIntervalMs: number;
  readonly moveSpeed: number;
  readonly combatRadius: number;
  readonly separationRadius: number;
  /** 脱战回复独立于返家路线，到达驻点后继续，重新交战即取消。 */
  recovery?: { nextAt: number; ticks: number };
  /** 普通怪按场内实体累计伤害。巨龙另按永久角色编号结算。 */
  readonly contributions: Map<number, { damage: number; lastAt: number }>;
  /** 精锐和巨龙按永久角色编号独立结算掉落，普通怪不分配此表。 */
  readonly rewards?: BattleContributions;
  /** 仇恨表：玩家 id → 仇恨与最近产生时刻。只存在内存，不落库、不进快照。 */
  threat: ThreatTable;
  /** 玩家 id → 最近被这只怪造成伤害的时刻，用来判断治疗仇恨的档位。 */
  lastAttacked: Map<number, number>;
  /** 上次因仇恨切换目标的时刻。 */
  threatSwitchAt: number;
  /** 嘲讽强制目标的截止时间与玩家 id；没被嘲讽时分别是 0 和 null。 */
  tauntUntil: number;
  tauntBy: number | null;
  bossCast: BossCast | null;
  nextBossSkillAt: number;
  nextBossSkill: 'breath' | 'slam';
  ai: MonsterAiState;
  /** 是否在 AOI 里。死亡一段时间后尸体消失，到重生之前都不在。 */
  inWorld: boolean;
  nextThinkAt: number;
  nextPathAt: number;
  /** 当前追击路径的终点，目标离它太远时要重新寻路。 */
  chaseX: number;
  chaseZ: number;
  /** 尸体消失的时间。 */
  hideAt: number;
}

/** 掉在地上的物品。它和玩家、怪物共用 id 和视野机制，但不会动，也不出现在快照里。 */
export interface Drop {
  readonly kind: 'drop';
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly item: ItemId;
  count: number;
  /** 装备掉落携带的随机词条。 */
  affixes?: readonly Affix[];
  /** 装备掉落的铁匠强化等级。 */
  enhance?: number;
  gem?: import('@mmo/shared').GemId;
  persistent?: { key: string; ownerId: number; publicAt: number; reserved: boolean; ownerOnly: boolean };
  /** 旧进程升级期间的兼容别名；新代码统一写 persistent。 */
  pvp?: { key: string; ownerId: number; publicAt: number; reserved: boolean; ownerOnly?: boolean };
  /** 套装奖励落在脚边的那一份，不再计入下一次拾取计数。 */
  noCredit?: boolean;
  /** 这个时间之前捡不起来，让客户端来得及把它显示出来。 */
  readonly pickableAt: number;
  /** 到这个时间还没人捡就消失。 */
  readonly expireAt: number;
  /** 击杀时取得资格的永久角色编号；之后入队者不追溯获得资格。 */
  partyEligibleIds?: readonly number[];
  partyPublicAt?: number;
  /** 随机分配的归属人独占窗口；到点之前只有他能捡。 */
  reservedFor?: { characterId: number; until: number };
}

/** 会走会打的实体。 */
export type Character = Player | Monster;

export type Entity = Character | Drop;

export function activeEffects(p: Character, now: number): ActiveEffect[] {
  const effects: ActiveEffect[] = [];
  if ((p.frostUntil ?? 0) > now) effects.push({ id: 'frostSlow', until: p.frostUntil! });
  if ((p.brokenArmorUntil ?? 0) > now) effects.push({ id: 'armorBroken', until: p.brokenArmorUntil! });
  if ((p.motion?.skill === 'dodge' || p.motion?.skill === 'jump') && p.motion.until > now) effects.push({ id: p.motion.skill, until: p.motion.until });
  if ((p.stunnedUntil ?? 0) > now) effects.push({ id: 'stunned', until: p.stunnedUntil! });
  if (p.bleed && p.bleed.until > now) effects.push({ id: 'bleed', until: p.bleed.until });
  if (p.kind !== 'player') return effects;
  const state = p.profession;
  if ((state.guard ?? 0) > now) effects.push({ id: 'holyGuard', until: state.guard! });
  if ((state.spin ?? 0) > now) effects.push({ id: 'whirlwind', until: state.spin! });
  if ((state.pursuit ?? 0) > now) effects.push({ id: 'pursuit', until: state.pursuit! });
  if (state.marked && state.marked.until > now) effects.push({id:'mark', until:state.marked.until, amount:state.marked.target});
  if (state.flow) effects.push({ id: 'manaFlow', until: state.flow.next + (state.flow.remaining - 1) * 1000 });
  for (const id of ['pledge','bastion'] as const) {
    const shield = state.shields?.[id];
    if (shield && shield.until > now) effects.push({ id, amount: shield.amount, until: shield.until });
  }
  if (p.shieldUntil > now && p.shieldAmount > 0) effects.push({ id: 'arcaneShield', until: p.shieldUntil, amount: p.shieldAmount });
  if ((p.repelUntil ?? 0) > now) effects.push({ id: 'repel', until: p.repelUntil! });
  if ((p.armorBreakUntil ?? 0) > now) effects.push({ id: 'armorBreak', until: p.armorBreakUntil! });
  if (p.chargedStrikeUntil > now) effects.push({ id: 'chargedStrike', until: p.chargedStrikeUntil });
  if (p.guardUntil > now) effects.push({ id: 'guard', until: p.guardUntil });
  if (p.battleFuryUntil > now) effects.push({ id: 'battleFury', until: p.battleFuryUntil });
  if (p.battleShoutUntil > now) effects.push({ id: 'battleShout', until: p.battleShoutUntil });
  if (p.blockUntil > now) effects.push({ id: 'block', until: p.blockUntil });
  if (p.counterReadyUntil > now) effects.push({ id: 'counterReady', until: p.counterReadyUntil, amount: p.counterEmpoweredUntil > now ? 1 : 0 });
  if (state.blessing && state.blessing.until > now) effects.push({ id: 'blessing', until: state.blessing.until });
  if ((state.hasteUntil ?? 0) > now) effects.push({ id: 'haste', until: state.hasteUntil! });
  return effects;
}
