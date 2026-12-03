import {
  isWalkable, MONSTERS, MONSTER_SPAWN_OBJECT_MARGIN, MONSTER_SPAWN_SAFE_MARGIN, MONSTER_SPAWN_SPACING,
  mulberry32, REGULAR_MONSTER_KINDS, SAFE_ZONE_RADIUS, STARTER_DISTANCE_BAND, STARTER_HIGH_LEVEL_MARGIN,
  STARTER_MONSTERS, STARTER_SECTOR_OFFSET, Terrain, villagePositions,
} from '@mmo/shared';
import type { Faction, GameMap, Point, RegularMonsterKind, Village } from '@mmo/shared';

export interface MonsterSpawn extends Point {
  kind: RegularMonsterKind;
  level: number;
  /** 仅用于生成规划和验收，不进入实体协议或存档。 */
  starterVillage?: Faction;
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

function validSpawn(map: GameMap, villages: readonly Village[], point: Point): boolean {
  return isWalkable(map, point.x, point.z)
    && villages.every(v => Math.hypot(point.x - v.x, point.z - v.z) >= SAFE_ZONE_RADIUS + MONSTER_SPAWN_SAFE_MARGIN)
    && (map.sites?.objects ?? []).every(o => Math.hypot(point.x - o.at.x, point.z - o.at.z) >= MONSTER_SPAWN_OBJECT_MARGIN);
}

function starterSpawns(map: GameMap, villages: readonly Village[], limit: number, seed: number): MonsterSpawn[] {
  const placed: MonsterSpawn[] = [];
  if (limit <= 0) return placed;
  for (const village of villages) {
    const reachable = reachableLand(map, village);
    const random = mulberry32(seed ^ (village.faction === 'stonewatch' ? 17 : 31));
    for (const config of STARTER_MONSTERS) for (const side of [-1, 1]) {
      const quota = Math.min(config.perVillage / 2, limit - placed.length);
      if (quota <= 0) return placed;
      const candidates: (Point & { distance: number; priority: number; random: number })[] = [];
      for (let z = Math.max(0, Math.floor(village.z - config.maxRadius)); z < Math.min(map.size, village.z + config.maxRadius); z++) {
        for (let x = Math.max(0, Math.floor(village.x - config.maxRadius)); x < Math.min(map.size, village.x + config.maxRadius); x++) {
          const point = { x: x + .5, z: z + .5 };
          const distance = Math.hypot(point.x - village.x, point.z - village.z);
          const northSouth = (point.z - village.z) * side;
          const terrain = map.terrain[z * map.size + x];
          if (!reachable[z * map.size + x] || distance < config.minRadius || distance > config.maxRadius
            || northSouth < STARTER_SECTOR_OFFSET || terrain === Terrain.Road || terrain === Terrain.Village
            || !validSpawn(map, villages, point)) continue;
          candidates.push({ ...point, distance,
            priority: distance <= config.preferredRadius && northSouth >= distance * .5 ? 0 : 1,
            random: random(),
          });
        }
      }
      // 先用南北扇区和近距离分层，再用种子随机挑点，避免填满配额却把怪都放到远处。
      candidates.sort((a, b) => a.priority - b.priority
        || Math.floor(a.distance / STARTER_DISTANCE_BAND) - Math.floor(b.distance / STARTER_DISTANCE_BAND)
        || a.random - b.random || a.z - b.z || a.x - b.x);
      const chosen: typeof candidates = [];
      for (const point of candidates) {
        if ([...placed, ...chosen].some(p => Math.hypot(p.x - point.x, p.z - point.z) < MONSTER_SPAWN_SPACING)) continue;
        chosen.push(point);
        if (chosen.length === quota) break;
      }
      chosen.sort((a, b) => a.distance - b.distance || a.z - b.z || a.x - b.x);
      const definition = MONSTERS[config.kind];
      const perLevel = config.perVillage / 2 / (definition.maxLevel - definition.minLevel + 1);
      for (const [index, point] of chosen.entries()) placed.push({
        x: point.x, z: point.z, kind: config.kind,
        level: definition.minLevel + Math.floor(index / perLevel), starterVillage: village.faction,
      });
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

/** 只在世界初始化时规划；不足的配额如实返回，不把新手怪补到另一岸。 */
export function planMonsterSpawns(map: GameMap, count: number, seed = map.seed): MonsterSpawn[] {
  if (!Number.isSafeInteger(count) || count <= 0) return [];
  const villages = villagePositions(map.size);
  const roster = REGULAR_MONSTER_KINDS.flatMap(kind => Array.from({ length: MONSTERS[kind].count }, () => kind)).slice(0, count);
  const starters = starterSpawns(map, villages, count - roster.length, seed);
  const placed: Point[] = [...starters], wild: MonsterSpawn[] = [];
  const anchors = monsterAnchors(map), random = mulberry32(seed ^ 0x9e3779b9);
  for (const [index, kind] of roster.entries()) {
    const definition = MONSTERS[kind], anchor = anchors[kind];
    for (let attempt = 0; attempt < 240; attempt++) {
      const local = attempt < 180;
      const angle = random() * Math.PI * 2;
      const radius = local ? 8 + Math.sqrt(random()) * 38 : random() * map.size * .65;
      const point = {
        x: Math.floor((local ? anchor.x : map.size / 2) + Math.cos(angle) * radius) + .5,
        z: Math.floor((local ? anchor.z : map.size / 2) + Math.sin(angle) * radius) + .5,
      };
      if (!validSpawn(map, villages, point)
        || placed.some(p => Math.hypot(p.x - point.x, p.z - point.z) < MONSTER_SPAWN_SPACING)
        || (definition.minLevel >= 7 && starters.some(p => Math.hypot(p.x - point.x, p.z - point.z) < STARTER_HIGH_LEVEL_MARGIN))) continue;
      placed.push(point);
      wild.push({ ...point, kind, level: definition.minLevel + index % (definition.maxLevel - definition.minLevel + 1) });
      break;
    }
  }
  // 实体仍按原有生态在前、新手补充在后的顺序建立，规划信息不进入同步层。
  return [...wild, ...starters];
}
