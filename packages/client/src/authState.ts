import {
  isValidPassword, isValidUsername, normalizeUsername,
  PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH,
} from '@mmo/shared';
import type { AuthOutcome } from './api';

export type AuthMode = 'login' | 'register';
export type AuthField = 'username' | 'password' | 'confirmPassword';
export type AuthInput = Record<AuthField, string>;

/** 与服务端共用格式规则，确认密码只用于避免注册时输错。 */
export function authProblems(mode: AuthMode, input: AuthInput): Partial<Record<AuthField, string>> {
  const errors: Partial<Record<AuthField, string>> = {};
  if (!isValidUsername(normalizeUsername(input.username))) {
    errors.username = `账号名需 ${USERNAME_MIN_LENGTH}–${USERNAME_MAX_LENGTH} 个字符，只能用文字、数字和下划线。`;
  }
  if (!isValidPassword(input.password)) errors.password = `密码需 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 位。`;
  if (mode === 'register' && input.password !== input.confirmPassword) errors.confirmPassword = '两次输入的密码不一致。';
  return errors;
}

/** 无法查询修饰键的输入事件只隐藏提示，不能打断账号输入。 */
export function capsLockActive(event: Event): boolean {
  const keyboard = event as Partial<KeyboardEvent>;
  return typeof keyboard.getModifierState === 'function' && keyboard.getModifierState('CapsLock');
}

/** 切换账号后，旧请求不能清除新请求的等待状态或覆盖新会话。 */
export class AuthAttempt {
  pending = false;
  private revision = 0;

  reset(): void {
    this.revision++;
    this.pending = false;
  }

  async run(send: () => Promise<AuthOutcome>): Promise<AuthOutcome | null> {
    if (this.pending) return null;
    const revision = ++this.revision;
    this.pending = true;
    try {
      const outcome = await send();
      return revision === this.revision ? outcome : null;
    } finally {
      if (revision === this.revision) this.pending = false;
    }
  }
}
