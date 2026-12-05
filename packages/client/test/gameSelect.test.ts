import { afterEach, expect, it, vi } from 'vitest';
import { GameSelect } from '../src/gameSelect';

afterEach(() => vi.unstubAllGlobals());

function setup() {
  // 只替代布局接口，键盘处理、选择状态和关闭流程使用真实控件。
  class Element extends EventTarget {
    children: Element[] = [];
    readonly dataset: Record<string, string> = {};
    readonly attributes = new Map<string, string>();
    readonly classList = { toggle: () => {} };
    readonly style = {};
    parentElement = null;
    isConnected = true;
    disabled = false;
    hidden = false;
    scrollHeight = 72;
    clientHeight = 72;
    scrollTop = 0;
    offsetTop = 0;
    offsetHeight = 32;
    setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
    getAttribute(name: string): string | null { return this.attributes.get(name) ?? null; }
    removeAttribute(name: string): void { this.attributes.delete(name); }
    append(...children: Element[]): void { this.children.push(...children); }
    insertBefore(child: Element, before: Element | null): void {
      this.children = this.children.filter(value => value !== child);
      this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
    }
    remove(): void {}
    focus(): void {}
    closest(): null { return null; }
    getBoundingClientRect() { return { left: 20, top: 20, right: 180, bottom: 60, width: 160, height: 40 }; }
  }
  class Observer { observe(): void {} disconnect(): void {} }
  vi.stubGlobal('document', Object.assign(new EventTarget(), { createElement: () => new Element(), body: new Element() }));
  vi.stubGlobal('window', Object.assign(new EventTarget(), { innerWidth: 800, innerHeight: 600 }));
  vi.stubGlobal('MutationObserver', Observer);
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible', paddingLeft: '8', paddingTop: '8', paddingRight: '8', paddingBottom: '8' }));
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const control = new GameSelect('发送频道');
  control.setOptions([{ value: 'nearby', label: '附近' }, { value: 'world', label: '世界' }]);
  control.value = 'nearby';
  control.onChange = vi.fn();
  const key = (value: string) => {
    const event = Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key: value });
    control.element.onkeydown!.call(control.element, event as KeyboardEvent);
    return event;
  };
  return { control, key };
}

it('第一次 Esc 只取消列表，第二次 Esc 交给外层聊天处理且不改频道', () => {
  const { control, key } = setup();
  try {
    key('ArrowDown'); key('ArrowDown');
    expect(control.element.getAttribute('aria-expanded')).toBe('true');
    const first = key('Escape');
    expect(first.defaultPrevented).toBe(true);
    expect(first.cancelBubble).toBe(true);
    expect(control.element.getAttribute('aria-expanded')).toBe('false');
    expect(control.value).toBe('nearby');
    const second = key('Escape');
    expect(second.defaultPrevented).toBe(false);
    expect(second.cancelBubble).toBe(false);
    expect(control.onChange).not.toHaveBeenCalled();
  } finally { control.dispose(); }
});

it('未展开时 Esc 可以冒泡，选择控件仍拦截其他游戏快捷键', () => {
  const { control, key } = setup();
  try {
    expect(key('Escape').cancelBubble).toBe(false);
    const shortcut = key('1');
    expect(shortcut.cancelBubble).toBe(true);
    expect(shortcut.defaultPrevented).toBe(true);
    key('Escape');
    expect(control.value).toBe('nearby');
    expect(control.onChange).not.toHaveBeenCalled();
  } finally { control.dispose(); }
});
