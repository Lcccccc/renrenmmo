import { describe, expect, it } from 'vitest';
import { FACTIONS, protectedVillage, villageAt, villagePositions, villagePvpProblem } from '../src';
import type { Faction } from '../src';

describe.each(FACTIONS)('%s 的村庄庇护', faction => {
  const villages = villagePositions(256), village = villages.find(v => v.faction === faction)!;
  const enemy: Faction = faction === 'stonewatch' ? 'tidebound' : 'stonewatch';
  const at = (offset: number, side: Faction = faction) => ({ x: village.x + offset, z: village.z + .5, faction: side });

  it('几何村界仍适用于双方，PvP 庇护仅属于本阵营', () => {
    expect(villageAt(villages, at(13.999).x, at(13.999).z)).toBe(village);
    expect(protectedVillage(villages, at(13.999))).toBe(village);
    expect(protectedVillage(villages, at(13.999, enemy))).toBeUndefined();
    expect(protectedVillage(villages, at(14))).toBeUndefined();
    expect(protectedVillage(villages, { x: village.x, z: village.z })).toBeUndefined();
  });

  it.each([
    ['双方村内', 12.5, 13.5, null, 'protectedTarget'],
    ['守方村内、敌人在外', 13.5, 14.5, 'protectedBorder', 'protectedTarget'],
    ['守方村外、敌人在内', 14.5, 13.5, null, null],
    ['双方村外', 14.5, 15.5, null, null],
  ] as const)('%s', (_name, defenderX, invaderX, forward, backward) => {
    const defender = at(defenderX), invader = at(invaderX, enemy);
    expect(villagePvpProblem(villages, defender, invader)).toBe(forward);
    expect(villagePvpProblem(villages, invader, defender)).toBe(backward);
  });

  it('以实际所在格切换保护，双方各回本村后互相不可攻击', () => {
    const defender = at(14.1), invader = at(14.5, enemy);
    expect(villagePvpProblem(villages, invader, defender)).toBeNull();
    defender.x = village.x + 13.999;
    expect(villagePvpProblem(villages, invader, defender)).toBe('protectedTarget');
    Object.assign(invader, villages.find(v => v.faction === enemy));
    expect(villagePvpProblem(villages, defender, invader)).toBe('protectedTarget');
    expect(villagePvpProblem(villages, invader, defender)).toBe('protectedTarget');
  });
});
