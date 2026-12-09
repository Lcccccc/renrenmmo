import { SelectState } from './selectState';
import type { SelectOption } from './selectState';

export type SelectInputMode = 'mouse' | 'touch' | 'keyboard';
export type { SelectOption } from './selectState';

let nextId = 0;
let expandedSelect: GameSelect | null = null;

/** 全端共用的单选控件；浮层脱离滚动内容，但仍属于当前模态窗口。 */
export class GameSelect {
  readonly element = document.createElement('button');
  onChange?: (value: string, inputMode: SelectInputMode) => void;
  private readonly text = document.createElement('span');
  private readonly layer = document.createElement('div');
  private readonly popup = document.createElement('div');
  private readonly state = new SelectState();
  private readonly rows = new Map<string, HTMLElement>();
  private readonly observer = new MutationObserver(() => this.schedulePlace());
  private readonly resizeObserver = new ResizeObserver(() => this.schedulePlace(true));
  private blocked = false;
  private disposed = false;
  private inputMode: SelectInputMode = 'keyboard';
  private frame = 0;
  private reveal = false;
  private nextOptionId = 0;
  private gesture: { id: number; x: number; y: number; moved: boolean } | null = null;

  constructor(label: string, className = '') {
    const button = this.element;
    button.id = `game-select-${++nextId}`;
    button.type = 'button';
    button.className = `game-select ${className}`.trim();
    button.setAttribute('role', 'combobox');
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    this.text.className = 'game-select-value';
    const arrow = document.createElement('span');
    arrow.className = 'game-select-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    button.append(this.text, arrow);
    this.layer.className = 'game-select-layer';
    this.popup.className = 'game-select-popup';
    this.popup.id = `${button.id}-options`;
    this.popup.setAttribute('role', 'listbox');
    this.popup.setAttribute('aria-label', label);
    this.layer.append(this.popup);

    button.onpointerdown = ev => {
      this.inputMode = ev.pointerType === 'mouse' ? 'mouse' : 'touch';
      // 聊天正在输入时，等 click 再移焦点，避免键盘先收起使按钮从手指下移开。
      ev.preventDefault();
      ev.stopPropagation();
    };
    button.onclick = ev => {
      ev.stopPropagation();
      if (ev.detail === 0) this.inputMode = 'keyboard';
      if (this.state.expanded) this.close(true);
      else this.open();
    };
    button.onkeydown = this.keyDown;
    this.layer.onpointerdown = ev => {
      ev.stopPropagation();
      this.inputMode = ev.pointerType === 'mouse' ? 'mouse' : 'touch';
      if (ev.pointerType === 'mouse' || ev.target === this.layer) ev.preventDefault();
      this.gesture = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: !ev.isPrimary };
    };
    this.layer.onpointermove = ev => {
      const gesture = this.gesture;
      if (gesture && gesture.id === ev.pointerId && Math.hypot(ev.clientX - gesture.x, ev.clientY - gesture.y) > 8) gesture.moved = true;
      if (ev.pointerType !== 'mouse') return;
      const row = this.rowAt(ev.target);
      if (row) { this.state.activate(row.dataset.value!); this.renderActive(); }
    };
    this.layer.onpointercancel = () => { if (this.gesture) this.gesture.moved = true; };
    // 保留触摸滚动，但阻止抬指后的兼容鼠标事件把焦点移到 body，打断聊天键盘避让。
    this.layer.onmousedown = ev => { ev.preventDefault(); ev.stopPropagation(); };
    // 等整个点击完成才撤掉遮罩，避免关闭列表时的抬指事件落到地图。
    this.layer.onclick = ev => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!this.state.expanded || this.gesture?.moved) return;
      if (ev.target === this.layer) { this.close(true); return; }
      const row = this.rowAt(ev.target);
      if (!row || row.getAttribute('aria-disabled') === 'true') return;
      this.state.activate(row.dataset.value!);
      this.commit();
    };
    this.layer.oncontextmenu = ev => { ev.preventDefault(); ev.stopPropagation(); this.close(true); };
    this.layer.addEventListener('wheel', ev => {
      ev.stopPropagation();
      if (!this.popup.contains(ev.target as Node)) ev.preventDefault();
    }, { passive: false });
    this.render();
  }

  get value(): string { return this.state.selected ?? ''; }
  set value(value: string) { this.state.setValue(value); this.render(); }
  get disabled(): boolean { return this.element.disabled; }
  set disabled(disabled: boolean) {
    this.blocked = disabled;
    if (disabled) this.close();
    this.render();
  }
  get hidden(): boolean { return !!this.element.hidden; }
  set hidden(hidden: boolean) { if (hidden) this.close(); this.element.hidden = hidden; }
  get title(): string { return this.element.title; }
  set title(title: string) { this.element.title = title; }

  setOptions(options: readonly SelectOption[]): void {
    const wasExpanded = this.state.expanded;
    this.state.setOptions(options);
    if (wasExpanded && !this.state.expanded) this.close();
    this.render();
  }

  focus(): void { if (!this.disposed) this.element.focus({ preventScroll: true }); }

  close(refocus = false): void {
    const wasOpen = this.layer.isConnected;
    this.state.close();
    this.layer.remove();
    this.gesture = null;
    this.observer.disconnect();
    this.resizeObserver.disconnect();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.reveal = false;
    if (expandedSelect === this) expandedSelect = null;
    document.removeEventListener('keydown', this.keyDown, true);
    document.removeEventListener('focusin', this.focusChanged);
    window.removeEventListener('resize', this.viewportChanged);
    window.removeEventListener('scroll', this.scrolled, true);
    window.visualViewport?.removeEventListener('resize', this.viewportChanged);
    window.visualViewport?.removeEventListener('scroll', this.viewportChanged);
    this.element.setAttribute('aria-expanded', 'false');
    this.element.removeAttribute('aria-controls');
    this.element.removeAttribute('aria-activedescendant');
    if (refocus && wasOpen && this.element.isConnected && !this.element.disabled && !this.hidden) this.focus();
  }

  dispose(): void {
    this.close();
    this.disposed = true;
    this.onChange = undefined;
    this.element.onpointerdown = this.element.onclick = this.element.onkeydown = null;
    this.element.remove();
    this.rows.clear();
  }

  private open(): void {
    if (this.disposed || this.state.expanded || this.element.disabled || !this.element.isConnected || !this.state.open()) return;
    expandedSelect?.close();
    expandedSelect = this;
    this.gesture = null;
    const owner = this.element.closest('dialog[open]') ?? document.body;
    owner.append(this.layer);
    this.focus();
    this.render();
    this.place();
    if (!this.state.expanded) return;
    this.revealActive();
    for (let ancestor: HTMLElement | null = this.element; ancestor; ancestor = ancestor.parentElement) {
      this.observer.observe(ancestor, { childList: true, attributes: true, attributeFilter: ['hidden', 'open', 'style', 'class', 'disabled'] });
      this.resizeObserver.observe(ancestor);
    }
    document.addEventListener('keydown', this.keyDown, true);
    document.addEventListener('focusin', this.focusChanged);
    window.addEventListener('resize', this.viewportChanged);
    window.addEventListener('scroll', this.scrolled, true);
    window.visualViewport?.addEventListener('resize', this.viewportChanged);
    window.visualViewport?.addEventListener('scroll', this.viewportChanged);
  }

  private commit(): void {
    this.place();
    if (this.disposed || this.element.disabled || !this.element.isConnected) { this.close(); return; }
    const value = this.state.commit();
    this.close(true);
    this.render();
    if (value !== undefined) this.onChange?.(value, this.inputMode);
  }

  private render(): void {
    this.text.textContent = this.state.choice?.label ?? (this.state.options.length ? '请选择' : '暂无可选项');
    this.text.title = this.text.textContent;
    this.element.disabled = this.blocked || !this.state.enabled.length;
    this.element.setAttribute('aria-expanded', String(this.state.expanded));
    if (!this.state.expanded) return;
    this.element.setAttribute('aria-controls', this.popup.id);
    const retained = new Set(this.state.options.map(option => option.value));
    for (const [value, row] of this.rows) {
      if (!retained.has(value)) { row.remove(); this.rows.delete(value); }
    }
    this.state.options.forEach((option, index) => {
      let row = this.rows.get(option.value);
      if (!row) {
        row = document.createElement('div');
        row.id = `${this.popup.id}-${++this.nextOptionId}`;
        row.className = 'game-select-option';
        row.dataset.value = option.value;
        row.setAttribute('role', 'option');
        this.rows.set(option.value, row);
      }
      if (row.textContent !== option.label) row.textContent = option.label;
      row.setAttribute('aria-disabled', String(!!option.disabled));
      if (this.popup.children[index] !== row) this.popup.insertBefore(row, this.popup.children[index] ?? null);
    });
    this.renderActive();
    this.schedulePlace();
  }

  private renderActive(): void {
    for (const [value, row] of this.rows) {
      row.setAttribute('aria-selected', String(value === this.state.selected));
      row.classList.toggle('active', value === this.state.active);
    }
    const active = this.state.active === null ? undefined : this.rows.get(this.state.active);
    if (active) this.element.setAttribute('aria-activedescendant', active.id);
    else this.element.removeAttribute('aria-activedescendant');
  }

  private rowAt(target: EventTarget | null): HTMLElement | null {
    const row = target instanceof Element ? target.closest<HTMLElement>('.game-select-option') : null;
    return row && this.popup.contains(row) ? row : null;
  }

  private readonly keyDown = (ev: KeyboardEvent): void => {
    // 列表收起后，Esc 交回外层聊天或面板处理。
    if (ev.key === 'Escape' && !this.state.expanded) return;
    ev.stopPropagation();
    if (ev.isComposing || ev.keyCode === 229 || ev.ctrlKey || ev.metaKey) return;
    this.inputMode = 'keyboard';
    if (ev.key === 'Tab') { this.close(); return; }
    if (ev.key === 'Escape') {
      if (this.state.expanded) { ev.preventDefault(); this.close(true); }
      return;
    }
    const navigation = ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(ev.key);
    const confirm = ev.key === 'Enter' || ev.key === ' ';
    const printable = !ev.altKey && [...ev.key].length === 1;
    if ((!navigation && !confirm && !printable) || (ev.altKey && ev.key !== 'ArrowDown')) return;
    ev.preventDefault();
    const wasOpen = this.state.expanded;
    if (!wasOpen) this.open();
    if (!this.state.expanded) return;
    if (confirm) { if (wasOpen && !ev.repeat) this.commit(); return; }
    if (ev.key === 'Home' || ev.key === 'End') this.state.edge(ev.key === 'End');
    else if (wasOpen && !ev.altKey && navigation) this.state.move(ev.key === 'ArrowDown' ? 1 : -1);
    else if (printable) this.state.search(ev.key, performance.now());
    this.renderActive();
    this.revealActive();
  };

  private readonly focusChanged = (ev: FocusEvent): void => {
    if (ev.target !== document.body && ev.target !== this.element && !this.layer.contains(ev.target as Node)) this.close();
  };
  private readonly scrolled = (ev: Event): void => {
    // 只在锚点随祖先/页面滚动时关闭。输入框光标滚动、聊天新消息和列表自身滚动
    // 不会挪动锚点，不能因此吞掉刚打开的招募选项。
    if (!(ev.target instanceof Node) || ev.target.contains(this.element)) this.close();
  };
  private readonly viewportChanged = (): void => this.schedulePlace(true);

  private schedulePlace(reveal = false): void {
    this.reveal ||= reveal;
    if (this.frame || !this.state.expanded) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.place();
      if (this.reveal) this.revealActive();
      this.reveal = false;
    });
  }

  private place(): void {
    if (!this.state.expanded) return;
    const anchor = this.element.getBoundingClientRect();
    if (!this.element.isConnected || this.element.disabled || !anchor.width || !anchor.height || this.element.closest('[hidden]') ||
      getComputedStyle(this.element).visibility === 'hidden' || this.element.closest('dialog:not([open])')) {
      this.close(); return;
    }
    const vp = window.visualViewport, style = getComputedStyle(this.layer);
    const left = (vp?.offsetLeft ?? 0) + parseFloat(style.paddingLeft);
    const top = (vp?.offsetTop ?? 0) + parseFloat(style.paddingTop);
    const right = (vp?.offsetLeft ?? 0) + (vp?.width ?? window.innerWidth) - parseFloat(style.paddingRight);
    const bottom = (vp?.offsetTop ?? 0) + (vp?.height ?? window.innerHeight) - parseFloat(style.paddingBottom);
    if (anchor.bottom <= top || anchor.top >= bottom || anchor.right <= left || anchor.left >= right) { this.close(); return; }
    const width = Math.max(0, Math.min(Math.max(160, anchor.width), right - left));
    this.popup.style.width = `${width}px`;
    this.popup.style.maxHeight = '280px';
    const desired = Math.min(280, this.popup.scrollHeight + 4);
    const below = Math.max(0, bottom - anchor.bottom - 6), above = Math.max(0, anchor.top - top - 6);
    const down = below >= desired || below >= above;
    const height = Math.min(desired, down ? below : above);
    this.popup.style.maxHeight = `${height}px`;
    this.popup.style.left = `${Math.max(left, Math.min(anchor.left, right - width))}px`;
    this.popup.style.top = `${down ? anchor.bottom + 6 : anchor.top - height - 6}px`;
  }

  private revealActive(): void {
    const row = this.state.active === null ? undefined : this.rows.get(this.state.active);
    if (!row || !this.state.expanded) return;
    // 只移动列表内部的滚动条，不能让 scrollIntoView 带着人物面板一起滚动。
    const top = row.offsetTop, bottom = top + row.offsetHeight;
    if (top < this.popup.scrollTop) this.popup.scrollTop = top;
    else if (bottom > this.popup.scrollTop + this.popup.clientHeight) this.popup.scrollTop = bottom - this.popup.clientHeight;
  }
}
