import { CHAT_HISTORY_LIMIT, CHAT_TEXT_LIMIT, isValidUsername, normalizeUsername, readChatText } from '@mmo/shared';
import type { ChatChannel, ChatDestination, ChatEntry, ChatError, ChatSend } from '@mmo/shared';

interface Draft {
  text: string;
  error: string;
}

interface FailedMessage {
  request: ChatSend;
  error: string;
}

const disconnected = '连接已断开，消息未发送。';

/** 一次进入世界的聊天状态。换账号或断线时整份丢弃。 */
export class ChatSession {
  channel: ChatChannel = 'nearby';
  recipient = '';
  private readonly history: ChatEntry[] = [];
  private readonly counts: Record<ChatChannel, number> = { nearby: 0, world: 0, party: 0, alliance: 0, whisper: 0, system: 0 };
  private readonly unread = new Set<number>();
  private readonly drafts = new Map<string, Draft>();
  private readonly pending = new Map<number, ChatSend>();
  private readonly failed = new Map<number, FailedMessage>();
  private proposedRecipient: string | null = null;
  private nextRequest = 1;
  private lastId = 0;
  private partyId: number | null = null;

  constructor(readonly name: string, private readonly transmit: (message: ChatSend) => boolean) {}

  get messages(): readonly ChatEntry[] { return this.history; }
  get unreadIds(): ReadonlySet<number> { return this.unread; }
  get failures(): ReadonlyMap<number, FailedMessage> { return this.failed; }
  get outboxFull(): boolean { return this.pending.size + this.failed.size >= CHAT_HISTORY_LIMIT; }
  get editingRecipient(): boolean { return this.proposedRecipient !== null; }
  get draft(): Readonly<Draft> { return this.drafts.get(this.key) ?? { text: '', error: '' }; }
  get inParty(): boolean { return this.partyId !== null; }

  /** 队伍改变时不把旧队伍的记录、草稿或待重试消息带入新队伍。 */
  setParty(partyId: number | null): boolean {
    if (this.partyId === partyId) return false;
    this.partyId = partyId;
    for (let i = this.history.length - 1; i >= 0; i--) {
      if (this.history[i].channel !== 'party') continue;
      this.unread.delete(this.history[i].id);
      this.history.splice(i, 1);
    }
    this.counts.party = 0;
    this.drafts.delete('party');
    for (const [id, request] of this.pending) if (request.channel === 'party') this.pending.delete(id);
    for (const [id, failure] of this.failed) if (failure.request.channel === 'party') this.failed.delete(id);
    return true;
  }

  private get key(): string {
    if (this.channel !== 'whisper') return this.channel;
    return 'whisper:' + (isValidUsername(this.recipient) ? this.recipient : '');
  }

  isSelf(name: string): boolean { return name === this.name; }

  contacts(): Map<string, { name: string; unread: number }> {
    const contacts = new Map<string, { name: string; unread: number }>();
    for (let i = this.history.length - 1; i >= 0; i--) {
      const message = this.history[i];
      if (message.channel !== 'whisper') continue;
      const name = this.isSelf(message.from) ? message.to : message.from;
      const entry = contacts.get(name) ?? { name, unread: 0 };
      if (this.unread.has(message.id)) entry.unread++;
      contacts.set(name, entry);
    }
    return contacts;
  }

  markRead(id: number): void {
    this.unread.delete(id);
  }

  select(channel: ChatChannel, recipient?: string): void {
    this.proposedRecipient = null;
    this.channel = channel;
    if (recipient !== undefined) this.recipient = normalizeUsername(recipient);
  }

  editRecipient(raw: string): void {
    const name = normalizeUsername(raw);
    this.proposedRecipient = name === this.recipient ? null : name;
  }

  confirmRecipient(): boolean {
    if (this.proposedRecipient === null) return false;
    const oldKey = this.key;
    const unaddressed = this.channel === 'whisper' && !isValidUsername(this.recipient) && this.drafts.get(oldKey);
    this.select('whisper', this.proposedRecipient);
    // 玩家也可能先写正文再填收件人。已有收件人的草稿始终留在原对话。
    if (unaddressed && isValidUsername(this.recipient) && !this.drafts.has(this.key)) {
      this.drafts.delete(oldKey);
      this.drafts.set(this.key, { text: unaddressed.text, error: '' });
    }
    return true;
  }

  edit(text: string): void {
    if (this.channel === 'system' || this.channel === 'party' && !this.inParty) return;
    if (text) this.drafts.set(this.key, { text, error: '' });
    else this.drafts.delete(this.key);
  }

  send(): boolean {
    if (this.channel === 'system' || this.channel === 'party' && !this.inParty) return false;
    // 同一个动作只确认新地址，下一次发送才会使用刚展示的草稿。
    if (this.confirmRecipient() || this.outboxFull) return false;
    const key = this.key, draft = this.drafts.get(key) ?? { text: '', error: '' };
    const text = readChatText(draft.text);
    if (this.channel === 'whisper' && !isValidUsername(this.recipient)) draft.error = '请填写完整的角色名。';
    else if (text === null) draft.error = `请输入 1 至 ${CHAT_TEXT_LIMIT} 个字符的单行文字。`;
    else {
      const destination: ChatDestination = this.channel === 'whisper'
        ? { channel: 'whisper', to: this.recipient } : { channel: this.channel };
      if (this.submit({ ...destination, text })) {
        this.drafts.delete(key);
        return true;
      }
      draft.error = disconnected;
    }
    this.drafts.set(key, draft);
    return false;
  }

  private submit(message: ChatDestination & { text: string }): boolean {
    const request: ChatSend = { ...message, t: 'chatSend', requestId: this.nextRequest++ };
    if (!this.transmit(request)) return false;
    this.pending.set(request.requestId, request);
    return true;
  }

  retry(id: number): void {
    const failure = this.failed.get(id);
    if (!failure) return;
    if (failure.request.channel === 'party' && !this.inParty) return;
    // 即使玩家已经切到世界频道，也按原请求的收件人和正文重发。
    if (this.submit(failure.request)) this.failed.delete(id);
    else failure.error = disconnected;
  }

  dismissFailure(id: number): void {
    this.failed.delete(id);
  }

  receive(message: ChatEntry | ChatError): ChatEntry | undefined {
    const request = message.t !== 'systemNotice' && message.requestId !== undefined ? this.pending.get(message.requestId) : undefined;
    if (request) {
      this.pending.delete(request.requestId);
      if (message.t === 'chatError') {
        const error = message.reason === 'rateLimited'
          ? `发言过快，请在 ${Math.ceil(message.retryMs / 1000)} 秒后重试。`
          : message.reason === 'notInParty' ? '你已不在队伍中，消息未发送。'
          : '对方当前无法接收私聊';
        this.failed.set(request.requestId, { request, error });
      } else if (request.channel === 'whisper' && message.channel === 'whisper' && request.to !== message.to &&
          !this.editingRecipient && this.recipient === request.to && !this.drafts.has('whisper:' + request.to) && !this.drafts.has('whisper:' + message.to)) {
        // 手输名字按服务器的回显校正；两种写法下的新草稿各自保留。
        this.recipient = message.to;
      }
    }
    if (message.t === 'chatError' || message.id <= this.lastId || message.channel === 'party' && message.partyId !== this.partyId) return;
    this.lastId = message.id;
    const channel = message.channel;
    if (this.counts[channel] === CHAT_HISTORY_LIMIT) {
      const oldest = this.history.findIndex(m => m.channel === channel);
      this.unread.delete(this.history[oldest].id);
      this.history.splice(oldest, 1);
    } else this.counts[channel]++;
    this.history.push(message);
    if ((channel === 'whisper' || channel === 'party') && !this.isSelf(message.from)) this.unread.add(message.id);
    return message;
  }
}
