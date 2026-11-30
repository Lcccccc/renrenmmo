import { CHAT_HISTORY_LIMIT, CHAT_TEXT_LIMIT, isValidUsername, normalizeUsername, readChatText } from '@mmo/shared';
import type { ChatChannel, ChatError, ChatMessage, ChatSend } from '@mmo/shared';

interface Draft {
  text: string;
  error: string;
}

/** 一次进入世界的聊天状态。换账号或断线时整份丢弃。 */
export class ChatSession {
  channel: ChatChannel = 'nearby';
  recipient = '';
  open = false;
  private readonly history: Record<ChatChannel, ChatMessage[]> = { nearby: [], world: [], whisper: [] };
  private readonly unread = new Set<number>();
  private readonly drafts = new Map<string, Draft>();
  /** 只有成功私聊的回执能证明手输的写法和角色名属于同一人。 */
  private readonly confirmedNames = new Map<string, string>();
  private pending: { id: number; key: string; draft: Draft; to?: string } | null = null;
  private proposedRecipient: string | null = null;
  private nextRequest = 1;
  private lastId = 0;

  constructor(readonly name: string, private readonly transmit: (message: ChatSend) => boolean) {}

  get unreadCount(): number { return this.unread.size; }
  get sending(): boolean { return this.pending !== null; }
  get editingRecipient(): boolean { return this.proposedRecipient !== null; }
  get draft(): Readonly<Draft> { return this.drafts.get(this.key) ?? { text: '', error: '' }; }

  private get key(): string {
    if (this.channel !== 'whisper') return this.channel;
    return 'whisper:' + (isValidUsername(this.recipient) ? this.recipient : '');
  }

  get conversation(): string {
    return this.confirmedNames.get(this.recipient) ?? this.recipient;
  }

  private contact(message: ChatMessage): string {
    return message.channel === 'whisper' && this.isSelf(message.from) ? message.to : message.from;
  }

  isSelf(name: string): boolean { return name === this.name; }

  contacts(): Map<string, { name: string; unread: number }> {
    const contacts = new Map<string, { name: string; unread: number }>();
    for (let i = this.history.whisper.length - 1; i >= 0; i--) {
      const message = this.history.whisper[i];
      const name = this.contact(message);
      const entry = contacts.get(name) ?? { name, unread: 0 };
      if (this.unread.has(message.id)) entry.unread++;
      contacts.set(name, entry);
    }
    return contacts;
  }

  visible(): readonly ChatMessage[] {
    const history = this.history[this.channel];
    if (this.channel !== 'whisper') return history;
    const name = this.conversation;
    return history.filter(m => this.contact(m) === name);
  }

  show(): void {
    this.open = true;
    const latest = this.unread.size ? this.history.whisper.filter(m => this.unread.has(m.id)).at(-1) : undefined;
    if (latest) this.select('whisper', this.contact(latest));
    else this.readVisible();
  }

  select(channel: ChatChannel, recipient?: string): void {
    this.proposedRecipient = null;
    this.channel = channel;
    if (recipient !== undefined) this.recipient = normalizeUsername(recipient);
    this.readVisible();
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

  private readVisible(): void {
    if (this.open && this.channel === 'whisper' && this.unread.size) {
      for (const m of this.visible()) this.unread.delete(m.id);
    }
  }

  edit(text: string): void {
    if (text) this.drafts.set(this.key, { text, error: '' });
    else this.drafts.delete(this.key);
  }

  send(): void {
    // 同一个动作只确认新地址，下一次发送才会使用刚展示的草稿。
    if (this.confirmRecipient() || this.pending) return;
    const key = this.key, draft = this.drafts.get(key) ?? { text: '', error: '' };
    const text = readChatText(draft.text);
    let error = '';
    if (this.channel === 'whisper' && !isValidUsername(this.recipient)) error = '请填写完整的角色名。';
    else if (text === null) error = `请输入 1 至 ${CHAT_TEXT_LIMIT} 个字符的单行文字。`;
    else {
      const destination = this.channel === 'whisper' ? { channel: this.channel, to: this.recipient } : { channel: this.channel };
      const id = this.nextRequest++;
      if (this.transmit({ ...destination, t: 'chatSend', requestId: id, text })) {
        this.pending = { id, key, draft, to: this.channel === 'whisper' ? this.recipient : undefined };
      } else error = '连接已断开，消息未发送。';
    }
    draft.error = error;
    this.drafts.set(key, draft);
  }

  receive(message: ChatMessage | ChatError): void {
    const pending = this.pending;
    if (pending && message.requestId === pending.id) {
      this.pending = null;
      // 回显可能晚于切换频道或继续打字。只确认当时发出的那份草稿。
      if (this.drafts.get(pending.key) === pending.draft) {
        if (message.t === 'chatMessage') this.drafts.delete(pending.key);
        else pending.draft.error = message.reason === 'unavailable' ? '对方当前无法接收私聊' :
          `发言过快，请在 ${Math.ceil(message.retryMs / 1000)} 秒后重试。`;
      }
      if (message.t === 'chatMessage' && message.channel === 'whisper' && pending.to && pending.to !== message.to) {
        this.confirmedNames.delete(pending.to);
        this.confirmedNames.set(pending.to, message.to);
        if (this.confirmedNames.size > CHAT_HISTORY_LIMIT) this.confirmedNames.delete(this.confirmedNames.keys().next().value!);
        // 新输入和另一种写法下的草稿各自保留，回显只能改变已经发送完成的那份地址。
        if (this.recipient === pending.to && !this.drafts.has(pending.key) && !this.drafts.has('whisper:' + message.to)) {
          this.recipient = message.to;
        }
        this.readVisible();
      }
    }
    if (message.t === 'chatError' || message.id <= this.lastId) return;
    this.lastId = message.id;
    const list = this.history[message.channel];
    list.push(message);
    if (list.length > CHAT_HISTORY_LIMIT) this.unread.delete(list.shift()!.id);
    if (message.channel === 'whisper' && !this.isSelf(message.from) &&
        !(this.open && this.channel === 'whisper' && message.from === this.conversation)) {
      this.unread.add(message.id);
    }
  }
}
