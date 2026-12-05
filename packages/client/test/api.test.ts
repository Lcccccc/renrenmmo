import { afterEach, expect, it, vi } from 'vitest';
import { PASSWORD_CHANGE_UNCERTAIN_MESSAGE } from '@mmo/shared';
import { AUTH_TIMEOUT_MS, changePassword, clearSession, loadSession, login, register, saveSession } from '../src/api';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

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

it('登录注册保持接口格式，保留可定位到字段的服务端错误码', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ token: 'test-token', name: '冒险者' })));
  vi.stubGlobal('fetch', fetcher);
  expect(await login('冒险者', 'secret1')).toEqual({ ok: true, token: 'test-token', name: '冒险者' });
  expect(fetcher).toHaveBeenCalledWith('/api/login', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ username: '冒险者', password: 'secret1' }), signal: expect.any(AbortSignal),
  }));
  fetcher.mockResolvedValue(new Response(JSON.stringify({ error: 'username_taken', message: '账号名已被注册。' }), { status: 409 }));
  expect(await register('冒险者', 'secret1')).toEqual({ ok: false, error: 'username_taken', message: '账号名已被注册。' });
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ username: '冒险者', password: 'secret1' });
});

it('网络失败或代理错误页返回玩家可理解的错误，注册断线不声称一定失败', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response('<html>错误</html>', { status: 502 }));
  vi.stubGlobal('fetch', fetcher);
  expect(await login('冒险者', 'secret1')).toMatchObject({ ok: false, message: '服务器暂时不可用，请稍后再试。' });
  fetcher.mockRejectedValue(new Error('测试网络故障'));
  expect(await login('冒险者', 'secret1')).toMatchObject({ ok: false, message: expect.stringContaining('检查网络') });
  expect(await register('冒险者', 'secret1')).toMatchObject({ ok: false, message: expect.stringContaining('注册结果尚未确认') });
});

it.each(['请求', '响应体'])('登录的 20 秒超时覆盖%s，并释放计时器', async phase => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => {
    const waiting = () => new Promise<never>((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(new DOMException('测试超时', 'AbortError')), { once: true });
    });
    return phase === '请求' ? waiting() : Promise.resolve({ ok: true, json: waiting });
  }));
  let finished = false;
  const request = login('冒险者', 'secret1').then(value => { finished = true; return value; });
  await vi.advanceTimersByTimeAsync(AUTH_TIMEOUT_MS - 1);
  expect(finished).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await request).toMatchObject({ ok: false, message: expect.stringContaining('登录等待超时') });
  expect(vi.getTimerCount()).toBe(0);
});
