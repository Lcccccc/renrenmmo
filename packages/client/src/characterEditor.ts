import { CharacterPreview } from './characterPreview';
import {
  AVATAR_HAIRSTYLES, BODY_TYPES, BODY_TYPE_NAMES, bodyAvailable, defaultAppearance,
  FACTIONS, FACTION_NAMES, VILLAGE_NAMES,
} from '@mmo/shared';
import type { Appearance, BodyType, Faction } from '@mmo/shared';
import type { CharacterAssets } from './entities';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function labeled(text: string, select: HTMLSelectElement): HTMLElement {
  const label = element('label', 'auth-field');
  const caption = element('span');
  caption.textContent = text;
  select.setAttribute('aria-label', text);
  label.append(caption, select);
  return label;
}

/** 选角和游戏共用同一个模型缓存，预览只绘制当前选择。 */
export class CharacterEditor {
  private readonly factionButtons = new Map<Faction, HTMLButtonElement>();
  private readonly body = element('select');
  private readonly hair = element('select');
  private readonly preview = new CharacterPreview();
  private appearance = defaultAppearance('male');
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
      const title = element('strong');
      title.textContent = FACTION_NAMES[faction];
      const village = element('span');
      village.textContent = VILLAGE_NAMES[faction];
      button.append(title, village);
      button.addEventListener('click', () => this.selectFaction(faction));
      this.factionButtons.set(faction, button);
      factions.append(button);
    }
    for (const [id, label] of Object.entries(AVATAR_HAIRSTYLES)) this.hair.add(new Option(label, id));
    this.body.addEventListener('change', () => {
      const value = BODY_TYPES.find((type) => type === this.body.value);
      if (value) this.updateChoice(value, this.hair.value);
    });
    this.hair.addEventListener('change', () => this.updateChoice(this.appearance.body, this.hair.value));

    const options = element('div', 'avatar-options');
    const fields = element('div', 'avatar-fields');
    const note = element('p', 'avatar-note');
    note.textContent = '确认后，阵营、体型与发型将随角色保存。';
    fields.append(factions, labeled('体型', this.body), labeled('发型', this.hair), note);
    options.append(this.preview.surface, fields);
    this.root.append(heading, options);
  }

  get selection(): Appearance {
    return { ...this.appearance };
  }

  open(name: string): void {
    this.name = name;
    this.root.hidden = false;
    this.selectFaction(this.appearance.faction);
  }

  close(): void {
    this.root.hidden = true;
    this.preview.hide();
  }

  setBusy(busy: boolean): void {
    for (const button of this.factionButtons.values()) button.disabled = busy;
    this.body.disabled = this.hair.disabled = busy;
  }

  private selectFaction(faction: Faction): void {
    if (this.appearance.faction !== faction) this.appearance = defaultAppearance(faction);
    const choices = BODY_TYPES.filter((body) => bodyAvailable(faction, body));
    this.body.replaceChildren(...choices.map((body) => new Option(BODY_TYPE_NAMES[body], body)));
    for (const [id, button] of this.factionButtons) button.setAttribute('aria-pressed', String(id === faction));
    this.updateChoice(this.appearance.body, this.appearance.hair);
  }

  private updateChoice(body: BodyType, hair: string): void {
    const appearance = { ...this.appearance, body, hair };
    this.appearance = appearance;
    this.body.value = body;
    this.hair.value = hair;
    this.preview.show(this.name, appearance, this.assets, {});
  }
}
