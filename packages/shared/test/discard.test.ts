import { describe, expect, it } from 'vitest';
import { decodeClientMsg, prepareDiscard, readDiscardRequestId } from '../src/index';
import type { Bag } from '../src/index';

const request = { t: 'discard', requestId: '00000000-0000-4000-8000-000000000001:1',
  index: 2, item: 'potion', count: 2, expectedCount: 3 } as const;
const bag: Bag = { gold: 100, slots: [{ item: 'potion', count: 3 }, null, { item: 'potion', count: 3 }] };

describe('主动丢弃协议与背包规则', () => {
  it('只扣指定的真实格子，不动同名堆叠、金币和输入对象', () => {
    const next = prepareDiscard(bag, request)!;
    expect(next).toEqual({ gold: 100, slots: [{ item: 'potion', count: 3 }, null, { item: 'potion', count: 1 }] });
    expect(bag.slots[2]?.count).toBe(3);
    expect(prepareDiscard(bag, { ...request, count: 3 })!.slots[2]).toBeNull();
    expect(prepareDiscard(bag, { ...request, expectedCount: 2 })).toBeNull();
    expect(prepareDiscard(bag, { ...request, index: 1 })).toBeNull();
    expect(prepareDiscard(bag, { ...request, item: 'sword', count: 1 })).toBeNull();
  });

  it('接受合法意图但不保留客户端提供的落点或附加字段', () => {
    expect(decodeClientMsg(JSON.stringify({ ...request, x: 100, z: 100 }))).toEqual(request);
    expect(readDiscardRequestId(request.requestId)).toEqual({ session: '00000000-0000-4000-8000-000000000001', sequence: 1 });
  });

  it.each([
    { index: -1 }, { index: 40 }, { index: 1.1 }, { index: '2' }, { item: 'gold' }, { item: 'unknown' },
    { count: 0 }, { count: -1 }, { count: 1.5 }, { count: 4 }, { count: '1' },
    { expectedCount: 0 }, { expectedCount: 10000 }, { expectedCount: 2.5 },
    { requestId: '' }, { requestId: 1 }, { requestId: '00000000-0000-4000-8000-000000000001:0' },
    { requestId: '00000000-0000-4000-8000-000000000001:9007199254740992' },
  ])('拒绝非法字段 %j', change => {
    expect(decodeClientMsg(JSON.stringify({ ...request, ...change }))).toBeNull();
  });

  it('装备只能丢弃一个，不能丢弃超过实际堆叠数量的物品', () => {
    const gear: Bag = { gold: 20, slots: [{ item: 'sword', count: 1 }] };
    expect(prepareDiscard(gear, { index: 0, item: 'sword', count: 1, expectedCount: 1 })).toEqual({ gold: 20, slots: [null] });
    expect(prepareDiscard(gear, { index: 0, item: 'sword', count: 2, expectedCount: 2 })).toBeNull();
  });
});
