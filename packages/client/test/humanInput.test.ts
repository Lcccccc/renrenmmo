import { expect, it } from 'vitest';
import { HUMAN_INPUT_WINDOW_MS } from '@mmo/shared';
import { HumanInputTracker } from '../src/humanInput';

function fakeWindow() {
  const listeners = new Map<string, ((event: Event) => void)[]>();
  const target = {
    addEventListener(type: string, listener: (event: Event) => void) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
  } as unknown as Window;
  return {
    target, listeners,
    fire(type: string, isTrusted: boolean) {
      for (const listener of listeners.get(type) ?? []) listener({ isTrusted } as Event);
    },
  };
}

it('只认浏览器可信输入，超过时间窗口后恢复为没有真人操作', () => {
  const { target, fire } = fakeWindow();
  const tracker = new HumanInputTracker();
  expect(tracker.recent()).toBe(false);
  tracker.watch(target);
  fire('keydown', false);
  fire('pointerdown', false);
  expect(tracker.recent()).toBe(false);
  fire('keydown', true);
  expect(tracker.recent()).toBe(true);
  expect(tracker.recent(performance.now() + HUMAN_INPUT_WINDOW_MS - 100)).toBe(true);
  expect(tracker.recent(performance.now() + HUMAN_INPUT_WINDOW_MS + 1000)).toBe(false);
  fire('pointermove', false);
  fire('pointermove', true);
  expect(tracker.recent()).toBe(true);
});

it('监听键盘、指针、滚轮和触摸输入', () => {
  const { target, listeners } = fakeWindow();
  new HumanInputTracker().watch(target);
  expect([...listeners.keys()].sort()).toEqual(
    ['keydown', 'pointerdown', 'pointermove', 'touchmove', 'touchstart', 'wheel'],
  );
});