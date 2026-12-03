import { describe, expect, it } from 'vitest';
import { readBag, prepareForge } from '@mmo/shared';
import type { ChestState } from '@mmo/shared';
import { chestOpened, forgedItem } from '../src/interactionFeedback';

const state: ChestState = { id: 'chest_a', phase: 'cooldown', generation: 2, until: 1000 };
describe('场景成功反馈以权威结果为准', () => {
  it('初始冷却、重复广播、读条和结算均不播放领取特效', () => {
    expect(chestOpened(undefined, state)).toBe(false);
    expect(chestOpened(state, state)).toBe(false);
    expect(chestOpened({ ...state, generation: 1, phase: 'opening' }, { ...state, phase: 'settling' })).toBe(
      false,
    );
    expect(chestOpened({ ...state, generation: 1, phase: 'settling' }, state)).toBe(true);
  });
  it('打造必须同时确认原格成品、金币和材料变化', () => {
    const before = readBag({ blade_1: 1, whetstone: 2, gold: 100 });
    const index = before.slots.findIndex((s) => s?.item === 'blade_1');
    const attempt = { before, index, recipe: 'blade_2', item: 'blade_1' as const };
    const after = prepareForge(before, 5, attempt.recipe, index, attempt.item).bag!;
    expect(forgedItem(attempt, before)).toBeNull();
    expect(forgedItem(attempt, { ...after, gold: before.gold })).toBeNull();
    expect(forgedItem(attempt, after)).toBe('blade_2');
    expect(forgedItem(attempt, after, true)).toBeNull();
    expect(forgedItem(attempt, { gold: 0, slots: [] }, true)).toBeNull();
  });
});
