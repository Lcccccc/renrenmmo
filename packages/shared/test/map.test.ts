import { describe, expect, it } from 'vitest';
import {
  bridgeById, bridgeCenter, CAPITAL_CITY, LAKES, MOUNTAINS, PASS_OFFSETS, patrolSites, PONDS,
  expeditionSites, FACTIONS, generateMap, guideLampPosition, inStarterRegion, isWalkable, LEGACY_MAP_SIZE,
  MAP_SIZE, VALLEY_V12_SIZE, Pathfinder, SPAWN_CLEAR_RADIUS, Terrain, villageAt, villagePositions,
} from '../src/index';
import type { GameMap } from '../src/index';

function reachable({ size, blocked }: GameMap, start: number, canVisit = (i: number) => blocked[i] === 0) {
  const visited = new Uint8Array(size * size);
  const queue = new Uint32Array(size * size);
  let count = 0;
  const visit = (i: number) => {
    if (visited[i] || !canVisit(i)) return;
    visited[i] = 1;
    queue[count++] = i;
  };
  visit(start);
  for (let index = 0; index < count; index++) {
    const i = queue[index];
    const x = i % size;
    if (x > 0) visit(i - 1);
    if (x < size - 1) visit(i + 1);
    if (i >= size) visit(i - size);
    if (i < size * (size - 1)) visit(i + size);
  }
  return { size: count, has: (i: number) => visited[i] === 1 };
}

describe('探索地图', () => {
  it.each([20261127, 99, 12345, 777, 11057, ...Array.from({ length: 16 }, (_, i) => i)])('种子 %i 的空地都能从村庄到达', (seed) => {
    const map = generateMap(seed);
    const c = map.size / 2;
    const land = map.blocked.reduce((total, value) => total + (value === 0 ? 1 : 0), 0);
    const walkable = reachable(map, c * map.size + villagePositions(map.size)[0].x);
    expect(walkable.size).toBe(land);
    const { discoveries, elevation, biomes } = map.expansion!;
    expect(discoveries).toHaveLength(24);
    expect(new Set(discoveries.map(p => p.name)).size).toBe(24);
    expect(new Set(biomes).size).toBe(8);
    for (const site of discoveries) expect(walkable.has(site.z * map.size + site.x), site.name).toBe(true);
    for (const [x, z] of [...PONDS, ...LAKES.map(l => [l.x, l.z])]) {
      expect(map.terrain[z * map.size + x]).toBe(Terrain.Water);
    }
    const finder = new Pathfinder(map);
    for (const m of MOUNTAINS) {
      expect(elevation[m.z * (map.size + 1) + m.x]).toBeGreaterThanOrEqual(8 * 8);
      expect(isWalkable(map, m.x, m.z)).toBe(false);
      for (const dx of PASS_OFFSETS) {
        expect(finder.lineOfSight(m.x + dx, m.z - 40, m.x + dx, m.z + 40), m.name).toBe(true);
      }
    }
  });

  it('非中桥桥面连通河岸和铁心洲，归桥城填平旧中桥中段，桥外水面不可走', () => {
    const map = generateMap(20261127);
    const pathfinder = new Pathfinder(map);
    expect(map.bridges).toHaveLength(10);
    expect(map.bridges.map(b => b.z + Math.floor(b.d / 2))).toEqual([79, 79, 45, 45, 170, 271, 362, 453, 554, 645]);
    expect([...new Set(map.bridges.map(b => b.name))]).toEqual(['北三桥', '北二桥', '北一桥', '中桥', '南一桥', '南二桥', '南三桥']);
    for (const { x, z, w, d, id, span } of map.bridges) {
      expect(d).toBe(id === 'middle' ? 15 : span?.endsWith('Main') ? 9 : 5);
      if (id === 'middle') continue;
      for (let row = z; row < z + d; row++) {
        expect(pathfinder.lineOfSight(x + 0.5, row + 0.5, x + w - 0.5, row + 0.5)).toBe(true);
        for (let col = x; col < x + w; col++) expect(map.terrain[row * map.size + col]).toBe(Terrain.Bridge);
      }
    }
    expect([Terrain.Village, Terrain.Road]).toContain(map.terrain[(map.size / 2) * map.size + map.size / 2]);
    const badWater = map.terrain.findIndex((surface, i) => surface === Terrain.Water && map.blocked[i] === 0);
    expect(badWater).toBe(-1);
  });

  it('归桥城广场覆盖旧中桥桥头，南三桥东西两岸仍有集结空间', () => {
    const map = generateMap(20261127);
    const dragon = bridgeById(map, 'south3')!;
    const middle = bridgeById(map, 'middle')!;
    expect([Terrain.Village, Terrain.Road]).toContain(map.terrain[Math.floor(middle.z + middle.d / 2) * map.size + Math.floor(middle.x + middle.w / 2)]);
    for (const east of [false, true]) {
      for (let x = 0; x < 25; x++) for (let z = dragon.z; z < dragon.z + dragon.d; z++) {
        expect(isWalkable(map, east ? dragon.x + dragon.w + x : dragon.x - 1 - x, z)).toBe(true);
      }
    }
  });

  it('标准世界面积减半后保留中央主城、两处遗境、房屋、交互点和原有景点', () => {
    const map = generateMap(20261127), old = generateMap(map.seed, VALLEY_V12_SIZE);
    expect(map.size).toBe(724);
    expect(map.size ** 2 / old.size ** 2).toBeCloseTo(.5, 3);
    expect(map.landmarks.map(l => l.name)).toEqual(expect.arrayContaining([
      '归桥城', '石溪遗境', '晨渡遗境', '东岸遗迹', '松影林', '南风草甸', '西岸旧哨站', '西境哨站', '东境哨站',
    ]));
    expect(map.bridges.filter(b => b.id !== 'north3')).toHaveLength(6);
    expect(map.obstacles.filter(o => o.kind === 'house')).toHaveLength(12);
    expect(map.sites!.objects.some(o => o.kind === 'forge' && o.name === '归桥城铁匠')).toBe(true);
    expect(map.sites!.story).toHaveLength(4);
    expect(map.expansion!.discoveries).toHaveLength(24);
  });

  it('主路连接归桥城、林地、遗迹和草甸，也通往每座桥', () => {
    const map = generateMap(20261127);
    const c = map.size / 2;
    expect(map.size).toBe(MAP_SIZE);
    expect(map.landmarks.map((site) => site.kind)).toEqual([
      'village', 'ruins', 'ruins', 'ruins', 'forest', 'meadow', 'outpost', 'outpost', 'outpost',
    ]);
    const roads = reachable(map, c * map.size + c, (i) =>
      map.blocked[i] === 0 && (map.terrain[i] === Terrain.Road || map.terrain[i] === Terrain.Bridge || map.terrain[i] === Terrain.Village || map.terrain[i] === Terrain.Stone));
    for (const site of map.landmarks) expect(roads.has(site.z * map.size + site.x), site.name).toBe(true);
    for (const bridge of map.bridges) {
      const bz = Math.floor(bridge.z + bridge.d / 2), bx = Math.floor(bridge.x);
      expect(roads.has(bz * map.size + bx), `${bridge.name}(${bridge.id})`).toBe(true);
    }
    for (const kind of ['tree', 'rock', 'house', 'stall', 'fence', 'wall']) {
      expect(map.obstacles.some((o) => o.kind === kind), kind).toBe(true);
    }
  });

  it('归桥城两脉共用同一片新手区，重排桥梁不会改变巡逻、运输或巨龙地点', () => {
    const map = generateMap(20261127);
    expect(generateMap(map.seed, LEGACY_MAP_SIZE).bridges).toHaveLength(3);
    expect(map.expansion!.starters).toEqual([
      { x: 271, z: 271, w: 182, d: 182, faction: 'stonewatch' },
      { x: 271, z: 271, w: 182, d: 182, faction: 'tidebound' },
    ]);
    for (const v of villagePositions(map.size)) {
      expect(v.x).toBe(362);
      expect(v.z).toBe(362);
      expect(v.name).toBe('归桥城');
      expect(inStarterRegion(map, v.x, v.z)).toBe(true);
      expect(villageAt(villagePositions(map.size), v.x, v.z)?.name).toBe('归桥城');
    }
    expect(inStarterRegion(map, map.size / 2, map.size / 2)).toBe(true);
    const shuffled = { ...map, bridges: [...map.bridges].reverse() };
    expect(patrolSites(shuffled)).toEqual(patrolSites(map));
    expect(map.expansion!.relic).toEqual(bridgeCenter(bridgeById(shuffled, 'north2')!));
    expect(map.expansion!.dragon).toEqual(bridgeCenter(bridgeById(shuffled, 'south3')!));
  });

  it('出生区域留空，商铺屋内的家具阻挡不侵占出生点', () => {
    const map = generateMap(20261127);
    for (const { x: cx, z: cz } of villagePositions(map.size)) {
      for (let z = cz - SPAWN_CLEAR_RADIUS; z <= cz + SPAWN_CLEAR_RADIUS; z++) {
        for (let x = cx - SPAWN_CLEAR_RADIUS; x <= cx + SPAWN_CLEAR_RADIUS; x++) {
          const f = CAPITAL_CITY.firstFlame;
          const landmark = x >= f.x && x < f.x + f.w && z >= f.z && z < f.z + f.d;
          if (landmark) continue;
          if (Math.hypot(x + 0.5 - cx, z + 0.5 - cz) <= SPAWN_CLEAR_RADIUS)
            expect(isWalkable(map, x + 0.5, z + 0.5)).toBe(true);
        }
      }
      expect(isWalkable(map, cx + .5, cz + .5)).toBe(true);
    }
  });

  it.each([1, 99, 12345, 20261127])('种子 %i 的寻火点在主城之外，且都能步行到达', (seed) => {
    const map = generateMap(seed);
    const villages = villagePositions(map.size);
    for (const faction of FACTIONS) {
      const home = guideLampPosition(map.size, faction);
      expect(villageAt(villages, home.x, home.z)?.name).toBe('归桥城');
      const land = reachable(map, Math.floor(home.z) * map.size + Math.floor(home.x));
      const spots = expeditionSites(map, faction);
      expect(spots).toHaveLength(4);
      for (const { x, z, name } of spots) {
        expect(villageAt(villages, x, z), name).toBeUndefined();
        expect(land.has(Math.floor(z) * map.size + Math.floor(x)), name).toBe(true);
      }
    }
  });
});
