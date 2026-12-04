import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { defaultAppearance } from '@mmo/shared';
import type { ItemId } from '@mmo/shared';
import { CharacterAssets, EntityView } from '../src/entities';
import { BASE_BODY_LAYERS, BASE_OUTFIT_SLOTS, baseOutfitRef, wornModelRef } from '../src/equipmentModels';

class ElementStub {
  style = {}; classList = { toggle() {}, add() {}, remove() {} }; parentNode = null;
  ownerDocument = { defaultView: { Element: ElementStub } };
  setAttribute() {} append() {} appendChild() {} remove() {}
}
beforeEach(() => vi.stubGlobal('document', { createElement: () => new ElementStub(), createTextNode: (data: string) => ({ data }) }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function model() { return { scene: new THREE.Group(), height: 1.8, animations: [] as THREE.AnimationClip[] }; }

function fixture() {
  const body = model(), base = model(), bone = new THREE.Bone(); bone.name = 'root'; body.scene.add(bone);
  for (const name of BASE_BODY_LAYERS) {
    const material = new THREE.MeshStandardMaterial(); material.name = name;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material); mesh.name = name; body.scene.add(mesh);
  }
  function part(scene: THREE.Object3D, name: string, missingBone = false) {
    const group = new THREE.Group(); group.name = name; scene.add(group);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0], 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
    const material = new THREE.MeshStandardMaterial(); material.name = 'MI_Peasant';
    const mesh = new THREE.SkinnedMesh(geometry, material), sourceBone = new THREE.Bone();
    sourceBone.name = missingBone ? 'missing' : 'root';
    mesh.bind(new THREE.Skeleton([sourceBone])); group.add(mesh);
    return { geometry, material };
  }
  for (const slot of BASE_OUTFIT_SLOTS) part(base.scene, baseOutfitRef('male', slot).parts[0]!);
  const assets = new CharacterAssets();
  vi.spyOn(assets, 'cached').mockImplementation(() => ({ model: body, hair: null, anchor: 'male', base }));
  vi.spyOn(assets, 'cachedEquipment').mockReturnValue(null);
  const load = vi.spyOn(assets, 'loadEquipment').mockResolvedValue(null);
  function gear(id: ItemId, missingBone = false) {
    const source = model(), ref = wornModelRef(id, 'male')!;
    const resources = ref.parts.map(name => part(source.scene, name, missingBone));
    return { source: { model: source, parts: ref.parts, covers: ref.covers }, resources };
  }
  function create() {
    return new EntityView({ id: 1, kind: 'player', name: '换装验证', hp: 100, maxHp: 100, appearance: defaultAppearance('male') }, true, assets, {});
  }
  return { body, base, assets, load, gear, create };
}

function baseVisible(view: EntityView, slot: string) { return view.root.getObjectByName(`base_Outfit_${slot}`)?.visible; }
function bodyVisible(view: EntityView, layer: string) {
  return (view.root.getObjectByName(layer) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material.visible;
}
async function settled() { await Promise.resolve(); await Promise.resolve(); }

describe('基础衣物与服务器装备的显示分层', () => {
  it('基础衣物没有装备属性；穿胸甲不会隐藏完整手臂，卸装恢复农夫服', async () => {
    const f = fixture(), view = f.create();
    expect(view.equipmentCount).toBe(0);
    for (const slot of BASE_OUTFIT_SLOTS) expect(baseVisible(view, slot)).toBe(true);
    for (const layer of BASE_BODY_LAYERS) expect(bodyVisible(view, layer)).toBe(false);
    f.load.mockResolvedValue(f.gear('plate_chest_1').source);
    view.setEquipment({ chest: 'plate_chest_1' });
    expect(baseVisible(view, 'chest')).toBe(true);
    await settled();
    expect(baseVisible(view, 'chest')).toBe(false);
    expect(baseVisible(view, 'hands')).toBe(true);
    expect(view.root.getObjectByName('item_plate_chest_1')).toBeDefined();
    view.setEquipment({});
    expect(baseVisible(view, 'chest')).toBe(true);
    expect(view.equipmentCount).toBe(0);
    view.dispose();
  });

  it('基础部件缺失只恢复对应身体；装备缺骨骼时保留衣物，不隐藏手脚', async () => {
    const f = fixture(); f.base.scene.getObjectByName('Outfit_hands')!.removeFromParent();
    const view = f.create();
    for (const layer of ['UpperSleeves', 'LowerSleeves', 'Hands']) expect(bodyVisible(view, layer)).toBe(true);
    f.load.mockResolvedValue(f.gear('plate_chest_1', true).source);
    view.setEquipment({ chest: 'plate_chest_1' }); await settled();
    expect(baseVisible(view, 'chest')).toBe(true);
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
    expect(baseVisible(view, 'chest')).toBe(true);
    view.dispose();
  });

  it('胸甲缺少肩甲时整件拒绝挂载，手套加载失败仍保留基础袖子和双手', async () => {
    const f = fixture(), view = f.create(), chest = f.gear('plate_chest_2');
    chest.source.model.scene.getObjectByName('Outfit_shoulders_spike')!.removeFromParent();
    f.load.mockImplementation(async item => item === 'plate_chest_2' ? chest.source : null);
    view.setEquipment({ chest: 'plate_chest_2', hands: 'plate_hands_2' }); await settled();
    expect(view.root.getObjectByName('item_plate_chest_2')).toBeUndefined();
    expect(baseVisible(view, 'chest')).toBe(true);
    expect(baseVisible(view, 'hands')).toBe(true);
    view.dispose();
  });

  it('基础衣物重试晚到时仍服从当前装备，不覆盖已完成的换装', async () => {
    const f = fixture();
    vi.mocked(f.assets.cached).mockReturnValue({ model: f.body, hair: null, anchor: 'male', base: null });
    let finish!: (outfit: { model: typeof f.body; hair: null; anchor: string; base: typeof f.base }) => void;
    vi.spyOn(f.assets, 'load').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const source = f.gear('plate_chest_1').source;
    vi.mocked(f.assets.cachedEquipment).mockReturnValue(source);
    const view = f.create();
    expect(bodyVisible(view, 'Shirt')).toBe(true);
    view.setEquipment({ chest: 'plate_chest_1' });
    finish({ model: f.body, hair: null, anchor: 'male', base: f.base }); await settled();
    expect(baseVisible(view, 'chest')).toBe(false);
    expect(baseVisible(view, 'hands')).toBe(true);
    expect(view.root.getObjectByName('item_plate_chest_1')).toBeDefined();
    view.dispose();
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
