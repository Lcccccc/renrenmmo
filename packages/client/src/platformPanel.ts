import {
  ALLIANCE_APPLY_NOTE_MAX, ALLIANCE_CHAT_MAX, ALLIANCE_DIVIDEND_LEVEL, ALLIANCE_MOTTO_MAX, ALLIANCE_NAME_MAX, ALLIANCE_REST_LEVEL, ALLIANCE_TAG_MAX,
  BOUNTY_DESC_MAX, BOUNTY_TITLE_MAX, ITEM_IDS, ITEMS,
  MAIL_ITEM_FEE, MAIL_TEXT_MAX, MARKET_MAX_PRICE, PLATFORM_ERRORS,
  enhanceName, isValidUsername, mailGoldFee, mailGoldNet, marketSellerIncome, marketTotalCost, normalizeUsername, systemBuybackPrice,
} from '@mmo/shared';
import type {
  AllianceJoinMode, AllianceRole, AllianceState, AllianceWarView, Bag, BagStack, BountyKind, BountyState,
  BountyView, GemId, ItemId, MailState, MailView, MarketState, MarketThreadView, MyMarketListingView, PlatformClientMsg,
  PlatformErrorReason,
} from '@mmo/shared';
import type { Hud } from './hud';
import { itemIcon, uiIcon, type UiIcon } from './ui';

type PanelHud = Pick<Hud, 'onBeforePanelOpen' | 'hideItemTooltip' | 'closePanels' | 'setExternalPanel'>;
export type PlatformPage = 'bounty' | 'market' | 'alliance' | 'mail';
type BountyTab = 'hall' | 'mine';
type BountyFilter = 'all' | 'posted' | 'accepted' | 'history';
type MarketTab = 'browse' | 'mine';
type MarketBrowse = 'players' | 'system' | 'recycle';
type MarketFilter = 'todo' | 'listings' | 'bids' | 'ended';
type AllianceTab = 'hall' | 'mine';
type AllianceMineTab = 'overview' | 'members' | 'activity' | 'reports' | 'shop';
type AllianceHallFilter = 'all' | 'open' | 'approval' | 'war' | 'mine';
type MailTab = 'inbox' | 'sent';
type SheetKind = 'bounty-post' | 'market-sell' | 'market-recycle' | 'mail-compose' | 'alliance-create' | 'alliance-chat';

const PAGE_TITLES: Record<PlatformPage, string> = { bounty: '悬赏平台', market: '玩家市场', alliance: '联盟', mail: '邮箱' };
const BOUNTY_TABS: Record<BountyTab, string> = { hall: '悬赏大厅', mine: '我的悬赏' };
const MARKET_TABS: Record<MarketTab, string> = { browse: '交易行', mine: '我的交易' };
const ALLIANCE_TABS: Record<AllianceTab, string> = { hall: '联盟大厅', mine: '我的联盟' };
const ALLIANCE_MINE_TABS: Record<AllianceMineTab, string> = { overview: '概览', members: '成员', activity: '活动', reports: '战报', shop: '商店' };
const ALLIANCE_HALL_FILTERS: Record<AllianceHallFilter, string> = { all: '全部', open: '开放加入', approval: '需要审核', war: '宣战中', mine: '我的联盟' };
const MAIL_TABS: Record<MailTab, string> = { inbox: '收件箱', sent: '已寄出' };
const BOUNTY_FILTERS: Record<BountyFilter, string> = { all: '全部', posted: '我发布的', accepted: '我接取的', history: '历史' };
const MARKET_FILTERS: Record<MarketFilter, string> = { todo: '待处理', listings: '我上架的', bids: '我的出价', ended: '已结束' };
const ROLE_NAMES: Record<AllianceRole, string> = { leader: '盟主', officer: '副盟主', member: '成员' };
const REPORT_KIND_NAMES: Record<string, string> = { league: '联赛', war: '宣战', boss: 'Boss', dividend: '分红' };

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}

function button(text: string, action: () => void, cls = 'platform-btn'): HTMLButtonElement {
  const el = node('button', cls, text);
  el.type = 'button';
  el.onclick = action;
  return el;
}

function positiveInt(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const value = Number(text.trim());
  return Number.isSafeInteger(value) && value >= 1 ? value : null;
}

function nonNegativeInt(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const value = Number(text.trim());
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function stackName(stack: BagStack): string {
  return enhanceName(ITEMS[stack.item].name, stack.enhance ?? 0);
}

interface RecycleTarget {
  index: number;
  item: ItemId;
  count: number;
  expectedCount: number;
  expectedEnhance: number;
  expectedGem?: GemId;
}

function stackSummary(stack: BagStack): string {
  const extra = [
    stack.enhance ? `+${stack.enhance}` : '',
    stack.gem ? '已镶宝石' : '',
    stack.affixes?.length ? `${stack.affixes.length} 条符文` : '',
  ].filter(Boolean).join(' · ');
  const count = stack.count > 1 ? `×${stack.count}` : '';
  return `${ITEMS[stack.item].name}${count}${extra ? `（${extra}）` : ''}`;
}

function rewardLine(rewardGold: number, rewardItem?: BagStack): HTMLElement {
  const row = node('div', 'platform-reward');
  if (rewardGold > 0) {
    const gold = node('span', 'platform-reward-item');
    gold.append(itemIcon('gold'), document.createTextNode(`${rewardGold}`));
    row.append(gold);
  }
  if (rewardItem) {
    const item = node('span', 'platform-reward-item');
    item.append(itemIcon(rewardItem.item), document.createTextNode(stackSummary(rewardItem)));
    row.append(item);
  }
  if (!row.childElementCount) row.append(node('span', 'platform-muted', '无奖励'));
  return row;
}

function timeLeft(until: number, now: number): string {
  const left = until - now;
  if (left <= 0) return '已到期';
  const minutes = Math.ceil(left / 60000);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} 小时 ${rest} 分` : `${hours} 小时`;
}

function clockTime(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function dateTime(at: number): string {
  const d = new Date(at);
  return `${d.getMonth() + 1}/${d.getDate()} ${clockTime(at)}`;
}

function tag(text: string, cls = ''): HTMLElement {
  return node('span', `platform-tag${cls ? ' ' + cls : ''}`, text);
}

/** 悬赏、玩家市场、联盟和邮箱共用一套双页签面板，发布/上架/写信统一收进右上角按钮与弹层。 */
export class PlatformPanel {
  private readonly dialog = node('dialog', 'game-panel story-dialog platform-panel');
  private readonly content = node('div', 'platform-content');
  private readonly title = node('h2', 'panel-title', PAGE_TITLES.market);
  private readonly headerActions = node('div', 'platform-header-actions');
  private readonly closeButton = button('', () => this.close(), 'panel-close');
  private readonly message = node('div', 'platform-message');

  private readonly sheetLayer = node('div', 'platform-sheet-layer');
  private readonly sheetTitle = node('h3', 'platform-sheet-title', '');
  private readonly sheetBody = node('div', 'platform-sheet-body');
  private readonly sheetMessage = node('div', 'platform-message');
  private sheetKind: SheetKind | null = null;
  private sheetBuilder: (() => void) | null = null;

  private page: PlatformPage = 'market';
  private bountyTab: BountyTab = 'hall';
  private bountyFilter: BountyFilter = 'all';
  private marketTab: MarketTab = 'browse';
  private marketBrowse: MarketBrowse = 'players';
  private marketFilter: MarketFilter = 'todo';
  private allianceTab: AllianceTab = 'hall';
  private allianceMineTab: AllianceMineTab = 'overview';
  private allianceHallFilter: AllianceHallFilter = 'all';
  private allianceSearch = '';
  private allianceTabTouched = false;
  private hallList: HTMLElement | null = null;
  private mailTab: MailTab = 'inbox';

  private market: MarketState | null = null;
  private bounty: BountyState | null = null;
  private alliance: AllianceState | null = null;
  private mail: MailState | null = null;
  private messageTimer?: number;

  private bountyKind: BountyKind = 'collect';
  private bountyDraft = { title: '', description: '', targetName: '', item: '', required: '1', rewardGold: '', rewardItemIndex: '' };
  private sellDraft = { slot: null as number | null, count: '1', price: '' };
  private recycleDraft = { index: null as number | null, count: '1' };
  private recycleConfirm: RecycleTarget | null = null;
  private offerDrafts = new Map<string, string>();
  private allianceDraft = {
    name: '', tag: '', motto: '', joinMode: 'open' as AllianceJoinMode,
    donate: '', chat: '', target: '', applyNote: '',
  };
  private mailDraft = { toName: '', text: '', gold: '', itemIndexes: [] as number[] };

  private allianceTrackedId: number | null = null;
  private allianceSeenChatId = 0;
  private allianceCountedChatId = 0;
  private allianceUnread = 0;

  constructor(
    private readonly hud: PanelHud,
    private readonly send: (msg: PlatformClientMsg) => boolean,
    private readonly getBag: () => Bag | null,
  ) {
    this.dialog.id = 'platform-panel';
    this.dialog.setAttribute('aria-labelledby', 'platform-title');
    const header = node('header', 'panel-header platform-header');
    this.title.id = 'platform-title';
    this.closeButton.append(uiIcon('close'));
    header.append(this.title, this.headerActions, this.closeButton);
    this.message.setAttribute('role', 'status');

    this.sheetLayer.hidden = true;
    const backdrop = node('div', 'platform-sheet-backdrop');
    backdrop.onclick = () => this.closeSheet();
    const sheet = node('section', 'platform-sheet');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    const sheetHead = node('header', 'platform-sheet-head');
    const sheetClose = button('', () => this.closeSheet(), 'panel-close');
    sheetClose.ariaLabel = '关闭表单';
    sheetClose.append(uiIcon('close'));
    sheetHead.append(this.sheetTitle, sheetClose);
    this.sheetMessage.setAttribute('role', 'status');
    sheet.append(sheetHead, this.sheetBody, this.sheetMessage);
    this.sheetLayer.append(backdrop, sheet);

    this.dialog.append(header, this.content, this.message, this.sheetLayer);
    this.dialog.addEventListener('cancel', event => {
      event.preventDefault();
      if (this.sheetKind) this.closeSheet();
      else this.close();
    });
    this.dialog.addEventListener('keydown', event => event.stopPropagation());
    document.body.append(this.dialog);
  }

  get open(): boolean { return this.dialog.open; }

  show(page: PlatformPage = this.page): void {
    if (this.open) {
      this.resetTabForPage(page);
      this.closeSheet();
      this.page = page;
      this.clearMessage();
      this.content.scrollTop = 0;
      this.render();
      this.requestSync();
      return;
    }
    this.hud.onBeforePanelOpen?.();
    this.hud.hideItemTooltip();
    this.hud.closePanels();
    this.page = page;
    this.resetTabForPage(page);
    this.clearMessage();
    this.content.scrollTop = 0;
    this.dialog.showModal();
    this.hud.setExternalPanel(true);
    this.render();
    this.requestSync();
  }

  close(): void {
    if (!this.open) return;
    this.closeSheet();
    this.request({ t: 'platform', op: 'close' });
    this.dialog.close();
    this.hud.setExternalPanel(false);
  }

  dispose(): void {
    if (this.messageTimer !== undefined) window.clearTimeout(this.messageTimer);
    this.messageTimer = undefined;
    if (this.open) {
      this.request({ t: 'platform', op: 'close' });
      this.dialog.close();
    }
    this.dialog.remove();
  }

  setMarket(state: MarketState): void {
    this.market = state;
    if (this.open && this.page === 'market') this.render();
  }

  setBounty(state: BountyState): void {
    this.bounty = state;
    if (this.open && this.page === 'bounty') this.render();
  }

  setAlliance(state: AllianceState): void {
    const my = state.my;
    const latest = my ? my.chat.reduce((max, line) => Math.max(max, line.id), 0) : 0;
    if (!my) {
      this.allianceTrackedId = null;
      this.allianceSeenChatId = 0;
      this.allianceCountedChatId = 0;
      this.allianceUnread = 0;
    } else if (this.allianceTrackedId !== my.id) {
      this.allianceTrackedId = my.id;
      this.allianceSeenChatId = latest;
      this.allianceCountedChatId = latest;
      this.allianceUnread = 0;
    } else if (latest > this.allianceCountedChatId) {
      if (this.open && this.sheetKind === 'alliance-chat') {
        this.allianceSeenChatId = latest;
        this.allianceCountedChatId = latest;
        this.allianceUnread = 0;
      } else {
        const unseen = my.chat.filter(line => line.id > this.allianceCountedChatId).length;
        this.allianceUnread = Math.min(99, this.allianceUnread + unseen);
        this.allianceCountedChatId = latest;
      }
    }
    this.alliance = state;
    if (this.open) {
      if (this.page === 'alliance') {
        if (!this.allianceTabTouched) this.allianceTab = my ? 'mine' : 'hall';
        this.render();
      }
      if (this.sheetKind === 'alliance-chat') {
        if (!my) this.closeSheet();
        else this.rebuildSheet();
      }
    }
  }

  setMail(state: MailState): void {
    this.mail = state;
    if (this.open && this.page === 'mail') this.render();
  }

  inventoryChanged(): void {
    if (!this.open) return;
    if (this.sheetKind === 'market-sell' || this.sheetKind === 'mail-compose' || this.sheetKind === 'bounty-post') {
      this.rebuildSheet();
    } else if (this.sheetKind === 'market-recycle') {
      if (!this.recycleTargetMatches(this.recycleConfirm)) {
        this.closeSheet();
        this.showMessage('物品已变化，请重新选择。', true);
      }
    }
    if (this.page === 'market' && this.marketTab === 'browse' && this.marketBrowse === 'recycle') {
      this.validateRecycleDraft();
      this.render();
    }
  }

  error(reason: PlatformErrorReason): void {
    this.showMessage(PLATFORM_ERRORS[reason] ?? '操作没有成功。', true);
  }

  notice(text: string): void {
    this.showMessage(text, false);
  }

  private request(msg: PlatformClientMsg): boolean {
    if (this.send(msg)) return true;
    this.showMessage('连接已断开，请重新进入。', true);
    return false;
  }

  private requestSync(): void {
    if (this.page === 'mail') this.request({ t: 'mail', op: 'sync' });
    else this.request({ t: 'platform', op: 'sync' });
  }

  private resetTabForPage(page: PlatformPage): void {
    if (page === 'bounty') { this.bountyTab = 'hall'; this.bountyFilter = 'all'; }
    else if (page === 'market') {
      this.marketTab = 'browse'; this.marketBrowse = 'players'; this.marketFilter = 'todo';
      this.recycleDraft = { index: null, count: '1' };
      this.recycleConfirm = null;
    }
    else if (page === 'alliance') {
      this.allianceTabTouched = false;
      this.allianceTab = this.alliance?.my ? 'mine' : 'hall';
    } else if (page === 'mail') this.mailTab = 'inbox';
  }

  private clearMessage(): void {
    this.message.textContent = '';
    this.message.classList.remove('error');
    this.sheetMessage.textContent = '';
    this.sheetMessage.classList.remove('error');
  }

  private showMessage(text: string, error: boolean): void {
    for (const el of [this.message, this.sheetMessage]) {
      el.textContent = text;
      el.classList.toggle('error', error);
    }
    if (this.messageTimer !== undefined) window.clearTimeout(this.messageTimer);
    this.messageTimer = window.setTimeout(() => {
      this.clearMessage();
      this.messageTimer = undefined;
    }, 4600);
  }

  private openSheet(kind: SheetKind, title: string, builder: () => void): void {
    this.sheetKind = kind;
    this.sheetBuilder = builder;
    this.sheetTitle.textContent = title;
    this.clearMessage();
    this.sheetLayer.hidden = false;
    builder();
    this.sheetBody.scrollTop = 0;
    const focus = this.sheetBody.querySelector<HTMLElement>('input, textarea, select');
    focus?.focus({ preventScroll: true });
  }

  private rebuildSheet(): void {
    if (!this.sheetKind || !this.sheetBuilder) return;
    const scroll = this.sheetBody.scrollTop;
    this.sheetBuilder();
    this.sheetBody.scrollTop = scroll;
  }

  private closeSheet(): void {
    if (!this.sheetKind) {
      this.sheetLayer.hidden = true;
      return;
    }
    if (this.sheetKind === 'alliance-chat' && this.alliance?.my) {
      this.allianceSeenChatId = this.alliance.my.chat.reduce((max, line) => Math.max(max, line.id), 0);
      this.allianceCountedChatId = Math.max(this.allianceCountedChatId, this.allianceSeenChatId);
      this.allianceUnread = 0;
    }
    if (this.sheetKind === 'market-recycle') this.recycleConfirm = null;
    this.sheetKind = null;
    this.sheetBuilder = null;
    this.sheetLayer.hidden = true;
    this.sheetBody.replaceChildren();
    this.sheetMessage.textContent = '';
    if (this.open) this.render();
  }

  private captureFocus(): { key: string; start: number | null; end: number | null } | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement)) return null;
    const key = active.dataset.draft;
    if (!key || !this.content.contains(active)) return null;
    return {
      key,
      start: active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active.selectionStart : null,
      end: active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active.selectionEnd : null,
    };
  }

  private restoreFocus(saved: { key: string; start: number | null; end: number | null } | null): void {
    if (!saved) return;
    const el = this.content.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[data-draft="${saved.key}"]`);
    if (!el) return;
    el.focus();
    if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && saved.start !== null && saved.end !== null) {
      el.setSelectionRange(saved.start, saved.end);
    }
  }

  private draftInput(key: string, value: string, onInput: (value: string) => void, placeholder: string, type = 'text'): HTMLInputElement {
    const el = node('input', 'platform-input');
    el.type = type;
    el.value = value;
    el.placeholder = placeholder;
    el.dataset.draft = key;
    if (type === 'number') { el.min = '1'; el.inputMode = 'numeric'; }
    el.oninput = () => onInput(el.value);
    return el;
  }

  private draftArea(key: string, value: string, onInput: (value: string) => void, placeholder: string, maxLength: number): HTMLTextAreaElement {
    const el = node('textarea', 'platform-input platform-textarea');
    el.value = value;
    el.placeholder = placeholder;
    el.maxLength = maxLength;
    el.dataset.draft = key;
    el.oninput = () => onInput(el.value);
    return el;
  }

  private selectInput(
    key: string, value: string, options: { value: string; label: string; disabled?: boolean }[],
    onChange: (value: string) => void,
  ): HTMLSelectElement {
    const el = node('select', 'platform-input platform-select');
    el.dataset.draft = key;
    for (const option of options) {
      const item = document.createElement('option');
      item.value = option.value;
      item.textContent = option.label;
      item.disabled = option.disabled === true;
      el.append(item);
    }
    el.value = value;
    el.onchange = () => onChange(el.value);
    return el;
  }

  private field(labelText: string, control: HTMLElement): HTMLLabelElement {
    const wrap = node('label', 'platform-field', '');
    wrap.append(document.createTextNode(labelText), control);
    return wrap;
  }

  private segmented<T extends string>(
    options: { value: T; label: string }[], current: T, select: (value: T) => void,
  ): HTMLElement {
    const bar = node('div', 'platform-segmented');
    for (const option of options) {
      const b = button(option.label, () => select(option.value), 'platform-seg');
      b.dataset.seg = option.value;
      b.setAttribute('aria-pressed', String(option.value === current));
      bar.append(b);
    }
    return bar;
  }

  private tabs<T extends string>(defs: Record<T, string>, current: T, select: (tab: T) => void): HTMLElement {
    const nav = node('nav', 'platform-tabs');
    for (const key of Object.keys(defs) as T[]) {
      const b = button(defs[key], () => select(key), 'platform-tab');
      b.dataset.tab = key;
      b.setAttribute('aria-pressed', String(key === current));
      nav.append(b);
    }
    return nav;
  }

  private chips<T extends string>(defs: Record<T, string>, current: T, counts: Partial<Record<T, number>>, select: (value: T) => void): HTMLElement {
    const row = node('div', 'platform-chip-row');
    for (const key of Object.keys(defs) as T[]) {
      const count = counts[key];
      const b = button(`${defs[key]}${count !== undefined ? ` ${count}` : ''}`, () => select(key), 'platform-chip');
      b.dataset.filter = key;
      b.setAttribute('aria-pressed', String(key === current));
      row.append(b);
    }
    return row;
  }

  private empty(text: string): HTMLElement {
    return node('p', 'platform-empty', text);
  }

  private render(): void {
    if (!this.open) return;
    const saved = this.captureFocus();
    const scroll = this.content.scrollTop;
    const title = PAGE_TITLES[this.page];
    this.title.textContent = title;
    this.closeButton.ariaLabel = `关闭${title}`;
    this.dialog.dataset.page = this.page;
    this.renderHeader();
    this.content.replaceChildren();
    if (this.page === 'market') this.renderMarket();
    else if (this.page === 'bounty') this.renderBounty();
    else if (this.page === 'alliance') this.renderAlliance();
    else this.renderMail();
    this.content.scrollTop = scroll;
    this.restoreFocus(saved);
  }

  private renderHeader(): void {
    this.headerActions.replaceChildren();
    if (this.page === 'bounty') {
      this.headerActions.append(button('发布悬赏', () => this.openBountySheet(), 'platform-btn primary small'));
    } else if (this.page === 'market') {
      this.headerActions.append(button('上架物品', () => this.openMarketSellSheet(), 'platform-btn primary small'));
    } else if (this.page === 'mail') {
      this.headerActions.append(button('写信', () => this.openMailComposeSheet(), 'platform-btn primary small'));
    } else if (this.page === 'alliance') {
      if (!this.alliance?.my) {
        this.headerActions.append(button('创建联盟', () => this.openAllianceCreateSheet(), 'platform-btn primary small'));
      } else {
        const channel = button('联盟频道', () => this.openAllianceChat(), 'platform-btn small platform-channel-btn');
        if (this.allianceUnread > 0) {
          channel.append(node('span', 'platform-tab-badge', this.allianceUnread > 99 ? '99+' : String(this.allianceUnread)));
        }
        this.headerActions.append(channel);
      }
    }
  }

  // ───────────────────────────── 悬赏 ─────────────────────────────

  private renderBounty(): void {
    const page = node('div', 'platform-page');
    page.append(this.tabs(BOUNTY_TABS, this.bountyTab, tab => {
      this.bountyTab = tab;
      this.content.scrollTop = 0;
      this.render();
    }));
    const body = node('div', 'platform-body');
    if (!this.bounty) body.append(this.empty('正在载入悬赏…'));
    else if (this.bountyTab === 'hall') this.renderBountyHall(body, this.bounty);
    else this.renderBountyMine(body, this.bounty);
    page.append(body);
    this.content.append(page);
  }

  private renderBountyHall(body: HTMLElement, state: BountyState): void {
    body.append(node('p', 'platform-note', '击杀悬赏与材料委托都在这里接取；完成后奖励通过邮箱发放。同联盟、同队成员之间不能接取击杀悬赏。'));
    if (!state.bounties.length) {
      body.append(this.empty('大厅暂时没有悬赏，点右上角「发布悬赏」挂出第一单。'));
      return;
    }
    const list = node('div', 'platform-list');
    for (const bounty of state.bounties) list.append(this.bountyCard(bounty, state.serverNow));
    body.append(list);
  }

  private renderBountyMine(body: HTMLElement, state: BountyState): void {
    const merged = new Map<number, BountyView>();
    for (const b of [...state.mine, ...state.accepted, ...state.history]) merged.set(b.id, b);
    const all = [...merged.values()].sort((a, b) => b.createdAt - a.createdAt);
    body.append(this.chips(BOUNTY_FILTERS, this.bountyFilter, {
      all: all.length, posted: state.mine.length, accepted: state.accepted.length, history: state.history.length,
    }, filter => {
      this.bountyFilter = filter;
      this.content.scrollTop = 0;
      this.render();
    }));
    const listData = this.bountyFilter === 'all' ? all
      : this.bountyFilter === 'posted' ? state.mine
      : this.bountyFilter === 'accepted' ? state.accepted
      : state.history;
    if (!listData.length) {
      body.append(this.empty(this.bountyFilter === 'posted' ? '你还没有发布过悬赏。'
        : this.bountyFilter === 'accepted' ? '你还没有接取过悬赏。'
        : this.bountyFilter === 'history' ? '还没有已结束的悬赏记录。' : '这里还没有记录。'));
      return;
    }
    const list = node('div', 'platform-list');
    for (const bounty of listData) list.append(this.bountyCard(bounty, state.serverNow));
    body.append(list);
  }

  private bountyCard(b: BountyView, now: number): HTMLElement {
    const card = node('article', `platform-card${b.mine ? ' mine' : ''}`);
    const top = node('div', 'platform-card-top');
    const badge = node('span', 'platform-alliance-badge', b.kind === 'kill' ? '杀' : '材');
    const main = node('div', 'platform-card-main');
    const title = node('div', 'platform-card-title');
    title.append(tag(b.kind === 'kill' ? '击杀' : '收集', b.kind === 'kill' ? 'danger' : 'good'), document.createTextNode(b.title));
    if (b.mine) title.append(tag('我发布的', 'mine'));
    if (b.acceptedByMe) title.append(tag('我接取的', 'primary'));
    if (b.status === 'open') title.append(tag('可接取', 'good'));
    else if (b.status === 'accepted') title.append(tag('进行中', 'primary'));
    else if (b.status === 'completed') title.append(tag('已完成', 'muted'));
    else if (b.status === 'cancelled') title.append(tag('已撤回', 'muted'));
    else title.append(tag('已过期', 'muted'));
    main.append(title);
    if (b.description) main.append(node('p', 'platform-note', b.description));
    const requirement = node('div', 'platform-card-meta');
    if (b.kind === 'kill') {
      requirement.textContent = `目标玩家：${b.targetName ?? '—'} · 发布者 ${b.creatorName} · 剩余 ${timeLeft(b.expiresAt, now)}`;
    } else {
      requirement.append(document.createTextNode(`收集 ${b.item ? ITEMS[b.item].name : '—'} ×${b.required ?? 0} · 发布者 ${b.creatorName} · 剩余 ${timeLeft(b.expiresAt, now)}`));
    }
    main.append(requirement);
    if (b.acceptorName && b.status === 'accepted') main.append(node('div', 'platform-card-meta', `接取者：${b.acceptorName}`));
    if (b.completedBy) main.append(node('div', 'platform-card-meta', `完成者：${b.completedBy}`));
    top.append(badge, main);
    const reward = rewardLine(b.rewardGold, b.rewardItem);
    const actions = node('div', 'platform-card-actions');
    if (b.status === 'open') {
      if (b.mine) {
        if (b.canCancel) actions.append(button('撤回悬赏', () => this.request({ t: 'bounty', op: 'cancel', id: b.id }), 'platform-btn small danger'));
      } else if (b.canAccept) {
        actions.append(button('接取悬赏', () => this.request({ t: 'bounty', op: 'accept', id: b.id }), 'platform-btn primary small'));
      } else {
        const blocked = button('暂不可接取', () => {}, 'platform-btn small');
        blocked.disabled = true;
        blocked.title = '同联盟、同队、冷却中或同时接取数量已达上限。';
        actions.append(blocked);
      }
    } else if (b.status === 'accepted' && b.acceptedByMe) {
      if (b.canSubmit) actions.append(button('交付委托', () => this.request({ t: 'bounty', op: 'submit', id: b.id }), 'platform-btn primary small'));
      if (b.canAbandon) actions.append(button('放弃委托', () => this.request({ t: 'bounty', op: 'abandon', id: b.id }), 'platform-btn small'));
    } else if (b.status === 'accepted' && b.mine) {
      actions.append(node('span', 'platform-muted', '等待接取者完成。'));
    }
    card.append(top, reward, actions);
    return card;
  }

  private openBountySheet(): void {
    this.openSheet('bounty-post', '发布悬赏', () => this.buildBountySheet());
  }

  private buildBountySheet(): void {
    this.sheetBody.replaceChildren();
    const kindBar = this.segmented([
      { value: 'collect' as BountyKind, label: '材料委托' },
      { value: 'kill' as BountyKind, label: '击杀悬赏' },
    ], this.bountyKind, kind => {
      this.bountyKind = kind;
      this.buildBountySheet();
    });
    const form = node('div', 'platform-form');
    form.append(this.field('悬赏类型', kindBar));
    form.append(this.field('标题', this.draftInput('bounty-title', this.bountyDraft.title, v => this.bountyDraft.title = v, `不超过 ${BOUNTY_TITLE_MAX} 字`)));
    const titleInput = form.querySelector<HTMLInputElement>('[data-draft="bounty-title"]')!;
    titleInput.maxLength = BOUNTY_TITLE_MAX;
    form.append(this.field('说明（可选）', this.draftArea('bounty-desc', this.bountyDraft.description, v => this.bountyDraft.description = v, `不超过 ${BOUNTY_DESC_MAX} 字`, BOUNTY_DESC_MAX)));
    if (this.bountyKind === 'kill') {
      form.append(this.field('目标玩家名', this.draftInput('bounty-target', this.bountyDraft.targetName, v => this.bountyDraft.targetName = v, '要击杀的玩家角色名')));
      form.append(node('p', 'platform-note', '目标需为野外可交战的敌方玩家；实际击杀后奖励会通过邮箱发给接取者。同联盟、同队击杀不计。'));
    } else {
      const options = [{ value: '', label: '选择要收集的材料' }, ...ITEM_IDS
        .filter(id => id !== 'gold' && !ITEMS[id].runeDrop && !ITEMS[id].slot)
        .map(id => ({ value: id, label: ITEMS[id].name }))];
      const itemSelect = this.selectInput('bounty-item', options.some(o => o.value === this.bountyDraft.item) ? this.bountyDraft.item : '', options, v => {
        this.bountyDraft.item = v;
      });
      const row = node('div', 'platform-form-row');
      row.append(this.field('需要收集', itemSelect), this.field('数量', this.draftInput('bounty-required', this.bountyDraft.required, v => this.bountyDraft.required = v, '数量', 'number')));
      form.append(row);
      form.append(node('p', 'platform-note', '发布时不要求你背包里已有该材料，但接取者交付时需要自备足量材料。'));
    }
    const bag = this.getBag();
    const owned = (bag?.slots ?? []).map((stack, index) => ({ stack, index }))
      .filter((entry): entry is { stack: BagStack; index: number } => !!entry.stack);
    if (this.bountyDraft.rewardItemIndex && !owned.some(entry => String(entry.index) === this.bountyDraft.rewardItemIndex)) {
      this.bountyDraft.rewardItemIndex = '';
    }
    const rewardItemOptions = [
      { value: '', label: owned.length ? '不附加物品' : '背包里没有可附加的物品' },
      ...owned.map(entry => ({ value: String(entry.index), label: stackSummary(entry.stack) })),
    ];
    const rewardRow = node('div', 'platform-form-row');
    rewardRow.append(
      this.field('赏金（金币，可填 0）', this.draftInput('bounty-reward-gold', this.bountyDraft.rewardGold, v => this.bountyDraft.rewardGold = v, '0', 'number')),
      this.field('附加奖励物品（可选）', this.selectInput('bounty-reward-item', this.bountyDraft.rewardItemIndex, rewardItemOptions, v => {
        this.bountyDraft.rewardItemIndex = v;
      })),
    );
    form.append(rewardRow);
    form.append(node('p', 'platform-note', '赏金和附加奖励发布时会先冻结；委托完成、撤回或过期后都通过邮箱结算。'));
    const actions = node('div', 'platform-sheet-actions');
    actions.append(
      button('取消', () => this.closeSheet(), 'platform-btn'),
      button('发布悬赏', () => this.submitBounty(), 'platform-btn primary'),
    );
    form.append(actions);
    this.sheetBody.append(form);
  }

  private submitBounty(): void {
    const draft = this.bountyDraft;
    const title = draft.title.trim();
    if (!title) return this.showMessage('请填写悬赏标题。', true);
    const rewardGold = draft.rewardGold.trim() === '' ? 0 : nonNegativeInt(draft.rewardGold);
    if (rewardGold === null) return this.showMessage('赏金需要是非负整数。', true);
    const rewardItemIndex = draft.rewardItemIndex === '' ? undefined : Number(draft.rewardItemIndex);
    if (rewardGold < 1 && rewardItemIndex === undefined) return this.showMessage('赏金和附加奖励至少填写一项。', true);
    const msg: Extract<PlatformClientMsg, { t: 'bounty'; op: 'create' }> = {
      t: 'bounty', op: 'create', kind: this.bountyKind, title, description: draft.description.trim(), rewardGold,
      ...(rewardItemIndex !== undefined ? { rewardItemIndex } : {}),
    };
    if (this.bountyKind === 'kill') {
      const targetName = draft.targetName.trim();
      if (!targetName) return this.showMessage('请填写目标玩家名。', true);
      msg.targetName = targetName;
    } else {
      const required = positiveInt(draft.required);
      if (!draft.item || !ITEM_IDS.includes(draft.item as ItemId) || required === null) return this.showMessage('请选择材料并填写有效数量。', true);
      msg.item = draft.item as ItemId;
      msg.required = required;
    }
    if (!this.request(msg)) return;
    this.bountyDraft = { title: '', description: '', targetName: '', item: '', required: '1', rewardGold: '', rewardItemIndex: '' };
    this.closeSheet();
  }

  // ───────────────────────────── 市场 ─────────────────────────────

  private renderMarket(): void {
    const page = node('div', 'platform-page');
    page.append(this.tabs(MARKET_TABS, this.marketTab, tab => {
      this.marketTab = tab;
      this.content.scrollTop = 0;
      this.render();
    }));
    const body = node('div', 'platform-body');
    if (!this.market) body.append(this.empty('正在载入市场行情…'));
    else if (this.marketTab === 'browse') this.renderMarketBrowse(body, this.market);
    else this.renderMarketMine(body, this.market);
    page.append(body);
    this.content.append(page);
  }

  private renderMarketBrowse(body: HTMLElement, state: MarketState): void {
    const head = node('div', 'platform-section-head');
    const text = node('div', 'platform-head-text');
    const note = this.marketBrowse === 'recycle'
      ? '系统回收价按物品基础回收价结算，远低于玩家交易价格；强化、宝石和符文不增值，镶嵌的宝石会退回行囊。'
      : this.marketBrowse === 'system'
        ? '系统补给按物品原价出售，不参与手续费、成交税和砍价。'
        : `卖家手续费 ${state.feePercent}% · 买家成交税 ${state.taxPercent}% · 上架免费 · 成交货款与退回物品通过邮箱投递。`;
    text.append(node('p', 'platform-note', note));
    const mode = this.segmented([
      { value: 'players' as MarketBrowse, label: '玩家上架' },
      { value: 'system' as MarketBrowse, label: '系统补给' },
      { value: 'recycle' as MarketBrowse, label: '系统回收' },
    ], this.marketBrowse, value => {
      this.marketBrowse = value;
      this.content.scrollTop = 0;
      this.render();
    });
    head.append(text, mode);
    body.append(head);
    if (this.marketBrowse === 'system') {
      this.renderSystemSupply(body, state);
      return;
    }
    if (this.marketBrowse === 'recycle') {
      this.renderSystemRecycle(body);
      return;
    }
    if (!state.listings.length) {
      body.append(this.empty('交易行暂时没有玩家上架的商品，点右上角「上架物品」挂出第一件吧。'));
      return;
    }
    const list = node('div', 'platform-list');
    for (const listing of state.listings) {
      const card = node('article', 'platform-card');
      const top = node('div', 'platform-card-top');
      const icon = node('span', 'platform-item-icon');
      icon.append(itemIcon(listing.stack.item));
      const info = node('div', 'platform-card-main');
      const title = node('div', 'platform-card-title');
      title.append(document.createTextNode(stackName(listing.stack)), node('span', 'platform-count', `×${listing.stack.count}`));
      if (listing.mine) title.append(tag('我的', 'mine'));
      const meta = node('div', 'platform-card-meta');
      meta.textContent = `卖家 ${listing.sellerName} · 剩余 ${timeLeft(listing.expiresAt, state.serverNow)}`;
      info.append(title, meta);
      top.append(icon, info);
      const priceRow = node('div', 'platform-price-row');
      const price = node('span', 'platform-price');
      price.append(itemIcon('gold'), document.createTextNode(`${listing.price}`));
      priceRow.append(price, node('span', 'platform-price-detail', `买家付 ${listing.buyerPays}（含税）· 卖家到手 ${listing.sellerGets}`));
      const actions = node('div', 'platform-card-actions');
      if (listing.mine) {
        actions.append(node('span', 'platform-muted', '这是你上架的商品，可在「我的交易 · 我上架的」里下架。'));
      } else {
        actions.append(button('直接购买', () => this.request({ t: 'market', op: 'buy', id: listing.id }), 'platform-btn primary'));
        const key = `market-offer-${listing.id}`;
        const input = this.draftInput(key, this.offerDrafts.get(key) ?? '', v => this.offerDrafts.set(key, v), '出价（不含税）', 'number');
        const offerBtn = button('出价', () => {
          const priceOffer = positiveInt(this.offerDrafts.get(key) ?? '');
          if (priceOffer === null || priceOffer > MARKET_MAX_PRICE) return this.showMessage('请输入有效金币数。', true);
          if (priceOffer > listing.price) return this.showMessage('出价不能高于当前标价。', true);
          if (this.request({ t: 'market', op: 'offer', id: listing.id, price: priceOffer })) {
            this.offerDrafts.delete(key);
            input.value = '';
          }
        });
        const inline = node('div', 'platform-inline');
        inline.append(input, offerBtn);
        actions.append(inline);
      }
      card.append(top, priceRow, actions);
      list.append(card);
    }
    body.append(list);
  }

  private renderSystemSupply(body: HTMLElement, state: MarketState): void {
    body.append(node('p', 'platform-note', '系统只保留基础补给；所有玩家上架商品与磋商都在「玩家上架」里。'));
    const grid = node('div', 'platform-supply-grid');
    for (const good of state.systemGoods) {
      const item = ITEMS[good.id];
      const card = node('article', 'platform-card supply');
      const top = node('div', 'platform-card-top');
      const icon = node('span', 'platform-item-icon');
      icon.append(itemIcon(good.id));
      const info = node('div', 'platform-card-main');
      const title = node('div', 'platform-card-title', item.name);
      const meta = node('div', 'platform-card-meta', item.description ?? `基础补给 · 最多堆叠 ${item.stackSize}`);
      info.append(title, meta);
      top.append(icon, info);
      const priceRow = node('div', 'platform-price-row');
      const price = node('span', 'platform-price');
      price.append(itemIcon('gold'), document.createTextNode(`${good.price}`));
      priceRow.append(price, node('span', 'platform-price-detail', '单价'));
      const actions = node('div', 'platform-card-actions');
      actions.append(
        button('买 1 个', () => this.request({ t: 'market', op: 'buySystem', item: good.id, count: 1 }), 'platform-btn primary small'),
        button('买 5 个', () => this.request({ t: 'market', op: 'buySystem', item: good.id, count: 5 }), 'platform-btn small'),
      );
      card.append(top, priceRow, actions);
      grid.append(card);
    }
    body.append(grid);
  }

  private validateRecycleDraft(): void {
    const index = this.recycleDraft.index;
    if (index === null) { this.recycleDraft.count = '1'; return; }
    const stack = this.getBag()?.slots[index];
    if (!stack || systemBuybackPrice(stack.item) === undefined) {
      this.recycleDraft = { index: null, count: '1' };
      return;
    }
    const count = positiveInt(this.recycleDraft.count);
    if (this.recycleDraft.count.trim() === '' || (count !== null && count > stack.count)) this.recycleDraft.count = '1';
  }

  private recycleSelection(): { stack: BagStack; index: number; price: number } | null {
    const index = this.recycleDraft.index;
    if (index === null) return null;
    const stack = this.getBag()?.slots[index];
    if (!stack) return null;
    const price = systemBuybackPrice(stack.item);
    return price === undefined ? null : { stack, index, price };
  }

  private recycleTargetMatches(target: RecycleTarget | null): boolean {
    if (!target) return false;
    const stack = this.getBag()?.slots[target.index];
    return !!stack && stack.item === target.item && stack.count === target.expectedCount &&
      (stack.enhance ?? 0) === target.expectedEnhance && stack.gem === target.expectedGem &&
      target.count >= 1 && target.count <= target.expectedCount && systemBuybackPrice(stack.item) !== undefined;
  }

  private renderSystemRecycle(body: HTMLElement): void {
    this.validateRecycleDraft();
    body.append(node('p', 'platform-note', '选择行囊中的装备或道具卖给系统商人，金币立刻入账。矿石、原木、木柴、原石、宝石和符文不回收；带强化、宝石或符文/词条的装备只按基础价回收，宝石会退回行囊。'));
    const bag = this.getBag();
    if (!bag) {
      body.append(this.empty('正在读取行囊…'));
      return;
    }
    const entries: { stack: BagStack; index: number; price: number }[] = [];
    bag.slots.forEach((stack, index) => {
      if (!stack) return;
      const price = systemBuybackPrice(stack.item);
      if (price !== undefined) entries.push({ stack, index, price });
    });
    if (!entries.length) {
      body.append(this.empty('行囊里没有系统商人会回收的装备或道具。'));
      return;
    }
    const grid = node('div', 'platform-bag-grid platform-recycle-grid');
    for (const { stack, index, price } of entries) {
      const selected = this.recycleDraft.index === index;
      const b = node('button', `platform-bag-slot${selected ? ' selected' : ''}`);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(selected));
      b.setAttribute('aria-label', `${stackName(stack)} ×${stack.count}，系统回收单价 ${price} 金币`);
      b.append(itemIcon(stack.item), node('span', 'platform-bag-label', stackName(stack)),
        node('span', 'platform-bag-count', `×${stack.count}`), node('span', 'platform-bag-price', `${price} 金/件`));
      b.onclick = () => {
        this.recycleDraft = { index, count: '1' };
        this.render();
      };
      grid.append(b);
    }
    body.append(grid);
    const chosen = this.recycleSelection();
    if (!chosen) {
      body.append(node('p', 'platform-muted', '点选物品查看回收价。'));
      return;
    }
    const { stack, index, price } = chosen;
    const card = node('article', 'platform-card platform-recycle-detail');
    const top = node('div', 'platform-card-top');
    const icon = node('span', 'platform-item-icon');
    icon.append(itemIcon(stack.item));
    const info = node('div', 'platform-card-main');
    const title = node('div', 'platform-card-title');
    title.append(document.createTextNode(stackName(stack)), node('span', 'platform-count', `×${stack.count}`));
    if (stack.gem) title.append(tag('宝石退回', 'mine'));
    if (stack.affixes?.length) title.append(tag(`${stack.affixes.length} 条符文`, 'muted'));
    const meta = node('div', 'platform-card-meta');
    meta.textContent = `系统回收单价 ${price} 金币 · 回收价远低于玩家市场`;
    info.append(title, meta);
    top.append(icon, info);
    card.append(top);
    const special = Boolean(stack.gem || stack.affixes?.length || (stack.enhance ?? 0) > 0);
    if (special) card.append(node('p', 'platform-note platform-recycle-warning',
      `强化${stack.enhance ? ` +${stack.enhance}` : ''}、符文和词条不会额外计价${stack.gem ? '；镶嵌的宝石会退回行囊' : ''}，出售后无法找回。`));
    const controls = node('div', 'platform-recycle-controls');
    const readCount = (): number | null => stack.count > 1 ? positiveInt(this.recycleDraft.count) : 1;
    const totalEl = node('div', 'platform-recycle-total');
    const sellBtn = button('卖给系统', () => {}, 'platform-btn primary');
    const updateTotal = (): void => {
      const count = readCount();
      const valid = count !== null && count >= 1 && count <= stack.count;
      totalEl.replaceChildren(document.createTextNode(valid ? `回收 ${count} 件，获得 ` : '输入有效数量后获得 '), itemIcon('gold'),
        document.createTextNode(valid ? `${price * count} 金币` : '—'));
      sellBtn.disabled = !valid;
      sellBtn.textContent = valid ? `卖给系统（+${price * count} 金币）` : '卖给系统';
    };
    if (stack.count > 1) {
      const input = this.draftInput('market-recycle-count', this.recycleDraft.count, value => {
        this.recycleDraft.count = value;
        updateTotal();
      }, '数量', 'number');
      input.max = String(stack.count);
      const all = button('全部', () => {
        this.recycleDraft.count = String(stack.count);
        input.value = this.recycleDraft.count;
        updateTotal();
      }, 'platform-btn small');
      controls.append(this.field('回收数量', input), all);
    } else {
      controls.append(node('span', 'platform-muted', '该格只有 1 件，按基础回收价结算。'));
    }
    sellBtn.onclick = () => {
      const count = readCount();
      if (count === null || count < 1 || count > stack.count) return;
      const target: RecycleTarget = {
        index, item: stack.item, count, expectedCount: stack.count,
        expectedEnhance: stack.enhance ?? 0, ...(stack.gem ? { expectedGem: stack.gem } : {}),
      };
      if (!this.recycleTargetMatches(target)) {
        this.showMessage('物品已变化，请重新选择。', true);
        return;
      }
      this.recycleConfirm = target;
      this.openSheet('market-recycle', '确认卖给系统', () => this.buildRecycleConfirmSheet());
    };
    updateTotal();
    const actions = node('div', 'platform-card-actions');
    actions.append(totalEl, sellBtn);
    card.append(controls, actions);
    body.append(card);
  }

  private buildRecycleConfirmSheet(): void {
    this.sheetBody.replaceChildren();
    const target = this.recycleConfirm;
    const stack = target ? this.getBag()?.slots[target.index] : null;
    if (!target || !stack || !this.recycleTargetMatches(target)) {
      this.sheetBody.append(this.empty('物品已变化，请关闭后重新选择。'));
      const actions = node('div', 'platform-sheet-actions');
      actions.append(button('关闭', () => this.closeSheet(), 'platform-btn'));
      this.sheetBody.append(actions);
      return;
    }
    const price = systemBuybackPrice(target.item) ?? 0;
    const total = price * target.count;
    const form = node('div', 'platform-form');
    const top = node('div', 'platform-card-top');
    const icon = node('span', 'platform-item-icon');
    icon.append(itemIcon(stack.item));
    const info = node('div', 'platform-card-main');
    const title = node('div', 'platform-card-title');
    title.append(document.createTextNode(stackName(stack)), node('span', 'platform-count', `×${target.count}`));
    info.append(title, node('div', 'platform-card-meta', `系统回收单价 ${price} 金币 · 共 ${target.count} 件`));
    top.append(icon, info);
    const summary = node('div', 'platform-recycle-total');
    summary.append(document.createTextNode(`确认卖给系统，获得 `), itemIcon('gold'), document.createTextNode(`${total} 金币？`));
    form.append(top, summary);
    const warnings = [
      '系统回收价远低于玩家交易行，且不会按强化、宝石、符文或词条提高。',
      '确认出售后无法撤回。',
    ];
    if ((stack.enhance ?? 0) > 0) warnings.push(`强化 +${stack.enhance} 会随装备出售，不返还强化消耗。`);
    if (stack.affixes?.length) warnings.push(`装备上的 ${stack.affixes.length} 条符文/词条会随装备一起消失。`);
    if (stack.gem) warnings.push(`镶嵌的${ITEMS[stack.gem].name}会退回行囊。`);
    form.append(node('p', 'platform-note platform-recycle-warning', warnings.join('\n')));
    const actions = node('div', 'platform-sheet-actions');
    const cancel = button('取消', () => this.closeSheet(), 'platform-btn');
    const confirm = button(`确认出售（+${total} 金币）`, () => {
      const current = this.recycleConfirm;
      if (!current || !this.recycleTargetMatches(current)) {
        this.closeSheet();
        this.showMessage('物品已变化，请重新选择。', true);
        return;
      }
      if (!this.request({
        t: 'market', op: 'sellSystem', index: current.index, item: current.item, count: current.count,
        expectedCount: current.expectedCount,
        ...(ITEMS[current.item].slot ? { expectedEnhance: current.expectedEnhance } : {}),
        ...(current.expectedGem ? { expectedGem: current.expectedGem } : {}),
      })) return;
      this.recycleDraft = { index: null, count: '1' };
      this.closeSheet();
    }, 'platform-btn primary');
    actions.append(cancel, confirm);
    form.append(actions);
    this.sheetBody.append(form);
    cancel.focus({ preventScroll: true });
  }

  private threadLive(t: MarketThreadView): boolean {
    const last = t.offers[t.offers.length - 1];
    return t.listingStatus === 'active' && !!last && last.status === 'open';
  }

  private threadBucket(t: MarketThreadView): MarketFilter {
    if (!this.threadLive(t)) return 'ended';
    if (t.pendingForMe) return 'todo';
    return t.myRole === 'buyer' ? 'bids' : 'listings';
  }

  private renderMarketMine(body: HTMLElement, state: MarketState): void {
    const activeListings = state.myListings.filter(l => l.active);
    const endedListings = state.myListings.filter(l => !l.active);
    const buckets: Record<MarketFilter, MarketThreadView[]> = { todo: [], listings: [], bids: [], ended: [] };
    for (const thread of state.threads) buckets[this.threadBucket(thread)].push(thread);
    body.append(this.chips(MARKET_FILTERS, this.marketFilter, {
      todo: buckets.todo.length,
      listings: activeListings.length + buckets.listings.length,
      bids: buckets.bids.length,
      ended: endedListings.length + buckets.ended.length,
    }, filter => {
      this.marketFilter = filter;
      this.content.scrollTop = 0;
      this.render();
    }));

    if (this.marketFilter === 'todo') {
      if (!buckets.todo.length) {
        body.append(this.empty('暂时没有需要你处理的议价。'));
        return;
      }
      const list = node('div', 'platform-list');
      for (const thread of buckets.todo) list.append(this.threadCard(thread));
      body.append(list);
      return;
    }
    if (this.marketFilter === 'listings') {
      if (!activeListings.length && !buckets.listings.length) {
        body.append(this.empty('你还没有上架商品，也没有等待买家回应的议价。'));
        return;
      }
      const list = node('div', 'platform-list');
      if (activeListings.length) {
        list.append(node('h3', 'platform-heading', '在售商品'));
        for (const listing of activeListings) list.append(this.myListingCard(listing, state));
      }
      if (buckets.listings.length) {
        list.append(node('h3', 'platform-heading', '进行中的议价'));
        for (const thread of buckets.listings) list.append(this.threadCard(thread));
      }
      body.append(list);
      return;
    }
    if (this.marketFilter === 'bids') {
      if (!buckets.bids.length) {
        body.append(this.empty('没有正在等待卖家回应的出价。'));
        return;
      }
      const list = node('div', 'platform-list');
      for (const thread of buckets.bids) list.append(this.threadCard(thread));
      body.append(list);
      return;
    }
    if (!endedListings.length && !buckets.ended.length) {
      body.append(this.empty('还没有已结束的交易记录。'));
      return;
    }
    const list = node('div', 'platform-list');
    for (const listing of endedListings) list.append(this.myListingCard(listing, state));
    for (const thread of buckets.ended) list.append(this.threadCard(thread));
    body.append(list);
  }

  private myListingCard(listing: MyMarketListingView, state: MarketState): HTMLElement {
    void state;
    const card = node('article', `platform-card${listing.active ? ' mine' : ''}`);
    const top = node('div', 'platform-card-top');
    const icon = node('span', 'platform-item-icon');
    icon.append(itemIcon(listing.stack.item));
    const info = node('div', 'platform-card-main');
    const title = node('div', 'platform-card-title');
    title.append(document.createTextNode(stackName(listing.stack)), node('span', 'platform-count', `×${listing.stack.count}`));
    if (listing.active) title.append(tag('在售', 'primary'));
    else if (listing.status === 'sold') title.append(tag('已成交', 'good'));
    else if (listing.status === 'cancelled') title.append(tag('已下架', 'muted'));
    else title.append(tag('已过期', 'muted'));
    info.append(title);
    const meta = node('div', 'platform-card-meta');
    meta.textContent = listing.active
      ? `标价 ${listing.price} 金币 · 到手 ${listing.sellerGets} · 剩余 ${timeLeft(listing.expiresAt, state.serverNow)}`
      : `标价 ${listing.price} 金币 · ${listing.status === 'sold' ? '货款已通过邮箱结算' : '物品已退回（背包或邮箱）'}`;
    info.append(meta);
    top.append(icon, info);
    card.append(top);
    if (listing.active) {
      const actions = node('div', 'platform-card-actions');
      actions.append(button('下架并取回', () => this.request({ t: 'market', op: 'cancel', id: listing.id }), 'platform-btn small'));
      card.append(actions);
    }
    return card;
  }

  private threadCard(t: MarketThreadView): HTMLElement {
    const last = t.offers[t.offers.length - 1];
    const live = this.threadLive(t);
    const card = node('article', `platform-card platform-thread${t.pendingForMe ? ' mine' : ''}`);
    if (!last) return card;
    const top = node('div', 'platform-card-top');
    const icon = node('span', 'platform-item-icon');
    icon.append(itemIcon(t.item));
    const info = node('div', 'platform-card-main');
    const title = node('div', 'platform-card-title');
    title.append(document.createTextNode(ITEMS[t.item].name), node('span', 'platform-count', `×${t.count}`), tag(t.myRole === 'seller' ? '我是卖家' : '我是买家', t.myRole === 'seller' ? 'primary' : 'mine'));
    if (t.listingStatus === 'sold') title.append(tag('已成交', 'good'));
    else if (t.listingStatus === 'cancelled') title.append(tag('已下架', 'muted'));
    else if (t.listingStatus === 'expired') title.append(tag('已过期', 'muted'));
    const meta = node('div', 'platform-card-meta');
    meta.textContent = `标价 ${t.listingPrice} 金币 · 卖家 ${t.sellerName} · 买家 ${t.buyerName}`;
    info.append(title, meta);
    top.append(icon, info);
    const thread = node('div', 'platform-chat-thread');
    for (const offer of t.offers) {
      const bubble = node('div', `platform-bubble ${offer.by}${offer.id === last.id && live ? ' current' : ''}`);
      bubble.append(node('div', 'platform-bubble-text', offer.by === 'buyer'
        ? `${offer.byName} 出价 ${offer.price} 金币`
        : `${offer.byName} 还价 ${offer.price} 金币`));
      const status = offer.status === 'accepted' ? '已成交'
        : offer.status === 'declined' ? '已拒绝'
        : offer.status === 'countered' ? '已被新还价覆盖'
        : offer.id === last.id && live ? (t.pendingForMe ? '等待你处理' : '等待对方回应')
        : '已结束';
      bubble.append(node('div', 'platform-bubble-meta', `${clockTime(offer.createdAt)} · ${status}`));
      thread.append(bubble);
    }
    card.append(top, thread);
    const actions = node('div', 'platform-card-actions');
    if (live && last.status === 'open') {
      if (t.pendingForMe) {
        const acceptLabel = t.myRole === 'buyer' ? `接受（付 ${marketTotalCost(last.price)} 金币）` : `接受 ${last.price} 金币`;
        actions.append(
          button(acceptLabel, () => this.request({ t: 'market', op: 'offerAccept', id: last.id }), 'platform-btn primary small'),
          button('拒绝', () => this.request({ t: 'market', op: 'offerDecline', id: last.id }), 'platform-btn small'),
        );
        const key = `thread-counter-${t.id}`;
        const priceInput = this.draftInput(key, this.offerDrafts.get(key) ?? '', v => this.offerDrafts.set(key, v), t.myRole === 'buyer' ? `还价（≤${t.listingPrice}）` : '还价金额', 'number');
        const counter = button('还价', () => {
          const price = positiveInt(this.offerDrafts.get(key) ?? '');
          if (price === null || price > MARKET_MAX_PRICE) return this.showMessage('请输入有效金币数。', true);
          if (t.myRole === 'buyer' && price > t.listingPrice) return this.showMessage('还价不能高于当前标价。', true);
          if (this.request({ t: 'market', op: 'offerCounter', id: last.id, price })) {
            this.offerDrafts.delete(key);
            this.render();
          }
        }, 'platform-btn small');
        actions.append(priceInput, counter);
      } else if (t.myRole === 'buyer' && last.by === 'buyer') {
        actions.append(node('span', 'platform-muted', '等待卖家回应。'), button('撤回出价', () => this.request({ t: 'market', op: 'offerDecline', id: last.id }), 'platform-btn small'));
      } else if (t.myRole === 'seller' && last.by === 'seller') {
        actions.append(node('span', 'platform-muted', '等待买家回应。'));
      }
    } else if (t.listingStatus === 'sold') {
      actions.append(node('span', 'platform-muted', '交易已完成，货款已通过邮箱结算。'));
    } else if (t.listingStatus === 'active') {
      actions.append(node('span', 'platform-muted', '这轮议价已结束，可等待对方重新出价。'));
    } else {
      actions.append(node('span', 'platform-muted', '商品已结束在售。'));
    }
    card.append(actions);
    return card;
  }

  private openMarketSellSheet(): void {
    this.openSheet('market-sell', '上架物品', () => this.buildMarketSellSheet());
  }

  private buildMarketSellSheet(): void {
    this.sheetBody.replaceChildren();
    const state = this.market;
    if (!state) {
      this.sheetBody.append(this.empty('市场行情还没载入，请稍后再试。'));
      return;
    }
    const bag = this.getBag();
    const slots = bag?.slots ?? [];
    if (this.sellDraft.slot !== null && !slots[this.sellDraft.slot]) this.sellDraft.slot = null;
    const owned = slots.map((stack, index) => ({ stack, index }))
      .filter((entry): entry is { stack: BagStack; index: number } => !!entry.stack);
    const form = node('div', 'platform-form');
    form.append(node('p', 'platform-note', '从行囊选择要出售的物品，上架免费，物品先由平台托管 48 小时；成交后货款通过邮箱结算，可随时下架取回。'));
    if (!owned.length) {
      form.append(this.empty('行囊里没有可以上架的东西。'));
    } else {
      const grid = node('div', 'platform-bag-grid');
      for (const { stack, index } of owned) {
        const selected = this.sellDraft.slot === index;
        const b = node('button', `platform-bag-slot${selected ? ' selected' : ''}`);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(selected));
        b.append(itemIcon(stack.item), node('span', 'platform-bag-label', stackName(stack)), node('span', 'platform-bag-count', `×${stack.count}`));
        b.onclick = () => {
          this.sellDraft.slot = index;
          this.sellDraft.count = String(stack.gem || stack.affixes?.length || (stack.enhance ?? 0) > 0 ? stack.count : 1);
          this.buildMarketSellSheet();
        };
        grid.append(b);
      }
      form.append(grid);
    }
    const chosen = this.sellDraft.slot !== null ? slots[this.sellDraft.slot] : null;
    if (!chosen || this.sellDraft.slot === null) {
      form.append(node('p', 'platform-muted', owned.length ? '先点选一件要出售的物品。' : ''));
      const actions = node('div', 'platform-sheet-actions');
      actions.append(button('关闭', () => this.closeSheet(), 'platform-btn'));
      form.append(actions);
      this.sheetBody.append(form);
      return;
    }
    const special = Boolean(chosen.gem || chosen.affixes?.length || (chosen.enhance ?? 0) > 0);
    const preview = node('p', 'platform-note');
    const updatePreview = (): void => {
      const priceValue = positiveInt(this.sellDraft.price);
      preview.textContent = priceValue !== null
        ? `买家需付 ${marketTotalCost(priceValue)} 金币（含 ${state.taxPercent}% 成交税），你成交后到手 ${marketSellerIncome(priceValue)} 金币（扣 ${state.feePercent}% 手续费），货款通过邮箱发放。`
        : `成交税 ${state.taxPercent}% 由买家承担，手续费 ${state.feePercent}% 从卖家货款中扣除；上架免费。`;
    };
    const row = node('div', 'platform-form-row');
    const countInput = this.draftInput('market-sell-count', this.sellDraft.count, v => this.sellDraft.count = v, '数量', 'number');
    countInput.max = String(chosen.count);
    countInput.disabled = special || chosen.count <= 1;
    const priceInput = this.draftInput('market-sell-price', this.sellDraft.price, v => {
      this.sellDraft.price = v;
      updatePreview();
    }, '1 - 9999999', 'number');
    row.append(this.field('数量', countInput), this.field('标价（金币）', priceInput));
    form.append(row);
    updatePreview();
    form.append(preview);
    const actions = node('div', 'platform-sheet-actions');
    actions.append(
      button('取消', () => this.closeSheet(), 'platform-btn'),
      button('上架出售', () => {
        if (this.sellDraft.slot === null) return;
        const count = special || chosen.count <= 1 ? chosen.count : positiveInt(this.sellDraft.count);
        const price = positiveInt(this.sellDraft.price);
        if (count === null || count < 1 || count > chosen.count) return this.showMessage('出售数量不合法。', true);
        if (price === null || price > MARKET_MAX_PRICE) return this.showMessage('标价需要在 1 到 9999999 金币之间。', true);
        if (!this.request({ t: 'market', op: 'list', index: this.sellDraft.slot!, count, price })) return;
        this.sellDraft = { slot: null, count: '1', price: '' };
        this.closeSheet();
      }, 'platform-btn primary'),
    );
    form.append(actions);
    this.sheetBody.append(form);
  }

  // ───────────────────────────── 联盟 ─────────────────────────────

  private renderAlliance(): void {
    const page = node('div', 'platform-page');
    const state = this.alliance;
    const layout = node('div', 'platform-alliance-layout');
    const body = node('div', 'platform-body platform-alliance-body');
    if (!state) body.append(this.empty('正在载入联盟…'));
    else if (!state.my) {
      // 未入盟时只展示联盟大厅的加入入口，不渲染联盟内部的功能排版。
      this.renderAllianceHall(body, state);
    } else {
      page.append(this.tabs(ALLIANCE_TABS, this.allianceTab === 'mine' ? 'mine' : 'hall', tab => {
        this.allianceTab = tab;
        this.allianceTabTouched = true;
        this.content.scrollTop = 0;
        this.render();
      }));
      if (this.allianceTab === 'hall') this.renderAllianceHall(body, state);
      else this.renderAllianceMine(body, state);
      layout.append(this.allianceChatColumn(state));
    }
    layout.prepend(body);
    page.append(layout);
    this.content.append(page);
  }

  private allianceChatColumn(state: AllianceState): HTMLElement {
    const my = state.my!;
    const aside = node('aside', 'platform-alliance-chat');
    const head = node('div', 'alliance-chat-head');
    const icon = node('span', 'alliance-chat-icon');
    icon.append(uiIcon('chat'));
    head.append(icon, node('span', 'alliance-chat-title', '联盟频道'), node('span', 'alliance-chat-count', String(my.chat.length)));
    aside.append(head);
    const log = node('div', 'platform-chat-log');
    for (const line of my.chat) {
      const row = node('div', `platform-chat-line${line.characterId === 0 ? ' system' : ''}`);
      row.append(node('span', 'platform-chat-who', line.characterId === 0 ? '系统' : line.name),
        node('span', 'platform-chat-text', line.text));
      log.append(row);
    }
    if (!my.chat.length) log.append(node('p', 'platform-muted', '还没有消息，打个招呼吧。'));
    log.scrollTop = log.scrollHeight;
    const form = node('div', 'platform-inline');
    const input = this.draftInput('alliance-chat', this.allianceDraft.chat, v => this.allianceDraft.chat = v, `不超过 ${ALLIANCE_CHAT_MAX} 字`);
    input.maxLength = ALLIANCE_CHAT_MAX;
    form.append(input, button('发送', () => {
      const text = this.allianceDraft.chat.trim();
      if (!text) return this.showMessage('请输入聊天内容。', true);
      if (this.request({ t: 'alliance', op: 'chat', text })) {
        this.allianceDraft.chat = '';
        input.value = '';
      }
    }, 'platform-btn small primary'));
    aside.append(log, form);
    return aside;
  }

  private renderAllianceHall(body: HTMLElement, state: AllianceState): void {
    const costs = state.costs;
    body.append(node('p', 'platform-note',
      `创建联盟需要 ${costs.minLevel} 级和 ${costs.create} 金币；1 级联盟最多 ${costs.cap} 人，随联盟等级提升至 60 人。加入方式由盟主设置，成员之间不能互相攻击。`));
    const tools = node('div', 'platform-hall-tools');
    const filters: AllianceHallFilter[] = state.my ? ['all', 'open', 'approval', 'war', 'mine'] : ['all', 'open', 'approval', 'war'];
    if (!filters.includes(this.allianceHallFilter)) this.allianceHallFilter = 'all';
    tools.append(this.segmented(filters.map(value => ({ value, label: ALLIANCE_HALL_FILTERS[value] })), this.allianceHallFilter, filter => {
      this.allianceHallFilter = filter;
      this.applyAllianceHallFilter();
    }));
    const search = this.draftInput('alliance-search', this.allianceSearch, v => this.allianceSearch = v, '搜索联盟名称');
    search.oninput = () => {
      this.allianceSearch = search.value;
      this.applyAllianceHallFilter();
    };
    const note = this.draftInput('alliance-apply-note', this.allianceDraft.applyNote, v => this.allianceDraft.applyNote = v,
      `申请留言（可选，${ALLIANCE_APPLY_NOTE_MAX} 字）`);
    note.maxLength = ALLIANCE_APPLY_NOTE_MAX;
    tools.append(search, note);
    body.append(tools);
    if (!state.list.length) {
      body.append(this.empty('还没有联盟，点右上角「创建联盟」建立第一个。'));
    } else {
      const list = node('div', 'platform-list');
      for (const alliance of state.list) {
        const card = node('article', `platform-card${alliance.id === state.my?.id ? ' mine' : ''}`);
        card.dataset.id = String(alliance.id);
        card.dataset.name = alliance.name.toLowerCase();
        card.dataset.join = alliance.joinMode;
        card.dataset.war = String(alliance.atWar);
        const top = node('div', 'platform-card-top');
        const badge = node('span', 'platform-alliance-badge', alliance.tag);
        const main = node('div', 'platform-card-main');
        const title = node('div', 'platform-card-title');
        title.append(document.createTextNode(alliance.name));
        title.append(tag(`Lv.${alliance.level}`), tag(alliance.joinMode === 'approval' ? '需要审核' : '开放加入', alliance.joinMode === 'approval' ? 'primary' : 'good'));
        if (alliance.atWar) title.append(tag('宣战中', 'danger'));
        if (alliance.id === state.my?.id) title.append(tag('我的联盟', 'mine'));
        main.append(title);
        if (alliance.motto) main.append(node('p', 'platform-note', alliance.motto));
        main.append(node('div', 'platform-card-meta',
          `盟主 ${alliance.leaderName || '—'} · 成员 ${alliance.memberCount}/${alliance.cap} · 盟库 ${alliance.funds} 金币 · 联赛 ${alliance.points} 分`));
        top.append(badge, main);
        const actions = node('div', 'platform-card-actions');
        if (alliance.id === state.my?.id) {
          actions.append(node('span', 'platform-muted', '你已在这个联盟。'));
        } else if (state.pendingAllianceIds.includes(alliance.id)) {
          actions.append(tag('待审核', 'primary'), button('取消申请', () => this.request({ t: 'alliance', op: 'cancelJoin', id: alliance.id }), 'platform-btn small'));
        } else {
          const applyNote = alliance.joinMode === 'approval' ? this.allianceDraft.applyNote.trim() : '';
          const joinBase = { t: 'alliance' as const, op: 'join' as const, id: alliance.id };
          const joinMsg: PlatformClientMsg = applyNote ? { ...joinBase, note: applyNote } : joinBase;
          actions.append(button(alliance.joinMode === 'approval' ? '申请加入' : '加入联盟', () => {
            if (this.request(joinMsg)) this.allianceDraft.applyNote = '';
          }, 'platform-btn primary small'));
        }
        card.append(top, actions);
        list.append(card);
      }
      this.hallList = list;
      body.append(list);
      this.applyAllianceHallFilter();
    }
    if (!state.my) return;
    body.append(node('h3', 'platform-heading', '联盟排行榜'));
    const boards = node('div', 'platform-board');
    boards.append(
      this.allianceBoard('等级榜', state.leaderboards.level, a => `Lv.${a.level} · ${a.memberCount} 人`),
      this.allianceBoard('联赛积分榜', state.leaderboards.league, a => `${a.points} 分`),
    );
    body.append(boards);
  }

  private applyAllianceHallFilter(): void {
    const list = this.hallList;
    if (!list) return;
    const filter = this.allianceHallFilter;
    const keyword = this.allianceSearch.trim().toLowerCase();
    for (const card of Array.from(list.children)) {
      const data = (card as HTMLElement).dataset;
      const matchFilter = filter === 'all' ? true
        : filter === 'open' ? data.join === 'open'
        : filter === 'approval' ? data.join === 'approval'
        : filter === 'war' ? data.war === 'true'
        : data.id === String(this.alliance?.my?.id ?? '');
      const matchName = !keyword || (data.name ?? '').includes(keyword);
      (card as HTMLElement).hidden = !(matchFilter && matchName);
    }
  }

  private allianceBoard(title: string, rows: AllianceState['leaderboards']['level'], value: (row: AllianceState['leaderboards']['level'][number]) => string): HTMLElement {
    const box = node('article', 'platform-card compact');
    box.append(node('div', 'platform-card-title', title));
    if (!rows.length) {
      box.append(node('p', 'platform-muted', '暂无上榜联盟。'));
      return box;
    }
    for (const row of rows) {
      const line = node('div', `platform-board-row${row.mine ? ' mine' : ''}`);
      line.append(node('span', '', `${row.rank}. ${row.name} [${row.tag}]`), node('span', '', value(row)));
      box.append(line);
    }
    return box;
  }

  private renderAllianceMine(body: HTMLElement, state: AllianceState): void {
    const my = state.my;
    if (!my) return;
    body.append(this.allianceBar(my), this.allianceVillage());
    if (this.allianceMineTab === 'overview') this.renderAllianceOverview(body, state, my);
    else if (this.allianceMineTab === 'members') this.renderAllianceMembers(body, state, my);
    else if (this.allianceMineTab === 'activity') this.renderAllianceActivity(body, state, my);
    else if (this.allianceMineTab === 'reports') this.renderAllianceReports(body, my);
    else this.renderAllianceShop(body, state, my);
  }

  /** 联盟顶栏：名称、等级、经验与四项统计，样式参考宗门主界面顶部信息条。 */
  private allianceBar(my: NonNullable<AllianceState['my']>): HTMLElement {
    const percent = my.need > 0 ? Math.min(100, Math.round(my.into / my.need * 100)) : 100;
    const bar = node('div', 'alliance-bar');
    const info = node('div', 'alliance-bar-info');
    const title = node('div', 'alliance-bar-title');
    title.append(node('span', 'alliance-bar-name', my.name),
      tag(`Lv.${my.level}`),
      tag(ROLE_NAMES[my.role], my.role === 'leader' ? 'primary' : 'mine'),
      tag(my.joinMode === 'approval' ? '需要审核' : '开放加入', my.joinMode === 'approval' ? 'primary' : 'good'));
    info.append(title);
    if (my.motto) info.append(node('p', 'alliance-bar-motto', `「${my.motto}」`));
    info.append(node('div', 'alliance-bar-meta', `盟主 ${my.leaderName || '—'}`));
    const xp = node('div', 'alliance-bar-xp');
    xp.append(node('span', 'alliance-bar-xp-text', my.need > 0 ? `联盟经验 ${my.into} / ${my.need}（${percent}%）` : '联盟经验 已满级'));
    const track = node('div', 'platform-progress');
    const fill = node('span', '');
    fill.style.width = `${percent}%`;
    track.append(fill);
    xp.append(track);
    info.append(xp);
    const stats = node('div', 'alliance-stats');
    const stat = (value: string, label: string): HTMLElement => {
      const item = node('div', 'alliance-stat');
      item.append(node('b', 'alliance-stat-value', value), node('span', 'alliance-stat-label', label));
      return item;
    };
    stats.append(
      stat(`${my.members.length}/${my.cap}`, '成员'),
      stat(String(my.funds), '盟库金币'),
      stat(String(my.league.points), '联赛积分'),
      stat(String(my.reputation), '我的声望'),
    );
    bar.append(node('span', 'alliance-bar-crest', my.tag), info, stats);
    return bar;
  }

  /** 联盟主城：以城景油画为底，五面竖幡挂在画中各处，点哪面就打开哪项功能。 */
  private allianceVillage(): HTMLElement {
    const houses: Record<AllianceMineTab, { glyph: string; accent: string; hint: string; sub: string }> = {
      overview: { glyph: '盟', accent: '#e0b45e', hint: '等级、福利与捐赠', sub: '等级' },
      members: { glyph: '人', accent: '#98d88f', hint: '成员与入盟审核', sub: '审核' },
      activity: { glyph: '战', accent: '#e58a5a', hint: '任务、联赛、Boss 与宣战', sub: '任务' },
      reports: { glyph: '报', accent: '#8fb4e6', hint: '联赛、宣战与结算战报', sub: '结算' },
      shop: { glyph: '商', accent: '#e6c15e', hint: '用声望兑换每日商品', sub: '兑换' },
    };
    const village = node('div', 'alliance-village');
    const row = node('div', 'alliance-village-row');
    row.setAttribute('role', 'tablist');
    row.setAttribute('aria-label', '联盟功能');
    for (const tab of Object.keys(ALLIANCE_MINE_TABS) as AllianceMineTab[]) {
      const house = houses[tab];
      const el = node('button', 'alliance-house');
      el.type = 'button';
      el.dataset.house = tab;
      el.setAttribute('role', 'tab');
      el.setAttribute('aria-selected', String(this.allianceMineTab === tab));
      el.title = `${ALLIANCE_MINE_TABS[tab]}：${house.hint}`;
      el.setAttribute('aria-label', `${ALLIANCE_MINE_TABS[tab]}：${house.hint}`);
      el.style.setProperty('--house-accent', house.accent);
      const plate = node('span', 'alliance-house-plate');
      plate.append(
        node('span', 'alliance-house-glyph', house.glyph),
        node('span', 'alliance-house-name', ALLIANCE_MINE_TABS[tab]),
        node('span', 'alliance-house-sub', house.sub),
      );
      el.append(plate);
      el.onclick = () => {
        this.allianceMineTab = tab;
        this.content.scrollTop = 0;
        this.render();
      };
      row.append(el);
    }
    const hint = node('div', 'alliance-village-hint');
    hint.append(node('b', '', ALLIANCE_MINE_TABS[this.allianceMineTab]), node('span', 'alliance-village-hint-text', houses[this.allianceMineTab].hint));
    village.append(row, hint);
    return village;
  }

  private renderAllianceOverview(body: HTMLElement, state: AllianceState, my: NonNullable<AllianceState['my']>): void {
    const w = my.welfare;

    const benefits: { icon: UiIcon; title: string; value: string; on: boolean; need: number }[] = [
      { icon: 'battle-fury', title: '经验获取', value: `+${w.xpPercent}%`, on: true, need: 0 },
      { icon: 'gold', title: '金币获取', value: `+${w.goldPercent}%`, on: true, need: 0 },
      { icon: 'crest', title: '声望获取', value: `+${w.reputationPercent}%`, on: true, need: 0 },
      { icon: 'daily', title: '每日联盟任务', value: '每日 5 项', on: w.tasks, need: state.costs.taskLevel },
      { icon: 'shop', title: '联盟商店', value: `折扣 ${w.shopDiscount}%`, on: w.shop, need: state.costs.shopLevel },
      { icon: 'gold', title: '盟库分红', value: `${w.dividendPercent}%`, on: w.dividend, need: ALLIANCE_DIVIDEND_LEVEL },
      { icon: 'skull', title: '联盟 Boss', value: '每周 4 场', on: w.boss, need: state.costs.bossLevel },
      { icon: 'potion', title: '休息回复加成', value: '营地回血提升', on: w.rest, need: ALLIANCE_REST_LEVEL },
    ];
    const grid = node('div', 'alliance-welfare');
    for (const benefit of benefits) {
      const card = node('div', `alliance-welfare-card${benefit.on ? ' on' : ''}`);
      const icon = node('span', 'alliance-welfare-icon');
      icon.append(uiIcon(benefit.on ? benefit.icon : 'lock'));
      const text = node('span', 'alliance-welfare-body');
      text.append(node('b', 'alliance-welfare-title', benefit.title),
        node('span', 'alliance-welfare-value', benefit.on ? benefit.value : `Lv.${benefit.need} 解锁`));
      card.append(icon, text);
      grid.append(card);
    }
    body.append(node('h3', 'platform-heading', '全员福利'), grid);

    const donate = node('section', 'alliance-panel');
    donate.append(node('h3', 'platform-heading', '捐赠与声望'));
    donate.append(node('p', 'platform-note', `每 20 金币捐赠为联盟增加 1 点经验，同时为你累积声望。你的声望 ${my.reputation}，本周已获得 ${my.weekReputation}。`));
    const donateRow = node('div', 'platform-inline');
    const donateInput = this.draftInput('alliance-donate', this.allianceDraft.donate, v => this.allianceDraft.donate = v, '捐赠金币', 'number');
    donateRow.append(donateInput, button('捐赠盟库', () => {
      const amount = positiveInt(this.allianceDraft.donate);
      if (amount === null) return this.showMessage('请输入要捐赠的金币数。', true);
      if (this.request({ t: 'alliance', op: 'donate', amount })) {
        this.allianceDraft.donate = '';
        donateInput.value = '';
      }
    }, 'platform-btn small'));
    donate.append(donateRow);
    donate.append(node('p', 'platform-note', `自由宣战需从盟库支付 ${state.costs.war} 金币，24 小时内野外击杀敌方成员计分，胜者获得奖池；联赛每周自动匹配两场，免费。`));
    if (my.role === 'leader') {
      const modeRow = node('div', 'platform-inline');
      modeRow.append(node('span', 'platform-muted', '加入方式'));
      modeRow.append(this.segmented([
        { value: 'open' as AllianceJoinMode, label: '开放加入' },
        { value: 'approval' as AllianceJoinMode, label: '需要审核' },
      ], my.joinMode, joinMode => this.request({ t: 'alliance', op: 'setJoinMode', joinMode })));
      donate.append(modeRow);
    }
    body.append(donate);

    const leaveRow = node('div', 'platform-card-actions');
    if (my.role === 'leader') {
      leaveRow.append(button('解散联盟', () => {
        if (window.confirm(`确定解散联盟「${my.name}」吗？`)) this.request({ t: 'alliance', op: 'disband' });
      }, 'platform-btn small danger'));
    } else {
      leaveRow.append(button('离开联盟', () => {
        if (window.confirm(`确定离开联盟「${my.name}」吗？`)) this.request({ t: 'alliance', op: 'leave' });
      }, 'platform-btn small'));
    }
    body.append(leaveRow);
  }

  private renderAllianceMembers(body: HTMLElement, state: AllianceState, my: NonNullable<AllianceState['my']>): void {
    const canManage = my.role === 'leader' || my.role === 'officer';
    if (canManage) {
      body.append(node('h3', 'platform-heading', `成员审核（${my.pending.length}）`));
      if (!my.pending.length) {
        body.append(node('p', 'platform-muted', my.joinMode === 'approval' ? '暂无待审核的入盟申请。' : '当前为开放加入，新成员可直接加入。'));
      } else {
        const list = node('div', 'platform-list');
        for (const app of my.pending) {
          const row = node('div', 'platform-member-row');
          row.append(node('span', 'platform-member-name', `${app.name} · Lv.${app.level}${app.note ? ` · 留言：${app.note}` : ''}`));
          const ops = node('div', 'platform-inline');
          ops.append(
            button('通过', () => this.request({ t: 'alliance', op: 'review', characterId: app.characterId, accept: true }), 'platform-btn primary small'),
            button('拒绝', () => this.request({ t: 'alliance', op: 'review', characterId: app.characterId, accept: false }), 'platform-btn small danger'),
          );
          row.append(ops);
          list.append(row);
        }
        body.append(list);
      }
    }
    body.append(node('h3', 'platform-heading', `联盟成员（${my.members.length}/${my.cap}）`));
    const memberList = node('div', 'platform-member-list');
    for (const member of my.members) {
      const row = node('div', 'platform-member-row');
      const name = node('span', 'platform-member-name');
      const dot = node('span', `platform-online${member.online ? ' on' : ''}`);
      name.append(dot, document.createTextNode(`${member.name} · Lv.${member.level}`), tag(ROLE_NAMES[member.role], member.role === 'leader' ? 'primary' : member.role === 'officer' ? 'mine' : 'muted'));
      row.append(name, node('span', 'platform-muted', `声望 ${member.reputation} · 贡献 ${member.contributed}`));
      if (my.role === 'leader' && member.role !== 'leader') {
        const ops = node('div', 'platform-inline');
        if (member.role === 'member') ops.append(button('设为副盟主', () => this.request({ t: 'alliance', op: 'appoint', characterId: member.characterId, role: 'officer' }), 'platform-btn small'));
        else ops.append(button('降为成员', () => this.request({ t: 'alliance', op: 'appoint', characterId: member.characterId, role: 'member' }), 'platform-btn small'));
        ops.append(button('移出', () => {
          if (window.confirm(`确定将 ${member.name} 移出联盟吗？`)) this.request({ t: 'alliance', op: 'kick', characterId: member.characterId });
        }, 'platform-btn small danger'));
        row.append(ops);
      }
      memberList.append(row);
    }
    body.append(memberList);
    if (state.my && my.members.length < my.cap) {
      body.append(node('p', 'platform-note', `联盟还可以再邀请 ${my.cap - my.members.length} 名成员。`));
    }
  }

  private renderAllianceActivity(body: HTMLElement, state: AllianceState, my: NonNullable<AllianceState['my']>): void {
    const canManage = my.role === 'leader' || my.role === 'officer';
    body.append(node('h3', 'platform-heading', '每日联盟任务'));
    if (!my.welfare.tasks) {
      body.append(node('p', 'platform-muted', `联盟达到 ${state.costs.taskLevel} 级后解锁。`));
    } else if (!my.tasks.tasks.length) {
      body.append(node('p', 'platform-muted', '今天还没有联盟任务。'));
    } else {
      for (const task of my.tasks.tasks) {
        const row = node('div', `platform-task-row${task.done ? ' done' : ''}`);
        row.append(node('span', '', `${task.name}：${task.text}（${Math.min(task.progress, task.target)}/${task.target}）`));
        row.append(tag(task.done ? '已完成' : '进行中', task.done ? 'good' : 'muted'));
        body.append(row);
      }
    }

    const league = my.league;
    body.append(node('h3', 'platform-heading', '联盟联赛'));
    if (!league.unlocked) {
      body.append(node('p', 'platform-muted', `联盟达到 ${state.costs.leagueLevel} 级且成员不少于 ${league.minMembers} 人后解锁，每周自动匹配两场。`));
    } else {
      body.append(node('p', 'platform-note', `第 ${league.season} 赛季第 ${league.week} 周 · 本周积分 ${league.points} · 赛季积分 ${league.seasonPoints} · 排名 ${league.rank > 0 ? `第 ${league.rank} 名` : '未上榜'} · 赛季 ${timeLeft(league.seasonEndsAt, state.serverNow)}后结束`));
      if (!league.matches.length) body.append(node('p', 'platform-muted', '本赛季还没有对局安排。'));
      for (const match of league.matches) {
        const row = node('div', 'platform-task-row');
        row.append(node('span', '', `第 ${match.round} 轮 · ${dateTime(match.startsAt)} 对 ${match.opponentName} [${match.opponentTag}]`));
        const label = match.status === 'ended'
          ? (match.result === 'win' ? `胜 ${match.myScore}:${match.oppScore}` : match.result === 'draw' ? `平 ${match.myScore}:${match.oppScore}` : match.result === 'bye' ? '轮空' : `负 ${match.myScore}:${match.oppScore}`)
          : match.status === 'live' ? `进行中 ${match.myScore}:${match.oppScore}` : '未开始';
        row.append(tag(label, match.result === 'win' ? 'good' : match.result === 'loss' ? 'danger' : match.status === 'live' ? 'primary' : 'muted'));
        body.append(row);
      }
    }

    const boss = my.boss;
    body.append(node('h3', 'platform-heading', '联盟 Boss'));
    if (!boss.unlocked) {
      body.append(node('p', 'platform-muted', `联盟达到 ${state.costs.bossLevel} 级后解锁，每周一、三、五、日 20:00 - 22:00 开放。`));
    } else if (boss.active) {
      const percent = boss.maxHp > 0 ? Math.max(0, Math.min(100, Math.round(boss.hp / boss.maxHp * 100))) : 0;
      body.append(node('p', 'platform-note', `讨伐中，剩余 ${timeLeft(boss.endsAt, state.serverNow)}，全盟共享血条 ${boss.hp}/${boss.maxHp}（${percent}%）。`));
      const bar = node('div', 'platform-progress');
      const fill = node('span', '');
      fill.style.width = `${percent}%`;
      bar.append(fill);
      body.append(bar);
      if (!boss.damage.length) body.append(node('p', 'platform-muted', '还没有人造成伤害。'));
      boss.damage.forEach((entry, index) => {
        body.append(node('div', 'platform-board-row', `${index + 1}. ${entry.name} · ${entry.damage}`));
      });
    } else if (boss.cleared) {
      body.append(node('p', 'platform-note', '本轮 Boss 已被击败。'));
    } else if (boss.today) {
      body.append(node('p', 'platform-note', `${clockTime(boss.startsAt)} - ${clockTime(boss.endsAt)} 开放，入盟满 24 小时的成员伤害才计入。`));
    } else {
      body.append(node('p', 'platform-muted', '今天没有联盟 Boss。'));
    }

    body.append(node('h3', 'platform-heading', '联盟宣战'));
    if (my.wars.length) {
      const warList = node('div', 'platform-list');
      for (const war of my.wars) warList.append(this.warCard(war, state.serverNow));
      body.append(warList);
    } else {
      body.append(node('p', 'platform-muted', '还没有宣战记录。'));
    }
    if (canManage) {
      const others = state.list.filter(a => a.id !== my.id);
      if (others.length) {
        if (this.allianceDraft.target && !others.some(a => String(a.id) === this.allianceDraft.target)) this.allianceDraft.target = '';
        const row = node('div', 'platform-inline');
        const select = this.selectInput('alliance-war-target', this.allianceDraft.target,
          [{ value: '', label: '选择宣战目标' }, ...others.map(a => ({ value: String(a.id), label: `${a.name} [${a.tag}] · ${a.memberCount} 人` }))],
          v => this.allianceDraft.target = v);
        const warBtn = button(`宣战（盟库 ${state.costs.war} 金币）`, () => {
          const targetId = Number(this.allianceDraft.target);
          if (!Number.isSafeInteger(targetId) || targetId <= 0) return this.showMessage('请选择宣战目标。', true);
          if (this.request({ t: 'alliance', op: 'war', targetId })) this.allianceDraft.target = '';
        }, 'platform-btn small danger');
        warBtn.disabled = my.funds < state.costs.war;
        row.append(select, warBtn);
        body.append(row);
        if (my.funds < state.costs.war) body.append(node('p', 'platform-muted', '盟库资金不足，先捐赠或等待获胜奖池入账。'));
      } else {
        body.append(node('p', 'platform-muted', '目前没有其他可以宣战的联盟。'));
      }
    }
  }

  private renderAllianceReports(body: HTMLElement, my: NonNullable<AllianceState['my']>): void {
    if (!my.reports.length) {
      body.append(this.empty('还没有战报。联赛、宣战、联盟 Boss 和分红结算后都会记在这里。'));
      return;
    }
    for (const report of my.reports) {
      const card = node('article', 'platform-report');
      const title = node('div', 'platform-card-title');
      title.append(document.createTextNode(report.title), tag(REPORT_KIND_NAMES[report.kind] ?? report.kind, 'muted'));
      card.append(title, node('div', 'platform-card-meta', `${dateTime(report.at)} · ${report.summary}`));
      for (const line of report.lines) card.append(node('div', 'platform-muted', line));
      body.append(card);
    }
  }

  private renderAllianceShop(body: HTMLElement, state: AllianceState, my: NonNullable<AllianceState['my']>): void {
    if (!my.welfare.shop) {
      body.append(this.empty(`联盟达到 ${state.costs.shopLevel} 级后解锁联盟商店。`));
      return;
    }
    body.append(node('p', 'platform-note', `每日刷新 6 件商品，用声望兑换。你的声望 ${my.reputation}，每人每日限购 2 件，联盟等级越高价格越低。`));
    if (!my.shop.goods.length) {
      body.append(this.empty('今天的商品已经全部换完了。'));
      return;
    }
    const list = node('div', 'platform-list');
    for (const good of my.shop.goods) {
      const card = node('article', 'platform-card compact');
      const top = node('div', 'platform-card-top');
      const icon = node('span', 'platform-shop-icon');
      icon.append(itemIcon(good.item));
      const main = node('div', 'platform-card-main');
      const title = node('div', 'platform-card-title');
      title.append(document.createTextNode(`${ITEMS[good.item].name} ×${good.count}`), tag(`声望 ${good.price}`, 'primary'));
      main.append(title, node('div', 'platform-card-meta', `原价 ${good.basePrice} 声望 · 今日已购 ${good.bought}/${good.limit}`));
      top.append(icon, main);
      const actions = node('div', 'platform-card-actions');
      const soldOut = good.bought >= good.limit;
      const buy = button(soldOut ? '今日已售罄' : '兑换', () => this.request({ t: 'alliance', op: 'buyShop', item: good.item }), 'platform-btn primary small');
      buy.disabled = soldOut || my.reputation < good.price;
      actions.append(buy);
      card.append(top, actions);
      list.append(card);
    }
    body.append(list);
  }

  private warCard(w: AllianceWarView, now: number): HTMLElement {
    const card = node('article', 'platform-card compact');
    const title = node('div', 'platform-card-title');
    title.append(document.createTextNode(`${w.attackerName} [${w.attackerTag}] vs ${w.defenderName} [${w.defenderTag}]`));
    if (w.ended) {
      title.append(tag(w.winner === 'attacker' ? '进攻方获胜' : w.winner === 'defender' ? '防守方获胜' : '平局', w.winner === 'draw' ? 'muted' : 'primary'));
    } else title.append(tag(`剩余 ${timeLeft(w.endsAt, now)}`, 'danger'));
    const score = node('div', 'platform-war-score');
    score.append(
      node('span', 'platform-war-side', w.attackerName),
      node('span', 'platform-war-numbers', `${w.attackerScore} : ${w.defenderScore}`),
      node('span', 'platform-war-side', w.defenderName),
    );
    card.append(title, score, node('div', 'platform-card-meta', `奖池 ${w.pot} 金币 · ${w.ended ? '已结算' : '野外击杀敌方成员计分'}`));
    return card;
  }

  private openAllianceCreateSheet(): void {
    this.openSheet('alliance-create', '创建联盟', () => this.buildAllianceCreateSheet());
  }

  private buildAllianceCreateSheet(): void {
    this.sheetBody.replaceChildren();
    const state = this.alliance;
    const form = node('div', 'platform-form');
    if (state) form.append(node('p', 'platform-note', `创建需要 ${state.costs.minLevel} 级和 ${state.costs.create} 金币；1 级联盟最多 ${state.costs.cap} 人。`));
    const nameInput = this.draftInput('alliance-name', this.allianceDraft.name, v => this.allianceDraft.name = v, `2 - ${ALLIANCE_NAME_MAX} 字`);
    nameInput.maxLength = ALLIANCE_NAME_MAX;
    const tagInput = this.draftInput('alliance-tag', this.allianceDraft.tag, v => this.allianceDraft.tag = v, `1 - ${ALLIANCE_TAG_MAX} 字简称`);
    tagInput.maxLength = ALLIANCE_TAG_MAX;
    const row = node('div', 'platform-form-row');
    row.append(this.field('联盟名称', nameInput), this.field('简称', tagInput));
    form.append(row);
    const mottoInput = this.draftInput('alliance-motto', this.allianceDraft.motto, v => this.allianceDraft.motto = v, `不超过 ${ALLIANCE_MOTTO_MAX} 字`);
    mottoInput.maxLength = ALLIANCE_MOTTO_MAX;
    form.append(this.field('宣言（可选）', mottoInput));
    form.append(this.field('加入方式', this.segmented([
      { value: 'open' as AllianceJoinMode, label: '开放加入' },
      { value: 'approval' as AllianceJoinMode, label: '需要审核' },
    ], this.allianceDraft.joinMode, joinMode => {
      this.allianceDraft.joinMode = joinMode;
      this.buildAllianceCreateSheet();
    })));
    form.append(node('p', 'platform-note', '开放加入时玩家可直接加入；需要审核时申请会出现在「我的联盟 · 成员审核」。创建后可随时修改。'));
    const actions = node('div', 'platform-sheet-actions');
    actions.append(
      button('取消', () => this.closeSheet(), 'platform-btn'),
      button('创建联盟', () => {
        const name = this.allianceDraft.name.trim(), tagText = this.allianceDraft.tag.trim();
        if (name.length < 2 || tagText.length < 1) return this.showMessage('请填写联盟名称和简称。', true);
        if (!this.request({ t: 'alliance', op: 'create', name, tag: tagText, motto: this.allianceDraft.motto.trim(), joinMode: this.allianceDraft.joinMode })) return;
        this.allianceDraft = { name: '', tag: '', motto: '', joinMode: 'open', donate: '', chat: '', target: '', applyNote: '' };
        this.allianceTab = 'mine';
        this.allianceTabTouched = true;
        this.closeSheet();
      }, 'platform-btn primary'),
    );
    form.append(actions);
    this.sheetBody.append(form);
  }

  private openAllianceChat(): void {
    const my = this.alliance?.my;
    if (!my) return;
    this.allianceSeenChatId = my.chat.reduce((max, line) => Math.max(max, line.id), 0);
    this.allianceCountedChatId = Math.max(this.allianceCountedChatId, this.allianceSeenChatId);
    this.allianceUnread = 0;
    this.allianceDraft.chat = '';
    this.render();
    this.openSheet('alliance-chat', '联盟频道', () => this.buildAllianceChatSheet());
  }

  private buildAllianceChatSheet(): void {
    this.sheetBody.replaceChildren();
    const my = this.alliance?.my;
    if (!my) {
      this.sheetBody.append(this.empty('你还没有加入联盟。'));
      return;
    }
    const log = node('div', 'platform-chat-log');
    if (!my.chat.length) log.append(node('p', 'platform-muted', '频道里还没有消息，发一句打个招呼吧。'));
    for (const line of my.chat) {
      const row = node('div', `platform-chat-line${line.characterId === 0 ? ' system' : ''}`);
      row.append(
        node('span', 'platform-chat-time', clockTime(line.at)),
        node('span', 'platform-chat-name', line.name),
        node('span', 'platform-chat-text', line.text),
      );
      log.append(row);
    }
    const formRow = node('div', 'platform-inline platform-chat-form');
    const input = this.draftInput('alliance-chat', this.allianceDraft.chat, v => this.allianceDraft.chat = v, '说点什么…');
    input.maxLength = 80;
    const sendBtn = button('发送', () => {
      const text = this.allianceDraft.chat.trim();
      if (!text) return;
      if (this.request({ t: 'alliance', op: 'chat', text })) {
        this.allianceDraft.chat = '';
        input.value = '';
      }
    }, 'platform-btn primary small');
    input.onkeydown = event => {
      if (event.key === 'Enter') { event.preventDefault(); sendBtn.click(); }
    };
    formRow.append(input, sendBtn);
    this.sheetBody.append(log, formRow);
    requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
  }

  // ───────────────────────────── 邮箱 ─────────────────────────────

  private renderMail(): void {
    const page = node('div', 'platform-page');
    page.append(this.tabs(MAIL_TABS, this.mailTab, tab => {
      this.mailTab = tab;
      this.content.scrollTop = 0;
      this.render();
    }));
    const body = node('div', 'platform-body');
    if (!this.mail) body.append(this.empty('正在载入邮箱…'));
    else if (this.mailTab === 'inbox') this.renderMailInbox(body, this.mail);
    else this.renderMailSent(body, this.mail);
    page.append(body);
    this.content.append(page);
  }

  private renderMailInbox(body: HTMLElement, state: MailState): void {
    const summary = node('div', 'platform-toolbar platform-mail-summary');
    summary.append(node('span', 'platform-note', `收件箱 ${state.inbox.length} 封 · 未读 ${state.unread} · 待领取 ${state.unclaimed}`));
    const actions = node('div', 'platform-inline');
    if (state.unread > 0) actions.append(button('全部已读', () => this.request({ t: 'mail', op: 'read' }), 'platform-btn small'));
    if (state.unclaimed > 0) actions.append(button('一键领取', () => this.request({ t: 'mail', op: 'claimAll' }), 'platform-btn primary small'));
    summary.append(actions);
    body.append(summary);
    body.append(node('p', 'platform-note', `玩家邮件最多附 3 组物品；寄金币收 ${state.goldFeePercent}% 手续费，寄物品每封 ${state.itemFee} 金币；附件 30 天未领会退回寄件人（手续费不退）。`));
    if (!state.inbox.length) {
      body.append(this.empty('收件箱是空的。平台奖励、市场货款、悬赏奖励与其他玩家的来信都会送到这里。'));
      return;
    }
    const list = node('div', 'platform-list');
    for (const mail of state.inbox) list.append(this.mailInboxCard(mail));
    body.append(list);
  }

  private mailAttachments(mail: MailView, inbox: boolean): HTMLElement | null {
    const hasAttachment = (inbox ? mail.netGold : mail.gold) > 0 || mail.items.length > 0;
    if (!hasAttachment) return null;
    const box = node('div', 'platform-mail-attachments');
    const goldAmount = inbox ? mail.netGold : mail.gold;
    if (goldAmount > 0) {
      const chip = node('span', 'platform-reward-item');
      chip.append(itemIcon('gold'), document.createTextNode(inbox ? `${goldAmount} 金币` : `寄出 ${goldAmount} 金币`));
      box.append(chip);
    }
    for (const stack of mail.items) {
      const chip = node('span', 'platform-reward-item');
      chip.append(itemIcon(stack.item), document.createTextNode(stackSummary(stack)));
      box.append(chip);
    }
    return box;
  }

  private mailInboxCard(mail: MailView): HTMLElement {
    const card = node('article', `platform-card platform-mail${mail.read ? '' : ' unread'}`);
    const top = node('div', 'platform-card-top');
    const badge = node('span', 'platform-alliance-badge', mail.system ? '系' : '邮');
    const main = node('div', 'platform-card-main');
    const title = node('div', 'platform-card-title');
    title.append(document.createTextNode(mail.fromName));
    if (mail.system) title.append(tag('系统', 'primary'));
    if (!mail.read) title.append(tag('未读', 'good'));
    if (mail.claimed) title.append(tag('已领取', 'muted'));
    main.append(title);
    main.append(node('div', 'platform-card-meta', `收件人 ${mail.toName} · ${dateTime(mail.createdAt)}`));
    if (mail.text) main.append(node('p', 'platform-mail-text', mail.text));
    top.append(badge, main);
    card.append(top);
    const attachments = this.mailAttachments(mail, true);
    if (attachments) card.append(attachments);
    const actions = node('div', 'platform-card-actions');
    const hasAttachments = mail.netGold > 0 || mail.items.length > 0;
    if (hasAttachments && !mail.claimed) {
      actions.append(button('领取附件', () => this.request({ t: 'mail', op: 'claim', id: mail.id }), 'platform-btn primary small'));
    }
    if (!mail.read) {
      actions.append(button('标为已读', () => this.request({ t: 'mail', op: 'read' }), 'platform-btn small'));
    }
    if (mail.claimed) actions.append(node('span', 'platform-muted', '附件已领取到背包。'));
    else if (!hasAttachments && mail.read) actions.append(node('span', 'platform-muted', '已读。'));
    if (actions.childElementCount) card.append(actions);
    return card;
  }

  private renderMailSent(body: HTMLElement, state: MailState): void {
    const summary = node('div', 'platform-toolbar platform-mail-summary');
    summary.append(node('span', 'platform-note', `今日已寄 ${state.dailyUsed}/${state.dailyLimit} 封 · 最多附 3 组物品`));
    body.append(summary);
    if (!state.sent.length) {
      body.append(this.empty('还没有寄出的邮件，点右上角「写信」给其他玩家寄文字、金币或物品。'));
      return;
    }
    const list = node('div', 'platform-list');
    for (const mail of state.sent) list.append(this.mailSentCard(mail, state.serverNow));
    body.append(list);
  }

  private mailSentCard(mail: MailView, now: number): HTMLElement {
    const card = node('article', 'platform-card platform-mail');
    const top = node('div', 'platform-card-top');
    const badge = node('span', 'platform-alliance-badge', '寄');
    const main = node('div', 'platform-card-main');
    const title = node('div', 'platform-card-title');
    title.append(document.createTextNode(`寄给 ${mail.toName}`));
    if (mail.expired) title.append(tag('已过期退回', 'muted'));
    else if (mail.claimed) title.append(tag('对方已领取', 'good'));
    else title.append(tag('等待领取', 'primary'));
    main.append(title);
    const expireText = mail.expiresAt !== undefined ? (mail.expired ? '附件已退回' : `剩余 ${timeLeft(mail.expiresAt, now)}`) : '';
    main.append(node('div', 'platform-card-meta', `寄出 ${dateTime(mail.createdAt)}${expireText ? ` · ${expireText}` : ''}`));
    if (mail.text) main.append(node('p', 'platform-mail-text', mail.text));
    top.append(badge, main);
    card.append(top);
    const attachments = this.mailAttachments(mail, false);
    if (attachments) card.append(attachments);
    if (mail.gold > 0 || mail.fee > 0) {
      const goldFee = mail.gold > 0 ? mailGoldFee(mail.gold) : 0;
      const itemFee = Math.max(0, mail.fee - goldFee);
      const parts: string[] = [];
      if (mail.gold > 0) parts.push(`寄出 ${mail.gold} 金币（扣手续费 ${goldFee}，对方收到 ${mail.netGold}）`);
      if (itemFee > 0) parts.push(`物品邮费 ${itemFee} 金币`);
      parts.push(`共支付 ${mail.gold + itemFee} 金币`);
      card.append(node('div', 'platform-card-meta', parts.join(' · ')));
    }
    if (mail.expired) card.append(node('p', 'platform-note', '30 天未领取，附件已通过系统邮件退回给你，手续费不退。'));
    return card;
  }

  private openMailComposeSheet(): void {
    this.openSheet('mail-compose', '写信', () => this.buildMailComposeSheet());
  }

  private buildMailComposeSheet(): void {
    this.sheetBody.replaceChildren();
    const state = this.mail;
    const form = node('div', 'platform-form');
    const feeText = state
      ? `寄金币收 ${state.goldFeePercent}% 手续费（从寄出金币里扣）· 寄物品每封 ${state.itemFee} 金币 · 今日已寄 ${state.dailyUsed}/${state.dailyLimit} 封 · 一封最多附 3 组物品。`
      : '正在载入邮箱信息…';
    form.append(node('p', 'platform-note', feeText));
    const toInput = this.draftInput('mail-to', this.mailDraft.toName, v => this.mailDraft.toName = v, '收件人角色名');
    toInput.maxLength = 16;
    form.append(this.field('收件人', toInput));
    form.append(this.field('正文（可选）', this.draftArea('mail-text', this.mailDraft.text, v => this.mailDraft.text = v, `最多 ${MAIL_TEXT_MAX} 字`, MAIL_TEXT_MAX)));
    const goldInput = this.draftInput('mail-gold', this.mailDraft.gold, v => {
      this.mailDraft.gold = v;
      updatePreview();
    }, '寄出金币（可选）', 'number');
    goldInput.min = '0';
    form.append(this.field('附带金币', goldInput));
    const bag = this.getBag();
    const slots = bag?.slots ?? [];
    this.mailDraft.itemIndexes = this.mailDraft.itemIndexes.filter(index => !!slots[index]);
    const owned = slots.map((stack, index) => ({ stack, index }))
      .filter((entry): entry is { stack: BagStack; index: number } => !!entry.stack);
    const itemLabel = node('div', 'platform-field', '');
    itemLabel.append(document.createTextNode(`附带物品（${this.mailDraft.itemIndexes.length}/3 组，整格寄出）`));
    if (!owned.length) {
      itemLabel.append(node('p', 'platform-muted', '背包里没有可寄出的物品。'));
    } else {
      const grid = node('div', 'platform-bag-grid');
      for (const { stack, index } of owned) {
        const selected = this.mailDraft.itemIndexes.includes(index);
        const b = node('button', `platform-bag-slot${selected ? ' selected' : ''}`);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(selected));
        b.append(itemIcon(stack.item), node('span', 'platform-bag-label', stackSummary(stack)), node('span', 'platform-bag-count', selected ? '已选' : `×${stack.count}`));
        b.onclick = () => {
          if (selected) this.mailDraft.itemIndexes = this.mailDraft.itemIndexes.filter(i => i !== index);
          else {
            if (this.mailDraft.itemIndexes.length >= 3) return this.showMessage('每封邮件最多附带 3 组物品。', true);
            this.mailDraft.itemIndexes = [...this.mailDraft.itemIndexes, index];
          }
          this.buildMailComposeSheet();
        };
        grid.append(b);
      }
      itemLabel.append(grid);
    }
    form.append(itemLabel);
    const feePreview = node('p', 'platform-note');
    const updatePreview = (): void => {
      const goldText = this.mailDraft.gold.trim();
      const gold = goldText === '' ? 0 : nonNegativeInt(goldText);
      const itemFee = this.mailDraft.itemIndexes.length > 0 ? MAIL_ITEM_FEE : 0;
      if (gold === null) {
        feePreview.textContent = '金币需要是非负整数。';
        return;
      }
      const parts: string[] = [];
      if (gold > 0) {
        parts.push(`对方收到 ${mailGoldNet(gold)} 金币（手续费 ${mailGoldFee(gold)}）`);
        parts.push(`你共需支付 ${gold + itemFee} 金币`);
      } else if (itemFee > 0) {
        parts.push(`附件物品邮费 ${itemFee} 金币`);
      } else {
        parts.push('纯文字邮件免费');
      }
      feePreview.textContent = parts.join(' · ');
    };
    updatePreview();
    form.append(feePreview);
    const actions = node('div', 'platform-sheet-actions');
    actions.append(
      button('取消', () => this.closeSheet(), 'platform-btn'),
      button('寄出', () => {
        const toName = normalizeUsername(this.mailDraft.toName);
        if (!isValidUsername(toName)) return this.showMessage('请输入有效的收件人角色名（文字、数字或下划线）。', true);
        const goldText = this.mailDraft.gold.trim();
        const gold = goldText === '' ? 0 : nonNegativeInt(goldText);
        if (gold === null) return this.showMessage('金币需要是非负整数。', true);
        if (gold > 0 && mailGoldNet(gold) <= 0) return this.showMessage('寄出的金币太少，扣除手续费后对方收不到。', true);
        const items = this.mailDraft.itemIndexes.filter(index => !!this.getBag()?.slots[index]);
        const text = this.mailDraft.text.trim();
        if (!text && gold <= 0 && items.length === 0) return this.showMessage('请填写正文，或附带金币/物品。', true);
        if (!this.request({ t: 'mail', op: 'send', toName, text, gold, itemIndexes: items })) return;
        this.mailDraft = { toName: '', text: '', gold: '', itemIndexes: [] };
        this.closeSheet();
      }, 'platform-btn primary'),
    );
    form.append(actions);
    this.sheetBody.append(form);
  }
}
