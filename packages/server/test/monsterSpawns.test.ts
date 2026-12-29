import { describe, expect, it } from 'vitest';
import {
  defaultAppearance, ELITE_MONSTER_COUNT, emptyMap, generateMap, isWalkable, MONSTER_COUNT,
  MONSTER_AGGRO_RADIUS, MONSTER_AMBIENT, MONSTER_APRON_BANDS, MONSTER_FIELD_BANDS, MONSTER_GATES,
  MONSTER_QUADRANTS, MONSTER_RARE_RESPAWN_MAX_MS, MONSTER_RARE_RESPAWN_MIN_MS, MONSTER_RARE_SPAWNS,
  MEME_MONSTER_SLOTS, MEME_MONSTER_SPAWNS, RARE_ELITE_SPAWNS,
  MONSTER_RESPAWN_MIN_MS, MONSTER_RESPAWN_MAX_MS, monsterGate, monsterMaxHp, monsterPopulation,
  monsterQuadrant, monsterXpMilli, questSnapshot, readQuestState, MONSTER_HABITAT_RADIUS,
  REGULAR_MONSTER_KINDS, SAFE_ZONE_RADIUS, riverBank, Terrain, TICK_MS,
  totalXpForLevel, villagePositions, WILD_MONSTER_COUNT,
} from '@mmo/shared';
import type { ServerMsg } from '@mmo/shared';
import { MonsterHabitatPlanner, planMonsterSpawns } from '../src/monsterSpawns';
import type { Character, Monster, Player } from '../src/entity';
import { World } from '../src/world';

const excludedTerrain = new Set<number>([Terrain.Road, Terrain.Village, Terrain.Bridge, Terrain.Water]);
const apronKinds = ['wolf', 'slime', 'mushroom'] as const;

describe('归桥城城郊怪物规划', () => {
  it.each([20261127, 20261201, 1, 42, 20261203])('种子 %i 的练级道、田野、边角、稀有精英与安全间距', (seed) => {
    const map = generateMap(seed), { spawns, habitats } = new MonsterHabitatPlanner(map).plan(MONSTER_COUNT);
    const houses = map.obstacles.filter(o => o.kind === 'house');
    const villages = villagePositions(map.size), home = villages[0]!;
    const distance = (p: { x: number; z: number }) => Math.hypot(p.x - home.x, p.z - home.z);
    const avg = (list: readonly { x: number; z: number }[]) =>
      list.reduce((sum, p) => sum + distance(p), 0) / list.length;
    expect(MONSTER_COUNT).toBe(446);
    expect(spawns).toHaveLength(MONSTER_COUNT);
    const margin = MONSTER_AGGRO_RADIUS + Math.max(...Object.values(MONSTER_AMBIENT).map(a => a.radius));
    const sites = map.sites!.objects.filter(o => o.kind === 'hearth' || o.kind === 'timber');
    const away = (p: { x: number; z: number }) => sites.every(o => (p.x - o.at.x) ** 2 + (p.z - o.at.z) ** 2 > margin ** 2);
    expect(spawns.every(away)).toBe(true);
    expect([...habitats.values()].every(h => h.points.every(away))).toBe(true);
    for (const spawn of spawns) {
      expect(houses.some(o => spawn.x >= o.x && spawn.x < o.x + o.w
        && spawn.z >= o.z && spawn.z < o.z + o.d), `怪物出生在房屋内：${spawn.x},${spawn.z}`).toBe(false);
      expect(isWalkable(map, spawn.x, spawn.z), `${spawn.kind} ${spawn.level} 级在 ${spawn.x},${spawn.z}`).toBe(true);
    }
    for (const kind of REGULAR_MONSTER_KINDS) {
      expect(spawns.filter(s => s.kind === kind).length, `${kind} 数量`).toBeGreaterThan(10);
    }

    // 新手怪只出现在城郊练级道的 1–6 级段。
    const starters = spawns.filter(s => s.starterVillage);
    expect(starters).toHaveLength(60);
    expect(starters.every(s => s.level <= 6)).toBe(true);
    expect(starters.filter(s => s.kind === 'wolf').every(s => s.level >= 1 && s.level <= 3)).toBe(true);
    expect(starters.filter(s => s.kind === 'slime').every(s => s.level >= 4 && s.level <= 6)).toBe(true);
    expect(starters.some(s => s.level === 6)).toBe(true);

    // 稀有精英：每片田野最外侧一只，固定 20 级；梗怪刷新位只定物种，每格一只，具体哪只在入场时随机抽。
    const rare = spawns.filter(s => s.rare);
    const memeSlots = Object.values(MEME_MONSTER_SLOTS).flat();
    expect(rare).toHaveLength(RARE_ELITE_SPAWNS.length + memeSlots.length);
    for (const entry of RARE_ELITE_SPAWNS) {
      const own = rare.filter(s => s.rareId === entry.id);
      expect(own).toHaveLength(1);
      expect(own[0]).toMatchObject({ kind: entry.kind, level: entry.level, elite: true });
      expect(monsterQuadrant(own[0]!.x, own[0]!.z, home)).toBe(entry.quadrant);
      expect(distance(own[0]!)).toBeGreaterThanOrEqual(230);
      expect(distance(own[0]!)).toBeLessThanOrEqual(268);
    }
    const slots = rare.filter(s => s.memeSlot);
    expect(slots).toHaveLength(memeSlots.length);
    for (const slot of slots) {
      expect(slot).toMatchObject({ elite: true });
      expect(slot.rareId).toBeUndefined();
      expect(monsterQuadrant(slot.x, slot.z, home)).toBe(slot.memeSlot);
      expect(distance(slot)).toBeGreaterThanOrEqual(230);
      expect(distance(slot)).toBeLessThanOrEqual(268);
    }
    // 每个刷新位的物种要能在同象限名册里找到至少两只，否则随机刷新没有意义。
    for (const [quadrant, kinds] of Object.entries(MEME_MONSTER_SLOTS)) {
      for (const kind of new Set(kinds)) {
        const pool = MEME_MONSTER_SPAWNS.filter(e => e.quadrant === quadrant && e.kind === kind);
        expect(pool.length, `${quadrant} ${kind} 名册`).toBeGreaterThanOrEqual(2);
      }
    }

    // 21–30 级固定 80 只待在四角，精锐仍只有少数；稀有精英和梗怪单独统计。
    const elites = spawns.filter(s => s.elite && !s.rare);
    expect(elites.length).toBeGreaterThan(0);
    expect(elites.length).toBeLessThanOrEqual(16);
    const high = spawns.filter(s => s.level >= 21 && !s.rare);
    expect(high).toHaveLength(ELITE_MONSTER_COUNT);
    expect(high.every(s => s.level <= 30 && villages.every(v => Math.hypot(s.x - v.x, s.z - v.z) >= 130))).toBe(true);
    expect(high.filter(s => !s.elite).length).toBeGreaterThan(60);

    // 等级随离城距离递增：练级道 → 田野四种 → 边角。
    const byKind = (kind: string) => spawns.filter(s => s.kind === kind && !s.rare);
    const order = [...apronKinds, 'bull', 'ghost', 'skullGhost', 'demon'] as const;
    for (let i = 1; i < order.length; i++) {
      expect(avg(byKind(order[i]!)), `${order[i]} 应比 ${order[i - 1]} 更远`).toBeGreaterThan(avg(byKind(order[i - 1]!)));
    }
    expect(avg(high)).toBeGreaterThan(avg(byKind('demon')));
    for (const [kind, [min, max]] of Object.entries(MONSTER_APRON_BANDS) as [typeof apronKinds[number], readonly [number, number]][]) {
      expect(byKind(kind).every(s => distance(s) >= min && distance(s) <= max), `${kind} 距离带`).toBe(true);
    }
    for (const [kind, [min, max]] of Object.entries(MONSTER_FIELD_BANDS) as [string, readonly [number, number]][]) {
      const own = spawns.filter(s => s.kind === kind && s.level >= 10 && s.level <= 20 && !s.rare);
      expect(own.every(s => distance(s) >= min && distance(s) <= max), `${kind} 距离带`).toBe(true);
    }

    // 四道城门各有一条完整的 1–9 级练级道，等级越高的种类越靠外。
    for (const gate of MONSTER_GATES) {
      const own = spawns.filter(s => monsterGate(s.x, s.z, home) === gate.id && s.level <= 9);
      for (const kind of apronKinds) expect(own.filter(s => s.kind === kind).length, `${gate.id} ${kind}`).toBeGreaterThanOrEqual(3);
      expect(avg(own.filter(s => s.kind === 'mushroom'))).toBeGreaterThan(avg(own.filter(s => s.kind === 'wolf')));
    }

    // 四片田野都能从 10 级一路打到 20 级。
    for (const quadrant of MONSTER_QUADRANTS) {
      const own = spawns.filter(s => monsterQuadrant(s.x, s.z, home) === quadrant.id && s.level >= 10 && s.level <= 20);
      for (const level of [10, 13, 16, 19, 20]) expect(own.some(s => s.level === level), `${quadrant.id} ${level} 级`).toBe(true);
    }

    for (const [i, point] of spawns.entries()) {
      const habitat = habitats.get(point.habitatId!)!;
      expect(habitat.points).toContainEqual({ x: point.x, z: point.z });
      // 满配额且无人时也必须有可替换位置，不能把固定刷怪变成永久缺怪。
      const alternative = habitat.points.find(p => (p.x !== point.x || p.z !== point.z) && spawns.every((other, j) =>
        i === j || Math.hypot(p.x - other.x, p.z - other.z) >= 8));
      expect(alternative, `没有替换位置：${point.habitatId} (${point.x}, ${point.z})`).toBeDefined();
      for (const v of villages) expect(Math.hypot(point.x - v.x, point.z - v.z)).toBeGreaterThanOrEqual(SAFE_ZONE_RADIUS + 6);
      for (const object of map.sites!.objects) expect(Math.hypot(point.x - object.at.x, point.z - object.at.z)).toBeGreaterThanOrEqual(2);
      const tooClose = spawns.slice(i + 1).find(other => Math.hypot(point.x - other.x, point.z - other.z) < 8);
      expect(tooClose, `驻点过近：${point.x},${point.z}`).toBeUndefined();
    }
    for (const habitat of habitats.values()) {
      expect(habitat.points.some(point => houses.some(o => point.x >= o.x && point.x < o.x + o.w && point.z >= o.z && point.z < o.z + o.d))).toBe(false);
      expect(habitat.points.every(p => isWalkable(map, p.x, p.z)
        && !excludedTerrain.has(map.terrain[Math.floor(p.z) * map.size + Math.floor(p.x)])
        && villages.every(v => Math.hypot(p.x - v.x, p.z - v.z) >= SAFE_ZONE_RADIUS + 6)
        && map.sites!.objects.every(o => Math.hypot(p.x - o.at.x, p.z - o.at.z) >= 2))).toBe(true);
    }
    expect(planMonsterSpawns(map, MONSTER_COUNT)).toEqual(spawns);
  }, 90_000);

  it('归桥城两岸共享配额，城外从练级道向边角分带', () => {
    const map = generateMap(20261127), all = planMonsterSpawns(map, MONSTER_COUNT);
    const banks = ['west', 'east'].map(bank => all.filter(p => riverBank(map, p.x, p.z) === bank));
    expect(banks[0].length + banks[1].length).toBe(MONSTER_COUNT);
    expect(banks.every(list => list.length > 120)).toBe(true);
    const distances = (lo: number, hi: number) => all.filter(s => s.level >= lo && s.level <= hi)
      .map(s => Math.hypot(s.x - 362, s.z - 362));
    const avg = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    expect(avg(distances(1, 9))).toBeLessThan(avg(distances(10, 20)));
    expect(avg(distances(10, 20))).toBeLessThan(avg(distances(21, 30)));
    expect(all.filter(s => s.starterVillage)).toHaveLength(60);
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

  it('限量生成只截取前 N 只，超额请求不增加怪物', () => {
    const planner = new MonsterHabitatPlanner(generateMap(20261127));
    expect(WILD_MONSTER_COUNT).toBe(306);
    for (const count of [0, 58, 120, 121, 305, 306, 307, 366, 367, 446, 500]) {
      const { spawns, habitats } = planner.plan(count);
      expect(spawns).toHaveLength(Math.min(count, MONSTER_COUNT));
      expect(spawns.filter(s => s.starterVillage).length).toBeLessThanOrEqual(60);
      expect(spawns.filter(s => s.elite && !s.rare).length).toBeLessThanOrEqual(16);
      expect(spawns.every(s => habitats.has(s.habitatId!))).toBe(true);
    }
  }, 90_000);

  it('不把小地图的缺额补到其他区域', () => {
    const small = planMonsterSpawns(emptyMap(128), MONSTER_COUNT);
    expect(small.length).toBeLessThanOrEqual(monsterPopulation(1));
    expect(small.filter(s => s.starterVillage === 'tidebound')).toHaveLength(0);
    const closed = emptyMap(256);
    closed.blocked.fill(1);
    expect(planMonsterSpawns(closed, MONSTER_COUNT)).toEqual([]);
    expect(planMonsterSpawns(closed, -1)).toEqual([]);
  });

  it.each(['wolf', 'slime'] as const)('新增 %s 正常结算主线、委托、经验和掉落，60–90 秒后在固定栖息地换点复活', (kind) => {
    const map = generateMap(20261127), plan = planMonsterSpawns(map, MONSTER_COUNT);
    const world = new World(map, () => 0);
    expect(world.spawnMonsters(MONSTER_COUNT)).toBe(plan.length);
    const index = plan.findIndex(s => s.starterVillage === 'stonewatch' && s.kind === kind);
    const point = plan[index]!, monsterId = index + 1;
    const quests = readQuestState({ storyChapter: kind === 'wolf' ? 0 : 1,
      contractLevels: [kind === 'wolf' ? 2 : 5, 10, 10, 10, 10], active: [{ slot: 0, offerId: 1, count: 0 }] }, 10);
    let characterId = 1;
    while (questSnapshot(quests, characterId).offers[0]!.target !== kind) characterId++;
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
    const milli = monsterXpMilli(point.level, false, 10);
    expect(world.getPlayer(player)).toMatchObject({ xp: xp + Math.floor(milli / 1000),
      quests: { xpRemainder: milli % 1000, storyCount: 1, active: [{ count: 1 }] } });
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
  }, 90_000);

  it('稀有精英长冷却重生、刷新公告并额外掉落', () => {
    const map = generateMap(20261127), plan = planMonsterSpawns(map, MONSTER_COUNT);
    const index = plan.findIndex(s => s.rare), point = plan[index]!;
    const entry = MONSTER_RARE_SPAWNS.find(r => r.kind === point.kind)!;
    const world = new World(map, () => 0);
    world.spawnMonsters(MONSTER_COUNT);
    const monsterId = index + 1;
    expect(world.getMonster(monsterId)).toMatchObject({ level: entry.level, monsterKind: entry.kind });
    expect(world.getMonster(monsterId)!.maxHp).toBe(Math.round(monsterMaxHp(entry.kind, entry.level) * 1.6));
    const messages: ServerMsg[] = [];
    const player = world.join('稀有验收', { send: msg => messages.push(msg) }, 0, point, undefined, {}, 'blade_7', {
      characterId: 1, faction: 'stonewatch', appearance: defaultAppearance('male'),
    });
    expect(player).toBeGreaterThan(0);
    // 稀有精英生命很厚，直接用伤害结算击杀，避免低等级测试角色被反打倒地。
    const internals = world as unknown as {
      dealDamage(a: Character, t: Character, n: number, now: number): unknown;
      monstersById: Map<number, Monster>; players: Map<number, Player>;
    };
    const killed = internals.monstersById.get(monsterId)!;
    internals.dealDamage(internals.players.get(player)!, killed, killed.hp, 0);
    world.tick(TICK_MS);
    expect(world.getMonster(monsterId)!.dead).toBe(true);
    const deadline = world.getMonster(monsterId)!.respawnAt;
    expect(deadline - TICK_MS).toBeGreaterThanOrEqual(MONSTER_RARE_RESPAWN_MIN_MS);
    expect(deadline - TICK_MS).toBeLessThanOrEqual(MONSTER_RARE_RESPAWN_MAX_MS);
    let now = TICK_MS;
    for (let i = 0; i < 20; i++) world.tick(now += TICK_MS);
    // 稀有怪沿用精锐掉落，金币再翻一倍。
    expect(messages.some(m => m.t === 'inv' && m.gold >= 6)).toBe(true);
    while (now + TICK_MS < deadline) world.tick(now += TICK_MS);
    expect(world.getMonster(monsterId)!.dead).toBe(true);
    while (world.getMonster(monsterId)!.dead && now < deadline + 10_000) world.tick(now += TICK_MS);
    expect(world.getMonster(monsterId)).toMatchObject({ dead: false, inWorld: true, level: entry.level });
    expect(messages.some(m => m.t === 'systemNotice' && m.text.includes(entry.name))).toBe(true);
  }, 180_000);

  it('裂隙涌动按钟点刷新恶魔，结束后全部移除', () => {
    // 固定墙钟跟着世界时间走，并停在 29 分钟，下一次涌动就在 60 秒后，测试不用等真实时间。
    const map = generateMap(20261127), start = 29 * 60_000;
    let wall = start;
    const world = new World(map, () => 0, undefined, undefined, undefined, undefined, undefined, () => wall);
    world.spawnMonsters(MONSTER_COUNT);
    const messages: ServerMsg[] = [];
    const player = world.join('涌动验收', { send: msg => messages.push(msg) }, 0, { x: 362, z: 362 }, undefined, {}, 'blade_1', {
      characterId: 1, faction: 'stonewatch', appearance: defaultAppearance('male'),
    });
    expect(player).toBeGreaterThan(0);
    const before = world.monsterCount, next = world.scheduleRiftSurge();
    expect(next).toBe(60_000);
    let now = 0;
    const step = () => { now += TICK_MS; wall = start + now; world.tick(now); };
    while (now < next - 1_000) step();
    expect(messages.some(m => m.t === 'systemNotice' && m.text.includes('裂隙涌动'))).toBe(true);
    while (now < next) step();
    expect(world.monsterCount).toBeGreaterThan(before);
    while (now < next + 5 * 60_000 + 10_000) step();
    expect(world.monsterCount).toBe(before);
    expect(messages.some(m => m.t === 'systemNotice' && m.text.includes('平息'))).toBe(true);
  }, 180_000);
});
