import { isItemId, readAffixes } from '@mmo/shared';
import type { Queryable } from './characters';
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

/** 同一条语句提交击败次数、实际击败时间和全部凭据。确认包丢失后，重试沿用原场次。 */
export async function writeDragonBattle(db: Queryable, id: string, battle: DragonBattle): Promise<void> {
  const { rows } = await db.query(`WITH advanced AS (
      UPDATE world_dragons SET defeats = $2, last_battle_id = $3,
        defeated_at = to_timestamp($5::float8 / 1000)
      WHERE world_key = $1 AND defeats = $2::int - 1 RETURNING 1
    ), rewards AS (
      INSERT INTO dragon_rewards(world_key, encounter, character_id, xp, gold, sigils, embers, items, story,
        equipment, equipment_affixes)
      SELECT $1, $2, r."characterId", r.xp, r.gold, r.sigils, r.embers, r.items, r.story, r.equipment,
        r."equipmentAffixes" FROM advanced,
        jsonb_to_recordset($4::jsonb) AS r("characterId" int, xp int, gold int, sigils int, embers int,
          items jsonb, story boolean, equipment text, "equipmentAffixes" jsonb)
    )
    SELECT 1 AS done FROM advanced`,
    [battle.worldKey, battle.encounter, id,
      JSON.stringify(battle.rewards.map(reward => ({
        ...reward, equipment: reward.equipment ?? null, equipmentAffixes: reward.equipmentAffixes ?? [],
      }))),
      battle.defeatedAt]);
  if (rows.length) return;
  // 上一请求可能刚释放行锁，新语句才能看见它提交的凭据。
  const { rows: [prior] } = await db.query(`SELECT 1 AS done
    FROM world_dragons WHERE world_key = $1 AND defeats = $2 AND last_battle_id = $3`, [battle.worldKey, battle.encounter, id]);
  if (!prior) throw new DragonConflictError();
}
