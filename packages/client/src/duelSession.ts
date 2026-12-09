import type { DuelState } from '@mmo/shared';

/** 只有可靠的状态确认能放开友方选敌；结束后的重复通知不能重新开放攻击。 */
export class DuelSession {
  state: DuelState | null = null;
  get busy(): boolean { return !!this.state && this.state.phase !== 'ended'; }
  get opponentId(): number { return this.state?.phase === 'active' ? this.state.opponentId : 0; }

  receive(state: DuelState): boolean {
    const previous = this.state;
    if (previous && (state.duelId < previous.duelId || (state.duelId === previous.duelId &&
      (previous.phase === 'ended' || previous.phase === state.phase ||
        (previous.phase === 'active' && state.phase === 'pending'))))) return false;
    this.state = state;
    return true;
  }
}
