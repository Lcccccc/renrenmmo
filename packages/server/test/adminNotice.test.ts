import { execFile } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { listenAdminNotices } from '../src/adminNotice';

const run = promisify(execFile);

function request(path: string, frame: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let response = '';
    const socket = createConnection({ path }, () => socket.write(frame));
    socket.setTimeout(2000, () => { socket.destroy(); reject(new Error('公告回执超时')); });
    socket.on('data', data => { response += data.toString('utf8'); });
    socket.on('end', () => {
      try { resolve(JSON.parse(response.trim())); } catch (error) { reject(error); }
    });
    socket.on('error', reject);
  });
}

it('本机运维命令向系统频道发送一次公告，套接字限制权限并拒绝伪造与非法正文', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'renrenmmo-announce-'));
  const path = join(directory, 'announce.sock');
  const received: string[] = [];
  const server = await listenAdminNotices(path, text => { received.push(text); return 2; });
  try {
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    const cli = fileURLToPath(new URL('../../../deploy/announce.mjs', import.meta.url));
    const { stdout } = await run(process.execPath, [cli, '服务器即将升级。'], {
      env: { ...process.env, RENRENMMO_ADMIN_SOCKET: path }, timeout: 3000,
    });
    expect(stdout.trim()).toBe('系统公告已向 2 名在线玩家排队发送。');
    expect(received).toEqual(['服务器即将升级。']);
    expect(await request(path, '{"t":"systemNotice","text":"伪造"}\n')).toEqual({ ok: false, error: 'invalid' });
    expect(await request(path, JSON.stringify({ text: '公告'.repeat(161) }) + '\n')).toEqual({ ok: false, error: 'invalid_text' });
    expect(received).toEqual(['服务器即将升级。']);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  }
});
