/**
 * 怪物身上的仇恨表：清空、单条删除、击杀瞬间的冻结快照，以及嘲讽和治疗档位判定。
 * 纯规则在 shared/src/threat.ts，这里只操作 Monster 上的字段。
 */
import { decayThreat, TAUNT_FLAT, TAUNT_MARGIN, TAUNT_MS, THREAT_ATTACKED_MS, THREAT_MAX } from '@mmo/shared';
import type { ThreatTable } from '@mmo/shared';
import type { Monster, Player } from './entity';

/** 击杀瞬间冻结的仇恨表：与怪物身上的表脱钩，并记下玩家 id 对应的永久角色编号。 */
export interface ThreatSnapshot {
  table: ThreatTable;
  characterIds: Map<number, number>;
}

/** 脱战、死亡、重生时清空整张表，连同受击记录和嘲讽状态。 */
export function clearThreat(m: Monster): void {
  m.threat.clear();
  m.lastAttacked.clear();
  m.tauntUntil = 0;
  m.tauntBy = null;
}

/** 玩家死亡、离场、断线或进入安全区时，从这只怪的表里删掉他。 */
export function forgetThreat(m: Monster, playerId: number): void {
  m.threat.delete(playerId);
  m.lastAttacked.delete(playerId);
}

/** 冻结快照：只保留还在场的玩家。结算和重试都读它，不再读怪物身上后来变化的表。 */
export function freezeThreat(m: Monster, findPlayer: (id: number) => Player | undefined): ThreatSnapshot {
  const table: ThreatTable = new Map(), characterIds = new Map<number, number>();
  for (const [id, entry] of m.threat) {
    const p = findPlayer(id);
    if (!p) continue;
    table.set(id, { ...entry });
    characterIds.set(id, p.characterId);
  }
  return { table, characterIds };
}

/** 这只怪最近是否在打这名玩家；治疗仇恨按它分两档。 */
export function isAttackedBy(m: Monster, playerId: number, now: number): boolean {
  return m.targetId === playerId || (m.lastAttacked.get(playerId) ?? -Infinity) >= now - THREAT_ATTACKED_MS;
}

/** 嘲讽：把仇恨拉到「当前最高 × 1.1」与「自身 + 50」里较大的一个，并强制目标一段时间。 */
export function applyTaunt(m: Monster, p: Player, now: number, validIds: readonly number[]): void {
  let top = 0;
  for (const id of validIds) {
    const entry = m.threat.get(id);
    if (entry) top = Math.max(top, decayThreat(entry, now));
  }
  const own = m.threat.get(p.id);
  const threat = Math.max(top * TAUNT_MARGIN, (own ? decayThreat(own, now) : 0) + TAUNT_FLAT);
  m.threat.set(p.id, { threat: Math.min(THREAT_MAX, threat), lastAt: now });
  m.tauntBy = p.id;
  m.tauntUntil = now + TAUNT_MS;
}
