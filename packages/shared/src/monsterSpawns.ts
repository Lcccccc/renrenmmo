import { MONSTER_AGGRO_RADIUS, SAFE_ZONE_RADIUS } from './constants';
import { inStarterRegion, isWalkable, mulberry32, riverBank, Terrain, type GameMap, type HouseObstacle } from './map';
import {
  ELITE_MONSTER_COUNT, MEME_MONSTER_SLOTS, MONSTER_AMBIENT, MONSTER_APRON_BANDS, MONSTER_CORNER, MONSTER_FIELD_BANDS,
  MONSTERS, MONSTER_HABITAT_RADIUS, MONSTER_SPAWN_OBJECT_MARGIN, MONSTER_SPAWN_SAFE_MARGIN, MONSTER_SPAWN_SPACING,
  RARE_ELITE_SPAWNS, REGULAR_MONSTER_KINDS, STARTER_DISTANCE_BAND, STARTER_HIGH_LEVEL_MARGIN, STARTER_MONSTERS,
  STARTER_SECTOR_OFFSET, WILD_MONSTER_COUNT,
} from './monsters';
import type { MonsterQuadrantId, RegularMonsterKind } from './monsters';
import type { Point } from './pathfinding';
import { patrolSites, QUEST_INTERACTION_RANGE } from './quests';
import { villageAt, villagePositions, type Faction, type Village } from './villages';
import { bridgeById, habitatCenter, MONSTER_GATES, MONSTER_QUADRANTS, monsterGate, monsterQuadrant, type MonsterGateId } from './worldLayout';

const baseRoster = REGULAR_MONSTER_KINDS.flatMap(kind => Array.from({ length: MONSTERS[kind].baseCount }, () => kind));
const housesByMap = new WeakMap<GameMap, readonly HouseObstacle[]>();
function houseFootprints(map: GameMap): readonly HouseObstacle[] {
  let houses = housesByMap.get(map);
  if (!houses) {
    houses = map.obstacles.filter((obstacle): obstacle is HouseObstacle => obstacle.kind === 'house');
    housesByMap.set(map, houses);
  }
  return houses;
}

export interface MonsterSpawn extends Point {
  kind: RegularMonsterKind;
  level: number;
  /** 仅用于生成规划和验收，不进入实体协议或存档。 */
  starterVillage?: Faction;
  habitatId?: string;
  elite?: true;
  /** 稀有精英：长冷却、刷新公告、掉落与经验加成。 */
  rare?: true;
  /** 稀有精英的驻点编号，用于给梗怪配上专属名字和机制。 */
  rareId?: string;
  /** 梗怪刷新位：每次刷新从同象限同物种的名册里随机抽一只。 */
  memeSlot?: MonsterQuadrantId;
}

/** 城郊每种怪物的总配额，以及其中按「新手怪」统计的数量；1–9 级沿四道城门均分。 */
const starterQuota = (kind: 'wolf' | 'slime'): number => STARTER_MONSTERS.find(entry => entry.kind === kind)!.perVillage * 2;
const APRON_QUOTAS = [
  { kind: 'wolf' as const, levels: [1, 2, 3], total: MONSTERS.wolf.count + starterQuota('wolf'), starter: starterQuota('wolf') },
  { kind: 'slime' as const, levels: [4, 5, 6], total: MONSTERS.slime.count + starterQuota('slime'), starter: starterQuota('slime') },
  { kind: 'mushroom' as const, levels: [7, 8, 9], total: MONSTERS.mushroom.count, starter: 0 },
];
/** 11–20 级四片田野：每片都从 10 级走到 20 级。 */
const FIELD_QUOTAS = [
  { kind: 'bull' as const, levels: [10, 11, 12], perQuadrant: 16 },
  { kind: 'ghost' as const, levels: [13, 14, 15], perQuadrant: 16 },
  { kind: 'skullGhost' as const, levels: [16, 17, 18], perQuadrant: 18 },
  { kind: 'demon' as const, levels: [19, 20], perQuadrant: 12 },
];

function splitQuota(total: number, parts: number): number[] {
  const base = Math.floor(total / parts), extra = total - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < extra ? 1 : 0));
}

/** 单个栖息地保留的候选点数：重生随机取点足够，也避免几十个分区各存几万个格子。 */
const HABITAT_POINTS = 2400;
/** 距离带两侧的兜底余量，带里挤不下时允许稍微外溢。 */
const widen = ([min, max]: readonly [number, number], margin = 8): [number, number] => [min - margin, max + margin];

/** 固定候选区域不随驻点移动，避免连续重生后逐渐漂出生态区。 */
export interface MonsterHabitat {
  readonly id: string;
  readonly points: readonly Point[];
  readonly starterVillage?: Faction;
}

export interface MonsterSpawnPlan {
  spawns: MonsterSpawn[];
  habitats: ReadonlyMap<string, MonsterHabitat>;
}

/** 初始化阶段计算陆路连通区域；不允许把跨桥练级点算作村外补充。 */
function reachableLand(map: GameMap, village: Village): Uint8Array {
  const { size } = map;
  const seen = new Uint8Array(size * size);
  const queue = new Int32Array(size * size);
  let read = 0, write = 0;
  const visit = (x: number, z: number) => {
    if (x < 0 || z < 0 || x >= size || z >= size) return;
    const key = z * size + x;
    if (seen[key] || !isWalkable(map, x + .5, z + .5) || map.terrain[key] === Terrain.Bridge || map.terrain[key] === Terrain.Water) return;
    seen[key] = 1;
    queue[write++] = key;
  };
  visit(Math.floor(village.x), Math.floor(village.z));
  while (read < write) {
    const key = queue[read++], x = key % size, z = Math.floor(key / size);
    visit(x - 1, z); visit(x + 1, z); visit(x, z - 1); visit(x, z + 1);
  }
  return seen;
}

// 林场允许追击和阵营冲突。初始驻点与重生候选要给正在劳动的玩家留出巡逻和索敌距离。
const workMargin = MONSTER_AGGRO_RADIUS + Math.max(...Object.values(MONSTER_AMBIENT).map(a => a.radius)) + 1;
function validSpawn(map: GameMap, villages: readonly Village[], point: Point): boolean {
  const terrain = map.terrain[Math.floor(point.z) * map.size + Math.floor(point.x)];
  return isWalkable(map, point.x, point.z)
    && riverBank(map, point.x, point.z) !== 'island'
    && (!map.expansion || Math.abs(point.x - map.size / 2) > 96 ||
      map.bridges.every(b => Math.hypot(point.x - b.x - b.w / 2, point.z - b.z - b.d / 2) >= (b.id === 'middle' ? 46 : 28)))
    && !houseFootprints(map).some(house => point.x >= house.x && point.x < house.x + house.w
      && point.z >= house.z && point.z < house.z + house.d)
    && terrain !== Terrain.Road && terrain !== Terrain.Village && terrain !== Terrain.Bridge && terrain !== Terrain.Water
    && villages.every(v => Math.hypot(point.x - v.x, point.z - v.z) >= SAFE_ZONE_RADIUS + MONSTER_SPAWN_SAFE_MARGIN)
    && (map.sites?.objects ?? []).every(o => {
      const margin = o.kind === 'hearth' || o.kind === 'timber' ? workMargin : MONSTER_SPAWN_OBJECT_MARGIN;
      return (point.x - o.at.x) ** 2 + (point.z - o.at.z) ** 2 >= margin ** 2;
    });
}

function starterSpawns(map: GameMap, villages: readonly Village[], limit: number, seed: number): MonsterSpawn[] {
  const placed: MonsterSpawn[] = [];
  if (limit <= 0) return placed;
  const city = villages.length > 1 && villages[0].name === '归桥城';
  for (const village of villages) {
    const reachable = reachableLand(map, village);
    const random = mulberry32(seed ^ (village.faction === 'stonewatch' ? 17 : 31));
    for (const config of STARTER_MONSTERS) for (const side of [-1, 1]) {
      const quota = Math.min(config.perVillage / 2, limit - placed.length);
      if (quota <= 0) return placed;
      // 并城后两脉共用一个城心，把外圈半径放宽到约百米，避免 60 只城郊怪挤在同一条环带里没有替换驻点。
      const minRadius = city ? 54 : config.minRadius;
      const preferredRadius = city ? 66 : config.preferredRadius;
      const maxRadius = city ? (config.kind === 'wolf' ? 96 : 104) : config.maxRadius;
      const candidates: (Point & { distance: number; priority: number; random: number })[] = [];
      for (let z = Math.max(0, Math.floor(village.z - maxRadius)); z < Math.min(map.size, village.z + maxRadius); z++) {
        for (let x = Math.max(0, Math.floor(village.x - maxRadius)); x < Math.min(map.size, village.x + maxRadius); x++) {
          const point = { x: x + .5, z: z + .5 };
          const distance = Math.hypot(point.x - village.x, point.z - village.z);
          const northSouth = (point.z - village.z) * side;
          const terrain = map.terrain[z * map.size + x];
          if (!reachable[z * map.size + x] || distance < minRadius || distance > maxRadius
            || northSouth < STARTER_SECTOR_OFFSET || terrain === Terrain.Road || terrain === Terrain.Village
            || (city && (village.faction === 'stonewatch' ? point.x > village.x : point.x < village.x))
            || !validSpawn(map, villages, point)) continue;
          candidates.push({ ...point, distance,
            priority: distance <= preferredRadius && northSouth >= distance * .5 ? 0 : 1,
            random: random(),
          });
        }
      }
      // 先用南北扇区和近距离分层，再用种子随机挑点，避免填满配额却把怪都放到远处。
      candidates.sort((a, b) => a.priority - b.priority
        || Math.floor(a.distance / STARTER_DISTANCE_BAND) - Math.floor(b.distance / STARTER_DISTANCE_BAND)
        || a.random - b.random || a.z - b.z || a.x - b.x);
      const definition = MONSTERS[config.kind];
      const levels = definition.maxLevel - definition.minLevel + 1;
      const perLevel = config.perVillage / 2 / levels;
      let selected = 0;
      // 先给各等级留出完整距离带，避免三档都挤在最内圈，重生时只剩一格可选。
      for (let offset = 0; offset < levels && selected < quota; offset++) {
        const min = minRadius + (maxRadius - minRadius) * offset / levels;
        const max = minRadius + (maxRadius - minRadius) * (offset + 1) / levels;
        let inLevel = 0;
        for (const point of candidates) {
          if (point.distance < min || point.distance > max
            || placed.some(p => distance(p, point) < MONSTER_SPAWN_SPACING)) continue;
          placed.push({ x: point.x, z: point.z, kind: config.kind,
            level: definition.minLevel + offset, starterVillage: village.faction });
          selected++;
          if (++inLevel === perLevel || selected === quota) break;
        }
      }
      }
  }
  return placed;
}

function monsterAnchors(map: GameMap): Record<RegularMonsterKind, Point> {
  const landmark = (kind: 'forest' | 'meadow' | 'ruins' | 'outpost', fallback: Point) =>
    map.landmarks.find(site => site.kind === kind) ?? fallback;
  const size = map.size;
  const forest = landmark('forest', { x: size * .25, z: size * .25 });
  const meadow = landmark('meadow', { x: size * .35, z: size * .75 });
  const ruins = landmark('ruins', { x: size * .84, z: size * .5 });
  const outpost = landmark('outpost', { x: size * .58, z: size * .5 });
  return {
    wolf: forest, slime: { x: meadow.x + 28, z: meadow.z - 18 },
    mushroom: { x: forest.x + 20, z: forest.z + 20 }, bull: meadow,
    ghost: ruins, skullGhost: { x: ruins.x - 15, z: ruins.z + 34 },
    demon: { x: outpost.x + 20, z: outpost.z - 45 },
  };
}

/** 陆路连通性和静态候选格只在初始化时计算，安全区边界与怪物寻路一致。 */
export class MonsterHabitatPlanner {
  private readonly villages: Village[];
  private readonly land: Int32Array;
  private readonly points: Point[] = [];
  private capitalPlan?: { seed: number; plan: MonsterSpawnPlan };

  constructor(private readonly map: GameMap) {
    this.villages = villagePositions(map.size);
    this.land = new Int32Array(map.size * map.size);
    const depot = map.bridges.length ? patrolSites(map).northBridge : null;
    // 普通怪的最远巡逻点与箱边之间仍留出索敌距离。这里照常允许追击和 PvP。
    const depotMargin = QUEST_INTERACTION_RANGE + workMargin;
    const queue = new Int32Array(this.land.length);
    for (let key = 0; key < this.land.length; key++) {
      const x = key % map.size, z = Math.floor(key / map.size);
      if (!isWalkable(map, x + .5, z + .5) || map.terrain[key] === Terrain.Water || map.terrain[key] === Terrain.Bridge
        || villageAt(this.villages, x + .5, z + .5)) this.land[key] = -1;
      else if (!map.expansion && (!depot || Math.hypot(x + .5 - depot.x, z + .5 - depot.z) >= depotMargin) &&
        validSpawn(map, this.villages, { x: x + .5, z: z + .5 })) this.points.push({ x: x + .5, z: z + .5 });
    }
    let component = 0;
    for (let key = 0; key < this.land.length; key++) {
      if (this.land[key] !== 0) continue;
      component++;
      let read = 0, write = 1;
      queue[0] = key; this.land[key] = component;
      const visit = (x: number, z: number) => {
        if (x < 0 || z < 0 || x >= map.size || z >= map.size) return;
        const next = z * map.size + x;
        if (this.land[next] !== 0) return;
        this.land[next] = component; queue[write++] = next;
      };
      while (read < write) {
        const current = queue[read++], x = current % map.size, z = Math.floor(current / map.size);
        visit(x - 1, z); visit(x + 1, z); visit(x, z - 1); visit(x, z + 1);
      }
    }
  }

  private component(point: Point): number {
    if (point.x < 0 || point.z < 0 || point.x >= this.map.size || point.z >= this.map.size) return -1;
    return this.land[Math.floor(point.z) * this.map.size + Math.floor(point.x)];
  }

  /** 手动放置的怪物也使用固定区域，不能把每次重生的新驻点当成区域中心。 */
  local(point: Point): MonsterHabitat {
    if (this.map.expansion) {
      const side = riverBank(this.map, point.x, point.z);
      const core = inStarterRegion(this.map, point.x, point.z);
      const points: Point[] = [];
      for (let z = Math.max(1, Math.floor(point.z - MONSTER_HABITAT_RADIUS));
        z <= Math.min(this.map.size - 2, point.z + MONSTER_HABITAT_RADIUS); z++) {
        for (let x = Math.max(1, Math.floor(point.x - MONSTER_HABITAT_RADIUS));
          x <= Math.min(this.map.size - 2, point.x + MONSTER_HABITAT_RADIUS); x++) {
          const candidate = { x: x + .5, z: z + .5 };
          if (distance(candidate, point) <= MONSTER_HABITAT_RADIUS &&
            inStarterRegion(this.map, candidate.x, candidate.z) === core &&
            this.component(candidate) === this.component(point) && this.component(point) > 0 &&
            riverBank(this.map, candidate.x, candidate.z) === side && validSpawn(this.map, this.villages, candidate))
            points.push(candidate);
        }
      }
      return { id: `local:${point.x}:${point.z}`, points: shuffled(points, mulberry32(this.map.seed ^ 0x6a09e667)) };
    }
    const component = this.component(point);
    return { id: `local:${point.x}:${point.z}`, points: shuffled(this.points.filter(p => component > 0
      && this.component(p) === component && distance(p, point) <= MONSTER_HABITAT_RADIUS), mulberry32(this.map.seed ^ 0x6a09e667)) };
  }

  plan(count: number, seed = this.map.seed): MonsterSpawnPlan {
    if (!Number.isSafeInteger(count) || count <= 0) return { spawns: [], habitats: new Map() };
    if (this.map.expansion) return this.planExpanded(count, seed);
    const habitats = new Map<string, MonsterHabitat>();
    const roster = baseRoster.slice(0, count);
    const starters = starterSpawns(this.map, this.villages, count - roster.length, seed);
    const placed: Point[] = [...starters], wild: MonsterSpawn[] = [];
    const anchors = monsterAnchors(this.map), random = mulberry32(seed ^ 0x9e3779b9);
    let rosterIndex = 0;
    for (const kind of REGULAR_MONSTER_KINDS) {
      const quota = roster.filter(entry => entry === kind).length;
      if (!quota) continue;
      const definition = MONSTERS[kind];
      const candidates = shuffled(this.points.filter(p => distance(p, anchors[kind]) <= MONSTER_HABITAT_RADIUS), random);
      const regions = new Map<number, Point[]>();
      for (const point of candidates) {
        const component = this.component(point);
        if (!regions.has(component)) regions.set(component, []);
        regions.get(component)!.push(point);
      }
      for (const [component, points] of regions) {
        const id = `wild:${kind}:${component}`;
        habitats.set(id, { id, points });
      }
      let selected = 0;
      for (const point of candidates) {
        if (placed.some(p => distance(p, point) < MONSTER_SPAWN_SPACING)
          || (definition.minLevel >= 7 && starters.some(p => distance(p, point) < STARTER_HIGH_LEVEL_MARGIN))) continue;
        placed.push(point);
        wild.push({ ...point, kind, level: definition.minLevel + (rosterIndex + selected) % (definition.maxLevel - definition.minLevel + 1),
          habitatId: `wild:${kind}:${this.component(point)}` });
        if (++selected === quota) break;
      }
      rosterIndex += quota;
    }

    for (const village of this.villages) for (const config of STARTER_MONSTERS) for (const side of [-1, 1]) {
      const own = starters.filter(p => p.starterVillage === village.faction && p.kind === config.kind && Math.sign(p.z - village.z) === side);
      const levels = [...new Set(own.map(p => p.level))].sort((a, b) => a - b);
      const ranges = levels.map(level => {
        const distances = own.filter(p => p.level === level).map(p => distance(p, village));
        return { min: Math.min(...distances), max: Math.max(...distances) };
      });
      for (const [i, level] of levels.entries()) {
        const min = i === 0 ? config.minRadius : (ranges[i - 1].max + ranges[i].min) / 2;
        const max = i === levels.length - 1 ? config.maxRadius : (ranges[i].max + ranges[i + 1].min) / 2;
        const members = own.filter(p => p.level === level);
        for (const component of new Set(members.map(p => this.component(p)))) {
          const id = `starter:${village.faction}:${config.kind}:${side}:${level}:${component}`;
          const points = shuffled(this.points.filter(p => this.component(p) === component && component > 0
            && (p.z - village.z) * side >= STARTER_SECTOR_OFFSET && distance(p, village) >= min && distance(p, village) <= max), random);
          habitats.set(id, { id, points, starterVillage: village.faction });
          for (const member of members) if (this.component(member) === component) member.habitatId = id;
        }
      }
    }
    const elites: MonsterSpawn[] = [];
    const eliteLimit = count - wild.length - starters.length;
    const bridge = bridgeById(this.map, 'middle');
    if (this.villages.length === 2 && bridge && eliteLimit > 0) {
      const groups = [
        { side: 'west', band: 25, anchor: { x: Math.round(this.map.size * .64), z: Math.round(this.map.size * .2) } },
        { side: 'east', band: 25, anchor: { x: Math.round(this.map.size * .78), z: Math.round(this.map.size * .2) } },
        { side: 'west', band: 30, anchor: { x: Math.round(this.map.size * .64), z: Math.round(this.map.size * .8) } },
        { side: 'east', band: 30, anchor: { x: Math.round(this.map.size * .78), z: Math.round(this.map.size * .8) } },
      ] as const;
      for (const group of groups) {
        const candidates = shuffled(this.points.filter(point =>
          distance(point, group.anchor) <= 28 &&
          this.villages.every(v => distance(point, v) >= 84) &&
          (group.side === 'west' ? point.x < bridge.x - 3 : point.x > bridge.x + bridge.w + 3)), random);
        let level = group.band - 4;
        for (const point of candidates) {
          if (elites.length >= eliteLimit || level > group.band) break;
          if (placed.some(other => distance(other, point) < MONSTER_SPAWN_SPACING)) continue;
          const component = this.component(point);
          const kind: RegularMonsterKind = group.band === 25
            ? (level % 2 ? 'ghost' : 'skullGhost')
            : (level % 2 ? 'skullGhost' : 'demon');
          const habitatId = `elite:${group.side}:${group.band}:${component}`;
          if (!habitats.has(habitatId)) habitats.set(habitatId, { id: habitatId,
            points: candidates.filter(candidate => this.component(candidate) === component) });
          placed.push(point);
          elites.push({ ...point, kind, level, habitatId, elite: true });
          level++;
        }
      }
    }
    return { spawns: [...wild, ...starters, ...elites], habitats };
  }

  private planExpanded(count: number, seed: number): MonsterSpawnPlan {
    if (this.villages.length === 2 && this.villages[0]!.name === '归桥城') return this.planCapital(count, seed);
    return this.planExpandedLegacy(count, seed);
  }

  /**
   * 归桥城：全部怪物围绕唯一的新手城分布。
   * - 四道城门各一条 1–9 级练级道，等级越高的种类离城越远；
   * - 城外四片田野各从 10 级走到 20 级，四角是 21–30 级边地，东西两岸均分；
   * - 每片田野最外侧驻一只稀有精英，长冷却、刷新公告，计入原有配额。
   */
  private planCapital(count: number, seed: number): MonsterSpawnPlan {
    if (!this.capitalPlan || this.capitalPlan.seed !== seed) {
      const full = this.buildCapitalPlan(seed);
      this.capitalPlan = { seed, plan: full };
    }
    const full = this.capitalPlan.plan;
    return { spawns: full.spawns.slice(0, Math.min(count, full.spawns.length)), habitats: full.habitats };
  }

  private buildCapitalPlan(seed: number): MonsterSpawnPlan {
    const home = this.villages[0]!, size = this.map.size;
    const habitats = new Map<string, MonsterHabitat>();
    const spawns: MonsterSpawn[] = [];
    const placed: Point[] = [];
    const cache = new Map<string, MonsterHabitat[]>();
    const near = (point: Point, margin = MONSTER_SPAWN_SPACING) =>
      placed.some(p => (p.x - point.x) ** 2 + (p.z - point.z) ** 2 < margin * margin);

    /** 扫描矩形里的合法候选格；只收陆路连通区域内、能直接走到的点。 */
    const scan = (minX: number, minZ: number, maxX: number, maxZ: number): Point[] => {
      const points: Point[] = [];
      for (let z = Math.max(0, Math.floor(minZ)); z < Math.min(size, Math.ceil(maxZ)); z++) {
        for (let x = Math.max(0, Math.floor(minX)); x < Math.min(size, Math.ceil(maxX)); x++) {
          if (this.land[z * size + x] <= 0) continue;
          const point = { x: x + .5, z: z + .5 };
          if (validSpawn(this.map, this.villages, point)) points.push(point);
        }
      }
      return points;
    };

    /** 同一区域按陆路连通分量切成若干栖息地；重生不能跨河。 */
    const zoneHabitats = (key: string, points: Point[]): MonsterHabitat[] => {
      const cached = cache.get(key);
      if (cached) return cached;
      const byComponent = new Map<number, Point[]>();
      for (const point of shuffled(points, mulberry32(seed ^ hashId(key)))) {
        const component = this.component(point);
        const list = byComponent.get(component);
        if (list) list.push(point); else byComponent.set(component, [point]);
      }
      const list = [...byComponent.entries()].map(([component, points]) => {
        const habitat: MonsterHabitat = { id: `${key}:${component}`, points: points.slice(0, HABITAT_POINTS) };
        habitats.set(habitat.id, habitat);
        return habitat;
      });
      cache.set(key, list);
      return list;
    };

    /**
     * 在区域里按配额铺怪，东西两岸轮流取点，保证一岸不会被另一岸抢空。
     * `preferred` 是等级距离带：先在这条带里铺，带里实在没位置时再用整个区域兜底。
     */
    const placeZone = (key: string, points: Point[], roster: readonly { kind: RegularMonsterKind; level: number }[],
      quota: number, extra?: (spawn: MonsterSpawn) => void, preferred?: (point: Point) => boolean): void => {
      if (quota <= 0) return;
      const list = zoneHabitats(key, points);
      const cursors = list.map(() => 0);
      let remaining = quota, index = 0, pass = 0;
      while (remaining > 0) {
        let progress = false;
        for (let i = 0; i < list.length && remaining > 0; i++) {
          const habitat = list[i]!, candidates = habitat.points;
          let at = -1;
          for (let j = cursors[i]!; j < candidates.length; j++) {
            const candidate = candidates[j]!;
            if (near(candidate) || (pass === 0 && preferred && !preferred(candidate))) continue;
            at = j; break;
          }
          if (at < 0) { cursors[i] = candidates.length; continue; }
          cursors[i] = at + 1;
          const point = candidates[at]!;
          const entry = roster[index++ % roster.length]!;
          const spawn: MonsterSpawn = { ...point, kind: entry.kind, level: entry.level, habitatId: habitat.id };
          extra?.(spawn);
          placed.push(point);
          spawns.push(spawn);
          remaining--; progress = true;
        }
        if (progress) continue;
        if (pass === 0 && preferred) { pass = 1; cursors.fill(0); continue; }
        break;
      }
      if (remaining > 0) throw new Error('无法安置怪物 ' + key);
    };

    const radius = (point: Point) => Math.hypot(point.x - home.x, point.z - home.z);
    const pool = scan(home.x - 272, home.z - 272, home.x + 272, home.z + 272);
    const byGate = new Map<MonsterGateId, Point[]>(), byQuadrant = new Map<MonsterQuadrantId, Point[]>();
    for (const point of pool) {
      const gate = monsterGate(point.x, point.z, home), quadrant = monsterQuadrant(point.x, point.z, home);
      const gates = byGate.get(gate), quadrants = byQuadrant.get(quadrant);
      if (gates) gates.push(point); else byGate.set(gate, [point]);
      if (quadrants) quadrants.push(point); else byQuadrant.set(quadrant, [point]);
    }
    const band = (point: Point, [min, max]: readonly [number, number]) => {
      const r = radius(point);
      return r >= min && r <= max;
    };

    for (const [index, gate] of MONSTER_GATES.entries()) {
      const points = byGate.get(gate.id) ?? [];
      for (const config of APRON_QUOTAS) {
        const quota = splitQuota(config.total, MONSTER_GATES.length)[index]!;
        let starters = splitQuota(config.starter, MONSTER_GATES.length)[index]!;
        placeZone(`apron:${gate.id}:${config.kind}`, points.filter(p => band(p, widen(MONSTER_APRON_BANDS[config.kind]))),
          config.levels.map(level => ({ kind: config.kind, level })), quota, spawn => {
            if (starters <= 0) return;
            starters--;
            spawn.starterVillage = riverBank(this.map, spawn.x, spawn.z) === 'east' ? 'tidebound' : 'stonewatch';
          }, point => band(point, MONSTER_APRON_BANDS[config.kind]));
      }
    }

    for (const quadrant of MONSTER_QUADRANTS) {
      const points = byQuadrant.get(quadrant.id) ?? [];
      for (const config of FIELD_QUOTAS) {
        // 田野里属于稀有精英和梗怪刷新位的格子都在下面单独放置，按实际数量扣减配额。
        const rare = RARE_ELITE_SPAWNS.filter(entry => entry.quadrant === quadrant.id && entry.kind === config.kind).length +
          MEME_MONSTER_SLOTS[quadrant.id].filter(kind => kind === config.kind).length;
        const [min, max] = MONSTER_FIELD_BANDS[config.kind];
        placeZone(`field:${quadrant.id}:${config.kind}`, points.filter(p => band(p, widen([min, max]))),
          config.levels.map(level => ({ kind: config.kind, level })), config.perQuadrant - rare,
          undefined, point => band(point, [min, max]));
      }
    }

    for (const rare of RARE_ELITE_SPAWNS) {
      const points = (byQuadrant.get(rare.quadrant) ?? []).filter(p => band(p, [230, 268]));
      placeZone(`rare:${rare.id}`, points, [{ kind: rare.kind, level: rare.level }], 1, spawn => {
        spawn.rare = true;
        spawn.rareId = rare.id;
        spawn.elite = true;
      });
    }

    // 梗怪刷新位只定物种，具体哪只梗怪在入场和每次重生时随机抽，位置也随栖息地随机点变化。
    for (const quadrant of MONSTER_QUADRANTS) {
      const points = (byQuadrant.get(quadrant.id) ?? []).filter(p => band(p, [230, 268]));
      MEME_MONSTER_SLOTS[quadrant.id].forEach((kind, slot) => {
        placeZone(`meme:${quadrant.id}:${slot}`, points, [{ kind, level: 23 }], 1, spawn => {
          spawn.rare = true;
          spawn.memeSlot = quadrant.id;
          spawn.elite = true;
        });
      });
    }

    const eliteRandom = mulberry32(seed ^ 0x21e1a7e5), copies = Math.round(ELITE_MONSTER_COUNT / 10);
    const corners = new Map<string, Point[]>();
    for (const id of ['nw', 'ne', 'sw', 'se'] as const) {
      const x = home.x + (id.endsWith('e') ? MONSTER_CORNER.east : -MONSTER_CORNER.east);
      const z = home.z + (id.startsWith('s') ? MONSTER_CORNER.south : -MONSTER_CORNER.north);
      corners.set(id, scan(x - MONSTER_CORNER.radius, z - MONSTER_CORNER.radius,
        x + MONSTER_CORNER.radius, z + MONSTER_CORNER.radius)
        .filter(p => Math.hypot(p.x - x, p.z - z) <= MONSTER_CORNER.radius));
    }
    for (let level = 21; level <= 30; level++) {
      const kind: RegularMonsterKind = level <= 25 ? (level % 2 ? 'ghost' : 'skullGhost') : (level % 2 ? 'skullGhost' : 'demon');
      const ids = level <= 25 ? ['nw', 'ne'] : ['sw', 'se'];
      for (let copy = 0; copy < copies; copy++) {
        const elite = eliteRandom() < 0.1;
        const id = ids[copy % 2]!;
        placeZone(`corner:${id}:${level <= 25 ? 25 : 30}`, corners.get(id) ?? [], [{ kind, level }], 1,
          spawn => { if (elite) spawn.elite = true; });
      }
    }
    return { spawns, habitats };
  }

  private planExpandedLegacy(count: number, seed: number): MonsterSpawnPlan {
    const habitats = new Map<string, MonsterHabitat>();
    const starters = starterSpawns(this.map, this.villages, Math.max(0, count - WILD_MONSTER_COUNT), seed);
    const capital = this.villages[0]?.name === '归桥城';
    for (const v of this.villages) for (const config of STARTER_MONSTERS) for (const side of [-1, 1]) {
      const own = starters.filter(s => s.starterVillage === v.faction && s.kind === config.kind
        && Math.sign(s.z - v.z) === side);
      const levels = [...new Set(own.map(s => s.level))].sort((a, b) => a - b);
      const ranges = levels.map(level => {
        const distances = own.filter(s => s.level === level).map(s => distance(s, v));
        return { min: Math.min(...distances), max: Math.max(...distances) };
      });
      const outerRadius = capital ? (config.kind === 'wolf' ? 96 : 104) : config.maxRadius;
      for (const [i, level] of levels.entries()) {
        const min = i === 0 ? 0 : (ranges[i - 1].max + ranges[i].min) / 2;
        const max = i === levels.length - 1 ? outerRadius : (ranges[i].max + ranges[i + 1].min) / 2;
        const members = own.filter(s => s.level === level);
        const representative = members[0];
        const id = ['starter', v.faction, config.kind, side, level].join(':');
        const points = this.candidates(v, outerRadius, p =>
          (p.z - v.z) * side >= STARTER_SECTOR_OFFSET
          && distance(p, v) >= min && distance(p, v) <= max
          && (!capital || (v.faction === 'stonewatch' ? p.x <= v.x : p.x >= v.x))
          && this.component(p) === this.component(representative));
        habitats.set(id, { id, starterVillage: v.faction,
          points: [...members.map(({ x, z }) => ({ x, z })), ...shuffled(points, mulberry32(seed ^ hashId(id))).slice(0, 1200)]
            .filter((p, index, list) => list.findIndex(q => q.x === p.x && q.z === p.z) === index) });
        for (const member of members) member.habitatId = id;
      }
    }

    const spawns: MonsterSpawn[] = [];
    const turns = new Map<number, number>();
    const cursors = new Map<string, number>();
    const place = (kind: RegularMonsterKind, level: number, elite = false) => {
      // 8、9 级各五只，奇数余量交给不同的岸。
      const turn = turns.get(level) ?? (level === 9 ? 1 : 0);
      turns.set(level, turn + 1);
      const bank = turn % 2, v = this.villages[bank];
      const side = bank ? 'east' : 'west';
      const anchor = habitatCenter(v, kind, level);
      const band = elite ? 'elite:' + (level <= 25 ? 25 : 30) : kind;
      const tier = level <= 10 ? 'valley' : level <= 20 ? 'frontier' : 'outer';
      const id = [tier, band, side].join(':');
      let habitat = habitats.get(id);
      if (!habitat) {
        const radius = capital ? 84 : (level <= 10 ? 32 : MONSTER_HABITAT_RADIUS);
        const points = this.candidates(anchor, radius, p =>
          riverBank(this.map, p.x, p.z) === side && this.component(p) > 0 &&
          (level <= 10 ? inStarterRegion(this.map, p.x, p.z) : (level >= 21 ? distance(p, v) >= 130 : distanceFromStarter(this.map, p) >= 60)));
        const candidates = shuffled(points, mulberry32(seed ^ hashId(id)));
        const component = candidates.length ? this.component(candidates[0]) : -1;
        habitat = { id, points: candidates.filter(p => this.component(p) === component).slice(0, capital ? 6400 : 640) };
        habitats.set(id, habitat);
      }
      for (let i = cursors.get(id) ?? 0; i < habitat.points.length; i++) {
        const point = habitat.points[i];
        if (starters.some(s => distance(s, point) < (level >= 7 ? STARTER_HIGH_LEVEL_MARGIN : MONSTER_SPAWN_SPACING)) ||
          spawns.some(s => distance(s, point) < MONSTER_SPAWN_SPACING)) continue;
        cursors.set(id, i + 1);
        spawns.push({ ...point, kind, level, habitatId: id, ...(elite && { elite: true as const }) });
        return;
      }
      throw new Error('无法安置怪物 ' + id);
    };

    // 等级顺序保持原有逐级配额，不再生成小图后平移旧驻点。
    for (const [i, kind] of baseRoster.entries()) {
      const def = MONSTERS[kind];
      const level = def.minLevel + i % (def.maxLevel - def.minLevel + 1);
      for (let copy = 0; copy < def.count / def.baseCount && spawns.length < count; copy++) place(kind, level);
    }
    spawns.push(...starters);
    // 21–30 级仍维持原来的总配额，但真正带「精锐」标记的只有其中约一成；普通高阶怪混在边地。
    const eliteRandom = mulberry32(seed ^ 0x21e1a7e5);
    for (let level = 21; level <= 30; level++) {
      const kind = level <= 25 ? (level % 2 ? 'ghost' : 'skullGhost') : (level % 2 ? 'skullGhost' : 'demon');
      for (let copy = 0; copy < ELITE_MONSTER_COUNT / 10; copy++) {
        if (spawns.length >= count) break;
        const elite = eliteRandom() < 0.1;
        place(kind, level, elite);
      }
    }
    // 同一片栖息地里偶尔混进一两只明显高几级的怪，让低阶区也有压迫感和偶然性。
    const mixRandom = mulberry32(seed ^ 0x5eed1e);
    const groups = new Map<string, MonsterSpawn[]>();
    for (const spawn of spawns) {
      if (spawn.elite) continue;
      const group = groups.get(spawn.habitatId!);
      if (group) group.push(spawn); else groups.set(spawn.habitatId!, [spawn]);
    }
    for (const [id, group] of groups) {
      if (group.length < 3) continue;
      const roll = mixRandom();
      if (roll > 0.42) continue;
      const picks = group.slice().sort((a, b) => hashId(id + a.x + ':' + a.z) - hashId(id + b.x + ':' + b.z));
      const countToPromote = group.length >= 12 && roll < 0.16 ? 2 : 1;
      let promoted = 0;
      for (const spawn of picks) {
        if (promoted >= countToPromote) break;
        if (spawn.starterVillage && spawn.level >= 9) continue;
        const jump = 3 + Math.floor(mixRandom() * 6);
        const nextLevel = Math.min(spawn.starterVillage ? 15 : 30, spawn.level + jump);
        // 非城郊怪被拉高到 7 级以上时，仍要给新手区留出安全间距。
        if (!spawn.starterVillage && nextLevel >= 7
          && starters.some(s => distance(s, spawn) < STARTER_HIGH_LEVEL_MARGIN)) continue;
        spawn.level = nextLevel;
        promoted++;
      }
    }
    return { spawns, habitats };
  }

  private candidates(center: Point, radius: number, accepts: (p: Point) => boolean): Point[] {
    const points: Point[] = [];
    for (let z = Math.floor(center.z - radius); z <= center.z + radius; z++) {
      for (let x = Math.floor(center.x - radius); x <= center.x + radius; x++) {
        const point = { x: x + .5, z: z + .5 };
        if (distance(center, point) <= radius && accepts(point) && validSpawn(this.map, this.villages, point)) points.push(point);
      }
    }
    return points;
  }
}

function distanceFromStarter(map: GameMap, p: Point): number {
  return Math.min(...map.expansion!.starters.map(r => Math.hypot(
    Math.max(r.x - p.x, 0, p.x - r.x - r.w), Math.max(r.z - p.z, 0, p.z - r.z - r.d))));
}

function hashId(id: string): number {
  let value = 2166136261;
  for (const char of id) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return value >>> 0;
}

function distance(a: Point, b: Point): number { return Math.hypot(a.x - b.x, a.z - b.z); }

function shuffled(points: Point[], random: () => number): Point[] {
  for (let i = points.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [points[i], points[j]] = [points[j], points[i]];
  }
  return points;
}

/** 不足的配额如实返回，不跨生态区或河流补点。 */
export function planMonsterSpawns(map: GameMap, count: number, seed = map.seed): MonsterSpawn[] {
  if (!Number.isSafeInteger(count) || count <= 0) return [];
  return new MonsterHabitatPlanner(map).plan(count, seed).spawns;
}
