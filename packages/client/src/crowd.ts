import type { CharacterKind } from '@mmo/shared';
import type { EntityView } from './entities';

export interface CrowdMember { id: number; distance2: number; foreground: boolean; pinned: boolean }

/** 所有玩家使用完整造型。优先为近处和交战目标逐帧播放动画、显示头顶信息。 */
export function foregroundPlayers(members: CrowdMember[], low: boolean): Set<number> {
  const nearest = members.filter(m => m.pinned || m.distance2 <= (low ? 24 : 36) ** 2);
  const score = (m: CrowdMember) => m.distance2 * (m.foreground ? .8 : 1);
  nearest.sort((a, b) => Number(b.pinned) - Number(a.pinned) || score(a) - score(b) || a.id - b.id);
  return new Set(nearest.slice(0, low ? 12 : 24).map(m => m.id));
}

type PlayerView = Pick<EntityView, 'installPendingOutfit' | 'installPendingEquipment'>;

/** 缓存命中和异步下载走同一额度，防止一个服装包到达时全场同时绑定骨骼。 */
export function installPlayerModels(
  remotes: ReadonlyMap<number, { kind: CharacterKind; view: PlayerView }>,
  foreground: ReadonlySet<number>,
  low: boolean,
): void {
  let outfitsLeft = 2, slotsLeft = low ? 2 : 4;
  function install(view: PlayerView): void {
    if (outfitsLeft > 0 && view.installPendingOutfit()) outfitsLeft--;
    if (slotsLeft > 0) slotsLeft -= view.installPendingEquipment(slotsLeft);
  }
  for (const id of foreground) {
    const remote = remotes.get(id);
    if (remote?.kind === 'player') install(remote.view);
    if (!outfitsLeft && !slotsLeft) return;
  }
  for (const [id, remote] of remotes) {
    if (remote.kind === 'player' && !foreground.has(id)) install(remote.view);
    if (!outfitsLeft && !slotsLeft) return;
  }
}
