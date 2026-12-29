import { firearmProblem, skillForClass, isRangerShot, isMageSpell, ITEMS, ITEM_IDS, SKILLS, SKILL_IDS, SKILL_DESCRIPTIONS, POTION_COOLDOWN_MS } from '@mmo/shared';
import type { FirearmState, Inventory, ItemId, SkillId, CharacterClass } from '@mmo/shared';
import { ACTION_DRAG_TYPE, ACTION_SLOT_COUNT, defaultBindings, readBinding, readBindings, swapBindings } from './actionBindings';
import type { ActionBinding } from './actionBindings';
import { itemIcon, uiIcon, uiText, updateText } from './ui';

// 只缩短格内显示，编辑器、悬停说明和无障碍名称沿用完整物品名。
const compactItems: Partial<Record<ItemId, string>> = {
  greater_potion: '强效治疗', greater_mana_potion: '强效法力', concentrated_potion: '浓缩治疗', carrot: '胡萝卜',
};

const keyFor = (i: number) => String((i + 1) % 10);
export function skillLabel(id: SkillId, pistol: boolean): string {
  return pistol ? SKILLS[id].name.replace('箭雨', '弹雨') : SKILLS[id].name;
}

export function skillDescription(id: SkillId, pistol: boolean): string {
  const description = SKILL_DESCRIPTIONS[id];
  if (!pistol || !isRangerShot(id)) return description;
  return description.replace('箭雨', '弹雨').replace('破空箭', '破空弹').replace('7 发箭', '7 发弹') +
    ' 每次施放消耗 1 发弹药。';
}

export const actionIcons = {
  whirlwind: 'whirlwind',
  shieldBash: 'shieldBash',
  holyGuard: 'holyGuard',
  holyShock: 'holyShock',
  pledge: 'pledge',
  bastion: 'bastion',
  manaFlow: 'manaFlow',
  starfall: 'starfall',
  frostStorm: 'frost-storm',
  powerShot: 'powerShot',
  mark: 'mark',
  backstep: 'backstep',
  multiShot: 'multiShot',
  volleyShot: 'volleyShot',
  flurry: 'flurry',
  piercingShot: 'piercingShot',
  arrowRain: 'arrowRain',
  rend: 'rend', blessing: 'blessing', haste: 'haste',
  attack: 'sword', chargedStrike: 'charged-strike', guard: 'guard', battleFury: 'battle-fury',
  battleShout: 'battleShout', warTaunt: 'warTaunt', charge: 'charge', block: 'block', counter: 'counter',
  dodge: 'dodge', armorBreak: 'armor-break', repel: 'repel', taunt: 'target', jump: 'jump',
  fireBolt: 'fire-bolt', frostBolt: 'frost-spell', arcaneShield: 'arcane-shield', arcaneBurst: 'arcane-burst',
} as const;
const bindingIcon = (binding: ActionBinding) => binding.kind === 'item' ? itemIcon(binding.id) : uiIcon(actionIcons[binding.id]);
export interface ActionAvailability {
  classId?: CharacterClass; mana?: number; maxMana?: number; spellReadyAt?: number; casting?: boolean;
  hp: number; maxHp: number; level: number; items: Inventory;
  /** 仅在已装备枪械时传入，切回弓后不能沿用空弹匣限制。 */
  firearm?: FirearmState;
  cooldowns: Partial<Record<SkillId, number>>; potionReadyAt: number;
  /** 当前状态可触发的联动技能：只在快捷栏上做发光提示，不改变可用性，也不要求固定连招顺序。 */
  comboNext?: SkillId;
}

export function unavailableSkill(id: SkillId, classId: CharacterClass, s: ActionAvailability, now: number): string {
  const skill = SKILLS[id];
  if (!skillForClass(classId, id)) return '当前职业不可使用';
  if ((s.mana ?? 0) < (skill.focusCost ?? 0)) return '专注不足';
  if (isMageSpell(id)) {
    if (s.casting) return '正在施法';
    if ((s.spellReadyAt ?? 0) > now) return '法术公共冷却中';
    if ((s.mana ?? 0) < (skill.manaCost ?? 0)) return '法力不足';
    if (id === 'manaFlow' && s.maxMana && s.mana === s.maxMana) return '法力已满';
  }
  if (s.level < skill.level) return `${skill.level} 级解锁`;
  if ((s.cooldowns[id] ?? 0) > now) return '冷却中';
  if ((s.items.battle_sigil ?? 0) < skill.cost) return '战技徽记不足';
  if (s.firearm && isRangerShot(id)) {
    const problem = firearmProblem(s.firearm);
    if (problem) return problem === 'reloading' ? '正在换弹' : '弹匣已空，请换弹';
  }
  return '';
}

/** 快捷栏只保存意图绑定，物品数量与冷却始终来自已确认的游戏状态。 */
export class ActionBar {
  readonly element = document.createElement('div');
  readonly edit = document.createElement('button');
  readonly editor = document.createElement('dialog');
  onActivate?: (binding: ActionBinding) => void;
  /** 鼠标悬停或触屏长按时预览技能范围；离开或松开时传 null。 */
  onPreviewSkill?: (skill: SkillId | null) => void;
  private pistol = false;
  private label(binding: ActionBinding): string {
    return binding.kind === 'skill' ? skillLabel(binding.id, this.pistol) : ITEMS[binding.id].name;
  }
  setPistol(pistol: boolean): void {
    if (this.pistol === pistol) return;
    this.pistol = pistol;
    this.render();
    if (this.editor.open) this.renderEditor();
  }
  private bindings = defaultBindings();
  private storageKey = '';
  private classId: CharacterClass = 'adventurer';
  /** 未收到天赋状态前不做已学校验，避免旧规则房间无法使用技能。 */
  private learned: Set<SkillId> | null = null;
  private dragFrom: number | undefined;
  private selected = 0;
  private pending: ActionBinding | undefined;
  private state: ActionAvailability = { hp: 0, maxHp: 1, level: 1, items: {}, cooldowns: {}, potionReadyAt: 0 };
  private readonly cells: { button: HTMLButtonElement; count: HTMLElement; seconds: HTMLElement }[] = [];

  constructor() {
    this.element.className = 'action-slots';
    this.element.setAttribute('aria-label', '技能与物品快捷栏');
    this.edit.type = 'button'; this.edit.className = 'hud-button action-edit';
    this.edit.append(uiIcon('settings'), uiText('hud-action-label', '快捷栏'));
    this.edit.title = '设置快捷栏：拖动换位，右键设置，数字键使用';
    this.edit.onclick = () => this.openEditor();
    this.editor.className = 'action-editor game-panel';
    this.editor.setAttribute('aria-label', '设置快捷栏');
    this.editor.addEventListener('close', () => { this.pending = undefined; });
    this.editor.addEventListener('click', e => { if (e.target === this.editor) this.editor.close(); });
    for (let i = 0; i < ACTION_SLOT_COUNT; i++) {
      const button = document.createElement('button'); button.type = 'button';
      button.className = 'hud-button action-slot'; button.dataset.slot = String(i);
      const count = uiText('hud-potion-count', ''), seconds = uiText('hud-skill-seconds', '');
      let lastPointerType = '';
      let touchPressedAt = 0;
      let suppressTouchClick = false;
      button.onclick = () => {
        if (suppressTouchClick) { suppressTouchClick = false; return; }
        if (!this.bindings[i]) this.openEditor(i); else this.activate(i);
      };
      button.oncontextmenu = e => {
        e.preventDefault();
        // 手机长按只预览范围，不弹快捷栏设置；设置统一从「快捷栏」按钮进入。
        if (lastPointerType !== 'mouse') return;
        this.openEditor(i);
      };
      button.addEventListener('pointerenter', ev => {
        if (ev.pointerType !== 'mouse') return;
        const binding = this.bindings[i];
        if (binding?.kind === 'skill') this.onPreviewSkill?.(binding.id);
      });
      button.addEventListener('pointerleave', () => this.onPreviewSkill?.(null));
      button.addEventListener('pointerdown', ev => {
        lastPointerType = ev.pointerType;
        if (ev.pointerType === 'mouse') return;
        suppressTouchClick = false;
        const binding = this.bindings[i];
        if (binding?.kind !== 'skill') return;
        touchPressedAt = performance.now();
        this.onPreviewSkill?.(binding.id);
      });
      const clearTouchPreview = (ev: PointerEvent) => {
        if (ev.pointerType === 'mouse') return;
        if (ev.type === 'pointerup' && touchPressedAt && performance.now() - touchPressedAt >= 450) suppressTouchClick = true;
        touchPressedAt = 0;
        this.onPreviewSkill?.(null);
      };
      button.addEventListener('pointerup', clearTouchPreview);
      button.addEventListener('pointercancel', clearTouchPreview);
      button.ondragstart = e => {
        const binding = this.bindings[i]; if (!binding || !e.dataTransfer) { e.preventDefault(); return; }
        this.dragFrom = i; e.dataTransfer.effectAllowed = 'copyMove';
        e.dataTransfer.setData(ACTION_DRAG_TYPE, JSON.stringify(binding));
      };
      button.ondragend = () => { this.dragFrom = undefined; };
      button.ondragover = e => { if (e.dataTransfer?.types.includes(ACTION_DRAG_TYPE)) { e.preventDefault(); button.classList.add('drop-target'); e.dataTransfer.dropEffect = this.dragFrom === undefined ? 'copy' : 'move'; } };
      button.ondragleave = () => button.classList.remove('drop-target');
      button.ondrop = e => {
        e.preventDefault(); e.stopPropagation();
        button.classList.remove('drop-target');
        let binding: ActionBinding | null = null;
        try { binding = readBinding(JSON.parse(e.dataTransfer?.getData(ACTION_DRAG_TYPE) ?? 'null')); } catch { /* 外部文本不能改变绑定。 */ }
        if (!binding || binding.kind === 'skill' && !skillForClass(this.classId, binding.id) || !this.allowed(binding)) return;
        if (this.dragFrom !== undefined) swapBindings(this.bindings, this.dragFrom, i);
        else this.bindings[i] = binding;
        this.dragFrom = undefined; this.save(); this.render();
      };
      this.cells.push({ button, count, seconds }); this.element.append(button);
    }
    this.render();
  }

  private allowed(binding: ActionBinding): boolean {
    if (binding.kind !== 'skill') return true;
    if (!skillForClass(this.classId, binding.id)) return false;
    return this.learned === null || this.learned.has(binding.id);
  }

  /** 服务器确认天赋状态后，自动清掉存档里尚未学习的职业技能绑定。 */
  setLearnedSkills(learned: readonly SkillId[]): void {
    this.learned = new Set(learned);
    let changed = false;
    const next = this.bindings.map(binding => {
      if (binding?.kind === 'skill' && !this.allowed(binding)) { changed = true; return null; }
      return binding;
    });
    if (changed) { this.bindings = next; this.save(); }
    this.render();
    if (this.editor.open) this.renderEditor();
  }

  hasLearned(id: SkillId): boolean {
    return this.learned === null || this.learned.has(id);
  }

  setCharacter(name: string, classId: CharacterClass = 'adventurer'): void {
    const key = `renrenmmo:actionbar:v2:${classId}:${name.normalize('NFKC').toLowerCase()}`;
    if (this.storageKey === key && this.classId === classId) return;
    this.classId = classId;
    this.storageKey = key;
    const valid = (binding: ActionBinding | null) => binding?.kind === 'skill' && !this.allowed(binding) ? null : binding;
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
      const loaded = readBindings(saved, classId);
      this.bindings = loaded.map(valid);
      // 旧版本默认栏里的职业技能默认尚未学习，清掉后保留其余用品与翻滚跳跃。
      if (this.bindings.some((binding, index) => binding !== loaded[index])) this.save();
    }
    catch { this.bindings = defaultBindings(classId); }
    this.render();
  }
  private save(): void {
    if (!this.storageKey) return;
    try { localStorage.setItem(this.storageKey, JSON.stringify(this.bindings)); } catch { /* 隐私模式仍保留本次会话的设置。 */ }
  }
  private render(): void {
    this.cells.forEach(({ button, count, seconds }, i) => {
      const binding = this.bindings[i];
      const label = binding?.kind === 'item' ? compactItems[binding.id] ?? ITEMS[binding.id].name
        : binding ? this.label(binding) : '设置';
      button.draggable = !!binding;
      button.replaceChildren(binding ? bindingIcon(binding) : uiText('empty-slot', '+'),
        uiText('hud-key', keyFor(i)), count, seconds, uiText('hud-action-label', label));
      button.setAttribute('aria-keyshortcuts', keyFor(i));
    });
    this.update(this.state, performance.now());
  }
  activate(index: number): void {
    if (this.editor.open) return;
    const binding = this.bindings[index];
    if (binding && !this.unavailable(binding, performance.now())) this.onActivate?.(binding);
  }
  itemAt(index: number): ItemId | null {
    const binding = this.bindings[index];
    return binding?.kind === 'item' ? binding.id : null;
  }
  private unavailable(binding: ActionBinding, now: number): string {
    const s = this.state;
    if (s.hp <= 0) return '倒地时不能使用';
    if (binding.kind === 'skill') {
      if (this.learned !== null && !this.learned.has(binding.id)) return '尚未学习该技能，请先在天赋页学习';
      return unavailableSkill(binding.id, this.classId, s, now);
    } else {
      if (ITEMS[binding.id].manaRestore && (this.classId !== 'mage' || (s.mana ?? 0) >= (s.maxMana ?? 0))) return this.classId !== 'mage' ? '仅法师使用' : '法力已满';
      if (!(s.items[binding.id] ?? 0)) return '背包中已用完';
      if ((ITEMS[binding.id].heal || ITEMS[binding.id].useEffect === 'rations') && s.hp >= s.maxHp) return '生命已满';
      if (s.potionReadyAt > now) return '恢复用品冷却中';
    }
    return '';
  }
  update(state: ActionAvailability, now: number): void {
    this.state = state;
    this.cells.forEach(({ button, count, seconds }, i) => {
      const binding = this.bindings[i];
      const reason = binding ? this.unavailable(binding, now) : '';
      const until = !binding ? 0 : binding.kind === 'skill' ? Math.max(state.cooldowns[binding.id] ?? 0, isMageSpell(binding.id) ? state.spellReadyAt ?? 0 : 0) : state.potionReadyAt;
      const left = Math.max(0, until - now);
      const duration = binding?.kind === 'skill' ? SKILLS[binding.id].cooldownMs : POTION_COOLDOWN_MS;
      button.classList.toggle('unavailable', !!reason); button.classList.toggle('cooling', left > 0);
      button.classList.toggle('combo-next', binding?.kind === 'skill' && state.comboNext === binding.id);
      button.style.setProperty('--cooldown', `${Math.min(100, left / duration * 100)}%`);
      const quantity = binding?.kind === 'item' ? String(state.items[binding.id] ?? 0) : '';
      const countdown = left ? String(Math.ceil(left / 1000)) : '';
      updateText(count, quantity);
      updateText(seconds, countdown);
      const description = binding?.kind === 'skill' ? skillDescription(binding.id, this.pistol) + (SKILLS[binding.id].focusCost ? ` 消耗 ${SKILLS[binding.id].focusCost} 专注。` : '') + (SKILLS[binding.id].manaCost ? ` 消耗 ${SKILLS[binding.id].manaCost} 法力。` : '') + ` ${SKILLS[binding.id].level} 级解锁，冷却 ${SKILLS[binding.id].cooldownMs / 1000} 秒。${SKILLS[binding.id].cost ? `消耗 ${SKILLS[binding.id].cost} 战技徽记。` : '不消耗物品。'}` : binding?.kind === 'item' ? ITEMS[binding.id].description ?? (binding.id === 'bandage' ? '脱战站定后使用。' : '') : '';
      const title = binding ? `${keyFor(i)} · ${this.label(binding)} ${description} ${reason}` : `${keyFor(i)} · 空快捷格，点击设置`;
      if (button.title !== title) { button.title = title; button.setAttribute('aria-label', title); }
      if (button.getAttribute('aria-disabled') !== String(!!reason)) button.setAttribute('aria-disabled', String(!!reason));
    });
  }
  assignItem(id: ActionBinding & { kind: 'item' }): void { this.pending = id; this.openEditor(0, true); }
  assignSkill(id: SkillId): void {
    if (!this.allowed({ kind: 'skill', id })) return;
    this.pending = { kind: 'skill', id }; this.openEditor(0, true);
  }
  private openEditor(index = 0, keepPending = false): void {
    this.onPreviewSkill?.(null);
    if (!keepPending) this.pending = undefined;
    this.selected = index; this.renderEditor();
    if (!this.editor.open) this.editor.showModal();
  }
  private renderEditor(): void {
    const body = document.createElement('div'); body.className = 'action-editor-body';
    const title = uiText('panel-title', this.pending ? `将${this.label(this.pending)}放到哪个快捷格？` : '设置快捷栏');
    const close = document.createElement('button'); close.type = 'button'; close.textContent = '完成'; close.onclick = () => this.editor.close();
    const header = document.createElement('div'); header.className = 'action-editor-header'; header.append(title, close);
    const slots = document.createElement('div'); slots.className = 'action-editor-slots';
    this.bindings.forEach((binding, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'action-editor-slot';
      b.append(binding ? bindingIcon(binding) : uiText('action-editor-empty-icon', '+'),
        uiText('action-editor-slot-label', `${keyFor(i)} · ${binding ? this.label(binding) : '空'}`));
      b.setAttribute('aria-pressed', String(i === this.selected));
      b.onclick = () => {
        if (this.pending) { this.bindings[i] = this.pending; this.save(); this.render(); this.editor.close(); }
        else { this.selected = i; this.renderEditor(); }
      }; slots.append(b);
    });
    const choices = document.createElement('div'); choices.className = 'action-editor-choices';
    if (!this.pending) {
      const options: (ActionBinding | null)[] = [...SKILL_IDS.filter(id => skillForClass(this.classId, id) && (this.learned === null || this.learned.has(id))).map(id => ({ kind: 'skill' as const, id })),
        ...ITEM_IDS.filter(id => ITEMS[id].usable && (this.classId === 'mage' || !ITEMS[id].manaRestore)).map(id => ({ kind: 'item' as const, id })), null];
      for (const option of options) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'action-editor-choice';
        const text = uiText('action-editor-choice-text', '');
        text.append(uiText('action-editor-choice-name', option ? this.label(option) : '清空此格'));
        if (option?.kind === 'skill') text.append(uiText('action-choice-level', `${SKILLS[option.id].level} 级 · ${SKILLS[option.id].cooldownMs / 1000} 秒冷却`));
        b.append(option ? bindingIcon(option) : uiText('action-editor-empty-icon', '×'), text);
        b.onclick = () => { this.bindings[this.selected] = option; this.save(); this.render(); this.renderEditor(); };
        choices.append(b);
      }
    }
    const current = this.bindings[this.selected];
    const description = current?.kind === 'skill' ? `${this.label(current)}：${SKILLS[current.id].manaCost ? `消耗 ${SKILLS[current.id].manaCost} 法力。` : ''}${skillDescription(current.id, this.pistol)}${SKILLS[current.id].focusCost ? ` 消耗 ${SKILLS[current.id].focusCost} 专注。` : ''} ${SKILLS[current.id].cost ? `消耗 ${SKILLS[current.id].cost} 战技徽记。` : '不消耗物品。'}`
      : current ? `${ITEMS[current.id].name}：${ITEMS[current.id].heal ? `恢复 ${ITEMS[current.id].heal} 生命。` : ITEMS[current.id].description ?? ''}${current.id === 'bandage' ? '需要脱战并站定。' : ''}用完后保留快捷格，补充物品即可继续使用。` : '空快捷格，选择下方的技能或补给用品。';
    const help = this.learned !== null && !SKILL_IDS.some(id => skillForClass(this.classId, id) && id !== 'dodge' && id !== 'jump' && this.learned!.has(id))
      ? '尚未学习职业技能：请打开背包的「天赋」页学习主动技能，学会后即可拖动或点击绑定。'
      : '选中快捷格，再选择已学习的技能或补给用品。当前设置第 ' + (this.selected + 1) + ' 格。电脑可直接拖动换位。';
    body.append(header, uiText('action-editor-help', this.pending ? '只添加使用入口，物品仍在背包中。' : help), slots);
    if (!this.pending) body.append(uiText('action-binding-description', description));
    body.append(choices);
    if (!this.pending) body.append(uiText('action-editor-help', '天赋被动与成长路线请在背包「天赋」页查看。'));
    this.editor.replaceChildren(body);
  }
}

