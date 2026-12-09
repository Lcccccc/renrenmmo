import type { Point } from './pathfinding';
import type { Faction } from './villages';
import { DUEL_INVITE_RANGE } from './constants';

export type DuelRequest =
  | { t: 'duelInvite'; targetId: number }
  | { t: 'duelReply'; duelId: number; accept: boolean }
  | { t: 'duelCancel' | 'duelSurrender'; duelId: number };

export type DuelEndReason = 'defeated' | 'surrender' | 'declined' | 'cancelled' | 'expired' |
  'timeout' | 'distance' | 'safeZone' | 'disconnected' | 'interrupted' | 'unavailable';

interface DuelIdentity { duelId: number; opponentId: number; opponentName: string }
export type DuelState = DuelIdentity & (
  | { phase: 'pending'; incoming: boolean; until: number }
  | { phase: 'active'; until: number }
  | { phase: 'ended'; reason: DuelEndReason; result: 'win' | 'loss' | 'cancelled' }
);

export const DUEL_ERRORS = {
  unavailable: '对方暂时无法单挑。', faction: '只能向同阵营玩家发起单挑。',
  safeZone: '请双方离开安全区后再单挑。', distance: `请靠近对方 ${DUEL_INVITE_RANGE} 米以内。`,
  blocked: '你们之间有障碍，请到彼此看得到的地方。', busy: '你或对方已有单挑邀请或正在单挑。',
  cooldown: '邀请过于频繁，请稍后再试。', expired: '这份单挑邀请已经失效。',
} as const;
export type DuelErrorReason = keyof typeof DUEL_ERRORS;

export interface DuelCandidate extends Point { id: number; dead: boolean; faction?: Faction; safe: boolean }

/** 客户端给出可用性提示，服务端用真实位置再次校验。 */
export function duelInvitationProblem(self: DuelCandidate, other: DuelCandidate): DuelErrorReason | null {
  if (self.id === other.id || self.dead || other.dead) return 'unavailable';
  if (!self.faction || !other.faction || self.faction !== other.faction) return 'faction';
  if (self.safe || other.safe) return 'safeZone';
  if (Math.hypot(self.x - other.x, self.z - other.z) > DUEL_INVITE_RANGE) return 'distance';
  return null;
}

export function duelResultText(state: Extract<DuelState, { phase: 'ended' }>): string {
  if (state.result === 'win') return state.reason === 'surrender'
    ? `${state.opponentName} 已认输，你赢得了单挑。` : `你赢得了与 ${state.opponentName} 的单挑。`;
  if (state.result === 'loss') return state.reason === 'surrender'
    ? '你已认输，切磋结束。' : `${state.opponentName} 赢得了本次单挑。`;
  const reasons: Partial<Record<DuelEndReason, string>> = {
    declined: '单挑邀请已被拒绝。', cancelled: '单挑邀请已撤销。', expired: '单挑邀请已过期。',
    timeout: '单挑时间已到，本次不分胜负。', distance: '双方距离过远，单挑已结束。',
    safeZone: '有人进入安全区，单挑已结束。', disconnected: '对方已离线，单挑已结束。',
    interrupted: '其他战斗介入，单挑已取消。', unavailable: '对方状态已改变，单挑已结束。',
  };
  return reasons[state.reason] ?? '单挑已结束。';
}
