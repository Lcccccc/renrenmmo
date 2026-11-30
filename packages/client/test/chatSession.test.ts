import { describe, expect, it } from 'vitest';
import { CHAT_HISTORY_LIMIT } from '@mmo/shared';
import type { ChatDestination, ChatMessage, ChatSend } from '@mmo/shared';
import { ChatSession } from '../src/chatSession';

function setup() {
  const sent: ChatSend[] = [];
  const s = new ChatSession('守望者', m => { sent.push(m); return true; });
  return { s, sent };
}

function message(id: number, dest: ChatDestination, from = '守望者', requestId?: number): ChatMessage {
  return { ...dest, t: 'chatMessage', id, requestId, from, faction: 'stonewatch', time: id * 1000, text: '集合' };
}

describe('本次连接的聊天记录和草稿', () => {
  it('回显之前保留草稿，确认只清掉原频道原版本的草稿', () => {
    const { s, sent } = setup();
    s.show(); s.edit('附近草稿'); s.send(); s.send();
    expect(sent).toHaveLength(1); expect(s.visible()).toEqual([]); expect(s.draft.text).toBe('附近草稿');
    s.select('world'); s.edit('世界草稿');
    const echo = message(1, { channel: 'nearby' }, s.name, 1);
    s.receive(echo); s.receive(echo);
    expect(s.draft.text).toBe('世界草稿');
    s.select('nearby'); expect(s.draft.text).toBe(''); expect(s.visible()).toHaveLength(1);
    s.edit('已经发送'); s.send(); s.edit('修改后又改回'); s.edit('已经发送');
    s.receive(message(2, { channel: 'nearby' }, s.name, 2));
    expect(s.draft.text).toBe('已经发送');
  });

  it('失败草稿只出现在对应私聊，且不会发往公共频道', () => {
    const { s, sent } = setup();
    s.select('whisper', 'Ａｂ队友'); s.edit('  侦察结果  '); s.send();
    expect(sent[0]).toMatchObject({ channel: 'whisper', to: 'Ab队友', text: '侦察结果' });
    s.select('whisper', '另一个人'); s.edit('秘密');
    s.receive({ t: 'chatError', reason: 'unavailable', requestId: 1 });
    expect(s.draft).toEqual({ text: '秘密', error: '' });
    s.select('nearby'); expect(s.draft.text).toBe('');
    s.select('whisper', 'Ab队友');
    expect(s.draft).toEqual({ text: '  侦察结果  ', error: '对方当前无法接收私聊' });
    s.send(); s.receive({ t: 'chatError', reason: 'rateLimited', requestId: 2, retryMs: 1001 });
    expect(s.draft.error).toContain('2 秒'); expect(s.draft.text).toContain('侦察结果');
    expect(sent.every(m => m.channel === 'whisper')).toBe(true);
  });

  it('分别限制两个公共频道，私聊共用上限、按人分组，打开最近未读对话', () => {
    const { s } = setup();
    let id = 0;
    for (const channel of ['nearby', 'world'] as const) {
      for (let i = 0; i < CHAT_HISTORY_LIMIT + 4; i++) s.receive(message(++id, { channel }));
      s.select(channel); expect(s.visible()).toHaveLength(CHAT_HISTORY_LIMIT);
      expect(s.visible().at(-1)?.id).toBe(id);
    }
    const incoming = { channel: 'whisper' as const, to: s.name };
    for (let i = 0; i <= CHAT_HISTORY_LIMIT; i++) s.receive(message(++id, incoming, i % 2 ? '乙方' : '甲方'));
    expect(s.unreadCount).toBe(CHAT_HISTORY_LIMIT);
    s.show(); expect(s.recipient).toBe('甲方'); expect(s.unreadCount).toBe(50);
    expect(s.visible()).toHaveLength(50); expect(s.contacts().get('乙方')?.unread).toBe(50);
    s.receive(message(++id, incoming, '乙方'));
    expect(s.recipient).toBe('甲方');
    s.select('whisper', '乙方'); expect(s.unreadCount).toBe(0);
    s.receive(message(++id, { channel: 'whisper', to: '甲方' }));
    expect(s.unreadCount).toBe(0);
    s.select('whisper', '甲方'); expect(s.visible().at(-1)?.id).toBe(id);
    const fresh = setup().s;
    expect([fresh.channel, fresh.unreadCount, fresh.contacts().size, fresh.visible().length, fresh.draft.text]).toEqual(['nearby', 0, 0, 0, '']);
  });

  it('校验失败与连接关闭时不进入等待回显状态', () => {
    const { s, sent } = setup();
    s.select('whisper', ''); s.edit('内容'); s.send();
    expect(sent).toEqual([]); expect(s.draft.error).toContain('角色名');
    s.select('nearby'); s.edit('🪓'.repeat(161)); s.send();
    expect(sent).toEqual([]); expect(s.draft.error).toContain('160');
    const ended = new ChatSession('勇士', () => false);
    ended.edit('保留'); ended.send(); expect(ended.sending).toBe(false); expect(ended.draft.text).toBe('保留');
  });

  it('先写私聊正文再填名字时保留输入，改收件人时找回各自的草稿', () => {
    const { s } = setup();
    s.select('whisper'); s.edit('未填收件人'); s.send();
    expect(s.draft.error).toContain('角色名');
    s.editRecipient('队'); s.confirmRecipient();
    expect(s.draft.text).toBe('未填收件人');
    s.editRecipient('队友甲'); s.confirmRecipient();
    expect(s.draft).toEqual({ text: '未填收件人', error: '' });
    s.editRecipient('队友乙'); s.confirmRecipient(); expect(s.draft.text).toBe('');
    s.edit('给乙'); s.editRecipient('队友甲'); s.confirmRecipient(); expect(s.draft.text).toBe('未填收件人');
  });

  it('手改收件人后直接点击，先展示这个人的草稿，再次发送才提交', () => {
    const { s, sent } = setup();
    s.select('whisper', '乙队友'); s.edit('乙的旧草稿');
    s.select('whisper', '甲队友'); s.edit('甲的便条');
    s.editRecipient('乙队友');
    expect(s.draft.text).toBe('甲的便条');
    s.send();
    expect(sent).toEqual([]); expect(s.sending).toBe(false);
    expect([s.recipient, s.draft.text]).toEqual(['乙队友', '乙的旧草稿']);
    s.send();
    expect(sent).toEqual([{ t: 'chatSend', requestId: 1, channel: 'whisper', to: '乙队友', text: '乙的旧草稿' }]);
    s.select('whisper', '甲队友'); expect(s.draft.text).toBe('甲的便条');
  });

  it('本人的名字、私聊记录、未读和草稿按服务器的确切角色名区分', () => {
    const { s } = setup();
    for (const [i, name] of ['ΟΣ', 'ος'].entries()) s.receive(message(i + 1, { channel: 'whisper', to: s.name }, name));
    expect(s.contacts().size).toBe(2);
    s.show(); expect(s.recipient).toBe('ος'); expect(s.unreadCount).toBe(1);
    expect(s.visible().map(m => m.from)).toEqual(['ος']); s.edit('给小写角色');
    s.select('whisper', 'ΟΣ');
    expect(s.visible().map(m => m.from)).toEqual(['ΟΣ']); expect(s.draft.text).toBe('');
    expect(new ChatSession('ΟΣ', () => true).isSelf('ος')).toBe(false);
  });

  it('只有成功回显才能关联手输写法，晚到的回显保留未发送的新内容', () => {
    const { s } = setup();
    s.show(); s.select('whisper', 'FRIEND'); s.edit('出发'); s.send();
    s.receive(message(1, { channel: 'whisper', to: s.name }, 'Friend'));
    expect(s.visible()).toEqual([]); expect(s.unreadCount).toBe(1);
    s.receive(message(2, { channel: 'whisper', to: 'Friend' }, s.name, 1));
    expect(s.recipient).toBe('Friend'); expect(s.unreadCount).toBe(0);
    s.select('whisper', 'FRIEND'); expect(s.visible()).toHaveLength(2);
    s.edit('第二次'); s.send(); s.edit('下一条草稿');
    s.receive(message(3, { channel: 'whisper', to: 'Friend' }, s.name, 2));
    expect(s.recipient).toBe('FRIEND'); expect(s.draft.text).toBe('下一条草稿');
    s.select('whisper', 'friend'); expect(s.visible()).toEqual([]); expect(s.draft.text).toBe('');
  });
});
