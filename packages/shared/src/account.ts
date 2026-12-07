import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from './constants';

/** 注册和登录接口的请求体。 */
export interface AuthRequest {
  username: string;
  password: string;
}

/** 注册或登录成功。token 用来在 WebSocket 上进入游戏。 */
export interface AuthSuccess {
  token: string;
  name: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export const PASSWORD_CHANGE_UNCERTAIN_MESSAGE =
  '密码修改结果未能确认，已退出登录。请先用新密码登录；若不成功，再尝试原密码。';

/** 客户端用于即时提示，服务端仍须独立校验。密码保留原样，不去空格或做字符归一化。 */
export function passwordChangeProblem(body: Record<string, unknown>): string | null {
  const { currentPassword, newPassword, confirmPassword } = body;
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || typeof confirmPassword !== 'string') {
    return '请求格式不正确。';
  }
  if (!isValidPassword(currentPassword)) return '请填写有效的当前密码。';
  if (!isValidPassword(newPassword)) return `新密码需要 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 位。`;
  if (newPassword !== confirmPassword) return '两次输入的新密码不一致。';
  if (newPassword === currentPassword) return '新密码不能与当前密码相同。';
  return null;
}

export type ApiErrorCode =
  | 'bad_request'
  | 'invalid_username'
  | 'invalid_password'
  | 'username_taken'
  | 'bad_credentials'
  | 'account_disabled'
  | 'invalid_session'
  | 'incorrect_password'
  | 'password_changed'
  | 'password_uncertain'
  | 'too_many_attempts'
  | 'unavailable';

/** 接口失败时的响应体。message 是可以直接显示给玩家的中文。 */
export interface ApiError {
  error: ApiErrorCode;
  message: string;
}

const USERNAME_PATTERN = /^[\p{L}\p{N}_]+$/u;

/** 统一全角/半角等写法并去掉首尾空白。校验和入库前都要先调用。 */
export function normalizeUsername(raw: string): string {
  return raw.normalize('NFKC').trim();
}

/** 账号名只允许文字、数字和下划线。传入的应该是 normalizeUsername 之后的结果。 */
export function isValidUsername(name: string): boolean {
  const length = Array.from(name).length;
  return length >= USERNAME_MIN_LENGTH && length <= USERNAME_MAX_LENGTH && USERNAME_PATTERN.test(name);
}

export function isValidPassword(password: string): boolean {
  return password.length >= PASSWORD_MIN_LENGTH && password.length <= PASSWORD_MAX_LENGTH;
}
