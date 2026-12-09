import { PARTY_ACTIVITY_NAMES, PARTY_ACTIVITIES, PARTY_SIZE } from '@mmo/shared';
import type {
  ClientMsg, PartyActivity, PartyInvitation, PartyRecruitApplicant, PartyRecruitPost, PartyState,
} from '@mmo/shared';

export type PartyRequest = Extract<ClientMsg, {
  t: 'partyInvite' | 'partyReply' | 'partyLeave' | 'partyKick' | 'partyTransfer' | 'partyChat'
  | 'partyRecruitCreate' | 'partyRecruitCancel' | 'partyRecruitApply' | 'partyRecruitJoin' | 'partyRecruitDecide';
}>;

interface ChatLine { from: string; text: string }

/** 队伍面板：我的队伍 / 招募板两个页签，所有操作都交给 Game 的网络层发送。 */
export class PartyPanel {
  readonly element = document.createElement('section');
  selfName = '';
  onAction: ((msg: PartyRequest) => void) | null = null;
  onOpen: (() => void) | null = null;
  onClose: (() => void) | null = null;
  private state: PartyState | null = null;
  private posts: PartyRecruitPost[] = [];
  private applications: PartyRecruitApplicant[] = [];
  private applicationPostId = 0;
  private tab: 'party' | 'recruit' = 'party';
  private invitation: PartyInvitation | null = null;
  private readonly chatLog = document.createElement('div');
  private readonly chatInput = document.createElement('input');
  private readonly chatLines: ChatLine[] = [];

  constructor() {
    this.element.id = 'party-panel';
    this.element.className = 'party-panel';
    this.element.hidden = true;
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-label', '队伍');
    this.chatInput.type = 'text';
    this.chatInput.placeholder = '队伍频道';
    this.chatInput.maxLength = 120;
    this.chatInput.onkeydown = ev => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      this.sendChat();
    };
  }

  get open(): boolean { return !this.element.hidden; }

  show(): void {
    if (this.open) return;
    this.element.hidden = false;
    this.onOpen?.();
    this.render();
  }

  hide(): void {
    if (!this.open) return;
    this.element.hidden = true;
    this.onClose?.();
  }

  toggle(): void { if (this.open) this.hide(); else this.show(); }

  setState(state: PartyState | null): void {
    this.state = state;
    if (state) this.invitation = null;
    if (!state) {
      this.chatLines.length = 0;
      this.chatLog.replaceChildren();
    }
    this.render();
  }

  setRecruit(posts: PartyRecruitPost[]): void {
    this.posts = posts;
    this.render();
  }

  setApplications(postId: number, applicants: PartyRecruitApplicant[]): void {
    this.applicationPostId = postId;
    this.applications = applicants;
    this.render();
  }

  showInvitation(invitation: PartyInvitation): void {
    this.invitation = invitation;
    this.show();
    this.render();
  }

  appendChat(from: string, text: string): void {
    this.chatLines.push({ from, text });
    if (this.chatLines.length > 80) this.chatLines.shift();
    this.renderChat();
  }

  private render(): void {
    const el = this.element;
    if (el.hidden) return;
    const header = document.createElement('header');
    header.className = 'party-header';
    const title = document.createElement('h2');
    title.textContent = '队伍';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'party-close';
    close.setAttribute('aria-label', '关闭队伍面板');
    close.textContent = '×';
    close.onclick = () => this.hide();
    header.append(title, close);

    const tabs = document.createElement('div');
    tabs.className = 'party-tabs';
    for (const [id, label] of [['party', '我的队伍'], ['recruit', '招募板']] as const) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'party-tab';
      button.textContent = label;
      button.setAttribute('aria-selected', String(this.tab === id));
      button.onclick = () => { this.tab = id; this.render(); };
      tabs.append(button);
    }

    const body = document.createElement('div');
    body.className = 'party-body';
    if (this.tab === 'party') this.renderParty(body);
    else this.renderRecruit(body);
    el.replaceChildren(header, tabs, body);
  }

  private renderParty(body: HTMLElement): void {
    if (this.invitation) {
      const card = document.createElement('div');
      card.className = 'party-invitation';
      const text = document.createElement('span');
      text.textContent = `${this.invitation.fromName}（Lv.${this.invitation.fromLevel}）邀请你组队`;
      const accept = actionButton('接受', () => {
        this.onAction?.({ t: 'partyReply', inviteId: this.invitation!.inviteId, accept: true });
        this.invitation = null; this.render();
      });
      const decline = actionButton('拒绝', () => {
        this.onAction?.({ t: 'partyReply', inviteId: this.invitation!.inviteId, accept: false });
        this.invitation = null; this.render();
      }, 'danger');
      card.append(text, accept, decline);
      body.append(card);
    }
    if (!this.state) {
      const empty = document.createElement('p');
      empty.className = 'party-empty';
      empty.textContent = '你还没有队伍。在玩家头像菜单里邀请同阵营玩家，或去招募板找队伍。';
      body.append(empty);
      return;
    }
    const list = document.createElement('div');
    list.className = 'party-members';
    for (const member of this.state.members) {
      const row = document.createElement('div');
      row.className = 'party-member';
      const name = document.createElement('strong');
      name.textContent = member.name;
      const meta = document.createElement('span');
      meta.className = 'party-member-meta';
      meta.textContent = `Lv.${member.level} · ${member.hp}/${member.maxHp}`;
      const badges = document.createElement('span');
      badges.className = 'party-member-badges';
      if (member.leader) badges.append(textBadge('队长'));
      if (member.dead) badges.append(textBadge('倒地', 'danger'));
      else if (!member.online) badges.append(textBadge('离线', 'muted'));
      row.append(name, meta, badges);
      if (this.state.leaderId === member.characterId && member.name !== this.selfName && member.online) {
        const actions = document.createElement('span');
        actions.className = 'party-member-actions';
        actions.append(
          actionButton('踢出', () => this.onAction?.({ t: 'partyKick', characterId: member.characterId })),
          actionButton('转让队长', () => this.onAction?.({ t: 'partyTransfer', characterId: member.characterId })),
        );
        row.append(actions);
      }
      list.append(row);
    }
    body.append(list);

    const footer = document.createElement('div');
    footer.className = 'party-footer';
    const leave = actionButton('离开队伍', () => this.onAction?.({ t: 'partyLeave' }), 'danger');
    leave.disabled = this.state.members.length <= 1;
    footer.append(leave);
    body.append(footer);

    const chat = document.createElement('div');
    chat.className = 'party-chat';
    const label = document.createElement('div');
    label.className = 'party-chat-label';
    label.textContent = '队伍频道';
    this.chatLog.className = 'party-chat-log';
    const send = actionButton('发送', () => this.sendChat());
    const inputRow = document.createElement('div');
    inputRow.className = 'party-chat-input';
    inputRow.append(this.chatInput, send);
    chat.append(label, this.chatLog, inputRow);
    body.append(chat);
    this.renderChat();
  }

  private renderRecruit(body: HTMLElement): void {
    if (!this.state) {
      const empty = document.createElement('p');
      empty.className = 'party-empty';
      empty.textContent = '先加入或创建一支队伍，才能发布招募；其他队伍的招募可以直接查看。';
      body.append(empty);
    }
    const ownPost = this.state ? this.posts.find(p => p.partyId === this.state!.partyId) : undefined;
    if (this.state && this.state.leaderId === this.ownCharacterId() && !ownPost) this.renderRecruitForm(body);
    if (ownPost) this.renderOwnPost(body, ownPost);

    const filter = document.createElement('div');
    filter.className = 'party-recruit-filter';
    const label = document.createElement('span');
    label.textContent = '招募列表';
    filter.append(label);
    body.append(filter);

    if (!this.posts.length) {
      const empty = document.createElement('p');
      empty.className = 'party-empty';
      empty.textContent = '本阵营暂时没有招募。';
      body.append(empty);
      return;
    }
    const list = document.createElement('div');
    list.className = 'party-recruit-list';
    for (const post of this.posts) {
      if (this.state && post.partyId === this.state.partyId) continue;
      const card = document.createElement('div');
      card.className = 'party-recruit-card';
      const title = document.createElement('strong');
      title.textContent = `${post.leaderName} · ${PARTY_ACTIVITY_NAMES[post.activity]}`;
      const meta = document.createElement('span');
      meta.className = 'party-member-meta';
      meta.textContent = `缺 ${post.missing} 人 · Lv.${post.minLevel}+ · ${post.open ? '直接加入' : '队长审批'}`;
      const note = document.createElement('p');
      note.textContent = post.note || '没有备注';
      const join = actionButton(post.open ? '加入' : '申请', () => {
        this.onAction?.(post.open
          ? { t: 'partyRecruitJoin', postId: post.postId }
          : { t: 'partyRecruitApply', postId: post.postId });
      });
      join.disabled = !!this.state;
      card.append(title, meta, note, join);
      list.append(card);
    }
    body.append(list);
  }

  private renderRecruitForm(body: HTMLElement): void {
    const form = document.createElement('div');
    form.className = 'party-recruit-form';
    const title = document.createElement('strong');
    title.textContent = '发布招募';
    const activity = document.createElement('select');
    for (const id of PARTY_ACTIVITIES) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = PARTY_ACTIVITY_NAMES[id];
      activity.append(option);
    }
    const missing = document.createElement('select');
    const capacity = PARTY_SIZE - this.state!.members.length;
    for (let i = 1; i <= Math.max(1, capacity); i++) {
      const option = document.createElement('option');
      option.value = String(i);
      option.textContent = `缺 ${i} 人`;
      missing.append(option);
    }
    const minLevel = document.createElement('input');
    minLevel.type = 'number';
    minLevel.min = '1';
    minLevel.max = '30';
    minLevel.value = '1';
    minLevel.setAttribute('aria-label', '最低等级');
    const note = document.createElement('input');
    note.type = 'text';
    note.maxLength = 40;
    note.placeholder = '备注（可选）';
    note.setAttribute('aria-label', '招募备注');
    const openLabel = document.createElement('label');
    const open = document.createElement('input');
    open.type = 'checkbox';
    openLabel.append(open, document.createTextNode('允许直接加入'));
    const publish = actionButton('发布', () => this.onAction?.({
      t: 'partyRecruitCreate', activity: activity.value as PartyActivity,
      missing: Number(missing.value), minLevel: Number(minLevel.value), note: note.value, open: open.checked,
    }));
    const row = document.createElement('div');
    row.className = 'party-form-row';
    row.append(activity, missing, minLevel);
    form.append(title, row, note, openLabel, publish);
    body.append(form);
  }

  private renderOwnPost(body: HTMLElement, post: PartyRecruitPost): void {
    const card = document.createElement('div');
    card.className = 'party-recruit-own';
    const title = document.createElement('strong');
    title.textContent = `我的招募：${PARTY_ACTIVITY_NAMES[post.activity]} · 缺 ${post.missing} 人`;
    const cancel = actionButton('下架', () => this.onAction?.({ t: 'partyRecruitCancel' }), 'danger');
    card.append(title, cancel);
    if (this.applicationPostId === post.postId && this.applications.length) {
      for (const applicant of this.applications) {
        const row = document.createElement('div');
        row.className = 'party-applicant';
        const name = document.createElement('span');
        name.textContent = `${applicant.name} Lv.${applicant.level}`;
        row.append(name,
          actionButton('同意', () => this.onAction?.({ t: 'partyRecruitDecide', postId: post.postId,
            applicantId: applicant.characterId, accept: true })),
          actionButton('拒绝', () => this.onAction?.({ t: 'partyRecruitDecide', postId: post.postId,
            applicantId: applicant.characterId, accept: false }), 'danger'));
        card.append(row);
      }
    }
    body.append(card);
  }

  private ownCharacterId(): number {
    return this.state?.members.find(m => m.name === this.selfName)?.characterId ?? 0;
  }

  private sendChat(): void {
    const text = this.chatInput.value.trim();
    if (!text) return;
    this.onAction?.({ t: 'partyChat', requestId: Date.now(), text });
    this.chatInput.value = '';
  }

  private renderChat(): void {
    if (!this.chatLog.isConnected) return;
    this.chatLog.replaceChildren();
    for (const line of this.chatLines) {
      const row = document.createElement('div');
      row.className = 'party-chat-line';
      const from = document.createElement('strong');
      from.textContent = line.from;
      row.append(from, document.createTextNode(`：${line.text}`));
      this.chatLog.append(row);
    }
    this.chatLog.scrollTop = this.chatLog.scrollHeight;
  }
}

function textBadge(text: string, kind = ''): HTMLElement {
  const badge = document.createElement('span');
  badge.className = `party-badge ${kind}`.trim();
  badge.textContent = text;
  return badge;
}

function actionButton(text: string, onclick: () => void, kind = ''): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `party-action ${kind}`.trim();
  button.textContent = text;
  button.onclick = onclick;
  return button;
}
