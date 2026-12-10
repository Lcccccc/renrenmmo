import { describe, expect, it } from 'vitest';
import { CHAT_HISTORY_LIMIT } from '@mmo/shared';
import type { ChatDestination, ChatMessage, ChatSend } from '@mmo/shared';
import { ChatSession } from '../src/chatSession';

function setup() {
  const sent: ChatSend[] = [];
  const s = new ChatSession('守望者', m => { sent.push(m); return true; });
  return { s, sent };
}

function message(id: number, dest: ChatDestination, from = '守望者', requestId?: number, partyId = 10): ChatMessage {
  const delivery = dest.channel === 'party' ? { channel: 'party' as const, partyId } : dest;
  return { ...delivery, t: 'chatMessage', id, requestId, from, faction: 'stonewatch', time: id * 1000, text: '集合' };
}

describe('本次连接的聊天记录和草稿', () => {
  it('系统频道只收公告，不能编辑或发送，切回原频道保留草稿', () => {
    const { s, sent } = setup();
    s.edit('队伍集合');
    s.select('system');
    s.edit('伪造公告');
    expect(s.draft.text).toBe('');
    expect(s.send()).toBe(false);
    expect(sent).toEqual([]);
    const notice = { t: 'systemNotice' as const, channel: 'system' as const, id: 1, time: 1, text: '服务器即将更新。' };
    expect(s.receive(notice)).toEqual(notice);
    expect(s.receive(notice)).toBeUndefined();
    s.select('nearby');
    expect(s.draft.text).toBe('队伍集合');
    expect(s.messages).toEqual([notice]);
  });

  it('发出即腾空输入框，回执前可连发两条，乱序和重复回执都保留下一份草稿', () => {
    const { s, sent } = setup();
    s.edit('东门集合'); expect(s.send()).toBe(true);
    expect(s.draft.text).toBe(''); expect(s.messages).toEqual([]);
    s.edit(s.draft.text + '马上到'); expect(s.send()).toBe(true);
    expect(sent.map(m => [m.requestId, m.text])).toEqual([[1, '东门集合'], [2, '马上到']]);
    s.edit('东门集合');
    s.select('world'); s.edit('世界草稿');
    s.receive(message(1, { channel: 'nearby' }, s.name, 2));
    const first = message(2, { channel: 'nearby' }, s.name, 1);
    s.receive(first); s.receive(first);
    expect(s.draft.text).toBe('世界草稿');
    s.select('nearby'); expect(s.draft.text).toBe('东门集合'); expect(s.messages).toHaveLength(2);
  });

  it('打字、改收件人和切频道都保留失败原文，显式重试仍发给原收件人', () => {
    const { s, sent } = setup();
    s.select('whisper', 'Ａｂ队友'); s.edit('  侦察结果  '); s.send();
    s.edit('刚写的补充');
    s.select('whisper', '另一个人'); s.edit('秘密');
    s.select('world'); s.edit('公开草稿');
    s.receive({ t: 'chatError', reason: 'unavailable', requestId: 1 });
    expect(s.failures.get(1)).toEqual({ request: sent[0], error: '对方当前无法接收私聊' });
    expect(s.draft).toEqual({ text: '公开草稿', error: '' });
    s.retry(1); s.retry(1);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual({ t: 'chatSend', requestId: 2, channel: 'whisper', to: 'Ab队友', text: '侦察结果' });
    s.receive({ t: 'chatError', reason: 'unavailable', requestId: 1 });
    expect(s.failures.size).toBe(0);
    s.receive({ t: 'chatError', reason: 'rateLimited', requestId: 2, retryMs: 1001 });
    expect(s.failures.get(2)?.error).toContain('2 秒');
    s.retry(2); s.receive(message(1, { channel: 'whisper', to: 'Ab队友' }, s.name, 3));
    expect(s.failures.size).toBe(0); expect(s.draft.text).toBe('公开草稿'); expect(s.channel).toBe('world');
    s.select('whisper', 'Ab队友'); expect(s.draft.text).toBe('刚写的补充');
    s.select('whisper', '另一个人'); expect(s.draft.text).toBe('秘密');
  });

  it('多条失败各自可放弃或重试，重试遇到断线时保留该条和当前草稿', () => {
    let online = true;
    const s = new ChatSession('守望者', () => online);
    s.edit('附近集合'); s.send(); s.select('world'); s.edit('世界集合'); s.send(); s.edit('下一条');
    for (const id of [2, 1, 1]) s.receive({ t: 'chatError', reason: 'rateLimited', retryMs: 2000, requestId: id });
    expect([...s.failures.keys()]).toEqual([2, 1]);
    s.dismissFailure(2); s.retry(2);
    online = false; s.retry(1);
    expect([...s.failures.keys()]).toEqual([1]);
    expect(s.failures.get(1)?.error).toContain('连接已断开');
    expect(s.failures.get(1)?.request.text).toBe('附近集合');
    expect(s.draft.text).toBe('下一条');
    online = true; s.retry(1); expect(s.failures.size).toBe(0);
  });

  it('待处理消息满时保留草稿和所有原文，重试仍有位置，确认后可继续发送', () => {
    const { s, sent } = setup();
    for (let i = 0; i < CHAT_HISTORY_LIMIT; i++) { s.edit('便条' + i); expect(s.send()).toBe(true); }
    expect(s.outboxFull).toBe(true);
    s.edit('下一条'); expect(s.send()).toBe(false); expect(s.draft.text).toBe('下一条');
    s.receive({ t: 'chatError', reason: 'rateLimited', requestId: 1, retryMs: 1000 });
    s.retry(1); expect(sent.at(-1)?.text).toBe('便条0');
    s.receive(message(1, { channel: 'nearby' }, s.name, sent.at(-1)!.requestId));
    expect(s.outboxFull).toBe(false); expect(s.send()).toBe(true); expect(sent.at(-1)?.text).toBe('下一条');
  });

  it('按服务器序号混排三个频道，切换发言目的地不会过滤、重复或重排记录', () => {
    const { s } = setup();
    const a = message(4, { channel: 'nearby' }, '斥候');
    const b = message(6, { channel: 'whisper', to: s.name }, '队友');
    const c = message(9, { channel: 'world' }, '访客');
    expect([a, b, c].map(m => s.receive(m))).toEqual([a, b, c]);
    expect(s.receive(c)).toBeUndefined();
    expect(s.receive(a)).toBeUndefined();
    expect(s.receive({ t: 'chatError', reason: 'unavailable', requestId: 99 })).toBeUndefined();
    for (const channel of ['whisper', 'world', 'nearby'] as const) {
      s.select(channel); expect(s.messages).toEqual([a, b, c]);
    }
    expect(s.recipient).toBe('');
  });

  it('每频道独立保留最近 100 条，过期私聊从混排记录和未读中一并移除', () => {
    const { s } = setup();
    let id = 0;
    for (let i = 0; i <= CHAT_HISTORY_LIMIT; i++) {
      s.receive(message(++id, { channel: 'world' }));
      s.receive(message(++id, { channel: 'nearby' }));
      s.receive(message(++id, { channel: 'whisper', to: s.name }, '同行'));
    }
    expect(s.messages.map(m => m.id)).toEqual(Array.from({ length: CHAT_HISTORY_LIMIT * 3 }, (_, i) => i + 4));
    expect(s.unreadIds.size).toBe(CHAT_HISTORY_LIMIT);
    expect(s.unreadIds.has(3)).toBe(false);
    s.receive(message(++id, { channel: 'world' }));
    expect(s.messages[0].id).toBe(5); expect(s.unreadIds.size).toBe(CHAT_HISTORY_LIMIT);
    s.receive(message(++id, { channel: 'world' }));
    expect(s.messages.slice(0, 3).map(m => m.id)).toEqual([5, 6, 8]);
  });

  it('翻看历史时到达的私聊留作未读，阅读单条消息才清除该条，来信不抢正在写的草稿', () => {
    const { s } = setup();
    s.select('world'); s.edit('准备集合');
    const dest = { channel: 'whisper' as const, to: s.name };
    s.receive(message(1, dest, '甲方')); s.receive(message(2, dest, '乙方')); s.receive(message(3, dest, '甲方'));
    expect(s.channel).toBe('world'); expect(s.draft.text).toBe('准备集合');
    s.select('whisper', '甲方'); expect(s.unreadIds.size).toBe(3);
    s.markRead(3); s.markRead(3);
    expect([...s.unreadIds]).toEqual([1, 2]); expect(s.contacts().get('甲方')?.unread).toBe(1);
    s.markRead(2); s.receive(message(4, { channel: 'whisper', to: '乙方' }));
    expect(s.contacts().get('乙方')?.unread).toBe(0); expect(s.recipient).toBe('甲方');
    s.select('world'); expect(s.draft.text).toBe('准备集合');
    const fresh = setup().s;
    expect([fresh.channel, fresh.unreadIds.size, fresh.contacts().size, fresh.messages.length, fresh.draft.text]).toEqual(['nearby', 0, 0, 0, '']);
  });

  it('校验失败与连接关闭时不进入等待回显状态', () => {
    const { s, sent } = setup();
    s.select('whisper', ''); s.edit('内容'); s.send();
    expect(sent).toEqual([]); expect(s.draft.error).toContain('角色名');
    s.select('nearby'); s.edit('🪓'.repeat(161)); s.send();
    expect(sent).toEqual([]); expect(s.draft.error).toContain('160');
    const ended = new ChatSession('勇士', () => false);
    ended.edit('保留'); expect(ended.send()).toBe(false); expect(ended.draft.text).toBe('保留');
    expect(ended.draft.error).toContain('连接已断开'); expect(ended.failures.size).toBe(0);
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
    expect(s.send()).toBe(false);
    expect(sent).toEqual([]);
    expect([s.recipient, s.draft.text]).toEqual(['乙队友', '乙的旧草稿']);
    s.send();
    expect(sent).toEqual([{ t: 'chatSend', requestId: 1, channel: 'whisper', to: '乙队友', text: '乙的旧草稿' }]);
    s.select('whisper', '甲队友'); expect(s.draft.text).toBe('甲的便条');
  });

  it('本人的名字、私聊记录、未读和草稿按服务器的确切角色名区分', () => {
    const { s } = setup();
    for (const [i, name] of ['ΟΣ', 'ος'].entries()) s.receive(message(i + 1, { channel: 'whisper', to: s.name }, name));
    expect(s.contacts().size).toBe(2);
    expect(s.recipient).toBe(''); expect(s.unreadIds.size).toBe(2);
    s.markRead(2); s.select('whisper', 'ος'); s.edit('给小写角色');
    s.select('whisper', 'ΟΣ');
    expect(s.contacts().get('ΟΣ')?.unread).toBe(1); expect(s.draft.text).toBe('');
    expect(new ChatSession('ΟΣ', () => true).isSelf('ος')).toBe(false);
  });

  it('只有成功回显才能关联手输写法，晚到的回显保留未发送的新内容', () => {
    const { s } = setup();
    s.select('whisper', 'FRIEND'); s.edit('出发'); s.send();
    s.receive(message(1, { channel: 'whisper', to: s.name }, 'Friend'));
    expect(s.messages).toHaveLength(1); expect(s.unreadIds.size).toBe(1);
    s.receive(message(2, { channel: 'whisper', to: 'Friend' }, s.name, 1));
    expect(s.recipient).toBe('Friend'); expect(s.unreadIds.size).toBe(1);
    s.select('whisper', 'FRIEND'); expect(s.messages).toHaveLength(2);
    s.edit('第二次'); s.send(); s.edit('下一条草稿');
    s.receive(message(3, { channel: 'whisper', to: 'Friend' }, s.name, 2));
    expect(s.recipient).toBe('FRIEND'); expect(s.draft.text).toBe('下一条草稿');
    s.select('whisper', 'friend'); expect(s.messages).toHaveLength(3); expect(s.draft.text).toBe('');
  });

  it('队伍频道未组队不能发送，入队后与同盟频道各自保留草稿和有序记录', () => {
    const { s, sent } = setup();
    s.select('party'); s.edit('未入队');
    expect(s.draft.text).toBe(''); expect(s.send()).toBe(false);
    expect(s.receive(message(1, { channel: 'party' }, '旧队友'))).toBeUndefined();
    s.setParty(10);
    s.edit('队伍集合'); expect(s.send()).toBe(true);
    s.select('alliance'); s.edit('全村集合'); expect(s.send()).toBe(true);
    expect(sent.map(m => [m.channel, m.text])).toEqual([['party', '队伍集合'], ['alliance', '全村集合']]);
    const party = message(2, { channel: 'party' }, '队友');
    const alliance = message(3, { channel: 'alliance' }, '同盟玩家');
    expect(s.receive(party)).toEqual(party);
    expect(s.receive(alliance)).toEqual(alliance);
    expect([...s.unreadIds]).toEqual([2]);
    s.select('party'); s.edit('待发送队伍草稿');
    s.select('alliance'); s.edit('同盟草稿');
    s.select('party'); expect(s.draft.text).toBe('待发送队伍草稿');
    expect(s.messages).toEqual([party, alliance]);
  });

  it('离队或换队清除旧队伍记录、草稿、未读和待处理消息，不影响同盟记录', () => {
    const { s } = setup();
    s.setParty(10);
    s.select('party'); s.edit('发送中的队聊'); s.send();
    s.receive({ t: 'chatError', reason: 'rateLimited', requestId: 1, retryMs: 1000 });
    s.edit('未发的队聊');
    s.receive(message(1, { channel: 'party' }, '旧队友'));
    s.receive(message(2, { channel: 'alliance' }, '同盟玩家'));
    expect(s.failures.size).toBe(1); expect(s.unreadIds.has(1)).toBe(true);
    expect(s.setParty(10)).toBe(false);
    expect(s.setParty(null)).toBe(true);
    expect(s.channel).toBe('party'); expect(s.send()).toBe(false);
    expect(s.messages.map(m => m.channel)).toEqual(['alliance']);
    expect(s.unreadIds.size).toBe(0); expect(s.failures.size).toBe(0); expect(s.draft.text).toBe('');
    s.setParty(11);
    expect(s.receive(message(3, { channel: 'party' }, '新队友', undefined, 11))?.id).toBe(3);
    expect(s.messages.map(m => m.id)).toEqual([2, 3]);
    s.setParty(12);
    expect(s.messages.map(m => m.id)).toEqual([2]);
    expect(s.receive(message(4, { channel: 'party' }, '迟到的旧队友', undefined, 10))).toBeUndefined();
    expect(s.receive(message(5, { channel: 'party' }, '新队友', undefined, 12))?.id).toBe(5);
  });
});
