import { describe, expect, it } from 'vitest';
import { EQUIPMENT_SETS, SET_PIECE_SLOTS } from '@mmo/shared';
import type { Equipment, SetId } from '@mmo/shared';
import { bestSetGlow } from '../src/setVisuals';

const gear = (set: SetId, pieces: number, extra: Equipment = {}): Equipment => ({
  ...Object.fromEntries(SET_PIECE_SLOTS.slice(0, pieces).map(slot => [slot, EQUIPMENT_SETS[set].items[slot]])),
  ...extra,
});

describe('客户端套装发光分级', () => {
  it('一件不发光，零光效套装即使满套也不发光', () => {
    expect(bestSetGlow(gear('garrison', 1))).toBeNull();
    expect(bestSetGlow(gear('pioneer', 5))).toBeNull();
    expect(bestSetGlow(gear('scavenger', 5))).toBeNull();
  });

  it('按人物阶级递增，混搭显示阶位更高的一套', () => {
    expect(bestSetGlow(gear('garrison', 2))).toMatchObject({ set: 'garrison', pieces: 2, glow: { layers: 1 } });
    expect(bestSetGlow(gear('dragonspawn', 4))).toMatchObject({ set: 'dragonspawn', pieces: 4, glow: { layers: 5 } });
    const mixed = gear('oathkeeper', 2, { chest: 'dragonspawn_chest', hands: 'dragonspawn_hands' });
    expect(bestSetGlow(mixed)).toMatchObject({ set: 'dragonspawn', pieces: 2, glow: { color: 0xff3d32 } });
  });

  it('五件套的发光信息包含额外层所需的地面环与粒子', () => {
    const full = bestSetGlow(gear('dragonspawn', 5));
    expect(full?.glow.rings).toBe(2);
    expect(full?.glow.particles).toBe(18);
    expect(full?.glow.intensity).toBeGreaterThan(bestSetGlow(gear('oathkeeper', 5))!.glow.intensity);
  });
});
