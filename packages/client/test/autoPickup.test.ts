import { describe, expect, it } from 'vitest';
import { canAutoPickup, nearestAutoPickup, type AutoPickupCandidate } from '../src/autoPickup';
import type { DropInfo } from '@mmo/shared';

function drop(id: number, x: number, z: number, info: Partial<DropInfo> = {}): AutoPickupCandidate {
  return {
    id, x, z,
    info: { id, kind: 'drop', x, z, item: 'gold', count: 1, ...info },
  };
}

describe('自动拾取候选', () => {
  it('尊重独享、达标者优先和公开时间', () => {
    expect(canAutoPickup(drop(1, 0, 0, { reservedFor: { characterId: 2, until: 100 } }).info, 50)).toBe(false);
    expect(canAutoPickup(drop(1, 0, 0, { reservedFor: { characterId: 2, until: 100 }, pickupPriority: 'eligible' }).info, 50)).toBe(false);
    expect(canAutoPickup(drop(1, 0, 0, { reservedFor: { characterId: 2, until: 100 }, pickupPriority: 'owner' }).info, 50)).toBe(true);
    expect(canAutoPickup(drop(1, 0, 0, { partyPublicAt: 100 }).info, 50)).toBe(false);
    expect(canAutoPickup(drop(1, 0, 0, { partyPublicAt: 100, pickupPriority: 'eligible' }).info, 50)).toBe(true);
    expect(canAutoPickup(drop(1, 0, 0, { publicAt: 100 }).info, 50)).toBe(false);
    expect(canAutoPickup(drop(1, 0, 0, { publicAt: 100, pickupPriority: 'owner' }).info, 50)).toBe(true);
    expect(canAutoPickup(drop(1, 0, 0, { ownerOnly: true }).info, 50)).toBe(true);
    expect(canAutoPickup(drop(1, 0, 0, { publicAt: 40 }).info, 50)).toBe(true);
  });

  it('选择范围内最近且有资格的掉落物，跳过被排除和超出距离的', () => {
    const drops = [
      drop(1, 5, 0),
      drop(2, 2, 0, { publicAt: 190 }),
      drop(3, 3, 0),
      drop(4, 20, 0),
    ];
    expect(nearestAutoPickup(drops, 0, 0, 100, 12)?.id).toBe(3);
    expect(nearestAutoPickup(drops, 0, 0, 100, 12, 3)?.id).toBe(1);
    expect(nearestAutoPickup(drops, 0, 0, 100, 4, 3)).toBeNull();
  });
});