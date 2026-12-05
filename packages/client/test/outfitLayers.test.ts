import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { defaultAppearance, SKIN_TONES } from '@mmo/shared';
import type { Equipment, ItemId } from '@mmo/shared';
import { CharacterAssets, EntityView } from '../src/entities';
import { BASE_BODY_LAYERS, wornModelRef } from '../src/equipmentModels';

class ElementStub {
  style = {}; classList = { toggle() {}, add() {}, remove() {} }; parentNode = null;
  ownerDocument = { defaultView: { Element: ElementStub } };
  setAttribute() {} append() {} appendChild() {} remove() {}
}
beforeEach(() => vi.stubGlobal('document', { createElement: () => new ElementStub(), createTextNode: (data: string) => ({ data }) }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function model() { return { scene: new THREE.Group(), height: 1.8, animations: [] as THREE.AnimationClip[] }; }

function fixture() {
  const body = model(), skinMap = new THREE.Texture(), bone = new THREE.Bone(); bone.name = 'root'; body.scene.add(bone);
  // 皮肤材质排在旧衣物分区之后，验证贴图查找不依赖 GLB 内部遍历顺序。
  for (const name of [...BASE_BODY_LAYERS, 'Skin']) {
    const material = new THREE.MeshStandardMaterial(); material.name = name;
    if (name === 'Skin' || name === 'Hands') material.map = skinMap;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material); mesh.name = name; body.scene.add(mesh);
  }
  function part(scene: THREE.Object3D, name: string, missingBone = false) {
    const group = new THREE.Group(); group.name = name; scene.add(group);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0], 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
    const material = new THREE.MeshStandardMaterial(); material.name = 'MI_Knight_Cloth';
    const mesh = new THREE.SkinnedMesh(geometry, material), sourceBone = new THREE.Bone();
    sourceBone.name = missingBone ? 'missing' : 'root';
    mesh.bind(new THREE.Skeleton([sourceBone])); group.add(mesh);
    return { geometry, material };
  }
  const assets = new CharacterAssets();
  vi.spyOn(assets, 'cached').mockImplementation(() => ({ model: body, hair: null, anchor: 'male' }));
  vi.spyOn(assets, 'cachedEquipment').mockReturnValue(null);
  const load = vi.spyOn(assets, 'loadEquipment').mockResolvedValue(null);
  function gear(id: ItemId, missingBone = false) {
    const source = model(), ref = wornModelRef(id, 'male')!;
    const resources = ref.parts.map(name => part(source.scene, name, missingBone));
    return { source: { model: source, parts: ref.parts, covers: ref.covers }, resources };
  }
  function create(kind: 'player' | 'npc' = 'player') {
    return new EntityView({ id: 1, kind, name: '换装验证', hp: 100, maxHp: 100,
      appearance: { ...defaultAppearance('male'), skinTone: 'skin-3' } }, true, assets, {});
  }
  return { body, skinMap, assets, load, gear, create };
}

function bodyMaterial(view: EntityView, layer: string) {
  return (view.root.getObjectByName(layer) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material;
}
function bodyVisible(view: EntityView, layer: string) {
  return bodyMaterial(view, layer).visible;
}
async function settled() { await Promise.resolve(); await Promise.resolve(); }

describe('基础身体与服务器装备的显示分层', () => {
  it('新角色直接显示原皮肤；胸甲只遮躯干，卸装恢复完整基础身体', async () => {
    const f = fixture(), view = f.create();
    expect(view.equipmentCount).toBe(0);
    for (const layer of [...BASE_BODY_LAYERS, 'Skin']) {
      const material = bodyMaterial(view, layer);
      expect(material.visible).toBe(true);
      expect(material.map).toBe(f.skinMap);
      expect(material.color.getHex()).toBe(SKIN_TONES['skin-3'].tint);
      expect(material.roughness).toBe(.5);
      expect(material.metalness).toBe(0);
    }
    f.load.mockResolvedValue(f.gear('plate_chest_1').source);
    view.setEquipment({ chest: 'plate_chest_1' });
    expect(bodyVisible(view, 'Shirt')).toBe(true);
    await settled();
    expect(bodyVisible(view, 'Shirt')).toBe(false);
    for (const layer of ['UpperSleeves', 'LowerSleeves', 'Hands']) {
      expect(bodyVisible(view, layer)).toBe(true);
      expect(bodyMaterial(view, layer).color.getHex()).toBe(SKIN_TONES['skin-3'].tint);
    }
    expect(view.root.getObjectByName('item_plate_chest_1')).toBeDefined();
    view.setEquipment({});
    for (const layer of BASE_BODY_LAYERS) expect(bodyVisible(view, layer)).toBe(true);
    expect(view.equipmentCount).toBe(0);
    view.dispose();
  });

  it('装备缺骨骼时保留完整皮肤，不隐藏躯干或手脚', async () => {
    const f = fixture();
    const view = f.create();
    for (const layer of ['UpperSleeves', 'LowerSleeves', 'Hands']) expect(bodyVisible(view, layer)).toBe(true);
    f.load.mockResolvedValue(f.gear('plate_chest_1', true).source);
    view.setEquipment({ chest: 'plate_chest_1' }); await settled();
    for (const layer of BASE_BODY_LAYERS) expect(bodyVisible(view, layer)).toBe(true);
    expect(view.root.getObjectByName('item_plate_chest_1')).toBeUndefined();
    view.dispose();
  });

  it('快速 A→B→A 换装只挂最新结果，死亡掉装后迟到结果也不能回挂', async () => {
    const f = fixture(), view = f.create(), sourceA = f.gear('plate_chest_1').source, sourceB = f.gear('cloth_chest_1').source;
    const pending: Array<(source: typeof sourceA) => void> = [];
    f.load.mockImplementation(() => new Promise(resolve => pending.push(resolve)));
    view.setEquipment({ chest: 'plate_chest_1' }); view.setEquipment({ chest: 'cloth_chest_1' }); view.setEquipment({ chest: 'plate_chest_1' });
    pending[2]!(sourceA); await settled(); pending[0]!(sourceA); pending[1]!(sourceB); await settled();
    const armor: THREE.Object3D[] = []; view.root.traverse(node => { if (node.name.startsWith('item_')) armor.push(node); });
    expect(armor.map(node => node.name)).toEqual(['item_plate_chest_1']);
    view.setEquipment({ chest: 'cloth_chest_1' }); view.setDead(true); view.setEquipment({});
    pending[3]!(sourceB); await settled();
    expect(view.root.getObjectByName('item_cloth_chest_1')).toBeUndefined();
    view.setDead(false);
    for (const layer of BASE_BODY_LAYERS) expect(bodyVisible(view, layer)).toBe(true);
    view.dispose();
  });

  it('胸甲缺少肩甲时整件拒绝挂载，手套加载失败仍保留完整手臂和双手', async () => {
    const f = fixture(), view = f.create(), chest = f.gear('plate_chest_2');
    chest.source.model.scene.getObjectByName('Outfit_shoulders_spike')!.removeFromParent();
    f.load.mockImplementation(async item => item === 'plate_chest_2' ? chest.source : null);
    view.setEquipment({ chest: 'plate_chest_2', hands: 'plate_hands_2' }); await settled();
    expect(view.root.getObjectByName('item_plate_chest_2')).toBeUndefined();
    for (const layer of BASE_BODY_LAYERS) expect(bodyVisible(view, layer)).toBe(true);
    view.dispose();
  });

  it('身体晚到时使用最新装备，不能恢复加载期间已卸下的物品', async () => {
    const f = fixture();
    vi.mocked(f.assets.cached).mockReturnValue(null);
    let finish!: (outfit: { model: typeof f.body; hair: null; anchor: string }) => void;
    vi.spyOn(f.assets, 'load').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const source = f.gear('plate_chest_1').source;
    vi.mocked(f.assets.cachedEquipment).mockReturnValue(source);
    const view = f.create();
    view.setEquipment({ chest: 'plate_chest_2' });
    view.setEquipment({});
    view.setEquipment({ chest: 'plate_chest_1' });
    finish({ model: f.body, hair: null, anchor: 'male' }); await settled();
    expect(bodyVisible(view, 'Shirt')).toBe(false);
    expect(bodyVisible(view, 'Hands')).toBe(true);
    expect(view.root.getObjectByName('item_plate_chest_1')).toBeDefined();
    expect(view.root.getObjectByName('item_plate_chest_2')).toBeUndefined();
    view.dispose();
  });

  it('混穿后逐部位卸装只恢复对应身体，全部卸下时皮肤完整', async () => {
    const f = fixture(), view = f.create();
    f.load.mockImplementation(async item => f.gear(item).source);
    const gear: Equipment = { chest: 'plate_chest_2', hands: 'leather_hands_1', legs: 'cloth_legs_1', feet: 'plate_feet_2' };
    view.setEquipment(gear); await settled();
    for (const layer of BASE_BODY_LAYERS) expect(bodyVisible(view, layer)).toBe(false);
    delete gear.hands;
    view.setEquipment(gear);
    for (const layer of ['UpperSleeves', 'LowerSleeves', 'Hands']) expect(bodyVisible(view, layer)).toBe(true);
    for (const layer of ['Shirt', 'Pants', 'Boots']) expect(bodyVisible(view, layer)).toBe(false);
    delete gear.legs;
    view.setEquipment(gear);
    expect(bodyVisible(view, 'Pants')).toBe(true);
    expect(bodyVisible(view, 'Boots')).toBe(false);
    view.setEquipment({});
    for (const layer of BASE_BODY_LAYERS) expect(bodyVisible(view, layer)).toBe(true);
    expect(view.equipmentCount).toBe(0);
    view.dispose();
  });

  it('修改肤色同步全身与被遮盖分区，换装和受击结束不会还原旧肤色；NPC 与源素材不变', async () => {
    const f = fixture(), view = f.create(), npc = f.create('npc');
    const npcShirt = bodyMaterial(npc, 'Shirt'), npcColor = npcShirt.color.getHex();
    expect(npcShirt.map).toBeNull();
    f.load.mockResolvedValue(f.gear('plate_chest_1').source);
    view.setEquipment({ chest: 'plate_chest_1' }); await settled();
    view.setAppearance({ ...view.characterAppearance, skinTone: 'skin-8' });
    view.setEquipment({});
    view.reactToHit(); view.update(.3);
    for (const layer of [...BASE_BODY_LAYERS, 'Skin']) {
      expect(bodyMaterial(view, layer).color.getHex()).toBe(SKIN_TONES['skin-8'].tint);
      expect(bodyMaterial(view, layer).map).toBe(f.skinMap);
      expect(bodyVisible(view, layer)).toBe(true);
    }
    expect(npcShirt.color.getHex()).toBe(npcColor);
    expect(npcShirt.map).toBeNull();
    const original = (f.body.scene.getObjectByName('Shirt') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material;
    expect(original.map).toBeNull();
    expect(original.color.getHex()).toBe(0xffffff);
    expect(original.userData.entitySkin).toBeUndefined();
    view.dispose(); npc.dispose();
  });

  it('切换体型和销毁使旧请求失效，释放实例不损坏共享源素材', async () => {
    const f = fixture(), view = f.create(), gear = f.gear('plate_chest_1');
    const dispose = vi.spyOn(gear.resources[0]!.material, 'dispose');
    const pending: Array<(value: typeof gear.source) => void> = [];
    f.load.mockImplementation(() => new Promise(resolve => pending.push(resolve)));
    view.setEquipment({ chest: 'plate_chest_1' });
    view.setAppearance(defaultAppearance('male', 'teen'));
    pending[0]!(gear.source); await settled();
    expect(view.root.getObjectByName('item_plate_chest_1')).toBeUndefined();
    pending[1]!(gear.source); await settled();
    expect(view.root.getObjectByName('item_plate_chest_1')).toBeDefined();
    view.setEquipment({ chest: 'plate_chest_2' }); view.dispose();
    pending[2]!(gear.source); await settled();
    expect(view.root.getObjectByName('item_plate_chest_2')).toBeUndefined();
    expect(dispose).not.toHaveBeenCalled();
  });
});
