import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordChangeProblem } from '@mmo/shared';
import type { ChangePasswordRequest } from '@mmo/shared';
import type { PasswordOutcome } from './api';

/** 菜单关闭时清空密码，已提交请求仍会完成；旧回调不能把信息写进重新打开的表单。 */
export class PasswordForm {
  onSubmit?: (body: ChangePasswordRequest) => Promise<PasswordOutcome>;
  private readonly fields: HTMLInputElement[];
  private readonly message: HTMLElement;
  private readonly submit: HTMLButtonElement;
  private readonly reveal: HTMLInputElement;
  private pending = false;
  private revision = 0;

  constructor(private readonly form: HTMLFormElement) {
    this.fields = [...form.querySelectorAll<HTMLInputElement>('input[type="password"]')];
    this.message = form.querySelector('[role="status"]')!;
    this.submit = form.querySelector('button[type="submit"]')!;
    this.reveal = form.querySelector('input[type="checkbox"]')!;
    for (const input of this.fields) {
      input.minLength = PASSWORD_MIN_LENGTH;
      input.maxLength = PASSWORD_MAX_LENGTH;
    }
    form.querySelector('#password-length-note')!.textContent = `新密码需 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 位，且与当前密码不同。`;
    this.reveal.onchange = () => {
      for (const input of this.fields) input.type = this.reveal.checked ? 'text' : 'password';
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      void this.send();
    };
  }

  setUsername(name: string): void {
    this.form.querySelector<HTMLInputElement>('input[autocomplete="username"]')!.value = name;
  }

  reset(): void {
    this.revision++;
    for (const input of this.fields) {
      input.value = '';
      input.type = 'password';
    }
    this.reveal.checked = false;
    this.message.textContent = this.pending ? '正在修改密码，请稍候…' : '';
    this.message.classList.remove('error');
  }

  focus(): void {
    this.fields[0].focus();
  }

  private setPending(value: boolean): void {
    this.pending = value;
    this.form.setAttribute('aria-busy', String(value));
    for (const input of [...this.fields, this.reveal]) input.disabled = value;
    this.submit.disabled = value;
    this.submit.textContent = value ? '正在修改…' : '确认修改';
  }

  private async send(): Promise<void> {
    if (this.pending || !this.onSubmit) return;
    const [currentPassword, newPassword, confirmPassword] = this.fields.map(input => input.value);
    const body = { currentPassword, newPassword, confirmPassword };
    const problem = passwordChangeProblem(body);
    if (problem) {
      this.message.textContent = problem;
      this.message.classList.add('error');
      return;
    }
    const revision = this.revision;
    this.setPending(true);
    this.message.classList.remove('error');
    this.message.textContent = '正在修改密码，请稍候…';
    let outcome: PasswordOutcome;
    try {
      outcome = await this.onSubmit(body);
    } catch {
      outcome = { ok: false, message: '未能确认修改结果，请检查网络；若登录失效，请尝试用新密码登录。' };
    } finally {
      this.setPending(false);
    }
    if (revision !== this.revision) {
      this.message.textContent = '';
      return;
    }
    if (outcome.ok) this.reset();
    else {
      this.message.textContent = outcome.message;
      this.message.classList.add('error');
      if (outcome.error === 'incorrect_password') {
        this.fields[0].value = '';
        this.focus();
      }
    }
  }
}
