import { loadWorkTool } from './drops';
import { MiningSwing, STRIKE_TIME, strikeNumber, type Contact } from './miningPose';
import { rankLabel } from './militaryBadge';
import type { MilitaryBadge } from '@mmo/shared';
import type { MageCast, MageSpell } from '@mmo/shared';
import * as THREE from 'three';
import cues from './assets/audio/cues.json';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { WorldLabel } from './worldLabels';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import {
  MONSTERS, MINING_MS, MOVE_SPEED, appearanceSeed, sameAppearance, skinToneFor, SKIN_TONES, PISTOL_RELOAD_MS,
  JUMP_AIRBORNE_FROM_MS, JUMP_AIRBORNE_UNTIL_MS, JUMP_HEIGHT, JUMP_REPLY_GRACE_MS, SKILLS, MOUNT_MODELS, TITLE_NAMES,
  AVATAR_BODY_SCALES, AVATAR_HAIR_ANCHORS, bodyAvailable, defaultAppearance, EQUIP_SLOTS, FACTION_NAMES, ITEMS,
} from '@mmo/shared';
import type {
  ActiveEffect, Appearance, AvatarModel, CharacterClass, CharacterKind, Equipment, EquipSlot, Faction, MountId,
  ItemId, MonsterKind, Point, SkillHitFx, TitleId, WeaponKind,
} from '@mmo/shared';
import { isBowShot, mountBowRelease, ProfessionPose } from './professionPose';
import { BowDraw } from './bowEffects';
import { createHeldWeapon, loadQuiver, watchItemModel } from './drops';
import type { ItemAssets, ItemModel } from './drops';
import { BASE_BODY_LAYERS, armorDesign, fittedBodyFile, npcOutfitRef, wornModelRef } from './equipmentModels';
import type { BodyLayer } from './equipmentModels';
import { bestSetGlow, SetGlow } from './setVisuals';
import { tintOutfitMaterial } from './outfitMaterials';
import { batchOutfit, outfitPart, type OutfitPart } from './outfitBatch';
import { bagIdleClips, CLIP_IDLE, CLIP_IDLE_VARIANTS, femaleShoulderFit, fitArmorMotion, freeHandIdle, splitMotionClips } from './armorMotion';
import { onArmorEviction, retainArmor } from './armorCache';
import { loadModelSource } from './modelSources';
import { SceneModelLoader } from './sceneModelLoader';
import { ModelSubscriptions } from './modelSubscriptions';
import { bindPlayerBody } from './bodyBatch';
import { optimizeCharacterShader } from './characterShader';
import { CrowdAnimation, distantPlayer } from './crowd';
import { PlayerLod } from './playerLod';
import { setSimpleShadow, type CrowdShadows } from './crowdShadows';
import { disposeSkeletons, equipmentBindings, equipmentSkin } from './skinnedEquipment';
import { WolfMantle } from './wolfMantle';
import { factionCrest, updateMeterFill } from './ui';
import { WeaponTrail } from './meleeEffects';
import { handScale, motionStyle, quiverTransform, STAFF_BOLT_MS, WeaponMotions } from './weaponMotions';
import type { MotionStyle } from './weaponMotions';
import { FootContacts } from './footprints';
import runGaits from './runGaits.json';
import { StridePose } from './stridePose';
import type { JumpLanding, Stamp } from './footprints';
import { SpeechBubble } from './speechBubble';
import { updateSkinTint } from './skinTint';
import { CreatureMaterials } from './creatureMaterials';
import { queueCreatureTone } from './creaturePrograms';
import { creatureLook } from './creatureLooks';
import { creatureMotionRatio, creatureRate, creatureWalking } from './creatureGait';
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

interface IdleHands { breathing: THREE.AnimationAction; gestures: THREE.AnimationAction[] }

interface WornSource {
  model: CharacterModel;
  parts: readonly string[];
  covers: readonly BodyLayer[];
}

interface WornLayer {
  parts: THREE.Object3D[];
  covers: readonly BodyLayer[];
  batch?: OutfitPart[];
  mantle?: WolfMantle;
  fitShoulders?: (chest: boolean, sleeves: boolean) => void;
  release?: () => void;
}

/** 创建一个角色的显示对象需要的信息。 */
export interface EntityViewInfo {
  /** 只有背包试穿保持站姿，场景、头像和技能演示沿用完整动作。 */
  bagPreview?: boolean;
  classId?: import('@mmo/shared').CharacterClass;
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
const RUN_TURN_SHARPNESS = 21;
/** 锁敌时在每个 90° 扇区两侧各留 6° 的换向余量。 */
const RUN_DIRECTION_COS = Math.cos((45 + 6) * Math.PI / 180);
const RUN_BEARING = { forward: 0, backward: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 };
// Roll 素材最后约 20% 是已经站直的收尾；位移仍在继续时播放它会像脚下打滑。
const DODGE_ROLL_ACTIVE_FRACTION = 0.8;
// 位移结束后的下一帧才会接回普通跑步；短暂保留翻滚，避免中间插入待机。
const DODGE_END_HOLD_MS = 40;
const DODGE_RUN_FADE_SECONDS = 0.04;
const JUMP_TAKEOFF = { clip: 'Jump_Start', start: 0, end: JUMP_AIRBORNE_FROM_MS };
const JUMP_AIR = { clip: 'Jump_Loop', start: JUMP_AIRBORNE_FROM_MS, end: JUMP_AIRBORNE_UNTIL_MS };
const JUMP_LANDING = { clip: 'Jump_Land', start: JUMP_AIRBORNE_UNTIL_MS, end: SKILLS.jump.durationMs };
const COMBAT_CLIPS = { dodge: 'Roll', repel: 'Kick', charge: 'Roll' } as const;
type CombatPose = keyof typeof COMBAT_CLIPS | 'jump';
const COMBAT_ANIMATIONS = [...Object.values(COMBAT_CLIPS), JUMP_TAKEOFF.clip, JUMP_AIR.clip, JUMP_LANDING.clip];

function jumpStage(elapsed: number) {
  if (elapsed < JUMP_AIR.start) return JUMP_TAKEOFF;
  if (elapsed < JUMP_LANDING.start) return JUMP_AIR;
  return JUMP_LANDING;
}
/** 被打中时全身闪一下红色，持续这么久。 */
const FLASH_SECONDS = 0.18;
const FLASH_COLOR = new THREE.Color(0xff3020);

/** 模型里的动作名字（来自 Quaternius 的 Universal Animation Library）。 */
const CLIP_RUN = 'Jog_Fwd_Loop';
const CLIP_RUN_TURN_LEFT = 'Jog_Fwd_LeanL_Loop';
const CLIP_RUN_TURN_RIGHT = 'Jog_Fwd_LeanR_Loop';
const CLIP_RUN_BACKWARD = 'Jog_Bwd_Loop';
const CLIP_RUN_LEFT = 'Jog_Left_Loop';
const CLIP_RUN_RIGHT = 'Jog_Right_Loop';
const CLIP_PUNCHES = ['Punch_Jab', 'Punch_Cross'];
const CLIP_SWING = 'Sword_Attack';
/** 握着剑的戒备姿势。挥剑的动作从它开始、到它结束。 */
const CLIP_GUARD = 'Sword_Idle';
const CLIP_DEATHS = ['Death01', 'Death02'];
const CLIP_HITS = ['Hit_Chest', 'Hit_Head', 'Hit_Shoulder_L', 'Hit_Shoulder_R', 'Hit_Stomach'];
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
};

/** NPC 保留花白头发与身高；农夫服未就绪时沿用完整的紫色基础衣物。 */
const MERCHANT_LOOK: Look = {
  model: 'male',
  size: 1.08,
  colors: { Skin: 0xeccfb8, Shirt: 0x7a4fb0, Pants: 0x4a3a78, Boots: 0x2a1c12, Hair: 0xd8d4cc },
  fallbackColor: 0x7a4fb0,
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
  const height = (file.startsWith('mage/') || file.startsWith('combat/')) && gltf.animations.length ? 1.8 : new THREE.Box3().setFromObject(gltf.scene).max.y;
  if (!(height > 0)) throw new Error(`${file} 没有高度`);
  gltf.scene.traverse((child) => {
    const mesh = child as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh) mesh.boundingSphere = CULLING_SPHERE;
  });
  return { scene: gltf.scene, animations: gltf.animations, height };
}

/** 预下载和入场共用等级换形的资源名。 */
export function creatureModel(kind: MonsterKind, level?: number): string {
  return creatureLook(kind, level).model ?? kind;
}

/** 体型和发型独立缓存。一个发型可以在多个体型上共用几何体和贴图。 */
export class CharacterAssets {
  private readonly loader = new SceneModelLoader();
  private readonly pending = new Map<string, Promise<CharacterModel | null>>();
  private readonly ready = new Map<string, CharacterModel>();
  private readonly watchedFiles = new ModelSubscriptions<string, CharacterModel>(file => this.loadFile(file));

  loadWeaponMotions(appearance: Appearance, style: MotionStyle): Promise<CharacterModel | null> {
    if (!import.meta.env.HAS_COMBAT_PACK) return Promise.resolve(null);
    return this.loadFile(this.files(appearance).body.replace('characters-v2/', `combat/${style}/`));
  }

  /** 按玩法所需的动作 ID 加载片段。只读取绑定骨架，播放由调用方的角色状态控制。 */
  async loadHumanAction(appearance: Appearance, id: string): Promise<THREE.AnimationClip | null> {
    const { humanActions, loadHumanAction } = await import('./humanActions');
    const entry = humanActions.find(action => action.name === id);
    if (!entry) return null;
    const outfit = await this.load(appearance, true);
    return outfit ? loadHumanAction(entry, outfit.model.scene, appearance.model) : null;
  }

  loadMage(appearance: Appearance): Promise<CharacterModel | null> {
    return this.loadFile(this.files(appearance).body.replace('characters-v2/', 'mage/'));
  }

  cached(appearance: Appearance, bald = false, player = true): Outfit | null {
    const { body, hair, anchor } = this.files(appearance, player);
    const model = this.ready.get(body);
    const style = bald ? null : this.ready.get(hair);
    return model && (bald || style) ? { model, hair: style ?? null, anchor } : null;
  }

  async load(appearance: Appearance, bald = false, player = true): Promise<Outfit | null> {
    const { body, hair, anchor } = this.files(appearance, player);
    const [model, style] = await Promise.all([
      this.loadFile(body), bald ? null : this.loadFile(hair),
    ]);
    return model && (bald || style) ? { model, hair: style, anchor } : null;
  }

  watchPlayerOutfit(appearance: Appearance, show: (outfit: Outfit) => void): () => void {
    const { body, hair, anchor } = this.files(appearance, true);
    let model: CharacterModel | null = null, style: CharacterModel | null = null;
    const stopBody = this.watchFile(body, source => {
      model = source;
      if (model) show({ model, hair: style, anchor });
    });
    const stopHair = this.watchFile(hair, source => {
      style = source;
      if (model && style) show({ model, hair: style, anchor });
    });
    return () => { stopBody?.(); stopHair?.(); };
  }

  cachedEquipment(item: ItemId, model: AvatarModel, body?: Appearance['body']): WornSource | null {
    const ref = wornModelRef(item, model, body);
    if (!ref) return null;
    const source = this.ready.get(ref.file);
    return source ? { model: source, parts: ref.parts, covers: ref.covers } : null;
  }

  async loadEquipment(item: ItemId, model: AvatarModel, body?: Appearance['body']): Promise<WornSource | null> {
    const ref = wornModelRef(item, model, body);
    if (!ref) return null;
    const source = await this.loadFile(ref.file);
    return source ? { model: source, parts: ref.parts, covers: ref.covers } : null;
  }

  watchEquipment(item: ItemId, model: AvatarModel, show: (source: WornSource) => void, body?: Appearance['body']): (() => void) | undefined {
    const ref = wornModelRef(item, model, body);
    if (!ref) return;
    return this.watchFile(ref.file, source => {
      if (source) show({ model: source, parts: ref.parts, covers: ref.covers });
    });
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
    return this.ready.get(`monster_${creatureModel(kind, level)}.glb`) ?? null;
  }

  loadCreature(kind: MonsterKind, level: number): Promise<CharacterModel | null> {
    return this.loadFile(`monster_${creatureModel(kind, level)}.glb`);
  }

  watchCreature(kind: MonsterKind, level: number, show: (model: CharacterModel) => void): () => void {
    const asset = creatureModel(kind, level);
    let stopBase: (() => void) | undefined;
    const stopExact = this.watchFile(`monster_${asset}.glb`, model => {
      if (model) {
        stopBase?.();
        show(model);
      } else if (asset !== kind) {
        // 只在等级模型失败后借用同物种的基础模型；正确模型一到就撤销基础模型的订阅。
        stopBase = this.watchFile(`monster_${kind}.glb`, base => { if (base) show(base); });
      }
    });
    return () => { stopExact?.(); stopBase?.(); };
  }

  private watchFile(file: string, notify: (model: CharacterModel | null) => void): (() => void) | undefined {
    const cached = this.ready.get(file);
    if (cached) { notify(cached); return; }
    return this.watchedFiles.watch(file, notify);
  }

  private files(appearance: Appearance, player = false): { body: string; hair: string; anchor: string } {
    const { model } = appearance;
    const body = bodyAvailable(model, appearance.body) ? appearance.body : 'superhero';
    const anchors: Readonly<Record<string, string>> = AVATAR_HAIR_ANCHORS;
    const hair = Object.hasOwn(anchors, appearance.hair) ? appearance.hair : defaultAppearance(model).hair;
    return {
      body: (player ? fittedBodyFile(model, body) : undefined) ?? `characters-v2/${body === 'superhero' ? `human_${model}.glb` : `human_${model}_${body}.glb`}`,
      hair: `hair/${hair}.glb`,
      anchor: anchors[hair] ?? model,
    };
  }

  private loadFile(file: string): Promise<CharacterModel | null> {
    const existing = this.pending.get(file);
    if (existing) return existing;
    const loading = loadModel(this.loader, file).then((model) => {
      this.ready.set(file, model);
      onArmorEviction(file,this,assets => {
        assets.ready.delete(file);
        assets.pending.delete(file);
      });
      return model;
    }).catch((err: unknown) => {
      this.pending.delete(file);
      console.warn('载入人物素材失败', file, err);
      return null;
    });
    this.pending.set(file, loading);
    void loading.then(model => { if (model) this.watchedFiles.ready(file, model); });
    return loading;
  }
}

const BODY_ROUGHNESS: Readonly<Record<string, number>> = {
  Skin: 0.50, Hands: 0.50, Hair: 0.39, Eyes: 0.16, Shirt: 0.87, UpperSleeves: 0.87, LowerSleeves: 0.87, Pants: 0.91, Boots: 0.46,
};
let capsuleGeometry: THREE.CapsuleGeometry | undefined;
let noseGeometry: THREE.BoxGeometry | undefined;

const mountSources = new Map<string, Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] } | null>>();
let mountLoader: GLTFLoader | undefined;
/** 骑手相对坐骑的高度与前后位置，和岁焰瑞牛的鞍座对齐。 */
const RIDE_SEAT_Y = 0.64;
const RIDE_SEAT_Z = -0.16;

/** 坐骑模型只加载一次，各角色骑乘时克隆独立骨架；空结果不缓存，下次骑乘可重试。 */
function loadMountSource(id: MountId) {
  const url = `${import.meta.env.BASE_URL}${MOUNT_MODELS[id].replace(/^\//, '')}`;
  let loading = mountSources.get(url);
  if (!loading) {
    mountLoader ??= new GLTFLoader();
    loading = mountLoader.loadAsync(url)
      .then(gltf => ({ scene: gltf.scene, animations: gltf.animations }))
      .catch((err: unknown) => {
        console.warn('载入坐骑模型失败', url, err);
        mountSources.delete(url);
        return null;
      });
    mountSources.set(url, loading);
  }
  return loading;
}

/**
 * 一个角色在场景里的样子：模型、动画、头顶的名字和血条。
 * 自己、其他玩家和怪物都用它，区别只在外观（见 Look）。
 */
export class EntityView {
  readonly root = new THREE.Group();
  portrait: AvatarModel;
  /** 角色的身高，点选和飘字用它确定位置。 */
  height = FALLBACK_HEIGHT;
  readonly classId?: CharacterClass;
  get headY(): number { return this.root.position.y + this.height + (this.mountId ? 1.1 : 0); }
  private readonly label: WorldLabel;
  private readonly labelName: Text;
  private militaryLabel?: HTMLSpanElement;
  private titleBadge?: HTMLElement;
  private readonly mountGroup = new THREE.Group();
  private mountId: MountId | null = null;
  private mountMixer?: THREE.AnimationMixer;
  private mountIdle?: THREE.AnimationAction;
  private mountRun?: THREE.AnimationAction;
  private mountLoadToken = 0;
  private readonly baseName: string;
  private level: number;
  private speech?: SpeechBubble;
  private readonly hpFill: HTMLElement;
  private maxHp: number;
  private readonly look: Look;
  private model: THREE.Object3D | null = null;
  private contacts?: FootContacts;
  private displacedUntil = 0;

  suppressSteps(until: number): void {
    this.displacedUntil = Math.max(until, this.displacedUntil);
    this.contacts?.reset();
  }

  sampleFeet(now: number, emit: Stamp): void {
    if (!this.player || !this.model || this.dead || this.disposed || this.mountId || now < this.displacedUntil) return;
    this.contacts ??= new FootContacts(this.model, THREE.MathUtils.clamp(this.height / 1.81, .8, 1.15));
    const pose = this.combatPose?.skill;
    const gait = pose === 'jump' ? 'jump' : this.moving && !pose ? 'run' : 'still';
    this.contacts.sample(now, this.root, gait, this.worn.has('feet'), emit);
  }

  private miningSwing?: MiningSwing;
  private work?: import('@mmo/shared').WorkPose;
  private workSince = 0;
  private lastStrike = 0;
  private workSite?: {point: Contact; strike(beat:number):void};
  private pickaxe?: THREE.Object3D;
  private professionPose?: ProfessionPose;
  bowDraw?: BowDraw;
  private bowRelease?: THREE.Object3D;
  private quiver?: THREE.Object3D;
  private relicBag?: THREE.Object3D;
  setRelicBag(carrying: boolean, create: () => THREE.Object3D | undefined): void {
    if (carrying) {
      this.relicBag ??= create();
      this.attachRelicBag();
    } else {
      this.relicBag?.removeFromParent();
      this.relicBag = undefined;
    }
    // 与箭袋异步挂载时保持一致，只有实际背着物资包才需要让位。
    if (this.quiver) this.quiver.visible = !this.relicBag;
  }
  private attachRelicBag(): void {
    const bag = this.relicBag, bone = this.model?.getObjectByName('spine_02');
    const rest = this.bindPose?.getObjectByName('spine_02');
    if (!bag || !bone || !rest) return;
    rest.getWorldQuaternion(bag.quaternion).invert();
    bag.position.set(0, -.09, -.22).applyQuaternion(bag.quaternion);
    bone.add(bag);
    this.shadowDirty = true;
  }
  private mountedAppearance: Appearance | null = null;
  private disposed = false;
  private appearance: Appearance;
  private readonly player: boolean;
  private readonly remotePlayer: boolean;
  private readonly npc: boolean;
  private readonly monsterKind?: MonsterKind;
  private readonly creatureMaterials = new CreatureMaterials();
  private foreground = true;
  private simpleShadow = false;
  private playerLod?: PlayerLod;
  private distant = false;
  private shadowDirty = false;
  private readonly animationClock: CrowdAnimation;
  private pendingOutfit: Outfit | null = null;
  private pendingCreature: CharacterModel | null = null;
  /** 这个角色自己的材质，以及各自平时的自发光颜色（受击闪烁之后要恢复）。 */
  private readonly ownedMaterials: { material: THREE.MeshStandardMaterial; color: THREE.Color; emissive: THREE.Color }[] = [];
  /** 没有模型时用的胶囊体，倒地时整体放平。 */
  private fallback: THREE.Group | null = null;
  private mage = false;
  private mageDeadline = 0;
  private magePose: 'simple' | 'double' | 'bolt' | 'recover' | null = null;
  private mageStart = 0;
  private readonly motionSets = new Map<MotionStyle, WeaponMotions>();
  private combatStance = false;
  private motionRequest = 0;
  private get heldMotions(): WeaponMotions | undefined {
    const style = motionStyle(this.equipment);
    return style && this.motionSets.get(style);
  }
  private readonly mageActions = new Map<string, THREE.AnimationAction>();
  private readonly mageUpper = new Map<string, THREE.AnimationAction>();
  private mixer: THREE.AnimationMixer | null = null;
  private idle: THREE.AnimationAction | null = null;
  private idleVariants: THREE.AnimationAction[] = [];
  private idleHands?: { held: IdleHands; free: IdleHands };
  private readonly bagPreview: boolean;
  private bagIdle?: { stance: THREE.AnimationAction; breathing: THREE.AnimationAction };
  private run: THREE.AnimationAction | null = null;
  private freeRun: THREE.AnimationAction | null = null;
  private runTurnLeft: THREE.AnimationAction | null = null;
  private runTurnRight: THREE.AnimationAction | null = null;
  private runBackward: THREE.AnimationAction | null = null;
  private runLeft: THREE.AnimationAction | null = null;
  private runRight: THREE.AnimationAction | null = null;
  private readonly lowerRuns = new Map<THREE.AnimationAction, THREE.AnimationAction>();
  private runningTurn: -1 | 0 | 1 = 0;
  private runDirection: keyof typeof RUN_BEARING = 'forward';
  private bodyBatch?: ReturnType<typeof bindPlayerBody>;
  private pendingBodyLayers?: ReadonlySet<BodyLayer>;
  private stridePose: StridePose | null = null;
  private strideTarget = 0;
  private strideAngle = 0;
  /** 当前步态在正常移速下的倍率。0 表示当前没有播放跑步循环。 */
  private runRate = 0;
  private talk: THREE.AnimationAction | null = null;
  private drinkAction: THREE.AnimationAction | null = null;
  private castAction: THREE.AnimationAction | null = null;
  private hitActions: THREE.AnimationAction[] = [];
  private transient: THREE.AnimationAction | null = null;
  /** 出拳的几个动作轮流用。 */
  private punches: THREE.AnimationAction[] = [];
  private punchesUpper: (THREE.AnimationAction | null)[] = [];
  /** 挥剑只有一个动作，这里放的是它的两份，轮流播放，这样连续挥剑时前一下能渐变到后一下。 */
  private swings: THREE.AnimationAction[] = [];
  private swingsUpper: (THREE.AnimationAction | null)[] = [];
  private combatPose?: { skill: CombatPose; until: number; duration: number; landing?: JumpLanding };
  private motionPrediction: 'jump' | 'dodge' | null = null;
  private combatActions = new Map<string, THREE.AnimationAction>();
  private guard: THREE.AnimationAction | null = null;
  private pistolIdle: THREE.AnimationAction | null = null;
  private pistolShots: THREE.AnimationAction[] = [];
  private pistolShotsUpper: (THREE.AnimationAction | null)[] = [];
  private pistolAims: (THREE.AnimationAction | null)[] = [];
  private pistolAim = 1;
  private pistolReload: THREE.AnimationAction | null = null;
  private pistolReloadUpper: THREE.AnimationAction | null = null;
  private reloadDeadline: number | null = null;
  /** 还要保持戒备姿势多久。只在拿着武器时有意义。 */
  private guardLeft = 0;
  private punchCount = 0;
  /** 正在播放（或者最近一次播放）的攻击动作，出拳或者挥剑。 */
  private punch: THREE.AnimationAction | null = null;
  private punchUpper: THREE.AnimationAction | null = null;
  /** 右手上挂武器的节点。没有模型、用胶囊体代替时没有。 */
  private weaponSocket: THREE.Object3D | null = null;
  private pistolSocket: THREE.Object3D | null = null;
  private shieldSocket: THREE.Object3D | null = null;
  private shieldPose: ShieldGripPose | null = null;
  private hairAnchor: THREE.Object3D | null = null;
  private hair: { source: CharacterModel; object: THREE.Object3D; materials: readonly THREE.MeshStandardMaterial[] } | null = null;
  private equipment: Equipment = {};
  private get weapon(): ItemId | null { return this.equipment.mainHand ?? null; }
  private get reloadMs(): number { return this.weapon ? ITEMS[this.weapon].weapon?.reloadMs ?? PISTOL_RELOAD_MS : PISTOL_RELOAD_MS; }
  private bindPose: THREE.Object3D | null = null;
  private readonly worn = new Map<EquipSlot, WornLayer>();
  private npcOutfit: WornLayer | null = null;
  private outfitDirty = false;
  private restoreOutfit?: () => void;
  private readonly equipmentRequests: Partial<Record<EquipSlot, number>> = {};
  private readonly stopEquipmentLoads: Partial<Record<EquipSlot, (() => void) | undefined>> = {};
  private readonly pendingEquipment = new Map<EquipSlot, () => void>();
  private weaponObject: THREE.Object3D | null = null;
  private drinkBottle: THREE.Object3D | null = null;
  private enchantEffect?: WeaponEnchantEffect;
  private setGlow: SetGlow | null = null;
  private reducedDetail = false;
  private trail: WeaponTrail | null = null;
  private death: THREE.AnimationAction | null = null;
  private deathStartedAt?: number;
  private current: THREE.AnimationAction | null = null;
  private overlay: THREE.AnimationAction | null = null;
  private moving = false;
  private resting = false;
  private sittingDown = false;
  private restEnter: THREE.AnimationAction | null = null;
  private restLoop: THREE.AnimationAction | null = null;
  private restExit: THREE.AnimationAction | null = null;
  private interactAction: THREE.AnimationAction | null = null;
  private openChestAction: THREE.AnimationAction | null = null;

  private walk: THREE.AnimationAction | null = null;
  private walking = false;
  private motionDistance = 0;
  private motionRatio = 1;
  private dead = false;
  private punching = false;
  private contactTime?: number;
  get meleeContactTime(): number | undefined { return this.contactTime; }
  get deathContactTime(): number {
    const name = this.death?.getClip().name;
    return name === 'Death01' || name === 'Death02' ? cues.foley.falls.impactSeconds[name] : 0;
  }
  private flashLeft = 0;
  private talkLeft = 0;
  private idleElapsed = 0;
  private idleCount = 0;
  private loadRevision = 0;
  private stopModelLoad?: () => void;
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
    deferCreature = false,
  ) {
    const isMonster = info.kind === 'monster';
    const isNpc = info.kind === 'npc';
    this.player = info.kind === 'player';
    this.classId = info.classId;
    this.mage = info.kind === 'player' && info.classId === 'mage';
    this.remotePlayer = this.player && !isSelf;
    this.npc = isNpc;
    const look = isMonster ? MONSTER_LOOK : isNpc ? MERCHANT_LOOK : playerLook(info.name, info.appearance);
    this.look = look;
    this.animationSeed = info.id;
    this.bagPreview = !!info.bagPreview;
    this.animationClock = new CrowdAnimation(info.id);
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
    this.label = new WorldLabel(element);
    // 标签大小按屏幕像素计算，从底边向上排，拉远镜头时血条才不会盖住头部。
    this.label.center.set(0.5, 1);
    // 投影用这一帧的镜头和角色矩阵，气泡贴近屏幕边缘时仍能指回角色。
    this.label.onBeforeRender = (_renderer, _scene, camera) => {
      if (this.speech?.active) this.speech.align(projectedSpeaker.setFromMatrixPosition(this.label.matrixWorld).project(camera).x);
    };
    this.root.add(this.label);
    this.mountGroup.visible = false;
    this.root.add(this.mountGroup);
    this.setHp(info.hp);

    this.appearance = info.appearance ?? defaultAppearance(look.model);
    if (this.remotePlayer) this.setForeground(false);
    this.refreshModel(deferCreature);
  }

  get inForeground(): boolean { return this.foreground; }

  /** 当前帧挂载和姿势都已确定。坐下、倒地时沿用实际轮廓，不能投出站立的影子。 */
  updateShadow(shadows: CrowdShadows): void {
    const simple = this.remotePlayer && this.reducedDetail && !this.foreground &&
      !!this.model?.visible && !this.dead && !this.resting;
    if (simple !== this.simpleShadow || (simple && this.shadowDirty)) setSimpleShadow(this.root, simple);
    this.simpleShadow = simple;
    this.shadowDirty = false;
    if (simple) shadows.add(this.root, this.height);
    else if (this.distant) {
      this.distant = false;
      this.playerLod?.setReduced(false);
    }
  }

  /** 地形更新后才有本帧的相机逆矩阵。以画布实际像素估计身高，不随 HUD 缩放改变。 */
  updatePlayerLod(view: THREE.Matrix4, projectionScale: number, localX: number, localZ: number): void {
    if (!this.simpleShadow || !this.model) return;
    const { x, y, z } = this.root.position, m = view.elements;
    const depth = -(m[2] * x + m[6] * (y + this.height / 2) + m[10] * z + m[14]);
    this.distant = distantPlayer(this.distant, (x - localX) ** 2 + (z - localZ) ** 2, this.height * projectionScale / depth);
    if (this.distant && !this.playerLod) {
      const meshes: THREE.SkinnedMesh[] = [];
      this.model.traverse(node => {
        if (!(node instanceof THREE.SkinnedMesh) || !node.layers.isEnabled(0) || !node.visible ||
          Array.isArray(node.material) || !node.material.visible) return;
        const { name, userData } = node.material;
        if ((name === 'Skin' && userData.entitySkin) || userData.entityOutfit) meshes.push(node);
      });
      this.playerLod = new PlayerLod(meshes);
    }
    this.playerLod?.setReduced(this.distant);
  }

  private clearPlayerLod(): void {
    this.playerLod?.setReduced(false);
    this.playerLod = undefined;
    this.distant = false;
  }

  get alive(): boolean { return !this.dead; }

  /** 当前跑步循环的单步时长，供本人的脚步声使用。 */
  get stepSeconds(): number | undefined {
    if (this.runRate && this.current) return this.current.getClip().duration / (2 * this.current.timeScale);
  }

  get characterAppearance(): Appearance { return { ...this.appearance }; }

  setReducedDetail(reduced: boolean): void {
    this.reducedDetail = reduced;
    this.enchantEffect?.setReduced(reduced || !this.foreground);
    this.creatureMaterials.setReducedDetail(reduced);
    this.setGlow?.setReduced(reduced);
  }

  setForeground(foreground: boolean): void {
    if (this.foreground === foreground) return;
    this.foreground = foreground;
    this.label.element.classList.toggle('crowd-background', !foreground);
    this.label.visible = foreground || !!this.speech?.active;
    this.enchantEffect?.setReduced(this.reducedDetail || !foreground);
    this.setGlow?.setForeground(foreground);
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
    if (shapeChanged) this.refreshModel();
  }

  private refreshModel(deferCreature = false): void {
    const revision = ++this.loadRevision;
    this.stopModelLoad?.();
    this.stopModelLoad = undefined;
    if (this.monsterKind) {
      this.pendingCreature = null;
      const ready = (model: CharacterModel) => {
        if (revision !== this.loadRevision || this.disposed) return;
        if (deferCreature && !this.model) this.pendingCreature = model;
        else this.installCreature(model);
      };
      const cached = this.assets.cachedCreature(this.monsterKind, this.level);
      if (cached) ready(cached);
      else {
        this.installCreature(null);
        this.stopModelLoad = this.assets.watchCreature(this.monsterKind, this.level, ready);
      }
      return;
    }
    const cached = this.assets.cached(this.appearance, this.look.bald, this.player);
    if (this.player) {
      this.pendingOutfit = null;
      const ready = (outfit: Outfit) => {
        if (revision !== this.loadRevision || this.disposed) return;
        this.pendingOutfit = outfit;
        if (!this.remotePlayer) this.installPendingOutfit();
      };
      if (cached) ready(cached);
      else {
        if (!this.remotePlayer && !this.model && !this.fallback) this.installOutfit(null);
        this.stopModelLoad = this.assets.watchPlayerOutfit(this.appearance, outfit => {
          // 首次进场先画身体，换造型时则让现有身体和装备留到新发型就绪。
          if (outfit.hair || !this.model) ready(outfit);
        });
      }
      return;
    }
    this.installOutfit(cached);
    if (!cached) {
      void this.assets.load(this.appearance, this.look.bald, false).then((outfit) => {
        if (outfit && revision === this.loadRevision && !this.disposed && !this.model) this.installOutfit(outfit);
      });
    }
  }

  /** 身体就绪即可显示；同一身体只替换已下载的新发型，沿用骨架、装备和动作。 */
  installPendingOutfit(): boolean {
    if (!this.pendingOutfit) return false;
    const outfit = this.pendingOutfit;
    this.pendingOutfit = null;
    if (this.bindPose === outfit.model.scene && this.mountedAppearance?.model === this.appearance.model &&
      this.mountedAppearance.body === this.appearance.body) {
      return this.installHair(outfit);
    }
    this.installOutfit(outfit);
    return true;
  }

  get creaturePending(): boolean { return this.pendingCreature !== null; }

  installPendingCreature(): void {
    const source = this.pendingCreature;
    if (!source) return;
    this.pendingCreature = null;
    this.installCreature(source);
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
      this.reflections?.surfaces.programs?.prepareShadow(mesh);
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
    const programs = this.reflections?.surfaces.programs;
    if (programs) {
      if (!look.tone) queueCreatureTone(programs, model, creatureLook(this.monsterKind!, Infinity));
      this.creatureMaterials.queuePrograms(programs, `monster-${this.monsterKind}-${+!!look.tone}`, model);
    }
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

  private applyBodyMaterials(object: THREE.Object3D, skinMap: THREE.Texture | null): THREE.MeshStandardMaterial[] {
    // 每个角色用自己的一份材质，这样换色和受击闪烁互不影响；贴图仍然是共用的。
    const copies = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    object.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      let copy = copies.get(mesh.material);
      if (!copy) {
        copy = (mesh.material as THREE.MeshStandardMaterial).clone();
        // 身体自带的眉毛与可换发型共用材质名，开脸头饰只收起外层发型。
        if (copy.name === 'Hair' && mesh.name === 'Eyebrows') copy.userData.avatarBrow = true;
        const bareSkin = this.player && (copy.name === 'Skin' || (BASE_BODY_LAYERS as readonly string[]).includes(copy.name));
        if (bareSkin) {
          copy.map = skinMap;
          copy.userData.entitySkin = true;
        }
        copy.roughness = BODY_ROUGHNESS[bareSkin ? 'Skin' : copy.name] ?? copy.roughness;
        copy.metalness = 0;
        this.reflections?.light(copy);
        const tint = bareSkin || copy.name === 'Hands' ? 'Skin' : copy.name === 'UpperSleeves' || copy.name === 'LowerSleeves' ? 'Shirt' : copy.name;
        const color = this.look.colors[tint as TintSlot];
        if (color !== undefined) copy.color.setHex(color);
        if (this.look.plainSkin && (copy.name === 'Skin' || copy.name === 'Hands')) copy.map = null;
        if (bareSkin || (this.npc && copy.name === 'Skin'))
          this.reflections?.surfaces.skin(copy, this.appearance, mesh.geometry);
        if (this.look.eyeGlow !== undefined && copy.name === 'Eyes') copy.emissive.setHex(this.look.eyeGlow);
        if (mesh instanceof THREE.SkinnedMesh) optimizeCharacterShader(copy);
        copies.set(mesh.material, copy);
        this.ownedMaterials.push({ material: copy, color: copy.color.clone(), emissive: copy.emissive.clone() });
      }
      mesh.material = copy;
    });
    return [...copies.values()];
  }

  private installHair(outfit: Outfit): boolean {
    const source = outfit.hair;
    if (!source || this.hair?.source === source) return false;
    const anchor = this.model?.getObjectByName(`Hair_${outfit.anchor}`);
    if (!anchor) return false;
    const object = source.scene.clone(true);
    const materials = this.applyBodyMaterials(object, null);
    if (this.hair) {
      this.hair.object.removeFromParent();
      for (const material of this.hair.materials) this.releaseMaterial(material);
    }
    this.hair = { source, object, materials };
    this.hairAnchor = anchor;
    anchor.add(object);
    this.shadowDirty = true;
    anchor.visible = this.canShowHair();
    return true;
  }

  private installOutfit(outfit: Outfit | null): void {
    this.clearOutfit();
    const { look } = this;
    const source = outfit?.model;
    this.height = (source?.height ?? FALLBACK_HEIGHT) * look.size;
    if (outfit && source) {
      const model = cloneSkinned(source.scene);
      model.scale.setScalar(look.size);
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
      this.applyBodyMaterials(model, skinMap);
      // 主场景本人也会在跑动时收到迟到的服装。头像和造型预览没有地图贴图上传器。
      if (this.player) this.bodyBatch = bindPlayerBody(model, this.remotePlayer, !!this.reflections?.surfaces.uploader);
      this.root.add(model);
      this.model = model;
      this.shadowDirty = true;
      this.applyMountPose();
      this.mountedAppearance = this.appearance;
      this.installHair(outfit);
      this.weaponSocket = model.getObjectByName(WEAPON_NODE) ?? null;
      this.pistolSocket = model.getObjectByName('Pistol_R') ?? null;
      this.shieldSocket = model.getObjectByName('Shield_L') ?? null;
      this.shieldPose = ShieldGripPose.fromModel(model);
      if (this.player) {
        this.professionPose = new ProfessionPose(model);
        if (this.work) this.miningSwing = new MiningSwing(model);
        if (this.bowDraw) this.professionPose.start(this.bowDraw.skill);
      }
      if (this.player) this.stridePose = StridePose.fromModel(model);
      this.bindPose = source.scene;
      this.attachRelicBag();
      this.refreshBaseLayers(true);
      // 身体合批先确认原始投影条件，再给实际参与绘制的网格配置深度材质。
      const programs = this.reflections?.surfaces.programs;
      if (programs) model.traverse(child => programs.prepareShadow(child));
      if (this.npc) this.attachNpcOutfit();
      for (const slot of EQUIP_SLOTS) if (this.equipment[slot]) this.attachItem(slot);

      const mixer = new THREE.AnimationMixer(model);
      this.mixer = mixer;
      this.loadHeldMotions();
      const clip = (name: string): THREE.AnimationAction | null => {
        const found = THREE.AnimationClip.findByName(source.animations, name);
        return found ? mixer.clipAction(found) : null;
      };
      // 连击需要独立的播放游标；动作轨道只读，同屏人物可以共用原始关键帧。
      const alternateAction = (action: THREE.AnimationClip) =>
        mixer.clipAction(new THREE.AnimationClip(action.name, action.duration, action.tracks, action.blendMode));
      const split = splitMotionClips(source);
      const upperClip = (name: string) => {
        const found = split.upper.get(name);
        return found ? mixer.clipAction(found) : null;
      };
      this.idle = clip(CLIP_IDLE);
      const layers = this.bagPreview && fittedBodyFile(this.appearance.model, this.appearance.body) && bagIdleClips(source);
      if (layers) {
        this.bagIdle = { stance: mixer.clipAction(layers.stance), breathing: mixer.clipAction(layers.breathing) };
        this.idleVariants = Array.from(layers.gestures.values(), gesture => mixer.clipAction(gesture));
      } else {
        this.idleVariants = CLIP_IDLE_VARIANTS.map(clip).filter((action) => action !== null);
      }
      const breathing = this.bagIdle?.breathing ?? this.idle;
      const loose = this.player && breathing && freeHandIdle(breathing.getClip(), source.scene);
      if (breathing && loose && loose !== breathing.getClip()) {
        const free = (action: THREE.AnimationAction) => mixer.clipAction(freeHandIdle(action.getClip(), source.scene));
        this.idleHands = {
          held: { breathing, gestures: this.idleVariants },
          free: { breathing: mixer.clipAction(loose), gestures: this.idleVariants.map(free) },
        };
        this.selectIdleHands();
      }
      this.run = clip(CLIP_RUN);
      this.freeRun = clip('Jog_Free_Loop');
      this.runTurnLeft = clip(CLIP_RUN_TURN_LEFT);
      this.runTurnRight = clip(CLIP_RUN_TURN_RIGHT);
      this.runBackward = clip(CLIP_RUN_BACKWARD);
      this.runLeft = clip(CLIP_RUN_LEFT);
      this.runRight = clip(CLIP_RUN_RIGHT);
      for (const run of [this.run, this.freeRun, this.runTurnLeft, this.runTurnRight, this.runBackward, this.runLeft, this.runRight]) {
        if (!run) continue;
        const lower = split.lower.get(run.getClip().name);
        if (lower) {
          const action = mixer.clipAction(lower);
          this.lowerRuns.set(run, action);
        }
      }
      this.talk = clip(CLIP_TALK);
      this.drinkAction = clip(CLIP_DRINK);
      this.restEnter = clip('GroundSit_Enter');
      this.restLoop = clip('GroundSit_Idle_Loop');
      this.restExit = clip('GroundSit_Exit');
      this.interactAction = clip('Interact');
      this.openChestAction = clip('Chest_Open');
      this.mageActions.clear(); this.mageUpper.clear();
      this.combatActions.clear();
      for (const name of COMBAT_ANIMATIONS) {
        const action = clip(name);
        if (!action) continue;
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        this.combatActions.set(name, action);
      }
      for (const action of [this.restEnter, this.restExit, this.interactAction, this.openChestAction]) {
        action?.setLoop(THREE.LoopOnce, 1);
        if (action) action.clampWhenFinished = true;
      }

      this.hitActions = CLIP_HITS.map(clip).filter((action) => action !== null);
      this.punches = CLIP_PUNCHES.map(clip).filter((action) => action !== null);
      this.punchesUpper = CLIP_PUNCHES.map(upperClip);
      const swing = THREE.AnimationClip.findByName(source.animations, CLIP_SWING);
      if (swing) {
        this.swings = [mixer.clipAction(swing), alternateAction(swing)];
        for (const action of this.swings) action.setEffectiveTimeScale(SWING_RATE);
        const upper = split.upper.get(CLIP_SWING);
        if (upper) {
          this.swingsUpper = [mixer.clipAction(upper), alternateAction(upper)];
          for (const action of this.swingsUpper) action?.setEffectiveTimeScale(SWING_RATE);
        }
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
      if (shot) {
        this.pistolShots = [mixer.clipAction(shot), alternateAction(shot)];
        const upper = split.upper.get('Pistol_Shoot');
        if (upper) this.pistolShotsUpper = [mixer.clipAction(upper), alternateAction(upper)];
      }
      if (this.mage) void this.assets.loadMage(this.appearance).then(addon => {
        if (!addon || this.disposed || this.model !== model || this.mixer !== mixer) return;
        const upper = splitMotionClips(addon).upper;
        for (const animation of this.fitExternalClips(addon)) {
          this.mageActions.set(animation.name, mixer.clipAction(animation));
          const part = upper.get(animation.name); if (part) this.mageUpper.set(animation.name, mixer.clipAction(part));
        }
        this.refreshAction();
      });
      this.pistolReload = clip('Pistol_Reload');
      this.pistolReloadUpper = upperClip('Pistol_Reload');
      if (this.pistolReload) {
        this.pistolReload.setLoop(THREE.LoopOnce, 1);
        this.pistolReload.clampWhenFinished = true;
        this.pistolReload.setEffectiveTimeScale(this.pistolReload.getClip().duration / (this.reloadMs / 1000));
      }
      if (this.pistolReloadUpper) {
        this.pistolReloadUpper.setLoop(THREE.LoopOnce, 1);
        this.pistolReloadUpper.clampWhenFinished = true;
        this.pistolReloadUpper.setEffectiveTimeScale(this.pistolReloadUpper.getClip().duration / (this.reloadMs / 1000));
      }
      const deaths = CLIP_DEATHS.map(clip).filter((action) => action !== null);
      this.death = deaths.length ? deaths[Math.abs(this.animationSeed) % deaths.length] : null;
      for (const once of [
        ...this.punches, ...this.punchesUpper, ...this.swings, ...this.swingsUpper,
        ...this.pistolShots, ...this.pistolShotsUpper, ...this.hitActions, this.drinkAction, this.death,
        ...(this.idleHands ? [...this.idleHands.held.gestures, ...this.idleHands.free.gestures] : this.idleVariants),
      ]) {
        if (!once) continue;
        once.setLoop(THREE.LoopOnce, 1);
        // finished 回调会启动淡出；若结束时直接禁用动作，过渡期间会露出双臂展开的绑定姿势。
        once.clampWhenFinished = true;
      }
      mixer.addEventListener('finished', (ev) => {
        if (this.resting && ev.action === this.current && this.restTransition(ev.action) === 'enter') {
          this.sittingDown = false;
          this.refreshAction();
        }

        if ((ev.action === this.punch || ev.action === this.punchUpper) &&
            ev.action === (this.overlay ?? this.current)) {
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

  get footAudioReady(): boolean { return this.contacts?.available ?? false; }

  get weaponKind(): WeaponKind | undefined {
    return this.weapon ? ITEMS[this.weapon].weapon?.kind : undefined;
  }

  /** 直接放到某个位置，不改变朝向。 */
  place(x: number, z: number): void {
    this.interruptBow();
    this.contacts?.reset();
    this.displacedUntil = 0;
    this.motionDistance = 0; this.motionRatio = 1; this.walking = false;
    this.root.position.set(x, 0, z);
    this.motionPrediction = null;
    if (this.combatPose?.skill === 'jump' || this.combatPose?.skill === 'dodge') {
      this.combatPose = undefined;
      this.refreshAction();
    }
  }

  /** 更新位置、移动方向和战斗朝向。锁定敌人时跑步方向与面朝方向可以不同。 */
  setPose(x: number, z: number, moving: boolean, facing?: number, combatFacing?: number, correcting = false, travel?: Point): void {
    const dx = travel?.x ?? x - this.root.position.x;
    const dz = travel?.z ?? z - this.root.position.z;
    const travelling = moving && !correcting;
    if (this.monsterKind || (this.player && travelling)) this.motionDistance += Math.hypot(dx, dz);
    const jumping = this.combatPose?.skill === 'jump';
    if (this.work && !moving) {
      const point = this.workSite?.point ?? this.work;
      this.targetYaw = Math.atan2(point.x-x,point.z-z);
    }
    else if (combatFacing !== undefined && !jumping) this.targetYaw = combatFacing;
    else if (facing !== undefined) this.targetYaw = facing;
    // 停步后的快照对齐只修正坐标。几毫米的反向补差也会算出 180° 的转身。
    else if ((travelling || !this.player) && dx * dx + dz * dz > 1e-6) this.targetYaw = Math.atan2(dx, dz);
    let direction = this.runDirection;
    if (!moving || combatFacing === undefined) {
      direction = 'forward';
      this.strideTarget = 0;
    } else if (travelling && dx * dx + dz * dz > 1e-6) {
      const angle = Math.atan2(Math.sin(Math.atan2(dx, dz) - combatFacing), Math.cos(Math.atan2(dx, dz) - combatFacing));
      // 斜跑时敌人的小幅移动不应让侧跑与前后跑在 45° 分界处反复切换。
      if (!this.moving || Math.cos(angle - RUN_BEARING[direction]) < RUN_DIRECTION_COS) {
        direction = Math.abs(angle) > Math.PI * .75 ? 'backward' : angle > Math.PI * .25 ? 'left' :
          angle < -Math.PI * .25 ? 'right' : 'forward';
      }
      // 基础片段负责步频与抬腿，剩余的夹角仅作用于下身。跨过 ±π 时走短弧。
      const offset = angle - RUN_BEARING[direction];
      this.strideTarget = Math.atan2(Math.sin(offset), Math.cos(offset));
    }
    // 位置快照只描述地面路线；腾空高度由服务端动作时间决定。
    this.root.position.x = x;
    this.root.position.z = z;
    const diff = Math.atan2(Math.sin(this.targetYaw - this.yaw), Math.cos(this.targetYaw - this.yaw));
    // 急转头时仍保持跑动，由身体朝向平滑跟上；小幅转弯用素材里的侧倾动作。
    const turn: -1 | 0 | 1 = this.player && moving && combatFacing === undefined && Math.abs(diff) >= 0.16 && Math.abs(diff) <= 1.6
      ? diff > 0 ? 1 : -1 : 0;
    if (moving === this.moving && turn === this.runningTurn && direction === this.runDirection) return;
    this.runningTurn = turn;
    this.runDirection = direction;
    this.moving = moving;
    // 起步中断休息和交谈，挥击与装填由上身骨骼继续播放。
    if (moving) {
      this.resting = this.sittingDown = false;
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
    updateMeterFill(this.hpFill, this.maxHp > 0 ? Math.round(hp / this.maxHp * 100) / 100 : 0);
  }

  setMaxHp(maxHp: number, hp: number): void {
    this.maxHp = maxHp;
    this.setHp(hp);
  }

  get characterLevel(): number { return this.level; }

  setMilitary(badge?: MilitaryBadge): void {
    this.militaryLabel?.remove();
    this.militaryLabel = badge && rankLabel(badge);
    if (this.militaryLabel) this.labelName.before(this.militaryLabel);
  }

  /** 头顶称号：元旦限定的金色书法字用图片，河谷铭者等文字称号用徽章。 */
  setTitle(title?: TitleId | null): void {
    this.titleBadge?.remove();
    this.titleBadge = undefined;
    if (!title || !this.player) return;
    const badge = document.createElement('span');
    badge.className = `name-title-badge name-title-${title}`;
    badge.title = TITLE_NAMES[title];
    if (title === 'newyear') {
      const img = document.createElement('img');
      img.src = `${import.meta.env.BASE_URL}ui/newyear-title.png`;
      img.alt = TITLE_NAMES[title];
      img.draggable = false;
      badge.append(img);
    } else {
      badge.textContent = TITLE_NAMES[title];
    }
    this.labelName.before(badge);
    this.titleBadge = badge;
  }

  /** 上下坐骑：加载瑞牛模型并让角色抬到鞍座；下马恢复模型位置。 */
  setMount(mount?: MountId | null): void {
    const next = mount ?? null;
    if (next === this.mountId) {
      this.mountGroup.visible = !!next;
      if (next) this.applyMountPose();
      return;
    }
    this.mountId = next;
    const token = ++this.mountLoadToken;
    this.mountMixer?.stopAllAction();
    this.mountMixer = undefined;
    this.mountIdle = undefined;
    this.mountRun = undefined;
    this.mountGroup.clear();
    this.mountGroup.position.y = 0;
    this.mountGroup.visible = !!next;
    this.applyMountPose();
    if (!next) return;
    void loadMountSource(next).then(source => {
      if (token !== this.mountLoadToken || this.disposed || !this.mountId || !source) return;
      const instance = cloneSkinned(source.scene);
      instance.traverse(obj => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
      });
      this.mountGroup.add(instance);
      const mixer = new THREE.AnimationMixer(instance);
      this.mountMixer = mixer;
      const clips = source.animations;
      const pick = (names: string[]) => clips.find(clip => names.some(name => clip.name.toLowerCase().includes(name)));
      const idle = pick(['idle']) ?? clips[0];
      const run = pick(['gallop', 'move', 'run', 'walk']) ?? idle;
      if (idle) { this.mountIdle = mixer.clipAction(idle); this.mountIdle.play(); }
      if (run && run !== idle) {
        this.mountRun = mixer.clipAction(run);
        this.mountRun.setEffectiveWeight(0);
        this.mountRun.play();
      }
    });
  }

  private applyMountPose(bob = 0, lean = 0): void {
    if (!this.model) return;
    if (this.mountId) {
      this.model.position.set(0, RIDE_SEAT_Y + bob, RIDE_SEAT_Z);
      this.model.rotation.x = lean;
    } else {
      this.model.position.set(0, 0, 0);
      this.model.rotation.x = 0;
    }
    this.shadowDirty = true;
  }

  /** 骑乘待机与奔跑：驱动坐骑的待机/奔跑混合，并让骑手随鞍座轻微起伏和前倾。 */
  private updateMountGait(dt: number): void {
    if (!this.mountMixer) return;
    this.mountMixer.update(dt);
    let weight = 0;
    if (this.mountRun && this.mountIdle) {
      const targetRun = this.moving && !this.dead ? 1 : 0;
      const current = this.mountRun.getEffectiveWeight();
      weight = current + (targetRun - current) * Math.min(1, dt * 8);
      this.mountRun.setEffectiveWeight(weight);
      this.mountIdle.setEffectiveWeight(1 - weight);
    }
    if (!this.mountId || !this.model) return;
    const phase = (action: THREE.AnimationAction | undefined): number => {
      if (!action) return 0;
      const duration = action.getClip().duration || 1;
      return action.time / duration * Math.PI * 2;
    };
    const idlePhase = phase(this.mountIdle);
    const gallopPhase = phase(this.mountRun);
    const idleBob = 0.008 * (0.5 - 0.5 * Math.cos(idlePhase));
    const gallopBob = 0.052 * (0.5 - 0.5 * Math.cos(gallopPhase));
    const bob = idleBob * (1 - weight) + gallopBob * weight;
    const lean = weight * (0.05 + 0.018 * Math.sin(gallopPhase));
    this.mountGroup.position.y = bob;
    this.applyMountPose(bob, lean);
  }

  /** 骑乘时弯腿坐在鞍上：动画更新后覆盖大腿、小腿、脚与放松时的上身，避免把站姿或跑步留在鞍面。 */
  private applyRidePose(): void {
    if (!this.model || !this.mountId || !this.player || this.dead || !this.mixer) return;
    const model = this.model;
    const modelQ = model.getWorldQuaternion(new THREE.Quaternion());
    const lateral = new THREE.Vector3(1, 0, 0).applyQuaternion(modelQ);
    const rollAxis = new THREE.Vector3(0, 0, 1).applyQuaternion(modelQ);
    const rotate = (name: string, swing: number, spread: number): void => {
      const bone = model.getObjectByName(name);
      if (!bone?.parent) return;
      const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
      const boneQ = bone.getWorldQuaternion(new THREE.Quaternion());
      const delta = new THREE.Quaternion().setFromAxisAngle(lateral, swing)
        .multiply(new THREE.Quaternion().setFromAxisAngle(rollAxis, spread));
      bone.quaternion.copy(parentQ.invert().multiply(delta.multiply(boneQ)));
    };
    rotate('thigh_l', -1.1, 0.2);
    rotate('thigh_r', -1.1, -0.2);
    rotate('calf_l', 1.58, 0);
    rotate('calf_r', 1.58, 0);
    rotate('foot_l', 0.26, 0);
    rotate('foot_r', 0.26, 0);
    const calm = !this.punching && !this.combatPose && !this.magePose && this.reloadDeadline === null &&
      !this.drinkBottle?.visible && !this.bowDraw && this.talkLeft === 0;
    if (calm) {
      // 双手自然垂在鞍桥前，躯干微微前倾，看起来是“骑”而不是站在鞍上。
      rotate('spine_01', 0.06, 0);
      rotate('spine_02', 0.035, 0);
      rotate('upperarm_l', -0.46, 0.12);
      rotate('upperarm_r', -0.46, -0.12);
      rotate('lowerarm_l', -0.55, 0);
      rotate('lowerarm_r', -0.55, 0);
    }
  }

  setLevel(level: number): void {
    if (level === this.level) return;
    this.level = level;
    this.labelName.data = this.displayName();
    if (this.monsterKind) this.refreshModel();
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
    this.deathStartedAt = dead && this.remotePlayer && !instant ? performance.now() : undefined;
    this.contacts?.reset();
    if (dead) {
      this.interruptBow();
      this.combatStance = false;
      this.magePose = null;
      this.reloadDeadline = null;
      this.combatPose = undefined;
      this.motionPrediction = null;
    }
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

  // 只在加载人物和换手持物时选择动作。空手、持械两套轨道共用原站姿，换手不重启背包腿部循环。
  private selectIdleHands(): void {
    if (!this.idleHands) return;
    const hands = this.equipment.mainHand || this.equipment.offHand ? this.idleHands.held : this.idleHands.free;
    const gesture = this.transient ? this.idleVariants.indexOf(this.transient) : -1;
    if (gesture >= 0) this.transient = hands.gestures[gesture] ?? null;
    if (this.bagIdle) this.bagIdle.breathing = hands.breathing;
    else this.idle = hands.breathing;
    this.idleVariants = hands.gestures;
  }

  /** 比较服务器确认的装备或面板试穿的副本，只重挂发生变化的部位。 */
  setEquipment(gear: Equipment): void {
    const before = this.equipment;
    this.equipment = { ...gear };
    const switchHands = this.idleHands && !!(before.mainHand || before.offHand) !== !!(gear.mainHand || gear.offHand);
    if (switchHands) this.selectIdleHands();
    const change = before.mainHand !== gear.mainHand || motionStyle(before) !== motionStyle(gear);
    if (change) this.interruptBow();
    for (const slot of EQUIP_SLOTS) if (before[slot] !== gear[slot] || (slot === 'mainHand' && change)) this.attachItem(slot);
    this.refreshSetGlow();
    if (switchHands && !change) this.refreshAction();
    if (change) {
      this.loadHeldMotions();
      this.magePose = null;
      this.trail?.clear();
      this.punching = false;
      this.guardLeft = 0;
      this.reloadDeadline = null;
      this.refreshAction();
    }
  }

  /** 装备变化或防具异步挂载完成后重建套装光环；没有 2 件套时不创建任何对象。 */
  private refreshSetGlow(): void {
    this.setGlow?.dispose();
    this.setGlow = null;
    if (!bestSetGlow(this.equipment)) return;
    this.setGlow = new SetGlow(this.root, this.equipment, this.root);
    this.setGlow.setReduced(this.reducedDetail);
    this.setGlow.setForeground(this.foreground);
  }

  get equipmentCount(): number { return Object.keys(this.equipment).length; }

  /** 资源回调只登记待挂载部位，所有远端角色共用 Game 分配的每帧额度。 */
  installPendingEquipment(limit: number): number {
    let mounted = 0;
    for (const [slot, install] of this.pendingEquipment) {
      if (mounted >= limit) break;
      this.pendingEquipment.delete(slot);
      install();
      mounted++;
    }
    if (mounted) this.shadowDirty = true;
    return mounted;
  }

  private attachItem(slot: EquipSlot): void {
    this.stopEquipmentLoads[slot]?.();
    delete this.stopEquipmentLoads[slot];
    this.pendingEquipment.delete(slot);
    const request = this.equipmentRequests[slot] = (this.equipmentRequests[slot] ?? 0) + 1;
    this.removeWorn(slot);
    if (slot === 'mainHand') {
      this.quiver?.removeFromParent();
      this.quiver = undefined;
      this.enchantEffect?.dispose();
      this.enchantEffect = undefined;
      this.weaponObject?.removeFromParent();
      this.weaponObject = null;
      this.bowRelease = undefined;
    }
    const item = this.equipment[slot], body = this.model, appearance = this.mountedAppearance;
    if (!item || !body || !appearance) return;

    const ready = (install: () => void) => {
      // 发型变化可以继续用当前身体的请求；换骨架、换回同一件物品或离场则必须作废。
      if (this.disposed || this.model !== body || this.equipmentRequests[slot] !== request || this.equipment[slot] !== item) return;
      delete this.stopEquipmentLoads[slot];
      if (this.remotePlayer) this.pendingEquipment.set(slot, install);
      else install();
    };
    if (ITEMS[item].material && slot !== 'mainHand' && slot !== 'offHand') {
      this.stopEquipmentLoads[slot] = this.assets.watchEquipment(item, appearance.model, source =>
        ready(() => this.attachSkinnedEquipment(slot, item, source)), appearance.body);
      return;
    }
    const bodyScales: Readonly<Record<string, number>> = AVATAR_BODY_SCALES;
    const bodyScale = bodyScales[`${appearance.model}-${appearance.body}`] ?? 1;
    if (slot === 'mainHand' && !this.remotePlayer && !this.itemAssets[item]) this.mountWeapon(item, bodyScale);
    this.stopEquipmentLoads[slot] = watchItemModel(this.itemAssets, item, asset =>
      ready(() => this.mountItem(slot, item, asset, bodyScale)));
  }

  private fitExternalClips(addon: CharacterModel): THREE.AnimationClip[] {
    const bind = this.bindPose, appearance = this.mountedAppearance;
    if (!this.player || !bind || !appearance || !fittedBodyFile(appearance.model, appearance.body)) return addon.animations;
    return addon.animations.map(clip => fitArmorMotion(clip, addon.scene, bind));
  }

  private loadHeldMotions(): void {
    const request = ++this.motionRequest;
    const style = motionStyle(this.equipment);
    const body = this.model, mixer = this.mixer, appearance = this.mountedAppearance;
    if (!style || !body || !mixer || !appearance || this.motionSets.has(style)) return;
    void this.assets.loadWeaponMotions(appearance, style).then(addon => {
      if (!addon || this.disposed || this.model !== body || this.mixer !== mixer || request !== this.motionRequest) return;
      const clips = this.fitExternalClips(addon);
      // 侧移和施法使用上身分层，也要沿用适配后的持杖指节。
      const layers = style === 'staff' && clips !== addon.animations ? { scene: addon.scene, animations: clips } : addon;
      const motions = new WeaponMotions(style, body, mixer, addon.scene, clips, splitMotionClips(layers).upper);
      this.motionSets.set(style, motions);
      if (this.weaponObject && this.weaponKind) motions.mount(this.weaponObject, this.weaponKind);
      this.refreshAction();
    }).catch((err: unknown) => console.warn('载入持械动作失败，沿用基础动作', err));
  }

  private mountWeapon(item: ItemId, bodyScale: number): void {
    const socket = this.weaponKind === 'bow' ? this.shieldSocket : this.weaponKind === 'pistol' ? this.pistolSocket : this.weaponSocket;
    if (!socket || (this.remotePlayer && !this.itemAssets[item]?.held)) return;
    this.weaponObject?.removeFromParent();
    this.enchantEffect?.dispose();
    this.enchantEffect = undefined;
    const weapon = this.weaponObject = createHeldWeapon(item, this.itemAssets);
    weapon.name = 'item_' + item;
    this.updateHeldItems();
    if (this.weaponKind === 'staff') {
      // 环形杖头中心高 1.68 米，手持副本已下移 0.6 米。基础姿势与专用动作共用发射点。
      const tip = new THREE.Object3D();
      tip.name = 'StaffTip';
      tip.position.set(0, 1.08, 0);
      weapon.add(tip);
    }
    weapon.scale.multiplyScalar(handScale(item, bodyScale));
    if (this.weaponKind === 'bow' && this.itemAssets[item]?.held) {
      this.bowRelease = mountBowRelease(weapon);
      const spine = this.model?.getObjectByName('spine_02');
      const rest = this.bindPose?.getObjectByName('spine_02');
      if (spine && rest) void loadQuiver().then(bag => {
        if (this.disposed || this.weaponObject !== weapon) return;
        rest.getWorldQuaternion(bag.quaternion).invert();
        quiverTransform(bag, bodyScale);
        bag.visible = !this.relicBag;
        this.quiver = bag;
        spine.add(bag);
        this.shadowDirty = true;
      }).catch(error => console.warn('箭袋加载失败',error));
    }
    // 武器骨骼的 Y 轴是剑身方向，站姿下朝前；法杖要竖着拿，先把手里的模型转回角色上方。
    if (this.weaponKind === 'staff' && !this.heldMotions) {
      this.root.updateMatrixWorld(true);
      const socketRotation = socket.getWorldQuaternion(new THREE.Quaternion());
      const rootRotation = this.root.getWorldQuaternion(new THREE.Quaternion());
      const localUp = new THREE.Vector3(0, 1, 0)
        .applyQuaternion(rootRotation).applyQuaternion(socketRotation.invert());
      weapon.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), localUp);
    }
    this.reflections?.lightItem(weapon);
    const enchantment = weaponEnchantment(item), edge = this.itemAssets[item]?.held?.edge;
    if (enchantment && edge && this.weaponKind) {
      this.enchantEffect = new WeaponEnchantEffect(weapon, edge, this.weaponKind, enchantment, ITEMS[item].quality === 'legendary');
      this.enchantEffect.setReduced(this.reducedDetail || !this.foreground);
    }
    if (this.heldMotions && this.weaponKind) this.heldMotions.mount(weapon, this.weaponKind);
    else socket.add(weapon);
  }

  private mountItem(slot: EquipSlot, item: ItemId, asset: ItemModel, bodyScale: number): void {
    if (slot === 'mainHand') {
      this.mountWeapon(item, bodyScale);
      return;
    }
    if (slot === 'offHand') {
      const mount = this.shieldSocket && this.shieldPose && createShieldMount(asset.source, bodyScale);
      if (!mount) return;
      mount.name = 'item_' + item;
      this.reflections?.lightItem(mount);
      this.shieldSocket!.add(mount);
      this.worn.set(slot, { parts: [mount], covers: [] });
      return;
    }
    if (!this.model || !this.bindPose) return;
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
      if (this.mountedAppearance?.model === 'female' && (slot === 'chest' || slot === 'head')) {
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
    this.refreshSetGlow();
  }

  private attachNpcOutfit(): void {
    const revision = this.loadRevision;
    const install = (source: WornSource | null) => {
      if (!source || this.disposed || !this.model || this.npcOutfit || revision !== this.loadRevision) return;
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
    // loadModel 已更新静态服装源的世界矩阵。绑定时显式提供原绑定矩阵，无需重算整个人物。
    const group = new THREE.Group();
    const batch: OutfitPart[] = [];
    group.name = item ? `item_${item}` : 'npc_outfit';
    for (const binding of bindings) {
      const { original } = binding;
      const sourceMaterials = Array.isArray(original.material) ? original.material : [original.material];
      const materials = sourceMaterials.map(entry => {
        const material = (entry as THREE.MeshStandardMaterial).clone();
        tintOutfitMaterial(material, item, this.look.colors.Skin ?? 0xffffff);
        this.reflections?.surfaces.outfit(material, original.geometry);
        this.reflections?.light(material);
        optimizeCharacterShader(material);
        material.userData.entityOutfit = true;
        material.userData.entityEquipment = !!item;
        this.ownedMaterials.push({ material, color: material.color.clone(), emissive: material.emissive.clone() });
        return material;
      });
      // 服装与人物的骨骼名字和顺序一致。沿用服装的逆绑定矩阵、换成当前人物的骨头，
      // 常规服装会自然适配健壮和少年体型，同时完整复用人物动作。
      const { geometry, skeleton } = equipmentSkin(binding);
      const mesh = new THREE.SkinnedMesh(geometry, Array.isArray(original.material) ? materials : materials[0]!);
      mesh.name = original.name;
      original.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      mesh.bindMode = original.bindMode;
      mesh.bind(skeleton, original.bindMatrix.clone());
      mesh.castShadow = true;
      this.reflections?.surfaces.programs?.prepareShadow(mesh);
      if (!item && this.npc) this.reflections?.surfaces.programs?.queuePlainOutfit(mesh);
      mesh.receiveShadow = true;
      mesh.boundingSphere = CULLING_SPHERE;
      group.add(mesh);
      const part = outfitPart(mesh, original.material, item);
      if (part) batch.push(part);
    }
    target.add(group);
    if (batch.length) this.outfitDirty = true;
    const mantle = item === 'wolf_guard_chest' ? WolfMantle.bind(group) : undefined;
    const appearance = this.mountedAppearance;
    const fitShoulders = item && ITEMS[item].slot === 'shoulders' && appearance?.model === 'female'
      ? femaleShoulderFit(group, appearance.body) : undefined;
    return { parts: [group], covers: source.covers, batch, mantle, fitShoulders, release:retainArmor(source.model.scene) };
  }

  private unbatchOutfit(): void {
    // 远景可能临时换过索引。先还原合批几何体，再拆到各部件，最后才可释放装备。
    this.clearPlayerLod();
    this.restoreOutfit?.();
    this.restoreOutfit = undefined;
  }

  private removeWorn(slot: EquipSlot): void {
    const layer = this.worn.get(slot);
    if (layer?.batch?.length) {
      this.unbatchOutfit();
      this.outfitDirty = true;
    }
    for (const part of layer?.parts ?? []) {
      disposeSkeletons(part);
      part.traverse(child => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          const owned = material as THREE.MeshStandardMaterial;
          if (!owned.userData.entityEquipment) continue;
          this.releaseMaterial(owned);
        }
      });
      part.removeFromParent();
    }
    layer?.release?.();
    this.worn.delete(slot);
    this.refreshBaseLayers();
  }

  private releaseMaterial(material: THREE.MeshStandardMaterial): void {
    const index = this.ownedMaterials.findIndex(entry => entry.material === material);
    if (index >= 0) this.ownedMaterials.splice(index, 1);
    material.dispose();
  }

  private canShowHair(): boolean {
    if (!this.worn.has('head')) return true;
    const id = this.equipment.head;
    return !!id && this.mountedAppearance?.body !== 'teen' && !!armorDesign(id)?.hair;
  }

  private refreshBaseLayers(initial = false): void {
    this.clearPlayerLod();
    const hidden = new Set([...this.worn.values()].flatMap(worn => worn.covers));
    for (const cover of this.npcOutfit?.covers ?? []) hidden.add(cover);
    // 按已挂载的衣层留量，兼容护肩先到、胸甲或袖甲后到，以及只脱下其中一件。
    this.worn.get('shoulders')?.fitShoulders?.(hidden.has('Shirt'), hidden.has('UpperSleeves'));
    for (const { material } of this.ownedMaterials) {
      if (!material.userData.entityOutfit && (material.name === 'Eyes' || material.name === 'Hair' ||
          (BASE_BODY_LAYERS as readonly string[]).includes(material.name))) {
        material.visible = !hidden.has(material.userData.avatarBrow ? 'Eyes' : material.name as BodyLayer);
      }
    }
    // 身体首次装配需要立即建立投影。换装仍立即更新遮盖标记，只在绘制前为最终组合重算接缝。
    if (initial) this.bodyBatch?.update(hidden);
    else if (this.bodyBatch) this.pendingBodyLayers = hidden;
    this.shadowDirty = true;
    if (this.hairAnchor) this.hairAnchor.visible = this.canShowHair();
  }

  /** 手持模型延迟加载时仍使用当前左手。远端简化模型没有骨骼才回退至身体。 */
  bowPosition(out: THREE.Vector3): void {
    const anchor = this.bowRelease ?? this.shieldSocket;
    if (anchor) anchor.getWorldPosition(out);
    else out.copy(this.root.position).addScaledVector(THREE.Object3D.DEFAULT_UP, this.height * .65);
  }

  private interruptBow(): void {
    if (!this.bowDraw) return;
    this.bowDraw.interrupt();
    this.bowDraw = undefined;
    this.professionPose?.start('');
  }

  performTechnique(skill: import('@mmo/shared').SkillId | 'attack', x: number, z: number): void {
    this.interruptBow();
    if (!this.dead && this.weaponKind === 'bow' && (isBowShot(skill) || skill === 'arrowRain')) {
      // 喝药时武器被隐藏。先结束举瓶动作，再让本次射击采样可见的弓。
      if (this.drinkAction && this.transient === this.drinkAction) {
        this.transient = null;
        this.refreshAction();
      }
      if (skill !== 'arrowRain') this.bowDraw = new BowDraw(skill);
    }
    if (skill === 'chargedStrike') { this.attack(x, z, { chargedStrike: true }); return; }
    if (skill === 'manaFlow') { this.releaseSpell('arcaneShield',x,z); return; }
    this.professionPose?.start(skill);
    if (skill === 'backstep') return;
    const p = this.root.position;
    if (Math.hypot(p.x-x,p.z-z) < .1) {
      x = p.x + Math.sin(this.root.rotation.y);
      z = p.z + Math.cos(this.root.rotation.y);
    }
    if (this.weaponKind === 'bow') this.turnTo(x,z);
    else if (skill === 'whirlwind' || skill === 'holyShock' || skill === 'rend') this.attack(x,z);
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
    const upper = armed ? this.swingsUpper : this.punchesUpper;
    if (moves.length === 0) return false;
    this.transient = null;
    this.talkLeft = 0;
    this.punching = true;
    const index = this.punchCount++ % moves.length;
    const pair = this.heldMotions?.strike(index, !!(skillFx?.chargedStrike || skillFx?.armorBreak));
    this.contactTime = pair?.contact;
    this.punch = pair?.full ?? moves[index];
    this.punchUpper = pair?.upper ?? upper[index] ?? null;
    const upperActive = !!this.punchUpper && (this.moving || !!this.mountId);
    if (this.current === this.punch || this.overlay === this.punchUpper && this.overlay) {
      (upperActive ? this.punchUpper! : this.punch).reset().play();
    }
    else this.refreshAction();
    if (armed) {
      this.enchantEffect?.strike();
      const start = pair?.start ?? SWING_START;
      this.punch.time = start;
      if (this.punchUpper) this.punchUpper.time = start;
      this.guardLeft = GUARD_SECONDS;
      const kind = this.weaponKind;
      if (this.foreground && this.weaponSocket && (kind === 'blade' || kind === 'axe')) {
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
    if (this.pistolReloadUpper) this.pistolReloadUpper.setEffectiveTimeScale(this.pistolReloadUpper.getClip().duration / (this.reloadMs / 1000));
    if (until !== null) {
      this.punching = false;
      this.transient = null;
      this.talkLeft = 0;
    }
    this.refreshAction();
  }

  shoot(x: number, z: number, height: number, interval: number): void {
    if (this.dead) return;
    if (this.weaponKind === 'staff') {
      this.turnTo(x, z);
      this.playSpell('bolt', STAFF_BOLT_MS);
      return;
    }
    if (this.weaponKind !== 'pistol') return;
    this.enchantEffect?.strike();
    this.turnTo(x, z);
    const distance = Math.max(1, Math.hypot(x - this.root.position.x, z - this.root.position.z));
    const slope = (height - this.root.position.y - this.height * .7) / distance;
    this.pistolAim = slope < -.12 ? 0 : slope > .2 ? 2 : 1;
    this.guardLeft = GUARD_SECONDS;
    this.reloadDeadline = null;
    this.transient = null;
    this.talkLeft = 0;
    if (!this.pistolShots.length) return;
    this.punching = true;
    const index = this.punchCount++ % this.pistolShots.length;
    this.punch = this.pistolShots[index];
    this.punchUpper = this.pistolShotsUpper[index] ?? null;
    this.punch.setEffectiveTimeScale(Math.max(1, this.punch.getClip().duration / (interval / 1000 * .9)));
    this.punchUpper?.setEffectiveTimeScale(Math.max(1, this.punchUpper.getClip().duration / (interval / 1000 * .9)));
    const upperActive = !!this.punchUpper && (this.moving || !!this.mountId);
    if (this.current === this.punch || this.overlay === this.punchUpper && this.overlay) {
      (upperActive ? this.punchUpper! : this.punch).reset().play();
    }
    else this.refreshAction();
    // 命中是即时结算；枪口第一帧就对准射击方向，避免刚选中身后目标时弹道横穿身体。
    this.yaw = this.targetYaw;
    this.root.rotation.y = this.yaw;
    this.updateAnimation(.035);
  }

  muzzlePosition(out: THREE.Vector3): boolean {
    const muzzle = this.weaponObject?.getObjectByName('Muzzle');
    if (!muzzle || this.weaponKind !== 'pistol') return false;
    this.root.updateMatrixWorld(true);
    muzzle.getWorldPosition(out);
    return true;
  }

  staffTip(out: THREE.Vector3): boolean {
    const tip = this.weaponKind === 'staff' && this.weaponObject?.getObjectByName('StaffTip');
    if (!tip) return false;
    tip.getWorldPosition(out);
    return true;
  }

  staffGuide(out: THREE.Vector3): boolean {
    const hand = this.heldMotions?.guide;
    if (!hand) return false;
    hand.getWorldPosition(out);
    return true;
  }

  /** 每帧读取当前握点；换装或异步模型加载期间仍有身体光效，不缓存旧骨骼。 */
  skillAnchor(out: THREE.Vector3): void {
    if (this.muzzlePosition(out) || this.staffTip(out)) return;
    const socket = this.heldMotions && this.weaponObject || this.weaponSocket;
    if (socket) {
      socket.updateWorldMatrix(true, false);
      const edge = this.weapon ? this.itemAssets[this.weapon]?.held?.edge : undefined;
      if (edge) out.copy(edge.inner).lerp(edge.tip, .7).applyMatrix4(socket.matrixWorld);
      else socket.getWorldPosition(out);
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

  /** 和选敌及攻击动画独立，空挥、跳跃、翻滚均不续期。 */
  setCombatStance(active: boolean): void {
    if (this.combatStance === active) return;
    this.combatStance = active;
    this.refreshAction();
  }

  /** 收到动作或中途进入视野时对齐服务器的起点，跳过已经过去的敲击。 */
  setWork(pose?: import('@mmo/shared').WorkPose | null, serverNow = 0, site?: EntityView['workSite']): void {
    if (!this.player || (!pose && !this.work)) return;
    this.miningSwing?.restore();
    this.pickaxe?.removeFromParent();
    this.pickaxe = undefined;
    this.work = pose ?? undefined;
    this.workSite = site;
    this.updateHeldItems();
    if (!pose) return;
    const point = site?.point ?? pose;
    this.turnTo(point.x, point.z);
    this.interruptBow();
    const age = Math.max(0,serverNow-pose.startedAt);
    this.workSince = performance.now()-age;
    this.lastStrike = strikeNumber(age/1000);
    if (!this.miningSwing && this.model) this.miningSwing = new MiningSwing(this.model);
    void loadWorkTool(pose.tool).then(tool => {
      if (this.disposed || this.work !== pose) return;
      tool.name = 'MiningTool';
      tool.visible = false;
      this.root.add(tool);
      this.shadowDirty = true;
      this.pickaxe = tool;
      this.updateHeldItems();
    }).catch(() => { /* 下载失败时仍显示读条，下一次采矿再加载。 */ });
  }

  /** 服务器确认的休息状态驱动坐姿；移动和战斗可以立即抢占，不等待起身动画。 */
  setResting(resting: boolean, interrupted = false): void {
    if (resting && (this.dead || this.moving || this.punching)) return;
    if (this.resting === resting) return;
    if (resting) this.interruptBow();
    this.resting = resting;
    this.sittingDown = resting;
    this.transient = null;
    this.talkLeft = this.idleElapsed = 0;
    if (!resting && !interrupted && !this.dead && !this.moving && this.restExit)
      this.playTransient(this.restExit);
    else this.refreshAction();
  }

  setCombatPose(skill: CombatPose, until: number, duration: number, landing?: JumpLanding): void {
    const now = performance.now();
    if (this.dead || until <= now) return;
    this.interruptBow();
    const current = this.combatPose;
    if (skill === this.motionPrediction) {
      this.motionPrediction = null;
      // 保留按键当帧的动作进度；迟到确认只延长结束时间，不把动作倒回起点。
      if (!current || current.skill !== skill) return;
      const end = Math.max(current.until, until);
      this.combatPose = { skill, until: end, landing, duration: end - (current.until - current.duration) };
      this.refreshAction(now);
      if (skill === 'dodge') {
        const roll = this.combatActions.get(COMBAT_CLIPS.dodge);
        // 确认到达时延长的是剩余翻滚时间，保留已经播放的帧。
        if (roll && this.current === roll) roll.setEffectiveTimeScale(
          Math.max(0, roll.getClip().duration * DODGE_ROLL_ACTIVE_FRACTION - roll.time) /
          Math.max(.001, (end - now) / 1000));
      }
      return;
    }
    // 位移通知之后的状态广播可能仍带着上一招震退。跳跃和翻滚期间由位移动作控制身体。
    if (current && current.until > now && (current.skill === 'jump' || current.skill === 'dodge') && (skill === 'repel' || skill === 'charge')) return;
    if (current?.skill === skill && Math.abs(current.until - until) < 50) return;
    this.motionPrediction = null;
    this.combatPose = { skill, until, duration, landing };
    this.transient = null; this.punching = false;
    this.refreshAction(now);
  }

  startJumpPrediction(now: number): void {
    this.setCombatPose('jump', now + SKILLS.jump.durationMs, SKILLS.jump.durationMs);
    if (this.combatPose?.skill === 'jump') this.motionPrediction = 'jump';
  }

  cancelJumpPrediction(): void {
    this.cancelMotionPrediction('jump');
  }

  startDodgePrediction(now: number): void {
    this.setCombatPose('dodge', now + SKILLS.dodge.durationMs, SKILLS.dodge.durationMs);
    if (this.combatPose?.skill === 'dodge') this.motionPrediction = 'dodge';
  }

  cancelDodgePrediction(): void {
    this.cancelMotionPrediction('dodge');
  }

  private cancelMotionPrediction(skill: 'jump' | 'dodge'): void {
    if (this.motionPrediction !== skill) return;
    this.contacts?.reset();
    this.motionPrediction = null;
    if (this.combatPose?.skill === skill) { this.combatPose = undefined; this.refreshAction(); }
  }

  setMageCast(cast: MageCast | null, now: number): void {
    this.magePose = cast ? 'double' : null;
    this.mageStart = cast ? performance.now() + cast.start - now : 0;
    this.mageDeadline = cast ? this.mageStart + cast.until - cast.start : 0;
    if (cast) { this.transient = null; this.punching = false; this.setReload(null, now); this.turnTo(cast.center.x, cast.center.z); }
    this.refreshAction();
  }

  releaseSpell(skill: MageSpell, x: number, z: number): void {
    if (this.dead) return;
    if (skill === 'fireBolt' || skill === 'frostBolt') { this.shoot(x, z, 1.1, 800); return; }
    if (skill === 'arcaneBurst') this.playSpell('recover', 435);
    else this.playSpell('simple', this.weaponKind === 'staff' ? 800 : 450);
  }

  private playSpell(pose: 'simple' | 'bolt' | 'recover', duration: number): void {
    this.magePose = pose;
    this.mageStart = performance.now();
    this.mageDeadline = this.mageStart + duration;
    this.transient = null;
    this.punching = false;
    this.refreshAction(this.mageStart);
    const action = this.overlay ?? this.current;
    if (action?.getClip().name.startsWith('Staff_') || action?.getClip().name.startsWith('Spell_')) action.time = 0;
  }

  interact(kind?: 'chest'): void {
    const action = kind === 'chest' ? this.openChestAction ?? this.interactAction : this.interactAction;
    if (this.dead || this.moving || this.punching || !action) return;
    this.playTransient(action);
  }

  drink(): void {
    if (this.dead || this.moving || this.punching || this.magePose || this.combatPose ||
        this.reloadDeadline !== null || !this.drinkAction) return;
    this.interruptBow();
    this.playTransient(this.drinkAction);
  }

  /** 喝药动作占用右手。跟随当前实际播放的动作，换装、动作打断或模型迟到都能立即恢复。 */
  private updateHeldItems(): void {
    const drinking = !!this.drinkAction && this.current === this.drinkAction;
    const mining = !!this.pickaxe && !this.dead && !this.moving;
    if (this.pickaxe) this.pickaxe.visible = mining;
    for (const part of this.worn.get('offHand')?.parts ?? []) part.visible = !mining;
    if (this.quiver) this.quiver.visible = !mining && !this.relicBag;
    if (this.weaponObject) this.weaponObject.visible = !mining && !drinking && (!this.magePose || this.weaponKind === 'staff');
    if (drinking && this.weaponSocket && !this.drinkBottle) {
      // 复用预加载的治疗药水。按六种身体在 Drink 中段的掌心朝向校准瓶口。
      const potion = this.itemAssets.potion;
      const appearance = this.mountedAppearance;
      if (!potion || !appearance) return;
      const bottle = this.drinkBottle = potion.object.clone();
      bottle.name = 'DrinkBottle';
      const teen = appearance.body === 'teen';
      const height = teen ? .15 : .18;
      const tilt = appearance.model === 'female' ? .28 : appearance.body === 'superhero' ? 0 : .13;
      bottle.rotation.set(teen ? -.2 : -.38, 0, tilt);
      bottle.scale.setScalar(height / potion.height);
      bottle.position.set(0, -height * .48, 0).applyQuaternion(bottle.quaternion);
      this.weaponSocket.add(bottle);
      this.shadowDirty = true;
    }
    if (this.drinkBottle) this.drinkBottle.visible = drinking;
  }

  cast(yaw: number): void {
    if (this.dead || !this.castAction) return;
    this.targetYaw = yaw;
    this.playTransient(this.castAction);
  }

  update(dt: number, screenUp = THREE.Object3D.DEFAULT_UP, frameTime = performance.now()): void {
    if (this.pendingBodyLayers) {
      this.bodyBatch?.update(this.pendingBodyLayers);
      this.pendingBodyLayers = undefined;
    }
    if (this.outfitDirty) {
      // 同一帧内多个部位到达只拼一次，固定槽位顺序使不同到达顺序的玩家共用缓存。
      this.unbatchOutfit();
      const parts = EQUIP_SLOTS.flatMap(slot => this.worn.get(slot)?.batch ?? []);
      if (this.npcOutfit?.batch) parts.push(...this.npcOutfit.batch);
      this.restoreOutfit = batchOutfit(parts);
      this.outfitDirty = false;
    }
    this.enchantEffect?.update(dt);
    if (this.mountMixer) this.updateMountGait(dt);
    if (this.magePose && (this.dead || performance.now() >= this.mageDeadline || this.combatPose)) {
      this.magePose = null; this.refreshAction();
    }
    this.setGlow?.update(dt);
    if (this.combatPose) {
      const now = performance.now();
      const awaitingMotion = this.motionPrediction === this.combatPose.skill &&
        now < this.combatPose.until + JUMP_REPLY_GRACE_MS;
      const awaitingRun = this.combatPose.skill === 'dodge' && this.motionPrediction !== 'dodge' &&
        !this.moving && now < this.combatPose.until + DODGE_END_HOLD_MS;
      if (this.combatPose.until <= now && !awaitingMotion && !awaitingRun) {
        // Jump_Land 在位移结束前就开始播放。只有服务器确认并自然结束的跳跃才会留下脚印。
        if (this.combatPose.landing) this.contacts?.finishJump(this.root, this.combatPose.landing);
        this.combatPose = undefined;
        this.refreshAction(now);
      } else if (this.combatPose.skill === 'jump') this.refreshAction(now);
    }
    if (this.player) {
      // 按本帧实际走过的距离调节双腿，携带物资或受减速时仍与地面同步。
      // 远端位置存在快照量化误差，过滤抖动。校正、传送和技能位移不能加速上身动作。
      if (!this.moving || !this.runRate) this.motionRatio = 1;
      else if (dt > 0 && this.motionDistance > 0) {
        const ratio = THREE.MathUtils.clamp(this.motionDistance / (MOVE_SPEED * dt), .65, 1);
        this.motionRatio += (ratio - this.motionRatio) * (this.remotePlayer ? 1 - Math.exp(-16 * dt) : 1);
      }
      this.motionDistance = 0;
      if (this.runRate) this.current?.setEffectiveTimeScale(this.runRate * this.motionRatio);
    } else if (this.monsterKind && this.monsterKind !== 'ancientDragon' && dt > 0) {
      this.motionRatio = creatureMotionRatio(this.motionRatio, this.motionDistance, dt, MONSTERS[this.monsterKind].speed);
      this.motionDistance = 0;
      const walking = this.moving && creatureWalking(this.walking, this.motionRatio);
      if (walking !== this.walking) { this.walking = walking; this.refreshAction(); }
      const walk = this.walking && this.walk;
      (walk || this.run)?.setEffectiveTimeScale(creatureRate(!!walk, this.motionRatio));
    }
    if (!this.foreground) this.label.visible = !!this.speech?.active;
    if (!this.dead) {
      // 沿最短的方向转向目标朝向。
      const diff = Math.atan2(Math.sin(this.targetYaw - this.yaw), Math.cos(this.targetYaw - this.yaw));
      const sharpness = this.player && this.moving && !this.combatPose ? RUN_TURN_SHARPNESS : TURN_SHARPNESS;
      this.yaw += diff * (1 - Math.exp(-sharpness * dt));
      this.root.rotation.y = this.yaw;
    }
    // 从头顶沿屏幕向上留空。标签挂在角色身上，要抵消角色转身，否则俯视时血条会转到身体前面。
    inverseFacing.copy(this.root.quaternion).invert();
    this.label.position.copy(screenUp).multiplyScalar(LABEL_GAP).applyQuaternion(inverseFacing);
    this.label.position.y += this.height + (this.mountId ? 1.1 : 0);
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
    const canVaryIdle = !this.resting && !this.dead && !this.moving && !this.mountId && !this.punching && !this.transient && this.talkLeft === 0 &&
      this.guardLeft <= 0 && this.weaponKind !== 'pistol' && !this.heldMotions && !this.magePose && this.reloadDeadline === null;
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
    // 远处玩家仍逐帧插值位置与朝向，只降低骨骼采样频率。
    const elapsed = this.animationClock.step(dt, this.foreground || !!this.bowDraw);
    if (elapsed === undefined) return;
    dt = elapsed;
    // 主循环截断超过 100ms 的帧。倒地是一次性动作，慢帧按实际经过时间追上，
    // 跨过触地时仍显示一次接触姿势。只推进动画，不改变位置或复活时间。
    if (this.deathStartedAt !== undefined && this.death && this.current === this.death) {
      const elapsed = (performance.now() - this.deathStartedAt) / 1000;
      const limit = this.death.time < this.deathContactTime ? this.deathContactTime : this.death.getClip().duration;
      dt = Math.max(dt, Math.min(limit, elapsed) - this.death.time);
    }
    const edge = this.trail && this.weapon ? this.itemAssets[this.weapon]?.held?.edge : undefined;
    // 低帧率时在两帧之间也求几次挥击姿势，否则快速划过的弧线会被拉成直线。
    const steps = this.punching && this.trail?.sampling && edge ? Math.max(1, Math.ceil(dt * 60)) : 1;
    const step = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.updateAnimation(step, frameTime);
      this.trail?.update(step, this.punching ? (this.heldMotions ? this.weaponObject : this.weaponSocket) : null, edge);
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
    this.mountLoadToken++;
    this.mountMixer?.stopAllAction();
    this.mountMixer = undefined;
    this.mountIdle = undefined;
    this.mountRun = undefined;
    this.mountGroup.removeFromParent();
    this.mountGroup.clear();
    this.stopModelLoad?.();
    this.stopModelLoad = undefined;
    this.pendingOutfit = null;
    this.pendingCreature = null;
    this.clearSpeech();
    this.root.removeFromParent();
    this.label.element.remove();
    this.clearOutfit();
  }

  private clearOutfit(): void {
    this.unbatchOutfit();
    this.outfitDirty = false;
    this.contacts = undefined;
    this.relicBag?.removeFromParent();
    for (const slot of EQUIP_SLOTS) {
      this.stopEquipmentLoads[slot]?.();
      delete this.stopEquipmentLoads[slot];
    }
    this.pendingEquipment.clear();
    this.mountedAppearance = null;
    this.hair = null;
    this.enchantEffect?.dispose();
    this.enchantEffect = undefined;
    this.setGlow?.dispose();
    this.setGlow = null;
    this.shieldPose?.restore();
    this.shieldPose = null;
    this.stridePose?.restore();
    this.stridePose = null;
    this.strideAngle = this.strideTarget = 0;
    this.shieldSocket = null;
    this.miningSwing?.restore(); this.miningSwing = undefined;
    this.professionPose = undefined;
    this.quiver = undefined;
    this.trail?.dispose();
    this.trail = null;
    for (const layer of this.worn.values()) layer.release?.();
    this.worn.clear();
    this.npcOutfit = null;
    this.bindPose = null;
    this.pendingBodyLayers = undefined;
    this.bodyBatch?.dispose();
    this.bodyBatch = undefined;
    if (this.model) {
      if (this.monsterKind) this.reflections?.surfaces.programs?.cancel(this.model);
      disposeSkeletons(this.model);
    }
    this.model?.removeFromParent();
    this.model = null;
    this.fallback?.removeFromParent();
    this.fallback = null;
    if (this.mixer) {
      this.mixer.stopAllAction();
      // 每个实例独占混合器。离场时下方会断开全部动作引用，混合器及绑定一起回收，
      // 不再为整批离场的模型逐轨道重排即将丢弃的缓存。换装仍按原方式解除绑定。
      if (!this.disposed) this.mixer.uncacheRoot(this.mixer.getRoot());
    }
    this.mageActions.clear(); this.mageUpper.clear();
    this.motionSets.clear();
    this.motionRequest++;
    this.combatActions.clear();
    this.mixer = this.idle = this.run = this.freeRun = this.talk = this.drinkAction = this.castAction = this.guard = this.death = this.current =
      this.punch = this.transient = null;
    this.overlay = this.punchUpper = this.runTurnLeft = this.runTurnRight = this.runBackward = this.runLeft = this.runRight = null;
    this.lowerRuns.clear();
    this.runRate = 0;
    this.runningTurn = 0;
    this.runDirection = 'forward';
    this.pistolIdle = this.pistolReload = this.pistolReloadUpper = null;
    this.pistolShots = [];
    this.pistolShotsUpper = [];
    this.pistolAims = [];
    this.restEnter = this.restLoop = this.restExit = this.interactAction = this.openChestAction = null;
    this.walk = null; this.walking = false; this.motionDistance = 0; this.motionRatio = 1;
    this.animationClock.reset();
    this.idleVariants = [];
    this.bagIdle = undefined;
    this.idleHands = undefined;
    this.hitActions = [];
    this.punches = [];
    this.punchesUpper = [];
    this.swings = [];
    this.swingsUpper = [];
    this.punching = false;
    this.talkLeft = this.idleElapsed = 0;
    this.weaponSocket = this.weaponObject = this.drinkBottle = this.pistolSocket = null;
    this.bowRelease = undefined;
    this.hairAnchor = null;
    for (const { material } of this.ownedMaterials) material.dispose();
    this.ownedMaterials.length = 0;
    this.creatureMaterials.clear();
  }

  private restTransition(action: THREE.AnimationAction | null): 'enter' | 'exit' | undefined {
    if (!action) return;
    if (action === this.restEnter || action.getClip().name === 'Axe_1H_Enter') return 'enter';
    if (action === this.restExit || action.getClip().name === 'Axe_1H_Exit') return 'exit';
  }

  /** 按当前状态选出应该播放的动作，和正在播放的不同时渐变过去。 */
  private refreshAction(now = performance.now()): void {
    const pistol = this.weaponKind === 'pistol';
    const motions = this.heldMotions;
    // 试穿手枪或专用持械动作加载完成时，立即交还整副骨架。
    if (this.bagIdle && (motions || pistol) && this.transient && this.idleVariants.includes(this.transient)) {
      this.transient = null;
    }
    // 剑、锤只在跑动时单手携行。待机和营火休息仍沿用各自原有的动作。
    const melee = this.player && !this.mage && motions?.style === 'two-hand' ? motions : undefined;
    const axe = this.weaponKind === 'axe' ? melee : undefined;
    const relaxed = this.combatStance ? undefined : axe;
    const standing = relaxed?.carry(this.idle) ?? motions?.idle.full ??
      (pistol ? (this.guardLeft > 0 ? this.pistolAims[this.pistolAim] : null) ?? this.pistolIdle ?? this.idle
        : this.weapon && this.guardLeft > 0 && this.guard ? this.guard : this.idle);
    const reloading = pistol && this.reloadDeadline !== null && this.pistolReload;
    const combat = this.combatPose;
    let pose: THREE.AnimationAction | undefined;
    let duration = combat?.duration ?? 0;
    let elapsed = combat ? now - (combat.until - duration) : 0;
    let lift = 0;
    if (combat?.skill === 'jump') {
      const stage = jumpStage(elapsed);
      pose = this.combatActions.get(stage.clip);
      duration = stage.end - stage.start;
      elapsed -= stage.start;
      if (stage === JUMP_AIR) {
        const t = elapsed / duration;
        lift = 4 * JUMP_HEIGHT * t * (1 - t);
      }
    } else if (combat) pose = this.combatActions.get(COMBAT_CLIPS[combat.skill]);
    // 三段素材只提供骨骼姿势。即使模型尚未加载、动作未切换，也要同步整个人物的高度。
    this.root.position.y = lift;
    // 专用持械轨道按原版前跑的肩膀和腿部轨迹烘焙，不能替换其底层动作。
    const forward = motions ? this.run : this.freeRun ?? this.run;
    const run = this.runDirection === 'backward' ? this.runBackward ?? this.run :
      this.runDirection === 'left' ? this.runLeft ?? this.run : this.runDirection === 'right' ? this.runRight ?? this.run :
        this.runningTurn < 0 ? this.runTurnLeft ?? this.run : this.runningTurn > 0 ? this.runTurnRight ?? this.run : forward;
    // 骑在鞍上时不再播放走路、跑步这类全身位移动作；挥剑与装填只叠加上身片段。
    const mounted = !!this.mountId && this.player && !this.dead;
    const movingOnFoot = this.moving && !mounted;
    const mageClip = this.magePose === 'double' ? 'Spell_Double_Idle_Loop' : 'Spell_Simple_Shoot';
    const casting = this.magePose && now < this.mageDeadline;
    const staff = casting && motions?.style === 'staff' ? motions.actions.get(
      this.magePose === 'double' ? 'Staff_Burst' : this.magePose === 'bolt' ? 'Staff_Fireball_Release' :
        this.magePose === 'recover' ? 'Staff_Recover' : 'Staff_Shield') : undefined;
    const mageAction = casting ? staff?.full ?? this.mageActions.get(mageClip) : undefined;
    // 直线前跑直接使用完整持杖动作。转向、侧移和移动施法保留分层播放；骑乘不播地面步态。
    const staffRun = movingOnFoot && this.runDirection === 'forward' && !this.runningTurn ? motions?.run : undefined;
    const carryRun = movingOnFoot ? melee?.carry(run, this.combatStance ? 'double' : 'single', this.weaponKind) : null;
    const sittingDown = this.sittingDown && !!this.restEnter;
    let rest = sittingDown ? this.restEnter : this.restLoop;
    if (this.resting && axe) rest = axe.carry(rest) ?? rest;
    if (this.restTransition(this.transient) === 'exit')
      this.transient = axe?.carry(this.restExit) ?? this.restExit;
    const upper = mageAction ? staff?.upper ?? this.mageUpper.get(mageClip) ?? null :
      reloading ? this.pistolReloadUpper : this.punching ? this.punchUpper : staffRun || carryRun ? null : motions?.idle.upper ?? null;
    const movingOverlay = !this.dead && !pose && movingOnFoot && run && this.lowerRuns.has(run) ? upper : null;
    const mountedOverlay = mounted && !pose && !mageAction && upper && (this.punching || reloading) ? upper : null;
    let nextOverlay = mounted ? mountedOverlay : movingOverlay;
    let next = this.dead ? this.death : pose ? pose :
      nextOverlay ? (mounted ? standing : this.lowerRuns.get(run!)!) :
      mageAction ? mageAction : reloading && (!mounted || !this.pistolReloadUpper) ? this.pistolReload :
      this.punching && (!mounted || !this.punchUpper) ? this.punch :
      this.transient ? this.transient :
      movingOnFoot ? (this.walking && this.walk ? this.walk : carryRun ?? staffRun ?? run) :
      this.resting && rest ? rest : this.talkLeft > 0 && this.talk ? this.talk : standing;
    // 进出待机小动作只交叉淡化上半身。双腿始终沿用同一条站姿时间轴。
    if (this.bagIdle && next && (next === this.idle || this.idleVariants.includes(next))) {
      nextOverlay = next === this.idle ? this.bagIdle.breathing : next;
      next = this.bagIdle.stance;
    }
    if (next === this.current && nextOverlay === this.overlay) {
      this.updateHeldItems();
      return;
    }
    const previous = this.current, previousOverlay = this.overlay;
    const roll = this.combatActions.get(COMBAT_CLIPS.dodge);
    const toRun = !!next && (next === carryRun || next === staffRun || next === run || (run && next === this.lowerRuns.get(run)));
    const wasRunning = this.runRate > 0;
    this.runRate = 0;
    if (this.player && toRun && next) {
      // 持杖前跑有独立的腿部轨道，分层施法与持斧则沿用身体原步态。
      const body = this.mountedAppearance ?? this.appearance;
      const rates = runGaits[body.model][body.body === 'teen' ? 'teen' : 'adult'];
      this.runRate = next === staffRun ? rates.staff : this.runDirection === 'forward' ? rates.forward :
        this.runDirection === 'backward' ? rates.backward : rates.side;
      next.setEffectiveTimeScale(this.runRate * this.motionRatio);
    }
    const rollToRun = previous === roll && this.moving && toRun;
    const startOrStop = this.player && ((toRun && previous === standing) || (wasRunning && next === standing));
    const fade = rollToRun ? DODGE_RUN_FADE_SECONDS : next === roll || previous === roll ||
      startOrStop || (toRun && previous === this.combatActions.get(JUMP_LANDING.clip)) ? .08 : FADE_SECONDS;
    this.motionSets.get('two-hand')?.blendGrip(previous, melee && !nextOverlay ? next : null, fade);
    if (previous !== next) {
      previous?.fadeOut(fade);
      next?.reset().fadeIn(previous ? fade : 0).play();
      // 换方向、切换上下身动作时沿用步频，脚不会反复从第一帧迈起。
      if (previous && next && wasRunning && toRun)
        next.time = (previous.time / previous.getClip().duration % 1) * next.getClip().duration;
      // 坐下、起身时动作包可能刚加载完，也可能中途换装，必须接续原动作的进度。
      const transition = this.restTransition(previous);
      if (previous && next && transition && this.restTransition(next) === transition)
        next.time = previous.time;
    }
    if (previousOverlay !== nextOverlay) {
      // 起停时上下身同步淡入淡出，避免全身待机先消失、上身短暂回到绑定姿势。
      const overlayFade = startOrStop ? fade : FADE_SECONDS;
      previousOverlay?.fadeOut(overlayFade);
      nextOverlay?.reset().fadeIn(previousOverlay || previous ? overlayFade : 0).play();
    }
    // 同一待机动作只切换指节时，延续呼吸或环顾的进度。专用持械动作仍由原逻辑接管。
    if (this.idleHands) {
      const old = this.bagIdle ? previousOverlay : previous;
      const active = this.bagIdle ? nextOverlay : next;
      if (old && active && old !== active && old.getClip().name === active.getClip().name &&
          (active === this.idle || active === this.bagIdle?.breathing || this.idleVariants.includes(active))) {
        active.time = old.time;
      }
    }
    // 跑动开始或停止时，挥击和装填仍从同一帧接着播放。
    if (this.punching && this.punch && this.punchUpper) {
      if (nextOverlay === this.punchUpper && previous === this.punch) this.punchUpper.time = this.punch.time;
      if (next === this.punch && previousOverlay === this.punchUpper) this.punch.time = this.punchUpper.time;
    }
    if (reloading && this.pistolReload && this.pistolReloadUpper) {
      if (nextOverlay === this.pistolReloadUpper && previous === this.pistolReload) this.pistolReloadUpper.time = this.pistolReload.time;
      if (next === this.pistolReload && previousOverlay === this.pistolReloadUpper) this.pistolReload.time = this.pistolReloadUpper.time;
    }
    if (staff && !pose && !this.dead) {
      // 入场、换体型或起停跑步时跟随当前施法进度，切换全身和上身动画不重播。
      const active = nextOverlay ?? staff.full;
      const duration = Math.max(1, this.mageDeadline - this.mageStart);
      active.setEffectiveTimeScale(active.getClip().duration * 1000 / duration);
      active.time = THREE.MathUtils.clamp((now - this.mageStart) / duration, 0, 1) * active.getClip().duration;
    }
    this.current = next;
    this.overlay = nextOverlay;
    this.updateHeldItems();
    if (!previous) this.updateAnimation(0);
    if (pose) {
      // 模型加载完成时，从权威动作的当前进度接上。
      const activeDuration = pose.getClip().duration * (combat?.skill === 'dodge' ? DODGE_ROLL_ACTIVE_FRACTION : 1);
      pose.setEffectiveTimeScale(activeDuration / (duration / 1000));
      pose.time = THREE.MathUtils.clamp(elapsed / duration, 0, 1) * activeDuration;
      this.updateAnimation(0);
    } else if (reloading && (nextOverlay || next)) {
      const progress = Math.min(1, Math.max(0, 1 - (this.reloadDeadline! - performance.now()) / this.reloadMs));
      const action = nextOverlay ?? next!;
      action.time = progress * action.getClip().duration;
      this.updateAnimation(0);
    }
  }

  private updateAnimation(dt: number, frameTime = performance.now()): void {
    this.miningSwing?.restore();
    this.professionPose?.restore();
    this.stridePose?.restore();
    this.shieldPose?.restore();
    this.mixer?.update(dt);
    this.applyRidePose();
    if (this.stridePose) {
      // 90° 换向与两段跑步片段的交叉淡化同步，停止时回到原始站姿。
      const limit = Math.PI / 2 * dt / FADE_SECONDS;
      const target = this.runRate ? this.strideTarget : 0;
      this.strideAngle = this.combatPose || this.dead ? 0 :
        this.strideAngle + THREE.MathUtils.clamp(target - this.strideAngle, -limit, limit);
      const carry = this.current?.getClip().name.includes('_1H_Run') ? this.current.getEffectiveWeight() : 0;
      this.stridePose.apply(this.strideAngle, carry);
    }
    const mantle = this.worn.get('chest')?.mantle;
    if (mantle) {
      const clip = this.current?.getClip();
      const phase = clip?.duration && this.current ? this.current.time / clip.duration : 0;
      mantle.update(dt, !!this.runRate && !!this.current, phase, this.strideAngle, clip?.name);
    }
    if (this.pickaxe && this.miningSwing) {
      this.updateHeldItems();
      if (this.pickaxe.visible) {
        const elapsed = Math.max(0,frameTime-this.workSince)/1000;
        const seconds = Math.min(MINING_MS/1000,elapsed);
        this.miningSwing.apply(this.root,this.pickaxe,seconds,this.workSite?.point,this.work?.tool==='axe');
        const beat = strikeNumber(seconds);
        if (beat > this.lastStrike) {
          this.lastStrike = beat;
          if (elapsed-(beat-1+STRIKE_TIME) < .18) this.workSite?.strike(beat);
        }
        return;
      }
    }
    const bow = this.weaponKind === 'bow' ? this.weaponObject ?? undefined : undefined;
    this.shieldPose?.apply(dt, this.worn.has('offHand') || !!bow, FADE_SECONDS);
    if (!this.dead && !this.resting && !this.drinkBottle?.visible) {
      const elapsed = this.bowDraw && frameTime - this.bowDraw.startedAt;
      this.professionPose?.apply(dt, this.root, bow, elapsed);
      if (this.bowDraw?.finished(frameTime)) this.bowDraw = undefined;
    }
  }

  private playTransient(action: THREE.AnimationAction): void {
    this.transient = action;
    this.idleElapsed = 0;
    if (this.current === action) action.reset().play();
    else this.refreshAction();
  }
}
