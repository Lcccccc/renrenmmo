import { expect, it, vi } from 'vitest';
import { AuthAttempt, authProblems, capsLockActive } from '../src/authState';
import type { AuthOutcome } from '../src/api';

const input = { username: '冒险者', password: 'good123', confirmPassword: 'good123' };

it('登录与注册沿用账号归一化规则，注册才要求确认密码', () => {
  expect(authProblems('register', { ...input, username: '  ＡＢＣ  ' })).toEqual({});
  expect(authProblems('login', { ...input, confirmPassword: '' })).toEqual({});
  expect(authProblems('register', { ...input, confirmPassword: '' })).toHaveProperty('confirmPassword');
  expect(authProblems('register', { ...input, confirmPassword: ' good123' })).toHaveProperty('confirmPassword');
});

it('指出每个无效字段，不截断或修剪密码', () => {
  expect(Object.keys(authProblems('register', { username: '!', password: 'a', confirmPassword: 'b' })))
    .toEqual(['username', 'password', 'confirmPassword']);
  expect(authProblems('register', { ...input, password: ' 1234 ', confirmPassword: ' 1234 ' })).toEqual({});
  expect(authProblems('login', { ...input, username: 'a'.repeat(17), password: 'a'.repeat(73) }))
    .toMatchObject({ username: expect.any(String), password: expect.any(String) });
});

it.each(['keydown', 'keyup'])('普通 %s 事件不提供修饰键查询时安全隐藏提示', type => {
  expect(capsLockActive(new Event(type))).toBe(false);
});

it.each([undefined, null, true, 'CapsLock', {}])('无效的修饰键查询属性 %j 不会被调用', getModifierState => {
  const event = Object.assign(new Event('keydown'), { getModifierState });
  expect(capsLockActive(event)).toBe(false);
});

it('查询时保留事件作为接收者，正确反映大写锁定的开启与关闭', () => {
  let locked = true;
  const event = new Event('keydown');
  const query = vi.fn(function (this: Event, key: string) {
    expect(this).toBe(event);
    expect(key).toBe('CapsLock');
    return locked;
  });
  Object.assign(event, { getModifierState: query });
  expect(capsLockActive(event)).toBe(true);
  locked = false;
  expect(capsLockActive(event)).toBe(false);
  expect(query).toHaveBeenCalledTimes(2);
});

function deferred() {
  let resolve!: (value: AuthOutcome) => void;
  const promise = new Promise<AuthOutcome>(done => { resolve = done; });
  return { promise, resolve };
}

it('等待期间只发送一次，完成后才能再次提交', async () => {
  const state = new AuthAttempt();
  const first = deferred();
  const send = vi.fn(() => first.promise);
  const running = state.run(send);
  expect(state.pending).toBe(true);
  expect(await state.run(send)).toBeNull();
  expect(send).toHaveBeenCalledTimes(1);
  const failure = { ok: false as const, message: '账号或密码不正确。' };
  first.resolve(failure);
  expect(await running).toEqual(failure);
  expect(state.pending).toBe(false);
  expect(await state.run(async () => failure)).toEqual(failure);
});

it('失效的旧请求不能覆盖新登录或解除新请求的等待状态', async () => {
  const state = new AuthAttempt();
  const first = deferred(), second = deferred();
  const oldRequest = state.run(() => first.promise);
  state.reset();
  const newRequest = state.run(() => second.promise);
  first.resolve({ ok: true, name: '旧账号', token: 'old' });
  expect(await oldRequest).toBeNull();
  expect(state.pending).toBe(true);
  const success = { ok: true as const, name: '新账号', token: 'new' };
  second.resolve(success);
  expect(await newRequest).toEqual(success);
  expect(state.pending).toBe(false);
});
