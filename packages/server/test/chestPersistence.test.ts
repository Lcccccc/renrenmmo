import { describe, expect, it } from 'vitest';
import { CharacterStore } from '../src/characters';
import type { CharacterState, Queryable } from '../src/characters';
import { loadChestStates, writeLootTransfer } from '../src/pvpLoot';
import type { LootTransfer } from '../src/pvpLoot';
import { relocateLoot } from '../src/relocateLoot';
import { emptyMap, isWalkable } from '@mmo/shared';
const state: CharacterState = { x: 50, z: 52, hp: 100, items: { gold: 10 }, weapon: null, slots: [] };
const chest: LootTransfer = {
  kind: 'chest',
  worldKey: 'test:8',
  objectId: 'chest_test',
  generation: 0,
  cooldownMs: 300000,
  stacks: [{ item: 'gold', count: 40, ownerId: 1, x: 50, z: 52, exclusiveMs: 30000, lifetimeMs: 120000 }],
};
describe('宝箱持久化', () => {
  it('网络失败保留同一事务标识与奖励，重试确认一次', async () => {
    const calls: unknown[][] = [];
    let fail = true,
      confirmed = 0;
    const db: Queryable = {
      async query(_sql, params) {
        calls.push(params);
        if (fail) {
          fail = false;
          throw Error('连接中断');
        }
        return { rows: [{ settled_at: 12000 }] };
      },
    };
    const store = new CharacterStore(db);
    store.queueLoot(1, state, chest, () => confirmed++);
    await expect(store.flush()).rejects.toThrow();
    expect(store.pendingLootCount).toBe(1);
    expect(confirmed).toBe(0);
    await store.flush();
    expect(calls[1]).toEqual(calls[0]);
    expect(confirmed).toBe(1);
    expect(store.pendingLootCount).toBe(0);
  });
  it('轮次冲突丢弃同角色依赖快照，不能阻塞其他角色写入', async () => {
    const saved: number[] = [];
    let conflicts = 0;
    const db: Queryable = {
      async query(sql, params) {
        if (sql.startsWith('WITH reserved')) {
          if (params[1] === 1) return { rows: [] };
          saved.push(params[1] as number);
          return { rows: [{ settled_at: 1 }] };
        }
        throw Error('不应把失败交易作为普通快照保存');
      },
    };
    const store = new CharacterStore(db);
    store.onChestConflict = (id, key, object) => {
      expect([id, key, object]).toEqual([1, 'test:8', 'chest_test']);
      conflicts++;
    };
    store.queueLoot(1, state, chest, () => {
      throw Error('冲突不能确认');
    });
    store.queueLoot(1, state, { kind: 'death', stacks: [] }, () => {
      throw Error('依赖交易不能确认');
    });
    store.markDirty(1, state);
    store.queueLoot(2, state, { kind: 'inventory' }, () => {});
    await store.flush();
    expect(conflicts).toBe(1);
    expect(saved).toEqual([2]);
    expect(store.pendingCount).toBe(0);
  });
  it('宝箱 SQL 绑定轮次和地图，奖励与钥匙快照同一次写入', async () => {
    let sql = '',
      params: unknown[] = [];
    const db: Queryable = {
      async query(s, p) {
        sql = s;
        params = p;
        return { rows: [{ settled_at: 100 }] };
      },
    };
    await writeLootTransfer(db, 'tx', 1, state, chest);
    expect(sql).toContain('FOR UPDATE');
    expect(sql).toContain('chest_saved');
    expect(params.slice(16, 22)).toEqual(['test:8', 'chest_test', 0, 300000, null, null]);
    expect(JSON.parse(params[10] as string)[0]).toMatchObject({
      item: 'gold',
      count: 40,
      exclusive_ms: 30000,
      lifetime_ms: 120000,
    });
  });
  it('重启读取绝对冷却时间，初始化不覆盖已有轮次', async () => {
    const sql: string[] = [];
    const db: Queryable = {
      async query(s) {
        sql.push(s);
        return {
          rows: s.startsWith('SELECT') ? [{ object_id: 'chest_test', generation: 3, until: 99999 }] : [],
        };
      },
    };
    expect(await loadChestStates(db, 'test:8', ['chest_test'])).toEqual([
      { id: 'chest_test', generation: 3, until: 99999, phase: 'cooldown' },
    ]);
    expect(sql[0]).toContain('ON CONFLICT DO NOTHING');
  });
  it('被新增阻挡覆盖的掉落能迁至合法格且保留合法旧坐标', () => {
    const map = emptyMap();
    map.blocked[50 * map.size + 50] = 1;
    const point = relocateLoot(map, 50.5, 50.5);
    expect(isWalkable(map, point.x, point.z)).toBe(true);
    expect(relocateLoot(map, 51.2, 50.8)).toEqual({ x: 51.2, z: 50.8 });
  });
});
