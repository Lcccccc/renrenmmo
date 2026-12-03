import { expect, it, vi } from 'vitest';
import { Box3, Vector3 } from 'three';
import { defaultAppearance, skinToneFor } from '@mmo/shared';
import { PortraitQueue, portraitKey } from '../src/portraitQueue';
import type { PortraitRequest } from '../src/portraitQueue';
import { portraitFrame } from '../src/portraits';

const request = (name = '甲'): PortraitRequest => ({ name, appearance: defaultAppearance('male') });
const settle = async () => { await Promise.resolve(); await Promise.resolve(); };

it('只排一个读回，切换目标和取消后的旧结果不覆盖新头像', async () => {
  let finish!: (image: string) => void;
  const render = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
  const queue = new PortraitQueue(render), show = vi.fn();
  queue.bind('target', request('甲'), show);
  queue.update(); queue.update();
  expect(render).toHaveBeenCalledTimes(1);
  queue.bind('target', request('乙'), show);
  finish('甲图'); await settle();
  expect(show).not.toHaveBeenCalledWith('甲图');
  queue.update(); finish('乙图'); await settle();
  expect(show).toHaveBeenLastCalledWith('乙图');
  queue.bind('target', request('丙'), show); queue.update();
  queue.bind('target', null, show); finish('丙图'); await settle();
  expect(show).toHaveBeenLastCalledWith(null);
});

it('本人和目标共享头像，命中缓存不重绘，超出容量淘汰最久未使用的图', async () => {
  const render = vi.fn(async ({ name }: PortraitRequest) => name);
  const queue = new PortraitQueue(render, 2), self = vi.fn(), target = vi.fn();
  queue.bind('self', request(), self); queue.bind('target', request(), target);
  queue.update(); await settle(); queue.update();
  expect(render).toHaveBeenCalledTimes(1);
  expect(self).toHaveBeenLastCalledWith('甲'); expect(target).toHaveBeenLastCalledWith('甲');
  queue.bind('self', null, self);
  for (const name of ['乙', '甲', '丙', '甲']) {
    queue.bind('target', request(name), target); queue.update(); await settle();
  }
  expect(render).toHaveBeenCalledTimes(3);
  queue.bind('target', request('乙'), target); queue.update(); await settle();
  expect(render).toHaveBeenCalledTimes(4);
});

it('失败保留通用头像且不逐帧重试，退出后忽略异步结果', async () => {
  const render = vi.fn(async () => { throw new Error('读回失败'); });
  const queue = new PortraitQueue(render), show = vi.fn();
  queue.bind('self', request(), show); queue.update(); await settle(); queue.update();
  expect(render).toHaveBeenCalledTimes(1);
  expect(show).toHaveBeenLastCalledWith(null);
  queue.bind('self', request('乙'), show); queue.update(); queue.dispose(); show.mockClear(); await settle();
  expect(show).not.toHaveBeenCalled();
});

it('缓存区分发型、身体、肤色；旧色与对应显式预设共用缓存', () => {
  const base = request();
  expect(portraitKey(base)).toBe(portraitKey({ ...base, appearance: { ...base.appearance, skinTone: skinToneFor(base.name) } }));
  for (const appearance of [defaultAppearance('female'), defaultAppearance('male', 'teen'),
    { ...base.appearance, hair: 'beard' }, { ...base.appearance, skinTone: 'skin-8' as const }]) {
    expect(portraitKey({ ...base, appearance })).not.toBe(portraitKey(base));
  }
});

it('头像裁切跟随头颈高度和发型外沿，少年和蓬松发型都保留上边距', () => {
  for (const height of [1.4, 1.6, 1.8]) {
    const head = new Vector3(0, height, 0), neck = new Vector3(0, height - 0.1, 0);
    const hair = new Box3(new Vector3(-0.4, height, -0.2), new Vector3(0.4, height + 0.35, 0.2));
    const frame = portraitFrame(head, neck, hair);
    expect(frame.center.y + frame.span / 2).toBeGreaterThan(hair.max.y);
    expect(frame.center.y - frame.span / 2).toBeLessThan(neck.y);
    expect(frame.span).toBeGreaterThan(hair.max.x - hair.min.x);
  }
});
