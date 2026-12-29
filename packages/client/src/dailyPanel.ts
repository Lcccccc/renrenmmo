import {
  ACHIEVEMENTS, DAILY_CHEST_REWARDS, DAILY_GOALS, DAILY_STREAK_MILESTONES, FESTIVAL_ERRORS,
  IMPRINT_MILESTONES, MONTHLY_GOAL_WEEKS, TITLE_NAMES, WEEKLY_BONUS_THRESHOLDS,
  achievementTierReady, achievementValue, dailyChestReady, imprintMilestoneReady, imprintPoints, milestoneAvailable,
} from '@mmo/shared';
import type { FestivalErrorReason, FestivalOp, FestivalReward, QuestSnapshot, TitleId } from '@mmo/shared';
import type { FestivalRequest } from './festivalPanel';
import type { Hud } from './hud';
import { itemIcon, uiIcon } from './ui';

type Page = 'daily' | 'imprint' | 'weekly';

const TABS: Record<Page, string> = { daily: '每日任务', imprint: '长期成就', weekly: '每周悬赏' };

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = '') {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}

function textReward(reward: FestivalReward | undefined): HTMLElement {
  const row = node('div', 'festival-reward');
  if (!reward) return row;
  if (reward.gold) {
    const span = node('span', 'festival-reward-item');
    span.append(itemIcon('gold'), document.createTextNode(`${reward.gold}`));
    row.append(span);
  }
  if (reward.sigils) {
    const span = node('span', 'festival-reward-item');
    span.append(itemIcon('battle_sigil'), document.createTextNode(`×${reward.sigils}`));
    row.append(span);
  }
  if (reward.embers) {
    const span = node('span', 'festival-reward-item');
    span.append(itemIcon('dragon_ember'), document.createTextNode(`×${reward.embers}`));
    row.append(span);
  }
  for (const item of reward.items ?? []) {
    const span = node('span', 'festival-reward-item');
    span.append(itemIcon(item.id), document.createTextNode(`×${item.count}`));
    row.append(span);
  }
  if (reward.sparks) row.append(node('span', 'festival-reward-spark', `积分 +${reward.sparks}`));
  return row;
}

function button(text: string, action: () => void, cls = 'festival-btn'): HTMLButtonElement {
  const el = node('button', cls, text);
  el.type = 'button';
  el.onclick = action;
  return el;
}

function titleName(id: TitleId): string {
  return TITLE_NAMES[id];
}

/** 判断每日任务里是否有可领取奖励，用于 HUD 每日任务挂牌红点。 */
export function dailyRewardReady(state: QuestSnapshot | null): boolean {
  if (!state) return false;
  const { meta, weekly } = state;
  if (DAILY_GOALS.some((goal, i) => (meta.daily.progress[i] ?? 0) >= goal.target && !meta.daily.claimedGoals.includes(i))) return true;
  if (DAILY_CHEST_REWARDS.some((_, i) => dailyChestReady(meta.daily, i))) return true;
  if (DAILY_STREAK_MILESTONES.some((m) => milestoneAvailable(meta.streak, meta.streakClaimed, m.day))) return true;
  if (ACHIEVEMENTS.some((def) => def.tiers.some((_, tier) => achievementTierReady(meta, def.id, tier)))) return true;
  if (IMPRINT_MILESTONES.some((_, i) => imprintMilestoneReady(meta, i))) return true;
  if (meta.monthly.weeks.length >= MONTHLY_GOAL_WEEKS && !meta.monthly.claimed) return true;
  if (WEEKLY_BONUS_THRESHOLDS.some((threshold) => weekly.delivered.length >= threshold && !weekly.bonusClaimed.includes(threshold))) return true;
  return false;
}

type PanelHud = Pick<Hud, 'onBeforePanelOpen' | 'hideItemTooltip' | 'closePanels' | 'setExternalPanel'>;

/** 每日任务面板：HUD「每日任务」挂牌打开的独立窗口，含每日任务、长期成就与每周悬赏。 */
export class DailyPanel {
  private readonly dialog = node('dialog', 'game-panel story-dialog festival-panel daily-panel');
  private readonly nav = node('nav', 'festival-tabs hope-tabs');
  private readonly content = node('div', 'festival-content hope-content');
  private readonly message = node('div', 'festival-message');
  private tab: Page = 'daily';
  private state: QuestSnapshot | null = null;
  private messageTimer?: number;
  onBadge?: (ready: boolean) => void;

  constructor(
    private readonly hud: PanelHud,
    private readonly send: (msg: FestivalRequest) => boolean,
    private readonly getState: () => QuestSnapshot | null,
  ) {
    this.dialog.id = 'daily-panel';
    const header = node('header', 'panel-header');
    const title = node('h2', 'panel-title', '每日任务');
    title.id = 'daily-title';
    this.dialog.setAttribute('aria-labelledby', title.id);
    const close = button('', () => this.close(), 'panel-close');
    close.ariaLabel = '关闭每日任务';
    close.append(uiIcon('close'));
    header.append(title, close);
    this.nav.setAttribute('aria-label', '每日任务页面');
    for (const key of Object.keys(TABS) as Page[]) {
      const tab = button(TABS[key], () => this.select(key), 'festival-tab');
      tab.dataset.page = key;
      this.nav.append(tab);
    }
    this.message.setAttribute('role', 'status');
    this.dialog.append(header, this.nav, this.content, this.message);
    this.dialog.addEventListener('cancel', event => { event.preventDefault(); this.close(); });
    this.dialog.addEventListener('keydown', event => event.stopPropagation());
    document.body.append(this.dialog);
  }

  get open(): boolean {
    return this.dialog.open;
  }

  show(): void {
    this.hud.onBeforePanelOpen?.();
    this.hud.hideItemTooltip();
    this.hud.closePanels();
    this.state = this.getState();
    this.message.textContent = '';
    this.content.scrollTop = 0;
    this.dialog.showModal();
    this.hud.setExternalPanel(true);
    this.onBadge?.(dailyRewardReady(this.state));
    this.render();
  }

  close(): void {
    if (!this.open) return;
    this.dialog.close();
    this.hud.setExternalPanel(false);
    this.onBadge?.(dailyRewardReady(this.getState()));
  }

  setState(state: QuestSnapshot): void {
    this.state = state;
    this.onBadge?.(dailyRewardReady(state));
    if (this.open) this.render();
  }

  error(reason: FestivalErrorReason): void {
    this.showMessage(FESTIVAL_ERRORS[reason] ?? '操作没有成功，请稍后再试。');
  }

  dispose(): void {
    if (this.messageTimer !== undefined) window.clearTimeout(this.messageTimer);
    this.messageTimer = undefined;
    this.close();
    this.dialog.remove();
  }

  private showMessage(text: string): void {
    this.message.textContent = text;
    if (this.messageTimer !== undefined) window.clearTimeout(this.messageTimer);
    this.messageTimer = window.setTimeout(() => { this.message.textContent = ''; this.messageTimer = undefined; }, 4200);
  }

  private select(tab: Page): void {
    this.tab = tab;
    this.message.textContent = '';
    this.content.scrollTop = 0;
    this.render();
  }

  private act(op: FestivalOp, a?: number, b?: number): void {
    const sent = this.send({ t: 'festival', op, ...(a === undefined ? {} : { a }), ...(b === undefined ? {} : { b }) });
    if (!sent) this.showMessage('当前无法发送请求，请稍后再试。');
  }

  private render(): void {
    this.dialog.dataset.section = this.tab;
    for (const tab of this.nav.querySelectorAll<HTMLButtonElement>('button')) {
      tab.setAttribute('aria-pressed', String(tab.dataset.page === this.tab));
    }
    const state = this.state ?? this.getState();
    if (!state) {
      this.content.replaceChildren(node('p', 'festival-empty', '正在读取每日任务进度…'));
      return;
    }
    const body = this.tab === 'daily' ? this.renderDaily(state)
      : this.tab === 'imprint' ? this.renderImprint(state) : this.renderWeekly(state);
    this.content.replaceChildren(body);
  }

  private sectionHead(title: string, note: string): HTMLElement {
    const head = node('div', 'festival-head');
    head.append(node('h3', 'festival-heading', title), node('p', 'festival-note', note));
    return head;
  }

  private progress(value: number, max: number): HTMLElement {
    const bar = node('div', 'festival-progress');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(max));
    bar.setAttribute('aria-valuenow', String(value));
    const fill = node('div', 'festival-progress-fill');
    fill.style.width = `${max <= 0 ? 0 : Math.min(100, Math.round(value / max * 100))}%`;
    bar.append(fill);
    return bar;
  }

  private card(cls: string): HTMLElement {
    return node('article', `festival-card ${cls}`);
  }

  private renderDaily(state: QuestSnapshot): HTMLElement {
    const meta = state.meta;
    const root = node('div', 'festival-page');
    root.append(this.sectionHead('每日任务', `今日完成 ${DAILY_GOALS.filter((goal, i) => (meta.daily.progress[i] ?? 0) >= goal.target).length} / ${DAILY_GOALS.length} 项 · 连续活跃 ${meta.streak} 天（累计 ${meta.activeDays} 天）`));
    const goals = node('div', 'festival-list');
    DAILY_GOALS.forEach((goal, index) => {
      const progress = meta.daily.progress[index] ?? 0;
      const claimed = meta.daily.claimedGoals.includes(index);
      const card = this.card('festival-goal');
      const info = node('div', 'festival-card-main');
      info.append(node('strong', 'festival-card-title', goal.name), node('span', 'festival-card-desc', goal.desc));
      info.append(this.progress(progress, goal.target));
      const label = node('span', 'festival-progress-text', `${progress} / ${goal.target}`);
      info.append(label, textReward(goal.reward));
      const action = button(claimed ? '已领取' : progress >= goal.target ? '领取' : '未完成',
        () => this.act('dailyGoal', index), 'festival-btn');
      action.disabled = claimed || progress < goal.target;
      card.append(info, action);
      goals.append(card);
    });
    root.append(goals);

    const chest = node('div', 'festival-row');
    DAILY_CHEST_REWARDS.forEach((entry, index) => {
      const claimed = meta.daily.claimedChests.includes(index);
      const ready = dailyChestReady(meta.daily, index);
      const card = this.card('festival-mini');
      card.append(node('strong', 'festival-card-title', `活跃宝箱 · ${entry.need} 项完成`));
      card.append(textReward(entry.reward));
      const action = button(claimed ? '已领取' : ready ? '开启宝箱' : `差 ${Math.max(0, entry.need - DAILY_GOALS.filter((goal, i) => (meta.daily.progress[i] ?? 0) >= goal.target).length)} 项`,
        () => this.act('dailyChest', index));
      action.disabled = claimed || !ready;
      card.append(action);
      chest.append(card);
    });
    root.append(chest);

    const streak = node('div', 'festival-row');
    DAILY_STREAK_MILESTONES.forEach((entry, index) => {
      const claimed = meta.streakClaimed.includes(entry.day);
      const ready = milestoneAvailable(meta.streak, meta.streakClaimed, entry.day);
      const card = this.card('festival-mini');
      card.append(node('strong', 'festival-card-title', `连续活跃 ${entry.day} 天`));
      card.append(this.progress(meta.streak, entry.day), textReward(entry.reward));
      const action = button(claimed ? '已领取' : ready ? '领取' : `连续 ${meta.streak} / ${entry.day} 天`, () => this.act('dailyStreak', index));
      action.disabled = claimed || !ready;
      card.append(action);
      streak.append(card);
    });
    root.append(streak);

    const monthly = this.card('festival-monthly');
    const monthlyInfo = node('div', 'festival-card-main');
    monthlyInfo.append(node('strong', 'festival-card-title', '月度全清大礼'),
      node('span', 'festival-card-desc', `本月完成 ${MONTHLY_GOAL_WEEKS} 次周常全清（每周交付 6 条悬赏）即可领取。本月已记 ${meta.monthly.weeks.length} / ${MONTHLY_GOAL_WEEKS} 周。`));
    monthlyInfo.append(this.progress(meta.monthly.weeks.length, MONTHLY_GOAL_WEEKS), textReward({ gold: 888, sigils: 8, embers: 2, items: [{ id: 'gold_key', count: 1 }, { id: 'forge_ingot', count: 3 }] }));
    const monthlyBtn = button(meta.monthly.claimed ? '本月已领取' : '领取月度大礼', () => this.act('monthly'));
    monthlyBtn.disabled = meta.monthly.claimed || meta.monthly.weeks.length < MONTHLY_GOAL_WEEKS;
    monthly.append(monthlyInfo, monthlyBtn);
    root.append(monthly);
    return root;
  }

  private renderImprint(state: QuestSnapshot): HTMLElement {
    const meta = state.meta;
    const points = imprintPoints(meta);
    const root = node('div', 'festival-page');
    root.append(this.sectionHead('长期成就', `印记点 ${points} · 六类长期成就随日常游玩自然累积，领取成就后获得印记点。`));
    const pointHead = node('div', 'festival-points');
    pointHead.append(node('strong', 'festival-points-value', `${points}`), node('span', 'festival-points-label', '印记点'));
    const milestones = node('div', 'festival-row');
    IMPRINT_MILESTONES.forEach((milestone, index) => {
      const claimed = meta.imprintClaimed.includes(milestone.points);
      const ready = imprintMilestoneReady(meta, index);
      const card = this.card('festival-mini');
      card.append(node('strong', 'festival-card-title', `${milestone.points} 分里程碑`), textReward(milestone.reward));
      if (milestone.unlockTitle) card.append(node('span', 'festival-card-desc', `解锁称号「${titleName(milestone.unlockTitle)}」`));
      const action = button(claimed ? '已领取' : ready ? '领取' : `${points} / ${milestone.points} 分`, () => this.act('imprint', index));
      action.disabled = claimed || !ready;
      card.append(action);
      milestones.append(card);
    });
    root.append(pointHead, milestones);

    const list = node('div', 'festival-list');
    ACHIEVEMENTS.forEach((def, defIndex) => {
      const value = achievementValue(meta, def.id);
      const card = this.card('festival-achievement');
      const head = node('div', 'festival-card-main');
      head.append(node('strong', 'festival-card-title', `${def.icon} ${def.name}`), node('span', 'festival-card-desc', `${def.desc} · 当前 ${value}`));
      card.append(head);
      const tiers = node('div', 'festival-tiers');
      def.tiers.forEach((tier, tierIndex) => {
        const claimed = meta.achievements.includes(`${def.id}:${tierIndex}`);
        const ready = achievementTierReady(meta, def.id, tierIndex);
        const row = node('div', 'festival-tier');
        row.append(node('span', 'festival-tier-progress', `${Math.min(value, tier.target)} / ${tier.target} · ${tier.points} 印记`), textReward(tier.reward));
        const action = button(claimed ? '已领' : ready ? '领取' : '未达成', () => this.act('achieve', defIndex, tierIndex), 'festival-btn small');
        action.disabled = claimed || !ready;
        row.append(action);
        tiers.append(row);
      });
      card.append(tiers);
      list.append(card);
    });
    root.append(list);
    return root;
  }

  private renderWeekly(state: QuestSnapshot): HTMLElement {
    const weekly = state.weekly;
    const meta = state.meta;
    const delivered = weekly.delivered.length;
    const root = node('div', 'festival-page');
    root.append(this.sectionHead('每周悬赏', `本周已交付 ${delivered} / 6 条悬赏。交付悬赏后，回到这里领取追加奖励。`));
    root.append(this.progress(delivered, 6));
    const row = node('div', 'festival-row');
    WEEKLY_BONUS_THRESHOLDS.forEach((threshold) => {
      const claimed = weekly.bonusClaimed.includes(threshold);
      const ready = delivered >= threshold && !claimed;
      const reward: FestivalReward = threshold === 3
        ? { gold: 140 + (state.weekly.levels[0] ?? 1) * 6, sigils: 3 }
        : { gold: 260 + (state.weekly.levels[0] ?? 1) * 10, sigils: 5, embers: 1 };
      const card = this.card('festival-mini');
      card.append(node('strong', 'festival-card-title', `交付 ${threshold} 单`), textReward(reward));
      const action = button(claimed ? '已领取' : ready ? '领取追加奖励' : `${delivered} / ${threshold} 单`, () => this.act('weeklyBonus', threshold));
      action.disabled = claimed || !ready;
      card.append(action);
      row.append(card);
    });
    root.append(row);
    const monthly = this.card('festival-monthly');
    monthly.append(node('strong', 'festival-card-title', '月度全清进度'),
      node('span', 'festival-card-desc', `交付满 6 单记为一次全清，本月 ${meta.monthly.weeks.length} / ${MONTHLY_GOAL_WEEKS} 周。月度大礼在「每日任务」页领取。`));
    root.append(monthly);
    return root;
  }
}