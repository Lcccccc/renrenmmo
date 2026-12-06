import { describe, expect, it } from 'vitest';
import {
  defaultAppearance, emptyMap, generateMap, isWalkable, MONSTER_COUNT, MONSTER_RESPAWN_MIN_MS, MONSTER_RESPAWN_MAX_MS,
  MONSTERS, monsterPopulation, monsterXp, Pathfinder, questSnapshot, readQuestState,
  MONSTER_HABITAT_RADIUS, REGULAR_MONSTER_KINDS, SAFE_ZONE_RADIUS, STARTER_HIGH_LEVEL_MARGIN, STARTER_MONSTERS,
  Terrain, TICK_MS, totalXpForLevel, villagePositions, WILD_MONSTER_COUNT,
} from '@mmo/shared';
import type { ServerMsg } from '@mmo/shared';
import { MonsterHabitatPlanner, planMonsterSpawns } from '../src/monsterSpawns';
import { World } from '../src/world';

const excludedTerrain = new Set<number>([Terrain.Road, Terrain.Village, Terrain.Bridge, Terrain.Water]);

describe('双村低等级怪物规划', () => {
  it.each([20261127, 20261201, 1, 42, 20261203])('种子 %i 的完整配额、等级梯度、陆路可达性和安全间距', seed => {
    const map = generateMap(seed), { spawns, habitats } = new MonsterHabitatPlanner(map).plan(MONSTER_COUNT);
    expect(MONSTER_COUNT).toBe(200);
    expect(spawns).toHaveLength(200);
    const starters = spawns.filter(s => s.starterVillage);
    expect(starters).toHaveLength(60);
    const elites = spawns.filter(s => s.elite);
    expect(elites).toHaveLength(20);
    expect(elites.map(s => s.level).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 10 }, (_, i) => [i + 21, i + 21]).flat(),
    );
    for (const kind of REGULAR_MONSTER_KINDS) {
      expect(spawns.filter(s => s.kind === kind && !s.starterVillage && !s.elite)).toHaveLength(MONSTERS[kind].count);
    }
    expect(spawns.filter(s => s.kind === 'wolf')).toHaveLength(60);
    expect(spawns.filter(s => s.kind === 'slime')).toHaveLength(42);
    const blocked = map.blocked.slice();
    map.terrain.forEach((terrain, i) => { if (terrain === Terrain.Bridge || terrain === Terrain.Water) blocked[i] = 1; });
    const land = new Pathfinder({ ...map, blocked });
    for (const village of villagePositions(map.size)) {
      const own = starters.filter(s => s.starterVillage === village.faction);
      expect(own).toHaveLength(30);
      expect(own.filter(s => Math.hypot(s.x - village.x, s.z - village.z) <= 40).length).toBeGreaterThanOrEqual(6);
      for (const config of STARTER_MONSTERS) for (const side of [-1, 1]) {
        const half = own.filter(s => s.kind === config.kind && Math.sign(s.z - village.z) === side);
        expect(half).toHaveLength(config.perVillage / 2);
        const definition = MONSTERS[config.kind];
        for (let level = definition.minLevel; level <= definition.maxLevel; level++) {
          expect(half.filter(s => s.level === level)).toHaveLength(config.perVillage / 6);
        }
        half.sort((a, b) => Math.hypot(a.x - village.x, a.z - village.z) - Math.hypot(b.x - village.x, b.z - village.z));
        expect(half.map(s => s.level)).toEqual(half.map(s => s.level).sort());
        for (const point of half) {
          const d = Math.hypot(point.x - village.x, point.z - village.z);
          expect(d).toBeGreaterThanOrEqual(config.minRadius);
          expect(d).toBeLessThanOrEqual(config.maxRadius);
          expect(land.findPath(village.x + .5, village.z + .5, point.x, point.z, map.size ** 2)).not.toBeNull();
          expect([Terrain.Road, Terrain.Village, Terrain.Bridge, Terrain.Water]).not.toContain(map.terrain[Math.floor(point.z) * map.size + Math.floor(point.x)]);
        }
      }
    }
    for (const [i, point] of spawns.entries()) {
      const habitat = habitats.get(point.habitatId!)!;
      expect(habitat.points).toContainEqual({ x: point.x, z: point.z });
      // 满配额且无人时也必须有可替换位置，不能把固定刷怪变成永久缺怪。
      const alternative = habitat.points.find(p => (p.x !== point.x || p.z !== point.z) && spawns.every((other, j) => {
        if (i === j) return true;
        const margin = (point.starterVillage && other.level >= 7) || (other.starterVillage && point.level >= 7) ? STARTER_HIGH_LEVEL_MARGIN : 8;
        return Math.hypot(p.x - other.x, p.z - other.z) >= margin;
      }));
      expect(alternative, `没有替换位置：${point.habitatId} (${point.x}, ${point.z})`).toBeDefined();
      expect(isWalkable(map, point.x, point.z)).toBe(true);
      for (const v of villagePositions(map.size)) expect(Math.hypot(point.x - v.x, point.z - v.z)).toBeGreaterThanOrEqual(SAFE_ZONE_RADIUS + 6);
      for (const object of map.sites!.objects) expect(Math.hypot(point.x - object.at.x, point.z - object.at.z)).toBeGreaterThanOrEqual(2);
      for (const other of spawns.slice(i + 1)) expect(Math.hypot(point.x - other.x, point.z - other.z)).toBeGreaterThanOrEqual(8);
      if (point.level >= 7) for (const starter of starters) expect(Math.hypot(point.x - starter.x, point.z - starter.z)).toBeGreaterThanOrEqual(STARTER_HIGH_LEVEL_MARGIN);
    }
    for (const habitat of habitats.values()) {
      expect(habitat.points.every(p => isWalkable(map, p.x, p.z)
        && !excludedTerrain.has(map.terrain[Math.floor(p.z) * map.size + Math.floor(p.x)])
        && villagePositions(map.size).every(v => Math.hypot(p.x - v.x, p.z - v.z) >= SAFE_ZONE_RADIUS + 6)
        && map.sites!.objects.every(o => Math.hypot(p.x - o.at.x, p.z - o.at.z) >= 2))).toBe(true);
    }
    expect(planMonsterSpawns(map, MONSTER_COUNT)).toEqual(spawns);
  });

  it('局部栖息地固定在初始区域，候选点不会跨河、跨桥或越过隔离墙', () => {
    const map = emptyMap(128);
    for (let z = 0; z < map.size; z++) { map.blocked[z * map.size + 60] = 1; map.terrain[z * map.size + 60] = Terrain.Water; }
    map.blocked[20 * map.size + 60] = 0;
    map.terrain[20 * map.size + 60] = Terrain.Bridge;
    const origin = { x: 50.5, z: 20.5 }, planner = new MonsterHabitatPlanner(map), habitat = planner.local(origin);
    expect(habitat.points.length).toBeGreaterThan(0);
    expect(habitat.points.every(p => p.x < 60 && Math.hypot(p.x - origin.x, p.z - origin.z) <= MONSTER_HABITAT_RADIUS)).toBe(true);
  });

  it('指定旧数量仍只生成原有野外配额，不把小地图的缺额补到其他区域', () => {
    const base = planMonsterSpawns(generateMap(20261127), WILD_MONSTER_COUNT);
    expect(base).toHaveLength(120);
    expect(base.every(s => !s.starterVillage)).toBe(true);
    const small = planMonsterSpawns(emptyMap(128), MONSTER_COUNT);
    expect(small.length).toBeLessThanOrEqual(monsterPopulation(1));
    expect(small.filter(s => s.starterVillage === 'tidebound')).toHaveLength(0);
    const closed = emptyMap(256);
    closed.blocked.fill(1);
    expect(planMonsterSpawns(closed, MONSTER_COUNT)).toEqual([]);
    expect(planMonsterSpawns(closed, -1)).toEqual([]);
  });

  it.each(['wolf', 'slime'] as const)('新增 %s 正常结算主线、委托、经验和掉落，60–90 秒后在固定栖息地换点复活', kind => {
    const map = generateMap(20261127), plan = planMonsterSpawns(map, MONSTER_COUNT);
    const world = new World(map, () => 0);
    expect(world.spawnMonsters(MONSTER_COUNT)).toBe(plan.length);
    const index = plan.findIndex(s => s.starterVillage === 'stonewatch' && s.kind === kind);
    const point = plan[index], monsterId = index + 1;
    const quests = readQuestState({ storyChapter: kind === 'wolf' ? 0 : 1,
      contractLevels: [kind === 'wolf' ? 2 : 5, 10, 10, 10, 10], active: [{ slot: 0, offerId: 1, count: 0 }] }, 10);
    let characterId = 1;
    while (questSnapshot(quests, characterId).offers[0].target !== kind) characterId++;
    const messages: ServerMsg[] = [];
    const xp = totalXpForLevel(10);
    const player = world.join('练级验收', { send: msg => messages.push(msg) }, 0, point, undefined, {}, 'blade_5', {
      characterId, faction: 'stonewatch', appearance: defaultAppearance('male'), xp, quests,
    });
    world.setTarget(player, monsterId);
    let now = 0;
    while (!world.getMonster(monsterId)!.dead && now < 5000) world.tick(now += TICK_MS);
    expect(world.getMonster(monsterId)!.dead).toBe(true);
    const killedAt = now;
    expect(world.getPlayer(player)).toMatchObject({ xp: xp + monsterXp(point.level), quests: { storyCount: 1, active: [{ count: 1 }] } });
    for (let i = 0; i < 20; i++) world.tick(now += TICK_MS);
    expect(world.stats.hits).toBeGreaterThan(0);
    expect(world.stats.pickedUp).toBeGreaterThan(0);
    expect(messages.some(m => m.t === 'inv' && m.gold > 0)).toBe(true);
    world.leave(player);
    const deadline = world.getMonster(monsterId)!.respawnAt;
    expect(deadline - killedAt).toBeGreaterThanOrEqual(MONSTER_RESPAWN_MIN_MS);
    expect(deadline - killedAt).toBeLessThanOrEqual(MONSTER_RESPAWN_MAX_MS);
    while (now + TICK_MS < deadline) world.tick(now += TICK_MS);
    expect(world.getMonster(monsterId)!.dead).toBe(true);
    while (world.getMonster(monsterId)!.dead && now < deadline + 10_000) world.tick(now += TICK_MS);
    const respawned = world.getMonster(monsterId)!;
    expect(respawned).toMatchObject({ dead: false, inWorld: true, level: point.level, habitatId: point.habitatId });
    expect({ x: respawned.x, z: respawned.z }).not.toEqual({ x: point.x, z: point.z });
    const habitat = new MonsterHabitatPlanner(map).plan(MONSTER_COUNT).habitats.get(point.habitatId!)!;
    expect(habitat.points).toContainEqual({ x: respawned.x, z: respawned.z });
  });
});
