/**
 * 组队掉落的分配模式与归属人抽签。
 *
 * 精锐、试炼场怪物的全部掉落堆和巨龙装备一律落地，区别只在落地之后谁能捡：
 * 随机分配抽一名归属人独占一小段时间，到点自动变成全员拾取；全员拾取不抽归属人。
 * 两个抽签函数都是纯函数，随机数由调用方按固定顺序提供。
 */
export type LootMode = 'random' | 'free';
export const LOOT_MODES: readonly LootMode[] = ['random', 'free'];
/** 随机分配的归属人独占窗口。 */
export const LOOT_RESERVE_MS = 10_000;

export interface LootCandidate {
  characterId: number;
  /** 能不能装备本次掉落里的装备。 */
  canEquip: boolean;
  /** 本场贡献伤害，只在无队伍时用来加权。 */
  damage: number;
}

/** 等概率抽归属人：优先 canEquip，全员不能装备时退回全体。roll ∈ [0,1)。 */
export function pickRandomOwner(candidates: readonly LootCandidate[], roll: number): number | null {
  if (!candidates.length) return null;
  const able = candidates.filter(candidate => candidate.canEquip);
  const pool = able.length ? able : candidates;
  return pool[Math.min(pool.length - 1, Math.floor(roll * pool.length))]!.characterId;
}

/** 伤害加权抽归属人（无队伍时用）；权重边界属于下一位，全部为 0 时返回最后一位。 */
export function pickDamageOwner(candidates: readonly LootCandidate[], roll: number): number | null {
  if (!candidates.length) return null;
  let left = roll * candidates.reduce((sum, candidate) => sum + candidate.damage, 0);
  for (const candidate of candidates) {
    if (left < candidate.damage) return candidate.characterId;
    left -= candidate.damage;
  }
  return candidates[candidates.length - 1]!.characterId;
}
