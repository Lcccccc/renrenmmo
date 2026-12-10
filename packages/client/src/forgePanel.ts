import { FORGE_RECIPES, ITEMS, QUALITY_NAMES, RUNE_IDS, RUNE_RECIPES, bagTotals, parseRuneId, runeCount, runeEffect, runeId, runeName, runeRollProblem } from '@mmo/shared';
import type { Affix, Bag, Equipment, ForgeRecipe, ItemId, RunePouch } from '@mmo/shared';
import { FORGE_FILTERS, ForgeSelection, forgeAvailability, forgeComparison, forgeStatDelta, recipeCategory } from './forgeModel';
import type { ForgeFilter } from './forgeModel';
import type { ItemTooltip } from './itemTooltip';
import { itemIcon, uiIcon, uiText } from './ui';

export type ForgePhase = 'idle' | 'confirming' | 'settling' | 'uncertain';
/** 服务器确认过的候选符文；没有候选时为 null。 */
export type RuneOffer = { offerId: number; recipe: string; candidates: readonly Affix[] };

function block(className: string, tag = 'div'): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}
function button(className: string, label: string, click: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.textContent = label;
  element.onclick = click;
  return element;
}

/** 配方节点只创建一次，库存变化不打断鼠标、滚动或键盘焦点。 */
export class ForgePanel {
  readonly element = block('forge-panel game-panel', 'section');
  readonly selection = new ForgeSelection();
  onClose: () => void = () => {};
  onForge: (recipe: ForgeRecipe, index: number) => void = () => {};
  /** 按配方刻一次符文：付材料换三个候选。 */
  onRollRunes: (recipe: string) => void = () => {};
  /** 三选一：把选中的候选存进符文袋。 */
  onChooseRune: (offerId: number, pick: number) => void = () => {};
  onBag: (item: ItemId) => void = () => {};
  private readonly wallet = uiText('forge-wallet-value', '0');
  private readonly levelText = uiText('forge-player-level', '');
  private readonly list = block('forge-list');
  private readonly detail = block('forge-detail');
  private readonly status = block('forge-status');
  private readonly cost = uiText('forge-cost', '');
  private readonly submit = button('forge-submit', '打造装备', () => this.forge());
  private readonly back = button('forge-back', '‹ 配方列表', () => this.showList());
  private readonly pageTabs = new Map<'recipes' | 'runes', HTMLButtonElement>();
  private readonly runePage = block('forge-runes');
  private readonly runeStatus = uiText('forge-status', '');
  private readonly runeOfferBox = block('forge-rune-offer');
  private readonly runePouchBox = block('forge-rune-pouch');
  private readonly runeRecipes = new Map<string, {
    button: HTMLButtonElement; level: HTMLElement; gold: HTMLElement;
    materials: { item: ItemId; count: number; row: HTMLElement; amount: HTMLElement }[];
  }>();
  private pouch: RunePouch = {};
  private offer: RuneOffer | null = null;
  private runePending = false;
  private runeMessage: { text: string; tone: string } | null = null;
  private renderedOfferId = -1;
  private renderedPouchKey = '';
  private readonly closeButton = button('panel-close', '', () => this.onClose());
  private readonly rows = new Map<string, { button: HTMLButtonElement; state: HTMLElement }>();
  private readonly tabs = new Map<ForgeFilter, HTMLButtonElement>();
  private readonly candidates = new Map<number, HTMLButtonElement>();
  private candidateList = block('forge-candidates');
  private inputNote = uiText('forge-input-note', '');
  private bagButton = button('forge-secondary', '前往背包卸下', () => { if (this.selection.recipe) this.onBag(this.selection.recipe.input); });
  private levelNeed = uiText('forge-level-need', '');
  private goldNeed = uiText('forge-gold-need', '');
  private materialRows: { item: ItemId; count: number; element: HTMLElement; amount: HTMLElement; gap: HTMLElement }[] = [];
  private renderedRecipe: string | undefined;
  private bag: Bag = { gold: 0, slots: [] };
  private gear: Equipment = {};
  private level = 1;
  private phase: ForgePhase = 'idle';
  private blocked = false;
  private result: { text: string; tone: string } | null = null;
  private opener: HTMLElement | null = null;

  constructor(private readonly tooltip: ItemTooltip) {
    this.element.hidden = true;
    this.element.dataset.page = 'list';
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-modal', 'true');
    this.element.setAttribute('aria-labelledby', 'forge-title');
    const header = block('forge-header');
    const emblem = block('forge-emblem');
    emblem.append(itemIcon('hammer_2'));
    const titles = block('forge-titles');
    const title = block('forge-title', 'h2');
    title.id = 'forge-title';
    title.textContent = '铁匠工坊';
    titles.append(uiText('forge-eyebrow', '淬火 · 锻造 · 精工'), title);
    const account = block('forge-account');
    const coins = block('forge-wallet');
    coins.append(itemIcon('gold'), this.wallet);
    account.append(this.levelText, coins);
    this.closeButton.setAttribute('aria-label', '关闭铁匠工坊');
    this.closeButton.append(uiIcon('close'));
    header.append(emblem, titles, account, this.closeButton);

    const workspace = block('forge-workspace');
    const sidebar = block('forge-sidebar');
    const filters = block('forge-filters');
    filters.setAttribute('aria-label', '配方分类');
    for (const [key, label] of Object.entries(FORGE_FILTERS)) {
      const filter = key as ForgeFilter;
      const tab = button('forge-filter', label, () => {
        this.selection.filter = filter;
        this.selection.ensure(this.bag, this.level, this.gear);
        this.result = null;
        this.render();
      });
      tab.dataset.filter = filter;
      filters.append(tab);
      this.tabs.set(filter, tab);
    }
    this.list.setAttribute('aria-label', '打造配方');
    for (const recipe of FORGE_RECIPES) {
      const row = button('forge-recipe', '', () => this.select(recipe.id));
      row.dataset.recipe = recipe.id;
      const icon = block('forge-recipe-icon');
      icon.dataset.quality = ITEMS[recipe.output].quality;
      icon.append(itemIcon(recipe.output));
      const content = block('forge-recipe-copy');
      const name = uiText('forge-recipe-name', ITEMS[recipe.output].name);
      const state = uiText('forge-recipe-state', '');
      content.append(name, uiText('forge-recipe-level', `需要等级 ${recipe.level}`), state);
      row.append(icon, content, uiText('forge-recipe-arrow', '›'));
      this.list.append(row);
      this.rows.set(recipe.id, { button: row, state });
    }
    sidebar.append(filters, this.list, uiText('forge-list-note', '精进手中的兵器，迎接下一场冒险。'));
    const right = block('forge-right');
    this.back.setAttribute('aria-label', '返回配方列表');
    const footer = block('forge-footer');
    this.status.setAttribute('role', 'status');
    this.status.setAttribute('aria-live', 'polite');
    const actions = block('forge-actions');
    const price = block('forge-price');
    price.append(uiText('forge-caption', '打造费用'), this.cost);
    actions.append(price, this.submit);
    footer.append(this.status, actions, uiText('forge-guarantee', '100% 成功 · 一次一件 · 替换背包原格'));
    right.append(this.back, this.detail, footer);

    const pages = block('forge-pages');
    pages.setAttribute('aria-label', '铁匠工坊页面');
    for (const [key, label] of [['recipes', '打造配方'], ['runes', '符文工坊']] as const) {
      const tab = button('forge-page-tab', label, () => this.showPage(key));
      pages.append(tab);
      this.pageTabs.set(key, tab);
    }
    this.buildRunes();

    workspace.append(sidebar, right, this.runePage);
    this.element.append(header, pages, workspace);
    this.element.addEventListener('keydown', event => this.keydown(event));
  }
  /** 符文页的节点只创建一次，库存与候选变化只改文字和可用状态。 */
  private buildRunes(): void {
    const recipes = block('forge-rune-recipes');
    for (const recipe of RUNE_RECIPES) {
      const card = block('forge-rune-recipe');
      const head = block('forge-rune-recipe-head');
      const level = uiText('forge-level-need', '');
      head.append(uiText('forge-section-title', recipe.name), level);
      const cost = block('forge-requirements');
      const materials: { item: ItemId; count: number; row: HTMLElement; amount: HTMLElement }[] = [];
      for (const { item, count } of recipe.materials) {
        const row = block('forge-material');
        const art = block('forge-material-icon');
        art.append(itemIcon(item));
        this.tooltip.bind(art, () => ({ item }));
        art.setAttribute('aria-label', ITEMS[item].name);
        const amount = uiText('forge-material-amount', '');
        row.append(art, uiText('forge-material-name', ITEMS[item].name), amount);
        cost.append(row);
        materials.push({ item, count, row, amount });
      }
      const gold = uiText('forge-gold-need', '');
      cost.append(gold);
      const roll = button('forge-submit', '刻符文', () => this.rollRunes(recipe.id));
      card.append(head, uiText('forge-rune-recipe-note', recipe.description), cost, roll);
      recipes.append(card);
      this.runeRecipes.set(recipe.id, { button: roll, level, gold, materials });
    }
    this.runeStatus.setAttribute('role', 'status');
    this.runeStatus.setAttribute('aria-live', 'polite');
    this.runePage.append(
      uiText('forge-runes-intro', '刻符文：按配方付一次材料，刻出三个候选，三选一存进符文袋。重新刻会作废当前候选，材料不退。符文袋不占背包格子，镶嵌与拆卸在背包里免费完成。'),
      this.runeStatus, recipes, this.runeOfferBox, this.runePouchBox,
    );
  }

  get open(): boolean { return !this.element.hidden; }
  show(): void {
    if (this.open) return;
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.selection.ensure(this.bag, this.level, this.gear);
    this.element.hidden = false;
    this.render();
    // 手机列表与桌面详情共用节点；聚焦不会滚动整个页面。
    this.closeButton.focus({ preventScroll: true });
  }
  hide(): void {
    if (!this.open) return;
    this.tooltip.hide();
    this.element.hidden = true;
    if (this.opener?.isConnected) this.opener.focus({ preventScroll: true });
  }
  inventory(bag: Bag, gear: Equipment): void {
    this.bag = bag;
    this.gear = gear;
    if (this.open) this.render();
  }
  progression(level: number): void {
    this.level = level;
    if (this.open) this.render();
  }
  activity(phase: ForgePhase, blocked: boolean): void {
    if (this.phase === phase && this.blocked === blocked) return;
    this.phase = phase;
    this.blocked = blocked;
    if (this.open) this.render();
  }
  feedback(text: string, success: boolean): void {
    this.result = { text, tone: success ? 'success' : 'error' };
    if (this.open) this.render();
  }
  private select(id: string): void {
    this.tooltip.hide();
    this.selection.choose(id);
    this.result = null;
    this.element.dataset.page = 'detail';
    this.render();
    if (this.back.getClientRects().length) this.back.focus({ preventScroll: true });
  }
  private showList(): void {
    this.tooltip.hide();
    this.element.dataset.page = 'list';
    this.rows.get(this.selection.recipeId ?? '')?.button.focus({ preventScroll: true });
  }
  private forge(): void {
    if (this.phase !== 'idle' || this.blocked || !this.selection.recipe) return;
    const available = this.selection.availability(this.bag, this.level, this.gear);
    if (!available.canForge) return;
    this.result = null;
    this.onForge(this.selection.recipe, available.index);
  }
  private showPage(page: 'recipes' | 'runes'): void {
    this.tooltip.hide();
    this.element.dataset.page = page === 'runes' ? 'runes' : 'list';
    this.render();
  }
  private rollRunes(recipe: string): void {
    if (this.runePending || this.phase !== 'idle' || this.blocked) return;
    if (runeRollProblem(this.bag, this.level, recipe)) return;
    this.runeMessage = null;
    this.onRollRunes(recipe);
  }
  private chooseRune(pick: number): void {
    if (this.runePending || this.phase !== 'idle' || this.blocked || !this.offer) return;
    this.runeMessage = null;
    this.onChooseRune(this.offer.offerId, pick);
  }
  /** 服务器确认过的符文袋、候选和等待状态。 */
  runes(pouch: RunePouch, offer: RuneOffer | null, pending: boolean): void {
    this.pouch = pouch;
    this.offer = offer;
    this.runePending = pending;
    if (this.open) this.renderRunes();
  }
  runeFeedback(text: string, success: boolean): void {
    this.runeMessage = { text, tone: success ? 'success' : 'error' };
    if (this.open) this.renderRunes();
  }
  private renderRunes(): void {
    const busy = this.runePending || this.phase !== 'idle' || this.blocked;
    const totals = bagTotals(this.bag);
    for (const recipe of RUNE_RECIPES) {
      const row = this.runeRecipes.get(recipe.id)!;
      const problem = runeRollProblem(this.bag, this.level, recipe.id);
      row.level.textContent = `等级 ${this.level} / ${recipe.level}${this.level < recipe.level ? ' · 等级不足' : ' · 已满足'}`;
      row.level.dataset.missing = String(this.level < recipe.level);
      row.gold.textContent = `${this.bag.gold} / ${recipe.gold} 金币${this.bag.gold < recipe.gold ? ` · 缺 ${recipe.gold - this.bag.gold}` : ' · 已备齐'}`;
      row.gold.dataset.missing = String(this.bag.gold < recipe.gold);
      for (const material of row.materials) {
        const owned = totals[material.item] ?? 0;
        material.amount.textContent = `${owned} / ${material.count}`;
        material.row.dataset.missing = String(owned < material.count);
      }
      row.button.disabled = busy || !!problem;
      row.button.textContent = this.runePending ? '正在刻…'
        : problem === 'level' ? '等级不足' : problem === 'gold' ? '金币不足'
        : problem === 'materials' ? '材料不足' : '刻符文';
    }
    // 候选只在编号变化时重建，忙碌时只改按钮可用状态，保住键盘焦点。
    const offerId = this.offer?.offerId ?? 0;
    if (offerId !== this.renderedOfferId) {
      this.renderedOfferId = offerId;
      this.runeOfferBox.replaceChildren();
      if (this.offer) {
        const list = block('forge-rune-candidates');
        this.offer.candidates.forEach((affix, pick) => {
          const card = block('forge-rune-candidate');
          card.append(uiText('rune-name', runeName(affix)), uiText('rune-effect', runeEffect(affix)));
          card.append(button('armory-action primary', '保存', () => this.chooseRune(pick)));
          list.append(card);
        });
        this.runeOfferBox.append(uiText('forge-section-title', '本次刻出的候选 · 三选一'), list,
          uiText('forge-list-note', '保存一枚后其余作废；重新刻会作废当前候选，材料不退。'));
      } else {
        this.runeOfferBox.append(uiText('detail-note', '还没有候选：在上方选一个配方刻一次。'));
      }
    }
    for (const keep of this.runeOfferBox.querySelectorAll('button')) keep.disabled = busy;
    const owned = RUNE_IDS.map((id) => parseRuneId(id)!).filter((affix) => runeCount(this.pouch, affix) > 0);
    const pouchKey = owned.map((affix) => `${runeId(affix)}:${runeCount(this.pouch, affix)}`).join(',');
    if (pouchKey !== this.renderedPouchKey) {
      this.renderedPouchKey = pouchKey;
      this.runePouchBox.replaceChildren(uiText('forge-section-title', '符文袋'));
      if (!owned.length) this.runePouchBox.append(uiText('detail-note', '符文袋是空的。'));
      else {
        const list = block('forge-rune-pouch-list');
        for (const affix of owned)
          list.append(uiText('rune-chip', `${runeName(affix)} · ${runeEffect(affix)} ×${runeCount(this.pouch, affix)}`));
        this.runePouchBox.append(list,
          uiText('forge-list-note', '在背包里选中一件装备即可镶嵌或拆卸，镶嵌免费、随时可换。'));
      }
    }
    const message = this.runeMessage?.text
      ?? (this.runePending ? '正在等待铁匠刻出候选，请勿重复操作。'
        : this.offer ? '选一枚保存进符文袋，或重新刻一次。' : '选择一个配方开始刻符文。');
    if (this.runeStatus.textContent !== message) this.runeStatus.textContent = message;
    this.runeStatus.dataset.tone = this.runeMessage?.tone ?? (this.runePending ? 'pending' : 'muted');
  }
  private render(): void {
    this.selection.ensure(this.bag, this.level, this.gear);
    const recipe = this.selection.recipe;
    const onRunes = this.element.dataset.page === 'runes';
    for (const [key, tab] of this.pageTabs) tab.setAttribute('aria-pressed', String(key === (onRunes ? 'runes' : 'recipes')));
    this.renderRunes();
    if (!recipe) return;
    this.wallet.textContent = this.bag.gold.toLocaleString('zh-CN');
    this.levelText.textContent = `角色等级 ${this.level}`;
    for (const [filter, tab] of this.tabs) tab.setAttribute('aria-pressed', String(filter === this.selection.filter));
    for (const r of FORGE_RECIPES) {
      const row = this.rows.get(r.id)!;
      const a = forgeAvailability(r, this.bag, this.level, this.gear);
      row.button.hidden = this.selection.filter !== 'all' && recipeCategory(r) !== this.selection.filter;
      row.button.setAttribute('aria-pressed', String(r.id === recipe.id));
      row.button.dataset.ready = String(a.canForge);
      row.state.textContent = a.reason;
    }
    if (this.renderedRecipe !== recipe.id) this.buildDetail(recipe);
    const a = this.selection.availability(this.bag, this.level, this.gear);
    for (const [index, candidate] of this.candidates) {
      if (a.indices.includes(index)) continue;
      if (candidate === document.activeElement) this.closeButton.focus({ preventScroll: true });
      candidate.remove();
      this.candidates.delete(index);
    }
    for (const index of a.indices) {
      let candidate = this.candidates.get(index);
      if (!candidate) {
        candidate = button('forge-candidate', '', () => { this.selection.chooseSlot(index); this.render(); });
        candidate.append(itemIcon(recipe.input), uiText('', `第 ${index + 1} 格`));
        candidate.setAttribute('aria-label', `${ITEMS[recipe.input].name}，背包第 ${index + 1} 格`);
        this.tooltip.bind(candidate, () => ({ item: recipe.input }));
        candidate.dataset.index = String(index);
        const next = [...this.candidates].filter(([i]) => i > index).sort(([i], [j]) => i - j)[0]?.[1];
        this.candidateList.insertBefore(candidate, next ?? null);
        this.candidates.set(index, candidate);
      }
      candidate.setAttribute('aria-pressed', String(a.index === index));
      candidate.disabled = this.phase !== 'idle';
    }
    this.inputNote.textContent = a.index >= 0
      ? `已选背包第 ${a.index + 1} 格${a.indices.length > 1 ? ' · 可切换下方装备' : ' · 自动匹配原装备'}`
      : a.wearing ? '原装备正在穿戴，请先前往背包卸下。' : `背包中缺少${ITEMS[recipe.input].name}。`;
    this.inputNote.dataset.missing = String(a.index < 0);
    this.bagButton.hidden = a.index >= 0 || !a.wearing;
    this.bagButton.disabled = this.phase !== 'idle' || this.blocked;
    if (a.indices.length < 2 && this.candidateList.contains(document.activeElement)) this.submit.focus({ preventScroll: true });
    this.candidateList.hidden = a.indices.length < 2;
    this.levelNeed.textContent = `等级 ${this.level} / ${recipe.level}${this.level < recipe.level ? ' · 等级不足' : ' · 已满足'}`;
    this.levelNeed.dataset.missing = String(this.level < recipe.level);
    this.goldNeed.textContent = `${this.bag.gold} / ${recipe.gold} 金币${this.bag.gold < recipe.gold ? ` · 缺 ${recipe.gold - this.bag.gold}` : ' · 已备齐'}`;
    this.goldNeed.dataset.missing = String(this.bag.gold < recipe.gold);
    for (const row of this.materialRows) {
      const owned = a.materials.find(m => m.item === row.item)!.owned;
      row.amount.textContent = `${owned} / ${row.count}`;
      row.gap.textContent = owned < row.count ? `缺 ${row.count - owned}` : '已备齐';
      row.element.dataset.missing = String(owned < row.count);
    }
    this.cost.textContent = `${recipe.gold} 金币`;
    const busy = this.phase !== 'idle' || this.blocked;
    this.submit.setAttribute('aria-disabled', String(busy || !a.canForge));
    // 保留按钮焦点，以免键盘用户在服务器更新后跳回页面根节点。
    this.submit.textContent = this.phase === 'confirming' ? '正在确认…'
      : this.phase === 'settling' ? '正在打造…' : this.phase === 'uncertain' ? '等待确认…'
      : this.blocked ? '请稍候…' : '打造装备';
    const message = this.phase === 'confirming' ? '正在等待铁匠确认，请勿重复操作。'
      : this.phase === 'settling' ? '正在结算材料与装备，请稍候。'
      : this.phase === 'uncertain' ? '确认时间较长，请等待服务器结果；不会自动重复提交。'
      : this.result?.text ?? (this.blocked ? '请先结束当前交互。' : a.canForge ? '材料已备齐，可以开始打造。' : `${a.reason}，请查看上方打造条件。`);
    if (this.status.textContent !== message) this.status.textContent = message;
    this.status.dataset.tone = busy ? 'pending' : this.result?.tone ?? (a.canForge ? 'ready' : 'muted');
    this.element.setAttribute('aria-busy', String(busy));
  }
  private buildDetail(recipe: ForgeRecipe): void {
    this.tooltip.hide();
    this.renderedRecipe = recipe.id;
    this.candidates.clear();
    this.materialRows = [];
    const hero = block('forge-hero');
    const item = (id: ItemId, label: string) => {
      const card = block('forge-item-card');
      card.dataset.quality = ITEMS[id].quality;
      const art = block('forge-item-art');
      art.append(itemIcon(id));
      this.tooltip.bind(art, () => ({ item: id }));
      art.setAttribute('aria-label', ITEMS[id].name);
      card.append(uiText('forge-caption', label), art, uiText('forge-item-name', ITEMS[id].name), uiText('forge-quality', QUALITY_NAMES[ITEMS[id].quality]));
      return card;
    };
    hero.append(item(recipe.input, '原装备'), uiText('forge-upgrade-arrow', '›'), item(recipe.output, '打造后'));
    const stats = block('forge-comparison');
    for (const stat of forgeComparison(recipe.input, recipe.output)) {
      const row = block('forge-stat');
      const delta = forgeStatDelta(stat.before, stat.after);
      row.append(uiText('', stat.label), uiText('forge-stat-values', `${stat.before}${stat.unit} → ${stat.after}${stat.unit}`),
        uiText('forge-stat-delta', delta === 0 ? '不变' : `${delta > 0 ? '+' : ''}${delta}${stat.unit}`));
      row.dataset.improved = String(stat.label === '攻击间隔' ? delta < 0 : delta > 0);
      stats.append(row);
    }
    const inputs = block('forge-inputs');
    this.inputNote = uiText('forge-input-note', '');
    this.candidateList = block('forge-candidates');
    inputs.append(this.inputNote, this.candidateList, this.bagButton);
    const requirements = block('forge-requirements');
    requirements.append(uiText('forge-section-title', '打造所需'));
    this.levelNeed = uiText('forge-level-need', '');
    this.goldNeed = uiText('forge-gold-need', '');
    requirements.append(this.levelNeed);
    for (const material of recipe.materials) {
      const row = block('forge-material');
      const art = block('forge-material-icon');
      art.append(itemIcon(material.item));
      this.tooltip.bind(art, () => ({ item: material.item }));
      art.setAttribute('aria-label', ITEMS[material.item].name);
      const amount = uiText('forge-material-amount', '');
      const gap = uiText('forge-material-gap', '');
      row.append(art, uiText('forge-material-name', ITEMS[material.item].name), amount, gap);
      requirements.append(row);
      this.materialRows.push({ ...material, element: row, amount, gap });
    }
    requirements.append(this.goldNeed);
    this.detail.replaceChildren(hero, stats, inputs, requirements);
    this.detail.scrollTop = 0;
  }
  private keydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); this.onClose();
    } else if (event.key === 'Tab') {
      const nodes = [...this.element.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]')]
        .filter(e => e.getClientRects().length);
      const index = nodes.indexOf(document.activeElement as HTMLElement);
      if (event.shiftKey ? index <= 0 : index === nodes.length - 1) {
        event.preventDefault(); nodes[event.shiftKey ? nodes.length - 1 : 0]?.focus();
      }
    }
    // 面板中的 B、数字键等不能穿透为背包、战技操作。
    event.stopPropagation();
  }
}
