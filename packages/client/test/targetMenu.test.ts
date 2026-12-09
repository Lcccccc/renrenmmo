import { afterEach, expect, it, vi } from 'vitest';
import { TargetMenu } from '../src/targetMenu';

afterEach(() => vi.unstubAllGlobals());

function setup(withDuel = false) {
  const doc = new EventTarget();
  let focused: ElementStub | null = null;
  const event = (type: string, fields: Record<string, unknown> = {}) => {
    const e = new Event(type, { cancelable: true });
    for (const [key, value] of Object.entries(fields)) Object.defineProperty(e, key, { value });
    return e;
  };
  class ElementStub extends EventTarget {
    disabled = false;
    textContent = '';
    hidden = false;
    className = '';
    parentElement: ElementStub | null = null;
    children: ElementStub[] = [];
    style: Record<string, string> = {};
    attributes = new Map<string, string>();
    rect = { left: 0, right: 176, top: 0, bottom: 80, width: 176, height: 80 };
    onclick?: (ev: MouseEvent) => void;
    oncontextmenu?: (ev: MouseEvent) => void;
    onpointerdown?: (ev: PointerEvent) => void;
    onkeydown?: (ev: KeyboardEvent) => void;
    get isConnected(): boolean { return this === body || !!this.parentElement?.isConnected; }
    setAttribute(key: string, value: string): void { this.attributes.set(key, value); }
    removeAttribute(key: string): void { this.attributes.delete(key); }
    append(...children: ElementStub[]): void {
      for (const child of children) { child.parentElement = this; this.children.push(child); }
    }
    contains(child: ElementStub): boolean { return child === this || this.children.some(el => el.contains(child)); }
    remove(): void {
      if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(el => el !== this);
      this.parentElement = null;
    }
    focus(): void { focused = this; doc.dispatchEvent(event('focusin', { target: this })); }
    getBoundingClientRect() { return this.rect; }
  }
  const body = new ElementStub(), portrait = new ElementStub();
  body.append(portrait);
  Object.assign(doc, { body, createElement: () => new ElementStub() });
  Object.defineProperty(doc, 'activeElement', { get: () => focused });
  const viewport = Object.assign(new EventTarget(), { offsetLeft: 0, offsetTop: 0, width: 390, height: 844 });
  const win = Object.assign(new EventTarget(), { innerWidth: 390, innerHeight: 844, visualViewport: viewport });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  const canWhisper = vi.fn(() => true), whisper = vi.fn();
  const availability = vi.fn((): string | null | undefined => null), invite = vi.fn();
  const menu = new TargetMenu(portrait as unknown as HTMLElement, canWhisper, whisper, withDuel ? { availability, invite } : undefined);
  const button = menu.button as unknown as ElementStub;
  button.rect = { left: 335, right: 379, top: 770, bottom: 814, width: 44, height: 44 };
  const popup = () => body.children.find(el => el.className === 'target-context-menu');
  const rightClick = () => {
    button.onpointerdown!(event('pointerdown', { pointerType: 'mouse' }) as PointerEvent);
    const e = event('contextmenu');
    button.oncontextmenu!(e as MouseEvent);
    return e;
  };
  const action = () => popup()!.children[1];
  return { menu, button, popup, action, rightClick, event, doc, win, viewport, whisper, canWhisper, availability, invite, focused: () => focused };
}

it('单挑绑定实体编号，点击前重新校验，换成同名的新实体后旧按钮也失效', () => {
  const s = setup(true);
  s.menu.setTarget('队友', 10); s.rightClick();
  let challenge = s.popup()!.children[2];
  expect(challenge.textContent).toBe('单挑');
  s.availability.mockReturnValue('请离开安全区'); s.menu.update();
  expect(challenge.disabled).toBe(true);
  challenge.onclick!(s.event('click') as MouseEvent); expect(s.invite).not.toHaveBeenCalled();
  s.availability.mockReturnValue(null); s.menu.update();
  s.menu.setTarget('队友', 11);
  challenge.onclick!(s.event('click') as MouseEvent); expect(s.invite).not.toHaveBeenCalled();
  s.rightClick(); challenge = s.popup()!.children[2];
  challenge.onclick!(s.event('click') as MouseEvent);
  expect(s.invite).toHaveBeenCalledExactlyOnceWith(11); expect(s.whisper).not.toHaveBeenCalled();
});

it('两个菜单项可用方向键导航，聊天未就绪时仍可单挑，非同阵营时隐藏单挑', () => {
  const s = setup(true); s.menu.setTarget('队友', 10); s.rightClick();
  s.popup()!.onkeydown!(s.event('keydown', { key: 'ArrowDown' }) as KeyboardEvent);
  expect(s.focused()).toBe(s.popup()!.children[2]);
  s.menu.close(); s.canWhisper.mockReturnValue(false); s.rightClick();
  expect(s.focused()).toBe(s.popup()!.children[2]);
  s.menu.close(); s.canWhisper.mockReturnValue(true); s.availability.mockReturnValue(undefined); s.rightClick();
  expect(s.popup()!.children).toHaveLength(2);
});

it('无玩家目标时不显示入口；右键只打开菜单，选择私聊才调用聊天入口', () => {
  const { menu, button, popup, action, rightClick, event, whisper } = setup();
  expect(button.hidden).toBe(true);
  rightClick(); expect(popup()).toBeUndefined();
  menu.setTarget('晨潮信使');
  expect(button.hidden).toBe(false);
  expect(rightClick().defaultPrevented).toBe(true);
  expect(whisper).not.toHaveBeenCalled();
  action().onclick!(event('click', { detail: 1 }) as MouseEvent);
  expect(whisper).toHaveBeenCalledExactlyOnceWith('晨潮信使', 'mouse');
  expect(popup()).toBeUndefined();
});

it('同一玩家更新不关闭菜单，换人或清除目标后旧按钮不可发送', () => {
  const { menu, popup, action, rightClick, event, whisper, button } = setup();
  menu.setTarget('晨潮信使'); rightClick();
  const original = popup(), previous = action();
  menu.setTarget('晨潮信使'); expect(popup()).toBe(original);
  menu.setTarget('石溪队友'); expect(popup()).toBeUndefined();
  previous.onclick!(event('click', { detail: 1 }) as MouseEvent);
  expect(whisper).not.toHaveBeenCalled();
  rightClick(); menu.setTarget(null);
  expect(popup()).toBeUndefined(); expect(button.hidden).toBe(true);
});

it('Esc 只关闭菜单并归还头像焦点，外部点击不阻止原操作', () => {
  const { menu, button, popup, rightClick, doc, event, focused } = setup();
  menu.setTarget('晨潮信使'); rightClick();
  const key = event('keydown', { key: 'Escape' });
  doc.dispatchEvent(key);
  expect(key.defaultPrevented).toBe(true);
  expect(popup()).toBeUndefined(); expect(focused()).toBe(button);
  const bagKey = event('keydown', { key: 'b' });
  button.onkeydown!(bagKey as KeyboardEvent);
  expect(bagKey.cancelBubble).toBe(false);
  rightClick();
  const outside = event('pointerdown', { target: doc });
  doc.dispatchEvent(outside);
  expect(popup()).toBeUndefined(); expect(outside.defaultPrevented).toBe(false);
});

it('触摸与键盘分别保留输入来源，聊天未就绪时不打开也不执行旧菜单', () => {
  const { menu, button, popup, action, event, whisper, canWhisper, rightClick } = setup();
  menu.setTarget('晨潮信使');
  button.onpointerdown!(event('pointerdown', { pointerType: 'touch' }) as PointerEvent);
  button.onclick!(event('click', { detail: 1 }) as MouseEvent);
  action().onclick!(event('click', { detail: 1 }) as MouseEvent);
  expect(whisper).toHaveBeenLastCalledWith('晨潮信使', 'touch');
  button.onclick!(event('click', { detail: 0 }) as MouseEvent);
  action().onclick!(event('click', { detail: 0 }) as MouseEvent);
  expect(whisper).toHaveBeenLastCalledWith('晨潮信使', 'keyboard');
  rightClick(); canWhisper.mockReturnValue(false);
  action().onclick!(event('click', { detail: 1 }) as MouseEvent);
  expect(whisper).toHaveBeenCalledTimes(2);
  expect(popup()).toBeUndefined();
  menu.close(); rightClick(); expect(popup()).toBeUndefined();
});

it('头像靠近右下边缘时菜单向上避让，软键盘改变可视范围时重新定位', () => {
  const { menu, popup, rightClick, viewport } = setup();
  menu.setTarget('晨潮信使'); rightClick();
  expect(popup()!.style).toMatchObject({ left: '206px', top: '684px' });
  viewport.height = 400;
  viewport.dispatchEvent(new Event('resize'));
  expect(popup()!.style.top).toBe('312px');
});
