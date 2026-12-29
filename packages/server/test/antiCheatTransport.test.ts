import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { expect, it } from 'vitest';
import { WS_PATH } from '@mmo/shared';
import { socketEndpoint, type SocketPeer } from '../src/socketEndpoint';

function open(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
}

it('入口从真实 WebSocket 握手读取浏览器特征和代理地址', async () => {
  const transports: (SocketPeer['transport'] | undefined)[] = [];
  const wire = { bytes: 0, skippedSnapshots: 0, slowDisconnects: 0, sentSnapshots: 0, controlWrites: 0, controlMessages: 0 };
  const server = createServer((_, res) => res.end());
  const endpoint = socketEndpoint(server, peer => {
    transports.push(peer.transport);
    return { message() {}, closed() {} };
  }, wire);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const url = `ws://127.0.0.1:${port}${WS_PATH}`;

  const browser = new WebSocket(url, {
    headers: {
      Origin: 'https://game.example',
      'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/140 Mobile WebView',
      'Accept-Language': 'zh-CN,zh;q=0.9',
      'X-Forwarded-For': '203.0.113.8, 10.0.0.1',
    },
  });
  const script = new WebSocket(url);
  try {
    await Promise.all([open(browser), open(script)]);
    while (transports.length < 2) await new Promise(resolve => setTimeout(resolve, 5));
    expect(transports[0]).toEqual({ browser: true, ip: '203.0.113.8' });
    expect(transports[1]).toEqual({ browser: false, ip: '127.0.0.1' });
  } finally {
    const closed = [browser, script].filter(ws => ws.readyState !== WebSocket.CLOSED).map(ws => {
      const done = once(ws, 'close');
      ws.close();
      return done;
    });
    await Promise.all(closed);
    endpoint.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});