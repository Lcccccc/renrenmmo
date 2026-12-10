import { CampEffects } from './campEffects';
import { chestOpened, forgedItem } from './interactionFeedback';
import type { ForgeAttempt } from './interactionFeedback';
import type { SoundId } from './synth';
import { ForgePanel } from './forgePanel';
import type { ForgePhase } from './forgePanel';
import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { CLIENT_INTERACTION_RANGE, INTERACTION_RANGE, CHESTS, ITEMS, RUNE_ERRORS, prepareForge } from '@mmo/shared';
import type {
  Affix,
  Bag,
  ChestState,
  ClientMsg,
  Faction,
  Equipment,
  ForgeRecipe,
  GameMap,
  InteractionError,
  InteractionState,
  RuneErrorReason,
  RunePouch,
  WorldObject,
} from '@mmo/shared';
import type { Hud } from './hud';
import type { RuneOffer } from './forgePanel';
import type { WorldReflections } from './daylight';
import { itemIcon } from './ui';

const ERRORS: Record<InteractionError, string> = {
  invalid: '这个操作不可用',
  dead: '倒下或离线时不能操作',
  distance: '请走近并确保中间没有障碍',
  busy: '请站定，等待当前操作结束',
  key: '缺少对应钥匙',
  combat: '脱离战斗 6 秒后才能休息',
  faction: '请前往己方村庄铁匠',
  level: '角色等级不足',
  input: '请先把对应装备卸下并放入背包',
  gold: '金币不足',
  materials: '打造材料不足',
  conflict: '宝箱已被领取，请重新进入查看最新状态',
};
interface Target {
  object: WorldObject;
  pickId: number;
  root: THREE.Group;
  label: HTMLElement;
  mixer?: THREE.AnimationMixer;
  clips?: THREE.AnimationClip[];
  phase?: string;
}
interface Decoration {
  root: THREE.Object3D;
  x: number;
  z: number;
  small: boolean;
}

/** 场景交互层只显示权威状态；客户端走到操作点之后仍需要显式确认。 */
export class InteractionView {
  readonly targets: Target[] = [];
  private readonly forgePanel: ForgePanel;
  get panel(): HTMLElement { return this.forgePanel.element; }
  get busy(): boolean {
    return this.pending || this.state !== null || this.attempt !== null || this.forgePanel.open || this.returningFromBag;
  }
  private readonly prompt = document.createElement('section');
  private readonly title = document.createElement('h2');
  private readonly hint = document.createElement('p');
  private readonly action = document.createElement('button');
  private readonly cancel = document.createElement('button');
  private readonly progress = document.createElement('progress');
  private readonly retry = document.createElement('button');
  private readonly states = new Map<string, ChestState>();
  private readonly decorations: Decoration[] = [];
  private readonly batches: Decoration[] = [];
  private readonly resources: THREE.Object3D[] = [];
  private selected: WorldObject | null = null;
  private arrived = false;
  private bag: Bag = { gold: 0, slots: [] };
  private level = 1;
  private state: InteractionState | null = null;
  private pending = false;
  private pendingAt = 0;
  private crateFactory?: () => THREE.Group;
  private bagFactory?: () => THREE.Group;
  onRelicBagReady?: () => void;
  relicProp(type: 'crate' | 'bag'): THREE.Group | undefined {
    return type === 'crate' ? this.crateFactory?.() : this.bagFactory?.();
  }
  private disposed = false;
  private loading = false;
  private loaded = new Set<string>();
  private lastUi = 0;
  private readonly effects: CampEffects;
  private readonly notice = document.createElement('aside');
  private noticeUntil = 0;
  private readonly bulletin = document.createElement('aside');
  private readonly bulletinTimers = new Set<number>();
  private nextFireSound = 0;
  private attempt: (ForgeAttempt & { object: WorldObject }) | null = null;
  private forgePhase: ForgePhase = 'idle';
  private forgeAwaitingInventory = false;
  private forgeEligible = false;
  private returningFromBag = false;
  private pouch: RunePouch = {};
  private offer: RuneOffer | null = null;
  private runePending = false;
  private runePendingAt = 0;
  constructor(
    private readonly map: GameMap,
    private readonly scene: THREE.Scene,
    private readonly hud: Hud,
    private readonly reflections: WorldReflections,
    private readonly send: (msg: ClientMsg) => void,
    private readonly move: (x: number, z: number) => void,
    private readonly cue: (sound: SoundId, object: WorldObject) => void = () => {},
  ) {
    this.effects = new CampEffects(scene, map.sites?.objects ?? []);
    this.forgePanel = new ForgePanel(hud.itemTooltip);
    this.forgePanel.onClose = () => this.close();
    this.forgePanel.onForge = (recipe, index) => this.forge(recipe, index);
    this.forgePanel.onRollRunes = recipe => this.rollRunes(recipe);
    this.forgePanel.onChooseRune = (offerId, pick) => this.chooseRune(offerId, pick);
    this.forgePanel.onBag = item => {
      if (!this.forgeEligible || this.attempt) return;
      this.returningFromBag = true;
      this.forgePanel.hide();
      this.hud.setExternalPanel(false);
      this.hud.openForgeBag(item, () => {
        if (!this.forgeEligible || this.selected?.kind !== 'forge') return;
        this.showForge();
      });
    };
    this.bulletin.className = 'interaction-notice world-bulletin';
    this.bulletin.hidden = true;
    this.bulletin.setAttribute('role', 'status');
    this.notice.className = 'interaction-notice';
    this.notice.hidden = true;
    this.notice.setAttribute('role', 'status');
    this.notice.setAttribute('aria-live', 'polite');
    this.prompt.className = 'world-interaction';
    this.prompt.hidden = true;
    this.action.type = this.cancel.type = this.retry.type = 'button';
    this.action.onclick = () => this.activate();
    this.cancel.textContent = '取消';
    this.cancel.onclick = () => {
      this.send({ t: 'cancelInteraction' });
      this.close();
    };
    this.retry.textContent = '重试加载模型';
    this.retry.hidden = true;
    this.retry.onclick = () => void this.load();
    this.progress.max = 1;
    this.progress.hidden = true;
    this.prompt.append(this.title, this.hint, this.progress, this.action, this.cancel, this.retry);
    document.getElementById('hud')!.append(this.prompt, this.panel, this.notice, this.bulletin);
    for (const [i, object] of (map.sites?.objects ?? []).entries()) {
      const root = new THREE.Group();
      root.position.set(object.x, 0, object.z);
      scene.add(root);
      const label = document.createElement('span');
      label.className = 'landmark-sign';
      label.textContent = object.name;
      const marker = new CSS2DObject(label);
      marker.position.y = 1.8;
      root.add(marker);
      this.targets.push({ object, pickId: -100 - i, root, label });
    }
    void this.load();
  }
  private async load(): Promise<void> {
    if (this.loading || this.disposed) return;
    this.loading = true;
    this.retry.hidden = true;
    try {
      for (const pack of ['core', 'market', 'smith', 'camp']) {
        if (this.loaded.has(pack)) continue;
        const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/props/${pack}.glb`);
        this.resources.push(gltf.scene);
        if (this.disposed) {
          this.releaseResources();
          return;
        }
        this.reflections.lightItem(gltf.scene);
        const create = (
          name: string,
          height: number,
          width = Infinity,
          depth = Infinity,
          diameter = Infinity,
        ) => {
          const source = gltf.scene.getObjectByName(name);
          if (!source) throw new Error(`缺少场景模型 ${name}`);
          const model = cloneSkeleton(source),
            group = new THREE.Group();
          group.add(model);
          const bounds = new THREE.Box3().setFromObject(model),
            size = bounds.getSize(new THREE.Vector3()),
            center = bounds.getCenter(new THREE.Vector3());
          const scale = Math.min(
            height / Math.max(0.01, size.y),
            width / Math.max(0.01, size.x),
            depth / Math.max(0.01, size.z),
            diameter / Math.max(0.01, Math.hypot(size.x, size.z)),
          );
          model.scale.multiplyScalar(scale);
          model.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
          model.traverse((child) => {
            if (child instanceof THREE.Mesh) {
              child.castShadow = false;
              child.receiveShadow = true;
            }
          });
          return group;
        };
        if (pack === 'camp') this.crateFactory = () => create('Crate_Wooden', .85, 1.15, 1.15);
        if (pack === 'market') {
          this.bagFactory = () => create('Bag_2', .44, .46, .34);
          this.onRelicBagReady?.();
        }
        if (pack === 'core')
          for (const t of this.targets) {
            const model = create(
              t.object.model,
              t.object.kind === 'campfire' ? 0.65 : t.object.kind === 'forge' ? 1.0 : 0.85,
              Infinity,
              Infinity,
              0.95,
            );
            t.root.add(model);
            if (t.object.kind === 'chest') {
              t.mixer = new THREE.AnimationMixer(model);
              t.clips = gltf.animations.filter((a) => a.name.startsWith(t.object.model + ':'));
              this.animate(t, true);
            }
          }
        const add = (
          name: string,
          x: number,
          z: number,
          height: number,
          yaw = 0,
          small = true,
          width = Infinity,
          depth = Infinity,
          diameter = Infinity,
        ) => {
          const root = create(name, height, width, depth, diameter);
          root.position.set(x, 0, z);
          root.rotation.y = yaw;
          this.scene.add(root);
          this.decorations.push({ root, x, z, small });
        };
        if (pack === 'camp')
          for (const prop of this.map.sites?.props ?? [])
            add(
              prop.model,
              prop.x,
              prop.z,
              prop.height,
              prop.yaw,
              prop.model !== 'Wagon',
              Infinity,
              Infinity,
              prop.model === 'Wagon' ? 2.8 : 0.95,
            );
        if (pack === 'market') {
          let i = 0;
          const forges = this.targets.filter((t) => t.object.kind === 'forge');
          for (const obstacle of this.map.obstacles)
            if (obstacle.kind === 'stall') {
              const x = obstacle.x + obstacle.w / 2,
                z = obstacle.z + obstacle.d / 2;
              if (forges.some((t) => t.object.x === x && t.object.z === obstacle.z + obstacle.d - 0.5))
                continue;
              add(
                i++ % 2 ? 'Stall_Potions' : 'Stall_Vegetables_Full',
                x,
                z,
                Math.min(obstacle.h, 1.9),
                0,
                false,
                obstacle.w - 0.1,
                obstacle.d - 0.1,
              );
              // 小物只放在原摊位阻挡范围内，不能挤占道路。
              const names = [
                'Sign_Potions',
                'Sign_Food',
                'Barrel_Apples',
                'FarmCrate_GreenApples',
                'FarmCrate_Oranges',
                'Bag_2',
                'Pouch_Small',
                'Lantern_Wall',
              ];
              names.forEach((name, j) =>
                add(name, x + ((j % 4) - 1.5) * 0.45, z + (Math.floor(j / 4) - 0.5) * 0.8, 0.3),
              );
            }
        }
        if (pack === 'smith')
          for (const t of this.targets.filter((t) => t.object.kind === 'forge')) {
            // 铁匠点位仅占一格；附属布置位于村庄已有摊位，避免显示无碰撞的大型建筑。
            const stalls = this.map.obstacles
              .filter((o) => o.kind === 'stall')
              .sort(
                (a, b) =>
                  Math.hypot(a.x - t.object.x, a.z - t.object.z) -
                  Math.hypot(b.x - t.object.x, b.z - t.object.z),
              );
            const stall = stalls[0];
            if (!stall) continue;
            const x = stall.x + stall.w / 2,
              z = stall.z + stall.d / 2;
            // 商铺层中对应摊位的整组物品隐藏，由铁匠摊位替换。
            for (const d of this.decorations)
              if (Math.hypot(d.x - x, d.z - z) < 1.8) {
                d.root.removeFromParent();
                d.root.visible = false;
              }
            add('Stall_Blacksmith', x, z, 1.8, 0, false, stall.w - 0.1, stall.d - 0.1);
            [
              'Sign_Blacksmith',
              'Bellows',
              'Workbench_Vice',
              'Hammer_Rack',
              'WeaponStand',
              'Shield_Metal',
              'Hammer_Large_Steel',
              'Sword_Steel',
              'Axe_Steel',
            ].forEach((name, j) =>
              add(name, x + ((j % 3) - 1) * 0.6, z + (Math.floor(j / 3) - 1) * 0.6, 0.35),
            );
          }
        this.loaded.add(pack);
      }
      this.batchDecorations();
    } catch (error) {
      console.warn('场景道具加载失败，可点击重试。', error);
      this.retry.hidden = false;
    } finally {
      this.loading = false;
    }
  }
  private clearBatches(): void {
    for (const { root } of this.batches) {
      root.removeFromParent();
      if (root instanceof THREE.InstancedMesh) root.dispose();
      else if (root instanceof THREE.Mesh) root.geometry.dispose();
    }
    this.batches.length = 0;
  }
  private batchDecorations(): void {
    this.clearBatches();
    const groups = new Map<string, { meshes: THREE.Mesh[]; x: number; z: number; small: boolean }>();
    for (const d of this.decorations) {
      if (!d.root.parent) continue;
      d.root.updateMatrixWorld(true);
      const cx = Math.floor(d.x / 16),
        cz = Math.floor(d.z / 16);
      d.root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        // 同一分块、材质和细节档位合并；多材质模型保留原几何分组。
        const materialKey = Array.isArray(o.material) ? o.geometry.uuid : o.material.uuid;
        const key = `${cx}:${cz}:${d.small}:${materialKey}`;
        let group = groups.get(key);
        if (!group) {
          group = { meshes: [], x: cx * 16 + 8, z: cz * 16 + 8, small: d.small };
          groups.set(key, group);
        }
        group.meshes.push(o);
      });
      d.root.visible = false;
    }
    for (const { meshes, x, z, small } of groups.values()) {
      const first = meshes[0];
      let root: THREE.Mesh;
      if (meshes.every((m) => m.geometry === first.geometry)) {
        const instances = new THREE.InstancedMesh(first.geometry, first.material, meshes.length);
        meshes.forEach((mesh, i) => instances.setMatrixAt(i, mesh.matrixWorld));
        instances.computeBoundingSphere();
        root = instances;
      } else {
        const parts = meshes.map((mesh) => {
          const geometry = mesh.geometry.clone();
          // glTF 使用量化整数。先解码为浮点再烘焙世界矩阵，避免坐标被截断。
          for (const [name, attribute] of Object.entries(geometry.attributes)) {
            const values = new Float32Array(attribute.count * attribute.itemSize);
            for (let i = 0; i < attribute.count; i++)
              for (let c = 0; c < attribute.itemSize; c++)
                values[i * attribute.itemSize + c] = attribute.getComponent(i, c);
            geometry.setAttribute(name, new THREE.BufferAttribute(values, attribute.itemSize));
          }
          geometry.applyMatrix4(mesh.matrixWorld);
          return geometry;
        });
        const merged = mergeGeometries(parts);
        for (const part of parts) part.dispose();
        if (!merged) throw new Error('场景道具几何格式不兼容');
        merged.computeBoundingSphere();
        root = new THREE.Mesh(merged, first.material);
      }
      root.receiveShadow = true;
      this.scene.add(root);
      this.batches.push({ root, x, z, small });
    }
  }
  select(id: number): boolean {
    const target = this.targets.find((t) => t.pickId === id);
    if (!target) return false;
    this.close();
    this.selected = target.object;
    this.forgeEligible = false;
    this.prompt.hidden = false;
    this.title.textContent = target.object.name;
    this.move(target.object.at.x, target.object.at.z);
    return true;
  }
  private activate(): void {
    if (!this.selected) return;
    if (this.selected.kind === 'forge') {
      if (this.forgeEligible) this.showForge();
      return;
    }
    if (this.pending) return;
    this.pending = true;
    this.pendingAt = performance.now();
    this.send({ t: 'interact', id: this.selected.id });
  }
  close(): void {
    this.forgePanel.hide();
    this.prompt.hidden = true;
    this.hud.setExternalPanel(false);
    this.hud.clearForgeReturn();
    this.returningFromBag = false;
    this.forgeEligible = false;
    this.selected = null;
    this.arrived = false;
  }
  closeForge(): void {
    if (this.selected?.kind === 'forge') this.close();
  }
  private showForge(): void {
    this.hud.closePanels();
    this.hud.clearForgeReturn();
    this.returningFromBag = false;
    this.prompt.hidden = true;
    this.notice.hidden = true;
    this.noticeUntil = 0;
    this.hud.setExternalPanel(true);
    this.forgePanel.show();
  }
  private syncForge(): void {
    this.forgePanel.activity(this.forgePhase, !!this.state || !this.forgeEligible);
    this.forgePanel.runes(this.pouch, this.offer, this.runePending);
  }
  private forge(recipe: ForgeRecipe, index: number): void {
    if (!this.selected || this.selected.kind !== 'forge' || !this.forgeEligible || this.pending || this.attempt || this.state) return;
    if (prepareForge(this.bag, this.level, recipe.id, index, recipe.input).problem) return;
    this.attempt = {
      before: { gold: this.bag.gold, slots: this.bag.slots.map(slot => slot ? { ...slot } : null) },
      recipe: recipe.id, index, item: recipe.input, object: this.selected,
    };
    this.forgeAwaitingInventory = false;
    this.forgePhase = 'confirming';
    this.pending = true;
    this.pendingAt = performance.now();
    this.syncForge();
    this.send({ t: 'forge', id: this.selected.id, recipe: recipe.id, index, item: recipe.input });
  }
  /** 刻符文：服务器决定扣费与候选，材料落库确认后才把候选发过来。 */
  private rollRunes(recipe: string): void {
    if (!this.selected || this.selected.kind !== 'forge' || !this.forgeEligible || this.pending || this.attempt || this.state || this.runePending) return;
    this.runePending = true;
    this.runePendingAt = performance.now();
    this.syncForge();
    this.send({ t: 'runeRoll', id: this.selected.id, recipe });
  }
  /** 三选一：选中的候选存进符文袋，其余作废。 */
  private chooseRune(offerId: number, pick: number): void {
    if (this.runePending || !this.offer || this.offer.offerId !== offerId) return;
    this.runePending = true;
    this.runePendingAt = performance.now();
    this.syncForge();
    this.send({ t: 'runeChoose', offerId, pick });
  }
  /** 服务器确认的符文袋与候选；offerId 为 0 表示没有候选。 */
  runes(pouch: RunePouch): void {
    this.pouch = pouch;
    this.syncForge();
  }
  runeOffer(offerId: number, recipe: string, candidates: readonly Affix[]): void {
    this.runePending = false;
    this.offer = offerId > 0 && candidates.length ? { offerId, recipe, candidates } : null;
    const object = this.selected?.kind === 'forge' ? this.selected : undefined;
    // 声效和火花跟随已确认的候选，不跟随请求。
    if (this.offer && object) {
      this.cue('forge', object);
      this.effects.forge(object);
    }
    this.syncForge();
  }
  runeError(reason: RuneErrorReason): void {
    this.runePending = false;
    this.forgePanel.runeFeedback(RUNE_ERRORS[reason], false);
    this.syncForge();
  }
  systemNotice(text: string): void {
    const line = document.createElement('div');
    line.textContent = '系统公告 · ' + text;
    this.bulletin.append(line);
    this.bulletin.hidden = false;
    const timer = window.setTimeout(() => {
      line.remove();
      this.bulletin.hidden = !this.bulletin.childElementCount;
      this.bulletinTimers.delete(timer);
    }, 4000);
    this.bulletinTimers.add(timer);
  }
  notify(text: string, item?: import('@mmo/shared').ItemId): void {
    this.notice.replaceChildren();
    if (item) this.notice.append(itemIcon(item));
    this.notice.append(document.createTextNode(text));
    this.notice.hidden = false;
    this.noticeUntil = performance.now() + 5000;
  }
  inventory(bag: Bag, lostInPvp = false, equipment: Equipment = {}): boolean {
    const wasForging = !!this.attempt;
    const output = this.attempt && forgedItem(this.attempt, bag, lostInPvp);
    if (output && this.attempt) {
      this.cue('forge', this.attempt.object);
      this.effects.forge(this.attempt.object);
      if (!this.forgePanel.open) this.notify(`打造完成：${ITEMS[output].name}，已放回背包原格`, output);
      this.forgePanel.feedback(`打造完成：${ITEMS[output].name}，已放回背包原格。`, true);
      this.attempt = null;
    } else if (lostInPvp || (this.attempt && this.forgeAwaitingInventory)) {
      this.attempt = null;
      this.forgePanel.feedback(lostInPvp ? 'PvP 战败，装备已保留；请核对背包中的金币与补给。' : '背包已更新，请核对装备与材料。', false);
    }
    if (wasForging && !this.attempt) {
      this.forgePhase = 'idle';
      this.forgeAwaitingInventory = false;
      this.pending = false;
    }
    this.bag = bag;
    this.forgePanel.inventory(bag, equipment);
    this.syncForge();
    return !!output;
  }
  progression(level: number): void {
    this.level = level;
    this.forgePanel.progression(level);
  }
  receive(state: InteractionState | null): void {
    if (state?.phase === 'opening' && this.state?.phase !== 'opening') {
      const object = this.targets.find((t) => t.object.id === state.objectId)?.object;
      if (object) this.cue('chestUnlock', object);
    }
    this.state = state;
    if (this.attempt) {
      if (state?.phase === 'settling' && state.objectId === this.attempt.object.id) this.forgePhase = 'settling';
      // 服务端先结束交互，再发布已落库的背包；这段间隙也不能重复提交。
      if (!state && this.forgePhase === 'settling') this.forgeAwaitingInventory = true;
    } else this.pending = false;
    this.syncForge();
  }
  error(reason: InteractionError): void {
    this.attempt = null;
    this.forgePhase = 'idle';
    this.forgeAwaitingInventory = false;
    this.pending = false;
    this.hint.textContent = ERRORS[reason];
    this.lastUi = performance.now() + 2500;
    this.forgePanel.feedback(ERRORS[reason], false);
    this.syncForge();
  }
  chests(states: ChestState[]): void {
    for (const s of states) {
      if (chestOpened(this.states.get(s.id), s)) {
        const object = this.targets.find((t) => t.object.id === s.id)?.object;
        if (object) this.cue('chestOpen', object);
        if (this.state?.objectId === s.id) this.notify('宝箱已开启！奖励在脚边，前 30 秒仅你可拾取。');
      }
      this.states.set(s.id, s);
      const t = this.targets.find((t) => t.object.id === s.id);
      if (t) this.animate(t);
    }
  }
  private animate(t: Target, instant = false): void {
    const phase = this.states.get(t.object.id)?.phase ?? 'ready';
    if (!t.mixer || !t.clips || (!instant && phase === t.phase)) return;
    const open = phase === 'cooldown';
    // 读条和结算仍保持关闭；重复播放 Close 会从开盖姿势开始，造成闪动。
    if (!instant && t.phase !== undefined && (t.phase === 'cooldown') === open) {
      t.phase = phase;
      return;
    }
    const suffix = instant ? (open ? 'Opened' : 'Closed') : open ? 'Open' : 'Close';
    const clip = t.clips.find((c) => c.name === t.object.model + ':' + suffix);
    if (!clip) return;
    t.mixer.stopAllAction();
    const action = t.mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.reset().play();
    if (instant) action.time = clip.duration;
    t.phase = phase;
  }
  update(
    x: number,
    z: number,
    now: number,
    dt: number,
    dead: boolean,
    faction: Faction | undefined,
    reduced: boolean,
  ): void {
    this.effects.update(x, z, dt, reduced);
    if (performance.now() >= this.noticeUntil) this.notice.hidden = true;
    if (performance.now() >= this.nextFireSound && document.visibilityState === 'visible') {
      const fire = this.targets
        .filter((t) => t.object.kind === 'campfire')
        .sort(
          (a, b) => Math.hypot(a.object.x - x, a.object.z - z) - Math.hypot(b.object.x - x, b.object.z - z),
        )[0];
      if (fire && Math.hypot(fire.object.x - x, fire.object.z - z) < 12) this.cue('campfire', fire.object);
      this.nextFireSound = performance.now() + 1500;
    }
    for (const t of this.targets) {
      const near = Math.hypot(t.object.x - x, t.object.z - z) < 48;
      t.root.visible = near;
      t.mixer?.update(near ? dt : 0);
      const s = this.states.get(t.object.id);
      t.label.textContent =
        t.object.name +
        (s?.phase === 'cooldown' ? ` · ${Math.max(0, Math.ceil((s.until - now) / 1000))} 秒` : '');
    }
    for (const d of this.batches.length ? this.batches : this.decorations)
      d.root.visible = (!reduced || !d.small) && Math.hypot(d.x - x, d.z - z) < (reduced ? 24 : 40);
    if (this.pending && performance.now() - this.pendingAt > 8000) {
      if (this.attempt) {
        if (this.forgePhase === 'confirming') {
          this.forgePhase = 'uncertain';
          this.syncForge();
        }
      } else this.error('busy');
    }
    if (this.runePending && performance.now() - this.runePendingAt > 8000) {
      this.runePending = false;
      this.forgePanel.runeFeedback('等待时间较长，请核对符文袋和候选后再试。', false);
      this.syncForge();
    }
    const o = this.selected;
    if (!o) return;
    const distance = Math.hypot(o.at.x - x, o.at.z - z),
      near = distance <= CLIENT_INTERACTION_RANGE;
    // 初次接近时保留提示；到达后用服务端边界关闭，给位置校正留出余量。
    if (dead || (this.arrived && distance > INTERACTION_RANGE)) {
      this.close();
      return;
    }
    if (near) this.arrived = true;
    this.forgeEligible = near && o.kind === 'forge' && faction === o.faction;
    this.syncForge();
    if (!this.forgeEligible && o.kind === 'forge') {
      if (this.forgePanel.open) {
        this.forgePanel.hide();
        this.hud.setExternalPanel(false);
      }
      this.hud.clearForgeReturn();
      this.returningFromBag = false;
    }
    this.prompt.hidden = this.forgePanel.open || (this.returningFromBag && this.hud.panelOpen);
    const chest = this.states.get(o.id),
      working = this.state?.objectId === o.id;
    this.action.disabled =
      !near ||
      (o.kind === 'forge' ? faction !== o.faction :
        this.pending || !!this.state || (o.kind === 'chest' && (!chest || chest.phase !== 'ready')));
    this.action.textContent =
      o.kind === 'forge' ? '查看配方' : o.kind === 'campfire' ? '休息' : '开启（3 秒）';
    this.progress.hidden = !working || this.state?.phase !== 'opening';
    if (!this.progress.hidden) this.progress.value = 1 - Math.max(0, this.state!.until - now) / 3000;
    if (performance.now() < this.lastUi) return;
    this.hint.textContent = !near
      ? `正在前往操作点 · ${Math.ceil(distance)} 米`
      : working
        ? this.state!.phase === 'settling'
          ? '正在结算…'
          : this.state!.phase === 'resting'
            ? '正在休息，移动或受伤即结束'
            : '正在开启，移动或受伤会中断'
        : o.kind === 'forge'
          ? faction === o.faction
            ? '请选择背包内的装备，穿戴中的装备须先卸下'
            : '仅己方铁匠提供服务'
          : o.kind === 'campfire'
            ? '脱战 6 秒后可休息，每秒额外回复 2% 生命；此处不是安全区'
            : chest?.phase === 'cooldown'
              ? `宝箱将在 ${Math.max(0, Math.ceil((chest.until - now) / 1000))} 秒后刷新`
              : chest?.phase === 'opening' || chest?.phase === 'settling'
                ? '其他玩家正在开启或结算'
                : `${CHESTS[o.chest!].key ? '消耗 ' + ITEMS[CHESTS[o.chest!].key!].name + ' ×1' : '免费开启'}；奖励落地保护 30 秒，120 秒消失。满包请及时整理。`;
  }
  private releaseResources(): void {
    const geometry = new Set<THREE.BufferGeometry>(),
      materials = new Set<THREE.Material>(),
      textures = new Set<THREE.Texture>();
    for (const root of this.resources)
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          geometry.add(o.geometry);
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            materials.add(m);
            for (const value of Object.values(m))
              if (value instanceof THREE.Texture && value !== this.reflections.texture) textures.add(value);
          }
        }
      });
    for (const x of geometry) x.dispose();
    for (const x of materials) x.dispose();
    for (const x of textures) x.dispose();
    this.resources.length = 0;
  }
  dispose(): void {
    this.disposed = true;
    this.close();
    this.effects.dispose();
    for (const timer of this.bulletinTimers) window.clearTimeout(timer);
    this.bulletin.remove();
    this.notice.remove();
    this.prompt.remove();
    this.panel.remove();
    for (const t of this.targets) {
      t.mixer?.stopAllAction();
      const skeletons = new Set<THREE.Skeleton>();
      t.root.traverse((o) => {
        if (o instanceof THREE.SkinnedMesh) skeletons.add(o.skeleton);
      });
      for (const skeleton of skeletons) skeleton.dispose();
      t.root.removeFromParent();
    }
    for (const d of this.decorations) d.root.removeFromParent();
    this.clearBatches();
    this.releaseResources();
  }
}
