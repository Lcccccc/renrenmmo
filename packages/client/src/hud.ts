import {
  attackDamage, bagTotals, FACTION_NAMES, GAME_VERSION, ITEM_IDS, ITEMS, levelDamage, PLAYER_MAX_HP,
  POTION_COOLDOWN_MS, SKILLS, totalXpForLevel, xpForNextLevel, PISTOL_MAGAZINE_SIZE, PISTOL_RELOAD_MS,
} from '@mmo/shared';
import type {
  AvatarModel, Bag, CharacterProfile, Equipment, EquipSlot, Faction, FirearmState, GameMap, ItemId, MonsterKind, SkillId, SkillState,
} from '@mmo/shared';
import type { CharacterAssets } from './entities';
import type { ItemAssets } from './drops';
import { BagPanel } from './bag';
import { ChatPanel } from './chatPanel';
import { TargetMenu } from './targetMenu';
import type { CameraRig } from './camera';
import type { GameMenu } from './gameMenu';
import { setPortraitImage } from './portraits';
import type { GameSettings } from './settings';
import { ItemTooltip } from './itemTooltip';
import { Minimap } from './minimap';
import type { QuestMarker } from './minimap';
import { QuestTrackerLayout } from './questLayout';
import type { DiscardRequest, DiscardReceipt, DiscardErrorReason } from '@mmo/shared';
import { ShopPanel } from './shop';
import { factionCrest, itemIcon, uiIcon, uiText } from './ui';

export interface HudData {
  rtt: number;
  /** 视野内的玩家数（包括自己）和怪物数。 */
  players: number;
  monsters: number;
  x: number;
  z: number;
  yaw: number;
  /** 本地预测被服务端纠正的次数。 */
  corrections: number;
}

const UPDATE_MS = 500;

export type TargetIdentity = { kind: 'monster'; monsterKind?: MonsterKind }
  | { kind: 'player'; portrait: AvatarModel; faction?: Faction; hostile: boolean };

/** 自己和当前目标共用血条结构，生命值由快照决定。 */
class UnitFrame {
  readonly element = document.createElement('section');
  readonly portrait = document.createElement('div');
  readonly name = uiText('unit-name', '');
  readonly details = document.createElement('div');
  private readonly bar = document.createElement('div');
  private readonly fill = document.createElement('span');
  private readonly value = uiText('unit-health-value', '');
  private hp = -1;
  private maxHp = -1;

  constructor(kind: 'player' | 'target', label: string) {
    this.element.className = `unit-frame unit-${kind}`;
    this.element.setAttribute('aria-label', label);
    this.portrait.className = 'unit-portrait';
    this.portrait.setAttribute('aria-hidden', 'true');
    this.details.className = 'unit-details';
    this.bar.className = 'unit-health';
    this.bar.setAttribute('role', 'meter');
    this.bar.setAttribute('aria-label', '生命值');
    this.bar.setAttribute('aria-valuemin', '0');
    this.fill.className = 'unit-health-fill';
    this.bar.append(this.fill, this.value);
    this.details.append(this.name, this.bar);
    this.element.append(this.portrait, this.details);
  }

  setHp(hp: number, maxHp: number): void {
    if (hp === this.hp && maxHp === this.maxHp) return;
    this.hp = hp;
    this.maxHp = maxHp;
    const ratio = maxHp > 0 ? Math.min(1, Math.max(0, hp / maxHp)) : 0;
    this.fill.style.width = `${Math.round(ratio * 100)}%`;
    this.value.textContent = `${hp} / ${maxHp}`;
    this.bar.setAttribute('aria-valuenow', String(Math.min(maxHp, Math.max(0, hp))));
    this.bar.setAttribute('aria-valuemax', String(maxHp));
    this.element.classList.toggle('critical', ratio <= 0.25);
  }
}

/** 状态框、动作栏、小地图和窗口。所有操作同时提供屏幕按钮，输入仍由 Game 处理。 */
export class Hud {
  readonly chat = new ChatPanel();
  readonly quest = document.createElement('section');
  onUsePotion: ((item?: ItemId, index?: number) => void) | null = null;
  onSkill: ((skill: SkillId) => void) | null = null;
  onReload: (() => void) | null = null;
  onEquip: ((item: ItemId, index: number) => void) | null = null;
  onSort: (() => void) | null = null;
  onSwap: ((from: number, to: number) => void) | null = null;
  onDiscard: ((request: DiscardRequest) => boolean) | null = null;
  onUnequip: ((slot: EquipSlot, item: ItemId) => void) | null = null;
  onBuy: ((item: ItemId, count: number) => void) | null = null;
  onSell: ((item: ItemId, count: number, index?: number) => void) | null = null;
  onToggleSound: (() => void) | null = null;
  onPanelSound: (() => void) | null = null;
  onPanelVisibility: ((open: boolean) => void) | null = null;
  onEditAppearance: (() => void) | null = null;
  onBeforePanelOpen: (() => void) | null = null;
  private readonly player = new UnitFrame('player', '角色状态');
  private readonly target = new UnitFrame('target', '当前目标');
  private readonly targetMenu: TargetMenu;
  private selfName = '';
  private readonly targetFaction = uiText('target-faction', '');
  private readonly targetAutoAttack = uiText('target-auto-attack', '自动攻击 · 点地面取消');
  private readonly minimap = new Minimap();
  readonly itemTooltip = new ItemTooltip();
  private readonly bag = new BagPanel(this.itemTooltip);
  private readonly shop = new ShopPanel(this.itemTooltip);
  private readonly statusValues = [
    uiText('stat-value', '—'),
    uiText('stat-value', '—'),
    uiText('stat-value', '—'),
    uiText('stat-value', '—'),
    uiText('stat-value', '—'),
    uiText('stat-value', GAME_VERSION),
  ];
  private readonly gold = uiText('hud-gold-count', '0');
  private readonly weaponIcon = document.createElement('span');
  private readonly weaponName = uiText('hud-weapon-name', '');
  private readonly weaponPower = uiText('hud-weapon-power', '');
  private readonly potionButton = document.createElement('button');
  private readonly firearmPanel = document.createElement('div');
  private readonly ammo = uiText('hud-ammo', '');
  private readonly reloadHint = uiText('hud-reload-hint', '');
  private readonly reloadFill = document.createElement('span');
  private readonly reloadButton = document.createElement('button');
  private readonly skillButtons = new Map<SkillId, HTMLButtonElement>();
  private readonly skillSeconds = new Map<SkillId, HTMLElement>();
  private readonly xpFill = document.createElement('span');
  private readonly xpText = uiText('unit-xp-value', 'Lv.1');
  private readonly potionCount = uiText('hud-potion-count', '0');
  private readonly potionSeconds = uiText('hud-potion-seconds', '');
  private readonly bagButton = document.createElement('button');
  private readonly menuButton = document.createElement('button');
  private readonly status = document.createElement('div');
  private readonly soundButton = document.createElement('button');
  private readonly soundLabel = uiText('hud-action-label', '');
  private readonly bannerText = uiText('banner-text', '');
  private readonly boss = document.createElement('section');
  private readonly bossText = uiText('boss-status-text', '');
  private frames = 0;
  private lastUpdate = 0;
  private currentHp = 0;
  private maxHp = PLAYER_MAX_HP;
  private potions = 0;
  private goldCount = 0;
  private sigils = 0;
  private level = 1;
  private currentWeapon: ItemId | null = null;
  private skillCooldowns: Partial<Record<SkillId, number>> = {};
  private hasIdleWeapon = false;
  private potionReadyAt = 0;
  private cooldownShown = -1;
  private externalPanel = false;

  constructor(
    private readonly el: HTMLElement,
    private readonly banner: HTMLElement,
    private readonly menu: GameMenu,
  ) {
    this.targetMenu = new TargetMenu(this.target.portrait,
      name => !this.el.hidden && !this.panelOpen && this.chat.canWhisper(name),
      (name, mode) => { this.chat.openWhisper(name, mode); });
    const gold = document.createElement('div');
    gold.className = 'hud-gold';
    gold.setAttribute('aria-label', ITEMS.gold.name);
    gold.append(itemIcon('gold'), this.gold);
    this.itemTooltip.bind(gold, () => ({ item: 'gold', count: this.goldCount }));
    this.player.details.append(gold);
    const xp = document.createElement('div');
    xp.className = 'unit-xp';
    this.xpFill.className = 'unit-xp-fill';
    xp.append(this.xpFill, this.xpText);
    this.player.details.append(xp);
    this.target.portrait.dataset.portrait = 'monster';
    this.targetAutoAttack.hidden = true;
    this.target.details.append(this.targetFaction, this.targetAutoAttack);
    this.target.element.hidden = true;
    const frames = document.createElement('div');
    frames.className = 'hud-units';
    frames.append(this.player.element, this.target.element);
    this.boss.className = 'boss-status';
    this.boss.hidden = true;
    this.boss.append(uiText('boss-status-name', '世界首领 · 远古巨龙'), this.bossText);

    const dock = document.createElement('div');
    dock.className = 'hud-dock';
    const weapon = document.createElement('div');
    weapon.className = 'hud-weapon';
    this.weaponIcon.className = 'hud-weapon-icon';
    const weaponInfo = document.createElement('div');
    weaponInfo.className = 'hud-weapon-info';
    weaponInfo.append(this.weaponName, this.weaponPower);
    weapon.append(this.weaponIcon, weaponInfo);
    this.itemTooltip.bind(weapon, () => this.currentWeapon
      ? { item: this.currentWeapon, equipped: true }
      : null);

    const actions = document.createElement('div');
    actions.className = 'hud-actions';
    actions.setAttribute('role', 'group');
    actions.setAttribute('aria-label', '快捷操作');

    this.potionButton.type = 'button';
    this.potionButton.className = 'hud-button hud-potion';
    this.potionButton.setAttribute('aria-label', '喝一瓶治疗药水（4 键）');
    this.potionButton.setAttribute('aria-keyshortcuts', '4');
    this.potionButton.append(
      itemIcon('potion'),
      this.potionSeconds,
      this.potionCount,
      keyHint('4'),
      uiText('hud-action-label', '药水'),
    );
    this.itemTooltip.bind(this.potionButton, () => ({ item: 'potion', count: this.potions }));
    this.potionButton.addEventListener('click', () => this.onUsePotion?.());

    const skillGlyphs: Record<SkillId, string> = { chargedStrike: '⚔', guard: '◆', battleFury: '✦' };
    (Object.keys(SKILLS) as SkillId[]).forEach((skill, index) => {
      const definition = SKILLS[skill];
      const button = document.createElement('button');
      const seconds = uiText('hud-skill-seconds', '');
      button.type = 'button';
      button.className = `hud-button hud-skill skill-${skill}`;
      button.title = `${definition.name}（${index + 1} 键）· 消耗 ${definition.cost} 战斗徽记`;
      button.setAttribute('aria-keyshortcuts', String(index + 1));
      button.append(uiText('hud-skill-glyph', skillGlyphs[skill]), seconds, keyHint(String(index + 1)),
        uiText('hud-action-label', definition.name));
      button.onclick = () => this.onSkill?.(skill);
      this.skillButtons.set(skill, button);
      this.skillSeconds.set(skill, seconds);
      actions.append(button);
    });

    this.bagButton.type = 'button';
    this.bagButton.className = 'hud-button hud-bag';
    this.bagButton.title = '打开或关上背包（B 键）';
    this.bagButton.setAttribute('aria-controls', 'bag-panel');
    this.bagButton.setAttribute('aria-keyshortcuts', 'B');
    this.bagButton.append(uiIcon('bag'), keyHint('B'), uiText('hud-action-label', '背包'));
    this.bagButton.addEventListener('click', () => this.toggleBag());

    this.menuButton.type = 'button';
    this.menuButton.className = 'hud-button hud-menu';
    this.menuButton.title = '打开游戏菜单';
    this.menuButton.setAttribute('aria-haspopup', 'dialog');
    this.menuButton.setAttribute('aria-controls', this.menu.element.id);
    this.menuButton.append(uiIcon('settings'), uiText('hud-action-label', '菜单'));
    this.menuButton.onclick = () => this.openMenu();
    this.menu.onClose = () => this.closeMenu();
    this.menu.onEditAppearance = () => this.onEditAppearance?.();

    this.soundButton.type = 'button';
    this.soundButton.className = 'hud-button hud-sound';
    this.soundButton.setAttribute('aria-keyshortcuts', 'M');
    this.soundButton.append(
      uiIcon('sound', 'sound-on-icon'),
      uiIcon('mute', 'sound-off-icon'),
      keyHint('M'),
      this.soundLabel,
    );
    this.soundButton.addEventListener('click', () => this.toggleSound());
    this.setSoundOn(true);
    actions.append(this.potionButton, this.bagButton, this.menuButton, this.soundButton);
    dock.append(weapon, actions);
    this.firearmPanel.className = 'hud-firearm';
    this.firearmPanel.hidden = true;
    const ammunition = document.createElement('div');
    ammunition.className = 'hud-ammunition';
    const progress = document.createElement('div');
    progress.className = 'hud-reload-progress';
    progress.append(this.reloadFill);
    ammunition.append(this.ammo, this.reloadHint, progress);
    this.reloadButton.type = 'button';
    this.reloadButton.className = 'hud-reload-button';
    this.reloadButton.setAttribute('aria-keyshortcuts', 'R');
    this.reloadButton.append(uiText('hud-reload-label', '换弹'), keyHint('R'));
    this.reloadButton.onclick = () => this.onReload?.();
    this.firearmPanel.append(ammunition, this.reloadButton);
    dock.append(this.firearmPanel);

    const status = this.status;
    status.className = 'hud-status';
    const statLabels = ['延迟', '视野', '坐标', '纠正', 'FPS', '版本'];
    for (const [index, label] of statLabels.entries()) {
      const stat = document.createElement('span');
      stat.className = 'hud-stat';
      stat.append(uiText('stat-label', label), this.statusValues[index]);
      status.append(stat);
    }

    this.bag.onUse = (item, index) => this.onUsePotion?.(item, index);
    this.bag.onEquip = (item, index) => this.onEquip?.(item, index);
    this.bag.onUnequip = (slot, item) => this.onUnequip?.(slot, item);
    this.bag.onSell = (item, index) => this.onSell?.(item, 1, index);
    this.bag.onSwap = (from, to) => this.onSwap?.(from, to);
    this.bag.onDiscard = request => this.onDiscard?.(request) ?? false;
    this.bag.onSort = () => this.onSort?.();
    this.bag.onClose = () => this.closeBag();
    this.shop.onBuy = (item, count) => this.onBuy?.(item, count);
    this.shop.onSell = (item, count) => this.onSell?.(item, count);
    this.shop.onClose = () => this.closeShop();

    const panelLayer = document.createElement('div');
    panelLayer.className = 'hud-panel-layer';
    const panels = document.createElement('div');
    panels.className = 'hud-panels';
    panels.append(this.shop.element, this.bag.element);
    panelLayer.append(panels);

    this.banner.setAttribute('role', 'status');
    this.banner.append(uiIcon('skull'), this.bannerText);
    this.quest.className = 'quest-tracker';
    this.quest.setAttribute('aria-label', '冒险日志');
    this.quest.hidden = true;
    const bottom = document.createElement('div');
    bottom.className = 'hud-bottom';
    bottom.append(this.chat.element, status, dock);
    el.replaceChildren(frames, this.boss, this.minimap.element, this.quest, panelLayer, bottom);
    new QuestTrackerLayout(el, this.quest);
    this.setPlayer('冒险者', 'male');
    this.setHp(0, PLAYER_MAX_HP);
    this.setInventory({ gold: 0, slots: [] }, {});
  }

  /** 窗口开着时由 HUD 拦住点偏的触摸，避免角色跑开。 */
  private syncPanels(): void {
    const open = this.panelOpen;
    if (open) this.targetMenu.close();
    this.bag.setTrading(this.shop.open);
    this.chat.setHudVisible(!open && !this.el.hidden);
    this.el.classList.toggle('panel-open', open);
    this.menuButton.classList.toggle('open', this.menuOpen);
    this.menuButton.setAttribute('aria-expanded', String(this.menuOpen));
    this.bagButton.classList.toggle('open', this.bag.open);
    this.bagButton.classList.toggle('notice', this.hasIdleWeapon && !this.bag.open);
    this.bagButton.setAttribute('aria-expanded', String(this.bag.open));
    this.onPanelVisibility?.(open);
  }

  get panelOpen(): boolean {
    return this.bag.open || this.shop.open || this.menuOpen || this.externalPanel;
  }

  /** 由独立 dialog（例如修改造型）接入统一的输入拦截。 */
  setExternalPanel(open: boolean): void {
    if (this.externalPanel === open) return;
    this.externalPanel = open;
    this.syncPanels();
  }

  setCamera(camera: CameraRig | null): void {
    this.menu.camera = camera;
  }

  show(): void {
    this.el.hidden = false;
    this.chat.setHudVisible(!this.panelOpen);
  }

  hide(): void {
    this.targetMenu.close();
    this.itemTooltip.hide();
    this.el.hidden = true;
    this.chat.setHudVisible(false);
  }

  setMap(map: GameMap): void {
    this.minimap.setMap(map);
  }

  setQuestMarkers(markers: readonly QuestMarker[]): void {
    this.minimap.setQuestMarkers(markers);
  }

  setPlayer(name: string, portrait: AvatarModel): void {
    this.selfName = name;
    this.player.name.textContent = name;
    this.player.portrait.dataset.portrait = portrait;
  }

  setPlayerPortrait(image: string | null): void {
    setPortraitImage(this.player.portrait, image);
    this.menu.setPortrait(image);
  }

  setTargetPortrait(image: string | null): void {
    setPortraitImage(this.target.portrait, image);
  }

  setHp(hp: number, maxHp: number): void {
    this.currentHp = hp;
    this.maxHp = maxHp;
    this.player.setHp(hp, maxHp);
  }

  setProgression(level: number, xp: number): void {
    this.level = level;
    this.itemTooltip.setLevel(level);
    const base = totalXpForLevel(level);
    const needed = xpForNextLevel(level);
    const current = Math.max(0, xp - base);
    this.xpFill.style.width = `${needed ? Math.min(100, Math.round(current / needed * 100)) : 100}%`;
    this.xpText.textContent = needed ? `Lv.${level} · ${current}/${needed}` : `Lv.${level} · 满级`;
    this.weaponPower.textContent = `攻击力 ${levelDamage(attackDamage(this.equipmentWeapon()), level)}`;
    this.updateCooldown(performance.now());
  }

  setSkillState(state: SkillState): void {
    this.skillCooldowns = { ...state.cooldowns };
    this.updateCooldown(performance.now());
  }

  showTarget(name: string, hp: number, maxHp: number, identity: TargetIdentity, automatic = false): void {
    const player = identity.kind === 'player' ? identity : undefined;
    this.targetMenu.setTarget(player && name !== this.selfName ? name : null);
    this.target.name.textContent = name;
    this.target.portrait.dataset.portrait = player?.portrait ?? 'monster';
    if (identity.kind === 'monster' && identity.monsterKind) this.target.portrait.dataset.monsterKind = identity.monsterKind;
    else delete this.target.portrait.dataset.monsterKind;
    this.target.element.classList.toggle('pvp-target', player?.hostile === true);
    this.target.element.classList.toggle('friendly', player?.hostile === false);
    this.targetFaction.hidden = !player?.faction;
    this.targetAutoAttack.hidden = !automatic;
    if (player?.faction) this.targetFaction.replaceChildren(factionCrest(player.faction),
      `${player.hostile ? '敌对' : '友方'} · ${FACTION_NAMES[player.faction]}`);
    this.setTargetHp(hp, maxHp);
    this.target.element.hidden = false;
  }

  setTargetHp(hp: number, maxHp: number): void {
    this.target.setHp(hp, maxHp);
  }

  hideTarget(): void {
    this.targetMenu.setTarget(null);
    this.target.element.hidden = true;
    this.targetAutoAttack.hidden = true;
    this.setTargetPortrait(null);
    delete this.target.portrait.dataset.monsterKind;
  }

  setCharacter(name: string, profile: CharacterProfile, assets: CharacterAssets, items: ItemAssets): void {
    this.bag.setCharacter(name, profile, assets, items);
    this.menu.setCharacter(name, profile);
  }

  setAppearanceAvailability(available: boolean, note: string): void {
    this.menu.setAppearanceAvailability(available, note);
  }

  discardError(requestId: string, reason: DiscardErrorReason): void { this.bag.discardError(requestId, reason); }

  resetDiscard(): void { this.bag.resetDiscard(); }

  setInventory(bag: Bag, gear: Equipment, discarded?: DiscardReceipt): void {
    const items = bagTotals(bag), weapon = gear.mainHand ?? null;
    this.currentWeapon = weapon;
    this.goldCount = items.gold ?? 0;
    this.gold.textContent = String(this.goldCount);
    this.potions = items.potion ?? 0;
    this.sigils = items.battle_sigil ?? 0;
    this.potionCount.textContent = String(this.potions);
    this.potionButton.classList.toggle('empty', this.potions === 0);
    this.potionButton.setAttribute('aria-label', `使用治疗药水，剩余 ${this.potions} 瓶`);
    this.weaponIcon.replaceChildren(weapon ? itemIcon(weapon) : uiIcon('fist'));
    this.weaponName.textContent = weapon ? ITEMS[weapon].name : '空手';
    this.weaponPower.textContent = `攻击力 ${levelDamage(attackDamage(weapon), this.level)}`;
    this.itemTooltip.setEquipment(gear);
    this.bag.setInventory(bag, gear, discarded);
    this.shop.setInventory(items, bag.slots);
    // 背包里有武器但还没装备时，给背包槽一个小金色标记。
    this.hasIdleWeapon = weapon === null && ITEM_IDS.some((id) => ITEMS[id].weapon && (items[id] ?? 0) > 0);
    this.syncPanels();
    this.updateCooldown(performance.now());
  }

  toggleBag(): void {
    if (this.menuOpen) return;
    if (this.bag.open) {
      this.closeBag();
      return;
    }
    this.onBeforePanelOpen?.();
    this.bag.show();
    this.syncPanels();
    this.bag.element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.onPanelSound?.();
  }

  openForgeBag(item: ItemId, onReturn: () => void): void {
    this.closePanels();
    this.bag.setForgeReturn(onReturn);
    this.bag.showForgeEquipment(item);
    this.syncPanels();
    this.onPanelSound?.();
  }

  clearForgeReturn(): void {
    this.bag.setForgeReturn(null);
  }

  closeBag(): void {
    if (!this.bag.open) return;
    const hadFocus = this.bag.element.contains(document.activeElement);
    this.bag.hide();
    this.syncPanels();
    if (hadFocus) this.bagButton.focus({ preventScroll: true });
    this.onPanelSound?.();
  }

  get shopOpen(): boolean {
    return this.shop.open;
  }

  openShop(): void {
    if (this.shop.open || this.menuOpen) return;
    this.onBeforePanelOpen?.();
    this.shop.show();
    this.syncPanels();
    this.shop.element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.onPanelSound?.();
  }

  closeShop(): void {
    if (!this.shop.open) return;
    this.shop.hide();
    this.syncPanels();
    this.onPanelSound?.();
  }

  get menuOpen(): boolean {
    return this.menu.element.open;
  }

  private openMenu(): void {
    if (this.menuOpen) return;
    this.onBeforePanelOpen?.();
    this.itemTooltip.hide();
    if (this.bag.open) this.bag.hide();
    if (this.shop.open) this.shop.hide();
    this.menu.show();
    this.syncPanels();
    this.onPanelSound?.();
  }

  private closeMenu(): void {
    this.menu.element.close();
    this.syncPanels();
    this.menuButton.focus({ preventScroll: true });
    this.onPanelSound?.();
  }

  closePanels(): void {
    if (this.menuOpen) {
      this.closeMenu();
      return;
    }
    if (!this.bag.open && !this.shop.open) return;
    const hadFocus = this.bag.element.contains(document.activeElement) || this.shop.element.contains(document.activeElement);
    this.bag.hide();
    this.shop.hide();
    this.syncPanels();
    if (hadFocus) this.bagButton.focus({ preventScroll: true });
    this.onPanelSound?.();
  }

  toggleSound(): void {
    this.onToggleSound?.();
  }

  setSettings(settings: GameSettings): void {
    this.menu.setSettings(settings);
    this.status.hidden = !settings.showStats;
    this.el.style.setProperty('--hud-scale', String(settings.hudScale / 100));
    this.setSoundOn(!settings.muted);
  }

  private setSoundOn(on: boolean): void {
    this.soundLabel.textContent = on ? '音效' : '静音';
    this.soundButton.classList.toggle('off', !on);
    this.soundButton.title = on ? '关掉声音（M 键）' : '打开声音（M 键）';
    this.soundButton.setAttribute('aria-label', '音效');
    this.soundButton.setAttribute('aria-pressed', String(on));
  }

  setPotionCooldown(readyAt: number): void {
    this.potionReadyAt = readyAt;
    this.updateCooldown(performance.now());
  }

  setFirearm(state: FirearmState, now: number, moving: boolean): void {
    const pistol = this.currentWeapon !== null && ITEMS[this.currentWeapon].weapon?.kind === 'pistol';
    this.firearmPanel.hidden = !pistol;
    if (!pistol) return;
    const reloading = state.reloadUntil !== null;
    const left = reloading ? Math.max(0, state.reloadUntil! - now) : 0;
    const text = `${state.rounds} / ${PISTOL_MAGAZINE_SIZE} · 备用 ∞`;
    if (this.ammo.textContent !== text) this.ammo.textContent = text;
    const hint = this.currentHp <= 0 ? '倒地后需要重新装填' : moving ? '站定后可换弹'
      : reloading ? `换弹中 ${(left / 1000).toFixed(1)} 秒` : state.rounds === 0 ? '等待自动换弹' : '站定射击 · 移动打断换弹';
    if (this.reloadHint.textContent !== hint) this.reloadHint.textContent = hint;
    this.reloadFill.style.width = reloading ? `${Math.round((1 - left / PISTOL_RELOAD_MS) * 100)}%` : '0%';
    this.reloadButton.disabled = this.currentHp <= 0 || moving || reloading || state.rounds >= PISTOL_MAGAZINE_SIZE;
    this.reloadButton.setAttribute('aria-label', `手枪换弹，${text}，${hint}`);
  }

  private updateCooldown(now: number): void {
    const alive = this.currentHp > 0;
    const canHeal = this.currentHp < this.maxHp && now >= this.potionReadyAt;
    const reason = this.currentHp >= this.maxHp ? '生命已满' : now < this.potionReadyAt ? '补给仍在冷却' : '当前无法使用';
    this.bag.setUsability(alive, canHeal, reason);
    const left = this.potions > 0 ? Math.max(0, this.potionReadyAt - now) : 0;
    const percent = Math.min(100, Math.ceil((left / POTION_COOLDOWN_MS) * 100));
    if (percent !== this.cooldownShown) {
      this.cooldownShown = percent;
      this.potionButton.style.setProperty('--cooldown', `${percent}%`);
      this.potionButton.classList.toggle('cooling', left > 0);
      this.potionSeconds.textContent = left > 0 ? String(Math.ceil(left / 1000)) : '';
    }
    const disabled = this.potions === 0 || left > 0;
    if (this.potionButton.disabled !== disabled) this.potionButton.disabled = disabled;
    for (const [skill, button] of this.skillButtons) {
      const definition = SKILLS[skill];
      const left = Math.max(0, (this.skillCooldowns[skill] ?? 0) - now);
      const percent = Math.min(100, Math.ceil(left / definition.cooldownMs * 100));
      button.style.setProperty('--cooldown', `${percent}%`);
      button.classList.toggle('cooling', left > 0);
      button.classList.toggle('locked', this.level < definition.level);
      this.skillSeconds.get(skill)!.textContent = left > 0 ? String(Math.ceil(left / 1000)) : '';
      button.disabled = this.level < definition.level || this.sigils < definition.cost || left > 0 || this.currentHp <= 0;
      button.setAttribute('aria-label', this.level < definition.level
        ? `${definition.name}，${definition.level} 级解锁`
        : `${definition.name}，消耗 ${definition.cost} 战斗徽记，持有 ${this.sigils}`);
    }
  }

  private equipmentWeapon(): ItemId | null {
    return this.currentWeapon;
  }

  setBanner(text: string | null): void {
    const next = text ?? '';
    if (next === this.bannerText.textContent) return;
    this.bannerText.textContent = next;
    this.banner.hidden = !next;
  }

  showDropTooltip(id: number, item: ItemId, count: number, x: number, y: number): void {
    this.itemTooltip.hover(id, { item, count }, x, y);
  }

  hideItemTooltip(owner?: number): void {
    this.itemTooltip.hide(owner);
  }

  setBossStatus(text: string | null, alive = false): void {
    this.bossText.textContent = text ?? '';
    this.boss.hidden = !text;
    this.boss.classList.toggle('alive', alive);
  }

  /** 地图自己节流重绘，诊断文字每半秒更新。 */
  frame(now: number, data: HudData): void {
    this.updateCooldown(now);
    this.minimap.update(now, data.x, data.z, data.yaw);
    this.frames++;
    const elapsed = now - this.lastUpdate;
    if (elapsed < UPDATE_MS) return;
    const fps = Math.round((this.frames * 1000) / elapsed);
    this.frames = 0;
    this.lastUpdate = now;
    const values = [
      `${Math.round(data.rtt)} ms`,
      `${data.players} 人 ${data.monsters} 怪`,
      `${data.x.toFixed(1)}, ${data.z.toFixed(1)}`,
      String(data.corrections),
      String(fps),
    ];
    for (const [index, value] of values.entries()) this.statusValues[index].textContent = value;
  }
}

function keyHint(key: string): HTMLElement {
  const hint = uiText('hud-key', key);
  hint.setAttribute('aria-hidden', 'true');
  return hint;
}
