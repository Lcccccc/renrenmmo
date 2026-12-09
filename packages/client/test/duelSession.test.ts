import { expect, it } from 'vitest';
import type { DuelState } from '@mmo/shared';
import { DuelSession } from '../src/duelSession';

const pending: DuelState = { phase: 'pending', duelId: 1, opponentId: 2, opponentName: '乙', incoming: false, until: 15000 };
const active: DuelState = { phase: 'active', duelId: 1, opponentId: 2, opponentName: '乙', until: 300000 };
const ended: DuelState = { phase: 'ended', duelId: 1, opponentId: 2, opponentName: '乙', result: 'win', reason: 'defeated' };
it('只在服务器确认同意后开放对手，结束立即撤销；重复与迟到状态不能重开单挑', () => {
  const s = new DuelSession();
  expect(s.busy).toBe(false); expect(s.opponentId).toBe(0);
  expect(s.receive(pending)).toBe(true); expect(s.busy).toBe(true); expect(s.opponentId).toBe(0);
  expect(s.receive(active)).toBe(true); expect(s.opponentId).toBe(2);
  expect(s.receive(pending)).toBe(false); expect(s.opponentId).toBe(2);
  expect(s.receive(ended)).toBe(true); expect(s.opponentId).toBe(0); expect(s.busy).toBe(false);
  expect(s.receive(active)).toBe(false); expect(s.receive(ended)).toBe(false);
  expect(s.receive({ ...pending, duelId: 2 })).toBe(true);
  expect(s.receive(ended)).toBe(false); expect(s.state?.duelId).toBe(2);
});
