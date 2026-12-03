import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { mulberry32, Terrain, villagePositions } from '@mmo/shared';
import type { Bridge, GameMap, Obstacle, Point, Village } from '@mmo/shared';
import { FACTION_CRESTS } from './ui';
import { addCottage } from './cottages';
import { Scenery } from './scenery';
import { createTerrain } from './terrain';
import type { LandscapeTextures } from './terrain';
import type { NatureAssets } from './natureAssets';

const FULL_TURN = Math.PI * 2;
const FINE = { detail: true } as const;
const OAK = 0xead3b3;
const DARK_OAK = 0xb8a18b;
const GRASS = [0x789448, 0x9eaa53, 0x6d8b4a, 0xa3a75c];
const REEDS = [0x829656, 0x969c65, 0x778d54];
const PETALS = [0xf3d972, 0xe9dec3, 0xc2a5cd, 0xebc77b];
const PINE_MODELS = ['Pine_4', 'Pine_5', 'GiantPine_4'] as const;
const BROADLEAF_MODELS = [
  'CommonTree_3', 'CommonTree_4', 'CommonTree_5', 'Birch_3', 'Birch_4', 'Birch_5',
  'DeadTree_3', 'DeadTree_4', 'DeadTree_5', 'CherryBlossom_4', 'TwistedTree_2', 'TallThick_2',
] as const;
const BIG_ROCK_MODELS = ['Rock_Big_1', 'Rock_Big_2'] as const;
const MEDIUM_ROCK_MODELS = ['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3', 'Rock_Medium_4'] as const;
const PEBBLE_MODELS = [
  'Pebble_Round_1', 'Pebble_Round_2', 'Pebble_Round_3',
  'Pebble_Square_1', 'Pebble_Square_2', 'Pebble_Square_3',
] as const;
const FOREST_PLANTS = [
  'Bush_Common', 'Bush_Common_Flowers', 'Bush_Large', 'Bush_Large_Flowers', 'Bush_Long_1',
  'Fern_1', 'Fern_2', 'Mushroom_Common', 'Mushroom_Laetiporus', 'Mushroom_Oyster', 'Mushroom_RedCap',
  'Plant_1', 'Plant_2', 'Plant_3', 'Plant_4', 'Plant_5', 'Plant_6', 'Plant_7',
] as const;
const MEADOW_PLANTS = [
  'Flower_1_Single', 'Flower_2_Single', 'Flower_3_Single', 'Flower_4_Single',
  'Flower_6', 'Flower_6_2', 'Flower_7_Single', 'Plant_2', 'Plant_4', 'Plant_6',
] as const;
const BANK_PLANTS = ['Grass_Common_Short', 'Grass_Common_Tall', 'Grass_Wide_Short', 'Grass_Wispy_Short'] as const;

function pick<T>(palette: readonly T[], random: () => number): T {
  return palette[Math.floor(random() * palette.length)];
}

export function createLandscape(map: GameMap, textures: LandscapeTextures, nature: NatureAssets | null = null) {
  const group = new THREE.Group();
  const scenery = new Scenery(nature);
  const surface = createTerrain(map, textures);
  group.add(surface.ground, surface.river, scenery.group);

  const random = mulberry32(map.seed ^ 0xf132ac43);
  for (const obstacle of map.obstacles) {
    switch (obstacle.kind) {
      case 'tree': addTree(scenery, obstacle, random); break;
      case 'rock': addRock(scenery, obstacle, map.terrain[obstacle.z * map.size + obstacle.x] as Terrain, random); break;
      case 'wall': addWall(scenery, obstacle, random); break;
      case 'house': addCottage(scenery, obstacle, random); break;
      case 'fence': addFence(scenery, obstacle); break;
      case 'stall': if (!map.sites) addStall(scenery, obstacle, random); break;
    }
  }
  for (const bridge of map.bridges) addBridge(scenery, map, bridge, random);
  addShoreDetails(scenery, map, mulberry32(map.seed ^ 0x45fcd711));
  addPlants(scenery, map, mulberry32(map.seed ^ 0x78a27b51));
  for (const site of map.landmarks) if (site.kind === 'village') addPlazaRim(scenery, site, random);
  addSigns(scenery, group, map);
  const standards = villagePositions(map.size).map((village) => villageStandard(scenery, village));
  group.add(...standards);
  scenery.build(textures.wood, textures.dirt);

  return {
    group,
    dispose() {
      for (const standard of standards) {
        standard.material.map?.dispose();
        standard.material.dispose();
        standard.geometry.dispose();
      }
    },
    update(camera: THREE.Camera, seconds: number) {
      surface.time.value = seconds;
      scenery.update(camera);
    },
    setReducedDetail(reduced: boolean) {
      surface.detail.value = reduced ? 0 : 1;
      scenery.setReducedDetail(reduced);
    },
  };
}

function addTree(scenery: Scenery, obstacle: Obstacle, random: () => number): void {
  const x = obstacle.x + 0.5;
  const z = obstacle.z + 0.5;
  const height = obstacle.h;
  const yaw = random() * FULL_TURN;
  const spruce = random();
  const pine = spruce < 0.72;
  const bark = pine ? 0x947c61 : 0xb29d7d;
  const variants = pine ? PINE_MODELS : BROADLEAF_MODELS;
  const variantAt = pine ? spruce / 0.72 : (spruce - 0.72) / 0.28;
  const fallback = { fallback: 'tree' as const, fallbackOrigin: [x, z] as const };
  scenery.addNature('tree', variants[Math.min(variants.length - 1, Math.floor(variantAt * variants.length))],
    [x, 0, z], [height, height, height], yaw);
  scenery.add('contact', [x, 0.012, z], [1.75, 1, 1.46], 0xffffff);
  scenery.add('bark', [x, height * 0.42, z], [0.58, height * 0.84, 0.53], bark, { yaw, ...fallback });
  for (let i = 0; i < 4; i++) {
    const angle = yaw + i * 1.61;
    scenery.add('bark', [x + Math.cos(angle) * 0.19, 0.112, z + Math.sin(angle) * 0.19],
      [0.24, 0.51, 0.25], bark, { yaw: -angle, roll: -1.21, detail: true, ...fallback });
  }
  if (pine) {
    const palette = spruce < 0.48
      ? [0x406b4d, 0x4e7c56, 0x5f8a60, 0x739967, 0x8aa875]
      : [0x597046, 0x667f4f, 0x75945c, 0x829c62, 0x98ac71];
    const layers = height > 5.15 ? 5 : 4;
    const base = spruce < 0.48 ? 0.39 : 0.49;
    for (let layer = 0; layer < layers; layer++) {
      const upper = layer / (layers - 1);
      const width = height * ((spruce < 0.48 ? 0.52 : 0.61) - 0.39 * upper) * (0.93 + random() * 0.17);
      const drift = (0.055 + upper * 0.13) * Math.sin(yaw + layer * 0.7);
      scenery.add('pine', [x + drift, height * (base + upper * (0.884 - base)), z - drift * 0.46],
        [width, height * (0.30 - upper * 0.055), width * 0.95], palette[layer],
        { yaw: yaw + layer * 0.76, ...fallback });
    }
  } else {
    const palette = random() < 0.76 ? [0x66824b, 0x7e9b58, 0xa1ac61] : [0x8d7749, 0xb39959, 0xcdb56a];
    for (let branch = 0; branch < 5; branch++) {
      const angle = yaw + branch * 2.39996;
      const r = height * (0.116 + random() * 0.055);
      const dx = r * Math.cos(angle);
      const dz = r * Math.sin(angle);
      const crownY = height * (0.65 + (branch % 3) * 0.067);
      const spread = height * (0.32 + random() * 0.092);
      scenery.add('leaves', [x + dx, crownY, z + dz],
        [spread, height * (0.28 + random() * 0.09), spread * 0.99], palette[branch % palette.length],
        { yaw: angle, ...fallback });
      const from = height * (0.37 + (branch % 3) * 0.039);
      const rise = crownY - from;
      scenery.add('bark', [x + dx * 0.47, from + rise / 2, z + dz * 0.47],
        [0.22, Math.hypot(r, rise), 0.19], bark,
        { yaw: -angle, roll: -Math.atan2(r, rise), detail: true, ...fallback });
    }
    scenery.add('leaves', [x - 0.20, height * 0.88, z + 0.14],
      [height * 0.41, height * 0.34, height * 0.37], palette[2], { yaw, ...fallback });
  }
}

function addRock(scenery: Scenery, { x, z, w, d, h }: Obstacle, ground: Terrain, random: () => number): void {
  const cx = x + w * 0.5;
  const cz = z + d * 0.5;
  const palette = ground === Terrain.Meadow ? [0x9e8e78, 0x958777, 0xa09885]
    : ground === Terrain.Forest ? [0x818779, 0x787e77, 0x868b80]
    : [0x93988e, 0x808a89, 0x9b998f];
  const color = pick(palette, random);
  const shape = random();
  const detail = mulberry32((shape * 0x100000000) >>> 0);
  const split = shape < (ground === Terrain.Meadow ? 0.69 : 0.46);
  const height = h * (split ? 0.77 : 0.92);
  const yaw = (detail() - 0.5) * 0.21;
  const fallback = { fallback: 'rock' as const, fallbackOrigin: [cx, cz] as const };
  const rockModels = Math.max(w, d) > 2.1 ? BIG_ROCK_MODELS : MEDIUM_ROCK_MODELS;
  scenery.addNature('rock', rockModels[Math.floor(detail() * rockModels.length)], [cx, 0, cz],
    [w * 0.94, height, d * 0.94], yaw);
  scenery.add('contact', [cx, 0.012, cz], [w * 1.55, 1, d * 1.42], 0xffffff);
  scenery.add(split ? 'slab' : 'rock', [cx, height * 0.43, cz], [w * 0.94, height, d * 0.94],
    color, { yaw, roll: (detail() - 0.5) * 0.12, ...fallback });

  const side = detail() < 0.5 ? -1 : 1;
  scenery.addNature('rock', PEBBLE_MODELS[Math.floor(detail() * PEBBLE_MODELS.length)],
    [cx + side * w * 0.26, 0, cz + d * 0.24], [w * 0.43, height * 0.32, d * 0.42], yaw + side * 0.19);
  scenery.add('pebble', [cx + side * w * 0.26, height * 0.13, cz + d * 0.24],
    [w * 0.43, height * 0.32, d * 0.42], pick(palette, detail),
    { yaw: yaw + side * 0.19, roll: side * 0.12, ...fallback });
  for (let i = 0; i < 2; i++) {
    const chip = Math.min(w, d) * (0.14 + detail() * 0.13);
    scenery.add('pebble', [cx - side * w * (0.26 + i * 0.08), chip * 0.16, cz + d * (0.37 - i * 0.16)],
      [chip * 1.25, chip * 0.52, chip], pick(palette, detail),
      { yaw: detail() * FULL_TURN, detail: true, ...fallback });
  }
}

function addWall(scenery: Scenery, { x, z, w, d, h }: Obstacle, random: () => number): void {
  const alongX = w >= d;
  const length = alongX ? w : d;
  const width = (alongX ? d : w) - 0.16;
  const columns = Math.ceil(length / 1.12);
  const rows = Math.ceil(h / 0.53);
  const brick = length / columns;
  const rise = h / rows;
  const at = (u: number, y: number, side = 0): [number, number, number] => alongX
    ? [x + u, y, z + d / 2 + side] : [x + w / 2 + side, y, z + u];
  const yaw = alongX ? 0 : Math.PI / 2;
  scenery.add('contact', [x + w / 2, 0.012, z + d / 2], [w + 0.94, 1, d + 0.88], 0xffffff);
  scenery.add('stone', [x + w / 2, 0.14, z + d / 2], [w - 0.06, 0.28, d - 0.06], 0x747e69);
  for (let row = 0; row < rows; row++) {
    const offset = row % 2 ? -brick * 0.43 : 0;
    const joints = Array.from({ length: columns + 2 }, (_, col) =>
      col * brick + offset + (col === 0 || col >= columns ? 0 : (random() - 0.5) * brick * 0.27));
    for (let col = 0; col <= columns; col++) {
      const start = Math.max(0, joints[col]);
      const end = Math.min(length, joints[col + 1]);
      if (end - start < 0.12 || (row === rows - 1 && columns >= 3 && random() < 0.22)) continue;
      const u = (start + end) / 2;
      const worn = (random() - 0.5) * 0.12;
      const shade = pick([0x798477, 0xa09a89, 0x858b87, 0xaea28e, 0x8d957d], random);
      scenery.add('stone', at(u, (row + 0.5) * rise + worn * 0.45),
        [end - start - 0.032, rise - 0.03 + worn, width + worn], shade,
        { yaw: yaw + (row === rows - 1 ? worn * 0.38 : 0), roll: worn * 0.41 });
    }
  }
  for (let i = 0; i < columns + 2; i++) {
    const edge = (i % 2 ? 1 : -1) * (width / 2 + random() * 0.33);
    const grain = 0.13 + random() * 0.22;
    scenery.add('pebble', at(random() * length, grain * 0.23, edge), [grain * 1.3, grain * 0.54, grain],
      pick([0xa09e8a, 0x849080, 0x858674], random), { yaw: random() * FULL_TURN, detail: true });
  }
}

function addFence(scenery: Scenery, { x, z, w, d, h }: Obstacle): void {
  const alongX = w > d;
  const length = alongX ? w : d;
  const yaw = alongX ? 0 : Math.PI / 2;
  const at = (u: number, y: number): [number, number, number] => alongX ? [x + u, y, z + d / 2] : [x + w / 2, y, z + u];
  const spans = Math.ceil(length / 1.42);
  for (let i = 0; i <= spans; i++) {
    const offset = 0.19 + (i / spans) * (length - 0.38);
    scenery.add('wood', at(offset, h / 2), [0.29, h, 0.34], DARK_OAK, { yaw });
    scenery.add('wood', at(offset, h - 0.025), [0.37, 0.13, 0.40], OAK, { yaw, roll: 0.07, detail: true });
  }
  for (const level of [0.31, 0.72]) scenery.add('wood', at(length / 2, h * level), [length - 0.12, 0.14, 0.23], OAK, { yaw });
}

function addStall(scenery: Scenery, { x, z, w, d, h }: Obstacle, random: () => number): void {
  const cx = x + w / 2;
  const cz = z + d / 2;
  const cloth = random() < 0.5 ? 0xa0564a : 0x4e8180;
  scenery.add('contact', [cx, 0.012, cz], [w + 0.86, 1, d + 0.75], 0xffffff);
  for (const px of [x + 0.17, x + w - 0.17]) {
    for (const pz of [z + 0.18, z + d - 0.18]) {
      scenery.add('wood', [px, h / 2, pz], [0.19, h, 0.18], DARK_OAK);
      scenery.add('stone', [px, 0.12, pz], [0.32, 0.24, 0.30], 0x93927d);
    }
  }
  scenery.add('wood', [cx, 0.48, cz], [w - 0.48, 0.90, d - 0.48], DARK_OAK);
  scenery.add('wood', [cx, 0.99, cz], [w - 0.18, 0.15, d - 0.22], OAK);
  const stripe = w / 7;
  for (let i = 0; i < 7; i++) {
    const px = x + stripe * (i + 0.5);
    const shade = i % 2 ? 0xe6d0a8 : cloth;
    scenery.add('awning', [px, h + 0.12, cz], [stripe + 0.002, 0.60, d + 0.16], shade);
    scenery.add('valance', [px, h - 0.185, z + d + 0.078], [stripe - 0.012, 0.31, 0.18], shade);
    scenery.add('wood', [px, h - 0.04, z + d + 0.079], [stripe + 0.003, 0.046, 0.052], 0xdac193, FINE);
  }
  for (const side of [-1, 1]) {
    const px = cx + side * w * 0.23;
    scenery.add('wood', [px, 1.23, cz - 0.19], [0.63, 0.38, 0.58], OAK, { yaw: side * 0.08 });
    scenery.add('wood', [px, 1.22, cz + 0.105], [0.61, 0.12, 0.07], DARK_OAK, { roll: -side * 0.35, detail: true });
    for (const fruit of [-0.17, 0.0, 0.16]) {
      scenery.add('produce', [px + fruit, 1.47, cz - 0.09 + random() * 0.17], [0.16, 0.14, 0.17],
        pick([0xbb6851, 0xd49a56, 0x858e48], random), FINE);
    }
  }
}

function addBridge(scenery: Scenery, map: GameMap, { x, z, w, d }: Bridge, random: () => number): void {
  const boards = Math.ceil(w / 0.35);
  const spacing = w / boards;
  const shades = [0xe0c4a7, 0xeed5b6, 0xc9b8a4, 0xf1dcbd, 0xd4b896];
  // 桥面顶端低于移动标记。临水一侧的栏杆留在可行走格子外。
  for (let board = 0; board < boards; board++) {
    const px = x + (board + 0.5) * spacing;
    const endcap = board === 0 || board === boards - 1;
    scenery.add('wood', [px, -0.033, z + d / 2], [spacing - 0.019, 0.13, d], endcap ? DARK_OAK : pick(shades, random));
    if (board % 2 === 0) {
      for (const edge of [z + 0.27, z + d - 0.27]) {
        scenery.add('box', [px, 0.035, edge], [0.043, 0.008, 0.048], 0x544d44, FINE);
      }
    }
  }
  for (const row of [z - 1, z + d]) {
    let left = x;
    while (left < x + w && map.terrain[row * map.size + left] !== Terrain.Water) left++;
    let right = left;
    while (right < x + w && map.terrain[row * map.size + right] === Terrain.Water) right++;
    if (right === left) continue;
    const edge = row === z - 1 ? z - 0.15 : z + d + 0.15;
    const length = right - left;
    const spans = Math.ceil(length / 1.52);
    scenery.add('wood', [(left + right) / 2, -0.014, edge], [length, 0.15, 0.24], DARK_OAK);
    for (let i = 0; i <= spans; i++) {
      const px = left + 0.17 + (i / spans) * (length - 0.34);
      scenery.add('trunk', [px, 0.35, edge], [0.27, 1.30, 0.26], OAK);
      scenery.add('wood', [px, 1.02, edge], [0.32, 0.13, 0.24], OAK, { roll: 0.045 });
      scenery.add('box', [px, 0.15, edge], [0.29, 0.07, 0.24], 0x605e50, FINE);
    }
    for (const y of [0.38, 0.78]) scenery.add('wood', [(left + right) / 2, y, edge], [length, 0.105, 0.19], OAK);
  }
}

function addShoreDetails(scenery: Scenery, { size, terrain, blocked }: GameMap, random: () => number): void {
  for (let row = 2; row < size - 2; row += 3) {
    for (let col = 1; col < size - 1; col++) {
      const cell = row * size + col;
      if (terrain[cell] !== Terrain.Bank || blocked[cell]) continue;
      const towardWater = terrain[cell + 1] === Terrain.Water ? 1 : terrain[cell - 1] === Terrain.Water ? -1 : 0;
      if (!towardWater || random() > 0.73) continue;
      const edge = col + (towardWater > 0 ? 0.87 : 0.13);
      const z = row + 0.2 + random() * 0.6;
      for (let i = 0; i < 3; i++) {
        const stone = (i === 0 ? 0.20 : 0.11) + random() * 0.24;
        scenery.add('pebble', [edge - towardWater * random() * 0.26, stone * 0.15, z + (i - 1) * 0.23],
          [stone * 1.22, stone * 0.43, stone], pick([0x969e91, 0x718580, 0xa6a495, 0x878e80], random),
          { yaw: random() * FULL_TURN, detail: i > 0 });
      }
      if (random() < 0.57) {
        scenery.add('grass', [edge - towardWater * 0.43, 0, z - 0.18], [0.69, 0.50, 0.80], pick(REEDS, random),
          { yaw: random() * FULL_TURN });
      }
    }
  }
}

function addPlants(scenery: Scenery, { size, terrain, blocked, landmarks }: GameMap, random: () => number): void {
  const at = (x: number, z: number) => Math.floor(z) * size + Math.floor(x);
  const villages = landmarks.filter(({ kind }) => kind === 'village');
  for (let i = 0; i < size * 19; i++) {
    const x = random() * size;
    const z = random() * size;
    const index = at(x, z);
    if (blocked[index]) continue;
    const surface = terrain[index];
    const reeds = surface === Terrain.Bank;
    const villageEdge = surface === Terrain.Village && villages.every((site) => Math.hypot(x - site.x, z - site.z) > 9.8);
    if (!reeds && !villageEdge && surface !== Terrain.Grass && surface !== Terrain.Meadow && surface !== Terrain.Forest) continue;
    const fern = surface === Terrain.Forest && random() < 0.24;
    const height = (reeds ? 0.47 : fern ? 0.42 : 0.30) * (0.72 + random() * 0.65);
    scenery.add(fern ? 'fern' : 'grass', [x, 0, z], [fern ? 0.95 : 0.6, height, fern ? 0.95 : 0.6],
      pick(reeds ? REEDS : GRASS, random), { yaw: random() * FULL_TURN, detail: fern });
    if (random() < 0.085) {
      const variants = reeds ? BANK_PLANTS : surface === Terrain.Forest ? FOREST_PLANTS : MEADOW_PLANTS;
      const variant = pick(variants, random);
      const scale = (reeds ? 0.42 : surface === Terrain.Forest ? 0.58 : 0.38) * (0.8 + random() * 0.62);
      scenery.addNature('plant', variant, [x, 0.006, z], [scale, scale, scale], random() * FULL_TURN);
    }
  }

  const meadow = landmarks.find(({ kind }) => kind === 'meadow');
  if (!meadow) return;
  for (let patch = 0; patch < 135; patch++) {
    const x = meadow.x + (random() - 0.5) * 95;
    const z = meadow.z + (random() - 0.5) * 68;
    const petals = pick(PETALS, random);
    if (terrain[at(x, z)] !== Terrain.Meadow) continue;
    for (let tuft = 0; tuft < 7 + (patch % 8); tuft++) {
      const px = x + (random() - 0.5) * 3.6;
      const pz = z + (random() - 0.5) * 2.7;
      const index = at(px, pz);
      if (terrain[index] !== Terrain.Meadow || blocked[index]) continue;
      const h = 0.21 + random() * 0.33;
      scenery.add('grass', [px, 0, pz], [0.82, h, 0.82], pick(GRASS, random), { yaw: random() * FULL_TURN });
      if (random() < 0.71) {
        const width = 0.14 + random() * 0.09;
        scenery.add('bloom', [px + 0.06, h * 0.81, pz + 0.02], [width, 0.21, width], petals,
          { yaw: random() * FULL_TURN, detail: tuft % 3 === 0 });
      }
    }
  }
}

function addPlazaRim(scenery: Scenery, { x, z }: Point, random: () => number): void {
  for (let i = 0; i < 54; i++) {
    const angle = (i / 54) * FULL_TURN;
    const radius = 6.21 + (random() - 0.5) * 0.038;
    scenery.add('stone', [x + Math.cos(angle) * radius, 0.003, z + Math.sin(angle) * radius], [0.27, 0.031, 0.69],
      pick([0xaaa68f, 0xb6ad95, 0xa39d83], random), { yaw: -angle, detail: true });
  }
}

/** 旗杆立在通往河岸的路肩上；两面共用选角卡上的纹章。 */
function villageStandard(scenery: Scenery, village: Village) {
  const x = village.x + (village.faction === 'stonewatch' ? 9 : -9);
  const z = village.z - 2.8;
  scenery.add('stone', [x, 0.24, z], [0.68, 0.48, 0.65], 0x999781);
  scenery.add('wood', [x, 1.95, z], [0.15, 3.9, 0.15], DARK_OAK);
  scenery.add('wood', [x, 3.62, z + 0.09], [1.96, 0.10, 0.13], OAK);
  scenery.add('box', [x, 3.97, z], [0.19, 0.22, 0.19], 0xc8af75);

  const cloth = new THREE.PlaneGeometry(1.78, 2.08, 12, 3);
  const points = cloth.getAttribute('position');
  for (let i = 0; i < points.count; i++) {
    const fold = Math.sin(points.getX(i) * 8) * (1.1 - points.getY(i));
    points.setZ(i, fold * 0.045);
  }
  cloth.computeVertexNormals();
  const map = new THREE.TextureLoader().load(FACTION_CRESTS[village.faction]);
  map.colorSpace = THREE.SRGBColorSpace;
  const standard = new THREE.Mesh(cloth,
    new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.95 }));
  standard.position.set(x, 2.64, z + 0.17);
  standard.castShadow = true;
  return standard;
}

function addSigns(scenery: Scenery, group: THREE.Group, map: GameMap): void {
  const post = ({ x, z }: Point, name: string, width: number) => {
    scenery.add('wood', [x, 0.88, z], [0.15, 1.76, 0.16], OAK);
    scenery.add('wood', [x, 1.48, z], [width, 0.38, 0.14], OAK);
    scenery.add('wood', [x, 1.67, z - 0.01], [width + 0.042, 0.082, 0.19], DARK_OAK);
    for (const nail of [-0.39, 0.39]) scenery.add('box', [x + nail * width, 1.50, z + 0.076], [0.062, 0.064, 0.021], 0x635d51, FINE);
    const element = document.createElement('div');
    element.className = 'landmark-sign';
    element.textContent = name;
    const label = new CSS2DObject(element);
    label.position.set(x, 1.98, z);
    group.add(label);
  };
  const exits = { forest: [-12.6, -5.5], meadow: [-0.6, 12.1], ruins: [12.2, 3.1] } as const;
  const westVillage = map.landmarks.find((site) => site.kind === 'village');
  for (const site of map.landmarks) {
    const dx = site.kind === 'village' ? -4.7 : -2.2;
    post({ x: site.x + dx, z: site.z - 2.9 }, site.name, 1.55);
    if (!westVillage || site.kind === 'village' || site.kind === 'outpost') continue;
    const [x, z] = exits[site.kind];
    post({ x: westVillage.x + x, z: westVillage.z + z }, `往${site.name}`, 1.8);
  }
}
