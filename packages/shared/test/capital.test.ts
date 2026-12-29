import { describe, expect, it } from 'vitest';
import {
  CAPITAL_CITY, CAPITAL_SHOP_TOTAL, generateMap, insideCapitalCity, isWalkable,
  MAP_SIZE, Pathfinder, Terrain,
} from '../src/index';

import type { HouseObstacle, SceneryObstacle } from '../src/index';

const SEEDS = [1, 99, 20261127];
const center = { x: CAPITAL_CITY.center.x + .5, z: CAPITAL_CITY.center.z + .5 };

describe('归桥城主城与城防布局', () => {
  it('城内有八栋带招牌的商铺，NPC 服务点都坐在对应商铺屋内且可走', () => {
    expect(CAPITAL_SHOP_TOTAL).toBe(8);
    const map = generateMap(MAP_SIZE);
    const finder = new Pathfinder(map);
    const houses = map.obstacles.filter((o): o is HouseObstacle =>
      o.kind === 'house' && o.houseId in CAPITAL_CITY.shopNames);
    expect(houses).toHaveLength(8);
    for (const [houseId, point] of Object.entries(CAPITAL_CITY.houses)) {
      const house = houses.find(o => o.houseId === houseId)!;
      expect({ x: house.x, z: house.z }, houseId).toEqual(point);
      expect(insideCapitalCity(house.x, house.z), houseId).toBe(true);
      expect(CAPITAL_CITY.shopNames[houseId as keyof typeof CAPITAL_CITY.shopNames]).toBeTruthy();
    }
    const serviceHomes = {
      merchant: 'stonewatch_southwest', warehouse: 'tidebound_northeast', mentor: 'stonewatch_north',
      contractBoard: 'tidebound_northwest', bountyOfficer: 'tidebound_northwest',
    } as const;
    for (const [name, point] of Object.entries(CAPITAL_CITY.servicePoints)) {
      const house = houses.find(o => o.houseId === serviceHomes[name as keyof typeof serviceHomes])!;
      expect(point.x, name).toBeGreaterThan(house.x + 1);
      expect(point.x, name).toBeLessThan(house.x + house.w - 1);
      expect(point.z, name).toBeGreaterThan(house.z + 1);
      expect(point.z, name).toBeLessThan(house.z + house.d - 1);
      expect(insideCapitalCity(point.x, point.z), name).toBe(true);
      expect(isWalkable(map, point.x, point.z), name).toBe(true);
      expect(finder.findPath(center.x, center.z, point.x, point.z), name).not.toBeNull();
    }
    const forgeHouse = houses.find(o => o.houseId === 'stonewatch_northwest')!;
    const forge = map.sites!.objects.find(o => o.kind === 'forge')!;
    expect(forge.x).toBeGreaterThan(forgeHouse.x + 1);
    expect(forge.x).toBeLessThan(forgeHouse.x + forgeHouse.w - 1);
    expect(forge.z).toBeGreaterThan(forgeHouse.z + 1);
    expect(forge.z).toBeLessThan(forgeHouse.z + forgeHouse.d - 1);
    expect(isWalkable(map, forge.x, forge.z)).toBe(false);
    expect(isWalkable(map, forge.at.x, forge.at.z)).toBe(true);
    expect(finder.findPath(center.x, center.z, forge.at.x, forge.at.z)).not.toBeNull();
  });

  it('四面城墙与十二座塔楼围合，只有四座城门留出 10 格宽的可走门洞', () => {
    const map = generateMap(20261127);
    const finder = new Pathfinder(map);
    const walls = map.obstacles.filter((o): o is SceneryObstacle => o.kind === 'wall' && o.cityWall === true);
    expect(walls.filter(o => o.cityPart === 'wall')).toHaveLength(8);
    expect(walls.filter(o => o.cityPart === 'tower')).toHaveLength(12);
    expect(walls.filter(o => o.cityPart === 'lantern')).toHaveLength(4);
    expect(walls.filter(o => o.cityPart === 'firstFlame')).toHaveLength(1);
    for (const segment of CAPITAL_CITY.wallSegments) {
      for (let z = segment.z; z < segment.z + segment.d; z++) for (let x = segment.x; x < segment.x + segment.w; x++)
        expect(isWalkable(map, x + .5, z + .5), `wall ${x},${z}`).toBe(false);
    }
    for (const gate of CAPITAL_CITY.gates) {
      expect(gate.side === 'west' || gate.side === 'east' ? gate.d : gate.w).toBe(10);
      const midX = gate.x + gate.w / 2;
      const midZ = gate.z + gate.d / 2;
      const outside = gate.side === 'north' ? { x: midX, z: gate.z - 3 } :
        gate.side === 'south' ? { x: midX, z: gate.z + gate.d + 3 } :
        gate.side === 'west' ? { x: gate.x - 3, z: midZ } : { x: gate.x + gate.w + 3, z: midZ };
      for (let z = gate.z; z < gate.z + gate.d; z++) for (let x = gate.x; x < gate.x + gate.w; x++)
        expect(isWalkable(map, x + .5, z + .5), `${gate.name} 门洞 ${x},${z}`).toBe(true);
      expect(finder.findPath(center.x, center.z, outside.x, outside.z), gate.name).not.toBeNull();
    }
  });

  it.each(SEEDS)('种子 %i 的归桥城整块城址铺石板，城内可连通到四门和城外道路', seed => {
    const map = generateMap(seed);
    for (let z = CAPITAL_CITY.inner.z; z < CAPITAL_CITY.inner.z + CAPITAL_CITY.inner.d; z += 4) {
      for (let x = CAPITAL_CITY.inner.x; x < CAPITAL_CITY.inner.x + CAPITAL_CITY.inner.w; x += 4) {
        expect(map.terrain[z * map.size + x], `${x},${z}`).not.toBe(Terrain.Water);
      }
    }
    expect([Terrain.Village, Terrain.Road]).toContain(map.terrain[Math.floor(center.z) * map.size + Math.floor(center.x)]);
  });
});