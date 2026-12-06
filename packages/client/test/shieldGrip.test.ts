import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { defaultAppearance } from '@mmo/shared';
import type { ItemId } from '@mmo/shared';
import { CharacterAssets, EntityView } from '../src/entities';
import { createShieldMount, ShieldGripPose } from '../src/shieldGrip';
import * as drops from '../src/drops';
import type { ItemAssets, ItemModel } from '../src/drops';

class ElementStub {
  style = {}; classList = { toggle() {} }; parentNode = null;
  ownerDocument = { defaultView: { Element: ElementStub } };
  setAttribute() {} append() {} appendChild() {} remove() {}
}
const views: EntityView[] = [];
beforeEach(() => vi.stubGlobal('document', { createElement: () => new ElementStub(), createTextNode: (data: string) => ({ data }) }));
afterEach(() => {
  for (const view of views.splice(0)) view.dispose();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

function body() {
  const scene = new THREE.Group(), hand = new THREE.Bone(), arm = new THREE.Bone(), socket = new THREE.Object3D();
  arm.name = 'arm'; hand.name = 'hand_l'; socket.name = 'Shield_L';
  scene.add(arm); arm.add(hand); hand.add(socket);
  const pose: Record<string, number[]> = {};
  for (const side of ['l', 'r']) for (const finger of ['index', 'middle', 'ring', 'pinky', 'thumb']) for (let joint = 1; joint <= 3; joint++) {
    const bone = new THREE.Bone(); bone.name = `${finger}_0${joint}_${side}`; hand.add(bone);
    if (side === 'l') pose[bone.name] = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, 1).toArray();
  }
  socket.userData.shieldGripPose = pose;
  const animations = Object.entries({ Idle_Loop: .2, Jog_Fwd_Loop: .4, Sword_Attack: .7, Sword_Idle: .2, Death01: -.5 }).map(([name, value]) =>
    new THREE.AnimationClip(name, 1, [
      new THREE.QuaternionKeyframeTrack('index_01_l.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
      new THREE.NumberKeyframeTrack('arm.rotation[z]', [0, 1], [value, value]),
    ]));
  return { scene, animations, height: 1.8 };
}

function shield(): ItemModel {
  const source = new THREE.Group();
  source.userData.shieldGrip = { position: [.12, .06, -.08], rotation: [0, 0, 0, 1] };
  const child = new THREE.Object3D(); child.name = '原盾牌'; child.scale.setScalar(.39); child.position.set(.2, .3, .4);
  source.add(child);
  return { source, object: new THREE.Group(), height: .78 };
}

function fixture() {
  const model = body(), assets = new CharacterAssets(), items: ItemAssets = {};
  vi.spyOn(assets, 'cached').mockReturnValue({ model, hair: null, anchor: 'male' });
  const view = new EntityView({ id: 1, kind: 'player', name: '持盾验证', hp: 100, maxHp: 100, appearance: defaultAppearance('male') }, true, assets, items);
  views.push(view);
  const pending: Array<{ id: ItemId; finish: (model: ItemModel | null) => void }> = [];
  vi.spyOn(drops, 'watchItemModel').mockImplementation((_cache, id, show) => {
    const cached = items[id];
    if (cached) show(cached);
    else pending.push({ id, finish: model => { if (model) { items[id] = model; show(model); } } });
    return undefined;
  });
  const advance = (seconds: number) => { for (let i = 0; i < Math.ceil(seconds * 60); i++) view.update(1 / 60); };
  const finger = () => view.root.getObjectByName('index_01_l')!;
  return { model, view, items, pending, advance, finger };
}
async function settled() { await Promise.resolve(); await Promise.resolve(); }

describe('真实盾牌握点', () => {
  it('握把对准手心，体型缩放和原模型节点的量化变换都被保留', () => {
    const { source } = shield();
    source.userData.shieldGrip.rotation = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, .8).toArray();
    const parent = new THREE.Object3D(); parent.position.set(3, 4, 5); parent.rotation.z = .7;
    const mount = createShieldMount(source, .76)!; parent.add(mount); parent.updateMatrixWorld(true);
    const cloned = mount.children[0]!.children[0]!;
    const actual = new THREE.Vector3().fromArray(source.userData.shieldGrip.position).applyMatrix4(cloned.matrixWorld);
    expect(actual.distanceTo(parent.getWorldPosition(new THREE.Vector3()))).toBeLessThan(1e-7);
    expect(cloned.children[0]!.scale.toArray()).toEqual([.39, .39, .39]);
    expect(cloned.children[0]!.position.toArray()).toEqual([.2, .3, .4]);
    expect(source.parent).toBeNull();
    expect(source.position.length()).toBe(0);
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion().fromArray(source.userData.shieldGrip.rotation))
      .transformDirection(cloned.matrixWorld);
    expect(normal.distanceTo(new THREE.Vector3(0, 0, 1).transformDirection(parent.matrixWorld))).toBeLessThan(1e-7);
  });

  it('数据不完整时不挂到错误的手腕位置，也不套用部分手型', () => {
    const model = body(); delete model.scene.getObjectByName('Shield_L')!.userData.shieldGripPose.thumb_03_l;
    expect(ShieldGripPose.fromModel(model.scene)).toBeNull();
    const { source } = shield(); source.userData.shieldGrip.position[0] = NaN;
    expect(createShieldMount(source, 1)).toBeNull();
    delete source.userData.shieldGrip;
    expect(createShieldMount(source, 1)).toBeNull();
  });
});

describe('左手握持局部姿态', () => {
  it.each([60, 15])('%i FPS 静止轨道不累计旋转，卸下恢复动画，右手和手臂不受影响', fps => {
    const model = body(), pose = ShieldGripPose.fromModel(model.scene)!, mixer = new THREE.AnimationMixer(model.scene);
    mixer.clipAction(model.animations[0]!).play(); mixer.update(0);
    const finger = model.scene.getObjectByName('index_01_l')!, right = model.scene.getObjectByName('index_01_r')!;
    for (let frame = 0; frame < fps * 10; frame++) {
      pose.restore(); mixer.update(1 / fps); pose.apply(1 / fps, true, .15);
      if (frame > fps) expect(finger.rotation.y).toBeCloseTo(1);
      expect(right.rotation.y).toBe(0);
      expect(model.scene.getObjectByName('arm')!.rotation.z).toBeCloseTo(.2);
    }
    pose.restore(); mixer.update(.075); pose.apply(.075, false, .15);
    expect(finger.rotation.y).toBeCloseTo(.5);
    pose.restore(); mixer.update(.075); pose.apply(.075, false, .15);
    expect(finger.rotation.y).toBeCloseTo(0);
    mixer.stopAllAction();
  });

  it('实际挂载后才握拳；移动、攻击、倒地和复活仍播放身体动作', async () => {
    const f = fixture(); f.view.setEquipment({ offHand: 'shield_2' }); f.advance(.4);
    expect(f.finger().rotation.y).toBe(0);
    f.pending[0]!.finish(shield()); await settled(); f.advance(.3);
    expect(f.finger().rotation.y).toBeCloseTo(1);
    expect(f.view.root.getObjectByName('item_shield_2')!.parent!.name).toBe('Shield_L');
    f.view.setPose(0, 1, true); f.advance(.3);
    expect(f.view.root.getObjectByName('arm')!.rotation.z).toBeCloseTo(.4);
    expect(f.finger().rotation.y).toBeCloseTo(1);
    f.view.setPose(0, 1, false); f.items.sword = shield(); f.view.setEquipment({ mainHand: 'sword', offHand: 'shield_2' });
    f.view.attack(0, 1); f.advance(.3);
    expect(f.view.root.getObjectByName('arm')!.rotation.z).toBeCloseTo(.7);
    f.view.setDead(true); f.advance(2);
    expect(f.view.root.getObjectByName('arm')!.rotation.z).toBeCloseTo(-.5);
    expect(f.finger().rotation.y).toBeCloseTo(1);
    f.view.setDead(false); f.advance(.3);
    f.view.setEquipment({}); f.advance(.3);
    expect(f.finger().rotation.y).toBeCloseTo(0);
    expect(f.view.root.getObjectByName('item_shield_2')).toBeUndefined();
  });

  it('快速 A→B→A 换盾与卸下时，迟到请求不能重复挂载或重新握拳', async () => {
    const f = fixture();
    for (const offHand of ['shield_1', 'shield_2', 'shield_1'] as const) f.view.setEquipment({ offHand });
    f.pending[2]!.finish(shield()); await settled();
    f.pending[0]!.finish(shield()); f.pending[1]!.finish(shield()); await settled();
    expect(f.view.root.getObjectByName('Shield_L')!.children.map(n => n.name)).toEqual(['item_shield_1']);
    f.advance(.3); f.view.setEquipment({ offHand: 'shield_3' }); f.view.setEquipment({});
    f.pending[3]!.finish(shield()); await settled(); f.advance(.3);
    expect(f.view.root.getObjectByName('Shield_L')!.children).toHaveLength(0);
    expect(f.finger().rotation.y).toBeCloseTo(0);
  });

  it('换体型与销毁后旧加载结果不会挂到新骨架上', async () => {
    const f = fixture(); f.view.setEquipment({ offHand: 'shield_2' });
    f.view.setAppearance(defaultAppearance('male', 'teen'));
    f.pending[0]!.finish(shield()); await settled();
    expect(f.view.root.getObjectByName('item_shield_2')).toBeUndefined();
    f.pending[1]!.finish(shield()); await settled(); f.advance(.3);
    expect(f.finger().rotation.y).toBeCloseTo(1);
    f.view.setEquipment({ offHand: 'shield_3' }); f.view.dispose();
    f.pending[2]!.finish(shield()); await settled();
    expect(f.view.root.getObjectByName('item_shield_3')).toBeUndefined();
    expect(f.model.scene.getObjectByName('index_01_l')!.rotation.y).toBe(0);
  });
});
