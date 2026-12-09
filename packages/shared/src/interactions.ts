import { bagTotals, cloneSlots, takeFromBag } from './bag';
import type { Bag } from './bag';
import { BAG_SIZE, ITEMS, rollAffixes } from './items';
import type { ItemId } from './items';
import type { Affix } from './affixes';

export const INTERACTION_RANGE = 3;
export const CLIENT_INTERACTION_RANGE = 2.5;
export const CHEST_OPEN_MS = 3000;
export const CHEST_EXCLUSIVE_MS = 30_000;
export const CHEST_LOOT_LIFETIME_MS = 120_000;
export const CAMP_HEAL_FRACTION = 0.02;

export const CHEST_KINDS = ['supply', 'iron', 'treasure'] as const;
export type ChestKind = (typeof CHEST_KINDS)[number];
export const CHESTS: Readonly<Record<ChestKind, { key: ItemId | null; cooldownMs: number }>> = {
  supply: { key: null, cooldownMs: 180_000 },
  iron: { key: 'iron_key', cooldownMs: 300_000 },
  treasure: { key: 'gold_key', cooldownMs: 600_000 },
};
export interface ChestReward {
  item: ItemId;
  count: number;
}

/** 由交互系统提供独立随机源，不能复用怪物掉落的随机序列。 */
export function chestRewards(kind: ChestKind, random: () => number): ChestReward[] {
  const gold = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  if (kind === 'supply') {
    const rewards: ChestReward[] = [
      { item: 'gold', count: gold(10, 20) },
      { item: 'potion', count: 1 },
      { item: 'whetstone', count: 1 },
    ];
    if (random() < 0.25) rewards.push({ item: 'iron_key', count: 1 });
    return rewards;
  }
  if (kind === 'iron') {
    const rewards: ChestReward[] = [
      { item: 'gold', count: gold(30, 50) },
      { item: 'potion', count: 2 },
      { item: 'whetstone', count: 2 },
      { item: 'chain', count: 1 },
      { item: 'refined_iron', count: 1 },
    ];
    if (random() < 0.2) rewards.push({ item: 'gold_key', count: 1 });
    if (random() < 0.05) rewards.push({ item: 'pistol_2', count: 1 });
    if (random() < 0.08) rewards.push({ item: 'treasure_scroll', count: 1 });
    return rewards;
  }
  const equipment: readonly ItemId[] = ['blade_2', 'axe_2', 'hammer_2', 'shield_2'];
  const rewards: ChestReward[] = [
    { item: 'gold', count: gold(80, 120) },
    { item: 'greater_potion', count: 2 },
    { item: 'chain', count: 2 },
    { item: equipment[Math.floor(random() * equipment.length)]!, count: 1 },
  ];
  if (random() < 0.05) rewards.push({ item: 'pistol_3', count: 1 });
  if (random() < 0.3) rewards.push({ item: 'concentrated_potion', count: 1 });
  return rewards;
}

export interface ForgeRecipe {
  readonly id: string;
  readonly input: ItemId;
  readonly output: ItemId;
  readonly level: number;
  readonly gold: number;
  readonly materials: readonly ChestReward[];
}
const FORGE_BASE_RECIPES: readonly ForgeRecipe[] = [
  ...(['blade', 'axe', 'hammer'] as const).flatMap((kind) => [
    {
      id: `${kind}_2`,
      input: `${kind}_1` as ItemId,
      output: `${kind}_2` as ItemId,
      level: 5,
      gold: 100,
      materials: [{ item: 'whetstone' as const, count: 2 }],
    },
    {
      id: `${kind}_3`,
      input: `${kind}_2` as ItemId,
      output: `${kind}_3` as ItemId,
      level: 10,
      gold: 200,
      materials: [
        { item: 'whetstone' as const, count: 3 },
        { item: 'chain' as const, count: 1 },
      ],
    },
  ]),
  {
    id: 'shield_2',
    input: 'shield_1',
    output: 'shield_2',
    level: 5,
    gold: 70,
    materials: [{ item: 'chain', count: 1 }],
  },
  {
    id: 'shield_3',
    input: 'shield_2',
    output: 'shield_3',
    level: 10,
    gold: 160,
    materials: [
      { item: 'chain', count: 2 },
      { item: 'whetstone', count: 2 },
    ],
  },
  ...(['blade', 'axe', 'hammer'] as const).flatMap((kind) => [
    { id: `${kind}_4`, input: `${kind}_3` as ItemId, output: `${kind}_4` as ItemId,
      level: 15, gold: 280, materials: [{ item: 'chain' as const, count: 2 }, { item: 'whetstone' as const, count: 3 }] },
    { id: `${kind}_5`, input: `${kind}_4` as ItemId, output: `${kind}_5` as ItemId,
      level: 20, gold: 380, materials: [{ item: 'refined_iron' as const, count: 3 }, { item: 'guard_bone' as const, count: 2 }] },
    { id: `${kind}_6`, input: `${kind}_5` as ItemId, output: `${kind}_6` as ItemId,
      level: 25, gold: 500, materials: [{ item: 'refined_iron' as const, count: 4 }, { item: 'rift_crystal' as const, count: 2 }] },
    { id: `${kind}_7`, input: `${kind}_6` as ItemId, output: `${kind}_7` as ItemId,
      level: 30, gold: 700, materials: [{ item: 'guard_bone' as const, count: 4 }, { item: 'rift_crystal' as const, count: 6 }] },
  ]),
  ...([2, 3, 4, 5, 6, 7] as const).map((tier, i) => ({
    id: `pistol_${tier}`, input: `pistol_${tier - 1}` as ItemId, output: `pistol_${tier}` as ItemId,
    level: [5, 10, 15, 20, 25, 30][i]!, gold: [80, 160, 240, 360, 500, 700][i]!,
    materials: [
      [{ item: 'chain' as const, count: 1 }],
      [{ item: 'chain' as const, count: 2 }],
      [{ item: 'refined_iron' as const, count: 2 }, { item: 'chain' as const, count: 1 }],
      [{ item: 'refined_iron' as const, count: 3 }, { item: 'guard_bone' as const, count: 2 }],
      [{ item: 'refined_iron' as const, count: 4 }, { item: 'rift_crystal' as const, count: 2 }],
      [{ item: 'guard_bone' as const, count: 4 }, { item: 'rift_crystal' as const, count: 6 }],
    ][i]!,
  })),
  { id: 'shield_4', input: 'shield_3', output: 'shield_4', level: 25, gold: 420,
    materials: [{ item: 'refined_iron', count: 3 }, { item: 'guard_bone', count: 2 }] },
  { id: 'shield_5', input: 'shield_4', output: 'shield_5', level: 30, gold: 620,
    materials: [{ item: 'guard_bone', count: 4 }, { item: 'rift_crystal', count: 4 }] },
  ...([
    ['cloth_hands_2', 'cloth_hands_3', 25, 220],
    ['leather_feet_2', 'leather_feet_3', 25, 240],
    ['plate_head_2', 'plate_head_3', 25, 280],
    ['cloth_chest_2', 'cloth_chest_4', 30, 360],
    ['leather_chest_2', 'leather_chest_4', 30, 400],
    ['plate_chest_2', 'plate_chest_4', 30, 460],
  ] as const).map(([input, output, level, gold]) => ({
    id: output, input, output, level, gold,
    materials: level === 25
      ? [{ item: 'refined_iron' as const, count: 2 }, { item: 'guard_bone' as const, count: 1 }]
      : [{ item: 'guard_bone' as const, count: 3 }, { item: 'rift_crystal' as const, count: 3 }],
  })),
  // 拾荒者用同部位的布/皮精制品换，一件旧套件换一件新套件，不额外占格。
  ...([
    ['cloth_head_2', 'scavenger_head'],
    ['leather_chest_2', 'scavenger_chest'],
    ['cloth_hands_2', 'scavenger_hands'],
    ['leather_legs_2', 'scavenger_legs'],
    ['cloth_feet_2', 'scavenger_feet'],
  ] as const).map(([input, output]) => ({
    id: output, input, output, level: 25, gold: 340,
    materials: [{ item: 'refined_iron' as const, count: 3 }, { item: 'guard_bone' as const, count: 1 }],
  })),
];
export const FORGE_RECIPES: readonly ForgeRecipe[] = [
  ...FORGE_BASE_RECIPES,
  ...(['blade_6', 'axe_6', 'hammer_6', 'pistol_6', 'shield_4', 'cloth_hands_3', 'leather_feet_3', 'plate_head_3',
    'blade_7', 'axe_7', 'hammer_7', 'pistol_7', 'shield_5', 'cloth_chest_4', 'leather_chest_4', 'plate_chest_4',
    'scavenger_head', 'scavenger_chest', 'scavenger_hands', 'scavenger_legs', 'scavenger_feet'] as const)
    .map((output) => {
      const base = FORGE_BASE_RECIPES.find((recipe) => recipe.output === output)!;
      return { id: `${output}_ember`, input: base.input, output, level: base.level, gold: base.gold,
        materials: [{ item: 'dragon_ember' as const, count: 4 }, { item: 'rift_crystal' as const, count: 1 }] };
    }),
];
export type ForgeProblem = 'invalid' | 'level' | 'input' | 'gold' | 'materials';
export type ForgeResult = { bag: Bag; problem?: never } | { problem: ForgeProblem; bag?: never };

/** 在副本上完成整笔打造，失败时不改变原背包。世界层另行检查距离、阵营及存活状态。 */
export function prepareForge(
  bag: Bag,
  level: number,
  recipeId: string,
  index: number,
  expected: ItemId,
): ForgeResult {
  const recipe = FORGE_RECIPES.find((entry) => entry.id === recipeId);
  if (!recipe || !Number.isSafeInteger(index) || index < 0 || index >= BAG_SIZE)
    return { problem: 'invalid' };
  if (level < recipe.level) return { problem: 'level' };
  const input = bag.slots[index];
  if (expected !== recipe.input || input?.item !== expected || input.count !== 1) return { problem: 'input' };
  if (bag.gold < recipe.gold) return { problem: 'gold' };
  const totals = bagTotals(bag);
  if (recipe.materials.some(({ item, count }) => (totals[item] ?? 0) < count))
    return { problem: 'materials' };
  const result = { gold: bag.gold - recipe.gold, slots: cloneSlots(bag.slots) };
  for (const { item, count } of recipe.materials) takeFromBag(result, item, count);
  // 打造出的新装备沿用原装备的词条。
  result.slots[index] = { item: recipe.output, count: 1, ...(input.affixes?.length ? { affixes: [...input.affixes] } : {}) };
  return { bag: result };
}

/** 洗练一次的金币与材料；传奇装备另加一份龙心余烬。 */
export const REFORGE_GOLD = 120;
export const REFORGE_MATERIALS: readonly ChestReward[] = [
  { item: 'whetstone', count: 2 }, { item: 'chain', count: 1 }, { item: 'refined_iron', count: 1 },
];
export type ReforgeProblem = 'invalid' | 'input' | 'gold' | 'materials';
export type ReforgeResult =
  | { bag: Bag; affixes: readonly Affix[]; problem?: never }
  | { problem: ReforgeProblem; bag?: never; affixes?: never };

/** 在副本上重洗背包里一件装备的词条，失败时不改变原背包。 */
export function prepareReforge(bag: Bag, index: number, expected: ItemId, random: () => number): ReforgeResult {
  if (!Number.isSafeInteger(index) || index < 0 || index >= BAG_SIZE) return { problem: 'invalid' };
  const input = bag.slots[index];
  if (!input || expected !== input.item || input.count !== 1 || !ITEMS[expected].slot) return { problem: 'input' };
  if (bag.gold < REFORGE_GOLD) return { problem: 'gold' };
  const materials = ITEMS[expected].quality === 'legendary'
    ? [...REFORGE_MATERIALS, { item: 'dragon_ember' as const, count: 1 }] : REFORGE_MATERIALS;
  const totals = bagTotals(bag);
  if (materials.some(({ item, count }) => (totals[item] ?? 0) < count)) return { problem: 'materials' };
  const result = { gold: bag.gold - REFORGE_GOLD, slots: cloneSlots(bag.slots) };
  for (const { item, count } of materials) takeFromBag(result, item, count);
  const affixes = rollAffixes(expected, random);
  result.slots[index] = { item: expected, count: 1, ...(affixes.length ? { affixes } : {}) };
  return { bag: result, affixes };
}
