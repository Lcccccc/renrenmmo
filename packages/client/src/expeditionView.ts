import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import {
  canCollect, carriedFire, CLIENT_EXPEDITION_RANGE, EMPTY_EXPEDITION, expeditionSites,
  guideLampPosition, ROUTE_COST, routeUnlocked, villageAt, villagePositions, VILLAGE_NAMES,
} from '@mmo/shared';
import type { ExpeditionAction, ExpeditionProgress, Faction, FireSite, GameMap, Point, Village } from '@mmo/shared';
import type { Hud } from './hud';

interface Landmark extends Point {
  pickId: number;
  key: FireSite | 'home';
  name: string;
  mesh: THREE.Group;
}

const DIRECTIONS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];

function distance(point: Point, x: number, z: number): number {
  return Math.hypot(point.x - x, point.z - z);
}

function heading(point: Point, x: number, z: number): string {
  const sector = Math.round(Math.atan2(point.x - x, z - point.z) / (Math.PI / 4));
  return DIRECTIONS[(sector + 8) % 8];
}

function brazier(point: Point, name: string, home: boolean): THREE.Group {
  const group = new THREE.Group();
  group.position.set(point.x, 0, point.z);
  const stone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.31, 0.47, 0.95, 8),
    new THREE.MeshStandardMaterial({ color: 0x797365, roughness: 0.94 }),
  );
  stone.position.y = 0.48;
  stone.castShadow = true;
  const bowl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.47, 0.27, 0.28, 10),
    new THREE.MeshStandardMaterial({ color: 0x8e613c, metalness: 0.42, roughness: 0.58 }),
  );
  bowl.position.y = 1;
  const flame = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 10, 8),
    new THREE.MeshBasicMaterial({ color: home ? 0xc4efd1 : 0xffb44b }),
  );
  flame.scale.y = 1.7;
  flame.position.y = 1.33;
  const element = document.createElement('span');
  element.className = 'landmark-sign expedition-landmark';
  element.textContent = name;
  const label = new CSS2DObject(element);
  label.position.y = 2.04;
  group.add(stone, bowl, flame, label);
  return group;
}

/** 进度取自服务器。客户端只用位置和已知状态显示路标与可用按钮。 */
export class ExpeditionView {
  readonly landmarks: Landmark[];
  private readonly group = new THREE.Group();
  private readonly villages: Village[];
  private readonly home: Landmark;
  private readonly region = document.createElement('span');
  private readonly counts = document.createElement('span');
  private readonly instruction = document.createElement('p');
  private readonly warning = document.createElement('p');
  private readonly mainAction = document.createElement('button');
  private readonly north = document.createElement('button');
  private readonly south = document.createElement('button');
  private progress: ExpeditionProgress = EMPTY_EXPEDITION;
  private fire = 0;
  private available: Landmark[] = [];
  private nearby: Landmark | undefined;
  private wasSafe: boolean | undefined;
  private warningUntil = 0;

  constructor(
    map: GameMap,
    private readonly faction: Faction,
    private readonly hud: Hud,
    scene: THREE.Scene,
    private readonly send: (action: ExpeditionAction) => void,
    private readonly canReach: (x: number, z: number, point: Point) => boolean,
  ) {
    this.villages = villagePositions(map.size);
    const home = guideLampPosition(map.size, faction);
    this.home = { ...home, pickId: -10, key: 'home', name: '引路灯', mesh: brazier(home, '引路灯', true) };
    this.landmarks = [this.home, ...expeditionSites(map, faction).map((site, i) => ({
      ...site, pickId: -11 - i, key: site.id, mesh: brazier(site, site.name, false),
    }))];
    this.group.add(...this.landmarks.map((site) => site.mesh));
    scene.add(this.group);

    const header = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = '石溪寻火';
    this.region.className = 'expedition-region';
    header.append(title, this.region);
    this.counts.className = 'expedition-counts';
    this.instruction.className = 'expedition-instruction';
    this.warning.className = 'expedition-warning';
    this.warning.textContent = '已离开安全区 · 被敌对玩家击杀会掉落所有物品';
    this.warning.setAttribute('role', 'status');
    this.warning.hidden = true;
    const controls = document.createElement('div');
    controls.className = 'expedition-actions';
    controls.append(this.mainAction, this.north, this.south);
    for (const button of [this.mainAction, this.north, this.south]) {
      button.type = 'button';
      button.hidden = true;
    }
    this.mainAction.addEventListener('click', () => {
      const site = this.nearby;
      if (!site) return;
      if (site.key === 'home') this.send({ action: this.progress.taken === null ? 'start' : 'turnIn' });
      else this.send({ action: 'collect', site: site.key });
    });
    this.north.textContent = '解锁北线 · 3';
    this.south.textContent = '解锁南线 · 3';
    this.north.addEventListener('click', () => this.send({ action: 'unlock', route: 'north' }));
    this.south.addEventListener('click', () => this.send({ action: 'unlock', route: 'south' }));
    this.hud.quest.replaceChildren(header, this.counts, this.instruction, controls, this.warning);
    this.hud.quest.hidden = false;
    this.setProgress(EMPTY_EXPEDITION);
  }

  setProgress(progress: ExpeditionProgress): void {
    this.progress = progress;
    this.fire = carriedFire(progress);
    this.available = this.landmarks.filter(({ key }) => key !== 'home' && canCollect(progress, key));
    for (const site of this.landmarks) site.mesh.visible = site === this.home || this.available.includes(site);
    this.counts.textContent = `携带 ${this.fire} 枚 · 已结算 ${progress.banked} 枚`;
    this.hud.setQuestMarkers([...this.available, { ...this.home, home: true }]);
  }

  update(x: number, z: number, now: number, dead: boolean): void {
    const village = villageAt(this.villages, x, z);
    const safe = Boolean(village);
    if (this.wasSafe && !safe && !dead) this.warningUntil = now + 3800;
    this.wasSafe = safe;
    this.warning.hidden = safe || dead || now >= this.warningUntil;
    this.region.classList.toggle('danger', !safe);
    setText(this.region, village ? `${village.name} · 安全区` : '野外 · 全掉落');

    this.nearby = undefined;
    if (!dead) {
      const target = [this.home, ...this.available].find((site) =>
        distance(site, x, z) <= CLIENT_EXPEDITION_RANGE && this.canReach(x, z, site));
      this.nearby = target;
    }
    const atHome = this.nearby === this.home;
    this.mainAction.hidden = !this.nearby;
    if (this.nearby) setText(this.mainAction, atHome ?
      (this.progress.taken === null ? '出发寻火' : this.fire ? '交付火种' : '结束本趟') : '收取火种');
    const canUnlock = atHome && this.progress.taken === null && this.progress.banked >= ROUTE_COST;
    this.north.hidden = !canUnlock || routeUnlocked(this.progress, 'north');
    this.south.hidden = !canUnlock || routeUnlocked(this.progress, 'south');

    const goal = this.available[0];
    const returnNote = this.fire ? ' · 可回村结算' : '';
    const homeName = village?.faction === this.faction ? '引路灯' : VILLAGE_NAMES[this.faction];
    const hint = goal ? `${goal.name} ${heading(goal, x, z)} ${Math.ceil(distance(goal, x, z))} 米${returnNote}`
      : atHome ? (this.progress.taken === null ? '过河探索对岸的取火点' : '已到达本村引路灯')
      : `${homeName} ${heading(this.home, x, z)} ${Math.ceil(distance(this.home, x, z))} 米`;
    setText(this.instruction, hint);
  }

  dispose(): void {
    this.hud.setQuestMarkers([]);
    this.hud.quest.hidden = true;
    this.hud.quest.replaceChildren();
    this.group.removeFromParent();
    this.group.traverse((child) => {
      if (child instanceof CSS2DObject) child.element.remove();
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (!Array.isArray(child.material)) child.material.dispose();
      }
    });
  }
}

function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}
