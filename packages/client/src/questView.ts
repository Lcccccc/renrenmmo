import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import {
  ANCIENT_DRAGON, BOUNTY_MILESTONES, CLIENT_QUEST_INTERACTION_RANGE, contractBoardPosition, DAILY_BONUS_GOLD,
  DAILY_BONUS_MERIT, DAILY_BONUS_SIGILS, DAILY_BONUS_XP_RATIO, ITEMS, MAX_ACTIVE_CONTRACTS, mentorPosition,
  MONSTERS, patrolSites, STORY_CHAPTERS,
  STORY_CONTENT, storyClue, storyReady, placeStorySites,
} from '@mmo/shared';
import type { ContractOffer, Faction, GameMap, Pathfinder, Point, QuestSnapshot, StoryRequest, StorySite } from '@mmo/shared';
import type { Hud } from './hud';
import { EntityView } from './entities';
import type { CharacterAssets } from './entities';
import type { ItemAssets } from './drops';
import type { WorldReflections } from './daylight';
import { loadItemModel } from './drops';
import { StoryDialog } from './storyDialog';
import { NAVIGATION_PROBLEMS, QuestNavigation } from './questNavigation';
import type { NavigationProblem } from './questNavigation';

export interface QuestLandmark extends Point {
  pickId: number;
  kind: 'mentor' | 'board' | 'clue';
  mesh: THREE.Object3D;
  site?: StorySite;
}

const DIRECTIONS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
const COLLAPSED_KEY = 'mmo25d.questCollapsed';
const DIFFICULTY = { easy: '简易', normal: '标准', hard: '艰险' } as const;
const SITE_NAMES = {
  forest: '松影林', meadow: '南风草甸', ruins: '东岸遗迹', outpost: '西岸旧哨站',
  northBridge: '北桥', middleBridge: '中桥', southBridge: '南桥',
} as const;

function distance(a: Point, x: number, z: number): number {
  return Math.hypot(a.x - x, a.z - z);
}

function heading(point: Point, x: number, z: number): string {
  const sector = Math.round(Math.atan2(point.x - x, z - point.z) / (Math.PI / 4));
  return DIRECTIONS[(sector + 8) % 8]!;
}

function offerTitle(offer: ContractOffer): string {
  if (offer.kind === 'hunt') return `讨伐 ${offer.minLevel ? `${offer.minLevel} 级以上` : ''}${MONSTERS[offer.target!].name}`;
  if (offer.kind === 'patrol') return `巡查 ${offer.sites!.map((site) => SITE_NAMES[site]).join('、')}`;
  return `筹集 ${ITEMS[offer.item!].name}`;
}

function monsterName(kind: keyof typeof MONSTERS | 'ancientDragon'): string {
  return kind === 'ancientDragon' ? ANCIENT_DRAGON.name : MONSTERS[kind].name;
}

/** 正式告示牌模型与现有角色模型组成的任务交互层；所有任务结果仍由服务端判定。 */
export class QuestView {
  readonly landmarks: QuestLandmark[];
  readonly dialog: StoryDialog;
  private readonly group = new THREE.Group();
  private readonly mentor: EntityView;
  private readonly board = new THREE.Group();
  private readonly mentorPoint: Point;
  private readonly boardPoint: Point;
  private readonly sites: ReturnType<typeof patrolSites>;
  private readonly title = document.createElement('strong');
  private readonly toggle = document.createElement('button');
  private readonly toggleLabel = document.createElement('span');
  private readonly content = document.createElement('div');
  private readonly story = document.createElement('div');
  private readonly storyButton = document.createElement('button');
  private readonly inspectButton = document.createElement('button');
  private readonly reviewButton = document.createElement('button');
  private readonly clueDetails = document.createElement('details');
  private readonly clueText = document.createElement('p');
  private readonly daily = document.createElement('div');
  private readonly active = document.createElement('div');
  private readonly offers = document.createElement('div');
  private readonly hint = document.createElement('p');
  private readonly navigationNotice = document.createElement('p');
  private readonly navigation: QuestNavigation;
  private state: QuestSnapshot | null = null;
  private nearMentor = false;
  private nearBoard = false;
  private disposed = false;
  private pendingVisit: QuestLandmark | null = null;
  private x = 0;
  private z = 0;
  private moving = false;

  constructor(
    map: GameMap,
    faction: Faction,
    private readonly hud: Hud,
    scene: THREE.Scene,
    assets: CharacterAssets,
    items: ItemAssets,
    reflections: WorldReflections | undefined,
    private readonly send: (message: StoryRequest | { t: 'contract'; action: 'accept' | 'abandon' | 'turnIn'; offerId: number } | { t: 'daily'; slot: number } | { t: 'bounty'; milestone: number }) => void,
    private readonly pathfinder: Pick<Pathfinder, 'findPath' | 'lineOfSight'>,
    private readonly move: (x: number, z: number) => boolean,
    interact: () => void,
  ) {
    this.navigation = new QuestNavigation(pathfinder);
    this.mentorPoint = mentorPosition(map.size, faction);
    this.boardPoint = contractBoardPosition(map.size, faction);
    this.sites = patrolSites(map);
    this.mentor = new EntityView({ id: -20, kind: 'npc', name: '战团导师', hp: 1, maxHp: 1 }, false, assets, items, reflections);
    this.mentor.place(this.mentorPoint.x, this.mentorPoint.z);
    this.mentor.turnTo(this.boardPoint.x, this.boardPoint.z);
    this.group.add(this.mentor.root);

    this.board.position.set(this.boardPoint.x, 0, this.boardPoint.z);
    const labelElement = document.createElement('span');
    labelElement.className = 'landmark-sign quest-landmark';
    labelElement.textContent = '冒险者告示牌';
    const label = new CSS2DObject(labelElement);
    label.position.y = 2.2;
    this.board.add(label);
    this.group.add(this.board);
    scene.add(this.group);
    this.landmarks = [
      { ...this.mentorPoint, pickId: -20, kind: 'mentor', mesh: this.mentor.root },
      { ...this.boardPoint, pickId: -21, kind: 'board', mesh: this.board },
    ];
    this.dialog = new StoryDialog(hud, faction, send, request => {
      if (request.t === 'storyInspect') interact();
      else this.mentor.say(request.t === 'storyAccept' ? '留意线索，平安归来。' : '这份发现会帮助我们守护家园。');
    });
    for (const site of (map.sites?.story ?? placeStorySites(map)).filter(s => s.faction === faction)) {
      const root = new THREE.Group(); root.position.set(site.x, 0, site.z); root.visible = false;
      const clue = storyClue(site.clue === 'patrol' ? 0 : 1)!;
      const label = document.createElement('span'); label.className = 'landmark-sign story-landmark'; label.textContent = clue.name;
      const text = new CSS2DObject(label); text.position.y = 1.1; root.add(text);
      this.group.add(root);
      this.landmarks.push({ ...site, site, pickId: -22 - this.landmarks.length, kind: 'clue', mesh: root });
      const load = async (item: typeof clue.model, height: number, dx = 0) => {
        const asset = await loadItemModel(items, item);
        if (this.disposed || !asset) return;
        const model = asset.source.clone(true), box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
        if (size.y > 0) model.scale.multiplyScalar(height / size.y);
        box.setFromObject(model);
        model.position.set(dx - (box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
        model.traverse(child => { if (child instanceof THREE.Mesh) { child.castShadow = true; child.receiveShadow = true; } });
        reflections?.lightItem(model); root.add(model);
      };
      void load(clue.model, site.clue === 'water' ? .55 : .3);
      if (site.clue === 'water') void load('bottle', .3, .5);
    }

    void new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/quest_contract_stand.glb`).then((gltf) => {
      if (this.disposed) return;
      gltf.scene.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        reflections?.lightItem(mesh);
      });
      this.board.add(gltf.scene);
    }).catch((error: unknown) => console.warn('载入任务告示牌素材失败', error));

    this.title.textContent = '冒险日志';
    this.toggle.type = 'button';
    this.toggle.className = 'quest-toggle';
    this.toggle.setAttribute('aria-controls', 'quest-content');
    this.toggle.append(this.title, this.toggleLabel);
    this.toggle.onclick = () => {
      this.setCollapsed(!this.content.hidden);
      try { localStorage.setItem(COLLAPSED_KEY, this.content.hidden ? '1' : '0'); }
      catch { /* 浏览器禁用存储时，本次游戏仍可折叠。 */ }
    };
    this.content.id = 'quest-content';
    this.content.className = 'quest-content';
    this.story.className = 'quest-story';
    this.storyButton.type = 'button';
    this.storyButton.className = 'quest-story-action';
    this.storyButton.textContent = '与导师交谈';
    this.storyButton.onclick = () => this.select(-20);
    this.inspectButton.type = this.reviewButton.type = 'button';
    this.inspectButton.textContent = '前往调查';
    this.inspectButton.onclick = () => {
      const clue = this.state && storyClue(this.state.storyChapter);
      if (!clue) return;
      const site = this.landmarks.find(s => s.site?.clue === clue?.id);
      if (site) this.select(site.pickId);
    };
    this.reviewButton.textContent = '剧情回顾'; this.reviewButton.onclick = () => this.dialog.show('review');
    const storyActions = document.createElement('div'); storyActions.className = 'quest-story-actions';
    storyActions.append(this.storyButton, this.inspectButton, this.reviewButton);
    this.navigationNotice.className = 'quest-navigation-notice';
    this.navigationNotice.setAttribute('role', 'status'); this.navigationNotice.hidden = true;
    this.clueDetails.className = 'quest-clue';
    const clueSummary = document.createElement('summary'); clueSummary.textContent = '已发现线索';
    this.clueDetails.append(clueSummary, this.clueText);
    this.daily.className = 'quest-daily';
    this.active.className = 'quest-active';
    this.offers.className = 'quest-offers';
    this.hint.className = 'quest-instruction';
    const offerDetails = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = '冒险者委托';
    offerDetails.append(summary, this.offers);
    this.content.append(this.story, storyActions, this.navigationNotice, this.clueDetails, this.daily, this.active, offerDetails, this.hint);
    this.hud.quest.replaceChildren(this.toggle, this.content);
    let collapsed = false;
    try { collapsed = localStorage.getItem(COLLAPSED_KEY) === '1'; }
    catch { /* 没有本机偏好时默认展开。 */ }
    this.setCollapsed(collapsed);
    this.hud.quest.hidden = false;
    this.render();
  }

  mountActivity(element: HTMLElement): void { this.content.insertBefore(element, this.hint); }

  setState(state: QuestSnapshot): void {
    this.state = state;
    this.dialog.setState(state);
    this.render();
  }

  get busy(): boolean { return this.pendingVisit !== null || this.dialog.open; }

  /** 导航仍走普通移动，到达后才打开对话，不在移动途中提交任务。 */
  select(id: number): boolean {
    const site = this.landmarks.find(s => s.pickId === id);
    if (!site) return false;
    this.interrupt();
    const result = this.navigation.start({ x: this.x, z: this.z }, site, this.move);
    if (result === 'moving') this.pendingVisit = site;
    else this.navigationFailed(result);
    return true;
  }

  interrupt(): void {
    this.pendingVisit = null; this.navigation.clear(); this.dialog.close();
    this.navigationNotice.hidden = true; this.navigationNotice.textContent = '';
  }

  private canReach(x: number, z: number, point: Point): boolean {
    return this.pathfinder.lineOfSight(x, z, point.x, point.z);
  }

  private navigationFailed(problem: NavigationProblem): void {
    this.pendingVisit = null; this.navigation.clear();
    this.navigationNotice.textContent = NAVIGATION_PROBLEMS[problem];
    this.navigationNotice.hidden = false;
    this.setCollapsed(false);
    // 手机横屏的日志较矮，提示可能在首屏下缘，失败原因必须完整可见。
    this.navigationNotice.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private setCollapsed(collapsed: boolean): void {
    this.content.hidden = collapsed;
    this.toggle.setAttribute('aria-expanded', String(!collapsed));
    this.toggle.setAttribute('aria-label', `${collapsed ? '展开' : '收起'}冒险日志`);
    this.toggleLabel.textContent = collapsed ? '展开' : '收起';
    // 收起长列表后回到标题，避免再次展开时按钮停在可视区外。
    this.hud.quest.scrollTop = 0;
  }

  update(x: number, z: number, _now: number, dead: boolean, dt: number, moving = false): void {
    this.x = x; this.z = z; this.moving = moving;
    this.mentor.update(dt);
    this.nearMentor = !dead && distance(this.mentorPoint, x, z) <= CLIENT_QUEST_INTERACTION_RANGE &&
      this.canReach(x, z, this.mentorPoint);
    this.nearBoard = !dead && distance(this.boardPoint, x, z) <= CLIENT_QUEST_INTERACTION_RANGE &&
      this.canReach(x, z, this.boardPoint);
    if (dead) this.interrupt();
    else if (this.dialog.open && this.dialog.field) {
      const anchor = this.dialog.anchor ?? this.mentorPoint;
      if (moving || distance(anchor, x, z) > CLIENT_QUEST_INTERACTION_RANGE || !this.canReach(x, z, anchor)) this.interrupt();
    }
    const visit = this.pendingVisit;
    if (visit && !dead) {
      const result = this.navigation.update({ x, z }, moving, this.move);
      if (result === 'arrived') {
        this.pendingVisit = null;
        if (distance(visit, x, z) > CLIENT_QUEST_INTERACTION_RANGE || !this.canReach(x, z, visit)) this.navigationFailed('unreachable');
        else if (visit.kind === 'mentor') {
          this.dialog.show(this.state && this.state.storyChapter >= STORY_CHAPTERS.length ? 'review' : 'mentor');
          this.mentor.say('说说你的发现吧。');
        }
        else if (visit.kind === 'clue') this.dialog.show('clue', visit.site);
        else { this.setCollapsed(false); this.offers.closest('details')!.open = true; }
      }
      else if (result !== 'moving' && result !== 'idle') this.navigationFailed(result);
    }
    this.renderActions();
    const next = this.pendingVisit ? `正在前往${this.pendingVisit.kind === 'mentor' ? '导师' : this.pendingVisit.kind === 'board' ? '告示牌' : '调查点'} · ` +
      `${Math.ceil(distance(this.pendingVisit, x, z))} 米 · 点地面可取消` :
      this.nearMentor ? '导师就在身边' : this.nearBoard ? '可在告示牌管理委托' :
      `导师 ${heading(this.mentorPoint, x, z)} ${Math.ceil(distance(this.mentorPoint, x, z))} 米 · ` +
      `告示牌 ${heading(this.boardPoint, x, z)} ${Math.ceil(distance(this.boardPoint, x, z))} 米`;
    if (this.hint.textContent !== next) this.hint.textContent = next;
  }

  private render(): void {
    const state = this.state;
    if (!state) {
      this.story.textContent = '正在读取主线任务…';
      this.storyButton.hidden = true;
      this.inspectButton.hidden = this.reviewButton.hidden = this.clueDetails.hidden = true;
      this.daily.replaceChildren();
      this.active.replaceChildren();
      this.offers.replaceChildren();
      return;
    }
    const chapter = STORY_CHAPTERS[state.storyChapter];
    const clue = storyClue(state.storyChapter);
    this.story.textContent = chapter
      ? `第 ${state.storyChapter + 1} 章 · ${STORY_CONTENT[state.storyChapter].title}\n` +
        `击败 ${monsterName(chapter.target)} ${state.storyCount}/${chapter.count}` +
        (clue ? `\n${!state.storyAccepted ? '先与导师交谈' : state.storyClues.includes(clue.id) ? '调查已完成' : `待调查：${clue.name}`}` : '')
      : '主线已完成 · 远古威胁暂时平息';
    this.clueDetails.hidden = !clue || !state.storyClues.includes(clue.id);
    this.clueText.textContent = this.clueDetails.hidden ? '' : clue!.discovery;
    this.reviewButton.hidden = false;
    for (const site of this.landmarks) if (site.site) site.mesh.visible = state.storyAccepted && site.site.clue === clue?.id;

    this.renderDaily(state);
    this.active.replaceChildren();
    if (!state.active.length) this.active.textContent = '当前没有进行中的委托';
    for (const progress of state.active) {
      const offer = state.offers[progress.slot];
      if (!offer) continue;
      const row = document.createElement('div');
      row.className = 'quest-row active';
      const text = document.createElement('span');
      text.textContent = `${offerTitle(offer)} ${Math.min(progress.count, offer.required)}/${offer.required}`;
      const turnIn = document.createElement('button');
      turnIn.type = 'button';
      turnIn.textContent = progress.count >= offer.required ? '交付' : '进行中';
      turnIn.disabled = progress.count < offer.required;
      turnIn.dataset.action = 'turnIn';
      turnIn.onclick = () => this.send({ t: 'contract', action: 'turnIn', offerId: offer.id });
      const abandon = document.createElement('button');
      abandon.type = 'button';
      abandon.textContent = '放弃';
      abandon.dataset.action = 'abandon';
      abandon.onclick = () => this.send({ t: 'contract', action: 'abandon', offerId: offer.id });
      row.append(text, turnIn, abandon);
      this.active.append(row);
    }

    this.offers.replaceChildren();
    for (const offer of state.offers) {
      const active = state.active.some((entry) => entry.offerId === offer.id);
      const row = document.createElement('div');
      row.className = 'quest-row';
      const text = document.createElement('span');
      text.textContent = `${DIFFICULTY[offer.difficulty]} · ${offerTitle(offer)} · ${offer.xp} 经验 / ${offer.gold} 金 / ${offer.sigils} 徽记`;
      const accept = document.createElement('button');
      accept.type = 'button';
      accept.textContent = active ? '已接受' : '接受';
      accept.disabled = active || state.active.length >= MAX_ACTIVE_CONTRACTS;
      accept.dataset.action = 'accept';
      accept.onclick = () => this.send({ t: 'contract', action: 'accept', offerId: offer.id });
      row.append(text, accept);
      this.offers.append(row);
    }
    this.renderActions();
    this.updateMarkers();
  }

  private renderDaily(state: QuestSnapshot): void {
    const daily = state.daily;
    if (!daily) { this.daily.replaceChildren(); return; }
    const head = document.createElement('div');
    head.className = 'quest-daily-head';
    const title = document.createElement('strong');
    title.textContent = '今日悬赏';
    const date = document.createElement('span');
    const month = Number(daily.day.slice(5, 7)), day = Number(daily.day.slice(8, 10));
    date.textContent = `${month} 月 ${day} 日 · 每日 0 点（北京时间）刷新`;
    head.append(title, date);
    const rows = document.createElement('div');
    rows.className = 'quest-daily-rows';
    const kindLabel = { hunt: '战斗', patrol: '探索', chest: '探索', skill: '杂项', collect: '杂项', contract: '杂项' } as const;
    daily.tasks.forEach((task, slot) => {
      const row = document.createElement('div');
      row.className = `quest-row daily ${daily.claimed[slot] ? 'claimed' : ''}`;
      const body = document.createElement('div');
      body.className = 'quest-daily-body';
      const name = document.createElement('span');
      name.className = 'quest-daily-title';
      name.textContent = `${kindLabel[task.kind]} · ${task.title} ${Math.min(daily.counts[slot], task.required)}/${task.required}`;
      const detail = document.createElement('span');
      detail.className = 'quest-daily-detail';
      detail.textContent = task.detail;
      const reward = document.createElement('span');
      reward.className = 'quest-daily-reward';
      reward.textContent = `+${task.xp} 经验 · +${task.gold} 金 · +${task.sigils} 徽记 · +${task.merit} 功勋`;
      body.append(name, detail, reward);
      const claim = document.createElement('button');
      claim.type = 'button';
      claim.dataset.dailySlot = String(slot);
      claim.textContent = daily.claimed[slot] ? '已领取' : daily.counts[slot] >= task.required ? '领取' : '进行中';
      claim.disabled = daily.claimed[slot] || daily.counts[slot] < task.required;
      claim.onclick = () => this.send({ t: 'daily', slot });
      row.append(body, claim);
      rows.append(row);
    });
    const bonus = document.createElement('p');
    bonus.className = 'quest-daily-bonus';
    const allDone = daily.tasks.every((task, slot) => daily.claimed[slot] || daily.counts[slot] >= task.required);
    bonus.textContent = daily.bonusClaimed ? '今日全清奖励已领取。'
      : allDone ? `三条全部完成：最后一条领取时额外发放 ${DAILY_BONUS_GOLD} 金 · ${DAILY_BONUS_SIGILS} 徽记 · ${DAILY_BONUS_MERIT} 功勋 · ${Math.round(DAILY_BONUS_XP_RATIO * 100)}% 经验。`
      : `三条全清额外奖励：${DAILY_BONUS_GOLD} 金 · ${DAILY_BONUS_SIGILS} 徽记 · ${DAILY_BONUS_MERIT} 功勋 · ${Math.round(DAILY_BONUS_XP_RATIO * 100)}% 经验。`;
    const bounty = this.renderBounty(state);
    this.daily.replaceChildren(head, rows, bonus, bounty);
  }

  private renderBounty(state: QuestSnapshot): HTMLElement {
    const bounty = state.bounty;
    const section = document.createElement('div');
    section.className = 'quest-bounty';
    if (!bounty) return section;
    const max = BOUNTY_MILESTONES.at(-1)!.points;
    const points = Math.min(bounty.points, max);
    const head = document.createElement('div');
    head.className = 'quest-bounty-head';
    const title = document.createElement('strong');
    title.textContent = '本周悬赏';
    const score = document.createElement('span');
    score.textContent = `${points}/${max} 分`;
    head.append(title, score);
    const bar = document.createElement('div');
    bar.className = 'quest-bounty-bar';
    const fill = document.createElement('i');
    fill.className = 'quest-bounty-fill';
    fill.style.width = `${Math.min(100, points / max * 100)}%`;
    bar.append(fill);
    const rows = document.createElement('div');
    rows.className = 'quest-bounty-rows';
    BOUNTY_MILESTONES.forEach((milestone, index) => {
      const row = document.createElement('div');
      row.className = 'quest-bounty-row';
      const label = document.createElement('span');
      label.textContent = `${milestone.points} 分 · +${milestone.merit} 功勋`;
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.bountyMilestone = String(index);
      button.textContent = bounty.claimed[index] ? '已领取' : bounty.points >= milestone.points ? '领取' : '未达成';
      button.disabled = bounty.claimed[index] || bounty.points < milestone.points;
      button.onclick = () => this.send({ t: 'bounty', milestone: index });
      row.append(label, button);
      rows.append(row);
    });
    const hint = document.createElement('p');
    hint.className = 'quest-bounty-hint';
    hint.textContent = '每周一 0 点（北京时间）刷新；功勋可在导师处兑换装备与套装件。';
    section.append(head, bar, rows, hint);
    return section;
  }

  private renderActions(): void {
    const state = this.state;
    const chapter = state && STORY_CHAPTERS[state.storyChapter];
    this.storyButton.hidden = !chapter;
    this.storyButton.disabled = false;
    this.storyButton.textContent = state && storyReady(state) ? '回导师处交付' : '与导师交谈';
    const clue = state && storyClue(state.storyChapter);
    this.inspectButton.hidden = !clue || !state?.storyAccepted || state.storyClues.includes(clue.id);
    this.storyButton.title = this.nearMentor && !this.moving ? '站定后与导师交谈' : '走到本村导师附近';
    const offerButtons = this.offers.querySelectorAll<HTMLButtonElement>('button');
    offerButtons.forEach((button, index) => {
      const offer = state?.offers[index];
      const accepted = offer ? state?.active.some((entry) => entry.offerId === offer.id) : false;
      button.disabled = !this.nearBoard || !offer || accepted || (state?.active.length ?? 0) >= MAX_ACTIVE_CONTRACTS;
    });
    this.daily.querySelectorAll<HTMLButtonElement>('button[data-daily-slot]').forEach((button) => {
      const slot = Number(button.dataset.dailySlot);
      const task = state?.daily?.tasks[slot];
      const claimed = state?.daily?.claimed[slot] ?? true;
      const count = state?.daily?.counts[slot] ?? 0;
      button.disabled = !task || claimed || count < task.required;
    });
    this.daily.querySelectorAll<HTMLButtonElement>('button[data-bounty-milestone]').forEach((button) => {
      const index = Number(button.dataset.bountyMilestone);
      const milestone = BOUNTY_MILESTONES[index];
      const points = state?.bounty?.points ?? 0;
      const claimed = state?.bounty?.claimed[index] ?? true;
      button.disabled = !milestone || claimed || points < milestone.points;
    });
    const activeRows = this.active.querySelectorAll<HTMLElement>('.quest-row');
    activeRows.forEach((row, index) => {
      const progress = state?.active[index];
      const offer = progress && state?.offers[progress.slot];
      for (const button of row.querySelectorAll<HTMLButtonElement>('button')) {
        button.disabled = !this.nearBoard || !progress || !offer ||
          (button.dataset.action === 'turnIn' && progress.count < offer.required);
      }
    });
  }

  private updateMarkers(): void {
    const markers: Point[] = [this.mentorPoint, this.boardPoint];
    const clue = this.state && storyClue(this.state.storyChapter);
    if (clue && this.state?.storyAccepted && !this.state.storyClues.includes(clue.id)) {
      const site = this.landmarks.find(s => s.site?.clue === clue.id); if (site) markers.push(site);
    }
    if (this.state) for (const progress of this.state.active) {
      const offer = this.state.offers[progress.slot];
      if (offer?.kind !== 'patrol') continue;
      for (const site of offer.sites ?? []) if (!progress.visited?.includes(site)) markers.push(this.sites[site]);
    }
    const daily = this.state?.daily;
    if (daily) for (const task of daily.tasks) {
      if (task.kind !== 'patrol' || daily.claimed[task.slot]) continue;
      for (const site of task.sites ?? []) if (!daily.visited.includes(site)) markers.push(this.sites[site]);
    }
    this.hud.setQuestMarkers(markers);
  }

  dispose(): void {
    this.disposed = true;
    this.navigation.clear(); this.pendingVisit = null;
    this.dialog.dispose();
    this.hud.setQuestMarkers([]);
    this.hud.quest.hidden = true;
    this.hud.quest.replaceChildren();
    this.mentor.dispose();
    this.group.traverse(child => { if (child instanceof CSS2DObject) child.element.remove(); });
    this.group.removeFromParent();
    this.board.traverse((child) => {
      if (child instanceof CSS2DObject) child.element.remove();
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) material.dispose();
      }
    });
  }
}
