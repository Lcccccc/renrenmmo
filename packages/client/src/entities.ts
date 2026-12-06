import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import {
  MONSTERS, appearanceSeed, sameAppearance, skinToneFor, SKIN_TONES, PISTOL_RELOAD_MS,
  AVATAR_BODY_SCALES, AVATAR_HAIR_ANCHORS, bodyAvailable, defaultAppearance, EQUIP_SLOTS, FACTION_NAMES, ITEMS,
} from '@mmo/shared';
import type {
  ActiveEffect, Appearance, AvatarModel, CharacterKind, Equipment, EquipSlot, Faction,
  ItemId, MonsterKind, SkillHitFx, WeaponKind,
} from '@mmo/shared';
import { createHeldWeapon, loadItemModel } from './drops';
import type { ItemAssets } from './drops';
import { BASE_BODY_LAYERS, npcOutfitRef, wornModelRef } from './equipmentModels';
import type { BodyLayer } from './equipmentModels';
import { tintOutfitMaterial } from './outfitMaterials';
import { loadModelSource } from './modelSources';
import { disposeSkeletons, equipmentBindings } from './skinnedEquipment';
import { factionCrest } from './ui';
import { WeaponTrail } from './meleeEffects';
import { SpeechBubble } from './speechBubble';
import { crowdFigure } from './crowd';
import { updateSkinTint } from './skinTint';
import { CreatureMaterials } from './creatureMaterials';
import { creatureLook } from './creatureLooks';
import { weaponEnchantment } from './enchantments';
import { WeaponEnchantEffect } from './weaponEnchantEffect';
import { createShieldMount, ShieldGripPose } from './shieldGrip';
import type { WorldReflections } from './daylight';

/** 一个人物模型：骨骼、网格和它自带的动作。同一个模型的所有角色共用几何体和动作数据。 */
export interface CharacterModel {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
  /** 站立时的身高。 */
  height: number;
}

interface Outfit {
  model: CharacterModel;
  hair: CharacterModel | null;
  anchor: string;
}

interface WornSource {
  model: CharacterModel;
  parts: readonly string[];
  covers: readonly BodyLayer[];
}

interface WornLayer { parts: THREE.Object3D[]; covers: readonly BodyLayer[] }

type CreatureListener = (model: CharacterModel | null) => void;
interface CreatureFileRequest {
  listeners: Set<CreatureListener>;
  retryMs: number;
  timer?: ReturnType<typeof setTimeout>;
}
const CREATURE_RETRY_INITIAL_MS = 1000;
const CREATURE_RETRY_MAX_MS = 30_000;

/** 创建一个角色的显示对象需要的信息。 */
export interface EntityViewInfo {
  id: number;
  /** npc 是不会动、不能打的角色（商人、导师）。它不是服务器下发的实体，只在客户端有。 */
  kind: CharacterKind | 'npc';
  name: string;
  hp: number;
  maxHp: number;
  faction?: Faction;
  appearance?: Appearance;
  level?: number;
  monsterKind?: MonsterKind;
  effects?: ActiveEffect[];
}

/** 没有模型、用胶囊体代替时的身高。 */
const FALLBACK_HEIGHT = 1.8;
const LABEL_GAP = 0.45;
const inverseFacing = new THREE.Quaternion();
const projectedSpeaker = new THREE.Vector3();
const FADE_SECONDS = 0.15;
const TURN_SHARPNESS = 14;
/** 被打中时全身闪一下红色，持续这么久。 */
const FLASH_SECONDS = 0.18;
const FLASH_COLOR = new THREE.Color(0xff3020);

/** 模型里的动作名字（来自 Quaternius 的 Universal Animation Library）。 */
const CLIP_IDLE = 'Idle_Loop';
const CLIP_RUN = 'Jog_Fwd_Loop';
const CLIP_PUNCHES = ['Punch_Jab', 'Punch_Cross'];
const CLIP_SWING = 'Sword_Attack';
/** 握着剑的戒备姿势。挥剑的动作从它开始、到它结束。 */
const CLIP_GUARD = 'Sword_Idle';
const CLIP_DEATHS = ['Death01', 'Death02'];
const CLIP_HITS = ['Hit_Chest', 'Hit_Head', 'Hit_Shoulder_L', 'Hit_Shoulder_R', 'Hit_Stomach'];
const CLIP_IDLE_VARIANTS = ['Idle_LookAround_Loop', 'Idle_Tired_Loop'];
const CLIP_TALK = 'Idle_Talking_Loop';
const CLIP_DRINK = 'Drink';
/** 模型里右手上挂武器的节点，见 tools/models/build.mjs。 */
const WEAPON_NODE = 'Weapon_R';
/**
 * 挥剑动作原本一次要一秒半，比两次攻击的间隔（0.8 秒）长得多。
 * 这里加快播放，并且跳过开头一小段抬手的过程：剑在收到命中消息后大约 0.2 秒砍到，
 * 下一次攻击到来时人已经差不多回到戒备姿势，可以接着挥下一剑。
 */
const SWING_RATE = 1.45;
const SWING_START = 0.12;
/** 拿着武器打完一下之后，保持戒备姿势这么久，没有再打就放松下来。 */
const GUARD_SECONDS = 2.5;
/** 跑步动作的播放速度：玩家跑得快，怪物慢一些，脚步和移动速度大致对得上。 */
const PLAYER_RUN_RATE = 1.2;
const MONSTER_RUN_RATE = 0.85;
const TALK_SECONDS = 4.5;

/** 模型里可以换色的材质的名字，见 tools/models/build.mjs。 */
type TintSlot = 'Skin' | 'Shirt' | 'Pants' | 'Boots' | 'Hair';

/** 一个角色的外观：用哪个模型、各部分什么颜色。 */
interface Look {
  model: AvatarModel;
  size: number;
  colors: Partial<Record<TintSlot, number>>;
  /** 没有模型时胶囊体的颜色。 */
  fallbackColor: number;
  /** 不显示头发。 */
  bald?: boolean;
  /** 皮肤不用贴图，整个是 colors.Skin 这一个颜色。 */
  plainSkin?: boolean;
  /** 眼睛发光的颜色。 */
  eyeGlow?: number;
  runRate: number;
}

const HAIR_COLORS = [0x3a2a1c, 0x1c1815, 0x6b4a2a, 0xb08a4e, 0x7a3b1e];

/** 怪物在真实生态模型加载前共用的基础显示参数；正式画面不会程序化拼装替代模型。 */
const MONSTER_LOOK: Look = {
  model: 'male',
  size: 1.05,
  colors: { Skin: 0x7f9f78, Shirt: 0x5a2420, Pants: 0x2c2a22, Boots: 0x15120f, Hair: 0x2a2a22 },
  fallbackColor: 0x8c2a24,
  bald: true,
  plainSkin: true,
  eyeGlow: 0xff2010,
  runRate: MONSTER_RUN_RATE,
};

/** NPC 保留花白头发与身高；农夫服未就绪时沿用完整的紫色基础衣物。 */
const MERCHANT_LOOK: Look = {
  model: 'male',
  size: 1.08,
  colors: { Skin: 0xeccfb8, Shirt: 0x7a4fb0, Pants: 0x4a3a78, Boots: 0x2a1c12, Hair: 0xd8d4cc },
  fallbackColor: 0x7a4fb0,
  runRate: 1,
};

/** 造型与肤色使用存档；未指定肤色的旧角色和发色沿用名字映射。 */
function playerLook(name: string, appearance?: Appearance): Look {
  const hash = appearanceSeed(name);
  const skin = SKIN_TONES[skinToneFor(name, appearance)].tint;
  return {
    model: appearance?.model ?? (hash & 1 ? 'female' : 'male'),
    size: 1,
    colors: {
      Skin: skin,
      Hair: HAIR_COLORS[(hash >>> 3) % HAIR_COLORS.length],
    },
    fallbackColor: new THREE.Color(0xc79878).multiply(new THREE.Color(skin)).getHex(),
    runRate: PLAYER_RUN_RATE,
  };
}

/**
 * 带骨骼的网格默认用第一次画出来时的姿势判断是否在屏幕内，倒地以后会被误判成看不见。
 * 这里给一个足够大的范围，站着、出拳、躺下都在里面。
 */
const CULLING_SPHERE = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.2);

async function loadModel(loader: GLTFLoader, file: string): Promise<CharacterModel> {
  const gltf = await loadModelSource(loader, file);
  gltf.scene.updateMatrixWorld(true);
  const height = new THREE.Box3().setFromObject(gltf.scene).max.y;
  if (!(height > 0)) throw new Error(`${file} 没有高度`);
  gltf.scene.traverse((child) => {
    const mesh = child as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh) mesh.boundingSphere = CULLING_SPHERE;
  });
  return { scene: gltf.scene, animations: gltf.animations, height };
}

/** 体型和发型独立缓存。一个发型可以在多个体型上共用几何体和贴图。 */
export class CharacterAssets {
  private readonly loader = new GLTFLoader();
  private readonly pending = new Map<string, Promise<CharacterModel | null>>();
  private readonly ready = new Map<string, CharacterModel>();
  private readonly creatureRequests = new Map<string, CreatureFileRequest>();

  cached(appearance: Appearance, bald = false): Outfit | null {
    const { body, hair, anchor } = this.files(appearance);
    const model = this.ready.get(body);
    const style = bald ? null : this.ready.get(hair);
    return model && (bald || style) ? { model, hair: style ?? null, anchor } : null;
  }

  async load(appearance: Appearance, bald = false): Promise<Outfit | null> {
    const { body, hair, anchor } = this.files(appearance);
    const [model, style] = await Promise.all([
      this.loadFile(body), bald ? null : this.loadFile(hair),
    ]);
    return model && (bald || style) ? { model, hair: style, anchor } : null;
  }

  cachedEquipment(item: ItemId, model: AvatarModel): WornSource | null {
    const ref = wornModelRef(item, model);
    if (!ref) return null;
    const source = this.ready.get(ref.file);
    return source ? { model: source, parts: ref.parts, covers: ref.covers } : null;
  }

  async loadEquipment(item: ItemId, model: AvatarModel): Promise<WornSource | null> {
    const ref = wornModelRef(item, model);
    if (!ref) return null;
    const source = await this.loadFile(ref.file);
    return source ? { model: source, parts: ref.parts, covers: ref.covers } : null;
  }

  cachedNpcOutfit(model: AvatarModel): WornSource | null {
    const ref = npcOutfitRef(model), source = this.ready.get(ref.file);
    return source ? { model: source, parts: ref.parts, covers: ref.covers } : null;
  }

  async loadNpcOutfit(model: AvatarModel): Promise<WornSource | null> {
    const ref = npcOutfitRef(model), source = await this.loadFile(ref.file);
    return source ? { model: source, parts: ref.parts, covers: ref.covers } : null;
  }

  cachedCreature(kind: MonsterKind, level?: number): CharacterModel | null {
    // 只接受所需形态的缓存；同物种的低阶模型已入场时，高阶模型仍要独立加载。
    return this.ready.get(`monster_${creatureLook(kind, level).model ?? kind}.glb`) ?? null;
  }

  watchCreature(kind: MonsterKind, level: number, show: (model: CharacterModel) => void): () => void {
    const asset = creatureLook(kind, level).model ?? kind;
    let stopBase: (() => void) | undefined;
    const stopExact = this.watchCreatureFile(asset, model => {
      if (model) {
        stopBase?.();
        show(model);
      } else if (asset !== kind) {
        // 只在等级模型失败后借用同物种的基础模型；正确模型一到就撤销基础模型的订阅。
        stopBase = this.watchCreatureFile(kind, base => { if (base) show(base); });
      }
    });
    return () => { stopExact?.(); stopBase?.(); };
  }

  private watchCreatureFile(asset: string, notify: CreatureListener): (() => void) | undefined {
    const file = `monster_${asset}.glb`, cached = this.ready.get(file);
    if (cached) { notify(cached); return; }
    let request = this.creatureRequests.get(file);
    if (!request) {
      request = { listeners: new Set(), retryMs: CREATURE_RETRY_INITIAL_MS };
      this.creatureRequests.set(file, request);
      void this.fetchCreatureFile(file, request);
    }
    request.listeners.add(notify);
    if (request.timer !== undefined) notify(null);
    return () => {
      if (this.creatureRequests.get(file) !== request) return;
      request.listeners.delete(notify);
      if (request.listeners.size) return;
      clearTimeout(request.timer);
      this.creatureRequests.delete(file);
    };
  }

  private async fetchCreatureFile(file: string, request: CreatureFileRequest): Promise<void> {
    const model = await this.loadFile(file);
    if (this.creatureRequests.get(file) !== request) return;
    if (model) {
      this.creatureRequests.delete(file);
      for (const notify of request.listeners) notify(model);
      request.listeners.clear();
      return;
    }
    // 每个文件共用一次退避；首次失败时才通知临时显示，重试期间新入场的实体也能收到。
    const firstFailure = request.timer === undefined;
    request.timer = setTimeout(() => void this.fetchCreatureFile(file, request), request.retryMs);
    request.retryMs = Math.min(request.retryMs * 2, CREATURE_RETRY_MAX_MS);
    if (firstFailure) for (const notify of request.listeners) notify(null);
  }

  private files(appearance: Appearance): { body: string; hair: string; anchor: string } {
    const { model } = appearance;
    const body = bodyAvailable(model, appearance.body) ? appearance.body : 'superhero';
    const anchors: Readonly<Record<string, string>> = AVATAR_HAIR_ANCHORS;
    const hair = Object.hasOwn(anchors, appearance.hair) ? appearance.hair : defaultAppearance(model).hair;
    return {
      body: `characters-v2/${body === 'superhero' ? `human_${model}.glb` : `human_${model}_${body}.glb`}`,
      hair: `hair/${hair}.glb`,
      anchor: anchors[hair] ?? model,
    };
  }

  private loadFile(file: string): Promise<CharacterModel | null> {
    const existing = this.pending.get(file);
    if (existing) return existing;
    const loading = loadModel(this.loader, file).then((model) => {
      this.ready.set(file, model);
      return model;
    }).catch((err: unknown) => {
      this.pending.delete(file);
      console.warn('载入人物素材失败', file, err);
      return null;
    });
    this.pending.set(file, loading);
    return loading;
  }
}

const BODY_ROUGHNESS: Readonly<Record<string, number>> = {
  Skin: 0.50, Hands: 0.50, Hair: 0.39, Eyes: 0.16, Shirt: 0.87, UpperSleeves: 0.87, LowerSleeves: 0.87, Pants: 0.91, Boots: 0.46,
};
let capsuleGeometry: THREE.CapsuleGeometry | undefined;
let noseGeometry: THREE.BoxGeometry | undefined;

/**
 * 一个角色在场景里的样子：模型、动画、头顶的名字和血条。
 * 自己、其他玩家和怪物都用它，区别只在外观（见 Look）。
 */
export class EntityView {
  readonly root = new THREE.Group();
  portrait: AvatarModel;
  /** 角色的身高，点选和飘字用它确定位置。 */
  height = FALLBACK_HEIGHT;
  private readonly label: CSS2DObject;
  private readonly labelName: Text;
  private readonly baseName: string;
  private level: number;
  private speech?: SpeechBubble;
  private readonly hpFill: HTMLElement;
  private maxHp: number;
  private readonly look: Look;
  private model: THREE.Object3D | null = null;
  private disposed = false;
  private appearance: Appearance;
  private readonly player: boolean;
  private readonly npc: boolean;
  private readonly faction?: Faction;
  private readonly monsterKind?: MonsterKind;
  private readonly creatureMaterials = new CreatureMaterials();
  private compactElapsed = 0;
  private travelPhase = 0;
  /** 这个角色自己的材质，以及各自平时的自发光颜色（受击闪烁之后要恢复）。 */
  private readonly ownedMaterials: { material: THREE.MeshStandardMaterial; color: THREE.Color; emissive: THREE.Color }[] = [];
  /** 没有模型时用的胶囊体，倒地时整体放平。 */
  private fallback: THREE.Group | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private idle: THREE.AnimationAction | null = null;
  private idleVariants: THREE.AnimationAction[] = [];
  private run: THREE.AnimationAction | null = null;
  private talk: THREE.AnimationAction | null = null;
  private drinkAction: THREE.AnimationAction | null = null;
  private castAction: THREE.AnimationAction | null = null;
  private hitActions: THREE.AnimationAction[] = [];
  private transient: THREE.AnimationAction | null = null;
  /** 出拳的几个动作轮流用。 */
  private punches: THREE.AnimationAction[] = [];
  /** 挥剑只有一个动作，这里放的是它的两份，轮流播放，这样连续挥剑时前一下能渐变到后一下。 */
  private swings: THREE.AnimationAction[] = [];
  private combatPose?: { skill: 'dodge' | 'firstAid' | 'repel'; until: number; duration: number };
  private combatActions = new Map<string, THREE.AnimationAction>();
  private guard: THREE.AnimationAction | null = null;
  private pistolIdle: THREE.AnimationAction | null = null;
  private pistolShots: THREE.AnimationAction[] = [];
  private pistolAims: (THREE.AnimationAction | null)[] = [];
  private pistolAim = 1;
  private pistolReload: THREE.AnimationAction | null = null;
  private reloadDeadline: number | null = null;
  /** 还要保持戒备姿势多久。只在拿着武器时有意义。 */
  private guardLeft = 0;
  private punchCount = 0;
  /** 正在播放（或者最近一次播放）的攻击动作，出拳或者挥剑。 */
  private punch: THREE.AnimationAction | null = null;
  /** 右手上挂武器的节点。没有模型、用胶囊体代替时没有。 */
  private weaponSocket: THREE.Object3D | null = null;
  private pistolSocket: THREE.Object3D | null = null;
  private shieldSocket: THREE.Object3D | null = null;
  private shieldPose: ShieldGripPose | null = null;
  private hairAnchor: THREE.Object3D | null = null;
  private equipment: Equipment = {};
  private get weapon(): ItemId | null { return this.equipment.mainHand ?? null; }
  private get reloadMs(): number { return this.weapon ? ITEMS[this.weapon].weapon?.reloadMs ?? PISTOL_RELOAD_MS : PISTOL_RELOAD_MS; }
  private bindPose: THREE.Object3D | null = null;
  private readonly worn = new Map<EquipSlot, WornLayer>();
  private npcOutfit: WornLayer | null = null;
  private readonly equipmentRequests: Partial<Record<EquipSlot, number>> = {};
  private weaponObject: THREE.Object3D | null = null;
  private enchantEffect?: WeaponEnchantEffect;
  private reducedDetail = false;
  private trail: WeaponTrail | null = null;
  private death: THREE.AnimationAction | null = null;
  private current: THREE.AnimationAction | null = null;
  private moving = false;
  private resting = false;
  private sittingDown = false;
  private restEnter: THREE.AnimationAction | null = null;
  private restLoop: THREE.AnimationAction | null = null;
  private restExit: THREE.AnimationAction | null = null;
  private interactAction: THREE.AnimationAction | null = null;

  private walk: THREE.AnimationAction | null = null;
  private walking = false;
  private motionDistance = 0;
  private motionRatio = 1;
  private dead = false;
  private punching = false;
  private flashLeft = 0;
  private talkLeft = 0;
  private idleElapsed = 0;
  private idleCount = 0;
  private loadRevision = 0;
  private stopCreatureLoad?: () => void;
  private readonly animationSeed: number;
  private yaw = 0;
  private targetYaw = 0;

  constructor(
    info: EntityViewInfo,
    isSelf: boolean,
    private readonly assets: CharacterAssets,
    private readonly itemAssets: ItemAssets,
    private readonly reflections?: WorldReflections,
    hostile = false,
    private compact = false,
  ) {
    const isMonster = info.kind === 'monster';
    const isNpc = info.kind === 'npc';
    this.player = info.kind === 'player';
    this.npc = isNpc;
    const look = isMonster ? MONSTER_LOOK : isNpc ? MERCHANT_LOOK : playerLook(info.name, info.appearance);
    this.look = look;
    this.animationSeed = info.id;
    this.portrait = look.model;
    this.maxHp = info.maxHp;
    this.monsterKind = info.monsterKind;
    this.baseName = info.name;
    this.level = info.level ?? 0;

    const element = document.createElement('div');
    element.className = `name-label ${isMonster ? 'monster' : isNpc ? 'npc' : isSelf ? 'self' : 'player'}`;
    element.classList.toggle('hostile', hostile);
    const nameText = document.createElement('div');
    nameText.className = 'name-text';
    if (info.faction) {
      const badge = factionCrest(info.faction);
      badge.alt = badge.title = FACTION_NAMES[info.faction];
      nameText.append(badge);
    }
    this.labelName = document.createTextNode(this.displayName());
    nameText.append(this.labelName);
    const bar = document.createElement('div');
    bar.className = 'hp-bar';
    this.hpFill = document.createElement('div');
    this.hpFill.className = 'hp-fill';
    bar.appendChild(this.hpFill);
    element.append(nameText, bar);
    this.label = new CSS2DObject(element);
    // 标签大小按屏幕像素计算，从底边向上排，拉远镜头时血条才不会盖住头部。
    this.label.center.set(0.5, 1);
    // 投影用这一帧的镜头和角色矩阵，气泡贴近屏幕边缘时仍能指回角色。
    this.label.onBeforeRender = (_renderer, _scene, camera) => {
      if (this.speech?.active) this.speech.align(projectedSpeaker.setFromMatrixPosition(this.label.matrixWorld).project(camera).x);
    };
    this.root.add(this.label);
    this.setHp(info.hp);

    this.appearance = info.appearance ?? defaultAppearance(look.model);
    this.faction = info.faction;
    this.showDetail();
  }

  get detailed(): boolean { return !this.compact; }

  get alive(): boolean { return !this.dead; }

  get characterAppearance(): Appearance { return { ...this.appearance }; }

  setReducedDetail(reduced: boolean): void {
    this.reducedDetail = reduced;
    this.enchantEffect?.setReduced(reduced);
    this.creatureMaterials.setReducedDetail(reduced);
  }

  setCompact(compact: boolean): void {
    if (this.compact === compact) return;
    this.compact = compact;
    this.showDetail();
  }

  setAppearance(appearance: Appearance): void {
    if (sameAppearance(this.appearance, appearance)) return;
    const shapeChanged = this.appearance.model !== appearance.model || this.appearance.body !== appearance.body ||
      this.appearance.hair !== appearance.hair;
    this.appearance = { ...appearance };
    this.portrait = appearance.model;
    this.look.model = appearance.model;
    if (this.player) {
      this.look.colors.Skin = SKIN_TONES[skinToneFor(this.baseName, appearance)].tint;
      updateSkinTint(this.ownedMaterials, this.look.colors.Skin);
    }
    if (shapeChanged || this.compact) this.showDetail();
  }

  private showDetail(): void {
    const revision = ++this.loadRevision;
    this.label.element.classList.toggle('crowd-compact', this.compact);
    this.label.visible = !this.compact || !!this.speech?.active;
    if (this.monsterKind) {
      this.compact = false;
      this.label.visible = true;
      this.stopCreatureLoad?.();
      const cached = this.assets.cachedCreature(this.monsterKind, this.level);
      this.installCreature(cached);
      this.stopCreatureLoad = cached ? undefined : this.assets.watchCreature(this.monsterKind, this.level, model => {
        if (revision === this.loadRevision && !this.disposed) this.installCreature(model);
      });
      return;
    }
    if (this.compact) {
      this.clearOutfit();
      this.height = FALLBACK_HEIGHT * this.look.size;
      this.fallback = new THREE.Group();
      this.fallback.add(crowdFigure(this.faction, this.appearance.model, skinToneFor(this.baseName, this.appearance)));
      this.fallback.scale.setScalar(this.look.size);
      if (this.dead) { this.fallback.rotation.x = -Math.PI / 2; this.fallback.position.y = .4 * this.look.size; }
      this.root.add(this.fallback);
      return;
    }
    const cached = this.assets.cached(this.appearance, this.look.bald);
    this.installOutfit(cached);
    if (!cached) {
      void this.assets.load(this.appearance, this.look.bald).then((outfit) => {
        if (outfit && revision === this.loadRevision && !this.compact && !this.disposed && !this.model) this.installOutfit(outfit);
      });
    }
  }

  private installCreature(source: CharacterModel | null): void {
    this.clearOutfit();
    if (!source) {
      // 正式模型尚未到达时只保留名字和血条；不临时拼一个程序化怪物。
      this.height = this.monsterKind === 'ancientDragon' ? 4.8 : FALLBACK_HEIGHT;
      return;
    }
    const model = cloneSkinned(source.scene);
    const look = creatureLook(this.monsterKind!, this.level);
    model.scale.multiplyScalar(look.scale);
    this.height = source.height * look.scale;
    model.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // 通用人物包围球只覆盖人形动作，巨龙的翼展和尾巴远大于它；场上只有一只，关闭裁剪更稳妥。
      if (this.monsterKind === 'ancientDragon') mesh.frustumCulled = false;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const copies = materials.map((material) => {
        const copy = this.creatureMaterials.clone(material as THREE.MeshStandardMaterial, this.reflections, look);
        this.ownedMaterials.push({ material: copy, color: copy.color.clone(), emissive: copy.emissive.clone() });
        return copy;
      });
      mesh.material = Array.isArray(mesh.material) ? copies : copies[0];
      if (copies.some(material => material.userData.creatureSkin === 1)) {
        const center = new THREE.Vector3();
        mesh.onBeforeRender = (renderer, _scene, camera) => {
          this.root.getWorldPosition(center).applyMatrix4(camera.matrixWorldInverse);
          const depth = (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? Math.max(.01, -center.z) : 1;
          // 使用绘制缓冲区的实际像素，兼顾设备像素比和动态分辨率。
          const pixels = this.height * camera.projectionMatrix.elements[5] * renderer.domElement.height / (2 * depth);
          this.creatureMaterials.setScreenHeight(pixels);
        };
      }
    });
    this.root.add(model);
    this.model = model;
    const mixer = new THREE.AnimationMixer(model);
    this.mixer = mixer;
    const action = (name: string) => {
      const clip = THREE.AnimationClip.findByName(source.animations, name);
      return clip ? mixer.clipAction(clip) : null;
    };
    this.idle = action('Idle');
    this.run = action('Move');
    this.walk = action('Walk');
    this.punches = [action('Attack')].filter((entry) => entry !== null);
    this.hitActions = [action('Hit')].filter((entry) => entry !== null);
    this.death = action('Death');
    this.castAction = action('Cast');
    for (const once of [...this.punches, ...this.hitActions, this.castAction, this.death]) {
      if (!once) continue;
      once.setLoop(THREE.LoopOnce, 1);
      // 末帧继续参与淡出，避免下一动作淡入时混入模型的绑定姿势。
      once.clampWhenFinished = true;
    }
    mixer.addEventListener('finished', (ev) => {
      if (ev.action === this.punch) { this.punching = false; this.refreshAction(); }
      if (ev.action === this.transient) { this.transient = null; this.refreshAction(); }
    });
    this.refreshAction();
    if (this.dead && this.death) this.death.time = this.death.getClip().duration;
  }

  private installOutfit(outfit: Outfit | null): void {
    this.clearOutfit();
    const { look } = this;
    const source = outfit?.model;
    this.height = (source?.height ?? FALLBACK_HEIGHT) * look.size;
    if (outfit && source) {
      const model = cloneSkinned(source.scene);
      model.scale.setScalar(look.size);
      this.hairAnchor = model.getObjectByName(`Hair_${outfit.anchor}`) ?? null;
      if (outfit.hair) this.hairAnchor?.add(outfit.hair.scene.clone(true));
      // 同一身体的各分区共用原 UV 和完整皮肤贴图，内衣图案也来自这张素材。
      // 只改玩家实例的材质，NPC 和缓存中的源模型继续保留原配色。
      let skinMap: THREE.Texture | null = null;
      if (this.player) model.traverse(child => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const skin = materials.find(material => material.name === 'Skin') as THREE.MeshStandardMaterial | undefined;
        if (skin?.map) skinMap = skin.map;
      });
      // 每个角色用自己的一份材质，这样换色和受击闪烁互不影响；贴图仍然是共用的。
      const copies = new Map<THREE.Material, THREE.MeshStandardMaterial>();
      model.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || Array.isArray(mesh.material)) return;
        mesh.castShadow = true;
        let copy = copies.get(mesh.material);
        if (!copy) {
          copy = (mesh.material as THREE.MeshStandardMaterial).clone();
          const bareSkin = this.player && (copy.name === 'Skin' || (BASE_BODY_LAYERS as readonly string[]).includes(copy.name));
          if (bareSkin) {
            copy.map = skinMap;
            copy.userData.entitySkin = true;
          }
          copy.roughness = BODY_ROUGHNESS[bareSkin ? 'Skin' : copy.name] ?? copy.roughness;
          copy.metalness = 0;
          this.reflections?.light(copy);
          const tint = bareSkin || copy.name === 'Hands' ? 'Skin' : copy.name === 'UpperSleeves' || copy.name === 'LowerSleeves' ? 'Shirt' : copy.name;
          const color = look.colors[tint as TintSlot];
          if (color !== undefined) copy.color.setHex(color);
          if (look.plainSkin && (copy.name === 'Skin' || copy.name === 'Hands')) copy.map = null;
          if (look.eyeGlow !== undefined && copy.name === 'Eyes') copy.emissive.setHex(look.eyeGlow);
          copies.set(mesh.material, copy);
          this.ownedMaterials.push({ material: copy, color: copy.color.clone(), emissive: copy.emissive.clone() });
        }
        mesh.material = copy;
      });
      this.root.add(model);
      this.model = model;
      this.weaponSocket = model.getObjectByName(WEAPON_NODE) ?? null;
      this.pistolSocket = model.getObjectByName('Pistol_R') ?? null;
      this.shieldSocket = model.getObjectByName('Shield_L') ?? null;
      this.shieldPose = ShieldGripPose.fromModel(model);
      this.bindPose = source.scene;
      this.refreshBaseLayers();
      if (this.npc) this.attachNpcOutfit();
      for (const slot of EQUIP_SLOTS) if (this.equipment[slot]) this.attachItem(slot);

      const mixer = new THREE.AnimationMixer(model);
      this.mixer = mixer;
      const clip = (name: string): THREE.AnimationAction | null => {
        const found = THREE.AnimationClip.findByName(source.animations, name);
        return found ? mixer.clipAction(found) : null;
      };
      this.idle = clip(CLIP_IDLE);
      this.idleVariants = CLIP_IDLE_VARIANTS.map(clip).filter((action) => action !== null);
      this.run = clip(CLIP_RUN);
      this.run?.setEffectiveTimeScale(look.runRate);
      this.talk = clip(CLIP_TALK);
      this.drinkAction = clip(CLIP_DRINK);
      this.restEnter = clip('GroundSit_Enter');
      this.restLoop = clip('GroundSit_Idle_Loop');
      this.restExit = clip('GroundSit_Exit');
      this.interactAction = clip('Interact');
      this.combatActions.clear();
      for (const [skill, name] of [['dodge', 'Roll'], ['firstAid', 'Fixing_Kneeling'], ['repel', 'Kick']] as const) {
        const action = clip(name);
        if (action) { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; this.combatActions.set(skill, action); }
      }
      for (const action of [this.restEnter, this.restExit, this.interactAction]) {
        action?.setLoop(THREE.LoopOnce, 1);
        if (action) action.clampWhenFinished = true;
      }

      this.hitActions = CLIP_HITS.map(clip).filter((action) => action !== null);
      this.punches = CLIP_PUNCHES.map(clip).filter((action) => action !== null);
      const swing = THREE.AnimationClip.findByName(source.animations, CLIP_SWING);
      if (swing) {
        // 同一个动作在一个角色身上只能有一个播放实例，所以第二份用拷贝。
        this.swings = [mixer.clipAction(swing), mixer.clipAction(swing.clone())];
        for (const action of this.swings) action.setEffectiveTimeScale(SWING_RATE);
      }
      this.guard = clip(CLIP_GUARD);
      this.pistolIdle = clip('Pistol_Idle_Loop');
      this.pistolAims = ['Down', 'Neutral', 'Up'].map(direction => clip(`Pistol_Aim_${direction}`));
      for (const aim of this.pistolAims) {
        if (!aim) continue;
        aim.setLoop(THREE.LoopOnce, 1);
        aim.clampWhenFinished = true;
      }
      const shot = THREE.AnimationClip.findByName(source.animations, 'Pistol_Shoot');
      if (shot) this.pistolShots = [mixer.clipAction(shot), mixer.clipAction(shot.clone())];
      this.pistolReload = clip('Pistol_Reload');
      if (this.pistolReload) {
        this.pistolReload.setLoop(THREE.LoopOnce, 1);
        this.pistolReload.clampWhenFinished = true;
        this.pistolReload.setEffectiveTimeScale(this.pistolReload.getClip().duration / (this.reloadMs / 1000));
      }
      const deaths = CLIP_DEATHS.map(clip).filter((action) => action !== null);
      this.death = deaths.length ? deaths[Math.abs(this.animationSeed) % deaths.length] : null;
      for (const once of [
        ...this.punches, ...this.swings, ...this.pistolShots, ...this.hitActions, ...this.idleVariants, this.drinkAction, this.death,
      ]) {
        if (!once) continue;
        once.setLoop(THREE.LoopOnce, 1);
        // finished 回调会启动淡出；若结束时直接禁用动作，过渡期间会露出双臂展开的绑定姿势。
        once.clampWhenFinished = true;
      }
      mixer.addEventListener('finished', (ev) => {
        if (ev.action === this.restEnter && this.resting) {
          this.sittingDown = false;
          this.refreshAction();
        }

        if (ev.action === this.punch) {
          this.punching = false;
          this.refreshAction();
        }
        if (ev.action === this.transient) {
          this.transient = null;
          this.refreshAction();
        }
      });
    } else {
      capsuleGeometry ??= new THREE.CapsuleGeometry(0.4, FALLBACK_HEIGHT - 0.8, 4, 12);
      noseGeometry ??= new THREE.BoxGeometry(0.2, 0.2, 0.3);
      const material = new THREE.MeshStandardMaterial({ color: look.fallbackColor, roughness: 0.6 });
      this.reflections?.light(material);
      this.ownedMaterials.push({ material, color: material.color.clone(), emissive: material.emissive.clone() });
      const body = new THREE.Mesh(capsuleGeometry, material);
      body.position.y = FALLBACK_HEIGHT / 2;
      body.castShadow = true;
      // 朝前的小方块，用来看出朝向。
      const nose = new THREE.Mesh(noseGeometry, material);
      nose.position.set(0, FALLBACK_HEIGHT * 0.75, 0.45);
      this.fallback = new THREE.Group();
      this.fallback.add(body, nose);
      this.fallback.scale.setScalar(look.size);
      this.root.add(this.fallback);
    }
    this.refreshAction();
    if (this.dead && this.death) this.death.time = this.death.getClip().duration;
  }

  /** 手里有没有拿着武器。 */
  get armed(): boolean {
    return this.weapon !== null;
  }

  get weaponKind(): WeaponKind | undefined {
    return this.weapon ? ITEMS[this.weapon].weapon?.kind : undefined;
  }

  /** 直接放到某个位置，不改变朝向。 */
  place(x: number, z: number): void {
    this.motionDistance = 0; this.motionRatio = 1; this.walking = false;
    this.root.position.set(x, 0, z);
  }

  /** 更新位置和是否在移动。朝向根据位置的变化自动计算。 */
  setPose(x: number, z: number, moving: boolean): void {
    const dx = x - this.root.position.x;
    const dz = z - this.root.position.z;
    if (this.monsterKind) this.motionDistance += Math.hypot(dx, dz);
    if (dx * dx + dz * dz > 1e-6) this.targetYaw = Math.atan2(dx, dz);
    this.root.position.set(x, 0, z);
    if (moving === this.moving) return;
    this.moving = moving;
    // 一迈步就中断出拳的动作。
    if (moving) {
      this.resting = this.sittingDown = false;
      this.punching = false;
      this.transient = null;
      this.talkLeft = 0;
      this.idleElapsed = 0;
    }
    this.refreshAction();
  }

  /** 转过去面朝 (x, z)，位置不变。给站着不动的角色用。 */
  turnTo(x: number, z: number): void {
    const dx = x - this.root.position.x;
    const dz = z - this.root.position.z;
    if (dx * dx + dz * dz > 1e-6) this.targetYaw = Math.atan2(dx, dz);
  }

  setHp(hp: number): void {
    const ratio = this.maxHp > 0 ? Math.min(1, Math.max(0, hp / this.maxHp)) : 0;
    this.hpFill.style.width = `${Math.round(ratio * 100)}%`;
  }

  setMaxHp(maxHp: number, hp: number): void {
    this.maxHp = maxHp;
    this.setHp(hp);
  }

  get characterLevel(): number { return this.level; }

  setLevel(level: number): void {
    if (level === this.level) return;
    this.level = level;
    this.labelName.data = this.displayName();
    if (this.monsterKind) this.showDetail();
  }

  private displayName(): string {
    return `${this.level > 0 ? `Lv.${this.level} ` : ''}${this.baseName}`;
  }

  /**
   * 倒地或者重新站起来。
   * instant 为 true 时直接显示倒地后的样子，用在“进入视野时它已经死了”的情况。
   */
  setDead(dead: boolean, instant = false): void {
    if (dead === this.dead) return;
    this.dead = dead;
    if (dead) this.reloadDeadline = null;
    this.resting = this.sittingDown = false;
    this.punching = false;
    this.transient = null;
    this.talkLeft = 0;
    this.label.element.classList.toggle('dead', dead);
    if (this.fallback) {
      this.fallback.rotation.x = dead ? -Math.PI / 2 : 0;
      this.fallback.position.y = dead ? 0.4 * this.fallback.scale.y : 0;
    }
    this.refreshAction();
    if (dead && instant && this.death) this.death.time = this.death.getClip().duration;
  }

  /** 比较服务器确认的装备或面板试穿的副本，只重挂发生变化的部位。 */
  setEquipment(gear: Equipment): void {
    const before = this.equipment;
    this.equipment = { ...gear };
    for (const slot of EQUIP_SLOTS) if (before[slot] !== gear[slot]) this.attachItem(slot);
    if (before.mainHand !== gear.mainHand) {
      this.trail?.clear();
      this.punching = false;
      this.guardLeft = 0;
      this.reloadDeadline = null;
      this.refreshAction();
    }
  }

  get equipmentCount(): number { return Object.keys(this.equipment).length; }

  private attachItem(slot: EquipSlot): void {
    const request = this.equipmentRequests[slot] = (this.equipmentRequests[slot] ?? 0) + 1;
    const revision = this.loadRevision;
    this.removeWorn(slot);
    const item = this.equipment[slot];
    const current = () => !this.disposed && !!this.model && revision === this.loadRevision &&
      this.equipmentRequests[slot] === request && this.equipment[slot] === item;
    const bodyScales: Readonly<Record<string, number>> = AVATAR_BODY_SCALES;
    const bodyScale = bodyScales[`${this.appearance.model}-${this.appearance.body}`] ?? 1;
    if (slot === 'mainHand') {
      this.enchantEffect?.dispose();
      this.enchantEffect = undefined;
      this.weaponObject?.removeFromParent();
      const socket = this.weaponKind === 'pistol' ? this.pistolSocket : this.weaponSocket;
      this.weaponObject = item && socket ? createHeldWeapon(item, this.itemAssets) : null;
      if (item && this.weaponObject) {
        this.weaponObject.name = 'item_' + item;
        this.weaponObject.scale.multiplyScalar(Math.max(0.88, bodyScale));
        this.reflections?.lightItem(this.weaponObject);
        const enchantment = weaponEnchantment(item), edge = this.itemAssets[item]?.held?.edge;
        if (enchantment && edge && this.weaponKind) {
          this.enchantEffect = new WeaponEnchantEffect(this.weaponObject, edge, this.weaponKind, enchantment, ITEMS[item].quality === 'legendary');
          this.enchantEffect.setReduced(this.reducedDetail);
        }
        socket?.add(this.weaponObject);
      }
    }
    if (!item || !this.model || !this.bindPose) return;
    if (ITEMS[item].material && slot !== 'mainHand' && slot !== 'offHand') {
      const avatarModel = this.appearance.model;
      const cached = this.assets.cachedEquipment(item, avatarModel);
      if (cached) this.attachSkinnedEquipment(slot, item, cached);
      else void this.assets.loadEquipment(item, avatarModel).then(source => {
        // 换体型或从简模恢复时会重建整个人物。旧请求即使晚到，也不能挂到新骨架上。
        if (source && current()) this.attachSkinnedEquipment(slot, item, source);
      });
      this.refreshBaseLayers();
      return;
    }
    const asset = this.itemAssets[item];
    if (!asset) {
      void loadItemModel(this.itemAssets, item).then(loaded => {
        if (loaded && current()) this.attachItem(slot);
      });
      return;
    }
    if (slot === 'mainHand') return;
    if (slot === 'offHand') {
      const mount = this.shieldSocket && this.shieldPose && createShieldMount(asset.source, bodyScale);
      if (!mount) return;
      mount.name = 'item_' + item;
      this.reflections?.lightItem(mount);
      this.shieldSocket!.add(mount);
      this.worn.set(slot, { parts: [mount], covers: [] });
      return;
    }
    const parts: THREE.Object3D[] = [];
    for (const piece of asset.source.children) {
      const name = piece.name;
      const bone = this.model.getObjectByName(name);
      const rest = this.bindPose.getObjectByName(name);
      if (!bone || !rest) continue;
      const mount = new THREE.Group();
      mount.name = 'item_' + item;
      // 源骨架保持 T 姿。抵消绑定方向，使装备在奔跑、挥击和倒地时都跟随对应关节。
      rest.getWorldQuaternion(mount.quaternion).invert();
      const mesh = piece.clone();
      this.reflections?.lightItem(mesh);
      mesh.position.set(0, 0, 0);
      mesh.scale.multiplyScalar(bodyScale);
      if (this.portrait === 'female' && (slot === 'chest' || slot === 'head')) {
        const x = slot === 'head' ? 0.97 : 0.86;
        mesh.scale.multiply(new THREE.Vector3(x, 0.96, 1.01));
      }
      mount.add(mesh);
      bone.add(mount);
      parts.push(mount);
    }
    this.worn.set(slot, { parts, covers: [] });
    this.refreshBaseLayers();
  }

  private attachSkinnedEquipment(slot: EquipSlot, item: ItemId, source: WornSource): void {
    const layer = this.createSkinnedLayer(source, item);
    if (!layer) return;
    this.worn.set(slot, layer);
    this.refreshBaseLayers();
  }

  private attachNpcOutfit(): void {
    const revision = this.loadRevision;
    const install = (source: WornSource | null) => {
      if (!source || this.disposed || this.compact || !this.model || this.npcOutfit || revision !== this.loadRevision) return;
      // 整套衣物都能绑定后才遮盖身体，不能因裤装或袖子缺失而留下空洞。
      this.npcOutfit = this.createSkinnedLayer(source);
      this.refreshBaseLayers();
    };
    const cached = this.assets.cachedNpcOutfit(this.appearance.model);
    if (cached) install(cached);
    else void this.assets.loadNpcOutfit(this.appearance.model).then(install);
  }

  private createSkinnedLayer(source: WornSource, item?: ItemId): WornLayer | null {
    const target = this.model;
    if (!target) return null;
    const bindings = equipmentBindings(target, source.model.scene, source.parts);
    if (!bindings) return null;
    source.model.scene.updateMatrixWorld(true);
    target.updateMatrixWorld(true);
    const group = new THREE.Group();
    group.name = item ? `item_${item}` : 'npc_outfit';
    for (const { original, bones } of bindings) {
      const sourceMaterials = Array.isArray(original.material) ? original.material : [original.material];
      const materials = sourceMaterials.map(entry => {
        const material = (entry as THREE.MeshStandardMaterial).clone();
        tintOutfitMaterial(material, item, this.look.colors.Skin ?? 0xffffff);
        this.reflections?.light(material);
        material.userData.entityOutfit = true;
        material.userData.entityEquipment = !!item;
        this.ownedMaterials.push({ material, color: material.color.clone(), emissive: material.emissive.clone() });
        return material;
      });
      // 服装与人物的骨骼名字和顺序一致。沿用服装的逆绑定矩阵、换成当前人物的骨头，
      // 常规服装会自然适配健壮和少年体型，同时完整复用人物动作。
      const skeleton = new THREE.Skeleton(
        bones,
        original.skeleton.boneInverses.map(matrix => matrix.clone()),
      );
      const mesh = new THREE.SkinnedMesh(original.geometry, Array.isArray(original.material) ? materials : materials[0]!);
      mesh.name = original.name;
      original.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
      mesh.bindMode = original.bindMode;
      mesh.bind(skeleton, original.bindMatrix.clone());
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.boundingSphere = CULLING_SPHERE;
      group.add(mesh);
    }
    target.add(group);
    return { parts: [group], covers: source.covers };
  }

  private removeWorn(slot: EquipSlot): void {
    for (const part of this.worn.get(slot)?.parts ?? []) {
      disposeSkeletons(part);
      part.traverse(child => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          const owned = material as THREE.MeshStandardMaterial;
          if (!owned.userData.entityEquipment) continue;
          const index = this.ownedMaterials.findIndex(entry => entry.material === owned);
          if (index >= 0) this.ownedMaterials.splice(index, 1);
          owned.dispose();
        }
      });
      part.removeFromParent();
    }
    this.worn.delete(slot);
    this.refreshBaseLayers();
  }

  private refreshBaseLayers(): void {
    const hidden = new Set([...this.worn.values()].flatMap(worn => worn.covers));
    for (const cover of this.npcOutfit?.covers ?? []) hidden.add(cover);
    for (const { material } of this.ownedMaterials) {
      if (!material.userData.entityOutfit && (BASE_BODY_LAYERS as readonly string[]).includes(material.name)) {
        material.visible = !hidden.has(material.name as BodyLayer);
      }
    }
    if (this.hairAnchor) this.hairAnchor.visible = !this.worn.has('head');
  }

  /** 朝目标攻击一次，返回是否播出了需要等到接触帧的持械挥击。 */
  attack(x: number, z: number, skillFx?: SkillHitFx): boolean {
    this.setResting(false, true);
    if (this.dead) return false;
    const dx = x - this.root.position.x;
    const dz = z - this.root.position.z;
    if (dx * dx + dz * dz > 1e-6) this.targetYaw = Math.atan2(dx, dz);
    const armed = this.weapon !== null && this.swings.length > 0;
    const moves = armed ? this.swings : this.punches;
    if (moves.length === 0 || this.moving) return false;
    this.transient = null;
    this.talkLeft = 0;
    this.punching = true;
    this.punch = moves[this.punchCount++ % moves.length];
    if (this.current === this.punch) this.punch.reset().play();
    else this.refreshAction();
    if (armed) {
      this.enchantEffect?.strike();
      this.punch.time = SWING_START;
      this.guardLeft = GUARD_SECONDS;
      const kind = this.weaponKind;
      if (this.weaponSocket && (kind === 'blade' || kind === 'axe')) {
        this.trail ??= new WeaponTrail();
        this.trail.start(this.root, kind, skillFx, this.weapon ? weaponEnchantment(this.weapon) : undefined);
      }
    }
    return armed;
  }

  /** 换弹只由可靠状态驱动；模型晚到、重新进入视野时从当前进度继续。 */
  setReload(until: number | null, serverNow: number): void {
    this.reloadDeadline = until === null ? null : performance.now() + until - serverNow;
    if (this.pistolReload) this.pistolReload.setEffectiveTimeScale(this.pistolReload.getClip().duration / (this.reloadMs / 1000));
    if (until !== null) {
      this.punching = false;
      this.transient = null;
      this.talkLeft = 0;
    }
    this.refreshAction();
  }

  shoot(x: number, z: number, height: number, interval: number): void {
    if (this.dead || this.weaponKind !== 'pistol') return;
    this.enchantEffect?.strike();
    this.turnTo(x, z);
    const distance = Math.max(1, Math.hypot(x - this.root.position.x, z - this.root.position.z));
    const slope = (height - this.height * .7) / distance;
    this.pistolAim = slope < -.12 ? 0 : slope > .2 ? 2 : 1;
    this.guardLeft = GUARD_SECONDS;
    this.reloadDeadline = null;
    this.transient = null;
    this.talkLeft = 0;
    if (this.moving || !this.pistolShots.length) return;
    this.punching = true;
    this.punch = this.pistolShots[this.punchCount++ % this.pistolShots.length];
    this.punch.setEffectiveTimeScale(Math.max(1, this.punch.getClip().duration / (interval / 1000 * .9)));
    if (this.current === this.punch) this.punch.reset().play();
    else this.refreshAction();
    // 命中是即时结算；枪口第一帧就对准射击方向，避免刚选中身后目标时弹道横穿身体。
    this.yaw = this.targetYaw;
    this.root.rotation.y = this.yaw;
    this.updateAnimation(.035);
  }

  muzzlePosition(out: THREE.Vector3): boolean {
    const muzzle = this.weaponObject?.getObjectByName('Muzzle');
    if (!muzzle || this.compact || this.weaponKind !== 'pistol') return false;
    this.root.updateMatrixWorld(true);
    muzzle.getWorldPosition(out);
    return true;
  }

  /** 每帧读取当前握点；换装或异步模型加载期间仍有身体光效，不缓存旧骨骼。 */
  skillAnchor(out: THREE.Vector3): void {
    if (this.muzzlePosition(out)) return;
    if (this.weaponSocket && !this.compact) {
      this.weaponSocket.updateWorldMatrix(true, false);
      const edge = this.weapon ? this.itemAssets[this.weapon]?.held?.edge : undefined;
      if (edge) out.copy(edge.inner).lerp(edge.tip, .7).applyMatrix4(this.weaponSocket.matrixWorld);
      else this.weaponSocket.getWorldPosition(out);
    } else out.copy(this.root.position).addScaledVector(THREE.Object3D.DEFAULT_UP, this.height * .55);
  }

  /** 被打中时闪一下。 */
  flash(): void {
    this.flashLeft = FLASH_SECONDS;
    for (const { material } of this.ownedMaterials) material.emissive.copy(FLASH_COLOR);
  }

  reactToHit(): void {
    this.setResting(false, true);
    if (this.dead || this.moving || this.punching || this.reloadDeadline !== null || this.hitActions.length === 0) return;
    this.playTransient(this.hitActions[this.idleCount++ % this.hitActions.length]);
  }

  /** 服务器确认的营火状态驱动坐姿；移动和战斗可以立即抢占，不等待起身动画。 */
  setResting(resting: boolean, interrupted = false): void {
    if (resting && (this.dead || this.moving || this.punching)) return;
    if (this.resting === resting) return;
    this.resting = resting;
    this.sittingDown = resting;
    this.transient = null;
    this.talkLeft = this.idleElapsed = 0;
    if (!resting && !interrupted && !this.dead && !this.moving && this.restExit)
      this.playTransient(this.restExit);
    else this.refreshAction();
  }

  setCombatPose(skill: 'dodge' | 'firstAid' | 'repel', until: number, duration: number): void {
    if (this.dead || until <= performance.now()) return;
    if (this.combatPose?.skill === skill && Math.abs(this.combatPose.until - until) < 50) return;
    this.combatPose = { skill, until, duration };
    this.transient = null; this.punching = false;
    this.refreshAction();
  }

  cancelFirstAidPose(): void {
    if (this.combatPose?.skill === 'firstAid') { this.combatPose = undefined; this.refreshAction(); }
  }

  interact(): void {
    if (this.dead || this.moving || this.punching || !this.interactAction) return;
    this.playTransient(this.interactAction);
  }

  drink(): void {
    if (this.dead || this.moving || this.punching || !this.drinkAction) return;
    this.playTransient(this.drinkAction);
  }

  cast(yaw: number): void {
    if (this.dead || !this.castAction) return;
    this.targetYaw = yaw;
    this.playTransient(this.castAction);
  }

  update(dt: number, screenUp = THREE.Object3D.DEFAULT_UP): void {
    this.enchantEffect?.update(dt);
    if (this.combatPose && (this.dead || this.combatPose.until <= performance.now())) { this.combatPose = undefined; this.refreshAction(); }
    if (this.monsterKind && this.monsterKind !== 'ancientDragon' && dt > 0) {
      const ratio = Math.min(1.5, this.motionDistance / dt / MONSTERS[this.monsterKind].speed);
      this.motionDistance = 0;
      this.motionRatio += (ratio - this.motionRatio) * (1 - Math.exp(-10 * dt));
      const walking = this.moving && (this.walking ? this.motionRatio < .85 : this.motionRatio < .75);
      if (walking !== this.walking) { this.walking = walking; this.refreshAction(); }
      const action = this.walking && this.walk ? this.walk : this.run;
      action?.setEffectiveTimeScale(Math.max(.4, Math.min(1.4, this.motionRatio / (this.walking && this.walk ? .65 : 1))));
    }
    if (this.compact) {
      this.compactElapsed += dt;
      if (this.compactElapsed < 1 / 12) return;
      dt = this.compactElapsed;
      this.compactElapsed = 0;
      this.label.visible = !!this.speech?.active;
      if (this.fallback && !this.dead) {
        this.travelPhase += dt * 16;
        this.fallback.position.y = this.moving ? .035 * Math.abs(Math.sin(this.travelPhase)) : 0;
      }
    }
    if (!this.dead) {
      // 沿最短的方向转向目标朝向。
      const diff = Math.atan2(Math.sin(this.targetYaw - this.yaw), Math.cos(this.targetYaw - this.yaw));
      this.yaw += diff * (1 - Math.exp(-TURN_SHARPNESS * dt));
      this.root.rotation.y = this.yaw;
    }
    // 从头顶沿屏幕向上留空。标签挂在角色身上，要抵消角色转身，否则俯视时血条会转到身体前面。
    inverseFacing.copy(this.root.quaternion).invert();
    this.label.position.copy(screenUp).multiplyScalar(LABEL_GAP).applyQuaternion(inverseFacing);
    this.label.position.y += this.height;
    if (this.flashLeft > 0) {
      this.flashLeft = Math.max(0, this.flashLeft - dt);
      const strength = this.flashLeft / FLASH_SECONDS;
      for (const { material, emissive } of this.ownedMaterials) material.emissive.copy(emissive).lerp(FLASH_COLOR, strength);
    }
    if (this.guardLeft > 0) {
      this.guardLeft -= dt;
      if (this.guardLeft <= 0) this.refreshAction();
    }
    if (this.talkLeft > 0) {
      this.talkLeft = Math.max(0, this.talkLeft - dt);
      if (this.talkLeft === 0) this.refreshAction();
    }
    const canVaryIdle = !this.resting && !this.dead && !this.moving && !this.punching && !this.transient && this.talkLeft === 0 &&
      this.guardLeft <= 0 && this.weaponKind !== 'pistol' && this.reloadDeadline === null;
    if (canVaryIdle) {
      this.idleElapsed += dt;
      const wait = 9 + Math.abs(this.animationSeed % 7);
      if (this.idleElapsed >= wait && this.idleVariants.length > 0) {
        this.idleElapsed = 0;
        this.playTransient(this.idleVariants[this.idleCount++ % this.idleVariants.length]);
      }
    } else if (!this.transient) {
      this.idleElapsed = 0;
    }
    const edge = this.trail && this.weapon ? this.itemAssets[this.weapon]?.held?.edge : undefined;
    // 低帧率时在两帧之间也求几次挥击姿势，否则快速划过的弧线会被拉成直线。
    const steps = this.punching && this.trail?.sampling && edge ? Math.max(1, Math.ceil(dt * 60)) : 1;
    const step = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.updateAnimation(step);
      this.trail?.update(step, this.punching ? this.weaponSocket : null, edge);
    }
  }

  say(message: string): void {
    this.speech ??= new SpeechBubble(this.label.element);
    this.speech.show(message);
    this.label.visible = true;
    if (!this.dead && !this.moving && !this.punching && this.talk) {
      this.talkLeft = TALK_SECONDS;
      this.transient = null;
      this.refreshAction();
    }
  }

  clearSpeech(): void {
    this.speech?.clear();
  }

  dispose(): void {
    this.disposed = true;
    this.stopCreatureLoad?.();
    this.stopCreatureLoad = undefined;
    this.clearSpeech();
    this.root.removeFromParent();
    this.label.element.remove();
    this.clearOutfit();
  }

  private clearOutfit(): void {
    this.enchantEffect?.dispose();
    this.enchantEffect = undefined;
    this.shieldPose?.restore();
    this.shieldPose = null;
    this.shieldSocket = null;
    this.trail?.dispose();
    this.trail = null;
    this.worn.clear();
    this.npcOutfit = null;
    this.bindPose = null;
    if (this.model) disposeSkeletons(this.model);
    this.model?.removeFromParent();
    this.model = null;
    this.fallback?.removeFromParent();
    this.fallback = null;
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.mixer.getRoot());
    }
    this.combatActions.clear();
    this.mixer = this.idle = this.run = this.talk = this.drinkAction = this.castAction = this.guard = this.death = this.current =
      this.punch = this.transient = null;
    this.pistolIdle = this.pistolReload = null;
    this.pistolShots = [];
    this.pistolAims = [];
    this.restEnter = this.restLoop = this.restExit = this.interactAction = null;
    this.walk = null; this.walking = false; this.motionDistance = 0; this.motionRatio = 1;
    this.idleVariants = [];
    this.hitActions = [];
    this.punches = [];
    this.swings = [];
    this.punching = false;
    this.talkLeft = this.idleElapsed = 0;
    this.weaponSocket = this.weaponObject = this.pistolSocket = null;
    this.hairAnchor = null;
    for (const { material } of this.ownedMaterials) material.dispose();
    this.ownedMaterials.length = 0;
    this.creatureMaterials.clear();
  }

  /** 按当前状态选出应该播放的动作，和正在播放的不同时渐变过去。 */
  private refreshAction(): void {
    // 拿着武器刚打完的一小段时间里，站着时用戒备姿势代替普通的站立。
    const pistol = this.weaponKind === 'pistol';
    const standing = pistol ? (this.guardLeft > 0 ? this.pistolAims[this.pistolAim] : null) ?? this.pistolIdle ?? this.idle
      : this.weapon && this.guardLeft > 0 && this.guard ? this.guard : this.idle;
    const reloading = pistol && !this.moving && this.reloadDeadline !== null && this.pistolReload;
    const pose = this.combatPose && this.combatActions.get(this.combatPose.skill);
    const next = this.dead ? this.death : pose ? pose : reloading ? this.pistolReload : this.punching ? this.punch : this.transient ? this.transient :
      this.moving ? (this.walking && this.walk ? this.walk : this.run) : this.resting && this.restLoop ? (this.sittingDown && this.restEnter ? this.restEnter : this.restLoop) : this.talkLeft > 0 && this.talk ? this.talk : standing;
    if (next === this.current) return;
    if (this.current) {
      this.current.fadeOut(FADE_SECONDS);
      next?.reset().fadeIn(FADE_SECONDS).play();
    } else {
      // 首帧直接采用站姿，慢设备加载完模型时也不会先显示张臂的绑定姿势。
      next?.reset().play();
      this.updateAnimation(0);
    }
    this.current = next;
    if (pose && this.combatPose) {
      // 模型晚加载或远景恢复时，从权威动作的当前进度接上。
      const { until, duration } = this.combatPose;
      pose.setEffectiveTimeScale(pose.getClip().duration / (duration / 1000));
      pose.time = Math.min(1, Math.max(0, 1 - (until - performance.now()) / duration)) * pose.getClip().duration;
      this.updateAnimation(0);
    } else if (reloading && next) {
      const progress = Math.min(1, Math.max(0, 1 - (this.reloadDeadline! - performance.now()) / this.reloadMs));
      next.time = progress * next.getClip().duration;
      this.updateAnimation(0);
    }
  }

  private updateAnimation(dt: number): void {
    this.shieldPose?.restore();
    this.mixer?.update(dt);
    this.shieldPose?.apply(dt, this.worn.has('offHand'), FADE_SECONDS);
  }

  private playTransient(action: THREE.AnimationAction): void {
    this.transient = action;
    this.idleElapsed = 0;
    if (this.current === action) action.reset().play();
    else this.refreshAction();
  }
}
