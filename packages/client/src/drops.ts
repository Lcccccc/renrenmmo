import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { ITEMS } from '@mmo/shared';
import type { DropInfo, ItemId } from '@mmo/shared';
import { equipmentTint, isOutfitSkinMaterial, itemModelRef } from './equipmentModels';
import { weaponEnchantment } from './enchantments';
import { tintOutfitMaterial } from './outfitMaterials';
import { loadModelSource } from './modelSources';
import { ModelSubscriptions } from './modelSubscriptions';
import type { WeaponEdge } from './meleeEffects';
import type { WorldReflections } from './daylight';

/** 一种物品掉在地上时的样子。 */
interface ItemLook {
  /** 模型的放大倍数。原始模型是真实大小（一堆金币只有 20 厘米宽），从游戏的视角看太小。 */
  scale: number;
  /** 原素材顶点色的校色倍数。材质的反光由金属度和粗糙度决定。 */
  tint: [number, number, number];
  /** 地上光晕的颜色；没有模型时，代替它的小方块也用这个颜色。 */
  color: number;
  /** 掉在地上时向一侧倾斜的角度（弧度）。剑的模型是竖着的，斜着放才不会像一根插在地上的杆子。 */
  tilt?: number;
  /**
   * 只有武器有，拿在手里时用：grip 是握柄的中点在模型里的高度（米），这一点对准手心；
   * scale 是放大倍数，原始模型拿在这些人物手里显得太长。
   */
  held?: { grip: number; scale: number };
}

const quaterniusLook = (scale: number, color: number, tilt = 0.16): ItemLook => ({
  scale, tint: [1.08, 1.08, 1.08], color, tilt,
});
const COMMON_GLOW = 0xc5bd95;
const FINE_GLOW = 0x89cd99;
const RARE_GLOW = 0x7dbdeb;
const ITEM_LOOKS: Partial<Record<ItemId, ItemLook>> = {
  gold: { scale: 4, tint: [1.1, 1.1, 1.1], color: 0xffcf4a },
  potion: { scale: 3, tint: [1.15, 1.15, 1.15], color: 0xff5a5a },
  sword: { scale: 1.2, tint: [1.1, 1.1, 1.1], color: 0x9fd8ff, tilt: 1.05, held: { grip: -0.04, scale: 0.85 } },
  pistol_1: { scale: 2, tint: [1, 1, 1], color: COMMON_GLOW, tilt: 1.4, held: { grip: 0, scale: 1 } },
  rations: quaterniusLook(2.2, COMMON_GLOW),
  concentrated_potion: quaterniusLook(2.8, FINE_GLOW),
  treasure_scroll: quaterniusLook(2.4, FINE_GLOW),
  fire_resist_potion: quaterniusLook(2.8, FINE_GLOW),
  refined_iron: quaterniusLook(2, COMMON_GLOW),
  guard_bone: quaterniusLook(2, FINE_GLOW),
  rift_crystal: quaterniusLook(2, FINE_GLOW),
  dragon_ember: quaterniusLook(2, RARE_GLOW),
  axe_1: { ...quaterniusLook(1.2, COMMON_GLOW, 0.96), held: { grip: 0, scale: 1 } },
  hammer_1: { ...quaterniusLook(1.05, COMMON_GLOW, 0.92), held: { grip: 0, scale: 1 } },
  shield_1: quaterniusLook(1.3, COMMON_GLOW, 0.12),
  greater_potion: quaterniusLook(3, FINE_GLOW),
  carrot: quaterniusLook(1, COMMON_GLOW, 0.36),
  iron_key: quaterniusLook(4.5, COMMON_GLOW, 0.55),
  old_book: quaterniusLook(2, COMMON_GLOW, 0.24),
  scroll: quaterniusLook(2.2, COMMON_GLOW, 0.42),
  bottle: quaterniusLook(1.6, COMMON_GLOW),
  pouch: quaterniusLook(2.4, COMMON_GLOW),
  rope: quaterniusLook(0.9, COMMON_GLOW, 0.1),
  whetstone: quaterniusLook(0.5, COMMON_GLOW, 0.08),
  candle: quaterniusLook(2.1, COMMON_GLOW),
  wooden_bucket: quaterniusLook(1.25, COMMON_GLOW, 0.08),
  mug: quaterniusLook(2.7, COMMON_GLOW),
  cutlery: quaterniusLook(2, COMMON_GLOW, 0.72),
  adventurer_bag: quaterniusLook(0.75, COMMON_GLOW, 0.08),
  coin_relic: quaterniusLook(2, FINE_GLOW, 0.1),
  gold_key: quaterniusLook(4.5, FINE_GLOW, 0.55),
  chalice: quaterniusLook(2.2, FINE_GLOW),
  spellbook: quaterniusLook(1.7, FINE_GLOW, 0.24),
  small_bottles: quaterniusLook(2.5, FINE_GLOW),
  chain: quaterniusLook(0.55, FINE_GLOW, 0.08),
  torch: quaterniusLook(0.9, FINE_GLOW, 0.64),
  metal_bucket: quaterniusLook(1.2, FINE_GLOW, 0.08),
  iron_pot: quaterniusLook(1.1, FINE_GLOW, 0.08),
  bronze_vase: quaterniusLook(0.85, FINE_GLOW, 0.08),
  sealed_scroll: quaterniusLook(2.2, RARE_GLOW, 0.42),
  royal_vase: quaterniusLook(1.1, RARE_GLOW, 0.08),
  battle_sigil: quaterniusLook(3.4, FINE_GLOW, 0.22),
};

function itemLook(id: ItemId): ItemLook {
  const original = ITEM_LOOKS[id];
  if (original) return original;
  const def = ITEMS[id];
  const held = def.weapon?.kind === 'blade' ? { grip: 0, scale: 1 } :
    def.weapon?.kind === 'axe' ? { grip: 0, scale: 1 } :
      def.weapon?.kind === 'hammer' || def.weapon?.kind === 'pistol' ? { grip: 0, scale: 1 } : undefined;
  return { scale: def.weapon ? 1.2 : def.slot === 'chest' || def.slot === 'offHand' ? 1.6 : 2.8,
    tint: equipmentTint(id), color: { common: COMMON_GLOW, fine: FINE_GLOW, rare: RARE_GLOW, legendary: 0xffaf42 }[def.quality],
    tilt: def.weapon ? 0.94 : 0.16, held };
}

/** 一种物品的模型。所有同种的掉落物共用它的几何体和材质。 */
export interface ItemModel {
  /** 掉在地上时的样子：已经放大、摆好角度，底部贴着地面，水平方向以自己的中心为原点。 */
  object: THREE.Object3D;
  /** 放大之后的高度。 */
  height: number;
  /** 只有武器有：拿在手里时的样子，握柄的中点在原点，剑身沿 Y 轴。 */
  held?: { object: THREE.Object3D; edge: WeaponEdge };
  source: THREE.Object3D;
}

/** 加载成功的物品模型。缺了哪个，哪种物品就用小方块代替。 */
export type ItemAssets = Partial<Record<ItemId, ItemModel>>;

const loader = new GLTFLoader();
const loads = new WeakMap<ItemAssets, Map<ItemId, Promise<ItemModel | null>>>();
const wearers = new WeakMap<ItemAssets, ModelSubscriptions<ItemId, ItemModel>>();
const fileLoads = new Map<string, Promise<THREE.Object3D>>();

function loadFile(file: string): Promise<THREE.Object3D> {
  let pending = fileLoads.get(file);
  if (!pending) {
    pending = loadModelSource(loader, file).then(({ scene }) => scene).catch((err: unknown) => {
      // 短暂断网不能把失败结果永久留在共享缓存里；下一次进入视野时应当重新请求。
      fileLoads.delete(file);
      throw err;
    });
    fileLoads.set(file, pending);
  }
  return pending;
}

function cloneModel(source: THREE.Object3D): THREE.Object3D {
  let skinned = false;
  source.traverse(child => { if ((child as THREE.SkinnedMesh).isSkinnedMesh) skinned = true; });
  return skinned ? cloneSkinned(source) : source.clone(true);
}

async function itemSource(id: ItemId): Promise<THREE.Object3D> {
  const ref = itemModelRef(id);
  const scene = await loadFile(ref.file);
  if (!ref.parts) return cloneModel(scene);
  const selected = ref.parts.map(part => {
    const node = scene.getObjectByName(part);
    if (!node) throw new Error(`${ref.file} 缺少 ${part}`);
    return node;
  });
  return new THREE.Group().add(...selected.map(cloneModel));
}

/** 新装备第一次进入视野或试穿时才下载，同种物品共享一次请求。 */
export function loadItemModel(assets: ItemAssets, id: ItemId): Promise<ItemModel | null> {
  if (assets[id]) return Promise.resolve(assets[id]!);
  let pending = loads.get(assets);
  if (!pending) loads.set(assets, pending = new Map());
  const existing = pending.get(id);
  if (existing) return existing;
  const loading = itemSource(id).then((source) => {
    const look = itemLook(id);
    const def = ITEMS[id];
    const enchantment = weaponEnchantment(id);
    const materials = new Map<THREE.Material, THREE.Material>();
    source.traverse(child => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      const originals = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const copies = originals.map(original => {
        let copy = materials.get(original);
        if (!copy) {
          copy = original.clone();
          const standard = copy as THREE.MeshStandardMaterial;
          if (def.material) {
            tintOutfitMaterial(standard, id);
          } else if (standard.color && !isOutfitSkinMaterial(standard.name)) {
            standard.color.multiply(new THREE.Color().setRGB(...look.tint));
            // 只照亮刃口和金属分区，木柄、皮带保留素材原貌。
            if (enchantment && standard.metalness > .35) {
              standard.emissive.setHex(enchantment.color);
              standard.emissiveIntensity = def.quality === 'legendary' ? .45 : .22;
            }
          }
          materials.set(original, copy);
        }
        return copy;
      });
      mesh.material = Array.isArray(mesh.material) ? copies : copies[0]!;
    });
    const placed = cloneModel(source);
    placed.scale.setScalar(look.scale);
    placed.rotation.z = look.tilt ?? 0;
    placed.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(placed);
    const height = box.max.y - box.min.y;
    if (!(height > 0)) throw new Error('模型没有高度');
    placed.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    const model: ItemModel = { object: new THREE.Group().add(placed), height, source };
    if (look.held) {
      const held = cloneModel(source);
      held.scale.setScalar(look.held.scale);
      held.position.y = -look.held.grip * look.held.scale;
      const object = new THREE.Group().add(held);
      held.updateMatrix();
      const ends = source.userData.cuttingEdge as [number[], number[]] | undefined;
      const reach = box.setFromObject(object).max.y;
      // 直刃武器沿 Y 轴；斧头由生成脚本记录侧向刃口，拖尾才不会画到斧柄上。
      const edge = ends ? {
        inner: new THREE.Vector3().fromArray(ends[0]).applyMatrix4(held.matrix),
        tip: new THREE.Vector3().fromArray(ends[1]).applyMatrix4(held.matrix),
      } : { inner: new THREE.Vector3(0, reach * 0.32, 0), tip: new THREE.Vector3(0, reach, 0) };
      model.held = { object, edge };
    }
    return assets[id] = model;
  }).catch((err: unknown) => {
    pending.delete(id);
    console.warn('物品模型加载失败', id, err);
    return null;
  });
  pending.set(id, loading);
  void loading.then(model => { if (model) wearers.get(assets)?.ready(id, model); });
  return loading;
}

export function watchItemModel(assets: ItemAssets, id: ItemId, show: (model: ItemModel) => void): (() => void) | undefined {
  const cached = assets[id];
  if (cached) { show(cached); return; }
  let subscriptions = wearers.get(assets);
  if (!subscriptions) {
    subscriptions = new ModelSubscriptions(item => loadItemModel(assets, item));
    wearers.set(assets, subscriptions);
  }
  return subscriptions.watch(id, model => { if (model) show(model); });
}

export async function loadItemAssets(): Promise<ItemAssets> {
  const assets: ItemAssets = {};
  await Promise.all((['gold', 'potion', 'sword'] as const).map(id => loadItemModel(assets, id)));
  return assets;
}

let heldFallbackGeometry: THREE.BoxGeometry | undefined;

/**
 * 做一件拿在手里的武器，放到人物右手的 Weapon_R 节点下面用。
 * 握住的地方在原点，剑身沿 Y 轴。模型没加载成功时用一根细长的方块代替。
 */
export function createHeldWeapon(item: ItemId, assets: ItemAssets): THREE.Object3D {
  const held = assets[item]?.held;
  if (held) return held.object.clone();
  if (ITEMS[item].weapon?.kind === 'pistol' || ITEMS[item].quality === 'legendary') return new THREE.Group();
  heldFallbackGeometry ??= new THREE.BoxGeometry(0.07, 0.95, 0.025).translate(0, 0.38, 0);
  const mesh = new THREE.Mesh(heldFallbackGeometry, fallbackMaterial(item));
  mesh.castShadow = true;
  return mesh;
}

const FALLBACK_SIZE = 0.45;
/** 物品悬在离地这么高的地方，上下轻轻浮动，并且慢慢旋转。 */
const HOVER_HEIGHT = 0.12;
const BOB_HEIGHT = 0.06;
const BOB_SPEED = 2.6;
const SPIN_SPEED = 1.4;
/** 刚出现时从小变大“弹”出来，持续这么久。 */
const POP_SECONDS = 0.3;
const GLOW_RADIUS = 0.75;
const LABEL_GAP = 0.4;

let fallbackGeometry: THREE.OctahedronGeometry | undefined;
let glowGeometry: THREE.CircleGeometry | undefined;
let glowTexture: THREE.CanvasTexture | undefined;
const fallbackMaterials = new Map<ItemId, THREE.MeshStandardMaterial>();
const glowMaterials = new Map<ItemId, THREE.MeshBasicMaterial>();

/** 一张中间亮、边缘淡出的圆形贴图，所有光晕共用。 */
function createGlowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
  gradient.addColorStop(0.45, 'rgba(255, 255, 255, 0.35)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function glowMaterial(item: ItemId): THREE.MeshBasicMaterial {
  let material = glowMaterials.get(item);
  if (!material) {
    glowTexture ??= createGlowTexture();
    material = new THREE.MeshBasicMaterial({
      color: itemLook(item).color,
      map: glowTexture,
      transparent: true,
      depthWrite: false,
    });
    glowMaterials.set(item, material);
  }
  return material;
}

function fallbackMaterial(item: ItemId): THREE.MeshStandardMaterial {
  let material = fallbackMaterials.get(item);
  if (!material) {
    const def = ITEMS[item];
    const metal = def.weapon || def.material === 'plate' || item === 'gold';
    material = new THREE.MeshStandardMaterial({
      color: itemLook(item).color, metalness: metal ? 0.8 : 0, roughness: metal ? 0.29 : def.usable ? 0.5 : 0.72,
    });
    fallbackMaterials.set(item, material);
  }
  return material;
}

/** 物品头顶显示的文字：金币总是带数量，其他物品只有一堆里不止一个时才带。 */
function labelText(item: ItemId, count: number): string {
  const name = ITEMS[item].name;
  return item === 'gold' || count > 1 ? `${name} ×${count}` : name;
}

/**
 * 地上的一堆物品：模型、脚下的光晕和头顶的名字。
 * 它不会移动，位置在创建时就定了；几何体和材质都是共用的，销毁时不需要释放。
 */
export class DropView {
  readonly root = new THREE.Group();
  readonly x: number;
  readonly z: number;
  readonly item: ItemId;
  readonly count: number;
  /** 物品顶端离地的高度，点选时用它确定范围。 */
  height: number;
  private readonly body = new THREE.Group();
  private readonly label: CSS2DObject;
  private readonly phase: number;
  private readonly publicAt?: number;
  private readonly reservedFor?: { characterId: number; until: number };
  private readonly text: string;
  private age = 0;
  private disposed = false;

  constructor(info: DropInfo, assets: ItemAssets, reflections: WorldReflections) {
    this.x = info.x;
    this.z = info.z;
    this.item = info.item;
    this.count = info.count;
    this.publicAt = info.publicAt;
    this.reservedFor = info.reservedFor;
    this.text = labelText(info.item, info.count);
    // 按 id 错开，同时掉下来的几样东西不会整齐划一地浮动。
    this.phase = info.id * 1.7;

    const model = assets[info.item];
    if (model) {
      this.body.add(model.object.clone());
      this.height = model.height + HOVER_HEIGHT;
    } else {
      // 新枪械加载前保留拾取标签与光晕，不能用程序化网格冒充原素材。
      if (ITEMS[info.item].weapon?.kind !== 'pistol' && ITEMS[info.item].quality !== 'legendary') {
        fallbackGeometry ??= new THREE.OctahedronGeometry(FALLBACK_SIZE / 2);
        const mesh = new THREE.Mesh(fallbackGeometry, fallbackMaterial(info.item));
        mesh.position.y = FALLBACK_SIZE / 2;
        mesh.castShadow = true;
        this.body.add(mesh);
      }
      this.height = FALLBACK_SIZE + HOVER_HEIGHT;
      void loadItemModel(assets, info.item).then(asset => {
        if (!asset || this.disposed) return;
        this.body.clear().add(asset.object.clone());
        reflections.lightItem(this.body);
        this.height = asset.height + HOVER_HEIGHT;
        this.label.position.y = this.height + LABEL_GAP;
      });
    }
    reflections.lightItem(this.body);
    this.body.rotation.y = this.phase;
    this.body.scale.setScalar(0.01);

    glowGeometry ??= new THREE.CircleGeometry(GLOW_RADIUS, 24).rotateX(-Math.PI / 2);
    const glow = new THREE.Mesh(glowGeometry, glowMaterial(info.item));
    glow.position.y = 0.04;

    const element = document.createElement('div');
    element.className = `drop-label ${info.item}`;
    element.dataset.quality = ITEMS[info.item].quality;
    element.textContent = this.text;
    this.label = new CSS2DObject(element);
    this.label.position.set(0, this.height + LABEL_GAP, 0);

    this.root.add(this.body, glow, this.label);
    this.root.position.set(info.x, 0, info.z);
  }

  update(dt: number, serverTime: number): void {
    this.age += dt;
    const t = Math.min(1, this.age / POP_SECONDS);
    // 先冲过头一点再收回来。
    const pop = 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
    this.body.scale.setScalar(Math.max(0.01, pop));
    this.body.position.y = HOVER_HEIGHT + Math.sin(this.age * BOB_SPEED + this.phase) * BOB_HEIGHT;
    this.body.rotation.y += dt * SPIN_SPEED;
    if (this.publicAt !== undefined || this.reservedFor !== undefined) {
      const left = this.reservedFor ? this.reservedFor.until - serverTime : 0;
      const text = left > 0 ? `${this.text} · 仅归属人可拾取 ${Math.ceil(left / 1000)} 秒`
        : this.publicAt !== undefined && serverTime < this.publicAt ? `${this.text} · 优先拾取` : this.text;
      if (this.label.element.textContent !== text) this.label.element.textContent = text;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.root.removeFromParent();
    this.label.element.remove();
  }
}
