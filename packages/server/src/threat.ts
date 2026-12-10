/**
 * 怪物身上的仇恨表：清空、单条删除，以及治疗档位判定。
 * 纯规则在 shared/src/threat.ts，这里只操作 Monster 上的字段。
 */
import { THREAT_ATTACKED_MS } from '@mmo/shared';
import type { Monster } from './entity';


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


/** 这只怪最近是否在打这名玩家；治疗仇恨按它分两档。 */
export function isAttackedBy(m: Monster, playerId: number, now: number): boolean {
  return m.targetId === playerId || (m.lastAttacked.get(playerId) ?? -Infinity) >= now - THREAT_ATTACKED_MS;
}

