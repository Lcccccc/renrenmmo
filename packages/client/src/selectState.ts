export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/** 浏览位置和已确认的值分开，方向键不会提前换造型或切换聊天草稿。 */
export class SelectState {
  options: readonly SelectOption[] = [];
  selected: string | null = null;
  active: string | null = null;
  expanded = false;
  private searchText = '';
  private searchedAt = -Infinity;

  get choice(): SelectOption | undefined { return this.options.find(option => option.value === this.selected); }
  get enabled(): readonly SelectOption[] { return this.options.filter(option => !option.disabled); }

  setOptions(options: readonly SelectOption[]): void {
    this.options = options.map(option => ({ ...option }));
    if (!this.choice) this.selected = null;
    if (!this.enabled.some(option => option.value === this.active)) this.active = this.initial();
    if (!this.enabled.length) this.close();
  }

  setValue(value: string): void {
    const selected = this.options.some(option => option.value === value) ? value : null;
    if (selected === this.selected) return;
    this.selected = selected;
    if (this.expanded) this.active = this.initial();
  }

  open(): boolean {
    if (!this.enabled.length) return false;
    this.expanded = true;
    this.active = this.initial();
    this.searchText = '';
    return true;
  }

  close(): void {
    this.expanded = false;
    this.active = null;
    this.searchText = '';
    this.searchedAt = -Infinity;
  }

  activate(value: string): void {
    if (this.expanded && this.enabled.some(option => option.value === value)) this.active = value;
  }

  move(step: -1 | 1): void {
    if (!this.expanded) return;
    const choices = this.enabled, index = choices.findIndex(option => option.value === this.active);
    this.active = choices[Math.max(0, Math.min(choices.length - 1, index + step))]?.value ?? null;
  }

  edge(last: boolean): void {
    if (this.expanded) this.active = (last ? this.enabled.at(-1) : this.enabled[0])?.value ?? null;
  }

  search(character: string, now: number): void {
    if (!this.expanded) return;
    const text = character.toLocaleLowerCase();
    this.searchText = now - this.searchedAt > 700 ? text : this.searchText + text;
    this.searchedAt = now;
    const repeated = [...this.searchText].every(value => value === text);
    const prefix = repeated ? text : this.searchText;
    const choices = this.enabled;
    const current = choices.findIndex(option => option.value === this.active);
    const start = repeated ? current + 1 : Math.max(0, current);
    for (let offset = 0; offset < choices.length; offset++) {
      const option = choices[(start + offset) % choices.length];
      if (option.label.toLocaleLowerCase().startsWith(prefix)) { this.active = option.value; return; }
    }
  }

  commit(): string | undefined {
    if (!this.expanded || !this.enabled.some(option => option.value === this.active)) return;
    const value = this.active!;
    const changed = value !== this.selected;
    this.selected = value;
    this.close();
    return changed ? value : undefined;
  }

  private initial(): string | null {
    return this.enabled.find(option => option.value === this.selected)?.value ?? this.enabled[0]?.value ?? null;
  }
}
