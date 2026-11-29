import { MAP_SIZE, SAFE_ZONE_RADIUS } from './constants';
import type { Point } from './pathfinding';

export const FACTIONS = ['stonewatch', 'tidebound'] as const;
export type Faction = typeof FACTIONS[number];

export const FACTION_NAMES: Record<Faction, string> = { stonewatch: '石溪守望', tidebound: '晨潮同盟' };
export const VILLAGE_NAMES: Record<Faction, string> = { stonewatch: '石溪村', tidebound: '晨渡村' };

export function isFaction(value: unknown): value is Faction {
  return typeof value === 'string' && Object.hasOwn(FACTION_NAMES, value);
}

export interface Village extends Point {
  faction: Faction;
  name: string;
}

export function villagePosition(size: number, faction: Faction): Village {
  const center = Math.floor(size / 2);
  return { faction, name: VILLAGE_NAMES[faction], x: faction === 'tidebound' && size >= MAP_SIZE ? size - 17 : center, z: center };
}

export function villagePositions(size: number): Village[] {
  const factions = size >= MAP_SIZE ? FACTIONS : [FACTIONS[0]];
  return factions.map((faction) => villagePosition(size, faction));
}

/** 用格子中心判断，和怪物寻路标为不可走的格子完全一致。 */
export function villageAt(villages: readonly Village[], x: number, z: number): Village | undefined {
  const cellX = Math.floor(x) + 0.5;
  const cellZ = Math.floor(z) + 0.5;
  return villages.find((village) => Math.hypot(cellX - village.x, cellZ - village.z) < SAFE_ZONE_RADIUS);
}
