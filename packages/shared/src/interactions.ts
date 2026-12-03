import { bagTotals, cloneSlots, takeFromBag } from './bag';
import type { Bag } from './bag';
import { BAG_SIZE } from './items';
import type { ItemId } from './items';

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
    ];
    if (random() < 0.2) rewards.push({ item: 'gold_key', count: 1 });
    return rewards;
  }
  const equipment: readonly ItemId[] = ['blade_2', 'axe_2', 'hammer_2', 'shield_2'];
  return [
    { item: 'gold', count: gold(80, 120) },
    { item: 'greater_potion', count: 2 },
    { item: 'chain', count: 2 },
    { item: equipment[Math.floor(random() * equipment.length)]!, count: 1 },
  ];
}

export interface ForgeRecipe {
  readonly id: string;
  readonly input: ItemId;
  readonly output: ItemId;
  readonly level: number;
  readonly gold: number;
  readonly materials: readonly ChestReward[];
}
export const FORGE_RECIPES: readonly ForgeRecipe[] = [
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
  result.slots[index] = { item: recipe.output, count: 1 };
  return { bag: result };
}
