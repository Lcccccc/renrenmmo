import { readdir, readFile } from 'node:fs/promises';
import { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import { defaultAppearance } from '@mmo/shared';
import { CharacterStore } from '../src/characters';
const connectionString = process.env.MMO_TEST_DATABASE_URL;
const migrations = new URL('../migrations/', import.meta.url);

describe.runIf(connectionString)('职业迁移与真实 PostgreSQL 存档', () => {
  it('旧号保留装备与进度，新号一次选职；法力同时覆盖普通和背包事务存档', async () => {
    const db = new Client({ connectionString }); await db.connect();
    try {
      await db.query('BEGIN');
      await db.query('CREATE SCHEMA mmo_mage_migration_test');
      await db.query('SET LOCAL search_path TO mmo_mage_migration_test');
      const files = (await readdir(migrations)).filter(f => f.endsWith('.sql')).sort();
      for (const file of files.filter(f => f < '019')) await db.query(await readFile(new URL(file, migrations), 'utf8'));
      await db.query(`WITH a AS (INSERT INTO accounts(username,password_hash) VALUES ('迁移旧号','测试'),('新法师','测试') RETURNING id,username)
        INSERT INTO characters(account_id,name) SELECT id,username FROM a ORDER BY id`);
      await db.query(`UPDATE characters SET faction='stonewatch',appearance=$1,x=80,z=80,hp=90,xp=200,items='{"gold":25}',equipment='{"mainHand":"sword"}' WHERE id=1`, [JSON.stringify(defaultAppearance('male'))]);
      await db.query(await readFile(new URL('019_mage_class.sql', migrations), 'utf8'));
      // 当前 CharacterStore 读取仓库与符文列，先把后续迁移也应用到此隔离 schema。
      for (const file of files.filter(f => f >= '020')) await db.query(await readFile(new URL(file, migrations), 'utf8'));
      const store = new CharacterStore(db);
      expect(await store.load(1)).toMatchObject({ mana: 0, hp: 90, xp: 200, items: { gold: 25 }, equipment: { mainHand: 'sword' }, profile: { classId: 'adventurer' } });
      const profile = { faction: 'stonewatch' as const, appearance: defaultAppearance('female'), classId: 'mage' as const };
      await store.chooseCharacter(2, profile, { x: 80, z: 80 });
      await store.chooseCharacter(2, { ...profile, classId: 'adventurer' }, { x: 90, z: 90 });
      expect(await store.load(2)).toMatchObject({ mana: 100, x: 80, profile: { classId: 'mage' } });
      store.markVitals(2, { x: 81, z: 82, hp: 99, mana: 37 }); await store.flush();
      expect(await store.load(2)).toMatchObject({ mana: 37, x: 81 });
      const saved = { x: 81, z: 82, hp: 99, mana: 22, items: { gold: 8 }, weapon: null, quests: { ...(await store.load(2))!.quests!, mageInitiationClaimed: true } };
      store.markDirty(2, saved); await store.flush();
      expect(await store.load(2)).toMatchObject({ mana: 22, items: { gold: 8 }, quests: { mageInitiationClaimed: true } });
      let committed = false;
      store.queueLoot(2, { ...saved, mana: 62, items: { gold: 8, apprentice_pistol: 1 } }, { kind: 'inventory' }, () => { committed = true; });
      await store.flush();
      expect(committed).toBe(true);
      expect(await store.load(2)).toMatchObject({ mana: 62, items: { gold: 8, apprentice_pistol: 1 }, quests: { mageInitiationClaimed: true } });
    } finally { try { await db.query('ROLLBACK'); } finally { await db.end(); } }
  });
});
