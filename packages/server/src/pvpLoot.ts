import { isItemId, readBag, readEquipment, sanitizeXp } from '@mmo/shared';
import type { ItemId } from '@mmo/shared';
import type { CharacterState, Queryable } from './characters';

export interface LootStack {
  ownerId: number;
  item: ItemId;
  count: number;
  x: number;
  z: number;
  /** 省略时使用普通 PvP 掉落窗口；首领私有奖励用更长的存活时间。 */
  exclusiveMs?: number;
  lifetimeMs?: number;
}

export interface SavedLootStack extends LootStack {
  key: string;
  settledAt: number;
  publicAt?: number;
  expiresAt?: number;
}

export type LootTransfer =
  | { kind: 'inventory' }
  | { kind: 'death'; stacks: readonly LootStack[] }
  | { kind: 'pickup'; key: string; before: number; count: number };

interface TransferResult {
  id: string;
  settledAt: number;
}

export function lootKey(transferId: string, item: ItemId): string {
  return `${transferId}:${item}`;
}

/** 一条 SQL 同时记录幂等标识、角色存档和掉落增减。网络中断后用同一个标识重试。 */
export async function writeLootTransfer(
  db: Queryable,
  id: string,
  characterId: number,
  state: CharacterState,
  transfer: LootTransfer,
): Promise<TransferResult> {
  const pickup = transfer.kind === 'pickup' ? transfer : null;
  const stacks = transfer.kind === 'death'
    ? transfer.stacks.map((stack) => ({
        ...stack, id: lootKey(id, stack.item), owner_id: stack.ownerId,
        exclusive_ms: stack.exclusiveMs, lifetime_ms: stack.lifetimeMs,
      }))
    : [];
  const result = await db.query(
    `WITH reserved AS MATERIALIZED (
       SELECT id FROM pvp_drops WHERE id = $8::text AND count = $9::int FOR UPDATE
     ), applied AS (
       INSERT INTO pvp_loot_transfers (id, character_id)
       SELECT $1::uuid, $2::int WHERE $8 IS NULL OR EXISTS (SELECT 1 FROM reserved)
       ON CONFLICT (id) DO NOTHING RETURNING settled_at
     ), saved AS (
       UPDATE characters SET x = $3, z = $4, hp = $5, items = $6::jsonb, weapon = $7,
         expedition = $12::jsonb, bag_slots = $13::jsonb, equipment = $14::jsonb,
         xp = $15, quests = $16::jsonb, updated_at = now()
       WHERE id = $2 AND EXISTS (SELECT 1 FROM applied)
       RETURNING id
     ), created AS (
       INSERT INTO pvp_drops (id, owner_id, item, count, x, z, settled_at, public_at, expires_at)
       SELECT d.id, d.owner_id, d.item, d.count, d.x, d.z, applied.settled_at,
         applied.settled_at + make_interval(secs => COALESCE(d.exclusive_ms, 30000) / 1000.0),
         applied.settled_at + make_interval(secs => COALESCE(d.lifetime_ms, 60000) / 1000.0)
       FROM jsonb_to_recordset($11::jsonb) AS d(id text, owner_id int, item text, count int, x real, z real, exclusive_ms float8, lifetime_ms float8)
       CROSS JOIN applied CROSS JOIN saved
     ), picked AS (
       UPDATE pvp_drops SET count = $10::int WHERE id IN (SELECT id FROM reserved) AND EXISTS (SELECT 1 FROM saved)
     )
     SELECT extract(epoch FROM settled_at)::float8 * 1000 AS settled_at FROM applied
     UNION ALL
     SELECT extract(epoch FROM settled_at)::float8 * 1000 FROM pvp_loot_transfers WHERE id = $1`,
    [
      id, characterId, state.x, state.z, state.hp, JSON.stringify(state.items), state.weapon,
      pickup?.key ?? null, pickup?.before ?? null, pickup ? pickup.before - pickup.count : null,
      JSON.stringify(stacks), JSON.stringify(state.expedition ?? {}),
      JSON.stringify(state.slots ?? readBag(state.items).slots), JSON.stringify(readEquipment(state.equipment, state.weapon)),
      sanitizeXp(state.xp), JSON.stringify(state.quests ?? {}),
    ],
  );
  const settledAt = result.rows[0]?.settled_at;
  if (typeof settledAt !== 'number') throw new Error('战利品交易尚未确认');
  return { id, settledAt };
}

export async function loadLootStacks(db: Queryable, now: number): Promise<SavedLootStack[]> {
  const result = await db.query(
    `SELECT id, owner_id, item, count, x, z,
       extract(epoch FROM settled_at)::float8 * 1000 AS settled_at,
       extract(epoch FROM public_at)::float8 * 1000 AS public_at,
       extract(epoch FROM expires_at)::float8 * 1000 AS expires_at
     FROM pvp_drops WHERE count > 0 AND expires_at > to_timestamp($1 / 1000.0)
     ORDER BY settled_at, id`,
    [now],
  );
  const stacks: SavedLootStack[] = [];
  for (const { id, owner_id, item, count, x, z, settled_at, public_at, expires_at } of result.rows) {
    if (isItemId(item) && typeof id === 'string' && typeof owner_id === 'number' &&
      typeof count === 'number' && typeof x === 'number' && typeof z === 'number' && typeof settled_at === 'number' &&
      typeof public_at === 'number' && typeof expires_at === 'number') {
      stacks.push({ key: id, ownerId: owner_id, item, count, x, z, settledAt: settled_at, publicAt: public_at, expiresAt: expires_at });
    }
  }
  return stacks;
}
