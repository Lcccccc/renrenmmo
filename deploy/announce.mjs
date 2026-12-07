#!/usr/bin/env node
import { createConnection } from 'node:net';

const text = process.argv.slice(2).join(' ').trim();
if (!text) {
  console.error('用法：node deploy/announce.mjs "系统公告内容"');
  process.exitCode = 1;
} else {
  const path = process.env.RENRENMMO_ADMIN_SOCKET || '/run/renrenmmo/announce.sock';
  const socket = createConnection({ path });
  let received = '', finished = false;
  const fail = (message) => {
    if (finished) return;
    finished = true;
    console.error(message);
    process.exitCode = 1;
    socket.destroy();
  };
  socket.setTimeout(5000, () => fail('系统公告发送超时。'));
  socket.on('connect', () => socket.write(JSON.stringify({ text }) + '\n'));
  socket.on('data', chunk => {
    if (finished) return;
    received += chunk.toString('utf8');
    if (received.length > 512) { fail('系统公告回执无效。'); return; }
    const end = received.indexOf('\n');
    if (end < 0) return;
    let result;
    try { result = JSON.parse(received.slice(0, end)); }
    catch { fail('系统公告回执无效。'); return; }
    if (result?.ok !== true || !Number.isSafeInteger(result.recipients)) {
      fail(result?.error === 'invalid_text' ? '公告需为 1–160 字的单行文字。' : '系统公告发送失败。');
      return;
    }
    finished = true;
    console.log(`系统公告已向 ${result.recipients} 名在线玩家排队发送。`);
    socket.end();
  });
  socket.on('error', (error) => fail(`无法连接运维公告接口：${error.code || 'unknown'}`));
  socket.on('close', () => { if (!finished) fail('系统公告未收到服务器确认。'); });
}
