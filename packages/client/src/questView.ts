import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import {
  ANCIENT_DRAGON, CLIENT_QUEST_INTERACTION_RANGE, contractBoardPosition, ITEMS, MAX_ACTIVE_CONTRACTS, mentorPosition,
  MONSTERS, patrolSites, STORY_CHAPTERS,
} from '@mmo/shared';
import type { ContractOffer, Faction, GameMap, Point, QuestSnapshot } from '@mmo/shared';
import type { Hud } from './hud';
import { EntityView } from './entities';
import type { CharacterAssets } from './entities';
import type { ItemAssets } from './drops';
import type { WorldReflections } from './daylight';

export interface QuestLandmark extends Point {
  pickId: number;
  kind: 'mentor' | 'board';
  mesh: THREE.Object3D;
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
  if (offer.kind === 'hunt') return `讨伐 ${MONSTERS[offer.target!].name}`;
  if (offer.kind === 'patrol') return `巡查 ${offer.sites!.map((site) => SITE_NAMES[site]).join('、')}`;
  return `筹集 ${ITEMS[offer.item!].name}`;
}

function monsterName(kind: keyof typeof MONSTERS | 'ancientDragon'): string {
  return kind === 'ancientDragon' ? ANCIENT_DRAGON.name : MONSTERS[kind].name;
}

/** 正式告示牌模型与现有角色模型组成的任务交互层；所有任务结果仍由服务端判定。 */
export class QuestView {
  readonly landmarks: QuestLandmark[];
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
  private readonly active = document.createElement('div');
  private readonly offers = document.createElement('div');
  private readonly hint = document.createElement('p');
  private state: QuestSnapshot | null = null;
  private nearMentor = false;
  private nearBoard = false;
  private disposed = false;

  constructor(
    map: GameMap,
    faction: Faction,
    private readonly hud: Hud,
    scene: THREE.Scene,
    assets: CharacterAssets,
    items: ItemAssets,
    reflections: WorldReflections | undefined,
    private readonly send: (message: { t: 'storyClaim' } | { t: 'contract'; action: 'accept' | 'abandon' | 'turnIn'; offerId: number }) => void,
    private readonly canReach: (x: number, z: number, point: Point) => boolean,
  ) {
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
    this.storyButton.textContent = '领取章节奖励';
    this.storyButton.onclick = () => this.send({ t: 'storyClaim' });
    this.active.className = 'quest-active';
    this.offers.className = 'quest-offers';
    this.hint.className = 'quest-instruction';
    const offerDetails = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = '冒险者委托';
    offerDetails.append(summary, this.offers);
    this.content.append(this.story, this.storyButton, this.active, offerDetails, this.hint);
    this.hud.quest.replaceChildren(this.toggle, this.content);
    let collapsed = false;
    try { collapsed = localStorage.getItem(COLLAPSED_KEY) === '1'; }
    catch { /* 没有本机偏好时默认展开。 */ }
    this.setCollapsed(collapsed);
    this.hud.quest.hidden = false;
    this.render();
  }

  setState(state: QuestSnapshot): void {
    this.state = state;
    this.render();
  }

  private setCollapsed(collapsed: boolean): void {
    this.content.hidden = collapsed;
    this.toggle.setAttribute('aria-expanded', String(!collapsed));
    this.toggle.setAttribute('aria-label', `${collapsed ? '展开' : '收起'}冒险日志`);
    this.toggleLabel.textContent = collapsed ? '展开' : '收起';
    // 收起长列表后回到标题，避免再次展开时按钮停在可视区外。
    this.hud.quest.scrollTop = 0;
  }

  update(x: number, z: number, _now: number, dead: boolean, dt: number): void {
    this.mentor.update(dt);
    this.nearMentor = !dead && distance(this.mentorPoint, x, z) <= CLIENT_QUEST_INTERACTION_RANGE &&
      this.canReach(x, z, this.mentorPoint);
    this.nearBoard = !dead && distance(this.boardPoint, x, z) <= CLIENT_QUEST_INTERACTION_RANGE &&
      this.canReach(x, z, this.boardPoint);
    this.renderActions();
    const next = this.nearMentor ? '导师就在身边' : this.nearBoard ? '可在告示牌管理委托' :
      `导师 ${heading(this.mentorPoint, x, z)} ${Math.ceil(distance(this.mentorPoint, x, z))} 米 · ` +
      `告示牌 ${heading(this.boardPoint, x, z)} ${Math.ceil(distance(this.boardPoint, x, z))} 米`;
    if (this.hint.textContent !== next) this.hint.textContent = next;
  }

  private render(): void {
    const state = this.state;
    if (!state) {
      this.story.textContent = '正在读取主线任务…';
      this.storyButton.hidden = true;
      this.active.replaceChildren();
      this.offers.replaceChildren();
      return;
    }
    const chapter = STORY_CHAPTERS[state.storyChapter];
    this.story.textContent = chapter
      ? `第 ${state.storyChapter + 1} 章 · 击败 ${monsterName(chapter.target)} ${state.storyCount}/${chapter.count}`
      : '主线已完成 · 远古威胁暂时平息';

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

  private renderActions(): void {
    const state = this.state;
    const chapter = state && STORY_CHAPTERS[state.storyChapter];
    this.storyButton.hidden = !chapter || state!.storyCount < chapter.count;
    this.storyButton.disabled = !this.nearMentor;
    this.storyButton.title = this.nearMentor ? '' : '请到战团导师身边领取';
    const offerButtons = this.offers.querySelectorAll<HTMLButtonElement>('button');
    offerButtons.forEach((button, index) => {
      const offer = state?.offers[index];
      const accepted = offer ? state?.active.some((entry) => entry.offerId === offer.id) : false;
      button.disabled = !this.nearBoard || !offer || accepted || (state?.active.length ?? 0) >= MAX_ACTIVE_CONTRACTS;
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
    if (this.state) for (const progress of this.state.active) {
      const offer = this.state.offers[progress.slot];
      if (offer?.kind !== 'patrol') continue;
      for (const site of offer.sites ?? []) if (!progress.visited?.includes(site)) markers.push(this.sites[site]);
    }
    this.hud.setQuestMarkers(markers);
  }

  dispose(): void {
    this.disposed = true;
    this.hud.setQuestMarkers([]);
    this.hud.quest.hidden = true;
    this.hud.quest.replaceChildren();
    this.mentor.dispose();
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
