import './style.css';
import {
  CHAT_VERSION,
  CLOSE_AUTH_FAILED,
  CLOSE_PASSWORD_CHANGED,
  CLOSE_PASSWORD_UNCERTAIN,
  CLOSE_MAP_MISMATCH,
  CLOSE_REPLACED,
  CLOSE_SERVER_FULL,
  defaultAppearance,
  isValidPassword,
  isValidUsername,
  normalizeUsername,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_CHANGE_UNCERTAIN_MESSAGE,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from '@mmo/shared';
import type { AuthSuccess, ServerMsg } from '@mmo/shared';
import { changePassword, clearSession, loadSession, login, logout, register, saveSession } from './api';
import { loadItemAssets } from './drops';
import type { CharacterEditor } from './characterEditor';
import { CharacterAssets } from './entities';
import type { Game } from './game';
import { GameMenu } from './gameMenu';
import { Hud } from './hud';
import { Net } from './net';
import { SoundPlayer } from './sound';
import { loadSettings, saveSettings, SETTINGS_KEY } from './settings';
import type { GameSettings } from './settings';
import { loadLandscapeTextures } from './terrain';
import { loadNatureAssets } from './natureAssets';
import { WebGLContextError } from './renderer';

type View = 'login' | 'resume' | 'creation' | 'ended';
const PRIMARY_LABELS: Record<View, string> = { login: '登录', resume: '进入世界', creation: '确认并进入', ended: '重新进入' };

const app = document.getElementById('app') as HTMLElement;
const overlay = document.getElementById('overlay') as HTMLElement;
const form = document.getElementById('auth-form') as HTMLFormElement;
const fields = document.getElementById('login-fields') as HTMLElement;
const usernameInput = document.getElementById('username-input') as HTMLInputElement;
const passwordInput = document.getElementById('password-input') as HTMLInputElement;
const welcomeBack = document.getElementById('welcome-back') as HTMLElement;
const primaryButton = document.getElementById('primary-button') as HTMLButtonElement;
const secondaryButton = document.getElementById('secondary-button') as HTMLButtonElement;
const message = document.getElementById('overlay-message') as HTMLElement;
const guide = document.getElementById('controls-guide') as HTMLElement;
const creationRoot = document.getElementById('character-creation') as HTMLElement;
const menu = new GameMenu(document.querySelector<HTMLDialogElement>('#game-menu')!);
const hud = new Hud(document.getElementById('hud') as HTMLElement, document.getElementById('banner') as HTMLElement, menu);
const characters = new CharacterAssets();
let settings = loadSettings();
// 声音从登录页就准备着：浏览器要等用户点过、按过键才让出声，登录的那一下正好算数。
const sound = new SoundPlayer(settings);
hud.setSettings(settings);
hud.onToggleSound = () => changeSettings({ muted: !settings.muted });
menu.onChange = changeSettings;
menu.onLogout = switchAccount;
menu.password.onSubmit = async (body) => {
  const current = session;
  if (!current) return { ok: false, message: '请重新登录后修改密码。' };
  const outcome = await changePassword(current.token, body);
  // HTTP 结果与关闭通知可能以任意顺序到达，也不能影响已切换的新账号。
  if (session?.token !== current.token) return outcome;
  if (outcome.ok) returnToLogin('密码已修改，请使用新密码重新登录。', current.name);
  else if (outcome.error === 'invalid_session' || outcome.error === 'password_changed' || outcome.error === 'password_uncertain') {
    returnToLogin(outcome.message, current.name);
  }
  return outcome;
};
hud.onPanelSound = () => sound.play('click');

let view: View = 'login';
let busy = false;
let session: AuthSuccess | null = loadSession();
let assetsPromise: ReturnType<typeof loadAssets> | null = null;
let creator: CharacterEditor | null = null;
let connection: Net | null = null;
let game: Game | null = null;

function changeSettings(change: Partial<GameSettings>): void {
  applySettings({ ...settings, ...change });
  saveSettings(change);
}

function applySettings(next: GameSettings): void {
  settings = next;
  sound.setSettings(settings);
  hud.setSettings(settings);
  game?.setQuality(settings.quality);
  game?.setAutoAttack(settings.autoAttack);
}

window.addEventListener('storage', (event) => {
  const key = event.key;
  if (key === null || key === SETTINGS_KEY || key.startsWith(SETTINGS_KEY + '.')) applySettings(loadSettings());
});

/** 模型与场景材质一起加载，缺少一项时用对应的默认样式。 */
async function loadAssets() {
  const [items, landscape, nature, { Game }] = await Promise.all([
    loadItemAssets(), loadLandscapeTextures(), loadNatureAssets(), import('./game'), characters.load(defaultAppearance('male')),
  ]);
  return { items, landscape, nature, Game };
}

show(session ? 'resume' : 'login');

form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  if (busy) return;
  if (view === 'ended') location.reload();
  else if (view === 'resume') void enterWorld();
  else if (view === 'creation') {
    if (!creator || !connection) return;
    setBusy(true);
    message.textContent = '正在确认角色…';
    connection.send({ t: 'chooseCharacter', ...creator.selection });
  } else void authenticate('login');
});

secondaryButton.addEventListener('click', () => {
  if (busy) return;
  if (view === 'login') {
    void authenticate('register');
  } else if (view === 'resume' || view === 'creation') {
    switchAccount();
  }
});

function show(next: View, text?: string): void {
  view = next;
  overlay.hidden = false;
  fields.hidden = next !== 'login';
  welcomeBack.hidden = next !== 'resume';
  guide.hidden = next === 'creation';
  overlay.classList.toggle('creating', next === 'creation');
  if (next !== 'creation' && !creationRoot.hidden) creator?.close();
  welcomeBack.textContent = session ? `欢迎回来，${session.name}` : '';
  primaryButton.textContent = PRIMARY_LABELS[next];
  secondaryButton.hidden = next === 'ended';
  secondaryButton.textContent = next === 'login' ? '注册新账号' : '换个账号';
  message.textContent = text ?? '';
  setBusy(false);
}

function setBusy(value: boolean): void {
  busy = value;
  for (const el of [usernameInput, passwordInput, primaryButton, secondaryButton]) el.disabled = value;
  if (view === 'creation') creator?.setBusy(value);
}

function forgetSession(): void {
  if (session) clearSession(session.token);
  session = null;
}

function switchAccount(): void {
  const token = session?.token;
  returnToLogin();
  if (token) logout(token);
}

function returnToLogin(text?: string, name = ''): void {
  forgetSession();
  const previous = connection;
  connection = null;
  previous?.close();
  hud.chat.reset();
  game?.stop();
  game = null;
  menu.password.reset();
  usernameInput.value = name;
  passwordInput.value = '';
  show('login', text);
  (name ? passwordInput : usernameInput).focus();
}

async function authenticate(action: 'login' | 'register'): Promise<void> {
  const username = normalizeUsername(usernameInput.value);
  const password = passwordInput.value;
  // 这里的检查只是为了尽早提示，真正的校验在服务端。
  if (!isValidUsername(username)) {
    message.textContent = `账号名需要 ${USERNAME_MIN_LENGTH}–${USERNAME_MAX_LENGTH} 个字符，只能用文字、数字和下划线。`;
    usernameInput.focus();
    return;
  }
  if (!isValidPassword(password)) {
    message.textContent = `密码需要 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 位。`;
    passwordInput.focus();
    return;
  }

  setBusy(true);
  message.textContent = action === 'login' ? '正在登录…' : '正在注册…';
  const outcome = await (action === 'login' ? login(username, password) : register(username, password));
  if (!outcome.ok) {
    setBusy(false);
    message.textContent = outcome.message;
    return;
  }
  passwordInput.value = '';
  session = { token: outcome.token, name: outcome.name };
  saveSession(session);
  enterWorld();
}

function enterWorld(): void {
  if (!session) return;
  const { token, name } = session;
  setBusy(true);
  message.textContent = '正在连接服务器…';
  const net = new Net();
  connection = net;
  let startupFailed = false;
  let loading = false;
  const buffered: ServerMsg[] = [];

  function failStartup(error: unknown, explanation: string): void {
    if (connection !== net) return;
    console.error(explanation, error);
    startupFailed = true;
    net.close();
    show('ended', explanation);
  }

  net.onMessage = (msg) => {
    if (connection !== net) return;
    if (msg.t === 'createCharacter') {
      void import('./characterEditor').then(({ CharacterEditor }) => {
        if (connection !== net) return;
        creator ??= new CharacterEditor(creationRoot, characters);
        show('creation');
        creator.open(session?.name ?? '冒险者');
      }).catch((err: unknown) => {
        failStartup(err, '角色界面加载失败，请检查网络后重新进入。');
      });
      return;
    }
    if (msg.t === 'creationError') {
      setBusy(false);
      message.textContent = '角色暂时无法保存，请重试。';
      return;
    }
    if (msg.t === 'chatMessage' || msg.t === 'chatError') {
      const accepted = hud.chat.receive(msg);
      if (accepted?.channel === 'nearby' && !document.hidden) game?.showNearbySpeech(accepted.from, accepted.text);
      return;
    }
    if (msg.t !== 'welcome') {
      if (game) game.handleMessage(msg);
      else if (loading && msg.t !== 'snap' && msg.t !== 'hit' && msg.t !== 'heal') buffered.push(msg);
      return;
    }
    if (msg.chatVersion === CHAT_VERSION) hud.chat.start(name, request => net.send(request));
    else hud.chat.reset();
    if (!creationRoot.hidden) creator?.close();
    loading = true;
    message.textContent = '正在加载场景…';
    assetsPromise ??= loadAssets().catch((err: unknown) => {
      assetsPromise = null;
      throw err;
    });
    void assetsPromise.then((assets) => {
      if (connection !== net) return;
      try {
        game = new assets.Game(app, net, hud, sound, characters, assets.items, assets.landscape, assets.nature,
          msg.selfId, msg.seed, settings.quality);
        game.setAutoAttack(settings.autoAttack);
        for (const entry of buffered) game.handleMessage(entry);
        buffered.length = 0;
        net.send({ t: 'syncReady' });
        overlay.hidden = true;
      } catch (err) {
        failStartup(err, err instanceof WebGLContextError ? err.message : '游戏场景初始化失败，请重新进入。');
      }
    }, (err: unknown) => failStartup(err, '场景文件加载失败，请检查网络后点「重新进入」加载最新版本。'));
  };

  net.onClose = (code) => {
    // 切换账号后旧连接可能才收到关闭事件，不能清掉新账号的会话或画面。
    if (connection !== net) return;
    connection = null;
    const entered = game !== null;
    hud.chat.reset();
    game?.stop();
    game = null;
    if (startupFailed) return;
    if (code === CLOSE_PASSWORD_CHANGED) {
      returnToLogin('密码已修改，请使用新密码重新登录。', name);
    } else if (code === CLOSE_PASSWORD_UNCERTAIN) {
      returnToLogin(PASSWORD_CHANGE_UNCERTAIN_MESSAGE, name);
    } else if (code === CLOSE_AUTH_FAILED) {
      forgetSession();
      if (entered) show('ended', '登录已失效，请重新进入后再登录。');
      else show('login', '登录已过期，请重新登录。');
    } else if (code === CLOSE_REPLACED) {
      show('ended', '这个账号在别处进入了游戏，这里的连接已断开。');
    } else if (code === CLOSE_MAP_MISMATCH) {
      show('ended', '游戏已更新，请刷新页面后进入游戏。');
    } else if (entered) {
      show('ended', '和服务器的连接断开了。');
    } else if (code === CLOSE_SERVER_FULL) {
      show('resume', '服务器人数已满，请稍后再试。');
    } else {
      show('resume', '连不上游戏服务器，请确认它已经启动。');
    }
  };

  net.connect(token);
}
