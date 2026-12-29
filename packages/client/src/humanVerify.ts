import { HUMAN_VERIFY_TIMEOUT_MS } from '@mmo/shared';
import type { ServerMsg } from '@mmo/shared';

type VerifyMessage = Extract<ServerMsg, { t: 'verify' }>;

const PROMPTS = {
  asc: '请按从小到大的顺序依次点击',
  desc: '请按从大到小的顺序依次点击',
} as const;

/**
 * 服务端的人机验证弹窗。按服务端给出的顺序点完所有数字后自动提交，
 * 验证期间不能按 Esc 关闭；点错或超时由服务端断开连接。
 */
export class HumanVerify {
  private dialog: HTMLDialogElement | null = null;
  private prompt: HTMLElement | null = null;
  private options: HTMLElement | null = null;
  private hint: HTMLElement | null = null;
  private challenge: VerifyMessage | null = null;
  private picks: number[] = [];
  private onReply: ((id: number, picks: number[]) => void) | null = null;
  private remainingMs = 0;
  private countdown: ReturnType<typeof setInterval> | undefined;

  get isOpen(): boolean {
    return this.challenge !== null;
  }

  open(msg: VerifyMessage, onReply: (id: number, picks: number[]) => void): void {
    if (!this.ensure()) return;
    this.challenge = msg;
    this.picks = [];
    this.onReply = onReply;
    if (this.prompt) this.prompt.textContent = PROMPTS[msg.prompt];
    if (this.options) {
      this.options.replaceChildren(...msg.items.map(item => this.createOption(item.id, item.label)));
    }
    this.remainingMs = HUMAN_VERIFY_TIMEOUT_MS;
    this.renderHint();
    this.stopCountdown();
    this.countdown = setInterval(() => {
      this.remainingMs = Math.max(0, this.remainingMs - 1000);
      this.renderHint();
      if (this.remainingMs <= 0) this.stopCountdown();
    }, 1000);
    const dialog = this.dialog!;
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
  }

  close(): void {
    this.stopCountdown();
    this.challenge = null;
    this.picks = [];
    this.onReply = null;
    if (this.dialog?.open && typeof this.dialog.close === 'function') this.dialog.close();
  }

  private stopCountdown(): void {
    if (this.countdown !== undefined) clearInterval(this.countdown);
    this.countdown = undefined;
  }

  private renderHint(): void {
    if (!this.hint) return;
    if (this.remainingMs <= 0) {
      this.hint.textContent = '验证已超时，正在断开连接…';
      return;
    }
    const seconds = Math.ceil(this.remainingMs / 1000);
    this.hint.textContent = `请在 ${seconds} 秒内按提示依次点选上方全部数字，完成后会自动继续游戏。`;
  }

  private createOption(id: number, label: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'verify-option';
    button.dataset.id = String(id);
    button.setAttribute('aria-pressed', 'false');
    const value = document.createElement('span');
    value.className = 'verify-value';
    value.textContent = label;
    const order = document.createElement('span');
    order.className = 'verify-order';
    order.setAttribute('aria-hidden', 'true');
    button.append(value, order);
    button.addEventListener('click', () => this.choose(id, button));
    return button;
  }

  private choose(id: number, button: HTMLButtonElement): void {
    const challenge = this.challenge;
    if (!challenge || this.picks.includes(id) || button.disabled) return;
    this.picks.push(id);
    button.disabled = true;
    button.classList.add('picked');
    button.setAttribute('aria-pressed', 'true');
    const order = button.querySelector<HTMLElement>('.verify-order');
    if (order) order.textContent = String(this.picks.length);
    if (this.picks.length < challenge.items.length) return;
    const reply = this.onReply;
    const picks = [...this.picks];
    this.close();
    reply?.(challenge.id, picks);
  }

  private ensure(): HTMLDialogElement | null {
    if (this.dialog) return this.dialog;
    if (typeof document === 'undefined') return null;
    let dialog = document.getElementById('human-verify') as HTMLDialogElement | null;
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'human-verify';
      dialog.className = 'game-panel verify-panel';
      dialog.setAttribute('aria-labelledby', 'verify-title');
      dialog.setAttribute('aria-describedby', 'verify-prompt verify-hint');
      const title = document.createElement('h2');
      title.id = 'verify-title';
      title.textContent = '安全验证';
      const prompt = document.createElement('p');
      prompt.id = 'verify-prompt';
      prompt.className = 'verify-prompt';
      const options = document.createElement('div');
      options.id = 'verify-options';
      options.className = 'verify-options';
      options.setAttribute('role', 'group');
      options.setAttribute('aria-labelledby', 'verify-prompt');
      const hint = document.createElement('p');
      hint.id = 'verify-hint';
      hint.className = 'verify-hint';
      hint.textContent = '请依次点选上方全部数字，完成后会自动继续游戏。';
      dialog.append(title, prompt, options, hint);
      document.body.append(dialog);
    }
    dialog.addEventListener('cancel', event => event.preventDefault());
    this.dialog = dialog;
    this.prompt = dialog.querySelector('#verify-prompt');
    this.options = dialog.querySelector('#verify-options');
    this.hint = dialog.querySelector('#verify-hint');
    return dialog;
  }
}