import { afterEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/game';
import { TalentPanel } from '../src/talentPanel';
import type { TalentStateMessage } from '@mmo/shared';

class Control {
  children: Control[] = [];
  parent?: Control;
  className = '';
  textContent = '';
  title = '';
  draggable = false;
  disabled = false;
  open = false;
  styleVars: Record<string, string> = {};
  style = { setProperty: (key: string, value: string) => { this.styleVars[key] = value; } };
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  classList = {
    add: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      names.forEach(name => set.add(name));
      this.className = [...set].join(' ');
    },
    toggle: (name: string, force?: boolean) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      const on = force === undefined ? !set.has(name) : force;
      if (on) set.add(name); else set.delete(name);
      this.className = [...set].join(' ');
    },
  };
  onclick?: (event?: { stopPropagation?: () => void }) => void;
  onmouseenter?: () => void;
  onmouseleave?: () => void;
  onfocus?: () => void;
  onblur?: () => void;
  ondragstart?: (event: unknown) => void;
  oncancel?: (event: unknown) => void;
  addEventListener() {}
  setAttribute(key: string, value: string) { this.attributes[key] = value; }
  getAttribute(key: string) { return this.attributes[key] ?? null; }
  focus() {}
  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter(child => child !== this);
    this.parent = undefined;
  }
  showModal() { this.open = true; }
  close() { this.open = false; }
  append(...children: unknown[]) {
    for (const child of children) {
      if (child instanceof Control) child.parent = this;
      this.children.push(child as Control);
    }
  }
  replaceChildren(...children: unknown[]) {
    this.children = [];
    for (const child of children) {
      if (child instanceof Control) child.parent = this;
      this.children.push(child as Control);
    }
  }
  text(): string {
    return this.textContent + this.children.map(child => child instanceof Control ? child.text() : String(child)).join('');
  }
  all(name: string): Control[] {
    return this.children.flatMap(child => child instanceof Control
      ? (child.className.split(/\s+/).includes(name) ? [child] : []).concat(child.all(name)) : []);
  }
}

function mount() {
  vi.stubGlobal('document', { createElement: () => new Control(), createElementNS: () => new Control() });
  const sent: unknown[] = [];
  const panel = new TalentPanel();
  panel.onSubmit = msg => { sent.push(msg); return true; };
  const hook = vi.fn();
  panel.onBindSkill = hook;
  const root = panel.element as unknown as Control;
  const click = (predicate: (node: Control) => boolean) => {
    const node = root.all('button').find(predicate) ?? root.all('armory-action').find(predicate)
      ?? root.all('talent-learn').find(predicate) ?? root.all('talent-reset').find(predicate);
    if (!node) throw new Error('button not found');
    node.onclick?.();
    return node;
  };
  return { panel, sent, hook, root, click };
}

const state = (over: Partial<TalentStateMessage> = {}): TalentStateMessage => ({
  t: 'talentState', classId: 'adventurer', level: 5, spec: null, investment: {}, spent: 0,
  available: 4, revision: 0, learned: ['dodge', 'jump'], ...over,
});

afterEach(() => vi.unstubAllGlobals());

describe('天赋面板', () => {
  it('展示四条路线，默认选中第一条，节点悬停/点击才显示说明并可学习', () => {
    const { panel, sent, root } = mount();
    panel.update(state());
    const tabs = root.all('talent-route-tab');
    expect(tabs).toHaveLength(4);
    expect(tabs.map(tab => tab.dataset.spec)).toEqual(['protection', 'fury', 'vanguard', 'warlord']);
    expect(tabs[0].className).toContain('selected');
    expect(root.all('talent-node').some(node => node.dataset.node === 'prot_battle_shout')).toBe(true);
    expect(root.all('talent-tooltip')).toHaveLength(0);

    const node = root.all('talent-node').find(item => item.dataset.node === 'prot_battle_shout')!;
    node.onmouseenter?.();
    const tooltip = root.all('talent-tooltip')[0];
    expect(tooltip).toBeDefined();
    expect(tooltip.text()).toContain('战吼');
    expect(tooltip.text()).toContain('护甲提高');
    const learn = tooltip.all('talent-learn')[0];
    expect(learn.disabled).toBe(false);
    learn.onclick?.();
    expect(sent).toEqual([{ t: 'learnTalent', requestId: 1, revision: 0, nodeId: 'prot_battle_shout', count: 1 }]);
    panel.error(1, '测试拒绝');
    expect(root.all('talent-notice')[0].textContent).toContain('测试拒绝');
  });

  it('切换路线显示对应分叉节点，点击节点固定说明、再次点击关闭', () => {
    const { panel, root } = mount();
    panel.update(state());
    const tabs = root.all('talent-route-tab');
    tabs[1].onclick?.();
    expect(root.all('talent-route-tab')[1].className).toContain('selected');
    expect(root.all('talent-node').some(node => node.dataset.node === 'fury_charged_strike')).toBe(true);
    const node = root.all('talent-node').find(item => item.dataset.node === 'fury_charged_strike')!;
    node.onclick?.();
    expect(root.all('talent-tooltip')).toHaveLength(1);
    expect(root.all('talent-tooltip')[0].text()).toContain('蓄力重击');
    node.onclick?.();
    expect(root.all('talent-tooltip')).toHaveLength(0);
  });

  it('学习消耗 1 点，已学主动技能可拖动或点击绑定，推荐加点发送对应请求', () => {
    const { panel, sent, hook, root, click } = mount();
    panel.update(state({
      spec: 'protection', revision: 1, available: 4, spent: 1, investment: { prot_battle_shout: 1 },
      learned: ['dodge', 'jump', 'battleShout'],
    }));
    const node = root.all('talent-node').find(item => item.dataset.node === 'prot_battle_shout')!;
    expect(node.className).toContain('learned');
    const chip = root.all('talent-skill-chip')[0];
    expect(chip.text()).toContain('战吼');
    expect(chip.draggable).toBe(true);
    const payload: Record<string, string> = {};
    chip.ondragstart?.({ dataTransfer: { setData: (k: string, v: string) => { payload[k] = v; } } });
    expect(JSON.parse(payload['application/x-renrenmmo-action'])).toEqual({ kind: 'skill', id: 'battleShout' });
    click(node => node.textContent === '绑定');
    expect(hook).toHaveBeenCalledWith('battleShout');
    click(node => node.textContent === '推荐加点');
    expect(sent[0]).toEqual({ t: 'autoLearnTalents', requestId: 1, revision: 1 });
  });

  it('点数用尽时禁用学习，重置需确认并返还全部点数，断线清空状态', () => {
    const { panel, sent, root, click } = mount();
    panel.update(state({ level: 1, available: 0 }));
    expect(root.all('talent-node').every(node => !node.className.includes('available'))).toBe(true);
    panel.update(state({
      spec: 'protection', revision: 2, available: 0, spent: 1, level: 2,
      investment: { prot_battle_shout: 1 },
    }));
    click(node => node.textContent === '重置天赋');
    expect(root.all('talent-confirm')).toHaveLength(1);
    click(node => node.textContent === '确认重置');
    expect(sent).toEqual([{ t: 'resetTalents', requestId: 1, revision: 2 }]);
    panel.disconnect();
    expect(root.text()).toContain('正在读取天赋');
  });
});

describe('游戏消息接入', () => {
  it('talentState 交给 HUD，talentError 交给天赋面板，升级提示天赋点', () => {
    const game: Game = Object.create(Game.prototype);
    const hud = {
      characterLevel: 10, setHp: vi.fn(), setTargetHp: vi.fn(), setAttributes: vi.fn(),
      setTalents: vi.fn(), talents: { error: vi.fn() }, setBanner: vi.fn(), setProgression: vi.fn(),
    };
    const selfView = { setMaxHp: vi.fn(), setLevel: vi.fn() };
    const play = vi.fn();
    Object.assign(game, {
      selfId: 1, selfClass: 'adventurer', selfHp: 55, selfMaxHp: 99, selfView, selectedId: 0, hud,
      sound: { play }, remotes: new Map(), relics: { panel: { levelChanged: vi.fn() } },
      interactions: { progression: vi.fn() }, military: { setPlayer: vi.fn() },
    });
    const msg = state({ classId: 'adventurer', level: 10, spec: 'protection', available: 3 });
    game.handleMessage(msg);
    expect(hud.setTalents).toHaveBeenCalledWith(msg);
    game.handleMessage({ t: 'talentError', requestId: 7, text: '天赋点不足' });
    expect(hud.talents.error).toHaveBeenCalledWith(7, '天赋点不足');
    game.handleMessage({ t: 'level', id: 1, level: 13, maxHp: 109 });
    expect(selfView.setMaxHp).toHaveBeenLastCalledWith(109, 55);
    expect(play).toHaveBeenCalledExactlyOnceWith('levelUp');
    expect(hud.setBanner).toHaveBeenCalledWith(expect.stringContaining('获得 4 点天赋点'));
  });
});
