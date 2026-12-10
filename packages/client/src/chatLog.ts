import type { ChatEntry } from '@mmo/shared';

/** 只增删发生变化的消息行，保留滚动中的阅读位置和可点击的角色名。 */
export class ChatLog {
  private readonly rows = new Map<number, HTMLLIElement>();
  following = true;

  constructor(private readonly list: HTMLOListElement) {}

  reset(): void {
    this.following = true;
    this.rows.clear();
    this.list.replaceChildren();
  }

  scrolled(): void {
    if (this.list.clientHeight) {
      this.following = this.list.scrollHeight - this.list.clientHeight - this.list.scrollTop <= 2;
    }
  }

  goToLatest(): void {
    this.following = true;
    this.list.scrollTop = this.list.scrollHeight;
  }

  reveal(id: number): void {
    const row = this.rows.get(id);
    if (row) {
      this.list.scrollTop = row.offsetTop;
      this.scrolled();
    }
  }

  isVisible(id: number): boolean {
    const row = this.rows.get(id);
    const height = this.list.clientHeight;
    if (!row || !row.offsetHeight || !height) return false;
    const top = this.list.scrollTop;
    const visible = Math.min(row.offsetTop + row.offsetHeight, top + height) - Math.max(row.offsetTop, top);
    // 聊天记录被队伍栏压到不足一行时，边缘露出的几个像素不能算读到消息。
    if (visible < Math.min(row.offsetHeight, Math.max(16, height / 2)) - 1) return false;
    const dom = typeof Element !== 'undefined' && this.list instanceof Element && typeof getComputedStyle === 'function';
    if (!dom) return true;
    const style = getComputedStyle(this.list);
    const lineHeight = parseFloat(style.lineHeight) || 16;
    const readable = Math.min(row.offsetHeight, Math.max(lineHeight, height / 2)) - 1;
    if (visible < readable || style.visibility !== 'visible') return false;
    const listRect = this.list.getBoundingClientRect(), rowRect = row.getBoundingClientRect();
    if (!listRect.height || !rowRect.height) return false;
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft ?? 0, topEdge = viewport?.offsetTop ?? 0;
    const right = left + (viewport?.width ?? window.innerWidth);
    const bottom = topEdge + (viewport?.height ?? window.innerHeight);
    if (Math.min(rowRect.right, listRect.right, right) <= Math.max(rowRect.left, listRect.left, left)) return false;
    const shown = Math.min(rowRect.bottom, listRect.bottom, bottom) - Math.max(rowRect.top, listRect.top, topEdge);
    return shown >= readable * (rowRect.height / row.offsetHeight);
  }

  /** 按实际换行高度容纳最近的消息，旧记录仍可向上滚动查看。 */
  recentHeight(count: number): number {
    return [...this.rows.values()].slice(-count).reduce((height, row) => height + row.offsetHeight, 0);
  }

  render(messages: readonly ChatEntry[], makeRow: (message: ChatEntry) => HTMLLIElement): void {
    const retained = new Set(messages.map(m => m.id));
    let anchor: HTMLLIElement | undefined;
    let offset = 0;
    if (!this.following) {
      // 过期行可能夹在别的频道里。记下第一条仍保留的可见消息和行内偏移，再更新 DOM。
      for (const [id, row] of this.rows) {
        if (retained.has(id) && row.offsetTop + row.offsetHeight > this.list.scrollTop) {
          anchor = row;
          offset = row.offsetTop - this.list.scrollTop;
          break;
        }
      }
    }
    for (const [id, row] of this.rows) {
      if (!retained.has(id)) { row.remove(); this.rows.delete(id); }
    }
    for (const message of messages) {
      if (this.rows.has(message.id)) continue;
      const row = makeRow(message);
      this.rows.set(message.id, row);
      this.list.append(row);
    }
    if (this.following) this.goToLatest();
    else if (anchor) this.list.scrollTop = anchor.offsetTop - offset;
  }
}
