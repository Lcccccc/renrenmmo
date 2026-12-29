import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import { totalXpForLevel, type TalentState } from '@mmo/shared';
import { CharacterStore } from '../src/characters';
import { writeLootTransfer } from '../src/pvpLoot';

const connectionString = process.env.MMO_TEST_DATABASE_URL;

describe.runIf(connectionString)('PostgreSQL 天赋存档', () => {
  it('037 迁移给旧角色补默认天赋，并拒绝路线、点数和职业重塑冲突', async () => {
    const db = new Client({ connectionString });
    await db.connect();
    try {
      await db.query('BEGIN');
      await db.query('CREATE SCHEMA talent_migration_test');
      await db.query('SET LOCAL search_path TO talent_migration_test');
      await db.query(`CREATE TABLE characters(id int PRIMARY KEY, xp integer NOT NULL, class_id text NOT NULL,
        profession_pending boolean NOT NULL);
        INSERT INTO characters VALUES (1,4100,'archer',false), (2,95700,'mage',true)`);
      await db.query(await readFile(new URL('../migrations/039_talents.sql', import.meta.url), 'utf8'));
      await db.query(await readFile(new URL('../migrations/040_talent_routes.sql', import.meta.url), 'utf8'));
      const old = await db.query('SELECT * FROM characters ORDER BY id');
      expect(old.rows[0]).toMatchObject({ talent_spec: null, talent_investment: {}, talent_revision: 0 });
      for (const assignment of [
        "talent_spec='invalid'", "talent_spec='fire', talent_revision=1",
        "talent_investment='{\"x\":1}'", "talent_revision=1024",
        "talent_investment='[]'::jsonb",
      ]) {
        await db.query('SAVEPOINT attempt');
        await expect(db.query('UPDATE characters SET ' + assignment + ' WHERE id=1'))
          .rejects.toMatchObject({ code: '23514' });
        await db.query('ROLLBACK TO SAVEPOINT attempt');
      }
      // 待重塑角色不能提前写天赋；已选路线后必须同时有足够点数。
      await db.query("UPDATE characters SET xp=4100, class_id='adventurer' WHERE id=1");
      await db.query("UPDATE characters SET talent_spec='protection', talent_investment='{\"prot_battle_shout\":1}', talent_revision=30 WHERE id=1");
      await db.query("UPDATE characters SET talent_spec='vanguard', talent_investment='{\"vanguard_charge\":1}', talent_revision=31 WHERE id=1");
      await db.query('SAVEPOINT pending');
      await expect(db.query("UPDATE characters SET profession_pending=true WHERE id=2"))
        .rejects.toMatchObject({ code: '23514' });
      await db.query('ROLLBACK TO SAVEPOINT pending');
    } finally {
      await db.query('ROLLBACK');
      await db.end();
    }
  });

  it('丢失回执后幂等重试，普通存档不覆盖天赋，同一版本两次并发仅一笔成功', async () => {
    const db = new Client({ connectionString }), reader = new Client({ connectionString });
    const name = '天赋验证' + randomUUID().replaceAll('-', '');
    let account: number | undefined;
    try {
      await Promise.all([db.connect(), reader.connect()]);
      const created = await db.query(`WITH a AS (INSERT INTO accounts(username,password_hash) VALUES ($1,$2) RETURNING id)
        INSERT INTO characters(account_id,name,x,z,class_id) SELECT id,$1,70,70,'adventurer' FROM a RETURNING id,account_id`,
        [name, randomUUID()]);
      const id: number = created.rows[0].id;
      account = created.rows[0].account_id;
      const state = { x: 70, z: 70, hp: 63, mana: 60.75, weapon: null, items: {}, xp: totalXpForLevel(30) };
      const change = { kind: 'talents', classId: 'adventurer', revision: 0,
        spec: 'protection', investment: { prot_battle_shout: 1 } } as const;
      let lose = true;
      const store = new CharacterStore({ async query(sql, params) {
        const result = await db.query(sql, params);
        if (lose) { lose = false; throw new Error('确认丢失'); }
        return result;
      } });
      const other = new CharacterStore(reader);
      expect((await other.load(id))?.talents).toEqual({ spec: null, investment: {}, revision: 0 });
      let confirms = 0;
      store.queueLoot(id, state, change, (_id, _at, conflict) => { expect(conflict).toBeUndefined(); confirms++; });
      await expect(store.flush()).rejects.toThrow('确认丢失');
      expect(confirms).toBe(0);
      const saved: TalentState = { spec: 'protection', investment: { prot_battle_shout: 1 }, revision: 1 };
      expect(await other.load(id)).toMatchObject({ talents: saved, xp: state.xp, hp: 63, mana: 60.75 });
      await store.flush();
      expect(confirms).toBe(1);
      store.markDirty(id, state);
      expect((await store.load(id))?.talents).toEqual(saved);
      await store.flush();
      store.markVitals(id, { x: 71, z: 71, hp: 77, mana: 198.625 });
      await store.flush();
      expect(await other.load(id)).toMatchObject({ talents: saved, mana: 198.625 });

      const investments: Record<string, number>[] = [{ prot_battle_shout: 2 }, { prot_iron_body: 1 }];
      const results = await Promise.all([db, reader].map((c, index) =>
        writeLootTransfer(c, randomUUID(), id, state, { ...change, revision: 1, investment: investments[index] })));
      const applied = results.findIndex(result => !result.conflict);
      expect(results.filter(r => !r.conflict)).toHaveLength(1);
      const actual: TalentState = { spec: 'protection', investment: investments[applied], revision: 2 };
      expect(results[1 - applied].conflict).toEqual(actual);
      await writeLootTransfer(db, randomUUID(), id, state, { kind: 'inventory' });
      expect((await other.load(id))?.talents).toEqual(actual);
    } finally {
      try {
        if (account !== undefined) await db.query('DELETE FROM accounts WHERE id=$1 AND username=$2', [account, name]);
      } finally { await Promise.allSettled([db.end(), reader.end()]); }
    }
  });
});