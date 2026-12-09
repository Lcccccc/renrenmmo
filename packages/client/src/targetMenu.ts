import type { ChatInputMode } from './chatPanel';

interface DuelMenuAction {
  /** undefined 隐藏入口，null 可邀请，文字表示不可用原因。 */
  availability(id: number): string | null | undefined;
  invite(id: number): void;
}

interface PartyMenuAction {
  /** undefined 隐藏入口，null 可邀请，文字表示不可用原因。 */
  availability(id: number): string | null | undefined;
  invite(id: number): void;
}

/** 头像操作绑定真实实体，展开菜单本身不改变战斗目标。 */
export class TargetMenu {
  readonly button = document.createElement('button');
  private name: string | null = null;
  private targetId = 0;
  private duelAction: HTMLButtonElement | null = null;
  private partyAction: HTMLButtonElement | null = null;
  private menu: HTMLElement | null = null;
  private inputMode: ChatInputMode = 'mouse';

  constructor(
    private readonly portrait: HTMLElement,
    private readonly canWhisper: (name: string) => boolean,
    private readonly whisper: (name: string, mode: ChatInputMode) => void,
    private readonly duel?: DuelMenuAction,
    private readonly party?: PartyMenuAction,
  ) {
    const button = this.button;
    button.type = 'button';
    button.className = 'target-avatar-action';
    button.hidden = true;
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'target-player-menu');
    portrait.append(button);
    button.onpointerdown = ev => {
      ev.stopPropagation();
      this.inputMode = ev.pointerType === 'mouse' ? 'mouse' : 'touch';
    };
    button.onclick = ev => {
      ev.stopPropagation();
      if (ev.detail === 0) this.inputMode = 'keyboard';
      this.open();
    };
    button.oncontextmenu = ev => {
      ev.preventDefault();
      ev.stopPropagation();
      this.open();
    };
    button.onkeydown = ev => {
      if (!['Enter', ' ', 'ContextMenu', 'ArrowDown'].includes(ev.key) && !(ev.shiftKey && ev.key === 'F10')) return;
      ev.stopPropagation();
      if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10') || ev.key === 'ArrowDown') {
        ev.preventDefault();
        this.inputMode = 'keyboard';
        this.open();
      }
    };
  }

  setTarget(name: string | null, id = 0): void {
    if (name !== this.name || id !== this.targetId) this.close();
    this.name = name;
    this.targetId = id;
    this.button.hidden = name === null;
    // 只有可操作头像才暴露按钮，怪物图片仍是装饰，避免读出备用图案。
    if (name === null) this.portrait.setAttribute('aria-hidden', 'true');
    else this.portrait.removeAttribute('aria-hidden');
    this.button.title = name ? `右键或点击头像：${name} 的玩家操作` : '';
    this.button.setAttribute('aria-label', name ? `${name} 的玩家操作` : '玩家操作');
  }

  close(refocus = false): void {
    if (!this.menu) return;
    this.menu.remove();
    this.menu = null;
    this.duelAction = null;
    this.partyAction = null;
    this.button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', this.dismissPointer, true);
    document.removeEventListener('keydown', this.dismissKey, true);
    document.removeEventListener('focusin', this.dismissFocus);
    window.removeEventListener('resize', this.place);
    window.removeEventListener('scroll', this.dismissScroll, true);
    window.visualViewport?.removeEventListener('resize', this.place);
    window.visualViewport?.removeEventListener('scroll', this.place);
    if (refocus && this.button.isConnected && !this.button.hidden) this.button.focus({ preventScroll: true });
  }

  private open(): void {
    const name = this.name;
    const id = this.targetId, duelReason = this.duel?.availability(id), partyReason = this.party?.availability(id);
    if (name === null || (!this.canWhisper(name) && duelReason === undefined && partyReason === undefined) || this.menu) return;
    const menu = document.createElement('div');
    menu.id = 'target-player-menu';
    menu.className = 'target-context-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', `${name} 的玩家操作`);
    const title = document.createElement('div');
    title.className = 'target-context-name';
    title.textContent = name;
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'target-context-action';
    action.setAttribute('role', 'menuitem');
    action.textContent = '私聊';
    action.disabled = !this.canWhisper(name);
    action.onpointerdown = ev => {
      ev.stopPropagation();
      this.inputMode = ev.pointerType === 'mouse' ? 'mouse' : 'touch';
    };
    action.onclick = ev => {
      ev.stopPropagation();
      // 点击抬起前可能已经换目标或隐藏 HUD，旧按钮不能打开上一位玩家的对话。
      if (this.menu !== menu) return;
      if (this.name !== name || this.targetId !== id || !this.canWhisper(name)) { this.close(); return; }
      const mode = ev.detail === 0 ? 'keyboard' : this.inputMode;
      this.close();
      this.whisper(name, mode);
    };
    const actions = [action];
    menu.append(title, action);
    if (duelReason !== undefined) {
      const challenge = document.createElement('button');
      challenge.type = 'button'; challenge.className = 'target-context-action target-duel-action';
      challenge.setAttribute('role', 'menuitem');
      challenge.onclick = ev => {
        ev.stopPropagation();
        if (this.menu !== menu || this.targetId !== id || this.duel?.availability(id) !== null) return;
        this.close(); this.duel.invite(id);
      };
      this.duelAction = challenge;
      actions.push(challenge); menu.append(challenge);
    }
    if (partyReason !== undefined) {
      const invite = document.createElement('button');
      invite.type = 'button'; invite.className = 'target-context-action target-party-action';
      invite.setAttribute('role', 'menuitem');
      invite.onclick = ev => {
        ev.stopPropagation();
        if (this.menu !== menu || this.targetId !== id || this.party?.availability(id) !== null) return;
        this.close(); this.party?.invite(id);
      };
      this.partyAction = invite;
      actions.push(invite); menu.append(invite);
    }
    this.update();
    menu.oncontextmenu = ev => { ev.preventDefault(); ev.stopPropagation(); };
    menu.onkeydown = ev => {
      ev.stopPropagation();
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(ev.key)) {
        ev.preventDefault();
        const enabled = actions.filter(b => !b.disabled);
        const current = enabled.indexOf(document.activeElement as HTMLButtonElement);
        const index = ev.key === 'Home' ? 0 : ev.key === 'End' ? enabled.length - 1
          : (current + (ev.key === 'ArrowUp' ? -1 : 1) + enabled.length) % enabled.length;
        enabled[index]?.focus({ preventScroll: true });
      } else if (ev.key === 'Tab') this.close(true);
    };
    this.menu = menu;
    document.body.append(menu);
    this.button.setAttribute('aria-expanded', 'true');
    this.place();
    document.addEventListener('pointerdown', this.dismissPointer, true);
    document.addEventListener('keydown', this.dismissKey, true);
    document.addEventListener('focusin', this.dismissFocus);
    window.addEventListener('resize', this.place);
    window.addEventListener('scroll', this.dismissScroll, true);
    window.visualViewport?.addEventListener('resize', this.place);
    window.visualViewport?.addEventListener('scroll', this.place);
    actions.find(b => !b.disabled)?.focus({ preventScroll: true });
  }

  update(): void {
    if (this.duelAction) {
      const reason = this.duel?.availability(this.targetId);
      this.duelAction.disabled = reason !== null;
      this.duelAction.textContent = reason ? `单挑 · ${reason}` : '单挑';
    }
    if (this.partyAction) {
      const reason = this.party?.availability(this.targetId);
      this.partyAction.disabled = reason !== null;
      this.partyAction.textContent = reason ? `邀请组队 · ${reason}` : '邀请组队';
    }
  }

  private readonly place = (): void => {
    if (!this.menu) return;
    const anchor = this.button.getBoundingClientRect(), bounds = this.menu.getBoundingClientRect();
    const vp = window.visualViewport;
    const left = (vp?.offsetLeft ?? 0) + 8, top = (vp?.offsetTop ?? 0) + 8;
    const right = left + (vp?.width ?? window.innerWidth) - 16;
    const bottom = top + (vp?.height ?? window.innerHeight) - 16;
    const y = anchor.bottom + 6 + bounds.height <= bottom ? anchor.bottom + 6 : anchor.top - bounds.height - 6;
    this.menu.style.left = `${Math.max(left, Math.min(anchor.left, right - bounds.width))}px`;
    this.menu.style.top = `${Math.max(top, Math.min(y, bottom - bounds.height))}px`;
  };

  private readonly dismissPointer = (ev: PointerEvent): void => {
    if (!this.menu?.contains(ev.target as Node)) this.close();
  };
  private readonly dismissFocus = (ev: FocusEvent): void => {
    if (!this.menu?.contains(ev.target as Node) && ev.target !== this.button) this.close();
  };
  private readonly dismissKey = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Escape' || !this.menu) return;
    ev.preventDefault();
    ev.stopPropagation();
    this.close(true);
  };
  private readonly dismissScroll = (): void => this.close();
}
