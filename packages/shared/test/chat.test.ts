import { describe, expect, it } from 'vitest';
import { CHAT_TEXT_LIMIT, CHAT_VERSION, MAP_LAYOUT_VERSION, decodeClientMsg } from '../src';

const base = { t: 'chatSend', requestId: 3, channel: 'nearby', text: '集结' };
const decode = (m: object) => decodeClientMsg(JSON.stringify(m));

describe('聊天协议', () => {
  it('只向支持相同版本的连接开放聊天', () => {
    const join = { t: 'join', mapVersion: MAP_LAYOUT_VERSION, token: 'ticket' };
    expect(decode(join)).toEqual(join);
    expect(decode({ ...join, chatVersion: CHAT_VERSION })).toEqual({ ...join, chatVersion: CHAT_VERSION });
    expect(decode({ ...join, chatVersion: CHAT_VERSION + 1 })).toEqual(join);
    expect(decode({ ...join, chatVersion: '1' })).toBeNull();
  });
  it('规范化名字、按 Unicode 码点限制纯文本，并忽略伪造的身份位置', () => {
    const text = '🗡'.repeat(CHAT_TEXT_LIMIT);
    expect(decode({ ...base, text: ' ' + text + ' ', from: '伪造', faction: 'tidebound', x: 150, id: 12 })).toEqual({ ...base, text });
    expect(decode({ ...base, text: text + '剑' })).toBeNull();
    expect(decode({ ...base, channel: 'whisper', to: ' ＡＢ同伴 ', text: '<b>👨‍👩‍👧</b>' }))
      .toEqual({ ...base, channel: 'whisper', to: 'AB同伴', text: '<b>👨‍👩‍👧</b>' });
    for (const channel of ['party', 'alliance'] as const) {
      expect(decode({ ...base, channel, text })).toEqual({ ...base, channel, text });
    }
  });
  it('拒绝空白、控制字符、非法请求号和频道对象组合', () => {
    for (const text of [null, {}, '', '　', '\u200b', '你\u0000好', '\n消息', '草\u202e稿', '\ud800']) {
      expect(decode({ ...base, text })).toBeNull();
    }
    for (const requestId of [0, -1, 0.5, '1', 2 ** 55]) expect(decode({ ...base, requestId })).toBeNull();
    for (const fields of [{ channel: 'guild' }, { to: '队友' }, { channel: 'party', to: '队友' },
      { channel: 'alliance', to: '队友' }, { channel: 'whisper' }, { channel: 'whisper', to: '有 空格' }]) {
      expect(decode({ ...base, ...fields })).toBeNull();
    }
    expect(decode({ t: 'partyChat', requestId: 3, text: '旧队聊' })).toBeNull();
  });
});
