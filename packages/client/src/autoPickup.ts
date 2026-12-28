import type { DropInfo } from '@mmo/shared';

/** 自动拾取只负责找到附近当前有资格捡起的掉落物，实际拾取仍由服务器判定。 */
export const AUTO_PICKUP_RANGE = 12;

export interface AutoPickupCandidate {
  id: number;
  x: number;
  z: number;
  info: DropInfo;
}

export function canAutoPickup(info: DropInfo, serverNow: number): boolean {
  if (info.ownerOnly) return true;
  if (info.reservedFor && serverNow < info.reservedFor.until && info.pickupPriority !== 'owner') return false;
  if (info.partyPublicAt !== undefined && serverNow < info.partyPublicAt && !info.pickupPriority) return false;
  if (info.publicAt !== undefined && serverNow < info.publicAt && info.pickupPriority !== 'owner') return false;
  return true;
}

export function nearestAutoPickup<T extends AutoPickupCandidate>(
  drops: Iterable<T>, x: number, z: number, serverNow: number,
  maxDistance = AUTO_PICKUP_RANGE, skipId = 0,
): T | null {
  const limit = maxDistance * maxDistance;
  let best: T | null = null;
  let bestDistance = limit;
  for (const drop of drops) {
    if (drop.id === skipId || !canAutoPickup(drop.info, serverNow)) continue;
    const distance = (drop.x - x) ** 2 + (drop.z - z) ** 2;
    if (distance > limit || (best && distance >= bestDistance)) continue;
    best = drop;
    bestDistance = distance;
  }
  return best;
}