import {
  APPEARANCE_CHANGE_COOLDOWN_MS, appearanceAvailable, advanceExpedition, EQUIP_SLOTS,
  decodeSnapshot, encodeSnapshot, MAX_VISIBLE_PLAYERS, SNAPSHOT_KEYFRAME_MS,
  AOI_CELL_SIZE,
  ATTACK_RANGE,
  armoredDamage, bagRoom, bagTotals, carriedItems, cloneSlots, combatStats, equipFromBag, FIELD_LOOT,
  putInBag, readBag, readEquipment, sortBag, takeFromBag, TREASURE_LOOT, unequipToBag,
  buyProblem,
  carriedFire,
  DROP_LIFETIME_MS,
  DROP_PICKUP_DELAY_MS,
  DROP_SCATTER_RADIUS,
  FIELD_ITEM_CHANCE, FIRE_LOOT_RADIUS, FIRE_TREASURE_CHANCE, TREASURE_CHANCE,
  GOLD_DROP_MAX,
  GOLD_DROP_MIN,
  EXPEDITION_RANGE,
  expeditionSites,
  guideLampPosition,
  isValidMoveTarget,
  isWalkable,
  ITEM_IDS,
  ITEMS,
  MAP_LAYOUT_VERSION,
  MAX_DIRECT_MOVES_PER_TICK,
  MAX_PATHFINDS_PER_TICK,
  MONSTER_MAX_HP,
  MONSTER_NAME,
  MOVE_MIN_INTERVAL_MS,
  MOVE_SPEED,
  mulberry32,
  merchantPosition,
  Pathfinder,
  PICKUP_RADIUS,
  PLAYER_MAX_HP,
  PLAYER_RESPAWN_MS,
  POTION_COOLDOWN_MS,
  POTION_DROP_CHANCE,
  PVP_DISCONNECT_MS,
  PVP_LOOT_EXCLUSIVE_MS,
  readExpedition,
  REGEN_DELAY_MS,
  SAFE_ZONE_RADIUS,
  SHOP_RANGE,
  sanitizeName,
  sellProblem,
  setPath,
  SNAPSHOT_EVERY_TICKS,
  SPAWN_RADIUS,
  STATE_DEAD,
  STATE_IDLE,
  STATE_MOVING,
  stepMover,
  SWORD_DROP_CHANCE,
  TICK_RATE,
  villageAt,
  villagePosition,
  villagePositions,
} from '@mmo/shared';
import type {
  Appearance, CharacterProfile, BagSlots, Equipment, EquipSlot,
  CharacterInfo,
  EntityInfo,
  EntityState,
  ExpeditionAction,
  ExpeditionPoint,
  ExpeditionProgress,
  Faction,
  GameMap,
  Inventory,
  ItemId,
  Point,
  ServerMsg,
  SnapEntity,
  Village,
} from '@mmo/shared';
import { AoiGrid } from './aoi';
import { WorldChat } from './chat';
import type { CellChange } from './aoi';
import { DropGrid } from './drops';
import type { Character, Connection, Drop, Entity, Monster, MonsterAiState, Player } from './entity';
import { MonsterAi } from './monsterAi';
import type { AiHost } from './monsterAi';
import type { CharacterState } from './characters';
import { lootKey } from './pvpLoot';
import type { LootStack, LootTransfer, SavedLootStack } from './pvpLoot';
import type { WorldCompute, PathJob, PathResult } from './compute';
import { Durations } from './metrics';
import { SnapshotPlanner } from './snapshots';
import type { SyncActor, SyncBatch } from './snapshots';

export type { Connection } from './entity';

export interface WorldStats {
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
}

export interface PlayerState {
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
  /** 手里拿的武器，空手是 null。 */
  weapon: ItemId | null;
  expedition?: ExpeditionProgress;
}

interface PlayerProfile extends CharacterProfile {
  slots?: BagSlots;
  equipment?: Equipment;
  characterId: number;
  expedition?: ExpeditionProgress;
}

export interface WorldPersistence {
  save(characterId: number, state: CharacterState): void;
  appearance?(characterId: number, appearance: Appearance): void;
  transfer(
    characterId: number,
    state: CharacterState,
    change: LootTransfer,
    confirm: (id: string, settledAt: number) => void,
  ): void;
}

export interface MonsterState {
  x: number;
  z: number;
  moving: boolean;
  hp: number;
  dead: boolean;
  ai: MonsterAiState;
  /** 是否还在场上。尸体消失之后到重生之前为 false。 */
  inWorld: boolean;
}

const DT = 1 / TICK_RATE;
/** 生成怪物时，离安全区边缘至少这么远，怪物之间至少隔这么远。 */
const MONSTER_SAFE_ZONE_MARGIN = 6;
const MONSTER_SPACING = 8;
/** 这个格宽让一次拾取最多跨三个横格和三个纵格。 */
const DROP_CELL_SIZE = Math.max(2, PICKUP_RADIUS);
/** 掉落物离尸体至少这么远，免得和尸体叠在一起看不清。 */
const DROP_SCATTER_MIN = 0.5;
const DISCONNECTED: Connection = { send() {} };

/**
 * 权威的游戏世界：所有位置、血量、物品和金币都由这里计算，
 * 客户端只能提交“想去哪”“想打谁”“想用什么”“想拿哪件武器”“想买卖什么”。
 */
export class World {
  readonly chat: WorldChat;
  readonly map: GameMap;
  readonly stats: WorldStats = {
    pathfinds: 0,
    deferredPathfinds: 0,
    rejectedMoves: 0,
    hits: 0,
    dropped: 0,
    pickedUp: 0,
    bought: 0,
    sold: 0,
  };
  private readonly pathfinder: Pathfinder;
  /** 怪物用的寻路器：安全区里的格子在它眼里也是障碍。 */
  private readonly monsterPathfinder: Pathfinder;
  private readonly villages: Village[];
  private readonly merchants: Point[];
  private readonly fireSites: Record<Faction, ExpeditionPoint[]>;
  private readonly aoi: AoiGrid;
  /** 所有实体，包括玩家、怪物和地上的物品。AOI 里的 id 都能在这里找到。 */
  private readonly entities = new Map<number, Entity>();
  private readonly players = new Map<number, Player>();
  private readonly monsters: Monster[] = [];
  private readonly monstersById = new Map<number, Monster>();
  /** 普通战利品按出现时间排列。PvP 战利品可能较晚从数据库确认，单独检查它们的时限。 */
  private readonly drops = new Map<number, Drop>();
  private readonly pvpDrops = new Set<Drop>();
  private readonly dropGrid: DropGrid;
  private readonly ai: MonsterAi;
  private readonly lootRandom: () => number;
  private readonly nearby: Player[] = [];
  private readonly nearbyDrops: Drop[] = [];
  private pathQueue: Player[] = [];
  private completedPaths: PathResult[] = [];
  private readonly snapshotPlanner = new SnapshotPlanner();
  private frameSeq = 0;
  private clock = 0;
  readonly moveWait = new Durations();
  readonly syncStats = { busyFrames: 0, coalescedFrames: 0, repairedFrames: 0, peakOthers: 0 };
  private syncPending = false;
  private nextId = 1;
  private tickCount = 0;

  /** lootRandom 决定掉什么、掉在哪，返回 [0, 1) 的随机数。测试里可以换成固定的序列。 */
  constructor(map: GameMap, lootRandom: () => number = Math.random, private readonly persistence?: WorldPersistence,
    private readonly compute?: WorldCompute) {
    this.map = map;
    this.lootRandom = lootRandom;
    this.villages = villagePositions(map.size);
    this.merchants = this.villages.map(({ faction }) => merchantPosition(map.size, faction));
    this.fireSites = { stonewatch: expeditionSites(map, 'stonewatch'), tidebound: expeditionSites(map, 'tidebound') };
    this.pathfinder = new Pathfinder(map);
    this.monsterPathfinder = new Pathfinder(withSafeZonesBlocked(map, this.villages));
    this.aoi = new AoiGrid(map.size, AOI_CELL_SIZE);
    this.chat = new WorldChat(this.players, this.aoi);
    this.dropGrid = new DropGrid(map.size, DROP_CELL_SIZE);
    const host: AiHost = {
      pathfinder: this.monsterPathfinder,
      playersNear: (m) => this.playersNear(m),
      findPlayer: (id) => this.players.get(id),
      inSafeZone: (x, z) => this.inSafeZone(x, z),
      dealDamage: (attacker, target, amount, now) => this.dealDamage(attacker, target, amount, now),
      moved: (m) => this.afterMove(m),
      hide: (m) => {
        this.removeFromView(m, false);
        m.inWorld = false;
      },
      show: (m) => {
        m.inWorld = true;
        this.addToView(m);
      },
    };
    this.ai = new MonsterAi(host);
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
    return this.drops.size + this.pvpDrops.size;
  }

  getPlayer(id: number): PlayerState | undefined {
    const p = this.players.get(id);
    return p
      ? {
          name: p.name,
          x: p.x,
          z: p.z,
          moving: p.moving,
          hp: p.hp,
          dead: p.dead,
          items: bagTotals(p.bag),
          slots: cloneSlots(p.bag.slots),
          equipment: { ...p.equipment },
          weapon: p.equipment.mainHand ?? null,
          ...(p.faction ? { expedition: { ...p.expedition } } : {}),
        }
      : undefined;
  }

  getMonster(id: number): MonsterState | undefined {
    const m = this.monstersById.get(id);
    return m ? { x: m.x, z: m.z, moving: m.moving, hp: m.hp, dead: m.dead, ai: m.ai, inWorld: m.inWorld } : undefined;
  }

  /**
   * (x, z) 是否在出生点周围的安全区里。
   * 按格子算（格子中心在安全区半径内），这样“玩家是否安全”和“怪物能不能走进去”用的是完全相同的边界。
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
    if (p.appearance?.model === appearance.model && p.appearance.body === appearance.body &&
      p.appearance.hair === appearance.hair) {
      p.conn.send({ t: 'appearance', id: p.id, appearance: { ...appearance } });
      return true;
    }
    if (now < p.nextAppearanceAt) {
      p.conn.send({ t: 'appearanceError', reason: 'cooldown', retryMs: Math.ceil(p.nextAppearanceAt - now) });
      return false;
    }
    p.appearance = { ...appearance };
    p.nextAppearanceAt = now + APPEARANCE_CHANGE_COOLDOWN_MS;
    this.broadcastNear(p.id, { t: 'appearance', id: p.id, appearance: { ...appearance } });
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
    const pos = spawn ?? this.randomSpawn(profile?.faction);
    const expedition = readExpedition(profile?.expedition);
    const equipment = readEquipment(profile?.equipment, weapon);
    const player: Player = {
      kind: 'player',
      id,
      name: sanitizeName(name, `玩家${id}`),
      conn,
      characterId: profile?.characterId ?? id,
      faction: profile?.faction,
      appearance: profile?.appearance,
      nextAppearanceAt: now,
      disconnectedUntil: null,
      lastPvpAt: -Infinity,
      lastAttacker: 0, attackedAt: -Infinity, enteredWorldAt: now,
      visiblePlayers: new Set(), observers: new Set(), viewRevision: 0, sentViewRevision: -1,
      lastFrame: 0, nextKeyframe: 0,
      moveSeq: 0, requestedAt: now, publishedEquipment: { ...equipment },
      expedition,
      carriedFire: carriedFire(expedition),
      lootWrites: 0,
      diedInPvp: false,
      x: pos.x,
      z: pos.z,
      path: null,
      pathIndex: 0,
      maxHp: PLAYER_MAX_HP,
      hp: hp === undefined ? PLAYER_MAX_HP : Math.min(PLAYER_MAX_HP, Math.max(1, Math.round(hp))),
      moving: false,
      dead: false,
      targetId: 0,
      nextAttackAt: 0,
      respawnAt: 0,
      pendingTarget: null,
      queued: false,
      lastPathAt: -Infinity,
      // 刚上线也要等一段时间才开始回血，不能靠重新登录跳过等待。
      lastCombatAt: now,
      nextRegenAt: 0,
      bag: readBag(items, profile?.slots),
      equipment,
      stats: combatStats(equipment),
      // 药水也一样，刚上线先走一轮冷却，不能靠重新登录连着喝。
      nextPotionAt: now + POTION_COOLDOWN_MS,
    };
    this.players.set(id, player);
    this.chat.add(player);
    this.entities.set(id, player);
    this.sendWelcome(player, now);
    this.addToView(player);
    return id;
  }

  disconnect(id: number): void {
    const p = this.players.get(id);
    if (!p) return;
    p.conn = DISCONNECTED;
    p.disconnectedUntil = p.dead ? p.respawnAt : p.lastPvpAt + PVP_DISCONNECT_MS;
    this.stopPlayer(p);
  }

  canLeave(id: number, now: number): boolean {
    const p = this.players.get(id);
    return !p || (p.disconnectedUntil !== null && now >= p.disconnectedUntil && p.lootWrites === 0);
  }

  reconnect(id: number, conn: Connection, now: number): void {
    const p = this.players.get(id);
    if (!p) return;
    p.conn = conn;
    p.disconnectedUntil = null;
    p.viewRevision++;
    p.lastFrame = 0;
    this.stopPlayer(p);
    this.sendWelcome(p, now);
    const cell = this.aoi.cellOf(id);
    if (cell === undefined) return;
    const entities: EntityInfo[] = [];
    for (const near of this.aoi.neighbors(cell)) {
      for (const otherId of this.aoi.idsIn(near)) {
        const entity = this.entities.get(otherId);
        if (entity && (entity.kind !== 'player' || entity === p || p.visiblePlayers.has(otherId))) entities.push(info(entity));
      }
    }
    conn.send({ t: 'enter', entities });
  }

  private stopPlayer(p: Player): void {
    p.moveSeq++;
    p.pendingTarget = null;
    p.path = null;
    p.moving = false;
    p.targetId = 0;
  }

  requestKeyframe(id: number): void {
    const p = this.players.get(id);
    if (p) { p.lastFrame = 0; p.viewRevision++; }
  }

  getVitals(id: number) {
    const p = this.players.get(id);
    return p ? { x: p.x, z: p.z, hp: p.dead ? 0 : p.hp } : undefined;
  }

  private sendWelcome(p: Player, now: number): void {
    p.conn.send({ t: 'welcome', selfId: p.id, seed: this.map.seed, mapVersion: MAP_LAYOUT_VERSION, serverTime: now,
      ...(p.conn.chatVersion ? { chatVersion: p.conn.chatVersion } : {}) });
    this.sendInventory(p);
    if (p.faction) this.sendExpedition(p);
  }

  leave(id: number): void {
    const player = this.players.get(id);
    if (!player) return;
    this.removeFromView(player, false);
    this.players.delete(id);
    this.chat.remove(player);
    this.entities.delete(id);
  }

  /**
   * 玩家请求移动到 (x, z)。校验通过后排队等待寻路，返回是否接受。
   * 寻路放到 tick 里做，并且每个 tick 有次数上限，避免很多人同时点击时卡住整个世界。
   */
  moveTo(id: number, x: number, z: number, now = this.clock): boolean {
    const p = this.players.get(id);
    if (!p || p.dead) return false;
    if (!isValidMoveTarget(this.map, p.x, p.z, x, z)) {
      this.stats.rejectedMoves++;
      return false;
    }
    p.pendingTarget = { x, z };
    p.moveSeq++;
    p.requestedAt = now;
    if (!p.queued) {
      p.queued = true;
      this.pathQueue.push(p);
    }
    return true;
  }

  /**
   * 玩家选择攻击目标，targetId 为 0 表示取消。目标必须是活着的怪物或可交战的敌方玩家。
   * 这里只记下目标；能不能打到（距离、视线、是否站定）在 tick 里判定。
   */
  setTarget(id: number, targetId: number, seq?: number): boolean {
    const p = this.players.get(id);
    if (!p || p.dead) return false;
    p.targetSeq = seq;
    if (targetId === 0) {
      p.targetId = 0;
      return true;
    }
    if (!this.attackTarget(p, targetId)) {
      this.rejectTarget(p, targetId);
      return false;
    }
    p.targetId = targetId;
    const target = this.players.get(targetId);
    if (target) this.pinPlayer(p, target);
    return true;
  }

  private rejectTarget(p: Player, id: number): void {
    p.targetId = 0;
    if (p.targetSeq !== undefined) p.conn.send({ t: 'targetCleared', id, seq: p.targetSeq });
  }

  explore(id: number, action: ExpeditionAction): boolean {
    const p = this.players.get(id);
    if (!p || p.dead || !p.faction) return false;
    const faction = p.faction;
    const point = action.action === 'collect'
      ? this.fireSites[faction].find((site) => site.id === action.site)
      : guideLampPosition(this.map.size, faction);
    if (!point || Math.hypot(point.x - p.x, point.z - p.z) > EXPEDITION_RANGE) return false;
    if (!this.pathfinder.lineOfSight(p.x, p.z, point.x, point.z)) return false;
    const next = advanceExpedition(p.expedition, action);
    if (!next) return false;
    this.setExpedition(p, next);
    this.checkpoint(p);
    return true;
  }

  private setExpedition(p: Player, progress: ExpeditionProgress): void {
    p.expedition = progress;
    p.carriedFire = carriedFire(progress);
    this.sendExpedition(p);
  }

  private sendExpedition(p: Player): void {
    p.conn.send({ t: 'expedition', progress: p.expedition });
  }

  private checkpoint(p: Player): void {
    this.persistence?.save(p.characterId, this.getPlayer(p.id)!);
  }

  useItem(id: number, item: ItemId, now: number, index?: number): boolean {
    const p = this.players.get(id);
    const heal = ITEMS[item].heal;
    if (!p || p.dead || p.lootWrites || !heal || now < p.nextPotionAt || p.hp >= p.maxHp) return false;
    if (item === 'bandage' && (p.path || p.pendingTarget || p.moving || now - p.lastCombatAt < REGEN_DELAY_MS)) return false;
    if (!takeFromBag(p.bag, item, 1, index)) return false;
    const amount = Math.min(heal, p.maxHp - p.hp);
    p.hp += amount;
    p.nextPotionAt = now + POTION_COOLDOWN_MS;
    this.commitInventory(p);
    this.broadcastNear(id, { t: 'heal', id, amount });
    return true;
  }

  equip(id: number, item: ItemId, index?: number): boolean {
    const p = this.players.get(id);
    if (!p || p.dead || p.lootWrites || !equipFromBag(p.bag, p.equipment, item, index)) return false;
    this.commitInventory(p);
    return true;
  }

  unequip(id: number, slot: EquipSlot = 'mainHand', expected?: ItemId): boolean {
    const p = this.players.get(id);
    if (!p || p.dead || p.lootWrites || !unequipToBag(p.bag, p.equipment, slot, expected)) return false;
    this.commitInventory(p);
    return true;
  }

  sortInventory(id: number): void {
    const p = this.players.get(id);
    if (!p || p.dead || p.lootWrites) return;
    const before = p.bag.slots;
    sortBag(p.bag);
    if (before.length === p.bag.slots.length && p.bag.slots.every((slot, i) =>
      before[i]?.item === slot?.item && before[i]?.count === slot?.count)) {
      this.sendInventory(p);
    } else this.commitInventory(p);
  }

  /**
   * 玩家向商人买 count 个 item，返回是否买成了。
   * 要活着、站在商人旁边、金币够、背包放得下；要么全买成，要么一个都不买。
   */
  buy(id: number, item: ItemId, count: number): boolean {
    const p = this.players.get(id);
    if (!p || !this.canTrade(p) || buyProblem(bagTotals(p.bag), item, count, p.bag.slots) !== null) return false;
    p.bag.gold -= ITEMS[item].buyPrice! * count;
    putInBag(p.bag, item, count);
    this.stats.bought += count;
    this.commitInventory(p);
    return true;
  }

  /** 玩家把背包里的 count 个 item 卖给商人，返回是否卖成了。拿在手里的武器不在背包里，要先收起来才能卖。 */
  sell(id: number, item: ItemId, count: number): boolean {
    const p = this.players.get(id);
    if (!p || !this.canTrade(p) || sellProblem(bagTotals(p.bag), item, count) !== null) return false;
    takeFromBag(p.bag, item, count);
    p.bag.gold += ITEMS[item].sellPrice! * count;
    this.stats.sold += count;
    this.commitInventory(p);
    return true;
  }

  /**
   * 活着、离商人够近才能买卖。用的是服务器算出来的位置，客户端说自己在哪不算数。
   * 现在商人周围都是安全区，没有人会倒在那里；判断死活是为了以后挪动商人或者改了安全区也不出错。
   */
  private canTrade(p: Player): boolean {
    return !p.dead && p.lootWrites === 0 && this.merchants.some((m) => Math.hypot(m.x - p.x, m.z - p.z) <= SHOP_RANGE);
  }

  /**
   * 在 (x, z) 的地上放一堆物品，返回它的 id。
   * 过一小会儿才能捡，没人捡的话到时间自己消失。
   */
  spawnDrop(item: ItemId, count: number, x: number, z: number, now: number): number {
    const drop: Drop = {
      kind: 'drop',
      id: this.nextId++,
      x: round2(x),
      z: round2(z),
      item,
      count,
      pickableAt: now + DROP_PICKUP_DELAY_MS,
      expireAt: now + DROP_LIFETIME_MS,
    };
    this.addDrop(drop);
    return drop.id;
  }

  restoreLoot(stack: SavedLootStack): void {
    const { key, ownerId, item, count, x, z, settledAt } = stack;
    this.addDrop({
      kind: 'drop', id: this.nextId++, x, z, item, count,
      pickableAt: settledAt + DROP_PICKUP_DELAY_MS,
      expireAt: settledAt + DROP_LIFETIME_MS,
      pvp: { key, ownerId, publicAt: settledAt + PVP_LOOT_EXCLUSIVE_MS, reserved: false },
    });
  }

  private addDrop(drop: Drop): void {
    if (drop.pvp) this.pvpDrops.add(drop);
    else this.drops.set(drop.id, drop);
    this.dropGrid.add(drop, this.clock);
    this.entities.set(drop.id, drop);
    this.stats.dropped++;
    this.addToView(drop);
  }

  /** 在 (x, z) 放一只怪物，这里也是它的出生位置。返回它的 id。 */
  spawnMonster(x: number, z: number): number {
    const id = this.nextId++;
    const monster: Monster = {
      kind: 'monster',
      id,
      name: MONSTER_NAME,
      x,
      z,
      path: null,
      pathIndex: 0,
      maxHp: MONSTER_MAX_HP,
      hp: MONSTER_MAX_HP,
      moving: false,
      dead: false,
      targetId: 0,
      nextAttackAt: 0,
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
    this.addToView(monster);
    return id;
  }

  /**
   * 在安全区外随机撒 count 只怪物，返回实际生成的数量。
   * 位置由种子决定，同一张地图每次启动怪物都在同样的地方。
   */
  spawnMonsters(count: number, seed: number = this.map.seed): number {
    const rand = mulberry32(seed ^ 0x9e3779b9);
    const size = this.map.size;
    const placed: Point[] = [];
    for (let attempt = 0; attempt < count * 40 && placed.length < count; attempt++) {
      const x = Math.floor(2 + rand() * (size - 4)) + 0.5;
      const z = Math.floor(2 + rand() * (size - 4)) + 0.5;
      if (!isWalkable(this.map, x, z)) continue;
      if (this.villages.some((v) => Math.hypot(x - v.x, z - v.z) < SAFE_ZONE_RADIUS + MONSTER_SAFE_ZONE_MARGIN)) continue;
      if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < MONSTER_SPACING)) continue;
      placed.push({ x, z });
      this.spawnMonster(x, z);
    }
    return placed.length;
  }

  /** 推进一个固定步长（1 / TICK_RATE 秒）。now 是这个 tick 对应的服务器时间。 */
  tick(now: number): void {
    this.clock = now;
    this.tickCount++;
    this.processPathQueue(now);
    this.ai.update(this.monsters, now);
    this.dropGrid.publishDue(now);

    for (const p of this.players.values()) {
      if (p.dead) {
        if (now >= p.respawnAt && p.lootWrites === 0) this.respawn(p, now);
        continue;
      }
      if (p.disconnectedUntil !== null) continue;
      if (p.path) {
        p.moving = stepMover(p, MOVE_SPEED * DT);
        this.afterMove(p);
      }
      if (p.lootWrites === 0 && this.dropCount > 0) this.pickUpNearby(p, now);
      if (p.targetId !== 0) this.playerAttack(p, now);
      if (p.hp < p.maxHp && now - p.lastCombatAt >= REGEN_DELAY_MS && now >= p.nextRegenAt) {
        p.hp++;
        const interval = 1000 / p.stats.regen;
        p.nextRegenAt = Math.max(now - DT * 1000, p.nextRegenAt || now) + interval;
      }
    }

    this.expireDrops(now);
    if (this.tickCount % SNAPSHOT_EVERY_TICKS === 0) this.sendSnapshots(now);
  }

  private processPathQueue(now: number): void {
    for (const result of this.completedPaths) {
      const p = this.players.get(result.id);
      if (!p || p.moveSeq !== result.seq || p.dead || p.disconnectedUntil !== null) continue;
      const next = result.path?.[1];
      if (next && (p.x !== result.from.x || p.z !== result.from.z) && !this.pathfinder.lineOfSight(p.x, p.z, next.x, next.z)) {
        // 原路线已把角色带到墙另一侧。从当前位置重算，保持原命令的等待计时。
        this.retryPath(result);
      } else {
        if (result.path) { setPath(p, result.path); p.moving = p.path !== null; }
        this.moveWait.add(Math.max(0, now - p.requestedAt));
      }
    }
    this.completedPaths = [];
    const queue = this.pathQueue;
    if (queue.length === 0) return;
    this.pathQueue = [];
    let budget = MAX_PATHFINDS_PER_TICK;
    const threaded = this.compute?.hasPaths;
    let capacity = this.compute?.pathCapacity ?? 0;
    let directBudget = MAX_DIRECT_MOVES_PER_TICK;
    const jobs: PathJob[] = [];
    for (const p of queue) {
      // 已经离线的玩家直接丢掉。
      if (this.players.get(p.id) !== p) continue;
      const target = p.pendingTarget;
      if (!target) {
        p.queued = false;
        continue;
      }
      const due = now - p.lastPathAt >= MOVE_MIN_INTERVAL_MS;
      // 同一掉落旁有许多人重复点脚下时，这些停步不占其他人的直线或绕墙额度。
      let direct = threaded && target.x === p.x && target.z === p.z;
      if (threaded && due && !direct && directBudget > 0) {
        directBudget--;
        direct = this.pathfinder.lineOfSight(p.x, p.z, target.x, target.z);
      }
      if (!due || (threaded ? !direct && capacity === 0 : budget === 0)) {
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
      if (result) this.completedPaths.push(...result);
      else for (const job of batch) this.retryPath(job);
    });
  }

  private retryPath(job: PathJob): void {
    const p = this.players.get(job.id);
    if (!p || p.moveSeq !== job.seq || p.queued || p.dead || p.disconnectedUntil !== null) return;
    p.pendingTarget = job.to;
    p.queued = true;
    this.pathQueue.push(p);
  }

  // ---- 战斗 ----

  /**
   * 玩家对目标的一次攻击判定。客户端负责把角色走到目标旁边，
   * 这里只在“目标活着、玩家站定、距离够近、中间没有墙、冷却结束”时结算伤害。
   */
  private playerAttack(p: Player, now: number): void {
    const target = this.attackTarget(p, p.targetId);
    if (!target) {
      this.rejectTarget(p, p.targetId);
      return;
    }
    if (p.path || now < p.nextAttackAt) return;
    // 脱战回家的怪物不受伤害。
    if (target.kind === 'monster' && target.ai === 'return') return;
    if (Math.hypot(target.x - p.x, target.z - p.z) > ATTACK_RANGE) return;
    if (!this.pathfinder.lineOfSight(p.x, p.z, target.x, target.z)) return;
    p.nextAttackAt = now + p.stats.interval;
    this.dealDamage(p, target, p.stats.damage, now);
  }

  private attackTarget(p: Player, targetId: number): Character | undefined {
    const target = this.entities.get(targetId);
    if (!target || target.kind === 'drop' || target.dead) return undefined;
    if (target.kind === 'monster') return target.inWorld ? target : undefined;
    if (!p.faction || !target.faction || p.faction === target.faction) return undefined;
    if (this.inSafeZone(p.x, p.z) || this.inSafeZone(target.x, target.z)) return undefined;
    return target;
  }

  private dealDamage(attacker: Character, target: Character, amount: number, now: number): void {
    if (target.dead) return;
    if (target.kind === 'player') amount = armoredDamage(amount, target.stats.armor);
    target.hp = Math.max(0, target.hp - amount);
    this.stats.hits++;
    if (attacker.kind === 'player') attacker.lastCombatAt = now;
    if (target.kind === 'player') target.lastCombatAt = now;
    if (attacker.kind === 'player' && target.kind === 'player') {
      attacker.lastPvpAt = target.lastPvpAt = now;
      target.lastAttacker = attacker.id;
      target.attackedAt = now;
      this.pinPlayer(target, attacker);
    }

    this.broadcastNear(target.id, { t: 'hit', from: attacker.id, to: target.id, damage: amount });

    if (target.kind === 'monster' && attacker.kind === 'player') this.ai.onDamaged(target, attacker);
    if (target.hp === 0) this.kill(target, attacker, now);
  }

  private kill(e: Character, attacker: Character, now: number): void {
    e.dead = true;
    e.path = null;
    e.moving = false;
    e.targetId = 0;
    if (e.kind === 'player') {
      e.moveSeq++;
      e.pendingTarget = null;
      e.respawnAt = now + PLAYER_RESPAWN_MS;
      e.diedInPvp = attacker.kind === 'player';
      if (e.disconnectedUntil !== null) e.disconnectedUntil = e.respawnAt;
      const hadExpedition = e.expedition.taken !== null;
      if (hadExpedition) this.setExpedition(e, { ...e.expedition, taken: null });
      if (attacker.kind === 'player') this.dropPlayerLoot(e, attacker.characterId, now);
      else if (hadExpedition) this.checkpoint(e);
    } else {
      this.ai.onDeath(e, now);
      this.dropLoot(e, now);
    }
  }

  /**
   * 玩家在出生点满血复活。
   * 用“离开再进入”实现：周围的人和玩家自己都按普通的 leave、enter 处理，不需要专门的传送消息。
   */
  private respawn(p: Player, now: number): void {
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
    this.addToView(p);
  }

  // ---- 掉落和拾取 ----

  /** 怪物死后掉东西：金币必掉，药水和剑看运气。掉落谁都能捡，先到先得。 */
  private dropLoot(m: Monster, now: number): void {
    const gold = GOLD_DROP_MIN + Math.floor(this.lootRandom() * (GOLD_DROP_MAX - GOLD_DROP_MIN + 1));
    // 几样东西落在尸体周围不同的方向上，不会叠在一起。
    const angle = this.lootRandom() * Math.PI * 2;
    this.scatterDrop('gold', gold, m, angle, now);
    if (this.lootRandom() < POTION_DROP_CHANCE) this.scatterDrop('potion', 1, m, angle + Math.PI, now);
    if (this.lootRandom() < SWORD_DROP_CHANCE) this.scatterDrop('sword', 1, m, angle + Math.PI / 2, now);
    const nearFire = this.villages.some(({ faction }) => this.fireSites[faction].some(site => Math.hypot(site.x - m.x, site.z - m.z) <= FIRE_LOOT_RADIUS));
    const roll = this.lootRandom();
    const pool = roll < (nearFire ? FIRE_TREASURE_CHANCE : TREASURE_CHANCE) ? TREASURE_LOOT : roll < FIELD_ITEM_CHANCE ? FIELD_LOOT : null;
    if (pool) this.scatterDrop(pool[Math.floor(this.lootRandom() * pool.length)]!, 1, m, angle - Math.PI / 2, now);
  }

  /** 把物品放在尸体旁边 angle 方向上。那里是墙或者被墙隔开时，就放在尸体的位置。 */
  private scatterDrop(item: ItemId, count: number, m: Monster, angle: number, now: number): void {
    const r = DROP_SCATTER_MIN + this.lootRandom() * (DROP_SCATTER_RADIUS - DROP_SCATTER_MIN);
    let x = m.x + Math.cos(angle) * r;
    let z = m.z + Math.sin(angle) * r;
    if (!isWalkable(this.map, x, z) || !this.pathfinder.lineOfSight(m.x, m.z, x, z)) {
      x = m.x;
      z = m.z;
    }
    this.spawnDrop(item, count, x, z, now);
  }

  private dropPlayerLoot(victim: Player, ownerId: number, now: number): void {
    const stacks: LootStack[] = [];
    const possessions = carriedItems(bagTotals(victim.bag), victim.equipment);
    for (const item of ITEM_IDS) {
      const count = possessions[item] ?? 0;
      if (count === 0) continue;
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
    victim.bag = { gold: 0, slots: [] };
    victim.equipment = {};
    victim.stats = combatStats(victim.equipment);
    this.transferLoot(victim, { kind: 'death', stacks }, now, (id, settledAt) => {
      for (const stack of stacks) this.restoreLoot({ ...stack, key: lootKey(id, stack.item), settledAt });
    });
  }

  private transferLoot(
    p: Player,
    change: LootTransfer,
    now: number,
    onCommit: (id: string, settledAt: number) => void,
  ): void {
    p.lootWrites++;
    const confirm = (id: string, settledAt: number): void => {
      onCommit(id, settledAt);
      p.lootWrites--;
      if (p.lootWrites > 0) return;
      this.sendInventory(p);
      if (EQUIP_SLOTS.some(slot => p.equipment[slot] !== p.publishedEquipment[slot])) {
        p.publishedEquipment = { ...p.equipment };
        p.stats = combatStats(p.equipment);
        this.broadcastNear(p.id, { t: 'equipment', id: p.id, equipment: { ...p.equipment } });
      }
    };
    if (this.persistence) this.persistence.transfer(p.characterId, this.getPlayer(p.id)!, change, confirm);
    else confirm(String(this.nextId), now);
  }

  /**
   * 活着的玩家自动捡起脚边的物品。
   * 这种物品带满了就留在地上；隔着墙也捡不到。
   */
  private pickUpNearby(p: Player, now: number): void {
    const near = this.dropGrid.near(p.x, p.z, PICKUP_RADIUS, p.characterId, this.nearbyDrops);
    let changed = false;
    for (const drop of near) {
      if (now < drop.pickableAt || now >= drop.expireAt || drop.pvp?.reserved) continue;
      const dx = drop.x - p.x, dz = drop.z - p.z;
      if (dx * dx + dz * dz > PICKUP_RADIUS * PICKUP_RADIUS) continue;
      const room = bagRoom(p.bag, drop.item);
      if (room <= 0) continue;
      if (!this.pathfinder.lineOfSight(p.x, p.z, drop.x, drop.z)) continue;
      if (drop.pvp) {
        this.pickUpPvp(p, drop, Math.min(room, drop.count), now);
        // 这次交易的快照也包含刚捡到的普通物品，一起在确认后发送。
        return;
      }
      this.consumeDrop(drop, putInBag(p.bag, drop.item, drop.count));
      this.stats.pickedUp++;
      changed = true;
    }
    if (changed) this.commitInventory(p);
  }

  private pickUpPvp(p: Player, drop: Drop, count: number, now: number): void {
    const pvp = drop.pvp!;
    pvp.reserved = true;
    putInBag(p.bag, drop.item, count);
    this.transferLoot(p, { kind: 'pickup', key: pvp.key, before: drop.count, count }, now, () => {
      pvp.reserved = false;
      this.stats.pickedUp++;
      if (!this.pvpDrops.has(drop)) return;
      this.consumeDrop(drop, count);
    });
  }

  private consumeDrop(drop: Drop, count: number): void {
    drop.count -= count;
    if (drop.count === 0) this.removeDrop(drop);
    else {
      this.removeFromView(drop, false);
      this.addToView(drop);
    }
  }

  private expireDrops(now: number): void {
    for (const drop of this.drops.values()) {
      if (drop.expireAt > now) break;
      this.removeDrop(drop);
    }
    for (const drop of this.pvpDrops) {
      if (drop.expireAt <= now) this.removeDrop(drop);
    }
  }

  /** 物品从地上消失（被捡走或过期），看得到它的玩家收到 leave。 */
  private removeDrop(drop: Drop): void {
    this.removeFromView(drop, false);
    this.drops.delete(drop.id);
    this.pvpDrops.delete(drop);
    this.dropGrid.remove(drop);
    this.entities.delete(drop.id);
  }

  private sendInventory(p: Player): void {
    if (p.lootWrites > 0) return;
    p.conn.send({ t: 'inv', gold: p.bag.gold, slots: cloneSlots(p.bag.slots), equipment: { ...p.equipment }, ...(p.diedInPvp ? { lostInPvp: true } : {}) });
  }

  private commitInventory(p: Player): void {
    this.transferLoot(p, { kind: 'inventory' }, this.clock, () => {});
  }

  // ---- 视野 ----

  /** 把消息发给能看到实体 id 的所有玩家（它自己是玩家的话也包括在内）。 */
  private broadcastNear(id: number, msg: ServerMsg): void {
    const cell = this.aoi.cellOf(id);
    if (cell === undefined) return;
    const player = this.players.get(id);
    if (player) {
      if (msg.t !== 'hit' || this.knowsPlayer(player, msg.from)) player.conn.send(msg);
      for (const observer of player.observers) {
        if (msg.t !== 'hit' || this.knowsPlayer(observer, msg.from)) observer.conn.send(msg);
      }
      return;
    }
    for (const c of this.aoi.neighbors(cell)) {
      for (const otherId of this.aoi.idsIn(c)) {
        const observer = this.players.get(otherId);
        if (!observer || !this.knowsPlayer(observer, id)) continue;
        if (msg.t === 'hit' && !this.knowsPlayer(observer, msg.from)) continue;
        observer.conn.send(msg);
      }
    }
  }

  private knowsPlayer(p: Player, id: number): boolean {
    return p.id === id || !this.players.has(id) || p.visiblePlayers.has(id);
  }

  private near(p: Player, other: Player): boolean {
    const cell = this.aoi.cellOf(p.id), target = this.aoi.cellOf(other.id);
    return cell !== undefined && target !== undefined && this.aoi.neighbors(cell).includes(target);
  }

  private changeView(p: Player, e: Entity, enter: boolean): boolean {
    if (e.kind === 'player' && p !== e) {
      if (enter) {
        if (p.visiblePlayers.size >= MAX_VISIBLE_PLAYERS || p.visiblePlayers.has(e.id)) return false;
        p.visiblePlayers.add(e.id);
        e.observers.add(p);
      } else {
        if (!p.visiblePlayers.delete(e.id)) return false;
        e.observers.delete(p);
      }
    }
    if (e.kind !== 'drop') p.viewRevision++;
    return true;
  }

  private pinPlayer(p: Player, other: Player): void {
    if (p === other || p.visiblePlayers.has(other.id) || !this.near(p, other)) return;
    if (p.visiblePlayers.size >= MAX_VISIBLE_PLAYERS) {
      let farthest = 0, distance = -1;
      for (const id of p.visiblePlayers) {
        if (id === p.targetId || id === p.lastAttacker) continue;
        const a = this.players.get(id)!;
        const d = (a.x - p.x) ** 2 + (a.z - p.z) ** 2;
        if (d > distance) { distance = d; farthest = id; }
      }
      if (farthest) {
        this.changeView(p, this.players.get(farthest)!, false);
        p.conn.send({ t: 'leave', ids: [farthest] });
      }
    }
    if (this.changeView(p, other, true)) p.conn.send({ t: 'enter', entities: [info(other)] });
  }

  private playersNear(m: Monster): readonly Player[] {
    const out = this.nearby;
    out.length = 0;
    const cell = this.aoi.cellOf(m.id);
    if (cell === undefined) return out;
    for (const c of this.aoi.neighbors(cell)) {
      for (const id of this.aoi.idsIn(c)) {
        const p = this.players.get(id);
        if (p && !p.dead) out.push(p);
      }
    }
    return out;
  }

  /** 把实体放进 AOI：周围的玩家收到它的 enter；它自己是玩家的话，收到视野内所有实体（包括自己）。 */
  private addToView(e: Entity): void {
    const cell = this.aoi.add(e.id, e.x, e.z);
    const selfEnter: ServerMsg = { t: 'enter', entities: [info(e)] };
    const visible: EntityInfo[] = [];
    for (const c of this.aoi.neighbors(cell)) {
      for (const otherId of this.aoi.idsIn(c)) {
        const other = this.entities.get(otherId) as Entity;
        if (e.kind === 'player' && this.changeView(e, other, true)) visible.push(info(other));
        if (other !== e && other.kind === 'player' && this.changeView(other, e, true)) other.conn.send(selfEnter);
      }
    }
    if (e.kind === 'player') e.conn.send({ t: 'enter', entities: visible });
  }

  /**
   * 把实体移出 AOI：周围的玩家收到它的 leave。
   * notifySelf 为 true 时（复活前），它自己也收到 leave，忘掉原来视野里的所有实体。
   */
  private removeFromView(e: Entity, notifySelf: boolean): void {
    const cell = this.aoi.remove(e.id);
    if (cell === undefined) return;
    const msg: ServerMsg = { t: 'leave', ids: [e.id] };
    if (e.kind === 'player') {
      for (const observer of e.observers) {
        this.changeView(observer, e, false);
        observer.conn.send(msg);
      }
      const seen = notifySelf ? [...e.visiblePlayers] : [];
      for (const id of e.visiblePlayers) this.players.get(id)?.observers.delete(e);
      if (notifySelf) for (const c of this.aoi.neighbors(cell)) {
        for (const id of this.aoi.idsIn(c)) if (!this.players.has(id)) seen.push(id);
      }
      e.visiblePlayers.clear();
      e.viewRevision++;
      e.lastFrame = 0;
      if (seen.length) e.conn.send({ t: 'leave', ids: seen });
      return;
    }
    for (const c of this.aoi.neighbors(cell)) {
      for (const otherId of this.aoi.idsIn(c)) {
        const other = this.entities.get(otherId)!;
        if (other.kind === 'player' && this.changeView(other, e, false)) other.conn.send(msg);
      }
    }
  }

  /** 实体移动之后更新 AOI，跨格时通知视野的变化。 */
  private afterMove(e: Character): void {
    const change = this.aoi.move(e.id, e.x, e.z);
    if (change) {
      if (e.kind === 'player') e.viewRevision++;
      this.onCellChange(e, change);
    }
  }

  /** 实体跨格后，和新进入、离开视野的实体互相通知。 */
  private onCellChange(e: Character, change: CellChange): void {
    if (change.entered.length > 0) {
      const selfEnter: ServerMsg = { t: 'enter', entities: [info(e)] };
      const entered: EntityInfo[] = [];
      for (const c of change.entered) {
        for (const otherId of this.aoi.idsIn(c)) {
          const other = this.entities.get(otherId);
          if (!other || other === e) continue;
          if (e.kind === 'player' && this.changeView(e, other, true)) entered.push(info(other));
          if (other.kind === 'player' && this.changeView(other, e, true)) other.conn.send(selfEnter);
        }
      }
      if (e.kind === 'player' && entered.length > 0) e.conn.send({ t: 'enter', entities: entered });
    }
    if (change.left.length > 0) {
      const selfLeave: ServerMsg = { t: 'leave', ids: [e.id] };
      const left: number[] = [];
      for (const c of change.left) {
        for (const otherId of this.aoi.idsIn(c)) {
          const other = this.entities.get(otherId);
          if (!other || other === e) continue;
          if (e.kind === 'player' && this.changeView(e, other, false)) left.push(otherId);
          if (other.kind === 'player' && this.changeView(other, e, false)) other.conn.send(selfLeave);
        }
      }
      if (e.kind === 'player' && left.length > 0) e.conn.send({ t: 'leave', ids: left });
    }
  }

  private sendSnapshots(now: number): void {
    if (!this.players.size) return;
    const lane = this.compute?.sync;
    if (lane?.status === 'busy') {
      this.syncStats.busyFrames++;
      if (this.syncPending) this.syncStats.coalescedFrames++;
      this.syncPending = true;
      return;
    }
    const actors: SyncActor[] = [];
    for (const p of this.players.values()) {
      const actor: SyncActor = { snap: snapshot(p), cell: this.aoi.cellOf(p.id)!, player: true };
      if (p.disconnectedUntil === null) actor.viewer = {
        revision: p.viewRevision, base: p.conn.sendSnapshot && now < p.nextKeyframe ? p.lastFrame : 0,
        stable: p.lastFrame !== 0 && p.sentViewRevision === p.viewRevision,
        target: p.targetId, attacker: now - p.attackedAt < REGEN_DELAY_MS ? p.lastAttacker : 0,
      };
      actors.push(actor);
    }
    for (const m of this.monsters) if (m.inWorld) actors.push({ snap: snapshot(m), cell: this.aoi.cellOf(m.id)!, player: false });
    this.frameSeq = (this.frameSeq + 1) >>> 0 || 1;
    const input = { seq: this.frameSeq, time: now, cols: this.aoi.cols, actors };
    if (lane?.status === 'idle') {
      lane.run(input, batch => {
        if (batch) this.deliverSnapshots(batch);
        if (this.syncPending) {
          // 线程刚错过同步时刻就发最新状态；只记一次需求，过时的世界无需排队或复制。
          this.syncPending = false;
          this.sendSnapshots(this.clock);
        }
      });
    } else this.deliverSnapshots(this.snapshotPlanner.build(input));
  }

  private deliverSnapshots(batch: SyncBatch): void {
    const current = new Map<number, SnapEntity>(), monsters = new Map<number, SnapEntity[]>();
    const read = (e: Character) => {
      let s = current.get(e.id);
      if (!s) { s = snapshot(e); current.set(e.id, s); }
      return s;
    };
    for (const r of batch.recipients) {
      const p = this.players.get(r.id);
      if (!p || p.disconnectedUntil !== null) continue;
      const selected = batch.ids.subarray(r.first, r.first + r.count);
      let bytes = batch.bytes.subarray(r.offset, r.offset + r.length);
      // 线程计算期间可能复活、跨格或顶号。修复这一个连接，禁止旧帧复活已离场的实体。
      const excludesPin = (id: number) => !r.keep && p.visiblePlayers.has(id) && !selected.includes(id);
      const stale = r.revision !== p.viewRevision || excludesPin(p.targetId) ||
        (this.clock - p.attackedAt < REGEN_DELAY_MS && excludesPin(p.lastAttacker)) || selected.some(id => {
        if (p.visiblePlayers.has(id)) return false;
        const other = this.players.get(id);
        return !other || other.enteredWorldAt > batch.time || !this.near(p, other);
      });
      if (stale) {
        const cell = this.aoi.cellOf(p.id)!;
        let nearby = monsters.get(cell);
        if (!nearby) {
          const cells = this.aoi.neighbors(cell);
          nearby = this.monsters.filter(m => m.inWorld && cells.includes(this.aoi.cellOf(m.id)!)).map(read);
          monsters.set(cell, nearby);
        }
        const entities = [read(p), ...nearby];
        for (const id of p.visiblePlayers) entities.push(read(this.players.get(id)!));
        bytes = encodeSnapshot({ seq: batch.seq, base: 0, time: this.clock, entities });
        this.syncStats.repairedFrames++;
      } else if (!r.keep) {
        const next = new Set(selected), entered: EntityInfo[] = [], left: number[] = [];
        for (const id of p.visiblePlayers) if (!next.has(id)) {
          this.changeView(p, this.players.get(id)!, false);
          left.push(id);
        }
        for (const id of selected) if (!p.visiblePlayers.has(id)) {
          const other = this.players.get(id)!;
          this.changeView(p, other, true);
          entered.push(info(other));
        }
        if (left.length) p.conn.send({ t: 'leave', ids: left });
        if (entered.length) p.conn.send({ t: 'enter', entities: entered });
      }
      this.syncStats.peakOthers = Math.max(this.syncStats.peakOthers, p.visiblePlayers.size);
      if (p.conn.sendSnapshot) {
        if (!p.conn.sendSnapshot(bytes)) { p.lastFrame = 0; continue; }
      } else {
        const frame = decodeSnapshot(bytes)!;
        p.conn.send({ t: 'snap', time: frame.time, entities: frame.entities });
      }
      p.lastFrame = stale ? 0 : batch.seq;
      p.sentViewRevision = p.viewRevision;
      if (batch.time >= p.nextKeyframe) {
        const offset = (p.id * 97) % SNAPSHOT_KEYFRAME_MS;
        p.nextKeyframe = (Math.floor((batch.time - offset) / SNAPSHOT_KEYFRAME_MS) + 1) * SNAPSHOT_KEYFRAME_MS + offset;
      }
    }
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
}

/**
 * 怪物眼里的地图：安全区里的格子也当作障碍。
 * 这样怪物的任何路线（追击、脱战回家）都不会穿过安全区，不需要在 AI 里到处单独判断。
 */
function withSafeZonesBlocked(map: GameMap, villages: readonly Village[]): GameMap {
  const size = map.size;
  const blocked = map.blocked.slice();
  const reach = Math.ceil(SAFE_ZONE_RADIUS) + 1;
  for (const { x, z } of villages) {
    for (let cz = Math.max(0, z - reach); cz <= Math.min(size - 1, z + reach); cz++) {
      for (let cx = Math.max(0, x - reach); cx <= Math.min(size - 1, x + reach); cx++) {
        if (villageAt(villages, cx, cz)) blocked[cz * size + cx] = 1;
      }
    }
  }
  return { ...map, blocked };
}

function stateOf(e: Character): EntityState {
  return e.dead ? STATE_DEAD : e.moving ? STATE_MOVING : STATE_IDLE;
}

function snapshot(e: Character): SnapEntity {
  return [e.id, round2(e.x), round2(e.z), stateOf(e), e.hp];
}

function info(e: Entity): EntityInfo {
  if (e.kind === 'drop') {
    return { id: e.id, kind: 'drop', x: e.x, z: e.z, item: e.item, count: e.count,
      ...(e.pvp ? { publicAt: e.pvp.publicAt } : {}) };
  }
  const out: CharacterInfo = {
    id: e.id,
    kind: e.kind,
    name: e.name,
    x: round2(e.x),
    z: round2(e.z),
    state: stateOf(e),
    hp: e.hp,
    maxHp: e.maxHp,
  };
  if (e.kind === 'player') {
    if (Object.keys(e.publishedEquipment).length) out.equipment = { ...e.publishedEquipment };
    if (e.faction) out.faction = e.faction;
    if (e.appearance) out.appearance = e.appearance;
    if (e.dead) out.respawnAt = e.respawnAt;
  }
  return out;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
