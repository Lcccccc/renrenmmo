/** 背包装备操作弹窗：点选物品后直接弹出详情、属性对比、符文与操作按钮。 */
export class EquipCompareDialog {
  private readonly dialog = document.createElement('dialog');
  private readonly body = document.createElement('div');

  constructor(private readonly onDismiss?: () => boolean | void) {
    this.dialog.className = 'equip-compare-dialog';
    this.dialog.setAttribute('aria-label', '装备详情');
    this.body.className = 'equip-compare-dialog-body';
    this.dialog.append(this.body);
    // 点遮罩、按 Esc 都只关闭弹窗；按键不传给地图快捷键或聊天。
    this.dialog.addEventListener('click', event => {
      if (event.target === this.dialog) this.dismiss();
    });
    this.dialog.addEventListener('cancel', event => {
      event.preventDefault();
      this.dismiss();
    });
    this.dialog.addEventListener('keydown', event => event.stopPropagation());
    document.body.append(this.dialog);
  }

  get open(): boolean {
    return this.dialog.open;
  }

  show(content: HTMLElement): void {
    const wasOpen = this.dialog.open;
    this.body.replaceChildren(content);
    if (!wasOpen) {
      this.dialog.showModal();
      this.body.querySelector<HTMLElement>('.equip-compare-close')?.focus({ preventScroll: true });
    }
  }

  close(): void {
    if (this.dialog.open) this.dialog.close();
  }

  private dismiss(): void {
    if (this.onDismiss?.() === false) return;
    this.close();
  }
}