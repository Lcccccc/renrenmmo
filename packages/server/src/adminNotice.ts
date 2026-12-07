import { chmod } from 'node:fs/promises';
import { createServer } from 'node:net';
import type { Server } from 'node:net';
import { readChatText } from '@mmo/shared';

const MAX_FRAME_BYTES = 1024;

/** 只接受一条 JSON 公告；访问权限由仅 root 可进入的运行目录和套接字共同限制。 */
export async function listenAdminNotices(path: string, announce: (text: string) => number): Promise<Server> {
  const server = createServer(socket => {
    const chunks: Buffer[] = [];
    let bytes = 0, finished = false;
    const reply = (result: { ok: true; recipients: number } | { ok: false; error: string }) => {
      if (finished) return;
      finished = true;
      socket.end(JSON.stringify(result) + '\n');
    };
    socket.setTimeout(5000, () => reply({ ok: false, error: 'timeout' }));
    socket.on('error', () => {});
    socket.on('data', chunk => {
      if (finished) return;
      bytes += chunk.length;
      if (bytes > MAX_FRAME_BYTES) { reply({ ok: false, error: 'too_large' }); return; }
      chunks.push(chunk);
      const frame = Buffer.concat(chunks);
      const end = frame.indexOf(10);
      if (end < 0) return;
      if (frame.subarray(end + 1).toString('utf8').trim()) { reply({ ok: false, error: 'invalid' }); return; }
      let request: unknown;
      try { request = JSON.parse(frame.subarray(0, end).toString('utf8')); }
      catch { reply({ ok: false, error: 'invalid' }); return; }
      if (!request || typeof request !== 'object' || Array.isArray(request) ||
          Object.keys(request).length !== 1 || !Object.hasOwn(request, 'text')) {
        reply({ ok: false, error: 'invalid' }); return;
      }
      const text = readChatText((request as { text: unknown }).text);
      if (text === null) { reply({ ok: false, error: 'invalid_text' }); return; }
      try { reply({ ok: true, recipients: announce(text) }); }
      catch { reply({ ok: false, error: 'unavailable' }); }
    });
  });
  await new Promise<void>((resolve, reject) => {
    const failed = (error: Error) => { server.off('listening', ready); reject(error); };
    const ready = () => { server.off('error', failed); resolve(); };
    server.once('error', failed);
    server.once('listening', ready);
    server.listen(path);
  });
  try { await chmod(path, 0o600); }
  catch (error) { server.close(); throw error; }
  return server;
}
