import { afterEach, expect, it, vi } from 'vitest';
import { PASSWORD_CHANGE_UNCERTAIN_MESSAGE } from '@mmo/shared';
import { changePassword, clearSession, loadSession, saveSession } from '../src/api';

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

it('改密用当前会话提交三项密码，204 才算确认成功', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetcher);
  const body = { currentPassword: 'old123', newPassword: 'new123', confirmPassword: 'new123' };
  expect(await changePassword('session-token', body)).toEqual({ ok: true });
  expect(fetcher).toHaveBeenCalledWith('/api/password', expect.objectContaining({
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer session-token' }, body: JSON.stringify(body),
  }));
  fetcher.mockResolvedValue(new Response('', { status: 200 }));
  expect(await changePassword('session-token', body)).toMatchObject({ ok: false });
});

it('改密校验错误供表单显示，网络断开时不声称密码一定没变', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'incorrect_password', message: '当前密码不正确。' }), { status: 400 }));
  vi.stubGlobal('fetch', fetcher);
  const body = { currentPassword: 'old123', newPassword: 'new123', confirmPassword: 'new123' };
  expect(await changePassword('session-token', body)).toMatchObject({ ok: false, error: 'incorrect_password', message: '当前密码不正确。' });
  fetcher.mockRejectedValue(new Error('网络中断'));
  expect(await changePassword('session-token', body)).toMatchObject({ ok: false, message: expect.stringContaining('未能确认修改结果') });
});

it('提交结果不明时保留专用错误，供登录页提示先后尝试新旧密码', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
    error: 'password_uncertain', message: PASSWORD_CHANGE_UNCERTAIN_MESSAGE,
  }), { status: 503 })));
  expect(await changePassword('session-token', { currentPassword: 'old123', newPassword: 'new123', confirmPassword: 'new123' }))
    .toEqual({ ok: false, error: 'password_uncertain', message: PASSWORD_CHANGE_UNCERTAIN_MESSAGE });
});
