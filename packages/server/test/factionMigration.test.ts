import { readdir, readFile } from 'node:fs/promises';
import { Client, Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { CharacterStore } from '../src/characters';
import { migrate } from '../src/db';

const connectionString = process.env.MMO_TEST_DATABASE_URL;
const migrations = new URL('../migrations/', import.meta.url);

// 常规单测无需数据库。指定测试库时，用事务内创建的 schema 和会话临时表验证真实 SQL。
describe.runIf(connectionString)('阵营存档的 PostgreSQL 回退兼容', () => {
  it('迁移老角色，双向读取跨阵营模型，旧服建角后可再次升级', async () => {
    const db = new Client({ connectionString });
    await db.connect();
    try {
      await db.query('BEGIN');
      await db.query('CREATE SCHEMA mmo_faction_rollback_test');
      await db.query('SET LOCAL search_path TO mmo_faction_rollback_test');
      const files = (await readdir(migrations)).filter(file => file.endsWith('.sql')).sort();
      for (const file of files.filter(file => file < '007')) {
        await db.query(await readFile(new URL(file, migrations), 'utf8'));
      }
      await db.query(`WITH a AS (
        INSERT INTO accounts (username, password_hash) SELECT '旅人' || n, '测试' FROM generate_series(1, 5) AS n
        RETURNING id, username
      ) INSERT INTO characters (account_id, name) SELECT id, username FROM a ORDER BY id`);

      // 上一版只写 appearance，重复确认由 WHERE 条件拦住。
      const chooseLegacy = (id: number, faction: 'male' | 'female') => db.query(
        `UPDATE characters SET appearance = $2::jsonb, x = $3, z = 128.5, hp = NULL, updated_at = now()
         WHERE id = $1 AND appearance IS NULL`,
        [id, { faction, body: 'superhero', hair: 'long' }, faction === 'male' ? 128.5 : 239.5],
      );
      await chooseLegacy(1, 'female');
      await db.query("UPDATE characters SET hp = 72, items = $1, expedition = $2 WHERE id = 1",
        [{ gold: 41 }, { banked: 8, routes: 4, taken: 1 }]);
      await db.query(await readFile(new URL('007_village_factions.sql', migrations), 'utf8'));

      const store = new CharacterStore(db);
      // 007/008 阶段使用当时版本的建角 SQL，019 才引入职业列。
      const choosePrevious = (id: number, profile: { faction: string; appearance: unknown }, spawn: { x: number; z: number }) => db.query(
        `UPDATE characters SET faction=$2,appearance=$3::jsonb,x=$4,z=$5,hp=NULL
         WHERE id=$1 AND faction IS NULL AND appearance IS NULL`,
        [id, profile.faction, JSON.stringify(profile.appearance), spawn.x, spawn.z]);
      const stone = { faction: 'stonewatch', appearance: { model: 'female', body: 'superhero', hair: 'buns' } } as const;
      const tide = { faction: 'tidebound', appearance: { model: 'male', body: 'superhero', hair: 'long' } } as const;
      await choosePrevious(2, stone, { x: 128.5, z: 128.5 });
      await db.query(await readFile(new URL('008_legacy_character_profiles.sql', migrations), 'utf8'));
      await choosePrevious(3, tide, { x: 239.5, z: 128.5 });
      expect((await chooseLegacy(2, 'female')).rowCount).toBe(0);
      expect((await chooseLegacy(4, 'male')).rowCount).toBe(1);
      await choosePrevious(4, tide, { x: 239.5, z: 128.5 });
      for (const file of files.filter(file => file >= '009')) await db.query(await readFile(new URL(file, migrations), 'utf8'));

      const result = await db.query('SELECT appearance FROM characters ORDER BY id');
      expect(result.rows.map(row => row.appearance)).toEqual([
        { faction: 'female', model: 'female', body: 'superhero', hair: 'long' },
        { ...stone.appearance, faction: 'male' },
        { ...tide.appearance, faction: 'female' },
        { faction: 'male', model: 'male', body: 'superhero', hair: 'long' },
        null,
      ]);
      expect(await store.load(1)).toMatchObject({
        profile: { faction: 'tidebound', appearance: { model: 'female' } }, x: 239.5, hp: 72,
        items: { gold: 41 }, expedition: {}, xp: 0,
        quests: {
          storyChapter: 0, storyCount: 0,
          contractRevisions: [0, 0, 0, 0, 0],
          contractLevels: [1, 1, 1, 1, 1],
          active: [],
        },
      });
      expect((await store.load(2))?.profile).toEqual({ ...stone, classId: 'adventurer' });
      expect((await store.load(3))?.profile).toEqual({ ...tide, classId: 'adventurer' });
      expect(await store.load(4)).toMatchObject({ x: 128.5, profile: { faction: 'stonewatch', appearance: { model: 'male' } } });
      expect(await store.load(5)).toBeNull();
    } finally {
      try { await db.query('ROLLBACK'); } finally { await db.end(); }
    }
  });

  it('后续迁移失败时，前一份迁移的数据、表结构和版本记录一起回滚', async () => {
    const pool = new Pool({ connectionString, max: 1 });
    try {
      // 临时对象仅在本测试的连接可见。已有同名函数会使 008 在 007 完成之后失败。
      await pool.query('CREATE TEMP TABLE schema_migrations (name text PRIMARY KEY)');
      await pool.query('SET search_path TO pg_temp');
      await pool.query('CREATE TEMP TABLE characters (appearance jsonb)');
      const appearance = { faction: 'male', body: 'superhero', hair: 'long' };
      await pool.query('INSERT INTO characters VALUES ($1)', [appearance]);
      const done = (await readdir(migrations)).filter(file => file.endsWith('.sql') && file < '007').sort();
      await pool.query('INSERT INTO schema_migrations SELECT unnest($1::text[])', [done]);
      await pool.query("CREATE FUNCTION pg_temp.sync_legacy_character_profile() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END;'");

      await expect(migrate(pool)).rejects.toThrow('008_legacy_character_profiles.sql');
      expect((await pool.query('SELECT * FROM characters')).rows).toEqual([{ appearance }]);
      expect((await pool.query('SELECT name FROM schema_migrations ORDER BY name')).rows.map(row => row.name)).toEqual(done);
    } finally {
      await pool.end();
    }
  });
});
