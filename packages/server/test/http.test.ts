import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PASSWORD_CHANGE_UNCERTAIN_MESSAGE } from '@mmo/shared';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createHttpHandler } from '../src/http';
import type { HttpDeps } from '../src/http';

const auth: HttpDeps['auth'] = {
  register: vi.fn(), login: vi.fn(), logout: vi.fn(), changePassword: vi.fn(),
};
let server: Server;
let base: string;
const body = { currentPassword: 'old-password', newPassword: 'new-password', confirmPassword: 'new-password' };

beforeAll(async () => {
  server = createServer(createHttpHandler({ auth, stats: () => ({}) }));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/password`;
});
afterAll(async () => { await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())); });
beforeEach(() => {
  vi.mocked(auth.changePassword).mockReset().mockResolvedValue({ ok: true });
});

it('修改密码需要合法的 Bearer 会话，不能从请求体提供账号或令牌绕过', async () => {
  for (const authorization of ['', 'Basic token', `Bearer ${'x'.repeat(300)}`]) {
    const res = await fetch(base, { method: 'POST', headers: { authorization }, body: JSON.stringify({ ...body, token: 'test-token', accountId: 1 }) });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: 'invalid_session' });
  }
  expect(auth.changePassword).not.toHaveBeenCalled();
});

it('成功返回不缓存的空响应，不暴露密码或令牌', async () => {
  const res = await fetch(base, { method: 'POST', headers: { authorization: 'Bearer test-token' }, body: JSON.stringify(body) });
  expect(res.status).toBe(204);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.text()).toBe('');
  expect(auth.changePassword).toHaveBeenCalledWith('test-token', body);
});

it('拒绝非对象、损坏和超长请求体，不执行改密', async () => {
  for (const invalid of ['null', '[]', '{', JSON.stringify({ ...body, newPassword: 'x'.repeat(3000) })]) {
    const res = await fetch(base, { method: 'POST', headers: { authorization: 'Bearer test-token' }, body: invalid });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'bad_request' });
  }
  expect(auth.changePassword).not.toHaveBeenCalled();
});

it('返回服务端校验错误和限流状态', async () => {
  vi.mocked(auth.changePassword).mockResolvedValue({ ok: false, status: 429, error: 'too_many_attempts', message: '请稍后再试。' });
  const res = await fetch(base, { method: 'POST', headers: { authorization: 'Bearer test-token' }, body: JSON.stringify(body) });
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({ error: 'too_many_attempts', message: '请稍后再试。' });
});

it('存储故障只返回通用信息', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    vi.mocked(auth.changePassword).mockRejectedValue(new Error('测试内部数据库错误'));
    const res = await fetch(base, { method: 'POST', headers: { authorization: 'Bearer test-token' }, body: JSON.stringify(body) });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'unavailable', message: '服务器暂时不可用，请稍后再试。' });
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain('test-token');
    expect(JSON.stringify(log.mock.calls)).not.toContain(body.currentPassword);
  } finally { log.mockRestore(); }
});

it('提交结果不明时返回专用提示，不把未确认的改密当作成功', async () => {
  vi.mocked(auth.changePassword).mockResolvedValue({
    ok: false, status: 503, error: 'password_uncertain', message: PASSWORD_CHANGE_UNCERTAIN_MESSAGE,
  });
  const res = await fetch(base, { method: 'POST', headers: { authorization: 'Bearer test-token' }, body: JSON.stringify(body) });
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ error: 'password_uncertain', message: PASSWORD_CHANGE_UNCERTAIN_MESSAGE });
});
