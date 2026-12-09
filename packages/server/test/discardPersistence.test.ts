import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { expect, it } from 'vitest';
import { CharacterStore } from '../src/characters';
import type { CharacterState } from '../src/characters';
import { loadLootStacks, lootKey, writeLootTransfer } from '../src/pvpLoot';

it.runIf(process.env.MMO_TEST_DATABASE_URL)('丢弃提交后丢失回执可重试，两名角色竞争同一掉落不会复制物品', async () => {
  const url = process.env.MMO_TEST_DATABASE_URL!;
  if (new URL(url).searchParams.get('options') !== '-c search_path=dev') throw Error('此测试只允许开发 schema');
  const first = new Client({ connectionString: url }), second = new Client({ connectionString: url });
  const accounts: number[] = [], ids: string[] = [];
  await Promise.all([first.connect(), second.connect()]);
  try {
    const characters: number[] = [];
    for (let i = 0; i < 2; i++) {
      const name = `qa_discard_${randomUUID().slice(0, 8)}`;
      const a = await first.query('INSERT INTO accounts(username,password_hash) VALUES($1,$2) RETURNING id', [name, '测试账号不允许登录']);
      accounts.push(a.rows[0].id);
      const c = await first.query('INSERT INTO characters(account_id,name,x,z,hp) VALUES($1,$2,80.5,80.5,100) RETURNING id', [accounts.at(-1), name]);
      characters.push(c.rows[0].id);
    }
    let loseReply = true, confirmed = 0;
    const store = new CharacterStore({ async query(sql, params) {
      const result = await first.query(sql, params);
      if (sql.startsWith('WITH reserved')) {
        ids.push(params[0] as string);
        if (loseReply) { loseReply = false; throw Error('已提交但回执丢失'); }
      }
      return result;
    } });
    const state: CharacterState = { x: 80.5, z: 80.5, hp: 100, items: { potion: 1 }, weapon: null,
      slots: [{ item: 'potion', count: 1 }] };
    store.queueLoot(characters[0]!, state, { kind: 'discard', stacks: [
      { ownerId: characters[0]!, item: 'potion', count: 2, x: 80.5, z: 78.7, exclusiveMs: 0, lifetimeMs: 60000 },
    ] }, () => confirmed++);
    await expect(store.flush()).rejects.toThrow('回执丢失');
    const saved = await second.query('SELECT bag_slots FROM characters WHERE id=$1', [characters[0]]);
    expect(saved.rows[0].bag_slots).toEqual(state.slots);
    await store.flush();
    expect(ids[0]).toBe(ids[1]);
    expect(confirmed).toBe(1);
    const dropKey = lootKey(ids[0]!, 'potion');
    const drops = (await loadLootStacks(second, Date.now())).filter(d => d.key === dropKey);
    expect(drops).toHaveLength(1);
    expect(drops[0]!.count).toBe(2);
    expect(drops[0]!.publicAt).toBe(drops[0]!.settledAt);
    expect(drops[0]!.expiresAt! - drops[0]!.settledAt).toBeCloseTo(60000);
    const pickupIds = [randomUUID(), randomUUID()]; ids.push(...pickupIds);
    const results = await Promise.allSettled([first, second].map((db, i) => writeLootTransfer(db, pickupIds[i]!, characters[i]!, {
      ...state, items: { potion: i === 0 ? 3 : 2 }, slots: [{ item: 'potion', count: i === 0 ? 3 : 2 }],
    }, { kind: 'pickup', key: dropKey, before: 2, count: 2 })));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const totals = await first.query('SELECT items FROM characters WHERE id = ANY($1::int[])', [characters]);
    expect(totals.rows.reduce((n, r) => n + (r.items.potion ?? 0), 0)).toBe(3);
    expect((await first.query('SELECT count FROM pvp_drops WHERE id=$1', [dropKey])).rows[0].count).toBe(0);
  } finally {
    await first.query('DELETE FROM pvp_drops WHERE id = ANY($1::text[])', [ids.map(id => lootKey(id, 'potion'))]);
    await first.query('DELETE FROM accounts WHERE id = ANY($1::int[])', [accounts]);
    await Promise.all([first.end(), second.end()]);
  }
});
