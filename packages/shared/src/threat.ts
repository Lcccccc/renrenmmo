/**
 * 仇恨：怪物按仇恨选目标，掉落归属队伍、归属人和达标资格也按仇恨计算。
 * 这里只有常量和纯函数，服务器的世界与怪物 AI、客户端的仇恨条共用同一份。
 * 数值只在本文件改；改完要同步 docs/THREAT_SYSTEM_PLAN.md 和 README。
 */
import type { AffixMap } from './items';
import type { LootCandidate } from './loot';

/** 总开关。关掉后怪物退回「最近 + 受击即切换」，掉落归属和资格回到伤害口径。 */
export const THREAT_ENABLED = true;
/** 每点实际扣血产生的仇恨。 */
export const THREAT_PER_DAMAGE = 1;
/** 坚守期间造成的伤害。 */
export const THREAT_MULTIPLIER_GUARD = 1.3;
/** 震退造成的伤害。 */
export const THREAT_MULTIPLIER_KNOCKBACK = 1.5;
/** 奥术爆破造成的伤害。 */
export const THREAT_MULTIPLIER_BLAST = 0.8;
/** 治疗正被这只怪攻击的人。 */
export const HEAL_THREAT_RATIO_ATTACKED = 0.6;
/** 治疗其他人。 */
export const HEAL_THREAT_RATIO_OTHER = 0.2;
/** 「正被这只怪攻击」的判定窗口。 */
export const THREAT_ATTACKED_MS = 3000;
/** 这么久没有新仇恨才开始衰减。 */
export const THREAT_DECAY_DELAY_MS = 8000;
/** 每秒衰减比例。 */
export const THREAT_DECAY_RATE = 0.05;
/** 切换目标要求候选仇恨达到当前目标的这个倍率。 */
export const THREAT_SWITCH_MARGIN = 1.1;
/** 切换目标要求候选仇恨至少多出这么多。 */
export const THREAT_SWITCH_FLAT = 5;
/** 两次切换的最小间隔。 */
export const THREAT_SWITCH_MIN_MS = 1500;
/** 索敌命中时写入的初始仇恨。 */
export const THREAT_INITIAL = 1;
/** 单条仇恨上限。 */
export const THREAT_MAX = 1e9;
/** OT 判定：自己的占比要达到当前目标占比的这个倍率。 */
export const THREAT_OT_MARGIN = 1.1;
/** OT 提示需要持续的时间。 */
export const THREAT_OT_MIN_MS = 500;
/** 嘲讽后的仇恨至少是当前最高的这个倍率。 */
export const TAUNT_MARGIN = 1.1;
/** 嘲讽的保底加成。 */
export const TAUNT_FLAT = 50;
/** 嘲讽强制目标的时间。 */
export const TAUNT_MS = 3000;
/** 嘲讽冷却。 */
export const TAUNT_COOLDOWN_MS = 12000;
/** 仇恨占比达到这个比例也算达标。 */
export const THREAT_ELIGIBLE_RATIO = 0.05;
/** 无队伍归属人的伤害权重。 */
export const LOOT_BLEND_DAMAGE = 0.7;
/** 无队伍归属人的仇恨权重。 */
export const LOOT_BLEND_THREAT = 0.3;
/** 仇恨符文三档的加成。 */
export const THREAT_RUNE_VALUES: readonly [number, number, number] = [0.1, 0.2, 0.3];
/** 仇恨符文汇总上限。 */
export const THREAT_RUNE_CAP = 0.5;
/** 队友仇恨记给队友的比例；0 为关。 */
export const PARTY_THREAT_SHARE = 0;
/** 群体联动开关，默认关。 */
export const THREAT_LINK_ENABLED = false;
/** 群体联动半径。 */
export const THREAT_LINK_RADIUS = 10;
/** 群体联动复制比例。 */
export const THREAT_LINK_RATIO = 0.3;
/** threatState 里最多带几条仇恨排名。 */
export const THREAT_STATE_TOP = 3;

/** 仇恨表里的一条：累计仇恨和最近一次产生仇恨的时刻。 */
export interface ThreatEntry { threat: number; lastAt: number }
/** 怪物身上的仇恨表，键是玩家 id。只存在内存，不落库、不进快照。 */
export type ThreatTable = Map<number, ThreatEntry>;

/** 往仇恨表里记一笔；开关关闭或数额无效时什么都不做。 */
export function addThreat(table: ThreatTable, playerId: number, amount: number, now: number): void {
  if (!THREAT_ENABLED || !(amount > 0)) return;
  // 条目里的 threat 是没衰减过的原值；新仇恨必须从此刻的有效值往上加，否则已经衰减掉的部分会借这一笔复活。
  const previous = table.get(playerId);
  const base = previous ? decayThreat(previous, now) : 0;
  table.set(playerId, { threat: Math.min(THREAT_MAX, base + amount), lastAt: now });
}

/**
 * 惰性结算衰减，返回此刻的有效仇恨。
 * 不改原条目，也不改 lastAt，所以同一个时刻反复读取不会重复扣。
 */
export function decayThreat(entry: ThreatEntry, now: number): number {
  const idle = now - entry.lastAt - THREAT_DECAY_DELAY_MS;
  return idle > 0 ? entry.threat * Math.pow(1 - THREAT_DECAY_RATE, idle / 1000) : entry.threat;
}

/** 表里仍然有效的玩家 id；有效与否由调用方按在场、存活、不在安全区判断。 */
export function validThreatIds(table: ThreatTable, isValid: (playerId: number) => boolean): number[] {
  const ids: number[] = [];
  for (const id of table.keys()) if (isValid(id)) ids.push(id);
  return ids;
}

/**
 * 按仇恨选目标，返回 0 表示没有有效条目。
 * 当前目标仍有效时，候选要达到「当前 × 1.1 + 5」并且距上次切换满 1.5 秒才会换；
 * 当前目标失效时直接换成仇恨最高者，平局取实体编号小者。
 */
export function chooseThreatTarget(table: ThreatTable, validIds: readonly number[], now: number,
  currentId: number, lastSwitchAt: number): number {
  let bestId = 0, bestThreat = -1, currentThreat = 0, currentValid = false;
  for (const id of validIds) {
    const entry = table.get(id);
    if (!entry) continue;
    const threat = decayThreat(entry, now);
    if (threat > bestThreat || (threat === bestThreat && id < bestId)) { bestId = id; bestThreat = threat; }
    if (id === currentId) { currentThreat = threat; currentValid = true; }
  }
  if (!bestId || bestId === currentId) return bestId;
  if (!currentValid) return bestId;
  if (now - lastSwitchAt < THREAT_SWITCH_MIN_MS) return currentId;
  return bestThreat >= currentThreat * THREAT_SWITCH_MARGIN + THREAT_SWITCH_FLAT ? bestId : currentId;
}

/**
 * 仇恨占比：只统计 windowMs 之内产生过仇恨的条目，分母为 0 时返回 0。
 * 巨龙结算用 60 秒窗口，普通怪不设窗口。
 */
export function threatShare(table: ThreatTable, playerId: number, now: number, windowMs = Infinity): number {
  let total = 0, own = 0;
  for (const [id, entry] of table) {
    if (now - entry.lastAt > windowMs) continue;
    const threat = decayThreat(entry, now);
    total += threat;
    if (id === playerId) own = threat;
  }
  return total > 0 ? own / total : 0;
}

/** 归属人抽签的候选：达标者、能不能装备本次掉落、本场伤害和本场仇恨。 */
export type ThreatLootCandidate = LootCandidate & { threat: number };

/**
 * 无队伍时抽归属人：伤害和仇恨各占一份权重，只读一次随机数。
 * 优先在能装备本次掉落的候选里抽；伤害和仇恨都为 0 时退化为等概率。
 */
export function pickBlendOwner(candidates: readonly ThreatLootCandidate[], random: () => number): number | null {
  if (!candidates.length) return null;
  const able = candidates.filter(candidate => candidate.canEquip);
  const pool = able.length ? able : candidates;
  const damage = pool.reduce((sum, candidate) => sum + Math.max(0, candidate.damage), 0);
  const threat = pool.reduce((sum, candidate) => sum + Math.max(0, candidate.threat), 0);
  const weights = pool.map(candidate =>
    (damage > 0 ? LOOT_BLEND_DAMAGE * Math.max(0, candidate.damage) / damage : 0) +
    (threat > 0 ? LOOT_BLEND_THREAT * Math.max(0, candidate.threat) / threat : 0));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (!(total > 0)) return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!.characterId;
  let left = random() * total;
  for (let i = 0; i < pool.length; i++) {
    if (left < weights[i]!) return pool[i]!.characterId;
    left -= weights[i]!;
  }
  return pool[pool.length - 1]!.characterId;
}

/** 一支队伍的仇恨总和。 */
export interface PartyThreat { partyId: number; threat: number }

/** 归属队伍：队伍仇恨总和最高者，平局取队伍编号小者；没有候选队伍时返回 null。 */
export function lootOwnerParty(parties: readonly PartyThreat[]): number | null {
  let best: PartyThreat | null = null;
  for (const party of parties) {
    if (!best || party.threat > best.threat || (party.threat === best.threat && party.partyId < best.partyId)) best = party;
  }
  return best?.partyId ?? null;
}

/** 仇恨符文加成：各装备位的仇恨符文之和，夹到上限。不进战斗属性。 */
export function threatRuneBonus(affixes: AffixMap): number {
  let sum = 0;
  for (const list of Object.values(affixes)) for (const affix of list ?? []) {
    if (affix.kind === 'threat') sum += THREAT_RUNE_VALUES[affix.tier - 1]!;
  }
  return Math.min(THREAT_RUNE_CAP, sum);
}
