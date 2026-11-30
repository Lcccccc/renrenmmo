import { WebSocket } from 'ws';
import { encode } from '@mmo/shared';
import type { CHAT_VERSION, ServerMsg } from '@mmo/shared';
import type { Connection } from './entity';

const SNAPSHOT_DROP_BYTES = 1 << 20;
const DISCONNECT_BYTES = 8 << 20;
// 同一条广播发给很多玩家时只序列化一次。
const encoded = new WeakMap<ServerMsg, string>();

export function createConnection(
  ws: Pick<WebSocket, 'readyState' | 'bufferedAmount' | 'terminate' | 'send'>,
  chatVersion?: typeof CHAT_VERSION,
): Connection {
  function canSend(): boolean {
    if (ws.readyState !== WebSocket.OPEN) return false;
    if (ws.bufferedAmount <= DISCONNECT_BYTES) return true;
    // 连可靠回执也无法排队时立即断开，让对端结束本次会话。
    ws.terminate();
    return false;
  }

  return {
    chatVersion,
    canSend,
    send(msg) {
      if (!canSend()) return;
      // 积压时只丢快照和瞬时战斗表现。聊天回执、实体进出视野和装备等消息需要可靠投递。
      if ((msg.t === 'snap' || msg.t === 'hit' || msg.t === 'heal') && ws.bufferedAmount > SNAPSHOT_DROP_BYTES) return;
      let data = encoded.get(msg);
      if (data === undefined) {
        data = encode(msg);
        encoded.set(msg, data);
      }
      ws.send(data);
    },
  };
}
