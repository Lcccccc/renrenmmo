import { isItemId, readAffixes } from '@mmo/shared';
import type { Queryable } from './characters';
import { dragonDropKey } from './dragonChallenge';
import type { DragonBattle, DragonCycle, DragonReward } from './dragonChallenge';

/** 世界已由其他写入者推进时，不能把依赖本地抽奖结果的角色快照写回去。 */
export class DragonConflictError extends Error {
  constructor() { super('巨龙场次或领奖凭据与存档冲突'); }
}

export async function loadDragonCycle(db: Queryable, key: string): Promise<DragonCycle> {
  await db.query('INSERT INTO world_dragons(world_key) VALUES ($1) ON CONFLICT DO NOTHING', [key]);
  const { rows: [row] } = await db.query(`SELECT defeats, COALESCE(extract(epoch FROM defeated_at)::float8 * 1000, 0) AS until
    FROM world_dragons WHERE world_key = $1`, [key]);
  if (typeof row?.defeats !== 'number' || typeof row.until !== 'number') throw new Error('巨龙轮次存档无效');
  return { defeats: row.defeats, defeatedAt: row.until || null };
}

export async function loadDragonRewards(db: Queryable): Promise<DragonReward[]> {
  const { rows } = await db.query(`SELECT world_key, encounter, character_id, xp, gold, sigils, embers, items, story,
      equipment, equipment_affixes
    FROM dragon_rewards WHERE claimed_by IS NULL ORDER BY world_key, encounter, character_id`, []);
  return rows.map(({ world_key, encounter, character_id, xp, gold, sigils, embers, items, story,
    equipment, equipment_affixes }) => {
    if (typeof world_key !== 'string' || typeof encounter !== 'number' || typeof character_id !== 'number' ||
      typeof xp !== 'number' || typeof gold !== 'number' || typeof sigils !== 'number' ||
      typeof embers !== 'number' || typeof story !== 'boolean' ||
      !Array.isArray(items) || !Array.isArray(equipment_affixes) ||
      !(equipment === null || isItemId(equipment))) throw new Error('巨龙奖励存档无效');
    const materials = items.map((entry: unknown) => {
      const { item, count } = (entry ?? {}) as { item?: unknown; count?: unknown };
      if (!isItemId(item) || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1) {
        throw new Error('巨龙奖励存档无效');
      }
      return { item, count };
    });
    return { worldKey: world_key, encounter, characterId: character_id, xp, gold, sigils, embers,
      items: materials, story, equipment,
      equipmentAffixes: equipment ? readAffixes(equipment_affixes, equipment) : [] };
  });
}

/** 同一条语句提交击败次数、全部凭据和装备掉落；回执丢失后沿用原场次。 */
export async function writeDragonBattle(db: Queryable, id: string, battle: DragonBattle): Promise<number | null> {
  const drop = battle.drop;
  if (!drop) throw new Error('巨龙装备掉落尚未确定');
  const { rows } = await db.query(`WITH advanced AS (
      UPDATE world_dragons SET defeats = $2, last_battle_id = $3,
        defeated_at = to_timestamp($5::float8 / 1000)
      WHERE world_key = $1 AND defeats = $2::int - 1 RETURNING 1
    ), stamped AS MATERIALIZED (
      SELECT clock_timestamp() AS settled_at FROM advanced
    ), rewards AS (
      INSERT INTO dragon_rewards(world_key, encounter, character_id, xp, gold, sigils, embers, items, story,
        equipment, equipment_affixes)
      SELECT $1, $2, r."characterId", r.xp, r.gold, r.sigils, r.embers, r.items, r.story, r.equipment,
        r."equipmentAffixes" FROM stamped,
        jsonb_to_recordset($4::jsonb) AS r("characterId" int, xp int, gold int, sigils int, embers int,
          items jsonb, story boolean, equipment text, "equipmentAffixes" jsonb)
    ), created AS (
      INSERT INTO pvp_drops(id, owner_id, item, count, x, z, affixes, settled_at, public_at, expires_at, party)
      SELECT d.id, d.owner_id, d.item, d.count, d.x, d.z, d.affixes, stamped.settled_at,
        stamped.settled_at + make_interval(secs => d.exclusive_ms / 1000.0),
        stamped.settled_at + make_interval(secs => d.lifetime_ms / 1000.0), d.party
      FROM stamped CROSS JOIN jsonb_to_record($6::jsonb) AS d(
        id text, owner_id int, item text, count int, x real, z real, affixes jsonb,
        exclusive_ms float8, lifetime_ms float8, party jsonb)
      RETURNING settled_at
    )
    SELECT extract(epoch FROM settled_at)::float8 * 1000 AS settled_at FROM created`,
    [battle.worldKey, battle.encounter, id,
      JSON.stringify(battle.rewards.map(reward => ({
        ...reward, equipment: reward.equipment ?? null, equipmentAffixes: reward.equipmentAffixes ?? [],
      }))),
      battle.defeatedAt,
      JSON.stringify({ ...drop, id: dragonDropKey(battle), owner_id: drop.ownerId,
        affixes: drop.affixes ?? null, exclusive_ms: drop.exclusiveMs ?? 0,
        lifetime_ms: drop.lifetimeMs, party: drop.party ?? null })]);
  if (rows.length) {
    const settledAt = rows[0]?.settled_at;
    if (typeof settledAt !== 'number') throw new Error('巨龙装备落库时间无效');
    return settledAt;
  }
  // 上一请求可能刚释放行锁，新语句才能看见它提交的凭据。
  const { rows: [prior] } = await db.query(`SELECT extract(epoch FROM d.settled_at)::float8 * 1000 AS settled_at
    FROM world_dragons w LEFT JOIN pvp_drops d ON d.id = $4
    WHERE w.world_key = $1 AND w.defeats = $2 AND w.last_battle_id = $3`,
    [battle.worldKey, battle.encounter, id, dragonDropKey(battle)]);
  if (!prior) throw new DragonConflictError();
  if (prior.settled_at !== null && typeof prior.settled_at !== 'number') throw new Error('巨龙装备落库时间无效');
  return prior.settled_at as number | null;
}
