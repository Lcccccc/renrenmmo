import { afterEach, expect, it, vi } from 'vitest';
import { ChatPanel } from '../src/chatPanel';

vi.mock('../src/ui', () => ({ uiIcon: () => null }));
afterEach(() => vi.unstubAllGlobals());

function setup() {
  const controls = new Map<string, Control>();
  let focused: Control | null = null;
  class Control extends EventTarget {
    value = '';
    readonly dataset: Record<string, string> = {};
    oninput?: () => void;
    onclick?: (ev: MouseEvent) => void;
    onfocus?: () => void;
    onblur?: () => void;
    constructor(readonly tag = 'div', readonly parentElement: Control | null = null) { super(); }
    querySelector(selector: string): Control {
      if (!controls.has(selector)) controls.set(selector, new Control('div', this));
      return controls.get(selector)!;
    }
    closest(selector: string): Control | null {
      if (this.tag === selector || (this.tag === 'button' && selector === 'button[data-reply]' && this.dataset.reply)) return this;
      return this.parentElement?.closest(selector) ?? null;
    }
    contains(el: Control | null): boolean { return el === this || !!el?.parentElement && this.contains(el.parentElement); }
    focus(): void {
      if (focused === this) return;
      focused?.blur();
      focused = this;
      this.onfocus?.();
    }
    blur(): void { if (focused === this) { focused = null; this.onblur?.(); } }
    prepend(): void {}
    replaceChildren(): void {}
    setAttribute(): void {}
  }
  const root = new Control();
  const doc = Object.assign(new EventTarget(), { querySelector: () => root });
  Object.defineProperty(doc, 'activeElement', { get: () => focused });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('Element', Control);
  vi.stubGlobal('HTMLElement', Control);
  vi.stubGlobal('Option', class {});
  vi.stubGlobal('ResizeObserver', class { observe(): void {} });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  for (const button of ['.chat-close', '.chat-retry', '.chat-dismiss', '.chat-send']) {
    controls.set(button, new Control('button', root));
  }
  const chat = new ChatPanel();
  chat.start('松风', () => true);
  chat.setHudVisible(true);
  chat.focusFromGame();
  const body = controls.get('#chat-text')!;
  const channel = controls.get('.chat-channel')!;
  const press = (target: Control, pointerType = 'touch') => {
    const event = Object.assign(new Event('pointerdown', { cancelable: true }), { pointerType });
    Object.defineProperty(event, 'target', { value: target });
    chat.element.onpointerdown!(event as PointerEvent);
    return event.defaultPrevented;
  };
  const edit = (value: string) => { body.value = value; body.oninput!(); };
  const replyTo = (name: string) => {
    const log = controls.get('.chat-log')!;
    const button = new Control('button', log);
    button.dataset.reply = name;
    const click = new Event('click');
    Object.defineProperty(click, 'target', { value: button });
    log.onclick!(click as MouseEvent);
  };
  return { Control, controls, root, body, channel, press, edit, replyTo };
}

it('打字时触摸收起或队友名字会保留焦点到点击，仍可切换输入框和使用原生选择框', () => {
  const { Control, controls, root, body, channel, press } = setup();
  const close = controls.get('.chat-close')!, recipient = controls.get('#chat-recipient')!;
  const name = new Control('button', controls.get('.chat-log'));
  const icon = new Control('span', name);
  expect(press(close)).toBe(true);
  expect(press(name)).toBe(true);
  recipient.focus();
  expect(press(icon)).toBe(true);
  expect(press(body)).toBe(false);
  expect(press(channel)).toBe(false);
  expect(press(controls.get('.chat-log')!)).toBe(false);
  expect(press(close, 'mouse')).toBe(false);
  expect(press(controls.get('.chat-retry')!, 'mouse')).toBe(true);
  root.focus();
  expect(press(close)).toBe(false);
});

it('选词期间点另一位队友，确认的正文留在原私聊，输入框恢复所选队友的草稿', () => {
  const { controls, root, body, channel, edit, replyTo } = setup();
  replyTo('云杉');
  edit('集市见');
  replyTo('青竹');
  root.dispatchEvent(new Event('compositionstart'));
  edit('dongmen');
  body.onblur = () => {
    edit('东门集合');
    root.dispatchEvent(new Event('compositionend'));
  };
  replyTo('云杉');
  expect(channel.value).toBe('whisper');
  expect(controls.get('#chat-recipient')!.value).toBe('云杉');
  expect(body.value).toBe('集市见');
  replyTo('青竹');
  expect(body.value).toBe('东门集合');
});
