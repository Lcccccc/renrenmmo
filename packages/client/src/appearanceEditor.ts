import {
  availableHairstyles,
  AVATAR_HAIRSTYLES,
  AVATAR_MODELS,
  BODY_TYPES,
  BODY_TYPE_NAMES,
  bodyAvailable,
  matchingHairstyle,
  MODEL_NAMES,
  skinToneFor,
} from '@mmo/shared';
import type { Appearance, AvatarModel, BodyType } from '@mmo/shared';
import { CharacterPreview } from './characterPreview';
import type { CharacterAssets } from './entities';
import { SkinPicker } from './skinPicker';
import { GameSelect } from './gameSelect';

function select(label: string): { field: HTMLLabelElement; control: GameSelect } {
  const field = document.createElement('label');
  field.className = 'auth-field';
  const caption = document.createElement('span');
  caption.textContent = label;
  const control = new GameSelect(label);
  field.htmlFor = control.element.id;
  field.append(caption, control.element);
  return { field, control };
}

/** 已有角色在己方村庄修改造型；服务端确认之前不改本地角色。 */
export class AppearanceEditor {
  readonly element = document.createElement('dialog');
  onSave?: (appearance: Appearance) => void;
  onClose?: () => void;
  private readonly preview = new CharacterPreview();
  private readonly model = select('人物模型');
  private readonly body = select('体型');
  private readonly hair = select('发型');
  private readonly skin = new SkinPicker();
  private readonly save = document.createElement('button');
  private readonly status = document.createElement('p');
  private appearance: Appearance = { model: 'male', body: 'superhero', hair: 'simple-parted' };
  private name = '';

  constructor(private readonly assets: CharacterAssets) {
    const dialog = this.element;
    dialog.id = 'appearance-editor';
    dialog.className = 'game-panel appearance-editor';
    dialog.setAttribute('aria-labelledby', 'appearance-title');
    const header = document.createElement('header');
    header.className = 'panel-header';
    const title = document.createElement('h2');
    title.id = 'appearance-title';
    title.className = 'panel-title';
    title.textContent = '修改角色造型';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'panel-close';
    close.ariaLabel = '关闭修改造型';
    close.textContent = '×';
    close.onclick = () => this.close();
    header.append(title, close);

    const options = document.createElement('div');
    options.className = 'appearance-options';
    const fields = document.createElement('div');
    fields.className = 'avatar-fields';
    fields.append(this.model.field, this.body.field, this.hair.field, this.skin.element);
    options.append(this.preview.surface, fields);

    this.status.className = 'appearance-status';
    this.status.setAttribute('role', 'status');
    const footer = document.createElement('footer');
    footer.className = 'appearance-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'menu-action';
    cancel.textContent = '取消';
    cancel.onclick = () => this.close();
    this.save.type = 'button';
    this.save.className = 'menu-action primary';
    this.save.textContent = '保存造型';
    this.save.onclick = () => {
      this.setBusy(true);
      this.status.textContent = '正在保存造型…';
      this.onSave?.({ ...this.appearance });
    };
    footer.append(cancel, this.save);
    dialog.append(header, options, this.status, footer);
    document.body.append(dialog);

    this.model.control.setOptions(AVATAR_MODELS.filter(model => BODY_TYPES.some(body => bodyAvailable(model, body)))
      .map(value => ({ value, label: MODEL_NAMES[value] })));
    this.model.control.onChange = () => {
      const model = AVATAR_MODELS.find((value) => value === this.model.control.value);
      if (model) this.selectModel(model);
    };
    this.body.control.onChange = () => {
      const body = BODY_TYPES.find((value) => value === this.body.control.value);
      if (!body) return;
      this.appearance.body = body;
      this.appearance.hair = matchingHairstyle(this.appearance.model, body, this.appearance.hair);
      this.updateHair();
      this.updatePreview();
    };
    this.hair.control.onChange = () => {
      this.appearance.hair = this.hair.control.value;
      this.updatePreview();
    };
    this.skin.onChange = skinTone => {
      this.appearance.skinTone = skinTone;
      this.updatePreview();
    };
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.close();
    });
  }

  open(name: string, appearance: Appearance): void {
    this.name = name;
    this.appearance = { ...appearance, skinTone: skinToneFor(name, appearance) };
    this.skin.setValue(this.appearance.skinTone!);
    this.status.textContent = '只能在己方新手村、存活并站定时保存。';
    this.setBusy(false);
    this.selectModel(appearance.model, appearance.body, appearance.hair);
    this.element.showModal();
    this.model.control.focus();
  }

  confirmed(): void {
    this.status.textContent = '造型已保存。';
    this.setBusy(false);
    this.close();
  }

  error(message: string): void {
    this.setBusy(false);
    this.status.textContent = message;
  }

  dispose(): void {
    for (const { control } of [this.model, this.body, this.hair]) control.dispose();
    this.preview.hide();
    this.element.remove();
  }

  private close(): void {
    if (this.save.disabled) return;
    for (const { control } of [this.model, this.body, this.hair]) control.close();
    if (this.element.open) this.element.close();
    this.preview.hide();
    this.onClose?.();
  }

  private setBusy(busy: boolean): void {
    this.model.control.disabled = this.body.control.disabled = this.hair.control.disabled = this.save.disabled = busy;
    this.skin.setBusy(busy);
    for (const button of this.element.querySelectorAll<HTMLButtonElement>('.panel-close, .appearance-actions button')) button.disabled = busy;
  }

  private selectModel(model: AvatarModel, preferredBody?: BodyType, preferredHair?: string): void {
    const bodies = BODY_TYPES.filter((body) => bodyAvailable(model, body));
    const body = preferredBody && bodies.includes(preferredBody) ? preferredBody : bodies[0];
    const current = preferredHair ?? this.appearance.hair;
    this.appearance = { ...this.appearance, model, body, hair: matchingHairstyle(model, body, current) };
    this.model.control.value = model;
    this.body.control.setOptions(bodies.map(value => ({ value, label: BODY_TYPE_NAMES[value] })));
    this.body.control.value = body;
    this.updateHair();
    this.updatePreview();
  }

  private updateHair(): void {
    const names: Readonly<Record<string, string>> = AVATAR_HAIRSTYLES;
    const styles = availableHairstyles(this.appearance.model, this.appearance.body);
    this.hair.control.setOptions(styles.map(value => ({ value, label: names[value] ?? value })));
    this.hair.control.value = this.appearance.hair;
  }

  private updatePreview(): void {
    this.preview.show(this.name, { ...this.appearance }, this.assets, {});
  }
}
