import { describe, expect, it } from 'vitest';
import { LOOT_MODES, LOOT_RESERVE_MS, pickDamageOwner, pickRandomOwner } from '../src/index';
import type { LootCandidate } from '../src/index';

const candidate = (characterId: number, canEquip: boolean, damage = 0): LootCandidate =>
  ({ characterId, canEquip, damage });

describe('归属人抽签', () => {
  it('随机分配优先抽能装备的人，全员不能装备时退回全体', () => {
    const candidates = [candidate(1, false), candidate(2, true), candidate(3, true)];
    expect(pickRandomOwner(candidates, 0)).toBe(2);
    expect(pickRandomOwner(candidates, 0.5)).toBe(3);
    expect(pickRandomOwner(candidates, 0.999)).toBe(3);
    const nobody = [candidate(1, false), candidate(2, false)];
    expect(pickRandomOwner(nobody, 0)).toBe(1);
    expect(pickRandomOwner(nobody, 0.6)).toBe(2);
    expect(pickRandomOwner([], 0.5)).toBeNull();
  });

  it('伤害加权按贡献抽，权重边界属于下一位，全部为 0 时不崩', () => {
    const candidates = [candidate(11, true, 1000), candidate(22, true, 3000)];
    expect(pickDamageOwner(candidates, 0.249999)).toBe(11);
    expect(pickDamageOwner(candidates, 0.25)).toBe(22);
    expect(pickDamageOwner([candidate(1, true, 0), candidate(2, true, 0)], 0.5)).toBe(2);
    expect(pickDamageOwner([], 0.5)).toBeNull();
  });

  it('模式和独占窗口是固定常量', () => {
    expect(LOOT_MODES).toEqual(['random', 'free']);
    expect(LOOT_RESERVE_MS).toBe(10_000);
  });
});
