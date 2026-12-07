import { MAX_LEVEL, prepareForge } from '@mmo/shared';
import type { Bag, ChestState, ItemId } from '@mmo/shared';

/** 初次同步、重连和重复广播均不重放领取特效。 */
export function chestOpened(before: ChestState | undefined, after: ChestState): boolean {
  return !!before && after.phase === 'cooldown' && after.generation > before.generation;
}
export interface ForgeAttempt {
  before: Bag;
  recipe: string;
  index: number;
  item: ItemId;
}
/** 只有背包与整笔打造结果一致才展示成品；请求、结算状态和 PvP 战败都不算成功。 */
export function forgedItem(attempt: ForgeAttempt, after: Bag, lostInPvp = false): ItemId | null {
  if (lostInPvp) return null;
  const expected = prepareForge(attempt.before, MAX_LEVEL, attempt.recipe, attempt.index, attempt.item).bag;
  if (!expected || expected.gold !== after.gold) return null;
  for (let i = 0; i < Math.max(expected.slots.length, after.slots.length); i++) {
    const a = expected.slots[i],
      b = after.slots[i];
    if (a?.item !== b?.item || a?.count !== b?.count) return null;
  }
  return expected.slots[attempt.index]?.item ?? null;
}
