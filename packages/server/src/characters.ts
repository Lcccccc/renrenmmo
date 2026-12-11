import { isCharacterClass, maxMana, readMana } from '@mmo/shared';
import { copyBag } from '@mmo/shared';
import type { VillageAssets } from '@mmo/shared';
import { writeRelicChange } from './relicStore';
import type { RelicChange } from './relicStore';
import { randomUUID } from 'node:crypto';
import { bagTotals, cloneSlots, isFaction, levelForXp, normalizeUsername, readAffixMap, readBag, readEquipment, readAppearance, readExpedition, readQuestState, readRunePouch, sanitizeInventory, sanitizeXp, WAREHOUSE_BASE_SIZE, WAREHOUSE_MAX_SIZE } from '@mmo/shared';
import type { AffixMap, Appearance, CharacterProfile, BagSlots, Equipment, ExpeditionProgress, Inventory, ItemId, Point, QuestState, RunePouch } from '@mmo/shared';
import { ChestConflictError, writeLootTransfer } from './pvpLoot';
import type { LootTransfer } from './pvpLoot';
import { dragonDropKey } from './dragonChallenge';
import type { DragonBattle } from './dragonChallenge';
import { writeDragonBattle } from './dragonStore';

/** 角色要存档的状态：位置、血量、背包和手里的武器。hp 为 0 表示下线时是死亡状态。 */
export interface CharacterState {
  mana?: number;
  x: number;
  z: number;
  hp: number;
  assets?: VillageAssets;
  items: Inventory;
  /** 手里拿的武器，空手是 null。 */
  weapon: ItemId | null;
  slots?: BagSlots;
  equipment?: Equipment;
  /** 装备位的随机词条，与 equipment 平行保存。 */
  equipmentAffixes?: AffixMap;
  /** 符文袋；和背包一样随物品事务一起落库。 */
  runes?: RunePouch;
  expedition?: ExpeditionProgress;
  xp?: number;
  quests?: QuestState;
}
export type Vitals = Pick<CharacterState, 'x' | 'z' | 'hp' | 'mana'>;

/** 从库里读出来的存档。hp 为 null 表示这个角色还没存过血量。 */
export interface SavedCharacter {
  mana?: number;
  x: number;
  z: number;
  hp: number | null;
  assets?: VillageAssets;
  items: Inventory;
  weapon: ItemId | null;
  slots?: BagSlots;
  equipment?: Equipment;
  equipmentAffixes?: AffixMap;
  runes?: RunePouch;
  profile?: CharacterProfile;
  expedition?: ExpeditionProgress;
  xp?: number;
  quests?: QuestState;
}

/**
 * 根据存档决定进入世界时的位置和血量。没有给出的项由世界决定（随机出生点、满血）。
 * - 没有存档：都不给。
 * - 存档是死亡状态（0 血）：都不给，相当于在出生点满血复活。
 * - 存的位置不可走（比如换了地图种子）：只保留血量。
 *
 * 背包和手里的武器不在这里处理：不管是哪种情况，存档里的物品都原样带进世界。
 */
export function spawnFromSave(
  saved: SavedCharacter | null,
  walkable: (x: number, z: number) => boolean,
): { spawn?: { x: number; z: number }; hp?: number } {
  if (!saved) return {};
  if (saved.hp !== null && saved.hp <= 0) return {};
  return {
    spawn: walkable(saved.x, saved.z) ? { x: saved.x, z: saved.z } : undefined,
    hp: saved.hp ?? undefined,
  };
}

/** CharacterStore 用到的数据库接口。pg 的 Pool 满足它，测试里可以换成假的。 */
export interface Queryable {
  query(text: string, params: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

interface QueuedLoot {
  id: string;
  characterId: number;
  state: CharacterState;
  transfer: LootTransfer;
  confirm: (id: string, settledAt: number) => void;
}

interface QueuedBattle {
  id: string;
  battle: DragonBattle;
  confirm: (settledAt: number | null) => void;
}

function copyState(state: CharacterState): CharacterState {
  const copy = { ...state, items: { ...state.items } };
  if (state.assets) copy.assets = { ...state.assets, bank: copyBag(state.assets.bank) };
  if (state.slots) copy.slots = cloneSlots(state.slots);
  if (state.equipment) copy.equipment = { ...state.equipment };
  if (state.equipmentAffixes) copy.equipmentAffixes = { ...state.equipmentAffixes };
  if (state.runes) copy.runes = { ...state.runes };
  if (state.expedition) copy.expedition = { ...state.expedition };
  copy.xp = sanitizeXp(state.xp);
  copy.quests = readQuestState(state.quests, levelForXp(copy.xp));
  return copy;
}

/**
 * 角色存档（位置、血量、背包和手里的武器）的读取和延迟写回。
 *
 * 游戏循环不能等数据库，所以变化先用 markDirty 记在内存里，再由 flush 批量写进库。
 * 写失败时数据留在内存里，下一次 flush 再试。
 */
export class CharacterStore {
  onChestConflict: ((characterId: number, worldKey: string, objectId: string) => void) | undefined;
  /** 还没开始写的最新状态。 */
  private dirty = new Map<number, CharacterState>();
  /** 正在写的那一批。 */
  private flushing: Map<number, CharacterState> | null = null;
  private flushPromise: Promise<void> | null = null;
  /** 成功完成的写入批次数，load 用它判断读到的数据是否可能过时。 */
  private flushCount = 0;
  private readonly lootQueue: (QueuedLoot | QueuedBattle | { id: string; relic: RelicChange; confirm: () => void })[] = [];
  private readonly latestLootSave = new Map<number, QueuedLoot>();
  private vitals = new Map<number, Vitals>();
  private flushingVitals?: Map<number, Vitals>;
  /** 造型变化很少，仍走同一条延迟写回链，游戏消息处理不等待数据库。 */
  private appearances = new Map<number, Appearance>();
  private flushingAppearances?: Map<number, Appearance>;

  constructor(private readonly db: Queryable) {}

  /** 和登录使用同一个账号唯一索引，由数据库决定哪些名字属于同一个角色。 */
  async findChatCharacterId(name: string): Promise<number | undefined> {
    const { rows } = await this.db.query(
      `SELECT c.id FROM accounts a JOIN characters c ON c.account_id = a.id
       WHERE lower(a.username) = lower($1)`, [normalizeUsername(name)],
    );
    const id = rows[0]?.id;
    return typeof id === 'number' ? id : undefined;
  }

  /** 待保存的角色和整场首领结算。 */
  get pendingCount(): number {
    const ids = new Set<number>();
    for (const states of [this.dirty, this.flushing, this.latestLootSave, this.vitals, this.flushingVitals,
      this.appearances, this.flushingAppearances]) {
      if (states) for (const id of states.keys()) ids.add(id);
    }
    return ids.size + (this.lootQueue.some(action => 'battle' in action || 'relic' in action) ? 1 : 0);
  }

  get pendingLootCount(): number {
    return this.lootQueue.length;
  }

  markDirty(characterId: number, state: CharacterState): void {
    this.vitals.delete(characterId);
    this.dirty.set(characterId, copyState(state));
  }

  markVitals(characterId: number, state: Vitals): void {
    const full = this.dirty.get(characterId);
    if (full) Object.assign(full, state);
    else this.vitals.set(characterId, { ...state });
  }

  markAppearance(characterId: number, appearance: Appearance): void {
    this.appearances.set(characterId, { ...appearance });
  }

  queueLoot(characterId: number, state: CharacterState, transfer: LootTransfer, confirm: QueuedLoot['confirm']): void {
    const action = { id: randomUUID(), characterId, state: copyState(state), transfer, confirm };
    this.dirty.delete(characterId);
    this.vitals.delete(characterId);
    this.lootQueue.push(action);
    this.latestLootSave.set(characterId, action);
  }

  queueRelic(relic: RelicChange, confirm: () => void): void {
    this.lootQueue.push({ id: randomUUID(), relic, confirm });
  }

  queueDragonBattle(battle: DragonBattle, confirm: QueuedBattle['confirm']): void {
    this.lootQueue.push({ id: randomUUID(), battle, confirm });
  }

  /** 已过期的掉落可以清理，仍在等待数据库确认的拾取和交易凭据必须留给重试。 */
  async pruneExpiredLoot(now: number): Promise<void> {
    const pendingIds = this.lootQueue.map(({ id }) => id);
    const pendingDrops = this.lootQueue.flatMap(action =>
      'transfer' in action && action.transfer.kind === 'pickup' ? [action.transfer.key]
        : 'battle' in action ? [dragonDropKey(action.battle)] : []);
    await this.db.query(
      `WITH expired AS (
         DELETE FROM pvp_drops
         WHERE expires_at <= to_timestamp($1 / 1000.0) AND id <> ALL($2::text[])
       )
       DELETE FROM pvp_loot_transfers
       WHERE settled_at <= to_timestamp($1 / 1000.0) AND id <> ALL($3::uuid[])`,
      [now, pendingDrops, pendingIds],
    );
  }

  /** 两处同时确认也只有第一处能写入，出生位置与造型一起生效。 */
  async chooseCharacter(characterId: number, { faction, appearance, classId = 'adventurer' }: CharacterProfile, spawn: Point): Promise<void> {
    await this.db.query(
      `UPDATE characters SET faction = $2, appearance = $3::jsonb, x = $4, z = $5, hp = NULL, class_id = $6, mana = $7, updated_at = now()
       WHERE id = $1 AND faction IS NULL AND appearance IS NULL`,
      [characterId, faction, JSON.stringify(appearance), spawn.x, spawn.z, classId, maxMana(classId, 1)],
    );
  }

  /**
   * 读角色上次保存的状态。还没进过游戏时返回 null，角色不存在时返回 undefined。
   * 内存里有还没写进库的状态时以它为准。
   */
  async load(characterId: number): Promise<SavedCharacter | null | undefined> {
    for (;;) {
      const flushCount = this.flushCount;
      const res = await this.db.query('SELECT x, z, hp, mana, class_id, items, weapon, faction, appearance, expedition, bag_slots, equipment, equipment_affixes, runes, xp, quests, warehouse_slots, warehouse_gold, warehouse_size, merit, lifetime_merit FROM characters WHERE id = $1', [characterId]);
      const row = res.rows.at(0);
      const storedAppearance = readAppearance(row?.appearance);
      const pendingAppearance = this.appearances.get(characterId) ?? this.flushingAppearances?.get(characterId);
      const appearance = pendingAppearance ?? storedAppearance;
      const classId = isCharacterClass(row?.class_id) ? row.class_id : 'adventurer';
      const profile = appearance && isFaction(row?.faction) ? { faction: row.faction, appearance, classId } : undefined;
      if (row?.appearance != null && !profile) throw new Error('角色阵营或造型存档无效');
      const pending = this.dirty.get(characterId) ?? this.latestLootSave.get(characterId)?.state ?? this.flushing?.get(characterId);
      const moving = this.vitals.get(characterId) ?? (!pending ? this.flushingVitals?.get(characterId) : undefined);
      if (pending) return { ...copyState(pending), ...moving, ...(profile ? { profile } : {}) };
      // 查询期间有一批写入刚完成，这次读到的可能是写入之前的值，重读一次。
      if (flushCount !== this.flushCount) continue;
      if (!row) return undefined;
      if (typeof row.x !== 'number' || typeof row.z !== 'number') return null;
      const counts = sanitizeInventory(row.items);
      const legacy = !Array.isArray(row.bag_slots);
      if (legacy) {
        // 旧存档中的药水和剑各有独立上限，损坏的数据仍按当时的上限恢复。
        if (counts.potion) counts.potion = Math.min(counts.potion, 20);
        if (counts.sword) counts.sword = Math.min(counts.sword, 5);
      }
      const bag = readBag(counts, row.bag_slots);
      const equipment = readEquipment(row.equipment, row.weapon);
      const equipmentAffixes = readAffixMap(row.equipment_affixes, equipment);
      const xp = sanitizeXp(row.xp);
      const warehouseSize = Number.isSafeInteger(row.warehouse_size)
        ? Math.max(WAREHOUSE_BASE_SIZE, Math.min(WAREHOUSE_MAX_SIZE, Number(row.warehouse_size)))
        : WAREHOUSE_BASE_SIZE;
      return {
        x: moving?.x ?? row.x,
        z: moving?.z ?? row.z,
        mana: readMana(moving?.mana ?? row.mana, classId, levelForXp(xp)),
        hp: moving?.hp ?? (typeof row.hp === 'number' ? row.hp : null),
        // 库里存的是 JSON，这里只留下认识的物品和合法的数量。
        items: bagTotals(bag),
        ...(row.warehouse_slots !== undefined && { assets: { bank: readBag({ gold: row.warehouse_gold }, row.warehouse_slots, warehouseSize),
          merit: Number(row.merit), earned: Number(row.lifetime_merit) } }),
        // 物品表里已经没有这种武器（或者它不再是武器）时，当作空手。
        weapon: equipment.mainHand ?? null,
        ...(!legacy ? { slots: bag.slots } : {}),
        ...(row.equipment ? { equipment } : {}),
        ...(Object.keys(equipmentAffixes).length ? { equipmentAffixes } : {}),
        ...(Object.keys(readRunePouch(row.runes)).length ? { runes: readRunePouch(row.runes) } : {}),
        ...(profile ? { profile, expedition: readExpedition(row.expedition) } : {}),
        xp,
        quests: readQuestState(row.quests, levelForXp(xp)),
      };
    }
  }

  /** 把记下的状态写进库。同一时间只有一批在写；写失败时抛出错误，数据保留到下次。 */
  async flush(): Promise<void> {
    while (this.flushPromise) await this.flushPromise.catch(() => {});
    if (this.dirty.size === 0 && this.lootQueue.length === 0 && this.vitals.size === 0 && this.appearances.size === 0) return;
    this.flushPromise = this.writePending();
    try {
      await this.flushPromise;
    } finally {
      this.flushPromise = null;
    }
  }

  private async writePending(): Promise<void> {
    // 后到的普通快照可能已经包含交易结果，所以必须先落实这些交易再写快照。
    for (let action = this.lootQueue[0]; action; action = this.lootQueue[0]) {
      if ('relic' in action) {
        await writeRelicChange(this.db, action.id, action.relic);
        this.lootQueue.shift();
        action.confirm();
        continue;
      }
      if ('battle' in action) {
        const settledAt = await writeDragonBattle(this.db, action.id, action.battle);
        this.lootQueue.shift();
        action.confirm(settledAt);
        continue;
      }
      const { id, characterId, state, transfer, confirm } = action;
      let result;
      try {
        result = await writeLootTransfer(this.db, id, characterId, state, transfer);
      } catch (error) {
        if (!(error instanceof ChestConflictError) || transfer.kind !== 'chest') throw error;
        // 这些快照依赖尚未提交的钥匙消耗，不能把失败的操作经普通保存写回。
        for (let i = this.lootQueue.length - 1; i >= 0; i--) {
          const queued = this.lootQueue[i];
          if ('characterId' in queued && queued.characterId === characterId) this.lootQueue.splice(i, 1);
        }
        this.latestLootSave.delete(characterId); this.dirty.delete(characterId); this.vitals.delete(characterId);
        this.flushCount++;
        this.onChestConflict?.(characterId, transfer.worldKey, transfer.objectId);
        continue;
      }
      this.lootQueue.shift();
      if (this.latestLootSave.get(characterId) === action) this.latestLootSave.delete(characterId);
      this.flushCount++;
      confirm(result.id, result.settledAt);
    }
    if (this.dirty.size > 0) await this.writeBatch();
    // 写整批存档期间可能又有角色交易入队，后来的生命值也要排在它们之后。
    if (this.lootQueue.length) return;
    if (this.vitals.size > 0) await this.writeVitals();
    if (this.appearances.size > 0) await this.writeAppearances();
  }

  private async writeAppearances(): Promise<void> {
    const batch = this.appearances;
    this.appearances = new Map();
    this.flushingAppearances = batch;
    try {
      await this.db.query(
        `UPDATE characters AS c SET appearance = v.appearance::jsonb, updated_at = now()
         FROM unnest($1::int[], $2::text[]) AS v(id, appearance) WHERE c.id = v.id`,
        [[...batch.keys()], [...batch.values()].map((appearance) => JSON.stringify(appearance))],
      );
      this.flushCount++;
    } catch (err) {
      for (const [id, appearance] of batch) if (!this.appearances.has(id)) this.appearances.set(id, appearance);
      throw err;
    } finally {
      this.flushingAppearances = undefined;
    }
  }

  private async writeVitals(): Promise<void> {
    const batch = this.vitals;
    this.vitals = new Map();
    this.flushingVitals = batch;
    const rows = [...batch.values()];
    try {
      await this.db.query(`UPDATE characters c SET x = v.x, z = v.z, hp = v.hp, mana = v.mana, updated_at = now()
        FROM unnest($1::int[], $2::real[], $3::real[], $4::int[], $5::int[]) v(id,x,z,hp,mana) WHERE c.id = v.id`,
        [[...batch.keys()], rows.map(v => v.x), rows.map(v => v.z), rows.map(v => v.hp), rows.map(v => v.mana ?? 0)]);
      this.flushCount++;
    } catch (err) {
      for (const [id, state] of batch) {
        if (!this.vitals.has(id) && !this.dirty.has(id) && !this.latestLootSave.has(id)) this.vitals.set(id, state);
      }
      throw err;
    } finally {
      this.flushingVitals = undefined;
    }
  }

  private async writeBatch(): Promise<void> {
    const batch = this.dirty;
    this.dirty = new Map();
    this.flushing = batch;
    const ids: number[] = [];
    const xs: number[] = [];
    const zs: number[] = [];
    const hps: number[] = [];
    // 背包按 JSON 文本传，到库里再转成 jsonb。
    const items: string[] = [];
    const weapons: (string | null)[] = [];
    const expeditions: string[] = [];
    const bags: string[] = [];
    const equipment: string[] = [];
    const equipmentAffixes: string[] = [];
    const runes: string[] = [];
    const xps: number[] = [];
    const quests: string[] = [];
    for (const [id, state] of batch) {
      ids.push(id);
      xs.push(state.x);
      zs.push(state.z);
      hps.push(state.hp);
      items.push(JSON.stringify(state.items));
      weapons.push(state.weapon);
      bags.push(JSON.stringify(state.slots ?? readBag(state.items).slots));
      const gear = readEquipment(state.equipment, state.weapon);
      equipment.push(JSON.stringify(gear));
      equipmentAffixes.push(JSON.stringify(readAffixMap(state.equipmentAffixes, gear)));
      runes.push(JSON.stringify(readRunePouch(state.runes)));
      expeditions.push(JSON.stringify(state.expedition ?? {}));
      xps.push(sanitizeXp(state.xp));
      quests.push(JSON.stringify(readQuestState(state.quests, levelForXp(sanitizeXp(state.xp)))));
    }
    try {
      await this.db.query(
        `UPDATE characters AS c
         SET x = v.x, z = v.z, hp = v.hp, items = v.items::jsonb, weapon = v.weapon,
             expedition = v.expedition::jsonb, bag_slots = v.bag::jsonb, equipment = v.gear::jsonb,
             equipment_affixes = v.affixes::jsonb, mana = v.mana, runes = v.runes::jsonb,
             xp = v.xp, quests = v.quests::jsonb, updated_at = now()
         FROM unnest($1::int[], $2::real[], $3::real[], $4::int[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::int[], $11::text[], $12::text[], $13::int[], $14::text[])
           AS v(id, x, z, hp, items, weapon, expedition, bag, gear, xp, quests, affixes, mana, runes)
         WHERE c.id = v.id`,
        [ids, xs, zs, hps, items, weapons, expeditions, bags, equipment, xps, quests, equipmentAffixes, [...batch.values()].map(v => v.mana ?? 0), runes],
      );
      this.flushCount++;
    } catch (err) {
      // 放回去等下次再写；这期间有更新的状态就以更新的为准。
      for (const [id, state] of batch) {
        if (!this.dirty.has(id) && !this.latestLootSave.has(id)) this.dirty.set(id, state);
      }
      throw err;
    } finally {
      this.flushing = null;
    }
  }
}
