import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Auth } from '../src/auth';
import type { Session } from '../src/auth';
import { hashPassword, verifyPassword } from '../src/password';
import { KEY_PREFIX } from '../src/redis';
import type { Redis } from '../src/redis';

// 密码算法有独立的真实 scrypt 测试；这里控制异步校验时机，复现登录与改密竞态。
vi.mock('../src/password', () => ({ hashPassword: vi.fn(), verifyPassword: vi.fn() }));
const hash = (password: string) => createHash('sha256').update(password).digest('hex');
const key = (token: string) => `${KEY_PREFIX}session:${hash(token)}`;
const request = { currentPassword: 'old-password', newPassword: 'new-password', confirmPassword: 'new-password' };

function fixture() {
  const account = { account_id: 7, character_id: 9, name: '测试账号', password_hash: hash(request.currentPassword), auth_version: 0, disabled_at: null as Date | null };
  const values = new Map<string, string>();
  const counts = new Map<string, number>();
  const session: Session = { accountId: 7, characterId: 9, name: account.name, authVersion: 0 };
  const token = 'original-session';
  values.set(key(token), JSON.stringify(session));
  const db = { query: vi.fn(async (sql: string, args: unknown[]) => {
    if (sql.startsWith('SELECT id, auth_version, disabled_at')) return { rows: [{ id: 7, ...account }] };
    if (sql.startsWith('SELECT')) return { rows: [{ ...account }] };
    if (sql.startsWith('UPDATE accounts SET last_login_at')) {
      return { rows: !account.disabled_at && args[0] === 7 && args[1] === account.auth_version && args[2] === account.password_hash ? [{ id: 7 }] : [] };
    }
    if (sql.startsWith('UPDATE accounts SET password_hash')) {
      if (account.disabled_at || args[1] !== 7 || args[2] !== account.auth_version || args[3] !== account.password_hash) return { rows: [] };
      account.password_hash = args[0] as string;
      account.auth_version++;
      return { rows: [{ auth_version: account.auth_version }] };
    }
    if (sql.startsWith('UPDATE accounts SET auth_version')) {
      account.auth_version++;
      return { rows: [{ auth_version: account.auth_version }] };
    }
    throw new Error('测试遇到未处理的 SQL');
  }) };
  const redis = {
    getEx: vi.fn(async (key: string) => values.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => { values.set(key, value); }),
    del: vi.fn(async (key: string) => { values.delete(key); counts.delete(key); }),
    multi: () => {
      let selected = '';
      const transaction = {
        incr: (key: string) => { selected = key; return transaction; },
        expire: () => transaction,
        exec: async () => {
          const n = (counts.get(selected) ?? 0) + 1;
          counts.set(selected, n);
          return [n, 1];
        },
      };
      return transaction;
    },
  };
  const auth = new Auth(db as unknown as Pool, redis as unknown as Redis);
  return { auth, db, redis, values, account, session, token, counts };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(hashPassword).mockReset().mockImplementation(async password => hash(password));
  vi.mocked(verifyPassword).mockReset().mockImplementation(async (password, stored) => hash(password) === stored);
});
afterEach(() => vi.restoreAllMocks());

describe('修改密码与会话失效', () => {
  it('需要有效会话，输入非法或当前密码错误时不更新账号', async () => {
    const f = fixture();
    expect(await f.auth.changePassword('unknown', request)).toMatchObject({ ok: false, status: 401 });
    expect(await f.auth.changePassword(f.token, { ...request, confirmPassword: 'mismatch' })).toMatchObject({ ok: false, status: 400 });
    expect(await f.auth.changePassword(f.token, { ...request, currentPassword: 'wrong-password' })).toMatchObject({ ok: false, error: 'incorrect_password' });
    expect(f.account.auth_version).toBe(0);
    expect(f.account.password_hash).toBe(hash(request.currentPassword));
    expect(await f.auth.resolveSession(f.token)).toEqual(f.session);
  });

  it('只保存哈希并原子提高版本，所有旧会话失效，新密码可重新登录', async () => {
    const f = fixture();
    f.values.set(key('other-device'), JSON.stringify(f.session));
    const callback = vi.fn(() => expect(f.auth.isSessionCurrent(f.session)).toBe(false));
    f.auth.onSessionsInvalidated = callback;
    expect(await f.auth.changePassword(f.token, request)).toEqual({ ok: true });
    expect(callback).toHaveBeenCalledWith(7);
    expect(f.account.password_hash).toBe(hash(request.newPassword));
    expect(f.account.password_hash).not.toContain(request.newPassword);
    expect(f.account.auth_version).toBe(1);
    expect(await f.auth.resolveSession(f.token)).toBeNull();
    expect(await f.auth.resolveSession('other-device')).toBeNull();
    expect(await f.auth.login(f.account.name, request.currentPassword)).toMatchObject({ ok: false });
    const loggedIn = await f.auth.login(f.account.name, request.newPassword);
    expect(loggedIn.ok).toBe(true);
    if (!loggedIn.ok) throw new Error('新密码未能登录');
    expect(await f.auth.resolveSession(loggedIn.token)).toMatchObject({ authVersion: 1, accountId: 7 });
    expect(f.values.has(loggedIn.token)).toBe(false);
    expect([...f.values.keys()].every(k => k.startsWith(KEY_PREFIX))).toBe(true);
  });

  it('兼容迁移前会话，但改密后重启服务也不能重新使用旧会话', async () => {
    const f = fixture();
    const { authVersion: _version, ...legacy } = f.session;
    f.values.set(key(f.token), JSON.stringify(legacy));
    expect(await f.auth.resolveSession(f.token)).toEqual(f.session);
    expect(await f.auth.changePassword(f.token, request)).toEqual({ ok: true });
    const restarted = new Auth(f.db as unknown as Pool, f.redis as unknown as Redis);
    expect(await restarted.resolveSession(f.token)).toBeNull();
  });

  it('拒绝损坏或非法版本会话', async () => {
    const f = fixture();
    for (const raw of ['null', '[]', 'invalid JSON', JSON.stringify({ ...f.session, authVersion: -1 }), JSON.stringify({ ...f.session, authVersion: '0' }), JSON.stringify({ ...f.session, accountId: 0 })]) {
      f.values.set(key(f.token), raw);
      expect(await f.auth.resolveSession(f.token)).toBeNull();
    }
  });

  it('同账号最多五次密码校验，第六次被限流', async () => {
    const f = fixture();
    for (let i = 0; i < 5; i++) await f.auth.changePassword(f.token, { ...request, currentPassword: 'wrong-password' });
    expect(await f.auth.changePassword(f.token, request)).toMatchObject({ ok: false, status: 429 });
    expect(verifyPassword).toHaveBeenCalledTimes(5);
    expect(f.account.auth_version).toBe(0);
  });

  it('并发提交只能有一个成功，不会用旧密码覆盖已更新的密码', async () => {
    const f = fixture();
    const results = await Promise.all([
      f.auth.changePassword(f.token, request),
      f.auth.changePassword(f.token, { ...request, newPassword: 'second-password', confirmPassword: 'second-password' }),
    ]);
    expect(results.filter(r => r.ok)).toHaveLength(1);
    expect(results.find(r => !r.ok)).toMatchObject({ status: 409 });
    expect(f.account.auth_version).toBe(1);
  });

  it('改密不依赖 Redis 删除或写入；提交后 Redis 故障不影响旧会话失效', async () => {
    const f = fixture();
    f.redis.del.mockRejectedValue(new Error('Redis 不可用'));
    f.redis.set.mockRejectedValue(new Error('Redis 不可用'));
    expect(await f.auth.changePassword(f.token, request)).toEqual({ ok: true });
    expect(await f.auth.resolveSession(f.token)).toBeNull();
  });

  it('改密写入未提交时也撤销旧会话，重新登录可继续使用原密码', async () => {
    const f = fixture();
    const query = f.db.query.getMockImplementation()!;
    f.db.query.mockImplementation(async (sql, args) => {
      if (sql.startsWith('UPDATE accounts SET password_hash')) throw new Error('数据库不可用');
      return query(sql, args);
    });
    f.auth.onSessionsInvalidated = vi.fn();
    expect(await f.auth.changePassword(f.token, request)).toMatchObject({ ok: false, error: 'password_uncertain', status: 503 });
    expect(f.auth.onSessionsInvalidated).toHaveBeenCalledWith(7);
    expect(f.auth.isSessionCurrent(f.session)).toBe(false);
    expect(f.auth.sessionInvalidation(f.session)).toBe('password_uncertain');
    expect(await f.auth.resolveSession(f.token)).toBeNull();
    expect(f.account.password_hash).toBe(hash(request.currentPassword));
    const login = await f.auth.login(f.account.name, request.currentPassword);
    if (!login.ok) throw new Error('未提交的改密不能锁死账号');
    expect(await f.auth.resolveSession(login.token)).toMatchObject({ authVersion: 1 });
  });

  it('登录还在校验旧密码时改密，不会签发有效会话', async () => {
    const f = fixture();
    let release!: (value: boolean) => void;
    const waiting = new Promise<boolean>(resolve => { release = resolve; });
    vi.mocked(verifyPassword).mockImplementationOnce(() => waiting);
    const login = f.auth.login(f.account.name, request.currentPassword);
    await vi.waitFor(() => expect(verifyPassword).toHaveBeenCalledTimes(1));
    expect(await f.auth.changePassword(f.token, request)).toEqual({ ok: true });
    release(true);
    expect(await login).toMatchObject({ ok: false, error: 'bad_credentials' });
  });

  it('会话正在写 Redis 时改密，也不会返回可用的旧登录', async () => {
    const f = fixture();
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    f.redis.set.mockImplementationOnce(async (key, value) => { f.values.set(key, value); await waiting; });
    const login = f.auth.login(f.account.name, request.currentPassword);
    await vi.waitFor(() => expect(f.redis.set).toHaveBeenCalledTimes(1));
    expect(await f.auth.changePassword(f.token, request)).toEqual({ ok: true });
    release();
    expect(await login).toMatchObject({ ok: false });
    expect(f.redis.del).toHaveBeenCalledTimes(2);
  });

  it('先提交的改密响应迟到，不得恢复已经撤销的版本或放行旧读档', async () => {
    const f = fixture();
    const committed = deferred(), firstAck = deferred(), readCaptured = deferred(), readAck = deferred();
    const query = f.db.query.getMockImplementation()!;
    let delayRead = false;
    f.db.query.mockImplementation(async (sql, args) => {
      const result = await query(sql, args);
      if (sql.startsWith('UPDATE accounts SET password_hash') &&
          (result.rows[0] as { auth_version?: number } | undefined)?.auth_version === 1) {
        committed.resolve();
        await firstAck.promise;
      }
      if (sql.startsWith('SELECT auth_version') && delayRead) {
        delayRead = false;
        readCaptured.resolve();
        await readAck.promise;
      }
      return result;
    });
    const first = f.auth.changePassword(f.token, request);
    await committed.promise;
    const loggedIn = await f.auth.login(f.account.name, request.newPassword);
    if (!loggedIn.ok) throw new Error('第一次提交后的新密码应能登录');
    const versionOne = await f.auth.resolveSession(loggedIn.token);
    if (!versionOne) throw new Error('第一次改密后的会话应有效');
    delayRead = true;
    const entering = f.auth.resolveSession(loggedIn.token);
    await readCaptured.promise;
    expect(await f.auth.changePassword(loggedIn.token, {
      currentPassword: request.newPassword, newPassword: 'final-password', confirmPassword: 'final-password',
    })).toEqual({ ok: true });
    expect(f.auth.isSessionCurrent(versionOne)).toBe(false);
    firstAck.resolve();
    expect(await first).toEqual({ ok: true });
    readAck.resolve();
    expect(await entering).toBeNull();
    expect(f.auth.isSessionCurrent(versionOne)).toBe(false);
    expect(f.account.auth_version).toBe(2);
  });

  it('密码已提交但应答丢失时，仍撤销在线会话与已读出的进场会话', async () => {
    const f = fixture();
    const query = f.db.query.getMockImplementation()!;
    f.db.query.mockImplementation(async (sql, args) => {
      const result = await query(sql, args);
      if (sql.startsWith('UPDATE accounts SET password_hash')) throw new Error('模拟提交后的连接中断');
      return result;
    });
    const online = await f.auth.resolveSession(f.token);
    if (!online) throw new Error('初始会话应有效');
    const revoked: boolean[] = [];
    f.auth.onSessionsInvalidated = () => revoked.push(!f.auth.isSessionCurrent(online));
    expect(await f.auth.changePassword(f.token, request)).toMatchObject({ ok: false, error: 'password_uncertain' });
    expect(revoked).toContain(true);
    expect(f.auth.isSessionCurrent(online)).toBe(false);
    expect(await f.auth.resolveSession(f.token)).toBeNull();
    expect(f.account.password_hash).toBe(hash(request.newPassword));
    expect(f.account.auth_version).toBe(2);
    expect(await f.auth.login(f.account.name, request.currentPassword)).toMatchObject({ ok: false });
    const login = await f.auth.login(f.account.name, request.newPassword);
    if (!login.ok) throw new Error('提交已成功时新密码应能登录');
    expect(await f.auth.resolveSession(login.token)).toMatchObject({ authVersion: 2 });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(request.currentPassword);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(request.newPassword);
  });

  it.each([false, true])('数据库仍不可用时禁止进场，恢复后允许正确密码登录（原提交=%s）', async (committed) => {
    const f = fixture();
    const query = f.db.query.getMockImplementation()!;
    let unavailable = true;
    let recoveryAttempts = 0;
    f.db.query.mockImplementation(async (sql, args) => {
      if (sql.startsWith('UPDATE accounts SET password_hash')) {
        if (committed) await query(sql, args);
        throw new Error('改密结果不明');
      }
      if (sql.startsWith('UPDATE accounts SET auth_version')) {
        recoveryAttempts++;
        if (unavailable) throw new Error('数据库仍不可用');
      }
      return query(sql, args);
    });
    expect(await f.auth.changePassword(f.token, request)).toMatchObject({ error: 'password_uncertain' });
    expect(f.auth.isSessionCurrent(f.session)).toBe(false);
    const password = committed ? request.newPassword : request.currentPassword;
    await expect(f.auth.login(f.account.name, password)).rejects.toThrow('数据库仍不可用');
    await expect(f.auth.resolveSession(f.token)).rejects.toThrow('数据库仍不可用');
    expect(f.redis.set).not.toHaveBeenCalled();
    expect(f.auth.sessionInvalidation(f.session)).toBe('password_uncertain');
    unavailable = false;
    const login = await f.auth.login(f.account.name, password);
    if (!login.ok) throw new Error('数据库恢复后应能登录');
    expect(await f.auth.resolveSession(login.token)).toMatchObject({ authVersion: committed ? 2 : 1 });
    expect(await f.auth.resolveSession(f.token)).toBeNull();
    expect(recoveryAttempts).toBe(4);
  });

  it('恢复写入的应答也丢失时继续禁止进场，再次确认只提高版本而不重写密码', async () => {
    const f = fixture();
    const query = f.db.query.getMockImplementation()!;
    let loseRecoveryAck = true;
    f.db.query.mockImplementation(async (sql, args) => {
      const result = await query(sql, args);
      if (sql.startsWith('UPDATE accounts SET password_hash') ||
          sql.startsWith('UPDATE accounts SET auth_version') && loseRecoveryAck) throw new Error('提交后的连接中断');
      return result;
    });
    expect(await f.auth.changePassword(f.token, request)).toMatchObject({ error: 'password_uncertain' });
    expect(f.account.auth_version).toBe(2);
    expect(f.auth.isSessionCurrent(f.session)).toBe(false);
    loseRecoveryAck = false;
    const login = await f.auth.login(f.account.name, request.newPassword);
    if (!login.ok) throw new Error('再次确认后应能登录');
    expect(f.account.auth_version).toBe(3);
    expect(f.account.password_hash).toBe(hash(request.newPassword));
    expect(await f.auth.resolveSession(login.token)).toMatchObject({ authVersion: 3 });
  });

  it('确认失效期间的并发进场共用一次恢复写入，迟到的旧读档仍被拒绝', async () => {
    const f = fixture();
    const query = f.db.query.getMockImplementation()!;
    const readCaptured = deferred(), readAck = deferred(), recovering = deferred(), recoveryAck = deferred();
    let delayRead = true, recoveries = 0;
    f.db.query.mockImplementation(async (sql, args) => {
      if (sql.startsWith('UPDATE accounts SET password_hash')) throw new Error('改密提交中断');
      const result = await query(sql, args);
      if (sql.startsWith('SELECT auth_version') && delayRead) {
        delayRead = false;
        readCaptured.resolve();
        await readAck.promise;
      }
      if (sql.startsWith('UPDATE accounts SET auth_version')) {
        recoveries++;
        recovering.resolve();
        await recoveryAck.promise;
      }
      return result;
    });
    const oldRead = f.auth.resolveSession(f.token);
    await readCaptured.promise;
    const change = f.auth.changePassword(f.token, request);
    await recovering.promise;
    const attempts = [f.auth.resolveSession(f.token), f.auth.resolveSession(f.token)];
    expect(f.auth.isSessionCurrent(f.session)).toBe(false);
    recoveryAck.resolve();
    expect(await change).toMatchObject({ error: 'password_uncertain' });
    expect(await Promise.all(attempts)).toEqual([null, null]);
    readAck.resolve();
    expect(await oldRead).toBeNull();
    expect(recoveries).toBe(1);
  });

  it('较早的恢复应答不能解除较新的提交异常，重试后仍能正常登录', async () => {
    const f = fixture();
    const query = f.db.query.getMockImplementation()!;
    const bothWriting = deferred(), secondFailure = deferred(), recovering = deferred(), firstRecoveryAck = deferred();
    let writes = 0, recoveries = 0;
    f.db.query.mockImplementation(async (sql, args) => {
      if (sql.startsWith('UPDATE accounts SET password_hash')) {
        if (++writes === 1) await bothWriting.promise;
        else { bothWriting.resolve(); await secondFailure.promise; }
        throw new Error('模拟并发写入结果不明');
      }
      if (sql.startsWith('UPDATE accounts SET auth_version')) {
        const attempt = ++recoveries;
        const result = await query(sql, args);
        if (attempt === 1) { recovering.resolve(); await firstRecoveryAck.promise; }
        if (attempt === 2) throw new Error('较新的恢复应答中断');
        return result;
      }
      return query(sql, args);
    });
    const first = f.auth.changePassword(f.token, request);
    const second = f.auth.changePassword(f.token, request);
    await recovering.promise;
    secondFailure.resolve();
    expect(await second).toMatchObject({ error: 'password_uncertain' });
    firstRecoveryAck.resolve();
    expect(await first).toMatchObject({ error: 'password_uncertain' });
    expect(f.auth.isSessionCurrent({ ...f.session, authVersion: 2 })).toBe(false);
    const login = await f.auth.login(f.account.name, request.currentPassword);
    if (!login.ok) throw new Error('后续重试应恢复登录');
    expect(await f.auth.resolveSession(login.token)).toMatchObject({ authVersion: 3 });
    expect(await f.auth.resolveSession(f.token)).toBeNull();
  });
});

describe('账号禁用', () => {
  it('密码正确时提示禁用；错误密码仍按错误凭据处理，旧令牌和改密均不可用', async () => {
    const f = fixture();
    f.account.disabled_at = new Date();
    f.account.auth_version++;
    expect(await f.auth.login(f.account.name, request.currentPassword)).toMatchObject({
      ok: false, status: 403, error: 'account_disabled',
    });
    expect(await f.auth.login(f.account.name, 'wrong-password')).toMatchObject({
      ok: false, status: 401, error: 'bad_credentials',
    });
    expect(f.redis.set).not.toHaveBeenCalled();
    expect(await f.auth.resolveSessionForEntry(f.token)).toEqual({ session: null, disabled: true });
    expect(await f.auth.resolveSession(f.token)).toBeNull();
    expect(await f.auth.changePassword(f.token, request)).toMatchObject({ ok: false, error: 'invalid_session' });
    const restarted = new Auth(f.db as unknown as Pool, f.redis as unknown as Redis);
    expect(await restarted.resolveSession(f.token)).toBeNull();
  });

  it('在线账号被禁用后通知踢下线；解禁后新登录可用，禁用前的令牌仍失效', async () => {
    const f = fixture();
    const callback = vi.fn(() => expect(f.auth.sessionInvalidation(f.session)).toBe('account_disabled'));
    f.auth.onSessionsInvalidated = callback;
    f.account.disabled_at = new Date();
    f.account.auth_version++;
    await f.auth.syncConnectedSessions([f.session, f.session]);
    expect(callback).toHaveBeenCalledOnce();
    expect(callback).toHaveBeenCalledWith(7);
    expect(await f.auth.resolveSession(f.token)).toBeNull();

    f.account.disabled_at = null;
    f.account.auth_version++;
    expect(await f.auth.resolveSessionForEntry(f.token)).toEqual({ session: null, disabled: false });
    expect(await f.auth.resolveSession(f.token)).toBeNull();
    const login = await f.auth.login(f.account.name, request.currentPassword);
    if (!login.ok) throw new Error('解禁后应该允许登录');
    expect(await f.auth.resolveSession(login.token)).toMatchObject({ accountId: 7, authVersion: 2 });
  });

  it('登录校验密码期间被禁用，不会签发会话', async () => {
    const f = fixture();
    let release!: (value: boolean) => void;
    const waiting = new Promise<boolean>(resolve => { release = resolve; });
    vi.mocked(verifyPassword).mockImplementationOnce(() => waiting);
    const login = f.auth.login(f.account.name, request.currentPassword);
    await vi.waitFor(() => expect(verifyPassword).toHaveBeenCalledTimes(1));
    f.account.disabled_at = new Date();
    f.account.auth_version++;
    release(true);
    expect(await login).toMatchObject({ ok: false, error: 'bad_credentials' });
    expect(f.redis.set).not.toHaveBeenCalled();
  });
});
