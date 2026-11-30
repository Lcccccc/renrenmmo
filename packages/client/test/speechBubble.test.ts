import { afterEach, expect, it, vi } from 'vitest';
import { SpeechBubble } from '../src/speechBubble';

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const text = { textContent: '' };
  const animate = vi.fn(() => ({ cancel: vi.fn(), onfinish: null as (() => void) | null }));
  const element = { setAttribute: vi.fn(), append: vi.fn(), animate, remove: vi.fn(), hidden: false, style: { setProperty: vi.fn() } };
  vi.stubGlobal('document', { createElement: (tag: string) => tag === 'span' ? text : element });
  const label = { prepend: vi.fn() };
  const speech = new SpeechBubble(label as unknown as HTMLElement);
  return { text, element, animate, label, speech };
}

it('新发言复用同一个气泡，重新开始五秒计时，最后三百毫秒淡出', () => {
  const { speech, text, animate, label, element } = setup();
  speech.show('集合');
  const first = animate.mock.results[0].value;
  speech.show('<出发>');
  expect(first.cancel).toHaveBeenCalledOnce();
  expect(first.onfinish).toBeNull();
  expect(text.textContent).toBe('<出发>');
  expect(label.prepend.mock.calls).toEqual([[element], [element]]);
  expect(animate).toHaveBeenLastCalledWith([
    { opacity: 1 }, { opacity: 1, offset: 0.94 }, { opacity: 0 },
  ], { duration: 5000, fill: 'forwards' });
  const latest = animate.mock.results[1].value;
  element.remove.mockClear();
  latest.onfinish!();
  expect(element.remove).toHaveBeenCalledOnce();
  expect(speech.active).toBe(false);
});

it('离开场景取消正在播放的气泡，即使两次发言文字相同也从头计时', () => {
  const { speech, animate, element } = setup();
  speech.show('集合');
  speech.show('集合');
  expect(animate).toHaveBeenCalledTimes(2);
  element.remove.mockClear();
  speech.clear();
  expect(element.remove).toHaveBeenCalledOnce();
  const latest = animate.mock.results[1].value;
  expect(latest.onfinish).toBeNull();
  expect(latest.cancel).toHaveBeenCalledOnce();
});

it('气泡跟随角色在屏幕上的水平位置，出画时隐藏，回到画面仍使用同一次发言的期限', () => {
  const { speech, animate, element } = setup();
  speech.show('我在这里');
  speech.align(1.1);
  expect(element.hidden).toBe(true);
  speech.align(-0.9);
  expect(element.hidden).toBe(false);
  expect(element.style.setProperty).toHaveBeenLastCalledWith('--speaker-x', '5.00vw');
  expect(speech.active).toBe(true);
  expect(animate).toHaveBeenCalledOnce();
});
