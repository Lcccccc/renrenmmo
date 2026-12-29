import { AVATAR_HAIRSTYLES, BODY_TYPE_NAMES, FACTION_NAMES, FRAME_NAMES, MODEL_NAMES, MOUNT_NAMES, PVP_DISCONNECT_MS, SKIN_TONES, TITLE_NAMES, skinToneFor, VILLAGE_NAMES } from '@mmo/shared';
import type { CharacterProfile, FrameId, MountId, TitleId } from '@mmo/shared';
import type { CameraRig } from './camera';
import { DEFAULT_SETTINGS, VOLUME_KEYS, VOLUME_LABELS } from './settings';
import type { ControlMode, GameSettings, HudScale, QualityMode, SpaceAction } from './settings';
import { factionCrest, uiIcon } from './ui';
import { setPortraitImage } from './portraits';
import { PasswordForm } from './passwordForm';

const CAMERA_STEP = 5;
const ZOOM_STEP_METRES = 2;
type MenuPage = 'account' | 'system' | 'guide' | 'about' | 'confirm' | 'password';

export interface MenuStyleSummary {
  frame: FrameId | null;
  title: TitleId | null;
  frames: readonly FrameId[];
  titles: readonly TitleId[];
  mount: MountId | null;
  mounts: readonly MountId[];
}

export class GameMenu {
  private camera: CameraRig | null = null;
  private readonly zoom: HTMLInputElement;
  private readonly near: HTMLButtonElement;
  private readonly far: HTMLButtonElement;
  private readonly distance: HTMLOutputElement;
  private readonly pitch: HTMLElement;
  onClose?: () => void;
  onLogout?: () => void;
  onEditAppearance?: () => void;
  onEditActions?: () => void;
  onSelectFrame?: (on: boolean) => void;
  onSelectTitle?: (title: TitleId | null) => void;
  onMount?: (on: boolean) => void;
  onChange?: (change: Partial<GameSettings>) => void;
  readonly password: PasswordForm;
  private readonly styleRoot: HTMLElement;
  private readonly frameOverlay: HTMLElement;
  private readonly titlePreview: HTMLElement;
  private styleState: MenuStyleSummary = { frame: null, title: null, frames: [], titles: [], mount: null, mounts: [] };
  private styleNote: HTMLElement | null = null;
  private readonly sfxEnabled: HTMLInputElement;
  private readonly soundToggle: HTMLButtonElement;
  private readonly musicEnabled: HTMLInputElement;
  private readonly volumes: ((settings: GameSettings) => void)[];
  private readonly showStats: HTMLInputElement;
  private readonly combatFeedback: HTMLInputElement;
  private readonly autoAttack: HTMLInputElement;
  private readonly autoPickup: HTMLInputElement;
  private readonly quality: NodeListOf<HTMLInputElement>;
  private readonly scales: NodeListOf<HTMLInputElement>;
  private readonly spaceActions: NodeListOf<HTMLInputElement>;
  private readonly controlModes: NodeListOf<HTMLInputElement>;
  private readonly controlHint: HTMLElement;

  constructor(readonly element: HTMLDialogElement) {
    this.password = new PasswordForm(element.querySelector<HTMLFormElement>('#password-form')!);
    this.styleRoot = element.querySelector('#menu-style')!;
    this.frameOverlay = element.querySelector('#menu-portrait-frame')!;
    this.titlePreview = element.querySelector('#menu-title-preview')!;
    this.renderStyle();
    element.addEventListener('close', () => { if (!element.open) this.password.reset(); });
    element.querySelector('#menu-title')!.prepend(uiIcon('settings'));
    const close = element.querySelector<HTMLButtonElement>('.panel-close')!;
    close.append(uiIcon('close'));
    close.onclick = () => this.onClose?.();
    this.soundToggle = element.querySelector<HTMLButtonElement>('#menu-sound-toggle')!;
    this.soundToggle.append(
      uiIcon('sound', 'menu-sound-on'),
      uiIcon('mute', 'menu-sound-off'),
      document.createTextNode('音效'),
    );
    this.soundToggle.onclick = () => this.onChange?.({ sfxEnabled: !this.sfxEnabled.checked });
    element.addEventListener('cancel', (ev) => {
      ev.preventDefault();
      this.onClose?.();
    });
    const tabs = [...element.querySelectorAll<HTMLButtonElement>('.menu-tabs button')];
    for (const tab of tabs) {
      const page = tab.getAttribute('aria-controls')!.slice('menu-'.length) as MenuPage;
      tab.onclick = () => this.page(page);
    }
    element.querySelector<HTMLElement>('.menu-tabs')!.onkeydown = (ev) => {
      const current = tabs.indexOf(ev.target as HTMLButtonElement);
      if (current < 0) return;
      let next: number;
      if (ev.key === 'Home') next = 0;
      else if (ev.key === 'End') next = tabs.length - 1;
      else if (ev.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
      else if (ev.key === 'ArrowRight') next = (current + 1) % tabs.length;
      else if (ev.key === 'ArrowUp') next = (current - 1 + tabs.length) % tabs.length;
      else if (ev.key === 'ArrowDown') next = (current + 1) % tabs.length;
      else return;
      ev.preventDefault();
      tabs[next].click();
      tabs[next].focus();
    };
    this.button('#menu-switch').onclick = () => {
      this.page('confirm');
      this.button('#menu-cancel').focus();
    };
    this.button('#menu-cancel').onclick = () => {
      this.page('account');
      this.button('#menu-switch').focus();
    };
    this.button('#menu-logout').onclick = () => this.onLogout?.();
    this.button('#menu-appearance').onclick = () => this.onEditAppearance?.();
    this.button('#menu-action-bar').onclick = () => this.onEditActions?.();
    this.button('#menu-change-password').onclick = () => {
      this.page('password');
      this.password.focus();
    };
    this.button('#password-back').onclick = () => {
      this.page('account');
      this.button('#menu-change-password').focus();
    };
    element.querySelector('#menu-pvp-note')!.textContent =
      `PvP 交战后退出，角色最多仍会在场上停留 ${PVP_DISCONNECT_MS / 1000} 秒。`;

    this.sfxEnabled = element.querySelector('input[name="sfxEnabled"]')!;
    this.musicEnabled = element.querySelector('input[name="musicEnabled"]')!;
    this.sfxEnabled.onchange = () => this.onChange?.({ sfxEnabled: this.sfxEnabled.checked });
    this.musicEnabled.onchange = () => this.onChange?.({ musicEnabled: this.musicEnabled.checked });
    const levels = element.querySelector('#audio-levels')!;
    this.volumes = VOLUME_KEYS.map(key => {
      const row = document.createElement('div');
      row.className = 'menu-volume';
      const label = document.createElement('label');
      label.textContent = VOLUME_LABELS[key];
      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.step = '1';
      input.name = key;
      input.id = label.htmlFor = 'menu-' + key;
      const percent = document.createElement('output');
      percent.htmlFor.add(input.id);
      row.append(label, input, percent);
      levels.append(row);
      input.oninput = () => this.onChange?.({ [key]: input.valueAsNumber });
      return (settings: GameSettings) => {
        input.disabled = key === 'musicVolume' ? !settings.musicEnabled : key !== 'volume' && !settings.sfxEnabled;
        input.valueAsNumber = settings[key];
        percent.value = settings[key] + '%';
        input.setAttribute('aria-valuetext', percent.value);
        input.style.setProperty('--range-fill', percent.value);
      };
    });
    this.showStats = element.querySelector('input[name="showStats"]')!;
    this.combatFeedback = element.querySelector('input[name="combatFeedback"]')!;
    this.combatFeedback.onchange = () => this.onChange?.({ combatFeedback: this.combatFeedback.checked });
    this.autoAttack = element.querySelector('input[name="autoAttack"]')!;
    this.autoPickup = element.querySelector('input[name="autoPickup"]')!;
    this.quality = element.querySelectorAll('input[name="quality"]');
    this.scales = element.querySelectorAll('input[name="hudScale"]');
    this.spaceActions = element.querySelectorAll('input[name="spaceAction"]');
    this.controlModes = element.querySelectorAll('input[name="controlMode"]');
    this.controlHint = element.querySelector('#control-mode-hint')!;
    this.showStats.onchange = () => this.onChange?.({ showStats: this.showStats.checked });
    this.autoAttack.onchange = () => this.onChange?.({ autoAttack: this.autoAttack.checked });
    this.autoPickup.onchange = () => this.onChange?.({ autoPickup: this.autoPickup.checked });
    for (const radio of this.quality) radio.onchange = () => this.onChange?.({ quality: radio.value as QualityMode });
    for (const radio of this.scales) radio.onchange = () => this.onChange?.({ hudScale: Number(radio.value) as HudScale });
    for (const radio of this.spaceActions) radio.onchange = () => this.onChange?.({ spaceAction: radio.value as SpaceAction });
    for (const radio of this.controlModes) radio.onchange = () => this.onChange?.({ controlMode: radio.value as ControlMode });
    this.button('#camera-left').onclick = () => this.camera?.rotateBy(-CAMERA_STEP, 0);
    this.button('#camera-right').onclick = () => this.camera?.rotateBy(CAMERA_STEP, 0);
    this.button('#camera-up').onclick = () => this.camera?.rotateBy(0, CAMERA_STEP);
    this.button('#camera-down').onclick = () => this.camera?.rotateBy(0, -CAMERA_STEP);
    this.button('#camera-reset').onclick = () => this.camera?.resetAngles();
    this.zoom = element.querySelector('#camera-zoom')!;
    this.distance = element.querySelector('#camera-distance')!;
    this.pitch = element.querySelector('#camera-pitch')!;
    this.near = this.button('#camera-near');
    this.far = this.button('#camera-far');
    this.near.onclick = () => this.camera?.zoomTo(this.camera.zoomRange.value - ZOOM_STEP_METRES);
    this.far.onclick = () => this.camera?.zoomTo(this.camera.zoomRange.value + ZOOM_STEP_METRES);
    this.zoom.oninput = () => this.camera?.zoomTo(this.zoom.valueAsNumber);
    this.button('#menu-defaults').onclick = () => this.onChange?.(DEFAULT_SETTINGS);
  }

  setCamera(camera: CameraRig | null): void {
    if (this.camera) this.camera.onViewChange = undefined;
    this.camera = camera;
    if (camera) camera.onViewChange = () => {
      if (this.element.open && !this.element.querySelector<HTMLElement>('#menu-system')!.hidden) this.updateCamera();
    };
  }

  private updateCamera(): void {
    if (!this.camera) return;
    const { min, max, value } = this.camera.zoomRange;
    const metres = Number(value.toFixed(1)) + ' 米';
    this.pitch.textContent = `俯角 ${Math.round(this.camera.pitchDegrees)}°`;
    this.distance.value = '距离 ' + metres;
    this.zoom.min = String(min);
    this.zoom.max = String(max);
    this.zoom.valueAsNumber = value;
    this.zoom.setAttribute('aria-valuetext', metres);
    this.zoom.style.setProperty('--range-fill', (max > min ? (value - min) / (max - min) * 100 : 0) + '%');
    this.zoom.disabled = max <= min;
    this.near.disabled = value <= min + 1e-6;
    this.far.disabled = value >= max - 1e-6;
  }

  setCharacter(name: string, { faction, appearance }: CharacterProfile): void {
    const { model, body, hair } = appearance;
    this.element.querySelector('#menu-name')!.textContent = name;
    this.password.setUsername(name);
    this.element.querySelector<HTMLElement>('.unit-portrait')!.dataset.portrait = model;
    this.element.querySelector('#menu-faction')!.replaceChildren(factionCrest(faction), FACTION_NAMES[faction]);
    this.element.querySelector('#menu-village')!.textContent = VILLAGE_NAMES[faction];
    this.element.querySelector('#menu-body')!.textContent = `${MODEL_NAMES[model]} · ${BODY_TYPE_NAMES[body]}`;
    const styles: Readonly<Record<string, string>> = AVATAR_HAIRSTYLES;
    this.element.querySelector('#menu-hair')!.textContent = Object.hasOwn(styles, hair) ? styles[hair] : '旧版发型';
    this.element.querySelector('#menu-skin')!.textContent = SKIN_TONES[skinToneFor(name, appearance)].name;
  }

  setPortrait(image: string | null): void {
    setPortraitImage(this.element.querySelector<HTMLElement>('.unit-portrait')!, image);
  }

  setStyle(style: MenuStyleSummary | null): void {
    this.styleState = style
      ? { frame: style.frame, title: style.title, frames: [...style.frames], titles: [...style.titles], mount: style.mount, mounts: [...style.mounts] }
      : { frame: null, title: null, frames: [], titles: [], mount: null, mounts: [] };
    this.renderStyle();
  }

  /** 菜单里尝试骑乘失败（如战斗中）时在列表下方给出原因，成功切换外观后自动清除。 */
  setStyleNote(text: string | null): void {
    if (!this.styleNote) return;
    this.styleNote.textContent = text ?? '';
    this.styleNote.hidden = !text;
  }

  private renderStyle(): void {
    const { frame, title, frames, titles, mount, mounts } = this.styleState;
    this.frameOverlay.hidden = frame !== 'newyear';
    this.titlePreview.className = 'menu-title-preview';
    this.titlePreview.replaceChildren();
    if (title === 'newyear') {
      const img = document.createElement('img');
      img.src = `${import.meta.env.BASE_URL}ui/newyear-title.png`;
      img.alt = TITLE_NAMES.newyear;
      img.draggable = false;
      this.titlePreview.append(img);
      this.titlePreview.classList.add('newyear');
      this.titlePreview.hidden = false;
    } else if (title === 'river') {
      this.titlePreview.textContent = TITLE_NAMES.river;
      this.titlePreview.classList.add('river');
      this.titlePreview.hidden = false;
    } else this.titlePreview.hidden = true;

    const fragment = document.createDocumentFragment();
    const head = document.createElement('div');
    head.className = 'menu-style-head';
    const heading = document.createElement('strong');
    heading.textContent = '头像框、称号与坐骑';
    const hint = document.createElement('span');
    hint.textContent = '在「岁启新元」活动兑换，活动结束后仍可在这里佩戴或骑乘';
    head.append(heading, hint);
    fragment.append(head);
    const list = document.createElement('div');
    list.className = 'menu-style-list';
    for (const id of Object.keys(FRAME_NAMES) as FrameId[]) {
      const owned = frames.includes(id), equipped = frame === id;
      list.append(this.styleRow('头像框', FRAME_NAMES[id], equipped, owned, equipped ? '卸下' : '佩戴',
        equipped ? `卸下头像框 ${FRAME_NAMES[id]}` : `佩戴头像框 ${FRAME_NAMES[id]}`,
        () => this.onSelectFrame?.(!equipped)));
    }
    for (const id of Object.keys(TITLE_NAMES) as TitleId[]) {
      const owned = titles.includes(id), equipped = title === id;
      list.append(this.styleRow('称号', TITLE_NAMES[id], equipped, owned, equipped ? '卸下' : '佩戴',
        equipped ? `卸下称号 ${TITLE_NAMES[id]}` : `佩戴称号 ${TITLE_NAMES[id]}`,
        () => this.onSelectTitle?.(equipped ? null : id)));
    }
    for (const id of Object.keys(MOUNT_NAMES) as MountId[]) {
      const owned = mounts.includes(id), riding = mount === id;
      list.append(this.styleRow('坐骑', MOUNT_NAMES[id], riding, owned, riding ? '下马' : '骑乘',
        riding ? `解除骑乘 ${MOUNT_NAMES[id]}` : `骑乘 ${MOUNT_NAMES[id]}`,
        () => this.onMount?.(!riding), '骑乘中'));
    }
    fragment.append(list);
    const note = document.createElement('p');
    note.className = 'menu-style-note';
    note.setAttribute('role', 'status');
    note.hidden = true;
    this.styleNote = note;
    fragment.append(note);
    this.styleRoot.replaceChildren(fragment);
  }

  private styleRow(kind: string, name: string, equipped: boolean, owned: boolean, action: string, label: string, onClick: () => void, equippedLabel = '佩戴中'): HTMLElement {
    const row = document.createElement('div');
    row.className = 'menu-style-row';
    const kindEl = document.createElement('span');
    kindEl.className = 'menu-style-kind';
    kindEl.textContent = kind;
    const nameEl = document.createElement('strong');
    nameEl.className = 'menu-style-name';
    nameEl.textContent = name;
    const state = document.createElement('span');
    state.className = `menu-style-state${equipped ? ' equipped' : owned ? '' : ' locked'}`;
    state.textContent = equipped ? equippedLabel : owned ? '已解锁' : '未解锁';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'menu-action menu-style-toggle';
    button.textContent = owned ? action : '未解锁';
    button.disabled = !owned;
    if (owned) {
      button.setAttribute('aria-label', label);
      button.onclick = onClick;
    }
    row.append(kindEl, nameEl, state, button);
    return row;
  }

  setAppearanceAvailability(available: boolean, note: string): void {
    const button = this.button('#menu-appearance');
    if (button.disabled === available) button.disabled = !available;
    const message = this.element.querySelector('#menu-appearance-note')!;
    if (message.textContent !== note) message.textContent = note;
  }

  setSettings(settings: GameSettings): void {
    this.sfxEnabled.checked = settings.sfxEnabled;
    this.soundToggle.classList.toggle('off', !settings.sfxEnabled);
    this.soundToggle.setAttribute('aria-pressed', String(settings.sfxEnabled));
    this.soundToggle.title = settings.sfxEnabled ? '关闭音效' : '开启音效';
    this.soundToggle.setAttribute('aria-label', settings.sfxEnabled ? '关闭音效' : '开启音效');
    this.musicEnabled.checked = settings.musicEnabled;
    for (const update of this.volumes) update(settings);
    this.showStats.checked = settings.showStats;
    this.combatFeedback.checked = settings.combatFeedback;
    this.autoAttack.checked = settings.autoAttack;
    this.autoPickup.checked = settings.autoPickup;
    for (const radio of this.quality) radio.checked = radio.value === settings.quality;
    for (const radio of this.scales) radio.checked = Number(radio.value) === settings.hudScale;
    for (const radio of this.spaceActions) radio.checked = radio.value === settings.spaceAction;
    for (const radio of this.controlModes) radio.checked = radio.value === settings.controlMode;
    const spaceAction = settings.spaceAction === 'jump' ? '跳跃' : '闪避';
    this.controlHint.textContent = settings.controlMode === 'wasd'
      ? `WASD 走位 · 鼠标左右键释放动作栏「鼠标键」中的技能，默认都是普通攻击 · F 交互 · Space ${spaceAction}`
      : `鼠标走位 · 右键点或按住地面移动 · 左键攻击 · 数字键 1–9 放技能和喝药 · Space ${spaceAction}`;
  }

  show(): void {
    this.page('account');
    this.element.showModal();
    this.button('#menu-account-tab').focus({ preventScroll: true });
  }

  hide(): void {
    // close 事件异步派发；离开面板的当下就移除密码，避免残留到下一帧。
    this.password.reset();
    this.setStyleNote(null);
    this.element.close();
  }

  private page(page: MenuPage): void {
    this.password.reset();
    if (page === 'system') this.updateCamera();
    const id = 'menu-' + page;
    for (const section of this.element.querySelectorAll('section')) section.hidden = section.id !== id;
    this.element.querySelector<HTMLElement>('.menu-tabs')!.hidden = page === 'confirm' || page === 'password';
    for (const tab of this.element.querySelectorAll<HTMLButtonElement>('.menu-tabs button')) {
      const selected = tab.getAttribute('aria-controls') === id;
      tab.ariaSelected = String(selected);
      tab.tabIndex = selected ? 0 : -1;
    }
    this.element.querySelector('.menu-pages')!.scrollTop = 0;
  }

  private button(selector: string): HTMLButtonElement {
    return this.element.querySelector<HTMLButtonElement>(selector)!;
  }
}
