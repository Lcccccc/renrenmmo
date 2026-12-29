import {
  TALENT_MAX_POINTS, TALENT_ROUTE_MAX_POINTS, TALENT_SPECS, SKILLS, nodeRank, talentSpec, talentNode,
  talentNodeDescription, learnTalentProblem, talentPointsForLevel, talentSpecLayout, talentSpecSpent,
} from '@mmo/shared';
import type {
  AutoLearnTalents, LearnTalent, ResetTalents, SkillId, TalentNode, TalentSpec, TalentSpecId, TalentState, TalentStateMessage,
} from '@mmo/shared';
import { ACTION_DRAG_TYPE } from './actionBindings';
import { actionIcons } from './actionBar';
import { uiIcon, uiText } from './ui';

type TalentRequest = LearnTalent | AutoLearnTalents | ResetTalents;

function block(className: string, ...children: (Node | string)[]): HTMLDivElement {
  const node = document.createElement('div');
  node.className = className;
  node.append(...children);
  return node;
}

function button(className: string, label: string, click: () => void): HTMLButtonElement {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  node.textContent = label;
  node.onclick = click;
  return node;
}

function formatPct(value: number): string {
  return `${Math.round(value * 1000) / 10}%`;
}

function nodeEffectText(node: TalentNode): string {
  if (node.kind === 'skill' && node.skillId) {
    const skill = SKILLS[node.skillId];
    const cost: string[] = [];
    if (skill.manaCost) cost.push(`消耗 ${skill.manaCost} 法力`);
    if (skill.focusCost) cost.push(`消耗 ${skill.focusCost} 专注`);
    if (skill.cost) cost.push(`消耗 ${skill.cost} 战技徽记`);
    if (skill.castMs) cost.push(`读条 ${skill.castMs / 1000} 秒`);
    cost.push(`冷却 ${skill.cooldownMs / 1000} 秒`);
    return `主动技能 · ${cost.join(' · ')}`;
  }
  const effects: string[] = [];
  if (node.attributes) {
    const labels = { strength: '力量', dexterity: '敏捷', intelligence: '智慧' } as const;
    for (const key of ['strength', 'dexterity', 'intelligence'] as const) {
      const value = node.attributes[key];
      if (value) effects.push(`${labels[key]} +${value}`);
    }
  }
  if (node.armorPct) effects.push(`护甲 +${formatPct(node.armorPct)}`);
  if (node.damagePct) effects.push(`伤害 +${formatPct(node.damagePct)}`);
  if (node.controlPct) effects.push(`控制时长 +${formatPct(node.controlPct)}`);
  return effects.length ? `每级：${effects.join('，')}` : '被动天赋';
}

function nodeIconName(node: TalentNode, spec: TalentSpec) {
  return node.kind === 'skill' && node.skillId ? actionIcons[node.skillId] : node.icon ?? spec.icon;
}

function milestoneText(spec: TalentSpec, spent: number): string {
  const reached = spec.milestones.filter(item => spent >= item.points);
  if (!reached.length) return '尚未获得路线里程碑加成';
  return reached.map(item => `${item.points} 点「${item.name}」：${item.description.replace(/^.*?：/, '')}`).join('；');
}

/** 升级获得天赋点，四条职业路线自由投入；每条路线满 30 点，剩余 10 点可辅助其他路线。 */
export class TalentPanel {
  readonly element = block('talent-panel');
  private state?: TalentStateMessage;
  private pending?: number;
  private sequence = 0;
  private alive = true;
  private notice = '';
  private selectedSpec?: TalentSpecId;
  private pinnedNodeId?: string;
  private tooltip?: HTMLDivElement;
  private confirm?: HTMLDialogElement;
  onSubmit?: (msg: TalentRequest) => boolean;
  onBindSkill?: (id: SkillId) => void;

  constructor() {
    this.element.addEventListener('keydown', event => event.stopPropagation());
    this.element.addEventListener('click', event => {
      const target = event.target as Element | null;
      if (target && typeof target.closest === 'function' && target.closest('.talent-node, .talent-tooltip')) return;
      this.closeTooltip();
    });
    this.render();
  }

  update(state: TalentStateMessage): void {
    const accepted = this.pending !== undefined && this.pending === state.requestId;
    if (accepted) { this.pending = undefined; this.notice = ''; }
    this.state = state;
    if (!this.selectedSpec || !talentSpec(state.classId, this.selectedSpec)) {
      this.selectedSpec = state.spec ?? TALENT_SPECS[state.classId][0]?.id;
    }
    this.pinnedNodeId = undefined;
    this.render();
  }

  error(requestId: number, text: string): void {
    if (this.pending === requestId) this.pending = undefined;
    this.notice = text;
    this.render();
  }

  setAlive(alive: boolean): void {
    if (this.alive === alive) return;
    this.alive = alive;
    if (!alive) this.closeConfirm();
    this.closeTooltip();
    this.render();
  }

  disconnect(): void {
    this.pending = this.state = undefined;
    this.notice = '';
    this.pinnedNodeId = undefined;
    this.selectedSpec = undefined;
    this.closeConfirm();
    this.closeTooltip();
    this.render();
  }

  closeDialogs(): void {
    this.closeConfirm();
    this.closeTooltip();
  }

  private closeConfirm(): void {
    if (!this.confirm) return;
    if (this.confirm.open) this.confirm.close();
    this.confirm.remove();
    this.confirm = undefined;
  }

  private closeTooltip(): void {
    this.pinnedNodeId = undefined;
    if (this.tooltip) {
      this.tooltip.remove();
      this.tooltip = undefined;
    }
  }

  private send(build: (requestId: number, revision: number) => TalentRequest): void {
    const state = this.state;
    if (!state || this.pending !== undefined || !this.alive) return;
    const requestId = ++this.sequence;
    this.pending = requestId;
    this.notice = '正在保存，请稍候…';
    this.closeTooltip();
    this.render();
    if (!this.onSubmit?.(build(requestId, state.revision))) {
      this.pending = undefined;
      this.notice = '尚未发送，请检查连接后重试。';
      this.render();
    }
  }

  private openResetConfirm(): void {
    const state = this.state;
    if (!state || state.spent <= 0 || this.pending !== undefined || !this.alive) return;
    this.closeConfirm();
    const dialog = document.createElement('dialog');
    dialog.className = 'game-panel talent-confirm';
    dialog.setAttribute('aria-label', '重置天赋');
    const cancel = button('armory-action', '返回', () => this.closeConfirm());
    const accept = button('armory-action', '确认重置', () => {
      if (!this.state || this.state.spent <= 0 || this.pending !== undefined) return;
      const revision = this.state.revision;
      this.closeConfirm();
      this.send(requestId => ({ t: 'resetTalents', requestId, revision }));
    });
    dialog.append(
      uiText('talent-confirm-title', '重置全部天赋'),
      uiText('talent-confirm-text', `将返还 ${state.spent} 点天赋点并清空已学技能与被动，重置后可重新自由搭配四条路线。`),
      block('talent-confirm-actions', cancel, accept),
    );
    dialog.oncancel = event => { event.preventDefault(); this.closeConfirm(); };
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('click', event => { if (event.target === dialog) this.closeConfirm(); });
    this.confirm = dialog;
    this.element.append(dialog);
    dialog.showModal();
    cancel.focus({ preventScroll: true });
  }

  private showTooltip(node: TalentNode, spec: TalentSpec, anchor: HTMLElement, pinned: boolean): void {
    const state = this.state;
    if (!state) return;
    this.closeTooltip();
    if (pinned) this.pinnedNodeId = node.id;
    const rank = nodeRank(state, node.id);
    const full = rank >= node.maxRank;
    const problem = learnTalentProblem(state.classId, state.level, {
      spec: state.spec, investment: state.investment, revision: state.revision,
    }, node.id, 1);
    const specSpent = talentSpecSpent(spec, state.investment);
    const tooltip = block('talent-tooltip');
    tooltip.setAttribute('role', 'tooltip');
    tooltip.dataset.node = node.id;
    tooltip.addEventListener('click', event => event.stopPropagation());
    const head = block('talent-tooltip-head');
    const close = button('talent-tooltip-close', '×', () => this.closeTooltip());
    close.setAttribute('aria-label', '关闭说明');
    head.append(
      uiIcon(nodeIconName(node, spec), 'talent-tooltip-icon'),
      block('talent-tooltip-title',
        uiText('talent-tooltip-name', node.name),
        uiText('talent-tooltip-meta', `${node.level} 级 · ${node.kind === 'skill' ? '主动技能' : '被动天赋'} · ${rank}/${node.maxRank}`),
      ),
      close,
    );
    const description = talentNodeDescription(node);
    const body = block('talent-tooltip-body');
    body.append(uiText('talent-tooltip-desc', description));
    if (node.kind === 'skill') body.append(uiText('talent-tooltip-effect', nodeEffectText(node)));
    const requirements: string[] = [];
    if (node.requires) {
      const req = talentNode(state.classId, node.requires.nodeId);
      requirements.push(`前置：${req?.name ?? node.requires.nodeId} ${node.requires.rank} 点`);
    }
    if (node.requiredPoints) requirements.push(`本路线基础点数：${specSpent}/${node.requiredPoints}`);
    if (requirements.length) body.append(uiText('talent-tooltip-requires', requirements.join(' · ')));
    body.append(uiText('talent-tooltip-route', `「${spec.name}」已投入 ${specSpent}/${TALENT_ROUTE_MAX_POINTS} 点。${milestoneText(spec, specSpent)}`));
    const foot = block('talent-tooltip-foot');
    const status = full ? (node.kind === 'skill' ? '已学会' : '已满级') : problem ?? '可学习';
    foot.append(uiText('talent-tooltip-status', status));
    const learn = button('armory-action talent-learn', full ? (node.kind === 'skill' ? '已学会' : '已满级') : '学习 +1', () => {
      const current = this.state;
      if (!current || full || this.pending !== undefined || !this.alive) return;
      this.send((requestId, revision) => ({ t: 'learnTalent', requestId, revision, nodeId: node.id, count: 1 }));
    });
    learn.disabled = !this.alive || this.pending !== undefined || full || !!problem;
    learn.title = problem ?? (full ? '该天赋已满级' : '消耗 1 点天赋点学习');
    foot.append(learn);
    tooltip.append(head, body, foot);
    const host = typeof document !== 'undefined' && document.body ? document.body : this.element;
    host.append(tooltip);
    this.tooltip = tooltip;
    if (typeof window !== 'undefined' && window.innerWidth >= 640 && typeof anchor.getBoundingClientRect === 'function') {
      const rect = anchor.getBoundingClientRect();
      const width = 300;
      const height = 260;
      let left = rect.right + 10;
      if (left + width > window.innerWidth - 8) left = Math.max(8, rect.left - width - 10);
      let top = rect.top;
      if (top + height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - height - 8);
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    }
  }

  private render(): void {
    this.closeTooltip();
    const state = this.state;
    const locked = !state || this.pending !== undefined || !this.alive;
    if (!state) {
      this.element.replaceChildren(uiText('talent-title', '正在读取天赋…'));
      return;
    }
    const specs = TALENT_SPECS[state.classId];
    if (!this.selectedSpec || !talentSpec(state.classId, this.selectedSpec)) this.selectedSpec = state.spec ?? specs[0]?.id;
    const selected = talentSpec(state.classId, this.selectedSpec) ?? specs[0];
    const primarySpec = talentSpec(state.classId, state.spec);
    const totalPoints = talentPointsForLevel(state.level);
    const heading = block('talent-heading',
      uiText('talent-title', `${state.level} 级天赋 · ${primarySpec ? `主修 ${primarySpec.name}` : '自由搭配'}`),
      uiText('talent-free', `可用 ${state.available} 点 · 已用 ${state.spent}/${totalPoints}`),
    );
    const notice = uiText('talent-notice', this.pending !== undefined ? '正在保存，请稍候…' : this.notice);
    notice.setAttribute('role', 'status');
    const children: (HTMLElement | string)[] = [heading, uiText('talent-help',
      `每升 1 级获得天赋点，30 级满级共 ${TALENT_MAX_POINTS} 点。四条路线自由投入，不锁定路线；每条路线满 ${TALENT_ROUTE_MAX_POINTS} 点，剩余点数可辅助其他路线。鼠标悬停（手机点击）节点查看说明与学习。`), notice];

    const toolbar = block('talent-toolbar');
    const auto = button('armory-action talent-auto', '推荐加点', () => this.send((requestId, revision) => ({
      t: 'autoLearnTalents', requestId, revision,
    })));
    auto.disabled = locked || state.available <= 0;
    auto.title = '优先投入当前主修路线，再补其他路线';
    const reset = button('armory-action talent-reset', '重置天赋', () => this.openResetConfirm());
    reset.disabled = locked || state.spent <= 0;
    reset.title = '返还全部天赋点并清空已投入节点';
    toolbar.append(uiText('talent-spec-summary', primarySpec
      ? `当前主修「${primarySpec.name}」：${primarySpec.summary}`
      : `尚未投入天赋点，四条职业路线都可以自由学习。`), reset, auto);
    children.push(toolbar);

    const talentState: TalentState = { spec: state.spec, investment: state.investment, revision: state.revision };
    const routes = block('talent-routes');
    for (const spec of specs) {
      const spent = talentSpecSpent(spec, talentState.investment);
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'talent-route-tab';
      tab.dataset.spec = spec.id;
      tab.style.setProperty('--route-color', spec.color);
      tab.classList.toggle('selected', spec.id === selected.id);
      tab.classList.toggle('main-route', spec.id === state.spec);
      tab.setAttribute('aria-pressed', String(spec.id === selected.id));
      tab.setAttribute('aria-label', `${spec.name}，已投入 ${spent} 点`);
      const tabHead = block('talent-route-tab-head', uiIcon(spec.icon, 'talent-route-icon'), uiText('talent-route-name', spec.name));
      const pips = block('talent-route-pips');
      for (const m of spec.milestones) {
        const pip = document.createElement('span');
        pip.className = 'talent-route-pip';
        pip.classList.toggle('reached', spent >= m.points);
        pip.textContent = String(m.points);
        pip.title = `${m.name}：${m.description}`;
        pips.append(pip);
      }
      tab.append(tabHead, uiText('talent-route-spent', `${spent}/${TALENT_ROUTE_MAX_POINTS}`), pips);
      if (spec.id === state.spec) tab.append(uiText('talent-route-main', '主修'));
      tab.onclick = () => {
        this.selectedSpec = spec.id;
        this.pinnedNodeId = undefined;
        this.render();
      };
      routes.append(tab);
    }
    children.push(routes);

    const routeHead = block('talent-route-head');
    routeHead.append(
      uiIcon(selected.icon, 'talent-route-emblem'),
      block('talent-route-title',
        uiText('talent-route-heading', selected.name),
        uiText('talent-route-summary', selected.summary),
      ),
    );
    const selectedSpent = talentSpecSpent(selected, talentState.investment);
    routeHead.append(uiText('talent-route-progress', `本路线 ${selectedSpent}/${TALENT_ROUTE_MAX_POINTS}`));
    children.push(routeHead);

    const layout = talentSpecLayout(selected);
    const scroll = block('talent-route-scroll');
    scroll.setAttribute('aria-label', `${selected.name}路线图`);
    const map = block('talent-route-map');
    map.style.setProperty('--talent-tiers', String(layout.tiers));
    map.style.setProperty('--talent-lanes', String(layout.lanes));
    map.style.setProperty('--route-color', selected.color);
    const positions = new Map<string, { x: number; y: number }>();
    for (const placement of layout.placements) {
      positions.set(placement.node.id, {
        x: (placement.tier + .5) / layout.tiers * 100,
        y: (placement.lane + .5) / layout.lanes * 100,
      });
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'talent-links');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    for (const placement of layout.placements) {
      const node = placement.node;
      if (!node.requires) continue;
      const from = positions.get(node.requires.nodeId);
      const to = positions.get(node.id);
      if (!from || !to) continue;
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(from.x));
      line.setAttribute('y1', String(from.y));
      line.setAttribute('x2', String(to.x));
      line.setAttribute('y2', String(to.y));
      const parentLearned = nodeRank(talentState, node.requires.nodeId) >= node.requires.rank;
      const learned = nodeRank(talentState, node.id) > 0;
      line.setAttribute('class', `talent-link${learned ? ' learned' : parentLearned ? ' ready' : ''}`);
      svg.append(line);
    }
    map.append(svg);
    for (const placement of layout.placements) {
      const node = placement.node;
      const rank = nodeRank(talentState, node.id);
      const problem = learnTalentProblem(state.classId, state.level, talentState, node.id, 1);
      const full = rank >= node.maxRank;
      const nodeEl = document.createElement('button');
      nodeEl.type = 'button';
      nodeEl.className = 'talent-node';
      nodeEl.dataset.node = node.id;
      nodeEl.dataset.spec = selected.id;
      nodeEl.classList.toggle('learned', rank > 0);
      nodeEl.classList.toggle('available', !problem && !full);
      nodeEl.classList.toggle('maxed', full);
      nodeEl.classList.toggle('locked', !!problem && !full && rank === 0);
      nodeEl.style.setProperty('grid-column', String(placement.tier + 1));
      nodeEl.style.setProperty('grid-row', String(placement.lane + 1));
      nodeEl.setAttribute('aria-label', `${node.name} ${rank}/${node.maxRank}，${full ? '已满级' : problem ?? '可学习'}`);
      const icon = uiIcon(nodeIconName(node, selected), 'talent-node-icon');
      const name = uiText('talent-node-name', node.name);
      const rankEl = uiText('talent-node-rank', `${rank}/${node.maxRank}`);
      const meta = uiText('talent-node-meta', `${node.level}级`);
      nodeEl.append(icon, block('talent-node-text', name, meta), rankEl);
      nodeEl.onmouseenter = () => this.showTooltip(node, selected, nodeEl, false);
      nodeEl.onmouseleave = () => {
        if (this.pinnedNodeId !== node.id) this.closeTooltip();
      };
      nodeEl.onfocus = () => this.showTooltip(node, selected, nodeEl, false);
      nodeEl.onblur = () => {
        if (this.pinnedNodeId !== node.id) this.closeTooltip();
      };
      nodeEl.onclick = event => {
        event?.stopPropagation();
        if (this.pinnedNodeId === node.id) {
          this.closeTooltip();
        } else {
          this.pinnedNodeId = node.id;
          this.showTooltip(node, selected, nodeEl, true);
        }
      };
      map.append(nodeEl);
    }
    scroll.append(map);
    children.push(scroll);

    const milestones = block('talent-milestones');
    for (const item of selected.milestones) {
      const reached = selectedSpent >= item.points;
      const chip = block('talent-milestone');
      chip.classList.toggle('reached', reached);
      chip.title = item.description;
      chip.append(uiText('talent-milestone-points', `${item.points} 点`), uiText('talent-milestone-name', item.name));
      milestones.append(chip);
    }
    children.push(milestones);

    const learnedNodes: TalentNode[] = [];
    for (const spec of specs) {
      for (const node of spec.nodes) {
        if (node.kind === 'skill' && nodeRank(talentState, node.id) > 0) learnedNodes.push(node);
      }
    }
    const learned = block('talent-learned');
    learned.append(uiText('talent-learned-title', `已学主动技能（${learnedNodes.length}）`));
    if (!learnedNodes.length) {
      learned.append(uiText('talent-learned-help', '还没有学习主动技能。在路线图中点击技能节点，学习后在这里拖动到快捷栏，或点击「绑定」选择快捷格。'));
    } else {
      for (const node of learnedNodes) {
        const skillId = node.skillId!;
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'talent-skill-chip';
        chip.draggable = true;
        chip.append(uiIcon(actionIcons[skillId]), uiText('talent-skill-name', SKILLS[skillId].name));
        chip.title = '拖到快捷栏任意一格，或点击「绑定」选择快捷格';
        chip.ondragstart = event => {
          if (!event.dataTransfer) { event.preventDefault(); return; }
          event.dataTransfer.effectAllowed = 'copy';
          event.dataTransfer.setData(ACTION_DRAG_TYPE, JSON.stringify({ kind: 'skill', id: skillId }));
        };
        const bind = button('armory-action talent-bind', '绑定', () => this.onBindSkill?.(skillId));
        bind.title = `把${SKILLS[skillId].name}绑定到快捷栏`;
        learned.append(chip, bind);
      }
      learned.append(uiText('talent-learned-help', '电脑可直接把技能拖到快捷栏；触屏点击「绑定」再选择快捷格。'));
    }
    children.push(learned);
    this.element.replaceChildren(...children);
  }
}

