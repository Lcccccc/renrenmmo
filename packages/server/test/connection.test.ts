import { WebSocket } from 'ws';
import { describe, expect, it } from 'vitest';
import { CHAT_VERSION, decodeServerPacket, defaultAppearance, emptyMap } from '@mmo/shared';
import type { ChatDestination, ServerMsg } from '@mmo/shared';
import { createConnection } from '../src/connection';
import { World } from '../src/world';

function peer(world: World, name: string, characterId: number) {
  const messages: ServerMsg[] = [];
  const socket = {
    readyState: WebSocket.OPEN as WebSocket['readyState'],
    bufferedAmount: 0,
    terminate() { this.readyState = WebSocket.CLOSED; },
    send(data: unknown) { messages.push(JSON.parse(String(data)) as ServerMsg); },
  };
  const conn = createConnection(socket, CHAT_VERSION);
  const id = world.join(name, conn, 0, { x: 30, z: 30 }, undefined, undefined, undefined,
    { characterId, faction: 'stonewatch', appearance: defaultAppearance('male') });
  messages.length = 0;
  return { id, socket, messages, conn };
}

describe('聊天连接的发送缓冲', () => {
  it('同一轮的可靠消息一起发，在二进制快照前提交，慢连接也不会丢掉后续离场消息', async () => {
    const packets: (string | Uint8Array)[] = [];
    const ws = { readyState: WebSocket.OPEN, bufferedAmount: 0, send: (data: string | Uint8Array) => packets.push(data), terminate() {} };
    const counts = { bytes: 0, skippedSnapshots: 0, slowDisconnects: 0 };
    const conn = createConnection(ws, CHAT_VERSION, counts, true);
    conn.send({ t: 'enter', entities: [] });
    conn.send({ t: 'equipment', id: 1, equipment: {} });
    expect(packets).toHaveLength(0);
    const frame = new Uint8Array([1, 2]);
    expect(conn.sendSnapshot!(frame)).toBe(true);
    expect(decodeServerPacket(packets[0] as string).map(m => m.t)).toEqual(['enter', 'equipment']);
    expect(packets[1]).toBe(frame);
    ws.bufferedAmount = 2 << 20;
    conn.send({ t: 'leave', ids: [1] });
    expect(conn.sendSnapshot!(frame)).toBe(false);
    await Promise.resolve();
    expect(decodeServerPacket(packets[2] as string)).toEqual([{ t: 'leave', ids: [1] }]);
    expect(counts).toMatchObject({ skippedSnapshots: 1, bytes: Buffer.byteLength(packets[0] as string) + 2 + Buffer.byteLength(packets[2] as string) });
  });

  const say = (world: World, id: number, dest: ChatDestination) => world.chat.send(id, 1,
    { t: 'chatSend', requestId: 1, text: '集合', ...dest }, 0, async () => 202);

  it('轻度拥堵可以丢快照，发送回执和对方收到的私聊仍会送达', async () => {
    const world = new World(emptyMap(256));
    const a = peer(world, '甲方', 101), b = peer(world, '乙方', 202);
    a.messages.length = 0;
    a.socket.bufferedAmount = b.socket.bufferedAmount = 2 << 20;
    a.conn.send({ t: 'snap', time: 1, entities: [] });
    expect(a.messages).toEqual([]);
    await say(world, a.id, { channel: 'whisper', to: '乙方' });
    expect(a.messages).toEqual([expect.objectContaining({ t: 'chatMessage', requestId: 1 })]);
    expect(b.messages).toEqual([expect.objectContaining({ t: 'chatMessage', from: '甲方' })]);
  });

  it('发送方超过硬上限时立即断开，即使下一次检查前缓冲已下降也不会空等回执', async () => {
    const world = new World(emptyMap(256));
    const a = peer(world, '甲方', 101), b = peer(world, '乙方', 202);
    a.socket.bufferedAmount = 9 << 20;
    await say(world, a.id, { channel: 'world' });
    a.socket.bufferedAmount = 0;
    expect(a.socket.readyState).toBe(WebSocket.CLOSED);
    expect(a.conn.chatVersion).toBe(CHAT_VERSION);
    expect(b.messages).toEqual([]);
  });

  it('收件方超过硬上限时，发送方得到对应请求的失败回执', async () => {
    const world = new World(emptyMap(256));
    const a = peer(world, '甲方', 101), b = peer(world, '乙方', 202);
    a.messages.length = 0;
    b.socket.bufferedAmount = 9 << 20;
    await say(world, a.id, { channel: 'whisper', to: '乙方' });
    expect(b.socket.readyState).toBe(WebSocket.CLOSED);
    expect(b.messages).toEqual([]);
    expect(a.messages).toEqual([{ t: 'chatError', requestId: 1, reason: 'unavailable' }]);
  });
});
