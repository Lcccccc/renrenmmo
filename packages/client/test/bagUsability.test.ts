import { afterEach, describe, expect, it, vi } from 'vitest';
import { readBag } from '@mmo/shared';
import { BagPanel } from '../src/bag';
import { Hud } from '../src/hud';

afterEach(() => vi.unstubAllGlobals());

function setup() {
  // 仅替代 DOM 容器；HUD 法力更新、背包可用性与详情按钮均执行实际代码。
  class Element {
    children: Element[] = [];
    className = '';
    textContent = '';
    disabled = false;
    dataset: Record<string, string> = {};
    style: Record<string, string> = {};
    setAttribute() {}
    append(...children: Element[]) { this.children.push(...children); }
    replaceChildren(...children: Element[]) { this.children = children; }
  }
  vi.stubGlobal('document', { createElement: () => new Element(), createElementNS: () => new Element() });
  const bag: BagPanel = Object.create(BagPanel.prototype);
  const detail = new Element(), closeMenu = vi.fn();
  Object.assign(bag, {
    classId: 'mage', alive: true, canHeal: false, canUseOther: false, canRestoreMana: false,
    canHealReason: '生命已满', bag: readBag({ mana_potion: 3 }), gear: {},
    choice: { item: 'mana_potion', index: 0 }, element: { hidden: false }, detail,
    discardDialog: { pending: false, close: vi.fn() }, closeContextMenu: closeMenu,
    render: () => Reflect.apply(Reflect.get(bag, 'renderDetail'), bag, []),
  });
  const hud: Hud = Object.create(Hud.prototype);
  Object.assign(hud, {
    classId: 'mage', mana: 0, maxMana: 100, currentHp: 100, maxHp: 100,
    potionReadyAt: 0, level: 15, currentItems: { mana_potion: 3 }, skillCooldowns: {},
    manaBar: new Element(), manaText: new Element(), manaFill: new Element(),
    player: { element: { classList: { toggle() {} } } }, bag,
    actionBar: { update: vi.fn() },
  });
  const button = () => detail.children.find(node => node.className === 'armory-actions')!.children[0];
  const update = (mana: number, cooling = false) => {
    Reflect.set(hud, 'potionReadyAt', cooling ? performance.now() + 5000 : 0);
    hud.setMana(mana, 100);
  };
  return { update, button, closeMenu };
}

describe('已打开的法力药水详情', () => {
  it('仅法力改变也刷新按钮，满法力与缺法力可来回切换且清理旧菜单', () => {
    const s = setup();
    s.update(100);
    expect(s.button()).toMatchObject({ textContent: '法力已满', disabled: true });
    s.closeMenu.mockClear();
    s.update(50);
    expect(s.button()).toMatchObject({ textContent: '使用', disabled: false });
    expect(s.closeMenu).toHaveBeenCalledOnce();
    s.update(100);
    expect(s.button()).toMatchObject({ textContent: '法力已满', disabled: true });
    const button = s.button();
    s.update(100);
    expect(s.button()).toBe(button);
  });
  it('冷却与法力同时改变时按同一份最新状态渲染', () => {
    const s = setup();
    s.update(50, true);
    expect(s.button().disabled).toBe(true);
    s.update(100, false);
    expect(s.button()).toMatchObject({ textContent: '法力已满', disabled: true });
    s.update(50, true);
    expect(s.button()).toMatchObject({ textContent: '使用', disabled: true });
    s.update(50, false);
    expect(s.button()).toMatchObject({ textContent: '使用', disabled: false });
  });
});
