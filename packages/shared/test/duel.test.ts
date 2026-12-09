import { expect, it } from 'vitest';
import { decodeClientMsg, duelInvitationProblem, encode } from '../src';

it.each([
  { t: 'duelInvite', targetId: 1 }, { t: 'duelReply', duelId: 1, accept: true },
  { t: 'duelReply', duelId: 1, accept: false }, { t: 'duelCancel', duelId: 1 }, { t: 'duelSurrender', duelId: 1 },
])('接受有效单挑意图 %j', msg => expect(decodeClientMsg(JSON.stringify(msg))).toEqual(msg));

it.each([
  { t: 'duelInvite', targetId: 0 }, { t: 'duelInvite', targetId: -1 }, { t: 'duelInvite', targetId: 1.5 },
  { t: 'duelInvite', targetId: '1' }, { t: 'duelInvite', targetId: 1, fromId: 2 },
  { t: 'duelReply', duelId: 1 }, { t: 'duelReply', duelId: 0, accept: true },
  { t: 'duelReply', duelId: 1, accept: 'true' }, { t: 'duelReply', duelId: 1, accept: true, hp: 999 },
  { t: 'duelCancel', duelId: Number.MAX_SAFE_INTEGER + 1 }, { t: 'duelSurrender', duelId: null },
  { t: 'duelState', state: { phase: 'active' } },
])('拒绝无效或越权单挑消息 %j', msg => expect(decodeClientMsg(JSON.stringify(msg))).toBeNull());

it('共用双方安全区、阵营和 12 米边界规则', () => {
  const self = { id: 1, x: 50, z: 50, faction: 'stonewatch' as const, safe: false, dead: false };
  const other = { ...self, id: 2, x: 62 };
  expect(duelInvitationProblem(self, other)).toBeNull();
  expect(duelInvitationProblem(self, { ...other, x: 62.01 })).toBe('distance');
  expect(duelInvitationProblem(self, { ...other, safe: true })).toBe('safeZone');
  expect(duelInvitationProblem(self, { ...other, faction: 'tidebound' })).toBe('faction');
  expect(decodeClientMsg(encode({ t: 'duelCancel', duelId: 3 }))).toEqual({ t: 'duelCancel', duelId: 3 });
});
