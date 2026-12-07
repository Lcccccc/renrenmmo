/** 只在本机由管理员运行。数据库连接取自指定环境，不向公网开放管理接口。 */
import { parseArgs } from 'node:util';
import { isValidUsername, normalizeUsername } from '@mmo/shared';
import { createPool } from '../src/db';
import { loadConfig } from '../src/config';
import { errorText } from '../src/errors';

const { values, positionals } = parseArgs({
  options: { reason: { type: 'string' } },
  allowPositionals: true,
});
const [action, rawName] = positionals;
const name = rawName && normalizeUsername(rawName);
if (!['status', 'disable', 'enable'].includes(action) || !name || !isValidUsername(name) || positionals.length !== 2 ||
    (action === 'disable' && (!values.reason?.trim() || values.reason.length > 200)) ||
    (action !== 'disable' && values.reason !== undefined)) {
  console.error('用法：accounts.ts status|enable 账号名，或 accounts.ts disable 账号名 --reason 原因（最多 200 字）。');
  process.exit(2);
}

const db = createPool(loadConfig().databaseUrl);
try {
  const schema = await db.query<{ schema: string }>('SELECT current_schema() AS schema');
  let changed = 0;
  if (action === 'disable') {
    const result = await db.query(
      `UPDATE accounts SET disabled_at = now(), disabled_reason = $2, auth_version = auth_version + 1
       WHERE lower(username) = lower($1) AND disabled_at IS NULL RETURNING id`,
      [name, values.reason!.trim()],
    );
    changed = result.rowCount ?? 0;
  } else if (action === 'enable') {
    const result = await db.query(
      `UPDATE accounts SET disabled_at = NULL, disabled_reason = NULL, auth_version = auth_version + 1
       WHERE lower(username) = lower($1) AND disabled_at IS NOT NULL RETURNING id`,
      [name],
    );
    changed = result.rowCount ?? 0;
  }
  const result = await db.query<{ username: string; disabled_at: Date | null; disabled_reason: string | null }>(
    'SELECT username, disabled_at, disabled_reason FROM accounts WHERE lower(username) = lower($1)', [name],
  );
  const account = result.rows[0];
  if (!account) {
    console.error('找不到账号 ' + name + '（schema ' + schema.rows[0].schema + '）。');
    process.exitCode = 1;
  } else {
    console.log(JSON.stringify({ schema: schema.rows[0].schema, username: account.username,
      disabled: account.disabled_at !== null, disabledAt: account.disabled_at, reason: account.disabled_reason,
      changed: Boolean(changed) }));
  }
} catch (err) {
  console.error('账号状态操作失败：' + errorText(err));
  process.exitCode = 1;
} finally {
  await db.end();
}
