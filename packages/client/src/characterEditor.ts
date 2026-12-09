import { CharacterPreview } from './characterPreview';
import {
  CHARACTER_CLASSES, CLASS_NAMES, availableHairstyles, AVATAR_HAIRSTYLES, AVATAR_MODELS, BODY_TYPES, BODY_TYPE_NAMES, bodyAvailable,
  FACTIONS, FACTION_NAMES, MODEL_NAMES, VILLAGE_NAMES,
  matchingHairstyle,
} from '@mmo/shared';
import type { AvatarModel, CharacterProfile, Faction, CharacterClass } from '@mmo/shared';
import type { CharacterAssets } from './entities';
import { factionCrest, uiText } from './ui';
import { SkinPicker } from './skinPicker';
import { GameSelect } from './gameSelect';
import { DEFAULT_CREATION_SKIN_TONE, defaultCreationAppearance } from './characterCreationDefaults';

const OATHS: Record<Faction, string> = {
  stonewatch: '我们守着山口，也守着身后的家园。',
  tidebound: '渡口连接群村，潮帆之下皆是同盟。',
};

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function labeled(text: string, select: GameSelect): HTMLElement {
  const label = element('label', 'auth-field');
  const caption = element('span');
  caption.textContent = text;
  label.htmlFor = select.element.id;
  label.append(caption, select.element);
  return label;
}

/** 选角和游戏共用同一个模型缓存，预览只绘制当前选择。 */
export class CharacterEditor {
  private readonly factionButtons = new Map<Faction, HTMLButtonElement>();
  private readonly profession = new GameSelect('职业');
  private readonly model = new GameSelect('人物模型');
  private readonly body = new GameSelect('体型');
  private readonly hair = new GameSelect('发型');
  private readonly skin = new SkinPicker();
  private readonly preview = new CharacterPreview();
  private faction: Faction = 'stonewatch';
  private appearance = defaultCreationAppearance();
  private name = '';

  constructor(private readonly root: HTMLElement, private readonly assets: CharacterAssets) {
    const heading = element('h2');
    heading.textContent = '创建角色';
    const factions = element('div', 'avatar-factions');
    factions.setAttribute('role', 'group');
    factions.setAttribute('aria-label', '阵营');
    for (const faction of FACTIONS) {
      const button = element('button');
      button.type = 'button';
      button.dataset.faction = faction;
      const title = element('strong');
      title.textContent = FACTION_NAMES[faction];
      const identity = element('span', 'faction-identity');
      identity.append(title, uiText('faction-village', VILLAGE_NAMES[faction]));
      button.append(factionCrest(faction), identity, uiText('faction-oath', OATHS[faction]));
      button.addEventListener('click', () => this.selectFaction(faction));
      this.factionButtons.set(faction, button);
      factions.append(button);
    }
    this.profession.setOptions(CHARACTER_CLASSES.map(value => ({ value, label: CLASS_NAMES[value] })));
    this.profession.value = 'adventurer';
    this.model.setOptions(AVATAR_MODELS.filter(model => BODY_TYPES.some(body => bodyAvailable(model, body)))
      .map(value => ({ value, label: MODEL_NAMES[value] })));
    this.model.onChange = () => {
      const model = AVATAR_MODELS.find((id) => id === this.model.value);
      if (model) this.selectModel(model);
    };
    this.body.onChange = () => {
      const body = BODY_TYPES.find((type) => type === this.body.value);
      if (body) {
        this.appearance.body = body;
        this.appearance.hair = matchingHairstyle(this.appearance.model, body, this.appearance.hair);
        this.updateHairChoices();
      }
      this.updatePreview();
    };
    this.hair.onChange = () => {
      this.appearance.hair = this.hair.value;
      this.updatePreview();
    };
    this.skin.onChange = skinTone => {
      this.appearance.skinTone = skinTone;
      this.updatePreview();
    };

    const options = element('div', 'avatar-options');
    const fields = element('div', 'avatar-fields');
    const note = element('p', 'avatar-note');
    note.textContent = '同阵营默认免伤。本村只庇护本阵营，守方可攻击村内入侵者并保持保护，不能从本村攻击村外玩家；入侵敌方村庄不会获得保护。野外战败只损失少量随身金币与普通补给，装备保留。阵营与职业确认后固定，造型可回本村修改。战士保留原有战技与装备权限；法师以手枪施法、穿戴布甲，向本村导师首次接令领取练习手枪。';
    fields.append(labeled('职业', this.profession), labeled('人物模型', this.model), labeled('体型', this.body), labeled('发型', this.hair), this.skin.element);
    options.append(this.preview.surface, fields);
    this.root.append(heading, factions, note, options);
  }

  get selection(): CharacterProfile {
    return { classId: this.profession.value as CharacterClass, faction: this.faction, appearance: { ...this.appearance } };
  }

  open(name: string): void {
    if (this.name !== name) this.appearance.skinTone = DEFAULT_CREATION_SKIN_TONE;
    this.name = name;
    this.skin.setValue(this.appearance.skinTone);
    this.root.hidden = false;
    this.selectFaction(this.faction);
    this.selectModel(this.appearance.model);
  }

  close(): void {
    for (const control of [this.profession, this.model, this.body, this.hair]) control.close();
    this.root.hidden = true;
    this.preview.hide();
  }

  setBusy(busy: boolean): void {
    for (const button of this.factionButtons.values()) button.disabled = busy;
    this.profession.disabled = this.model.disabled = this.body.disabled = this.hair.disabled = busy;
    this.skin.setBusy(busy);
  }

  private selectFaction(faction: Faction): void {
    this.faction = faction;
    for (const [id, button] of this.factionButtons) button.setAttribute('aria-pressed', String(id === faction));
  }

  private selectModel(model: AvatarModel): void {
    const choices = BODY_TYPES.filter((body) => bodyAvailable(model, body));
    const body = choices.includes(this.appearance.body) ? this.appearance.body : choices[0];
    this.appearance = { ...this.appearance, model, body };
    this.appearance.hair = matchingHairstyle(model, body, this.appearance.hair);
    this.model.value = model;
    this.body.setOptions(choices.map(value => ({ value, label: BODY_TYPE_NAMES[value] })));
    this.body.value = body;
    this.updateHairChoices();
    this.updatePreview();
  }

  private updateHairChoices(): void {
    const names: Readonly<Record<string, string>> = AVATAR_HAIRSTYLES;
    const choices = availableHairstyles(this.appearance.model, this.appearance.body);
    this.hair.setOptions(choices.map(value => ({ value, label: names[value] ?? value })));
    this.hair.value = this.appearance.hair;
  }

  private updatePreview(): void {
    this.preview.show(this.name, { ...this.appearance }, this.assets, {});
  }
}
