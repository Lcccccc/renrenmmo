import { ANCIENT_DRAGON, isItemId } from '@mmo/shared';
import type { Queryable } from './characters';
import type { DragonBattle, DragonCycle, DragonReward } from './dragonChallenge';

/** 世界已由其他写入者推进时，不能把依赖本地抽奖结果的角色快照写回去。 */
export class DragonConflictError extends Error {
  constructor() { super('巨龙场次或领奖凭据与存档冲突'); }
}

export async function loadDragonCycle(db: Queryable, key: string): Promise<DragonCycle> {
  await db.query('INSERT INTO world_dragons(world_key) VALUES ($1) ON CONFLICT DO NOTHING', [key]);
  const { rows: [row] } = await db.query(`SELECT defeats, COALESCE(extract(epoch FROM ready_at)::float8 * 1000, 0) AS until
    FROM world_dragons WHERE world_key = $1`, [key]);
  if (typeof row?.defeats !== 'number' || typeof row.until !== 'number') throw new Error('巨龙轮次存档无效');
  return { defeats: row.defeats, readyAt: row.until };
}

export async function loadDragonRewards(db: Queryable): Promise<DragonReward[]> {
  const { rows } = await db.query(`SELECT world_key, encounter, character_id, xp, gold, sigils, embers, story, equipment
    FROM dragon_rewards WHERE claimed_by IS NULL ORDER BY world_key, encounter, character_id`, []);
  return rows.map(({ world_key, encounter, character_id, xp, gold, sigils, embers, story, equipment }) => {
    if (typeof world_key !== 'string' || typeof encounter !== 'number' || typeof character_id !== 'number' ||
      typeof xp !== 'number' || typeof gold !== 'number' || typeof sigils !== 'number' ||
      typeof embers !== 'number' || typeof story !== 'boolean' ||
      !(equipment === null || isItemId(equipment))) throw new Error('巨龙奖励存档无效');
    return { worldKey: world_key, encounter, characterId: character_id, xp, gold, sigils, embers, story, equipment };
  });
}

/** 同一条语句提交击败次数和全部凭据。确认包丢失后，重试读取首次提交的复活时间。 */
export async function writeDragonBattle(db: Queryable, id: string, battle: DragonBattle): Promise<number> {
  const { rows } = await db.query(`WITH advanced AS (
      UPDATE world_dragons SET defeats = $2, last_battle_id = $3,
        ready_at = clock_timestamp() + make_interval(secs => $4::float8 / 1000)
      WHERE world_key = $1 AND defeats = $2::int - 1 RETURNING ready_at
    ), rewards AS (
      INSERT INTO dragon_rewards(world_key, encounter, character_id, xp, gold, sigils, embers, story, equipment)
      SELECT $1, $2, r."characterId", r.xp, r.gold, r.sigils, r.embers, r.story, r.equipment FROM advanced,
        jsonb_to_recordset($5::jsonb) AS r("characterId" int, xp int, gold int, sigils int, embers int, story boolean, equipment text)
    )
    SELECT extract(epoch FROM ready_at)::float8 * 1000 AS until FROM advanced`,
    [battle.worldKey, battle.encounter, id, ANCIENT_DRAGON.respawnMs, JSON.stringify(battle.rewards)]);
  if (typeof rows[0]?.until === 'number') return rows[0].until;
  // 上一请求可能刚释放行锁，新语句才能看见它提交的凭据和原始截止时间。
  const { rows: [prior] } = await db.query(`SELECT extract(epoch FROM ready_at)::float8 * 1000 AS until
    FROM world_dragons WHERE world_key = $1 AND defeats = $2 AND last_battle_id = $3`, [battle.worldKey, battle.encounter, id]);
  if (typeof prior?.until !== 'number') throw new DragonConflictError();
  return prior.until;
}
