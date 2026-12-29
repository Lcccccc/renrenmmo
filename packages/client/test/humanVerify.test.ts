import { afterEach, expect, it, vi } from 'vitest';
import type { VerifyMessage } from '@mmo/shared';
import { HumanVerify } from '../src/humanVerify';

class FakeClassList {
  private readonly values = new Set<string>();
  add(value: string): void { this.values.add(value); }
  contains(value: string): boolean { return this.values.has(value); }
}

class FakeElement {
  readonly tag: string;
  children: FakeElement[] = [];
  dataset: Record<string, string> = {};
  classList = new FakeClassList();
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, ((event: { preventDefault(): void }) => void)[]>();
  id = '';
  className = '';
  textContent = '';
  type = '';
  disabled = false;
  open = false;

  constructor(tag: string) { this.tag = tag; }

  append(...nodes: FakeElement[]): void { this.children.push(...nodes); }

  replaceChildren(...nodes: FakeElement[]): void { this.children = nodes; }

  addEventListener(type: string, listener: (event: { preventDefault(): void }) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }

  getAttribute(name: string): string | null { return this.attributes.get(name) ?? null; }

  showModal(): void { this.open = true; }

  close(): void { this.open = false; }

  click(): void {
    if (this.disabled) return;
    for (const listener of this.listeners.get('click') ?? []) listener({ preventDefault() {} });
  }

  querySelector(selector: string): FakeElement | null {
    const find = (element: FakeElement): FakeElement | null => {
      for (const child of element.children) {
        if (selector.startsWith('#') && child.id === selector.slice(1)) return child;
        if (selector.startsWith('.') && child.className.split(' ').includes(selector.slice(1))) return child;
        const nested = find(child);
        if (nested) return nested;
      }
      return null;
    };
    return find(this);
  }
}

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  const appended: FakeElement[] = [];
  vi.stubGlobal('document', {
    getElementById: () => null,
    createElement: (tag: string) => new FakeElement(tag),
    body: { append: (el: FakeElement) => { appended.push(el); } },
  });
  const verify = new HumanVerify();
  return { verify, appended };
}

const MESSAGE: VerifyMessage = {
  t: 'verify', id: 9, prompt: 'asc',
  items: [{ id: 2, label: '67' }, { id: 4, label: '23' }, { id: 1, label: '88' }, { id: 3, label: '41' }],
};

it('按提示顺序点完所有数字后提交选项编号并关闭弹窗', () => {
  const { verify, appended } = fixture();
  const replies: [number, number[]][] = [];
  verify.open(MESSAGE, (id, picks) => replies.push([id, picks]));
  const dialog = appended[0]!;
  expect(verify.isOpen).toBe(true);
  expect(dialog.open).toBe(true);
  expect(dialog.querySelector('#verify-prompt')?.textContent).toBe('请按从小到大的顺序依次点击');
  expect(dialog.querySelector('#verify-hint')?.textContent).toContain('75 秒');
  const options = dialog.querySelector('#verify-options')!.children;
  expect(options.map(option => option.children[0]?.textContent)).toEqual(['67', '23', '88', '41']);
  const byId = new Map(options.map(option => [Number(option.dataset.id), option]));
  // 从小到大：23(4) → 41(3) → 67(2) → 88(1)。
  for (const id of [4, 3, 2]) {
    byId.get(id)!.click();
    expect(replies).toEqual([]);
    expect(byId.get(id)!.disabled).toBe(true);
  }
  byId.get(4)!.click(); // 重复点击不改变顺序
  byId.get(1)!.click();
  expect(replies).toEqual([[9, [4, 3, 2, 1]]]);
  expect(verify.isOpen).toBe(false);
  expect(dialog.open).toBe(false);
});

it('点选顺序错误时按实际点击顺序提交，交由服务端判定', () => {
  const { verify, appended } = fixture();
  const replies: number[][] = [];
  verify.open({ ...MESSAGE, prompt: 'desc' }, (_id, picks) => replies.push(picks));
  const dialog = appended[0]!;
  expect(dialog.querySelector('#verify-prompt')?.textContent).toBe('请按从大到小的顺序依次点击');
  const options = dialog.querySelector('#verify-options')!.children;
  const byId = new Map(options.map(option => [Number(option.dataset.id), option]));
  for (const id of [1, 2, 3, 4]) byId.get(id)!.click();
  expect(replies).toEqual([[1, 2, 3, 4]]);
});

it('验证弹窗显示剩余秒数，倒计时结束后提示正在断开', () => {
  vi.useFakeTimers();
  try {
    const { verify, appended } = fixture();
    verify.open(MESSAGE, () => {});
    const dialog = appended[0]!;
    const hint = dialog.querySelector('#verify-hint')!;
    expect(hint.textContent).toContain('75 秒');
    vi.advanceTimersByTime(1000);
    expect(hint.textContent).toContain('74 秒');
    vi.advanceTimersByTime(74_000);
    expect(hint.textContent).toBe('验证已超时，正在断开连接…');
    verify.close();
  } finally {
    vi.useRealTimers();
  }
});

it('弹窗禁止 Esc 取消，关闭后不再提交旧验证', () => {
  const { verify, appended } = fixture();
  const replies: number[][] = [];
  verify.open(MESSAGE, (_id, picks) => replies.push(picks));
  const dialog = appended[0]!;
  const cancel = dialog.listeners.get('cancel') ?? [];
  expect(cancel).toHaveLength(1);
  let prevented = false;
  cancel[0]!({ preventDefault: () => { prevented = true; } });
  expect(prevented).toBe(true);
  expect(dialog.open).toBe(true);
  verify.close();
  expect(verify.isOpen).toBe(false);
  for (const option of dialog.querySelector('#verify-options')!.children) option.click();
  expect(replies).toEqual([]);
});