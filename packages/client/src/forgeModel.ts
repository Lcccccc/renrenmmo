import { bagTotals, FORGE_RECIPES, ITEMS, prepareForge } from '@mmo/shared';
import type { Bag, Equipment, ForgeRecipe, ItemId } from '@mmo/shared';

export const FORGE_FILTERS = { all: '全部', blade: '剑', axe: '斧', hammer: '锤', pistol: '手枪', shield: '盾', armor: '护甲' } as const;
export type ForgeFilter = keyof typeof FORGE_FILTERS;

export function recipeCategory(recipe: ForgeRecipe): ForgeFilter {
  const kind = ITEMS[recipe.output].weapon?.kind;
  return kind ?? (ITEMS[recipe.output].slot === 'offHand' ? 'shield' : 'armor');
}

/** 库存计数只用于提示；能否提交仍复用服务器使用的整笔配方校验。 */
export function forgeAvailability(recipe: ForgeRecipe, bag: Bag, level: number, gear: Equipment, preferred = -1) {
  const indices = bag.slots.flatMap((slot, index) => slot?.item === recipe.input && slot.count === 1 ? [index] : []);
  const index = indices.includes(preferred) ? preferred : indices[0] ?? -1;
  const totals = bagTotals(bag);
  const wearing = Object.values(gear).includes(recipe.input);
  const materials = recipe.materials.map(m => ({ ...m, owned: totals[m.item] ?? 0 }));
  const canForge = index >= 0 && !prepareForge(bag, level, recipe.id, index, recipe.input).problem;
  const reason = level < recipe.level ? `需要等级 ${recipe.level}`
    : index < 0 ? wearing ? '原装备正在穿戴' : '缺少原装备'
    : bag.gold < recipe.gold ? '金币不足'
    : materials.some(m => m.owned < m.count) ? '材料不足' : '可打造';
  return { indices, index, wearing, materials, canForge, reason };
}

export class ForgeSelection {
  filter: ForgeFilter = 'all';
  recipeId: string | undefined;
  private readonly choices = new Map<string, number>();

  get recipes(): readonly ForgeRecipe[] {
    return FORGE_RECIPES.filter(r => this.filter === 'all' || recipeCategory(r) === this.filter);
  }
  get recipe(): ForgeRecipe | undefined {
    return FORGE_RECIPES.find(r => r.id === this.recipeId);
  }
  choose(id: string): void {
    if (this.recipes.some(r => r.id === id)) this.recipeId = id;
  }
  chooseSlot(index: number): void {
    if (this.recipeId) this.choices.set(this.recipeId, index);
  }
  availability(bag: Bag, level: number, gear: Equipment) {
    const recipe = this.recipe!;
    const result = forgeAvailability(recipe, bag, level, gear, this.choices.get(recipe.id));
    this.choices.set(recipe.id, result.index);
    return result;
  }
  ensure(bag: Bag, level: number, gear: Equipment): void {
    if (this.recipes.some(r => r.id === this.recipeId)) return;
    this.recipeId = (this.recipes.find(r => forgeAvailability(r, bag, level, gear).canForge)
      ?? this.recipes.find(r => forgeAvailability(r, bag, level, gear).index >= 0)
      ?? this.recipes[0])?.id;
  }
}

export function forgeComparison(input: ItemId, output: ItemId): { label: string; before: number; after: number; unit: string }[] {
  const a = ITEMS[input], b = ITEMS[output];
  if (a.weapon && b.weapon) return [
    { label: '装备攻击加成', before: a.weapon.damage, after: b.weapon.damage, unit: '' },
    { label: '攻击间隔', before: a.weapon.interval / 1000, after: b.weapon.interval / 1000, unit: '秒' },
  ];
  return [{ label: '护甲', before: a.armor ?? 0, after: b.armor ?? 0, unit: '' }];
}

/** 攻击间隔由整数毫秒换算成秒，差值只保留毫秒精度。 */
export function forgeStatDelta(before: number, after: number): number {
  return Math.round((after - before) * 1000) / 1000;
}
