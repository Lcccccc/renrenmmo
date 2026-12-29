import {
  FESTIVAL_ERRORS, NEWYEAR_DATE_RANGE, NEWYEAR_DAILY_POINTS, NEWYEAR_DAYS, NEWYEAR_END, NEWYEAR_FORTUNES,
  NEWYEAR_NAME, NEWYEAR_SHOP, NEWYEAR_SIGN_REWARDS, NEWYEAR_TASKS, NEWYEAR_WORLD_TIERS,
  newYearDailyClaimedPoints, newYearFortuneIndex, newYearReadyTaskIndexes, newYearReadyTaskPoints, newYearSignDay,
  newYearTaskProgress, newYearTaskReady, newyearActive, newyearCountdown, newyearDay, newyearEndsAt, newyearPhase,
} from '@mmo/shared';
import type { FestivalErrorReason, FestivalOp, FestivalReward, NewyearPhase, QuestSnapshot } from '@mmo/shared';
import type { Hud } from './hud';
import { itemIcon, uiIcon } from './ui';

type PanelHud = Pick<Hud, 'onBeforePanelOpen' | 'hideItemTooltip' | 'closePanels' | 'setExternalPanel'>;
export type FestivalRequest = { t: 'festival'; op: FestivalOp; a?: number; b?: number };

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

/** 判断岁启新元是否有可领取奖励，用于活动入口红点。 */
export function newyearRewardReady(state: QuestSnapshot | null, worldSparks: number, now = Date.now()): boolean {
  if (!state || !newyearActive(now)) return false;
  const { newyear } = state;
  const day = newYearSignDay(now);
  if (day >= 0 && !newyear.signDays.includes(day)) return true;
  const fortuneDay = newYearFortuneIndex(now);
  if (fortuneDay >= 0 && !newyear.fortuneDays.includes(fortuneDay)) return true;
  if (NEWYEAR_TASKS.some((_, i) => newYearTaskReady(newyear, i))) return true;
  if (NEWYEAR_WORLD_TIERS.some((tier, i) => worldSparks >= tier.need && !newyear.worldClaimed.includes(i))) return true;
  return false;
}

type CountdownUnit = 'days' | 'hours' | 'minutes' | 'seconds';
const COUNTDOWN_UNITS: readonly { key: CountdownUnit; label: string }[] = [
  { key: 'days', label: '天' },
  { key: 'hours', label: '时' },
  { key: 'minutes', label: '分' },
  { key: 'seconds', label: '秒' },
];

/** 元旦「岁启新元」活动面板：活动前显示开启倒计时，活动期间展示活动内容，结束后关闭并隐藏入口。 */
export class FestivalPanel {
  private readonly dialog = node('dialog', 'game-panel story-dialog festival-panel');
  private readonly content = node('div', 'festival-content');
  private readonly message = node('div', 'festival-message');
  private state: QuestSnapshot | null = null;
  private worldSparks = 0;
  private phase: NewyearPhase | null = null;
  private countdownEls: Partial<Record<CountdownUnit, HTMLElement>> = {};
  private messageTimer?: number;
  private readonly clockTimer: number;
  onBadge?: (ready: boolean) => void;
  onPhase?: (phase: NewyearPhase) => void;

  constructor(
    private readonly hud: PanelHud,
    private readonly send: (msg: FestivalRequest) => boolean,
    private readonly getState: () => QuestSnapshot | null,
    private readonly getWorldSparks: () => number,
    private readonly getNow: () => number = () => Date.now(),
  ) {
    const header = node('header', 'panel-header');
    const title = node('h2', 'panel-title', '岁启新元');
    title.id = 'festival-title';
    this.dialog.setAttribute('aria-labelledby', title.id);
    const close = button('', () => this.close(), 'panel-close');
    close.ariaLabel = '关闭岁启新元';
    close.append(uiIcon('close'));
    header.append(title, close);
    this.message.setAttribute('role', 'status');
    this.dialog.append(header, this.content, this.message);
    this.dialog.addEventListener('cancel', event => { event.preventDefault(); this.close(); });
    this.dialog.addEventListener('keydown', event => event.stopPropagation());
    document.body.append(this.dialog);
    this.clockTimer = window.setInterval(() => this.tick(), 250);
  }

  get open(): boolean { return this.dialog.open; }

  /** 接好回调后立即同步一次阶段，并让面板接管入口显隐与倒计时。 */
  syncNow(): void {
    this.tick();
  }

  show(): void {
    const now = this.getNow();
    const phase = this.syncPhase(now);
    if (phase === 'ended') return;
    this.hud.onBeforePanelOpen?.();
    this.hud.hideItemTooltip();
    this.hud.closePanels();
    this.state = this.getState();
    this.worldSparks = this.getWorldSparks();
    this.message.textContent = '';
    this.content.scrollTop = 0;
    this.dialog.showModal();
    this.hud.setExternalPanel(true);
    this.render();
  }

  close(): void {
    if (!this.open) return;
    this.dialog.close();
    this.hud.setExternalPanel(false);
    this.countdownEls = {};
    this.onBadge?.(newyearRewardReady(this.getState(), this.getWorldSparks(), this.getNow()));
  }

  dispose(): void {
    window.clearInterval(this.clockTimer);
    if (this.messageTimer !== undefined) window.clearTimeout(this.messageTimer);
    this.messageTimer = undefined;
    this.close();
    this.dialog.remove();
  }

  setState(state: QuestSnapshot): void {
    this.state = state;
    this.worldSparks = this.getWorldSparks();
    this.onBadge?.(newyearRewardReady(state, this.worldSparks, this.getNow()));
    if (this.open) this.render();
  }

  setWorld(sparks: number): void {
    this.worldSparks = sparks;
    this.onBadge?.(newyearRewardReady(this.state ?? this.getState(), sparks, this.getNow()));
    if (this.open) this.render();
  }

  private syncPhase(now: number): NewyearPhase {
    const phase = newyearPhase(now);
    const previous = this.phase;
    if (previous === phase) return phase;
    this.phase = phase;
    this.onPhase?.(phase);
    if (previous !== null) {
      if (phase === 'ended') {
        if (this.open) this.close();
        else this.onBadge?.(false);
      } else {
        this.onBadge?.(newyearRewardReady(this.state ?? this.getState(), this.getWorldSparks(), now));
        if (phase === 'active' && this.open) {
          this.message.textContent = '';
          this.content.scrollTop = 0;
          this.render();
          this.showMessage('新岁已启，活动现已开放。');
        }
      }
    }
    return phase;
  }

  private tick(): void {
    const now = this.getNow();
    const phase = this.syncPhase(now);
    if (this.open && phase === 'before') this.updateCountdown(now);
  }

  error(reason: FestivalErrorReason): void {
    this.showMessage(FESTIVAL_ERRORS[reason] ?? '操作没有成功，请稍后再试。');
  }

  private showMessage(text: string): void {
    this.message.textContent = text;
    if (this.messageTimer !== undefined) window.clearTimeout(this.messageTimer);
    this.messageTimer = window.setTimeout(() => { this.message.textContent = ''; this.messageTimer = undefined; }, 4200);
  }

  private act(op: FestivalOp, a?: number, b?: number): void {
    const sent = this.send({ t: 'festival', op, ...(a === undefined ? {} : { a }), ...(b === undefined ? {} : { b }) });
    if (!sent) this.showMessage('当前无法发送请求，请稍后再试。');
  }

  private render(): void {
    const now = this.getNow();
    const phase = newyearPhase(now);
    this.dialog.dataset.section = 'newyear';
    this.dialog.dataset.phase = phase;
    const scroll = this.content.scrollTop;
    if (phase === 'before') {
      this.countdownEls = {};
      this.content.replaceChildren(this.renderNewYearCountdown(now));
      this.content.scrollTop = scroll;
      return;
    }
    this.countdownEls = {};
    const state = this.state ?? this.getState();
    if (!state) {
      this.content.replaceChildren(node('p', 'festival-empty', '正在读取新岁进度…'));
      return;
    }
    this.content.replaceChildren(this.renderNewYear(state));
    this.content.scrollTop = scroll;
  }

  private renderNewYearCountdown(now: number): HTMLElement {
    const page = node('div', 'festival-page festival-countdown-page');
    const card = node('section', 'festival-countdown');
    card.setAttribute('aria-label', `${NEWYEAR_NAME}活动开启倒计时`);
    const title = document.createElement('img');
    title.className = 'festival-countdown-title';
    title.src = '/ui/newyear-title.png';
    title.alt = NEWYEAR_NAME;
    title.draggable = false;
    const kicker = node('span', 'festival-countdown-kicker', '元旦限定');
    const sub = node('p', 'festival-countdown-sub', '距离新岁开启还有');
    const clock = node('div', 'festival-countdown-clock');
    clock.setAttribute('role', 'timer');
    clock.setAttribute('aria-live', 'off');
    const cd = newyearCountdown(now);
    for (const { key, label } of COUNTDOWN_UNITS) {
      const cell = node('div', `festival-countdown-unit festival-countdown-${key}`);
      const value = node('strong', 'festival-countdown-value', String(cd[key]).padStart(2, '0'));
      value.dataset.countdown = key;
      this.countdownEls[key] = value;
      cell.append(value, node('span', 'festival-countdown-label', label));
      clock.append(cell);
    }
    const time = node('p', 'festival-countdown-time', '2027 年 1 月 1 日 00:00（北京时间）准时开启');
    const note = node('p', 'festival-countdown-note', '倒计时归零后自动开放，无需刷新。');
    const chips = node('div', 'festival-countdown-chips');
    for (const text of ['三日签到', '每日任务攒积分', '限定外观兑换']) {
      chips.append(node('span', 'festival-countdown-chip', text));
    }
    card.append(title, kicker, sub, clock, time, note, chips);
    page.append(card);
    return page;
  }

  private updateCountdown(now: number): void {
    const cd = newyearCountdown(now);
    for (const { key } of COUNTDOWN_UNITS) {
      const el = this.countdownEls[key];
      const next = String(cd[key]).padStart(2, '0');
      if (el && el.textContent !== next) el.textContent = next;
    }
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
    const card = node('article', `festival-card ${cls}`);
    return card;
  }

  private renderNewYear(state: QuestSnapshot): HTMLElement {
    const now = this.getNow();
    const active = newyearActive(now);
    const day = newyearDay(now);
    const signDay = newYearSignDay(now);
    const fortuneDay = newYearFortuneIndex(now);
    const fortune = fortuneDay >= 0 ? NEWYEAR_FORTUNES[fortuneDay] : undefined;
    const ny = state.newyear;
    const root = node('div', 'festival-page');
    const claimedPoints = newYearDailyClaimedPoints(ny);
    const readyTasks = active ? newYearReadyTaskIndexes(ny) : [];
    const readyPoints = active ? newYearReadyTaskPoints(ny) : 0;
    const worldReady = active
      ? NEWYEAR_WORLD_TIERS.filter((tier, index) => this.worldSparks >= tier.need && !ny.worldClaimed.includes(index)).length
      : 0;
    const signReady = active && signDay >= 0 && !ny.signDays.includes(signDay);
    const fortuneReady = active && !!fortune && !ny.fortuneDays.includes(fortuneDay);
    const banner = node('div', 'festival-banner');
    banner.append(node('strong', 'festival-banner-title', '岁启新元 · 元旦限定'),
      node('span', 'festival-banner-sub', active ? `元旦三天活动 · 第 ${day + 1} / ${NEWYEAR_DAYS} 天 · 我的积分 ${ny.sparks}` : `活动时间 ${NEWYEAR_DATE_RANGE} · 我的积分 ${ny.sparks}`),
      node('span', 'festival-banner-note', active ? `今日任务已领 ${claimedPoints} / ${NEWYEAR_DAILY_POINTS} 积分 · 每日签到与瑞签可领 · 距结束还有 ${Math.max(0, Math.ceil((newyearEndsAt() - now) / 3600_000))} 小时` : now < NEWYEAR_END ? '2027 年 1 月 1 日 00:00 开启，做满一天可兑头像框和称号，三天做完兑换坐骑。' : '活动结束后仍可佩戴已获得的头像框、称号与坐骑。'));
    root.append(banner);

    const jumps = node('nav', 'festival-jumps');
    jumps.setAttribute('aria-label', '新岁页面分区');
    const jump = (label: string, targetId: string, marker?: 'dot' | number) => {
      const el = button(label, () => {
        this.content.querySelector<HTMLElement>(`#${targetId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 'festival-jump');
      el.dataset.jump = targetId;
      if (marker === 'dot') {
        el.append(node('span', 'festival-jump-dot'));
        el.setAttribute('aria-label', `${label}，今日可领`);
      } else if (typeof marker === 'number' && marker > 0) {
        el.append(node('span', 'festival-jump-count', String(marker)));
        el.setAttribute('aria-label', `${label}，${marker} 项可领`);
      }
      return el;
    };
    jumps.append(
      jump('签到', 'festival-sign', signReady ? 'dot' : undefined),
      jump('瑞签', 'festival-fortune', fortuneReady ? 'dot' : undefined),
      jump('任务', 'festival-tasks', readyTasks.length),
      jump('兑换', 'festival-shop'),
      jump('全服', 'festival-world', worldReady),
    );
    root.append(jumps);

    const dailyGrid = node('div', 'festival-daily');
    const signWrap = this.card('festival-sign');
    signWrap.id = 'festival-sign';
    signWrap.append(node('strong', 'festival-card-title', '三日签到'));
    const signGrid = node('div', 'festival-sign-grid');
    NEWYEAR_SIGN_REWARDS.forEach((reward, index) => {
      const signed = ny.signDays.includes(index);
      const today = active && signDay === index;
      const cell = node('div', `festival-sign-day${signed ? ' signed' : ''}${today ? ' today' : ''}`);
      cell.append(node('span', 'festival-sign-day-label', `第 ${index + 1} 天`));
      cell.append(textReward(reward));
      if (today && !signed) cell.append(button('签到领取', () => this.act('newyearSign')));
      else cell.append(node('span', 'festival-sign-state', signed ? '已签到' : !active ? (now < NEWYEAR_END ? '未开始' : '已结束') : signDay > index ? '已错过' : '未到日期'));
      signGrid.append(cell);
    });
    signWrap.append(signGrid);

    const fortuneClaimed = fortuneDay >= 0 && ny.fortuneDays.includes(fortuneDay);
    const fortuneCard = this.card(`festival-fortune${fortuneClaimed ? ' is-claimed' : ''}${fortuneReady ? ' is-ready' : ''}`);
    fortuneCard.id = 'festival-fortune';
    const fortuneHead = node('div', 'festival-fortune-head');
    fortuneHead.append(node('span', 'festival-fortune-seal', '签'));
    const fortuneInfo = node('div', 'festival-card-main');
    fortuneInfo.append(node('strong', 'festival-card-title', '今日瑞签'));
    if (fortune) fortuneInfo.append(node('span', 'festival-fortune-title', fortune.title));
    else fortuneInfo.append(node('span', 'festival-card-desc', active ? '今日已解签。' : now < NEWYEAR_END ? '活动开启后每日可解一次。' : '活动已结束。'));
    fortuneHead.append(fortuneInfo);
    fortuneCard.append(fortuneHead);
    if (fortune) {
      fortuneCard.append(node('p', 'festival-fortune-line', `“${fortune.line}”`), textReward(fortune.reward));
      if (active) {
        const fortuneBtn = button(fortuneClaimed ? '已解签' : '解签领礼', () => this.act('newyearFortune'), 'festival-btn');
        fortuneBtn.disabled = fortuneClaimed;
        fortuneCard.append(fortuneBtn);
      } else {
        fortuneCard.append(node('span', 'festival-sign-state', fortuneClaimed ? '已解签' : '已结束'));
      }
    }
    dailyGrid.append(signWrap, fortuneCard);
    root.append(dailyGrid);

    const taskSummary = this.card('festival-tasks-summary');
    const summaryHead = node('div', 'festival-summary-head');
    const summaryInfo = node('div', 'festival-card-main');
    summaryInfo.append(
      node('strong', 'festival-card-title', `今日活动任务 · 已领 ${claimedPoints} / ${NEWYEAR_DAILY_POINTS} 积分`),
      node('p', 'festival-card-desc', '每日 0 点重置，每项每天可完成一次。做满一天共 100 积分，可兑换头像框「岁启金环」和称号「岁启新元」；坐骑「岁焰瑞牛」需要 210 积分，三天全部做完才够兑换。'));
    const claimAll = button(
      !active ? (now < NEWYEAR_END ? '未开始' : '已结束') : readyTasks.length ? `一键领取 +${readyPoints} 积分` : ny.taskClaimed.length >= NEWYEAR_TASKS.length ? '今日已领完' : '暂无可领',
      () => this.act('newyearClaimAll'), 'festival-btn festival-claim-all');
    claimAll.disabled = !active || readyTasks.length === 0;
    summaryHead.append(summaryInfo, claimAll);
    taskSummary.append(summaryHead, this.progress(claimedPoints, NEWYEAR_DAILY_POINTS));
    const lanternRow = node('div', 'festival-lantern-row');
    const litCount = Math.min(NEWYEAR_TASKS.length, ny.taskClaimed.length);
    lanternRow.append(node('span', 'festival-lantern-label', `今日彩灯 ${litCount} / ${NEWYEAR_TASKS.length}`));
    const lanterns = node('div', 'festival-lanterns');
    lanterns.setAttribute('aria-label', `今日彩灯 ${litCount} / ${NEWYEAR_TASKS.length} 已点亮`);
    NEWYEAR_TASKS.forEach((task, index) => {
      const claimed = ny.taskClaimed.includes(index);
      const ready = readyTasks.includes(index);
      const lantern = node('span', `festival-lantern${claimed ? ' lit' : ready ? ' is-ready' : ''}`);
      lantern.title = task.name;
      lanterns.append(lantern);
    });
    lanternRow.append(lanterns);
    taskSummary.append(lanternRow);

    const taskBlock = node('div', 'festival-block');
    taskBlock.id = 'festival-tasks';
    taskBlock.append(this.sectionHead('今日活动任务', '击杀、拾取、开箱、悬赏、委托与强化都会自动累计进度；每日 0 点重置，完成后点击领取，或一键领走今天已完成的积分。'));
    taskBlock.append(taskSummary);
    const tasks = node('div', 'festival-list');
    NEWYEAR_TASKS.forEach((task, index) => {
      const progress = newYearTaskProgress(ny, index);
      const claimed = ny.taskClaimed.includes(index);
      const ready = active && newYearTaskReady(ny, index);
      const card = this.card(`festival-task${ready ? ' is-ready' : ''}${claimed ? ' is-claimed' : ''}`);
      const info = node('div', 'festival-card-main');
      info.append(node('strong', 'festival-card-title', task.name), node('span', 'festival-card-desc', task.desc));
      info.append(this.progress(progress, task.target));
      info.append(node('span', 'festival-progress-text', claimed ? `${task.target} / ${task.target} · 已领取` : `${progress} / ${task.target}`));
      info.append(textReward({ sparks: task.sparks }));
      const action = button(claimed ? '已领取' : ready ? `领取 +${task.sparks} 积分` : active ? '进行中' : now < NEWYEAR_END ? '未开始' : '已结束', () => this.act('newyearTask', index));
      action.disabled = claimed || !ready;
      card.append(info, action);
      tasks.append(card);
    });
    taskBlock.append(tasks);
    root.append(taskBlock);

    const mountOwned = ny.shopBought.includes('mount');
    const mountHint = mountOwned ? '已拥有坐骑'
      : !active ? ''
        : ny.sparks >= 210 ? '已可兑换坐骑「岁焰瑞牛」' : `距离坐骑「岁焰瑞牛」还差 ${210 - ny.sparks} 积分`;
    const shop = node('div', 'festival-shop');
    NEWYEAR_SHOP.forEach((item, index) => {
      const owned = item.unique && ny.shopBought.includes(item.id);
      const affordable = active && ny.sparks >= item.cost && !owned;
      const card = this.card('festival-shop-card');
      const icon = node('span', 'festival-shop-icon', item.icon);
      const info = node('div', 'festival-card-main');
      info.append(node('strong', 'festival-card-title', item.name), node('span', 'festival-card-desc', item.desc));
      if (item.reward) info.append(textReward(item.reward));
      const action = button(owned ? '已拥有' : `${item.cost} 积分兑换`, () => this.act('newyearShop', index));
      action.disabled = !affordable;
      card.append(icon, info, action);
      shop.append(card);
    });
    const shopBlock = node('div', 'festival-block');
    shopBlock.id = 'festival-shop';
    shopBlock.append(this.sectionHead('积分兑换', `我的积分 ${ny.sparks}${mountHint ? ` · ${mountHint}` : ''} · 限定外观永不过期，高级材料可重复兑换。兑换的外观请到游戏菜单「账号」页佩戴或骑乘。`));
    shopBlock.append(shop);
    root.append(shopBlock);

    const world = this.card('festival-world');
    world.append(node('strong', 'festival-card-title', `全服积分 · ${this.worldSparks}`),
      node('p', 'festival-card-desc', '活动期间所有玩家获得的积分都会点亮全服进度，达标后每人都能领一份嘉奖。'));
    world.append(this.progress(this.worldSparks, NEWYEAR_WORLD_TIERS[NEWYEAR_WORLD_TIERS.length - 1]!.need));
    const worldRow = node('div', 'festival-row');
    NEWYEAR_WORLD_TIERS.forEach((tier, index) => {
      const claimed = ny.worldClaimed.includes(index);
      const ready = active && this.worldSparks >= tier.need && !claimed;
      const cell = this.card('festival-mini');
      cell.append(node('strong', 'festival-card-title', `${tier.label} · ${tier.need}`), textReward(tier.reward));
      const action = button(claimed ? '已领取' : ready ? '领取' : `${this.worldSparks} / ${tier.need}`, () => this.act('newyearWorld', index));
      action.disabled = claimed || !ready;
      cell.append(action);
      worldRow.append(cell);
    });
    world.append(worldRow);
    const worldBlock = node('div', 'festival-block');
    worldBlock.id = 'festival-world';
    worldBlock.append(this.sectionHead('全服共庆', '所有人的活动积分都会推进全服进度；达到档位后在这里领取嘉奖。'), world);
    root.append(worldBlock);
    return root;
  }
}