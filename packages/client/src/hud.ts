import type { ThreatMeter } from './threatMeter';
import type { AttributeState, CharacterClass, CharacterInfo, MageCast, TalentStateMessage } from '@mmo/shared';
import { isMageSpell, isPistol, SPARK_MAX_STACKS, TALENT_MIN_LEVEL } from '@mmo/shared';
import type { SkillEffectId } from '@mmo/shared';
import { ActionBar } from './actionBar';
import { TouchControls } from './touchControls';
import { MouseSkillBar } from './mouseSkills';
import type { MouseAction, MouseSlot } from './mouseSkills';
import {
  attackDamage, bagTotals, canEquip, FACTION_NAMES, GAME_VERSION, ITEM_IDS, ITEMS, levelDamage, PLAYER_MAX_HP, SKILLS,
  totalXpForLevel, xpForNextLevel,
} from '@mmo/shared';
import type {
  AffixMap, AvatarModel, Bag, CharacterProfile, EnhanceMap, Equipment, EquipSlot, Faction, FirearmState, GameMap, Inventory, ItemId, MonsterKind, NewyearPhase, Point, SkillId, SkillState,
  PartyRecruitApplicant, PartyRecruitPost, PartyState, TeleportQuestState, WorldObject,
} from '@mmo/shared';
import type { CharacterAssets } from './entities';
import type { ItemAssets } from './drops';
import { BagPanel } from './bag';
import { ChatPanel } from './chatPanel';
import { TargetMenu } from './targetMenu';
import { DuelPanel } from './duelPanel';
import { PartyPanel } from './partyPanel';
import { PartyLayout } from './partyLayout';
import type { PartyRequest } from './partyPanel';
import type { DuelRequest } from '@mmo/shared';
import type { CameraRig } from './camera';
import type { GameMenu, MenuStyleSummary } from './gameMenu';
import { setPortraitImage } from './portraits';
import { type OwnRank, setOwnRank } from './militaryBadge';
import type { GameSettings } from './settings';
import { ItemTooltip } from './itemTooltip';
import { Minimap } from './minimap';
import { WorldMapPanel } from './worldMap';
import type { QuestMarker } from './minimap';
import { QuestTrackerLayout } from './questLayout';
import type { Affix, DiscardRequest, DiscardReceipt, DiscardErrorReason, EquipErrorReason, FrameId, RuneErrorReason, RunePouch, RuneTarget, TitleId } from '@mmo/shared';
import { TITLE_NAMES } from '@mmo/shared';
import { ShopPanel } from './shop';
import { SetStatusPanel } from './setStatus';
import type { SetStateView } from './setStatus';
import type { SetFxKind } from '@mmo/shared';
import { factionCrest, itemIcon, uiIcon, uiText, updateDisabled, updateHidden, updateMeterFill, updateText } from './ui';

export interface HudData {
  rtt: number;
  /** 视野内的玩家数（包括自己）和怪物数。 */
  players: number;
  monsters: number;
  x: number;
  z: number;
  yaw: number;
  dayPhase?: number;
  /** 本地预测被服务端纠正的次数。 */
  corrections: number;
  /** 与快照同一个时钟的服务器时间，用来显示套装持续时间。 */
  serverNow?: number;
}

const UPDATE_MS = 500;
const BANNER_NOTICE_MS = 4000;

export type TargetIdentity = { kind: 'monster'; monsterKind?: MonsterKind }
  | { kind: 'player'; id: number; portrait: AvatarModel; faction?: Faction; hostile: boolean; duelling?: boolean };

/** 自己和当前目标共用血条结构，生命值由快照决定。 */
class UnitFrame {
  readonly element = document.createElement('section');
  readonly portrait = document.createElement('div');
  readonly name = uiText('unit-name', '');
  readonly title = uiText('unit-title', '');
  private readonly frameOverlay = document.createElement('span');
  readonly details = document.createElement('div');
  private readonly bar = document.createElement('div');
  private readonly fill = document.createElement('span');
  private readonly value = uiText('unit-health-value', '');
  private hp = -1;
  private maxHp = -1;

  constructor(kind: 'player' | 'target', label: string, rank?: HTMLElement) {
    this.element.className = `unit-frame unit-${kind}`;
    this.element.setAttribute('aria-label', label);
    this.portrait.className = 'unit-portrait';
    this.portrait.setAttribute('aria-hidden', 'true');
    this.frameOverlay.className = 'unit-portrait-frame';
    this.frameOverlay.hidden = true;
    this.portrait.append(this.frameOverlay);
    this.title.className = 'unit-title';
    this.title.hidden = true;
    this.details.className = 'unit-details';
    this.bar.className = 'unit-health';
    this.bar.setAttribute('role', 'meter');
    this.bar.setAttribute('aria-label', '生命值');
    this.bar.setAttribute('aria-valuemin', '0');
    this.fill.className = 'unit-health-fill';
    this.bar.append(this.fill, this.value);
    this.details.append(this.title, this.name, this.bar);
    if (rank) {
      const identity = document.createElement('div');
      identity.className = 'unit-identity';
      identity.append(this.portrait, rank);
      this.element.append(identity, this.details);
    } else {
      this.element.append(this.portrait, this.details);
    }
  }

  setStyle(frame?: FrameId | null, title?: TitleId | null): void {
    this.frameOverlay.hidden = frame !== 'newyear';
    this.frameOverlay.classList.toggle('newyear', frame === 'newyear');
    this.title.className = 'unit-title';
    this.title.replaceChildren();
    if (title === 'newyear') {
      const img = document.createElement('img');
      img.src = `${import.meta.env.BASE_URL}ui/newyear-title.png`;
      img.alt = TITLE_NAMES.newyear;
      img.draggable = false;
      this.title.append(img);
      this.title.classList.add('newyear');
      this.title.hidden = false;
    } else if (title === 'river') {
      this.title.textContent = TITLE_NAMES.river;
      this.title.classList.add('river');
      this.title.hidden = false;
    } else {
      this.title.hidden = true;
    }
  }

  setHp(hp: number, maxHp: number): void {
    if (hp === this.hp && maxHp === this.maxHp) return;
    this.hp = hp;
    this.maxHp = maxHp;
    const ratio = maxHp > 0 ? Math.min(1, Math.max(0, hp / maxHp)) : 0;
    updateMeterFill(this.fill, Math.round(ratio * 100) / 100);
    updateText(this.value, `${hp} / ${maxHp}`);
    this.bar.setAttribute('aria-valuenow', String(Math.min(maxHp, Math.max(0, hp))));
    this.bar.setAttribute('aria-valuemax', String(maxHp));
    this.element.classList.toggle('critical', ratio <= 0.25);
  }
}

/** 状态框、动作栏、小地图和窗口；输入仍由 Game 处理。 */
export class Hud {
  private classId: CharacterClass = 'adventurer';
  private talentMessage?: TalentStateMessage;
  private learned: Set<SkillId> | null = null;
  private readonly rankLabel = uiText('own-rank', '');
  private rank: OwnRank = null;
  get militaryRank(): number | undefined { return this.rank ?? undefined; }
  setRank(rank: OwnRank): void {
    if (this.rank === rank) return;
    this.rank = rank;
    setOwnRank(this.rankLabel, rank);
    this.bag.setRank(rank);
    this.itemTooltip.setRank(this.militaryRank);
  }

  get characterLevel(): number { return this.level; }
  get characterClass(): CharacterClass { return this.classId; }
  private mana = 0; private maxMana = 0; private spellReadyAt = 0;
  private mageCast: MageCast | null = null;
  private readonly manaBar = document.createElement('div');
  private readonly manaFill = document.createElement('span');
  private readonly manaText = uiText('mage-mana-text', '');
  private readonly castBar = document.createElement('div');
  private readonly castFill = document.createElement('span');
  private readonly castText = uiText('mage-cast-text', '');
  onCancelCast: (() => void) | null = null;
  setMana(mana: number, max: number): void {
    this.mana = mana; this.maxMana = max;
    updateHidden(this.manaBar, max <= 0);
    this.manaFill.style.width = `${max ? mana / max * 100 : 0}%`;
    this.manaFill.style.backgroundColor = this.classId === 'archer' ? '#57b688' : '';
    const text = `${this.classId === 'archer' ? '专注' : '法力'} ${Number(mana.toFixed(2))} / ${max}`;
    if (this.manaText.textContent !== text) {
      updateText(this.manaText, text);
      this.manaBar.setAttribute('aria-label', text);
    }
    this.updateCooldown(performance.now());
  }
  setCast(cast: MageCast | null): void { this.mageCast = cast; this.castBar.hidden = !cast; }
  updateCast(now: number): void {
    const cast = this.mageCast; if (!cast) return;
    const left = Math.max(0, cast.until - now);
    this.castFill.style.width = `${Math.min(100, Math.max(0, (now - cast.start) / (cast.until - cast.start) * 100))}%`;
    updateText(this.castText, `${SKILLS[cast.skill].name} · ${(left / 1000).toFixed(1)}秒`);
  }
  readonly duel: DuelPanel;
  onDuel: ((msg: DuelRequest) => boolean) | null = null;
  duelAvailability: ((id: number) => string | null | undefined) | null = null;
  readonly chat = new ChatPanel();
  readonly party = new PartyPanel();
  onPartyAction: ((msg: PartyRequest) => void) | null = null;
  onPartySync: (() => void) | null = null;
  partyAvailability: ((id: number) => string | null | undefined) | null = null;
  readonly quest = document.createElement('section');
  readonly interactionPrompt = document.createElement('section');
  onUsePotion: ((item?: ItemId, index?: number) => void) | null = null;
  onSkill: ((skill: SkillId) => void) | null = null;
  onPreviewSkill: ((skill: SkillId | null) => void) | null = null;
  onMouseAttack: ((slot: MouseSlot) => void) | null = null;
  onReload: (() => void) | null = null;
  onFestival: (() => void) | null = null;
  onDaily: (() => void) | null = null;
  onPlatform: ((page: 'bounty' | 'market' | 'alliance' | 'mail') => void) | null = null;
  onSelectFrame: ((on: boolean) => void) | null = null;
  onSelectTitle: ((title: TitleId | null) => void) | null = null;
  onMount: ((on: boolean) => void) | null = null;
  onEquip: ((item: ItemId, index: number, requestId: number) => boolean) | null = null;
  onSort: (() => void) | null = null;
  onSwap: ((from: number, to: number) => void) | null = null;
  onDiscard: ((request: DiscardRequest) => boolean) | null = null;
  onUnequip: ((slot: EquipSlot, item: ItemId) => void) | null = null;
  onRuneSocket: ((target: RuneTarget, rune: Affix) => void) | null = null;
  onRuneUnsocket: ((target: RuneTarget, rune: Affix) => void) | null = null;
  onBuy: ((item: ItemId, count: number) => void) | null = null;
  onSell: ((item: ItemId, count: number, index?: number, expectedEnhance?: number) => void) | null = null;
  onPanelSound: (() => void) | null = null;
  onPanelVisibility: ((open: boolean) => void) | null = null;
  onEditAppearance: (() => void) | null = null;
  onBeforePanelOpen: (() => void) | null = null;
  private readonly player = new UnitFrame('player', '角色状态', this.rankLabel);
  private readonly attributeButton = document.createElement('button');
  private readonly target = new UnitFrame('target', '当前目标');
  private readonly targetMenu: TargetMenu;
  private selfName = '';
  private readonly targetFaction = uiText('target-faction', '');
  private readonly targetAutoAttack = uiText('target-auto-attack', '自动攻击 · 地面移动可取消');
  /** 目标怪物正在打谁。 */
  private readonly targetAttacker = uiText('target-attacker', '');
  /** 自己在目标怪物仇恨里的占比条。 */
  private readonly threatBar = document.createElement('div');
  private readonly threatFill = document.createElement('span');
  private readonly threatValue = uiText('target-threat-value', '');
  private readonly minimap = new Minimap();
  readonly worldMap = new WorldMapPanel();
  private readonly setStatus = new SetStatusPanel();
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
  private readonly sparkLabel = uiText('hud-spark-label', '星火');
  private readonly chargePips = document.createElement('span');
  private firearm: FirearmState = { rounds: 0, reloadUntil: null };
  private readonly firearmPanel = document.createElement('div');
  private readonly ammo = uiText('hud-ammo', '');
  private readonly reloadHint = uiText('hud-reload-hint', '');
  private readonly reloadFill = document.createElement('span');
  private readonly reloadButton = document.createElement('button');
  private readonly xpFill = document.createElement('span');
  private readonly xpText = uiText('unit-xp-value', 'Lv.1');
  private readonly actionBar = new ActionBar();
  readonly touch = new TouchControls(this.actionBar.element);
  private readonly mouseSkills = new MouseSkillBar();
  private currentItems: Inventory = {};
  private readonly bagButton = document.createElement('button');
  private readonly dailyButton = document.createElement('button');
  private readonly festivalButton = document.createElement('button');
  private festivalReady = false;
  private festivalPhase: NewyearPhase = 'before';
  private readonly bountyButton = document.createElement('button');
  private readonly marketButton = document.createElement('button');
  private readonly allianceButton = document.createElement('button');
  private readonly mailButton = document.createElement('button');
  private readonly mailBadge = uiText('hud-badge', '');
  private readonly menuButton = document.createElement('button');
  private readonly status = document.createElement('div');
  private readonly bannerIcon = uiIcon('skull');
  private readonly bannerText = uiText('banner-text', '');
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly boss = document.createElement('section');
  private readonly bossName = uiText('boss-status-name', '');
  private readonly bossText = uiText('boss-status-text', '');
  private frames = 0;
  private lastUpdate = 0;
  private currentHp = 0;
  private maxHp = PLAYER_MAX_HP;
  private goldCount = 0;
  private level = 1;
  private currentWeapon: ItemId | null = null;
  private currentEnhances: EnhanceMap = {};
  private skillCooldowns: Partial<Record<SkillId, number>> = {};
  private comboHint = document.createElement('div');
  /** 当前生效的自身状态，用于动态联动提示（不再维护固定连招步骤）。 */
  private effects: NonNullable<SkillState['effects']> = [];
  private comboSignature = '';
  private hasIdleWeapon = false;
  private potionReadyAt = 0;
  private externalPanel = false;

  constructor(
    private readonly el: HTMLElement,
    private readonly banner: HTMLElement,
    readonly menu: GameMenu,
  ) {
    this.targetMenu = new TargetMenu(this.target.portrait,
      name => !this.el.hidden && !this.panelOpen && this.chat.canWhisper(name),
      (name, mode) => { this.chat.openWhisper(name, mode); }, {
        availability: id => !this.el.hidden && !this.panelOpen ? this.duelAvailability?.(id) : undefined,
        invite: targetId => this.onDuel?.({ t: 'duelInvite', targetId }),
      }, {
        availability: id => !this.el.hidden && !this.panelOpen ? this.partyAvailability?.(id) : undefined,
        invite: targetId => this.onPartyAction?.({ t: 'partyInvite', targetId }),
      });
    this.duel = new DuelPanel(msg => this.onDuel?.(msg) ?? false,
      () => !this.el.hidden && !this.panelOpen && !this.editingActions, open => this.setExternalPanel(open));
    this.party.onOpen = () => { this.onPartySync?.(); this.onPanelSound?.(); };
    this.party.onClose = () => { this.onPanelSound?.(); };
    this.party.onAction = msg => this.onPartyAction?.(msg);
    const gold = document.createElement('div');
    gold.className = 'hud-gold';
    gold.setAttribute('aria-label', ITEMS.gold.name);
    gold.append(itemIcon('gold'), this.gold);
    this.itemTooltip.bind(gold, () => ({ item: 'gold', count: this.goldCount }));
    this.manaBar.className = 'mage-mana'; this.manaBar.hidden = true;
    this.manaBar.append(this.manaFill, this.manaText);
    this.player.details.append(this.manaBar, gold);
    this.castBar.className = 'mage-cast'; this.castBar.hidden = true;
    const cancelCast = document.createElement('button'); cancelCast.type = 'button';
    cancelCast.textContent = '取消'; cancelCast.title = '取消施法（Esc）'; cancelCast.onclick = () => this.onCancelCast?.();
    this.castBar.append(this.castFill, this.castText, cancelCast);
    const xp = document.createElement('div');
    xp.className = 'unit-xp';
    this.xpFill.className = 'unit-xp-fill';
    xp.append(this.xpFill, this.xpText);
    this.player.details.append(xp);
    this.target.portrait.dataset.portrait = 'monster';
    this.targetAutoAttack.hidden = true;
    this.targetAttacker.hidden = true;
    this.threatBar.className = 'target-threat';
    this.threatBar.hidden = true;
    this.threatBar.setAttribute('role', 'meter');
    this.threatBar.setAttribute('aria-label', '普攻仇恨危险度');
    this.threatBar.setAttribute('aria-valuemin', '0');
    this.threatBar.setAttribute('aria-valuemax', '100');
    this.threatFill.className = 'target-threat-fill';
    this.threatBar.append(this.threatFill, this.threatValue);
    this.target.details.append(this.targetFaction, this.targetHonor, this.targetAutoAttack, this.targetAttacker);
    this.target.element.append(this.threatBar);
    this.target.element.hidden = true;
    const frames = document.createElement('div');
    frames.className = 'hud-units';
    const add = this.attributeButton;
    add.type = 'button';
    add.className = 'attribute-shortcut';
    add.textContent = '';
    add.hidden = true;
    add.setAttribute('aria-controls', 'bag-panel');
    add.onclick = () => {
      if (this.menuOpen) return;
      if (!this.bag.open) this.toggleBag();
      this.bag.showTalents();
    };
    this.player.portrait.parentElement!.append(add);
    frames.append(this.player.element, this.target.element);
    this.boss.className = 'boss-status';
    this.boss.hidden = true;
    this.boss.append(this.bossName, this.bossText);
    // 军衔、法力条和目标信息会改变头像区大小，首领和单挑提示都按实际高度避让。
    new ResizeObserver(([entry]) => {
      el.style.setProperty('--unit-frames-height', `${entry.contentRect.height}px`);
      this.boss.style.setProperty('--unit-frames-width', `${entry.contentRect.width}px`);
    }).observe(frames);

    const dock = document.createElement('div');
    dock.className = 'hud-dock';
    this.comboHint.className = 'combo-tracker';
    this.comboHint.hidden = true;
    this.comboHint.setAttribute('role', 'status');
    this.comboHint.setAttribute('aria-live', 'polite');
    new ResizeObserver(() => {
      // 交互窗避让整个动作栏，含五列换行、功能键换行、边框和触屏安全区。
      el.style.setProperty('--dock-height', `${dock.offsetHeight}px`);
      el.style.setProperty('--dock-width', `${dock.offsetWidth}px`);
    }).observe(dock);
    const weapon = document.createElement('div');
    weapon.className = 'hud-weapon';
    this.weaponIcon.className = 'hud-weapon-icon';
    const weaponInfo = document.createElement('div');
    weaponInfo.className = 'hud-weapon-info';
    this.chargePips.className = 'hud-charge-pips';
    this.chargePips.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < SPARK_MAX_STACKS; i++) this.chargePips.append(document.createElement('span'));
    weaponInfo.append(this.weaponName, this.weaponPower);
    weapon.append(this.weaponIcon, weaponInfo);
    this.itemTooltip.bind(weapon, () => this.currentWeapon
      ? { item: this.currentWeapon, equipped: true, ...(this.currentEnhances.mainHand ? { enhance: this.currentEnhances.mainHand } : {}) }
      : null);

    const actions = document.createElement('div');
    actions.className = 'hud-actions action-utilities';
    actions.setAttribute('role', 'group');
    actions.setAttribute('aria-label', '快捷操作');

    this.actionBar.onActivate = binding => {
      if (binding.kind === 'skill') this.onSkill?.(binding.id);
      else this.onUsePotion?.(binding.id);
    };
    this.actionBar.onPreviewSkill = skill => this.onPreviewSkill?.(skill);
    this.touch.onSkill = id => this.onSkill?.(id);
    this.mouseSkills.onActivate = (slot, action) => {
      if (action.kind === 'skill') this.onSkill?.(action.id);
      else this.onMouseAttack?.(slot);
    };
    this.actionBar.element.querySelectorAll<HTMLButtonElement>('button').forEach((button, index) => {
      this.itemTooltip.bind(button, () => {
        const item = this.actionBar.itemAt(index);
        return item ? { item, count: this.currentItems[item] ?? 0 } : null;
      });
    });

    this.bagButton.type = 'button';
    this.bagButton.className = 'hud-button hud-bag';
    this.bagButton.title = '打开或关上背包（B 键）';
    this.bagButton.setAttribute('aria-controls', 'bag-panel');
    this.bagButton.setAttribute('aria-keyshortcuts', 'B');
    this.bagButton.append(uiIcon('bag'), keyHint('B'), uiText('hud-action-label', '背包'));
    this.bagButton.addEventListener('click', () => this.toggleBag());

    // 岁启新元入口沿用竖式挂牌造型，挂在 HUD 根节点而不是动作栏里。
    const hangingPlaque = (el: HTMLButtonElement, cls: string, label: string, controls: string, title: string): void => {
      el.type = 'button';
      el.className = `hud-button hud-hanging ${cls}`;
      el.title = title;
      el.setAttribute('aria-controls', controls);
      const rod = document.createElement('span');
      rod.className = 'hud-hanging-rod';
      rod.setAttribute('aria-hidden', 'true');
      const plaque = document.createElement('span');
      plaque.className = 'hud-hanging-plaque';
      plaque.append(uiText('hud-hanging-label', label));
      const tassel = document.createElement('span');
      tassel.className = 'hud-hanging-tassel';
      tassel.setAttribute('aria-hidden', 'true');
      el.append(rod, plaque, tassel);
    };
    // 每日任务入口：日历徽章按钮，悬在小地图左侧。
    this.dailyButton.type = 'button';
    this.dailyButton.className = 'hud-button hud-daily';
    this.dailyButton.title = '打开每日任务（每日任务、长期成就与每周悬赏）';
    this.dailyButton.setAttribute('aria-controls', 'daily-panel');
    const dailyBadge = document.createElement('span');
    dailyBadge.className = 'hud-daily-badge';
    dailyBadge.setAttribute('aria-hidden', 'true');
    dailyBadge.append(uiIcon('daily'));
    this.dailyButton.append(dailyBadge, uiText('hud-daily-label', '每日任务'));
    this.dailyButton.addEventListener('click', () => this.onDaily?.());
    hangingPlaque(this.festivalButton, 'hud-festival', '岁启新元', 'festival-panel', '查看岁启新元活动');
    this.festivalButton.addEventListener('click', () => this.onFestival?.());
    this.setFestivalPhase('before');

    const setupPlatformButton = (
      el: HTMLButtonElement, cls: string, icon: string, label: string, title: string,
      page: 'bounty' | 'market' | 'alliance' | 'mail',
    ): void => {
      el.type = 'button';
      el.className = `hud-button ${cls}`;
      el.title = title;
      el.setAttribute('aria-controls', 'platform-panel');
      el.append(uiText('hud-platform-icon', icon), uiText('hud-action-label', label));
      el.addEventListener('click', () => this.onPlatform?.(page));
    };
    setupPlatformButton(this.bountyButton, 'hud-bounty', '悬', '悬赏', '打开悬赏平台（悬赏大厅、我的悬赏）', 'bounty');
    setupPlatformButton(this.marketButton, 'hud-market', '市', '市场', '打开玩家市场（交易行、我的交易）', 'market');
    setupPlatformButton(this.allianceButton, 'hud-alliance', '盟', '联盟', '打开联盟（联盟大厅、我的联盟）', 'alliance');
    setupPlatformButton(this.mailButton, 'hud-mail', '邮', '邮箱', '打开邮箱（收件箱、已寄出与写信）', 'mail');
    this.mailBadge.hidden = true;
    this.mailButton.append(this.mailBadge);

    this.menuButton.type = 'button';
    this.menuButton.className = 'hud-button hud-menu';
    this.menuButton.title = '打开游戏菜单';
    this.menuButton.setAttribute('aria-haspopup', 'dialog');
    this.menuButton.setAttribute('aria-controls', this.menu.element.id);
    this.menuButton.append(uiIcon('settings'), uiText('hud-action-label', '菜单'));
    this.menuButton.onclick = () => this.openMenu();
    this.menu.onClose = () => this.closeMenu();
    this.menu.onEditAppearance = () => this.onEditAppearance?.();
    this.menu.onEditActions = () => {
      this.closeMenu();
      this.onBeforePanelOpen?.();
      this.actionBar.openEditor(0);
    };
    this.menu.onSelectFrame = on => this.onSelectFrame?.(on);
    this.menu.onSelectTitle = title => this.onSelectTitle?.(title);
    this.menu.onMount = on => this.onMount?.(on);

    this.worldMap.element.id = 'world-map';
    this.worldMap.onClose = () => this.closeMap();
    this.minimap.element.setAttribute('aria-keyshortcuts', 'M');
    this.minimap.element.setAttribute('aria-controls', 'world-map');
    this.minimap.element.addEventListener('click', event => {
      if (event.button === 0) this.toggleMap();
    });
    this.minimap.element.addEventListener('keydown', event => {
      if (event.code === 'Space' || event.key === 'Enter') event.stopPropagation();
    });
    this.touch.extras.append(
      this.menuButton, this.mailButton, this.bountyButton, this.marketButton, this.allianceButton,
    );
    actions.append(this.bagButton, this.touch.more, this.touch.extras);
    dock.append(this.comboHint, weapon, this.actionBar.element, this.touch.page, this.mouseSkills.element, actions);
    this.firearmPanel.className = 'hud-firearm';
    this.firearmPanel.hidden = true;
    const ammunition = document.createElement('div');
    ammunition.className = 'hud-ammunition';
    const progress = document.createElement('div');
    progress.className = 'hud-reload-progress';
    progress.append(this.reloadFill);
    const counters = document.createElement('div');
    counters.className = 'hud-ammo-counters';
    counters.append(this.ammo, this.sparkLabel, this.chargePips);
    ammunition.append(counters, this.reloadHint, progress);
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

    this.bag.onShortcut = item => this.actionBar.assignItem({ kind: 'item', id: item });
    this.bag.onBindSkill = id => this.actionBar.assignSkill(id);
    this.bag.onUse = (item, index) => this.onUsePotion?.(item, index);
    this.bag.onEquip = (item, index, requestId) => this.onEquip?.(item, index, requestId) ?? false;
    this.bag.onUnequip = (slot, item) => this.onUnequip?.(slot, item);
    this.bag.onSocket = (target, rune) => this.onRuneSocket?.(target, rune);
    this.bag.onUnsocket = (target, rune) => this.onRuneUnsocket?.(target, rune);
    this.bag.onSell = (item, index) => this.shop.requestSale(item, 1, index);
    this.bag.onSwap = (from, to) => this.onSwap?.(from, to);
    this.bag.onDiscard = request => this.onDiscard?.(request) ?? false;
    this.bag.onSort = () => this.onSort?.();
    this.bag.onClose = () => this.closeBag();
    this.shop.onBuy = (item, count) => this.onBuy?.(item, count);
    this.shop.onSell = (item, count, index, expectedEnhance) => this.onSell?.(item, count, index, expectedEnhance);
    this.shop.onClose = () => this.closeShop();

    const panelLayer = document.createElement('div');
    panelLayer.className = 'hud-panel-layer';
    const panels = document.createElement('div');
    panels.className = 'hud-panels';
    panels.append(this.shop.element, this.bag.element, this.worldMap.element);
    panelLayer.append(panels);

    this.banner.setAttribute('role', 'status');
    this.banner.append(this.bannerIcon, this.bannerText);
    this.quest.className = 'quest-tracker';
    this.quest.setAttribute('aria-label', '冒险日志');
    this.quest.hidden = true;
    const bottom = document.createElement('div');
    bottom.className = 'hud-bottom';
    dock.append(this.castBar);
    this.touch.bindButtons(dock);
    this.touch.bindButtons(this.chat.element.querySelector<HTMLButtonElement>('.chat-open')!);
    bottom.append(this.chat.element, status, dock, this.touch.stick, this.touch.actions);
    // 动作栏不参与 Tab 导航。等浏览器处理完按下再释放焦点，避免打断原生拖拽的初始化。
    for (const control of dock.querySelectorAll<HTMLElement>('button, [tabindex]')) control.tabIndex = -1;
    const releaseFocus = (event: FocusEvent): void => {
      const control = event.target;
      if (control instanceof HTMLElement) setTimeout(() => control.blur(), 0);
    };
    dock.addEventListener('focusin', releaseFocus);
    this.touch.actions.addEventListener('focusin', releaseFocus);
    const releaseDockFocus = (): void => {
      const control = document.activeElement;
      if (control instanceof HTMLElement && dock.contains(control)) control.blur();
    };
    // 在打开窗口前释放入口焦点，防止 dialog 关闭时将它恢复到动作栏。
    for (const type of ['click', 'contextmenu']) dock.addEventListener(type, releaseDockFocus, true);
    // 操作条与日志共用 HUD 的生命周期，重进世界时只替换条内的控件。
    this.interactionPrompt.className = 'world-interaction';
    this.interactionPrompt.hidden = true;
    el.replaceChildren(frames, this.party.element, this.boss, this.duel.element, this.setStatus.element, this.minimap.element,
      this.dailyButton, this.festivalButton, this.quest, panelLayer, bottom, this.actionBar.editor, this.mouseSkills.editor, this.interactionPrompt);
    new PartyLayout(el, this.party.element);
    new QuestTrackerLayout(el, this.quest, this.interactionPrompt);
    this.setPlayer('冒险者', 'male');
    this.setHp(0, PLAYER_MAX_HP);
    this.setInventory({ gold: 0, slots: [] }, {});
  }

  /** 窗口开着时由 HUD 拦住点偏的触摸，避免角色跑开。 */
  private syncPanels(): void {
    const open = this.panelOpen;
    if (open) { this.targetMenu.close(); this.touch.cancel(); }
    this.bag.setTrading(this.shop.open);
    this.chat.setHudVisible(!open && !this.el.hidden);
    this.party.setVisible(!open && !this.el.hidden);
    this.el.classList.toggle('panel-open', open);
    this.menuButton.classList.toggle('open', this.menuOpen);
    this.minimap.element.setAttribute('aria-expanded', String(this.worldMap.open));
    this.menuButton.setAttribute('aria-expanded', String(this.menuOpen));
    this.bagButton.classList.toggle('open', this.bag.open);
    this.bagButton.classList.toggle('notice', this.hasIdleWeapon && !this.bag.open);
    this.bagButton.setAttribute('aria-expanded', String(this.bag.open));
    this.onPanelVisibility?.(open);
  }

  get panelOpen(): boolean {
    return this.bag.open || this.shop.open || this.menuOpen || this.worldMap.open || this.externalPanel;
  }

  /** 由独立 dialog（例如修改造型）接入统一的输入拦截。 */
  setExternalPanel(open: boolean): void {
    if (this.externalPanel === open) return;
    this.externalPanel = open;
    this.syncPanels();
  }

  setCamera(camera: CameraRig | null): void {
    this.menu.setCamera(camera);
  }

  // 独立弹窗和快捷菜单挂在 body 下。只取消浏览器默认行为，保留各控件的右键处理和输入框的复制粘贴。
  private readonly onContextMenu = (event: MouseEvent): void => {
    if (event.target instanceof Element && event.target.matches(':read-write')) return;
    event.preventDefault();
  };

  show(): void {
    this.el.hidden = false;
    this.el.ownerDocument.addEventListener('contextmenu', this.onContextMenu, true);
    this.chat.setHudVisible(!this.panelOpen);
    this.party.setVisible(!this.panelOpen);
  }

  hide(): void {
    this.touch.cancel();
    this.touch.changePage(false);
    this.el.ownerDocument.removeEventListener('contextmenu', this.onContextMenu, true);
    // 下一次登录的等级可能先于本人入场到达，不能用来校验本次的绑定。
    this.mouseSkills.clearCharacter();
    this.classId = 'adventurer';
    this.setRank(null);
    this.spellReadyAt = 0;
    this.setCast(null);
    this.setMana(0, 0);
    this.duel.reset();
    this.party.reset();
    this.actionBar.editor.close();
    this.targetMenu.close();
    this.itemTooltip.hide();
    this.setStatus.reset();
    this.worldMap.hide();
    this.el.hidden = true;
    this.chat.setHudVisible(false);
  }

  set onMilitary(fn: (() => void) | undefined) { this.bag.onMilitary = fn; }
  setOwnHonor(text: string): void { this.bag.setHonor(text); }
  /** 自己的头像框与称号：角色栏与目标栏共用同一套样式。 */
  setOwnStyle(frame?: FrameId | null, title?: TitleId | null): void { this.player.setStyle(frame, title); }
  setMenuStyle(style: MenuStyleSummary | null): void { this.menu.setStyle?.(style); }
  setMenuStyleNote(text: string | null): void { this.menu.setStyleNote(text); }
  setTargetStyle(frame?: FrameId | null, title?: TitleId | null): void { this.target.setStyle(frame, title); }
  setFestivalNotice(ready: boolean): void {
    this.festivalReady = ready;
    this.festivalButton.classList.toggle('notice', ready && this.festivalPhase === 'active');
  }
  /** 每日任务有可领取奖励时，在 HUD 的「每日任务」挂牌上显示红点。 */
  setDailyNotice(ready: boolean): void {
    const title = ready ? '打开每日任务（有可领取奖励）' : '打开每日任务（每日任务、长期成就与每周悬赏）';
    this.dailyButton.classList.toggle('notice', ready);
    this.dailyButton.title = title;
    this.dailyButton.setAttribute('aria-label', title);
  }
  /** 活动阶段：开始前常驻倒计时入口，进行中为活动入口，结束后隐藏。 */
  setFestivalPhase(phase: NewyearPhase): void {
    this.festivalPhase = phase;
    this.festivalButton.hidden = phase === 'ended';
    this.festivalButton.dataset.phase = phase;
    this.festivalButton.title = phase === 'before'
      ? '查看岁启新元活动开启倒计时'
      : phase === 'active' ? '打开岁启新元元旦活动' : '岁启新元活动已结束';
    this.festivalButton.setAttribute('aria-label', phase === 'before' ? '查看岁启新元活动开启倒计时' : '打开岁启新元元旦活动');
    this.festivalButton.classList.toggle('notice', this.festivalReady && phase === 'active');
  }
  /** 邮箱未读/未领红点：有未读显示封数，只有未领附件时显示感叹号。 */
  setMailBadge(unread: number, unclaimed: number): void {
    const active = unread > 0 || unclaimed > 0;
    this.mailBadge.hidden = !active;
    this.mailBadge.textContent = unread > 0 ? (unread > 9 ? '9+' : String(unread)) : '!';
    this.mailBadge.classList.toggle('unclaimed', unread <= 0 && unclaimed > 0);
    this.mailButton.classList.toggle('notice', unclaimed > 0);
    this.mailButton.title = active
      ? `打开邮箱（${unread > 0 ? `${unread} 封未读` : ''}${unread > 0 && unclaimed > 0 ? ' · ' : ''}${unclaimed > 0 ? `${unclaimed} 封待领取` : ''}）`
      : '打开邮箱（收件箱、已寄出与写信）';
  }
  setSetState(view: SetStateView, serverNow: number): void {
    this.setStatus.setState(view);
    this.setStatus.update(performance.now(), serverNow);
  }
  flashSetFx(effect: SetFxKind, amount?: number): void { this.setStatus.flash(effect, amount); }
  setTargetHonor(text: string): void { this.targetHonor.textContent = text; this.targetHonor.hidden = !text; }
  private readonly targetHonor = uiText('target-honor', '');
  setCarrierMarkers(markers: import('@mmo/shared').CarrierMarker[]): void { this.minimap.setCarriers(markers); }

  setMap(map: GameMap, atlases?: import('./prepareMap').MapAtlases): void {
    this.minimap.setMap(map, atlases?.mini);
    this.worldMap.setMap(map, atlases?.world ?? null);
  }

  setQuestMarkers(markers: readonly QuestMarker[]): void {
    this.minimap.setQuestMarkers(markers);
    this.worldMap.setQuestMarkers(markers);
  }

  setTreasureHint(x: number, z: number, until: number): void {
    this.minimap.setTreasureHint({ x, z }, until);
  }

  enterPlayer(info: Pick<CharacterInfo, 'name' | 'classId' | 'level'>, portrait: AvatarModel): void {
    if (this.selfName !== info.name || this.classId !== info.classId) this.touch.changePage(false);
    this.classId = info.classId ?? 'adventurer';
    this.setLevel(info.level);
    this.setPlayer(info.name, portrait);
    this.mouseSkills.setCharacter(info.name, this.classId, info.level);
  }

  setPlayer(name: string, portrait: AvatarModel): void {
    this.selfName = name;
    this.actionBar.setCharacter(name, this.classId);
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
    if (hp <= 0 && this.currentHp > 0) this.touch.cancel();
    this.currentHp = hp;
    if (this.touch.actions.hidden !== (hp <= 0)) this.touch.actions.hidden = hp <= 0;
    this.maxHp = maxHp;
    this.player.setHp(hp, maxHp);
  }

  private setLevel(level: number): void {
    const changed = this.level !== level;
    this.level = level;
    this.itemTooltip.setPlayer(level, this.classId);
    this.shop.setPlayer(level, this.classId);
    // 背包和等级可能先于本人入场到达，同等级换角色也需要按职业重算。
    this.updateWeaponPower();
    if (changed) {
      this.bag.setLevel(level);
      this.updateIdleWeapon();
      this.syncPanels();
    }
  }

  setProgression(level: number, xp: number): void {
    this.setLevel(level);
    const base = totalXpForLevel(level);
    const needed = xpForNextLevel(level);
    const current = Math.max(0, xp - base);
    this.xpFill.style.width = `${needed ? Math.min(100, Math.round(current / needed * 100)) : 100}%`;
    updateText(this.xpText, needed ? `Lv.${level} · ${current}/${needed}` : `Lv.${level} · 满级`);
    this.updateCooldown(performance.now());
  }

  setSkillState(state: SkillState): void {
    this.skillCooldowns = { ...state.cooldowns };
    this.spellReadyAt = state.spellReadyAt ?? 0;
    this.effects = state.effects ?? [];
    this.updateCooldown(performance.now());
  }

  skillReadyAt(skill: SkillId): number { return Math.max(this.skillCooldowns[skill] ?? 0, isMageSpell(skill) ? this.spellReadyAt : 0); }

  showTarget(name: string, hp: number, maxHp: number, identity: TargetIdentity, automatic = false): void {
    const player = identity.kind === 'player' ? identity : undefined;
    this.targetMenu.setTarget(player && name !== this.selfName ? name : null, player?.id);
    this.target.name.textContent = name;
    this.target.portrait.dataset.portrait = player?.portrait ?? 'monster';
    if (identity.kind === 'monster' && identity.monsterKind) this.target.portrait.dataset.monsterKind = identity.monsterKind;
    else delete this.target.portrait.dataset.monsterKind;
    this.target.element.classList.toggle('pvp-target', player?.hostile === true);
    this.target.element.classList.toggle('friendly', player?.hostile === false && !player.duelling);
    this.target.element.classList.toggle('duel-target', player?.duelling === true);
    this.targetFaction.hidden = !player?.faction;
    this.targetAutoAttack.hidden = !automatic;
    if (player?.faction) this.targetFaction.replaceChildren(factionCrest(player.faction),
      `${player.duelling ? '单挑' : player.hostile ? '敌对' : '友方'} · ${FACTION_NAMES[player.faction]}`);
    this.setTargetHp(hp, maxHp);
    this.target.element.hidden = false;
  }

  setTargetHp(hp: number, maxHp: number): void {
    this.target.setHp(hp, maxHp);
  }

  /** 目标怪物正在打谁；null 表示它没有目标或者当前看的不是怪物。 */
  setTargetAttacker(text: string | null): void {
    updateText(this.targetAttacker, text ?? '');
    updateHidden(this.targetAttacker, text === null);
  }

  setThreat(meter: ThreatMeter | null): void {
    updateHidden(this.threatBar, !meter);
    if (!meter) return;
    if (this.threatBar.dataset.level !== meter.level) this.threatBar.dataset.level = meter.level;
    if (this.threatValue.textContent === meter.text && this.threatBar.getAttribute('aria-valuenow') === String(meter.percent)) return;
    updateMeterFill(this.threatFill, meter.percent / 100);
    updateText(this.threatValue, meter.text);
    this.threatBar.setAttribute('aria-valuenow', String(meter.percent));
    this.threatBar.setAttribute('aria-valuetext', meter.text);
  }

  hideTarget(): void {
    this.targetMenu.setTarget(null);
    this.target.element.hidden = true;
    this.targetAutoAttack.hidden = true;
    this.setTargetAttacker(null);
    this.setThreat(null);
    this.setTargetPortrait(null);
    delete this.target.portrait.dataset.monsterKind;
  }

  setCharacter(name: string, profile: CharacterProfile, assets: CharacterAssets, items: ItemAssets): void {
    this.classId = profile.classId ?? 'adventurer';
    this.itemTooltip.setPlayer(this.level, this.classId);
    // 资源消息可能先于形象加载抵达，按本次职业刷新已经收到的数值、标签及颜色。
    if (this.classId === 'mage' || this.classId === 'archer') this.setMana(this.mana, this.maxMana);
    else this.setMana(0, 0);
    this.actionBar.setCharacter(name, this.classId);
    this.bag.setCharacter(name, profile, assets, items);
    this.menu.setCharacter(name, profile);
  }

  setAppearanceAvailability(available: boolean, note: string): void {
    this.menu.setAppearanceAvailability(available, note);
  }

  discardError(requestId: string, reason: DiscardErrorReason): void { this.bag.discardError(requestId, reason); }

  runeError(reason: RuneErrorReason): void { this.bag.runeError(reason); }

  finishEquip(requestId: number, reason?: EquipErrorReason): void { this.bag.finishEquip(requestId, reason); }

  get talents() { return this.bag.talents; }
  hasLearnedSkill(id: SkillId): boolean {
    return this.learned === null || this.learned.has(id);
  }
  /** 服务器确认天赋后更新主修提示、可用点数、已学技能与快捷栏可绑定项。 */
  setTalents(state: TalentStateMessage): void {
    this.talentMessage = state;
    this.classId = state.classId;
    this.learned = new Set(state.learned);
    this.actionBar.setLearnedSkills(state.learned);
    this.mouseSkills.setLearnedSkills(state.learned);
    this.bag.setTalents(state);
    this.attributeButton.hidden = state.level < TALENT_MIN_LEVEL || state.available <= 0;
    this.attributeButton.textContent = '';
    this.attributeButton.title = this.attributeButton.ariaLabel = `打开天赋页，可用天赋点 ${state.available} 点`;
    this.updateCooldown(performance.now());
  }
  get talentState(): TalentStateMessage | undefined { return this.talentMessage; }
  setAttributes(state: AttributeState): void {
    this.bag.setAttributes(state);
  }
  resetBagRequests(): void {
    this.attributeButton.hidden = true;
    this.talentMessage = undefined;
    this.learned = null;
    this.bag.resetBagRequests();
  }

  setInventory(bag: Bag, gear: Equipment, discarded?: DiscardReceipt, affixes: AffixMap = {}, runes: RunePouch = {}, enhances: EnhanceMap = {}, gem?: import('@mmo/shared').GemId): void {
    const items = bagTotals(bag), weapon = gear.mainHand ?? null;
    this.currentWeapon = weapon;
    const pistol = isPistol(gear);
    this.actionBar.setPistol(pistol);
    this.mouseSkills.setPistol(pistol);
    this.currentEnhances = enhances;
    this.goldCount = items.gold ?? 0;
    this.gold.textContent = String(this.goldCount);
    this.currentItems = items;
    this.weaponIcon.replaceChildren(weapon ? itemIcon(weapon) : uiIcon('fist'));
    this.weaponName.textContent = weapon ? `${ITEMS[weapon].name}${enhances.mainHand ? ` +${enhances.mainHand}` : ''}` : '空手';
    this.updateWeaponPower();
    this.firearmPanel.hidden = !pistol;
    this.sparkLabel.hidden = this.chargePips.hidden = !weapon || !ITEMS[weapon].sparkBonus;
    this.bag.setInventory(bag, gear, discarded, affixes, runes, enhances, gem);
    this.shop.setInventory(items, bag.slots);
    this.updateIdleWeapon();
    this.syncPanels();
    this.updateCooldown(performance.now());
  }

  private updateIdleWeapon(): void {
    this.hasIdleWeapon = !this.currentWeapon && ITEM_IDS.some(id => ITEMS[id].weapon &&
      (this.currentItems[id] ?? 0) > 0 && canEquip(this.classId, this.level, id, this.militaryRank));
  }

  setPartyState(state: PartyState | null): void { this.party.setState(state); }
  setPartyError(): void { this.party.error(); }
  setPartyRecruit(posts: PartyRecruitPost[]): void { this.party.setRecruit(posts); }
  setPartyApplications(postId: number, applicants: PartyRecruitApplicant[]): void { this.party.setApplications(postId, applicants); }
  setPartyInvite(invitation: import('@mmo/shared').PartyInvitation): void { this.party.showInvitation(invitation); }

  toggleBag(): void {
    if (this.menuOpen) return;
    if (this.worldMap.open) this.closeMap();
    if (this.bag.open) {
      this.closeBag();
      return;
    }
    this.onBeforePanelOpen?.();
    this.bag.show();
    this.syncPanels();
    this.bag.revealCharacter();
    this.onPanelSound?.();
  }

  openForgeBag(item: ItemId | undefined, onReturn: () => void): void {
    this.closePanels();
    this.bag.setForgeReturn(onReturn);
    if (item) this.bag.showForgeEquipment(item);
    else this.bag.show();
    this.syncPanels();
    this.onPanelSound?.();
  }

  clearForgeReturn(): void {
    this.bag.setForgeReturn(null);
  }

  closeBag(): void {
    if (!this.bag.open) return;
    this.bag.hide();
    this.syncPanels();
    this.onPanelSound?.();
  }

  get shopOpen(): boolean {
    return this.shop.open;
  }

  openShop(): void {
    if (this.shop.open || this.menuOpen) return;
    if (this.worldMap.open) this.closeMap();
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
    if (this.worldMap.open) this.closeMap();
    this.onBeforePanelOpen?.();
    this.itemTooltip.hide();
    if (this.bag.open) this.bag.hide();
    if (this.shop.open) this.shop.hide();
    this.menu.show();
    this.syncPanels();
    this.onPanelSound?.();
  }

  private closeMenu(): void {
    this.menu.hide();
    this.syncPanels();
    this.onPanelSound?.();
  }

  closePanels(): void {
    this.mouseSkills.editor.close();
    if (this.worldMap.open) this.closeMap();
    if (this.menuOpen) {
      this.closeMenu();
      return;
    }
    if (!this.bag.open && !this.shop.open) return;
    this.bag.hide();
    this.shop.hide();
    this.syncPanels();
    this.onPanelSound?.();
  }

  get mapOpen(): boolean { return this.worldMap.open; }

  toggleMap(): void {
    if (this.worldMap.open) { this.closeMap(); return; }
    if (this.menuOpen || this.externalPanel) return;
    this.onBeforePanelOpen?.();
    if (this.bag.open) this.bag.hide();
    if (this.shop.open) this.shop.hide();
    this.worldMap.show();
    this.syncPanels();
    this.onPanelSound?.();
  }

  closeMap(): void {
    if (!this.worldMap.open) return;
    this.worldMap.hide();
    this.syncPanels();
    this.onPanelSound?.();
  }

  /** 点传送阵后直接用世界地图选目的地，不再另开一块面板。 */
  openTeleport(from: WorldObject, quests: TeleportQuestState | undefined, gold: number, sigils: number): void {
    if (this.menuOpen || this.externalPanel) return;
    this.onBeforePanelOpen?.();
    if (this.bag.open) this.bag.hide();
    if (this.shop.open) this.shop.hide();
    this.worldMap.openTeleport(from, quests, gold, sigils);
    this.syncPanels();
    this.onPanelSound?.();
  }

  syncTeleport(player: Point, stance: boolean, pending: boolean, quests: TeleportQuestState | undefined, gold: number, sigils: number): void {
    this.worldMap.syncTeleport(player, stance, pending, quests, gold, sigils);
  }

  setSettings(settings: GameSettings): void {
    this.menu.setSettings(settings);
    this.mouseSkills.setControlMode(settings.controlMode);
    this.status.hidden = !settings.showStats;
    this.el.style.setProperty('--hud-scale', String(settings.hudScale / 100));
    this.el.dataset.hudScale = String(settings.hudScale);
  }

  setPotionCooldown(readyAt: number): void {
    this.potionReadyAt = readyAt;
    this.updateCooldown(performance.now());
  }

  private setSparkCharge(charge: number): void {
    const label = charge >= SPARK_MAX_STACKS ? '过载' : '星火';
    if (this.sparkLabel.textContent !== label) this.sparkLabel.textContent = label;
    const aria = `${label} ${charge} / ${SPARK_MAX_STACKS}`;
    if (this.sparkLabel.getAttribute('aria-label') !== aria) this.sparkLabel.setAttribute('aria-label', aria);
    for (let index = 0; index < SPARK_MAX_STACKS; index++)
      this.chargePips.children[index]?.classList.toggle('active', index < charge);
  }

  setFirearm(state: FirearmState, now: number): void {
    const def = this.currentWeapon ? ITEMS[this.currentWeapon] : undefined;
    const weapon = def?.weapon;
    if (this.firearm !== state) {
      this.firearm = state;
      if (weapon?.kind === 'pistol') this.updateCooldown(performance.now());
    }
    if (weapon?.kind !== 'pistol') return;
    if (def?.sparkBonus) this.setSparkCharge(state.charge ?? 0);
    const magazineSize = weapon.magazineSize!;
    const reloadMs = weapon.reloadMs!;
    const reloading = state.reloadUntil !== null;
    const left = reloading ? Math.max(0, state.reloadUntil! - now) : 0;
    const text = `${state.rounds} / ${magazineSize} · 备用 ∞`;
    const hint = this.currentHp <= 0 ? '倒地后需要重新装填'
      : reloading ? `换弹中 ${(left / 1000).toFixed(1)} 秒` : state.rounds === 0 ? '等待自动换弹' : `移动可射击与换弹 · 跑射伤害 -${this.level >= 25 ? 10 : 20}%`;
    this.reloadFill.style.width = reloading ? `${Math.round((1 - left / reloadMs) * 100)}%` : '0%';
    updateDisabled(this.reloadButton, this.currentHp <= 0 || reloading || state.rounds >= magazineSize);
    if (this.ammo.textContent === text && this.reloadHint.textContent === hint) return;
    updateText(this.ammo, text);
    updateText(this.reloadHint, hint);
    this.reloadButton.setAttribute('aria-label', `手枪换弹，${text}，${hint}`);
  }

  private updateCooldown(now: number): void {
    const alive = this.currentHp > 0;
    const canHeal = this.currentHp < this.maxHp && now >= this.potionReadyAt;
    const reason = this.currentHp >= this.maxHp ? '生命已满' : now < this.potionReadyAt ? '补给仍在冷却' : '当前无法使用';
    this.bag.setUsability(alive, canHeal, reason, now >= this.potionReadyAt,
      this.classId === 'mage' && this.mana < this.maxMana);
    const synergyNext = this.synergyHighlight(now);
    const state = {
      classId: this.classId, mana: this.mana, maxMana: this.maxMana, spellReadyAt: this.spellReadyAt,
      casting: !!this.mageCast, hp: this.currentHp, maxHp: this.maxHp, level: this.level, items: this.currentItems,
      cooldowns: this.skillCooldowns, potionReadyAt: this.potionReadyAt, comboNext: synergyNext,
      firearm: this.currentWeapon && ITEMS[this.currentWeapon].weapon?.kind === 'pistol' ? this.firearm : undefined,
    };
    this.renderSynergy(now);
    this.actionBar.update(state, now);
    this.touch.update(state, now);
    this.mouseSkills?.update(state, now);
  }

  /** 只根据当前真实生效的状态决定快捷栏高亮，不再按固定连招顺序推进。 */
  private synergyHighlight(now: number): SkillId | undefined {
    const active = (id: SkillId) => this.effects.some(effect => effect.id === id && effect.until > now);
    if (this.classId === 'adventurer' && active('battleShout')) return 'shieldBash';
    if (this.classId === 'archer' && active('haste')) return 'flurry';
    return undefined;
  }

  private renderSynergy(now: number): void {
    if (!this.comboHint) return;
    const lines: string[] = [];
    const active = (id: SkillEffectId) => this.effects.some(effect => effect.id === id && effect.until > now);
    if (active('battleShout')) lines.push('战吼期间：盾击伤害 +20%');
    if (active('blessing')) lines.push('圣光祝福：伤害 +15%，承伤 -10%');
    if (active('haste')) lines.push('猎手急速：攻速 +25%，伤害 +15%');
    if (active('bleed')) lines.push('割裂流血：盾击与旋风斩 +15%');
    if (active('frostSlow')) lines.push('寒霜减速：游侠对其伤害 +20%');
    if (active('stunned')) lines.push('目标眩晕：游侠技能 +20%，圣光冲击 +25%');
    const activeLines = this.currentHp > 0 ? lines : [];
    if (!activeLines.length) {
      if (!this.comboHint.hidden) this.comboHint.hidden = true;
      return;
    }
    const signature = activeLines.join('|');
    if (signature !== this.comboSignature) {
      this.comboSignature = signature;
      this.comboHint.classList.add('complete');
      this.comboHint.replaceChildren(
        uiText('combo-tracker-title', '联动生效'),
        uiText('combo-tracker-next', activeLines.join(' · ')),
      );
    }
    if (this.comboHint.hidden) this.comboHint.hidden = false;
  }

  activateSlot(index: number): void { this.actionBar.activate(index); }
  get editingActions(): boolean { return this.actionBar.editor.open || !!this.mouseSkills?.editor.open; }
  mouseAction(slot: MouseSlot): MouseAction { return this.mouseSkills.actionAt(slot); }

  private updateWeaponPower(): void {
    const damage = attackDamage(this.currentWeapon, this.currentEnhances.mainHand, this.classId);
    this.weaponPower.textContent = `攻击力 ${levelDamage(damage, this.level)}`;
  }

  setBanner(text: string | null, kind: 'notice' | 'death' = 'notice'): void {
    if (this.bannerTimer !== null) clearTimeout(this.bannerTimer);
    this.bannerTimer = null;
    const next = text ?? '';
    updateText(this.bannerText, next);
    updateHidden(this.banner, !next);
    this.bannerIcon.style.display = kind === 'death' ? '' : 'none';
    if (next && kind === 'notice') {
      this.bannerTimer = setTimeout(() => this.setBanner(null), BANNER_NOTICE_MS);
    }
  }

  showDropTooltip(id: number, item: ItemId, count: number, x: number, y: number, info?: import('@mmo/shared').DropInfo): void {
    this.itemTooltip.hover(id, { item, count, gem: info?.gem, enhance: info?.enhance, affixes: info?.affixes }, x, y);
  }

  hideItemTooltip(owner?: number): void {
    this.itemTooltip.hide(owner);
  }

  setBossStatus(text: string | null, title = '', alive = false, enraged = false): void {
    if (this.bossName.textContent !== title) this.bossName.textContent = title;
    if (this.bossText.textContent !== (text ?? '')) this.bossText.textContent = text ?? '';
    const hidden = !text;
    if (this.boss.hidden !== hidden) this.boss.hidden = hidden;
    this.boss.classList.toggle('alive', alive);
    this.boss.classList.toggle('enraged', enraged);
  }

  /** 地图自己节流重绘，诊断文字每半秒更新。 */
  frame(now: number, data: HudData): void {
    this.targetMenu.update();
    this.setStatus.update(now, data.serverNow ?? now);
    this.party.update(data.serverNow ?? now);
    this.updateCooldown(now);
    this.minimap.update(now, data.x, data.z, data.yaw, data.dayPhase);
    this.worldMap.setPlayer(data.x, data.z, data.yaw);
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
    for (const [index, value] of values.entries()) updateText(this.statusValues[index], value);
  }
}

function keyHint(key: string): HTMLElement {
  const hint = uiText('hud-key', key);
  hint.setAttribute('aria-hidden', 'true');
  return hint;
}
