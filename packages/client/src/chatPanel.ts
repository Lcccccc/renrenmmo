import { CHAT_NEARBY_RADIUS, CHAT_TEXT_LIMIT, FACTION_NAMES, isValidUsername } from '@mmo/shared';
import type { ChatChannel, ChatError, ChatMessage, ChatSend, Faction } from '@mmo/shared';
import { ChatSession } from './chatSession';
import { uiIcon } from './ui';

const scopes: Record<ChatChannel, string> = {
  nearby: `周围 ${CHAT_NEARBY_RADIUS} 米内的同阵营玩家可见`,
  world: '两个阵营的在线玩家都能看到',
  whisper: '仅你和这位同阵营玩家可见',
};
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export class ChatPanel {
  readonly launcher = document.createElement('button');
  faction?: Faction;
  onVisibility?: () => void;
  private readonly badge = document.createElement('span');
  private readonly element = document.querySelector<HTMLDialogElement>('#chat-panel')!;
  private readonly tabs = this.element.querySelectorAll<HTMLButtonElement>('[data-channel]');
  private readonly tabBadge = this.element.querySelector<HTMLElement>('.chat-unread')!;
  private readonly scope = this.element.querySelector<HTMLElement>('.chat-scope')!;
  private readonly log = this.element.querySelector<HTMLOListElement>('.chat-log')!;
  private readonly address = this.element.querySelector<HTMLElement>('.chat-address')!;
  private readonly recipient = this.element.querySelector<HTMLInputElement>('#chat-recipient')!;
  private readonly contacts = this.element.querySelector<HTMLSelectElement>('select')!;
  private readonly input = this.element.querySelector<HTMLInputElement>('#chat-text')!;
  private readonly button = this.element.querySelector<HTMLButtonElement>('.chat-send')!;
  private readonly feedback = this.element.querySelector<HTMLElement>('[role="status"]')!;
  private readonly count = this.element.querySelector<HTMLElement>('.chat-count')!;
  private session: ChatSession | null = null;
  private composing = false;
  private frame = 0;
  private logKey = '';
  private contactOptions = '';

  constructor() {
    this.launcher.type = 'button';
    this.launcher.className = 'chat-launcher menu-action';
    this.launcher.setAttribute('aria-haspopup', 'dialog');
    this.launcher.setAttribute('aria-controls', this.element.id);
    this.launcher.setAttribute('aria-expanded', 'false');
    this.launcher.setAttribute('aria-keyshortcuts', 'Enter');
    this.launcher.title = '打开聊天（Enter）';
    this.launcher.hidden = true;
    this.badge.className = 'chat-unread';
    this.badge.hidden = true;
    this.launcher.append(uiIcon('chat'), '聊天', this.badge);
    this.element.querySelector('#chat-title')!.prepend(uiIcon('chat'));
    this.launcher.onclick = () => this.show();
    const close = this.element.querySelector<HTMLButtonElement>('.panel-close')!;
    close.append(uiIcon('close'));
    close.onclick = () => this.close();
    this.element.oncancel = e => { e.preventDefault(); this.close(); };
    for (const tab of this.tabs) tab.onclick = () => this.select(tab.dataset.channel as ChatChannel);
    this.contacts.onchange = () => {
      if (this.contacts.value) this.select('whisper', this.contacts.value);
    };
    this.recipient.oninput = () => {
      this.session?.editRecipient(this.recipient.value);
      this.updateComposer();
    };
    this.input.onfocus = () => this.confirmRecipient();
    this.input.oninput = () => {
      this.session?.edit(this.input.value);
      this.updateComposer();
    };
    this.input.maxLength = CHAT_TEXT_LIMIT * 2;
    this.element.addEventListener('compositionstart', () => { this.composing = true; });
    this.element.addEventListener('compositionend', () => { this.composing = false; });
    this.element.onkeydown = ev => {
      if (ev.isComposing || ev.keyCode === 229 || this.composing) {
        ev.stopPropagation();
        return;
      }
      if (ev.key !== 'Enter' || (ev.target !== this.input && ev.target !== this.recipient)) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.repeat) return;
      if (ev.target === this.recipient) {
        this.confirmRecipient();
        this.focusComposer();
      } else this.send();
    };
    this.button.onclick = () => this.send();
    this.log.onclick = ev => {
      const reply = ev.target instanceof Element ? ev.target.closest<HTMLButtonElement>('button[data-reply]') : null;
      if (reply?.dataset.reply) this.select('whisper', reply.dataset.reply);
    };
  }

  get open(): boolean { return this.element.open; }

  start(name: string, transmit: (message: ChatSend) => boolean): void {
    this.reset();
    this.session = new ChatSession(name, transmit);
    this.launcher.hidden = false;
  }

  reset(): void {
    this.close();
    this.session = null;
    this.faction = undefined;
    this.launcher.hidden = true;
    this.updateBadge();
    this.contacts.replaceChildren();
    this.contactOptions = '';
    this.log.replaceChildren();
    this.logKey = this.recipient.value = this.input.value = this.feedback.textContent = this.count.textContent = '';
  }

  receive(message: ChatMessage | ChatError): void {
    if (!this.session) return;
    this.session.receive(message);
    this.updateBadge();
    const affectsView = message.requestId !== undefined || (message.t === 'chatMessage' && message.channel === this.session.channel);
    if (!this.open || this.frame || !affectsView) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  show(): void {
    if (!this.session || this.open || this.launcher.disabled || this.launcher.closest('[hidden]')) return;
    this.session.show();
    this.element.showModal();
    this.launcher.setAttribute('aria-expanded', 'true');
    this.onVisibility?.();
    window.visualViewport?.addEventListener('resize', this.layout);
    window.visualViewport?.addEventListener('scroll', this.layout);
    this.layout();
    this.render();
    this.focusComposer();
  }

  close(): void {
    if (!this.open) return;
    this.confirmRecipient();
    if (this.session) this.session.open = false;
    this.composing = false;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    window.visualViewport?.removeEventListener('resize', this.layout);
    window.visualViewport?.removeEventListener('scroll', this.layout);
    this.element.close();
    this.launcher.setAttribute('aria-expanded', 'false');
    this.onVisibility?.();
    this.launcher.focus({ preventScroll: true });
  }

  private readonly layout = (): void => {
    const vp = window.visualViewport;
    const height = vp?.height ?? window.innerHeight;
    this.element.style.setProperty('--chat-launcher-bottom', Math.max(0, window.innerHeight - this.launcher.getBoundingClientRect().bottom) + 'px');
    this.element.classList.toggle('chat-compact', height < 330);
    this.element.style.setProperty('--chat-height', height + 'px');
    this.element.style.setProperty('--chat-keyboard', Math.max(0, window.innerHeight - (vp ? vp.height + vp.offsetTop : window.innerHeight)) + 'px');
  };

  private select(channel: ChatChannel, to?: string): void {
    if (to === undefined) this.session?.confirmRecipient();
    this.session?.select(channel, to);
    this.render();
    this.focusComposer();
  }

  private focusComposer(): void {
    (this.session?.channel === 'whisper' && !isValidUsername(this.session.recipient) ? this.recipient : this.input).focus({ preventScroll: true });
  }

  private confirmRecipient(): void {
    if (this.session?.confirmRecipient()) this.render();
  }

  private send(): void {
    const choosing = this.session?.editingRecipient;
    this.session?.send();
    this.render();
    if (choosing) this.focusComposer();
  }

  private updateBadge(): void {
    const n = this.session?.unreadCount ?? 0;
    const label = n ? `聊天，${n} 条未读私聊` : '聊天';
    if (this.launcher.getAttribute('aria-label') === label) return;
    this.launcher.setAttribute('aria-label', label);
    for (const badge of [this.badge, this.tabBadge]) {
      badge.hidden = !n;
      badge.textContent = n ? String(n) : '';
    }
  }

  private updateComposer(): void {
    const session = this.session;
    if (!session) return;
    const { text, error } = session.draft;
    if (this.input.value !== text) this.input.value = text;
    this.count.textContent = `${Array.from(text).length}/${CHAT_TEXT_LIMIT}`;
    this.feedback.textContent = session.editingRecipient ? '确认收件人后可查看该对话的草稿。' : error;
    this.button.textContent = session.editingRecipient ? '确认收件人' : '发送';
    this.button.disabled = session.sending && !session.editingRecipient;
  }

  private render(): void {
    const session = this.session;
    if (!session || !this.open) return;
    for (const tab of this.tabs) tab.setAttribute('aria-pressed', String(tab.dataset.channel === session.channel));
    this.updateBadge();
    this.scope.textContent = scopes[session.channel];
    this.log.dataset.empty = session.channel === 'whisper' && !session.recipient ? '输入角色名开始私聊' : '暂无消息';
    this.address.hidden = session.channel !== 'whisper';
    if (!this.address.hidden) {
      if (!session.editingRecipient && !this.composing && this.recipient.value !== session.recipient) this.recipient.value = session.recipient;
      const contacts = [...session.contacts().values()];
      const signature = JSON.stringify(contacts);
      if (signature !== this.contactOptions) {
        this.contactOptions = signature;
        this.contacts.hidden = !contacts.length;
        const options = contacts.map(({ name, unread }) => new Option(unread ? `${name}（${unread}）` : name, name));
        this.contacts.replaceChildren(new Option('最近私聊', ''), ...options);
      }
      this.contacts.value = '';
    }
    this.updateComposer();
    const key = session.channel === 'whisper' ? 'whisper:' + session.conversation : session.channel;
    const changed = key !== this.logKey;
    if (changed) this.log.replaceChildren();
    this.logKey = key;
    const atBottom = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 6;
    const messages = session.visible();
    const first = messages[0]?.id ?? Infinity;
    while (this.log.firstElementChild && Number(this.log.firstElementChild.getAttribute('data-id')) < first) this.log.firstElementChild.remove();
    const last = Number(this.log.lastElementChild?.getAttribute('data-id') ?? 0);
    for (const m of messages) if (m.id > last) this.log.append(this.row(m, session));
    if (changed || atBottom) this.log.scrollTop = this.log.scrollHeight;
  }

  private row(m: ChatMessage, session: ChatSession): HTMLLIElement {
    const li = document.createElement('li');
    li.dataset.id = String(m.id);
    const time = document.createElement('time');
    time.textContent = clock.format(m.time);
    const ally = this.faction === m.faction && !session.isSelf(m.from);
    const who = document.createElement(ally ? 'button' : 'strong');
    who.className = 'chat-name';
    who.dataset.faction = m.faction;
    who.textContent = session.isSelf(m.from) ? '我' : m.from;
    who.title = FACTION_NAMES[m.faction];
    if (who instanceof HTMLButtonElement) {
      who.type = 'button';
      who.dataset.reply = m.from;
      who.setAttribute('aria-label', '私聊 ' + m.from);
    }
    li.append(time);
    if (m.channel === 'world') {
      const faction = document.createElement('span');
      faction.className = 'chat-faction';
      faction.textContent = FACTION_NAMES[m.faction];
      li.append(faction);
    }
    li.append(who, document.createTextNode('　' + m.text));
    return li;
  }
}
