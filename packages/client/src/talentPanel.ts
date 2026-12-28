import {
  TALENT_MIN_LEVEL, TALENT_SPECS, SKILLS, nodeRank, talentSpec, talentNode, talentNodeDescription, learnTalentProblem,
} from '@mmo/shared';
import type {
  AutoLearnTalents, LearnTalent, ResetTalents, SkillId, TalentNode, TalentState, TalentStateMessage,
} from '@mmo/shared';
import { ACTION_DRAG_TYPE } from './actionBindings';
import { actionIcons } from './actionBar';
import { uiIcon, uiText } from './ui';

type TalentRequest = LearnTalent | AutoLearnTalents | ResetTalents;

function block(className: string, ...children: (HTMLElement | string)[]): HTMLDivElement {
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

/** 升级获得天赋点，两条职业路线都可自由投入，重置返还点数后再重新搭配。 */
export class TalentPanel {
  readonly element = block('talent-panel');
  private state?: TalentStateMessage;
  private pending?: number;
  private sequence = 0;
  private alive = true;
  private notice = '';
  private confirm?: HTMLDialogElement;
  onSubmit?: (msg: TalentRequest) => boolean;
  onBindSkill?: (id: SkillId) => void;

  constructor() {
    this.element.addEventListener('keydown', event => event.stopPropagation());
    this.render();
  }

  update(state: TalentStateMessage): void {
    const accepted = this.pending !== undefined && this.pending === state.requestId;
    if (accepted) { this.pending = undefined; this.notice = ''; }
    this.state = state;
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
    this.render();
  }

  disconnect(): void {
    this.pending = this.state = undefined;
    this.notice = '';
    this.closeConfirm();
    this.render();
  }

  closeDialogs(): void {
    this.closeConfirm();
  }

  private closeConfirm(): void {
    if (!this.confirm) return;
    if (this.confirm.open) this.confirm.close();
    this.confirm.remove();
    this.confirm = undefined;
  }

  private send(build: (requestId: number, revision: number) => TalentRequest): void {
    const state = this.state;
    if (!state || this.pending !== undefined || !this.alive) return;
    const requestId = ++this.sequence;
    this.pending = requestId;
    this.notice = '正在保存，请稍候…';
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
      uiText('talent-confirm-text', `将返还 ${state.spent} 点天赋点并清空已学技能与被动，重置后可重新自由搭配两条路线。`),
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

  private render(): void {
    const state = this.state;
    const locked = !state || this.pending !== undefined || !this.alive;
    if (!state) {
      this.element.replaceChildren(uiText('talent-title', '正在读取天赋…'));
      return;
    }
    const primary = talentSpec(state.classId, state.spec)?.name ?? '自由搭配';
    const heading = block('talent-heading',
      uiText('talent-title', `${state.level} 级天赋 · 主修 ${primary}`),
      uiText('talent-free', `可用天赋点 ${state.available}`),
    );
    const notice = uiText('talent-notice', this.pending !== undefined ? '正在保存，请稍候…' : this.notice);
    notice.setAttribute('role', 'status');
    const children: (HTMLElement | string)[] = [heading, uiText('talent-help',
      `每升 1 级获得 1 点天赋点（${TALENT_MIN_LEVEL} 级起可使用）。两条路线可以自由混合投入，主修只按投入最多的路线显示；重置返还全部点数。学习主动技能后，把技能拖到快捷栏，或点击「绑定」选择快捷格。`), notice];

    const talentState: TalentState = { spec: state.spec, investment: state.investment, revision: state.revision };
    const toolbar = block('talent-toolbar');
    const primarySpec = talentSpec(state.classId, state.spec);
    const auto = button('armory-action talent-auto', '推荐加点', () => this.send((requestId, revision) => ({
      t: 'autoLearnTalents', requestId, revision,
    })));
    auto.disabled = locked || state.available <= 0;
    auto.title = '优先投入当前主修路线，再补另一条路线';
    const reset = button('armory-action talent-reset', '重置天赋', () => this.openResetConfirm());
    reset.disabled = locked || state.spent <= 0;
    reset.title = '返还全部天赋点并清空已投入节点';
    toolbar.append(uiText('talent-spec-summary', primarySpec
      ? `当前主修「${primarySpec.name}」：${primarySpec.summary}`
      : '尚未投入天赋点，两条职业路线都可以自由学习。'), reset, auto);
    children.push(toolbar);

    const cards = block('talent-specs');
    for (const spec of TALENT_SPECS[state.classId]) {
      const card = block('talent-spec-card');
      card.dataset.spec = spec.id;
      card.style.setProperty('--spec-color', spec.color);
      const invested = spec.nodes.reduce((sum, node) => sum + nodeRank(talentState, node.id), 0);
      const cardHead = block('talent-spec-head',
        uiText('talent-spec-name', spec.name),
        uiText('talent-spec-invested', `已投入 ${invested} 点`),
      );
      card.append(cardHead, uiText('talent-spec-summary', spec.summary));
      const nodes = block('talent-nodes');
      for (const node of spec.nodes) {
        const rank = nodeRank(talentState, node.id);
        const problem = learnTalentProblem(state.classId, state.level, talentState, node.id, 1);
        const full = rank >= node.maxRank;
        const row = block('talent-node');
        row.dataset.node = node.id;
        row.classList.toggle('learned', rank > 0);
        row.classList.toggle('available', !problem && !full);
        row.classList.toggle('maxed', full);
        const title = node.maxRank > 1 ? `${node.name} ${rank}/${node.maxRank}` : node.name;
        const head = block('talent-node-head',
          uiText('talent-node-name', title),
          uiText('talent-node-level', `${node.level} 级 · ${node.kind === 'skill' ? '主动技能' : '被动天赋'}`),
        );
        let description = talentNodeDescription(node);
        if (node.kind === 'skill' && node.skillId) {
          const skill = SKILLS[node.skillId];
          description += ` 冷却 ${skill.cooldownMs / 1000} 秒。`;
        }
        const desc = uiText('talent-node-desc', description);
        const foot = block('talent-node-foot');
        let requirement = '';
        if (node.requires) {
          const req = talentNode(state.classId, node.requires.nodeId);
          requirement = `前置：${req?.name ?? node.requires.nodeId}`;
        }
        const status = full ? '已满级' : problem ?? '可学习';
        foot.append(
          uiText('talent-node-status', `${requirement ? requirement + ' · ' : ''}${status}`),
          uiText('talent-node-rank', rank > 0 ? `已投入 ${rank} 点` : ''),
        );
        const learn = button('armory-action talent-learn', full ? '已满级' : '学习 +1', () => {
          const current = this.state;
          if (!current || full || this.pending !== undefined || !this.alive) return;
          this.send((requestId, revision) => ({ t: 'learnTalent', requestId, revision, nodeId: node.id, count: 1 }));
        });
        learn.disabled = locked || full || !!problem;
        learn.title = problem ?? (full ? '该天赋已满级' : '消耗 1 点天赋点学习');
        if (node.kind === 'skill' && rank === 0) foot.append(learn);
        else if (node.kind === 'passive') foot.append(learn);
        row.append(head, desc, foot);
        nodes.append(row);
      }
      card.append(nodes);
      cards.append(card);
    }
    children.push(cards);

    const learnedNodes: TalentNode[] = [];
    for (const spec of TALENT_SPECS[state.classId]) {
      for (const node of spec.nodes) {
        if (node.kind === 'skill' && nodeRank(talentState, node.id) > 0) learnedNodes.push(node);
      }
    }
    const learned = block('talent-learned');
    learned.append(uiText('talent-learned-title', `已学主动技能（${learnedNodes.length}）`));
    if (!learnedNodes.length) {
      learned.append(uiText('talent-learned-help', '还没有学习主动技能。学习后在这里拖动技能到下方快捷栏，或点击「绑定」选择快捷格。'));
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