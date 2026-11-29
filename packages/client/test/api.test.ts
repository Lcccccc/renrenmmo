import { afterEach, expect, it, vi } from 'vitest';
import { clearSession, loadSession, saveSession } from '../src/api';

afterEach(() => vi.unstubAllGlobals());

it('退出只移除当前会话，保留另一个标签页新保存的登录', () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  const first = { name: '冒险者', token: 'first' };
  const second = { name: '冒险者', token: 'second' };
  saveSession(first);
  saveSession(second);
  clearSession(first.token);
  expect(loadSession()).toEqual(second);
  clearSession(second.token);
  expect(loadSession()).toBeNull();
});
