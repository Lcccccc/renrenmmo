import { expect, it } from 'vitest';
import { PerspectiveCamera } from 'three';
import { Input } from '../src/input';

it('点商人用指针事件触发一次，抬指不再给刚打开的商品补发点击', () => {
  const canvas = Object.assign(new EventTarget(), {
    setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 5, top: 8, width: 100, height: 100 }),
  });
  const picks: number[][] = [];
  new Input(canvas as unknown as HTMLElement, new PerspectiveCamera(), () => {}, (x, y) => {
    picks.push([x, y]);
    return true;
  });
  const point = { pointerType: 'touch', pointerId: 1, clientX: 35, clientY: 44 };
  canvas.dispatchEvent(Object.assign(new Event('pointerdown'), point));
  canvas.dispatchEvent(Object.assign(new Event('pointerup'), point));
  const end = new Event('touchend', { cancelable: true });
  canvas.dispatchEvent(end);
  expect(picks).toEqual([[30, 36]]);
  expect(end.defaultPrevented).toBe(true);
});
