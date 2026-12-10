import { ITEMS, MERIT_OFFERS, WAREHOUSE_BASE_SIZE, WAREHOUSE_CATEGORIES, WAREHOUSE_CATEGORY_NAMES, WAREHOUSE_MAX_SIZE, bagCapacity, honorTitle, warehouseCategory, warehouseSlotPrice, warehouseTransfer, exchangeMerit, warehouseUpgradeProblem } from '@mmo/shared';
import type { Bag, ItemId, VillageMessage, WarehouseCategory, WarehouseRequest } from '@mmo/shared';
import type { Hud } from './hud';
import { itemIcon, uiIcon } from './ui';

function btn(text: string, use: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = text; b.onclick = use;
  return b;
}
export class VillagePanel {
  readonly element = document.createElement('dialog');
  private readonly title = document.createElement('h2');
  private readonly tabs = document.createElement('div');
  private readonly categories = document.createElement('div');
  private readonly list = document.createElement('div');
  private readonly footer = document.createElement('footer');
  private readonly status = document.createElement('p');
  private readonly amount = document.createElement('input');
  private readonly transfer = btn('', () => this.submit());
  private readonly buySlot = btn('', () => this.buyWarehouseSlot());
  private readonly all = btn('全部', () => { this.amount.value = String(this.available()); this.updateTransfer(); });
  private bag: Bag = { gold: 0, slots: [] };
  private bank?: Bag;
  private balance = 0;
  private earned = 0;
  private direction: WarehouseRequest['direction'] = 'deposit';
  private category: WarehouseCategory = 'all';
  private selected?: { item: ItemId; index?: number };
  private waiting = false;
  private opener: HTMLElement | null = null;
  mode: 'bank' | 'merit' | null = null;
  constructor(private readonly hud: Hud, private readonly send: (m: VillageMessage) => void) {
    this.element.className = 'game-panel story-dialog village-panel';
    this.element.setAttribute('aria-labelledby', 'village-panel-title');
    const header = document.createElement('header');
    header.className = 'panel-header';
    this.title.className = 'panel-title'; this.title.id = 'village-panel-title';
    const close = btn('', () => this.close());
    close.setAttribute('aria-label', '关闭'); close.className = 'panel-close'; close.append(uiIcon('close'));
    header.append(this.title, close);
    this.tabs.className = 'village-tabs'; this.categories.className = 'village-tabs village-categories';
    this.list.className = 'village-list'; this.footer.className = 'village-transfer';
    const label = document.createElement('label');
    this.amount.type = 'number'; this.amount.min = '1'; this.amount.step = '1'; this.amount.inputMode = 'numeric';
    this.amount.oninput = () => this.updateTransfer(); label.append('数量 ', this.amount);
    this.footer.append(label, this.all, this.transfer, this.buySlot);
    this.status.className = 'story-dialog-status'; this.status.setAttribute('role', 'status');
    this.element.append(header, this.tabs, this.categories, this.list, this.footer, this.status);
    this.element.addEventListener('cancel', e => { e.preventDefault(); this.close(); });
    this.element.addEventListener('keydown', e => e.stopPropagation());
    document.body.append(this.element);
  }
  open(mode: 'bank' | 'merit'): void {
    if (this.element.open) return;
    this.mode = mode; this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.direction = 'deposit'; this.category = 'all'; this.selected = undefined; this.bank = undefined;
    this.waiting = mode === 'bank'; this.status.textContent = this.waiting ? '正在读取仓库…' : '';
    this.hud.closeShop(); this.hud.closeBag();
    this.element.showModal(); this.hud.setExternalPanel(true);
    this.render();
    if (mode === 'bank') this.send({ t: 'openWarehouse' });
  }
  close(): void {
    if (!this.mode) return;
    this.element.close(); this.mode = null; this.bank = undefined;
    this.hud.setExternalPanel(false);
    if (this.opener?.isConnected) this.opener.focus({ preventScroll: true });
  }
  private available(): number {
    if (!this.selected || !this.bank) return 0;
    const from = this.direction === 'deposit' ? this.bag : this.bank;
    const { index, item } = this.selected;
    if (item === 'gold') return from.gold;
    const stack = from.slots[index!];
    return stack?.item === item ? stack.count : 0;
  }
  private request(): WarehouseRequest | undefined {
    if (!this.selected || !this.bank || !this.available()) return;
    const request: WarehouseRequest = { t: 'warehouse', direction: this.direction, ...this.selected, count: this.amount.valueAsNumber };
    if (warehouseTransfer(this.bag, this.bank, request)) return request;
  }
  private updateTransfer(): void {
    this.amount.max = String(this.available());
    this.transfer.textContent = this.direction === 'deposit' ? '存入仓库' : '取到行囊';
    this.transfer.disabled = this.waiting || !this.request();
    this.all.disabled = this.amount.disabled = this.waiting || !this.available();
    if (this.mode === 'bank' && this.bank) {
      const capacity = this.capacity();
      this.buySlot.textContent = capacity >= WAREHOUSE_MAX_SIZE ? `仓库已满 ${WAREHOUSE_MAX_SIZE} 格` :
        `购买格子 ${warehouseSlotPrice(capacity)} 金`;
      this.buySlot.disabled = this.waiting || warehouseUpgradeProblem(this.bag.gold, capacity) !== null;
    } else {
      this.buySlot.textContent = '购买格子';
      this.buySlot.disabled = true;
    }
  }
  private submit(): void {
    const request = this.request();
    if (this.waiting || !request) return;
    this.waiting = true; this.updateTransfer(); this.send(request);
  }
  private capacity(): number {
    return this.bank?.capacity ?? WAREHOUSE_BASE_SIZE;
  }
  private buyWarehouseSlot(): void {
    if (this.waiting || this.mode !== 'bank' || !this.bank) return;
    if (warehouseUpgradeProblem(this.bag.gold, this.capacity())) return;
    this.waiting = true; this.updateTransfer(); this.send({ t: 'buyWarehouseSlot' });
  }
  private clampSelection(): void {
    if (!this.bank || !this.selected) return;
    if (this.selected.item !== 'gold' && this.category !== 'all' &&
      warehouseCategory(this.selected.item) !== this.category) {
      this.selected = undefined; this.amount.value = '';
      return;
    }
    const available = this.available();
    if (!available) { this.selected = undefined; this.amount.value = ''; }
    else if (this.amount.valueAsNumber > available) this.amount.value = String(available);
  }
  inventory(bag: Bag): void { this.bag = bag; if (this.mode) { this.clampSelection(); this.render(); } }
  warehouse(bag: Bag): void {
    if (this.mode !== 'bank') return;
    this.status.textContent = this.bank ? '存取已确认。' : '选择物品或金币，再选择数量。';
    this.bank = bag; this.waiting = false; this.clampSelection(); this.render();
  }
  merit(balance: number, earned: number): void {
    this.balance = balance; this.earned = earned;
    if (this.mode === 'merit') { this.waiting = false; this.render(); }
  }
  hint(text: string): void { if (this.mode) { this.waiting = false; this.status.textContent = text; this.render(); } }
  private render(): void {
    this.list.replaceChildren(); this.tabs.replaceChildren(); this.categories.replaceChildren();
    this.footer.hidden = this.mode !== 'bank';
    this.categories.hidden = this.mode !== 'bank';
    if (this.mode === 'merit') {
      this.title.textContent = '战团功勋';
      this.tabs.textContent = '可用 ' + this.balance + ' · 累计 ' + this.earned + (honorTitle(this.earned) ? ' · ' + honorTitle(this.earned) : '');
      for (const o of MERIT_OFFERS) {
        const name = o.items.map(i => ITEMS[i.item].name + (i.count > 1 ? ' ×' + i.count : '')).join('、');
        const b = btn(name + '  ·  ' + o.cost + ' 功勋', () => {
          if (this.waiting) return;
          this.waiting = true; this.render(); this.send({ t: 'meritExchange', offer: o.id });
        });
        b.prepend(itemIcon(o.items[0].item)); b.disabled = this.waiting || !exchangeMerit(this.bag, this.balance, o.id);
        this.list.append(b);
      }
      return;
    }
    this.title.textContent = '个人仓库';
    for (const side of ['deposit', 'withdraw'] as const) {
      const bag = side === 'deposit' ? this.bag : this.bank;
      const label = side === 'deposit' ? '行囊' : '仓库';
      const capacity = side === 'deposit' ? bagCapacity(this.bag) : this.capacity();
      const b = btn(label + ' ' + (bag?.slots.filter(Boolean).length ?? 0) + '/' + capacity + (bag ? ' · ' + bag.gold + ' 金' : ''), () => {
        this.direction = side; this.selected = undefined; this.render();
      });
      b.setAttribute('aria-pressed', String(side === this.direction)); this.tabs.append(b);
    }
    for (const category of WAREHOUSE_CATEGORIES) {
      const b = btn(WAREHOUSE_CATEGORY_NAMES[category], () => {
        this.category = category; this.selected = undefined; this.render();
      });
      b.setAttribute('aria-pressed', String(category === this.category));
      this.categories.append(b);
    }
    const from = this.direction === 'deposit' ? this.bag : this.bank;
    const inCategory = (item: ItemId) => this.category === 'all' || warehouseCategory(item) === this.category;
    const row = (item: ItemId, count: number, index?: number) => {
      const selected = this.selected?.item === item && this.selected.index === index;
      const choose = () => {
        this.selected = { item, ...(index === undefined ? {} : { index }) }; this.amount.value = '1';
        for (const other of this.list.querySelectorAll('[aria-pressed="true"]')) other.setAttribute('aria-pressed','false');
        b.setAttribute('aria-pressed','true'); this.updateTransfer();
      };
      const b = btn((index === undefined ? '' : (index + 1) + ' · ') + ITEMS[item].name + ' ×' + count, choose);
      b.prepend(itemIcon(item)); b.setAttribute('aria-pressed', String(selected));
      b.oncontextmenu = ev => { ev.preventDefault(); choose(); this.amount.focus(); this.amount.select(); };
      this.list.append(b);
    };
    if (from) {
      if (this.category === 'all') row('gold', from.gold);
      from.slots.forEach((s, i) => { if (s && inCategory(s.item)) row(s.item, s.count, i); });
    }
    this.updateTransfer();
  }
  dispose(): void { this.close(); this.element.remove(); }
}
