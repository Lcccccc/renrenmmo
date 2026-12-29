/** 只在本机由管理员运行。查看或解除某个账号的反脚本锁定，不向公网开放管理接口。 */
import { parseArgs } from 'node:util';
import { isValidUsername, normalizeUsername } from '@mmo/shared';
import { createPool } from '../src/db';
import { loadConfig } from '../src/config';
import { errorText } from '../src/errors';
import { connectRedis, KEY_PREFIX } from '../src/redis';
import type { StoredAccount } from '../src/antiCheat';

const { positionals } = parseArgs({ allowPositionals: true });
const [action, rawAccount] = positionals;
const numeric = rawAccount !== undefined && /^\d+$/.test(rawAccount);
const name = rawAccount && !numeric ? normalizeUsername(rawAccount) : undefined;
if (!['status', 'unlock'].includes(action ?? '') || !rawAccount || positionals.length !== 2 ||
    (!numeric && (!name || !isValidUsername(name))) || (numeric && Number(rawAccount) <= 0)) {
  console.error('用法：antiCheat.ts status|unlock 账号名或账号ID。');
  process.exit(2);
}

const config = loadConfig();
const db = createPool(config.databaseUrl);
let redis: Awaited<ReturnType<typeof connectRedis>> | undefined;
try {
  const schema = await db.query<{ schema: string }>('SELECT current_schema() AS schema');
  const found = await db.query<{ id: number; username: string }>(
    numeric ? 'SELECT id, username FROM accounts WHERE id = $1' : 'SELECT id, username FROM accounts WHERE lower(username) = lower($1)',
    [numeric ? Number(rawAccount) : name],
  );
  const account = found.rows[0];
  if (!account) {
    console.error(`找不到账号 ${rawAccount}（schema ${schema.rows[0]!.schema}）。`);
    process.exitCode = 1;
  } else {
    redis = await connectRedis(config.redisUrl);
    const key = `${KEY_PREFIX}anticheat:${account.id}`;
    if (action === 'unlock') {
      const cleared = await redis.del(key);
      console.log(JSON.stringify({
        schema: schema.rows[0]!.schema, accountId: account.id, username: account.username, cleared: cleared > 0,
        note: '在线服务端会在该账号下次入场时重新同步（最多约 5 秒后生效）。',
      }));
    } else {
      const raw = await redis.get(key);
      let record: StoredAccount | null = null;
      let corrupt = false;
      if (raw) {
        try {
          record = JSON.parse(raw) as StoredAccount;
        } catch {
          corrupt = true;
        }
      }
      const now = Date.now();
      const lockedUntil = record && Number.isFinite(record.lockedUntilEpoch) ? record.lockedUntilEpoch : 0;
      const remaining = Math.max(0, lockedUntil - now);
      console.log(JSON.stringify({
        schema: schema.rows[0]!.schema, accountId: account.id, username: account.username,
        record: record !== null, corrupt, locked: remaining > 0,
        lockRemainingMinutes: Math.ceil(remaining / 60_000),
        lockedUntil: lockedUntil > 0 ? new Date(lockedUntil).toISOString() : null,
        strikes: record && Number.isFinite(record.strikes) ? record.strikes : 0,
        lastStrikeAt: record && record.lastStrikeEpoch > 0 ? new Date(record.lastStrikeEpoch).toISOString() : null,
      }));
    }
  }
} catch (err) {
  console.error('反脚本记录操作失败：' + errorText(err));
  process.exitCode = 1;
} finally {
  await Promise.allSettled([db.end(), redis?.close()]);
}