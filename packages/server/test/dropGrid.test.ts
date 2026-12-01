import { describe, expect, it } from 'vitest';
import { DropGrid } from '../src/drops';
import type { Drop } from '../src/entity';

function exclusive(id: number, ownerId: number, publicAt: number): Drop {
  return {
    kind: 'drop', id, x: 10, z: 10, item: 'gold', count: 1, pickableAt: 0, expireAt: 60_000,
    pvp: { key: String(id), ownerId, publicAt, reserved: false },
  };
}

describe('密集团战的拾取候选', () => {
  it('独占期只扫描自己的战利品，公开、移除和迟到的存档都在各自时刻生效', () => {
    const grid = new DropGrid(64, 2);
    const drops = Array.from({ length: 500 }, (_, i) => exclusive(i + 1, i + 1, 1000));
    for (const drop of drops) grid.add(drop, 100);
    const mine = (owner: number) => grid.near(9.5, 10, 1.2, owner, []).map(d => d.id);
    expect(mine(38)).toEqual([38]);
    expect(mine(501)).toEqual([]);
    grid.remove(drops[0]);
    grid.publishDue(999);
    expect(mine(1)).toEqual([]);

    const later = exclusive(501, 38, 2000);
    grid.add(later, 999);
    grid.publishDue(1000);
    expect(mine(38)).toHaveLength(500);
    expect(mine(1)).toHaveLength(499);
    grid.remove(drops[1]);
    grid.add(exclusive(502, 38, 900), 1000);
    expect(mine(1)).toContain(502);
    expect(mine(1)).not.toContain(2);
    grid.publishDue(2000);
    expect(mine(1)).toContain(501);
  });
});
