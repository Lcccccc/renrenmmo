import { readFileSync } from 'node:fs';
import { AnimationClip, AnimationMixer, Object3D, SkinnedMesh, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { readCombatPack } from '../combatPack';
import { femaleShoulderFit, fitArmorMotion, splitMotionClips } from '../src/armorMotion';
import { fittedBodyFile, wornModelRef } from '../src/equipmentModels';
import { equipmentBindings, equipmentSkin } from '../src/skinnedEquipment';

const loader = new GLTFLoader().register(parser => {
  parser.loadTextureImage = async () => new Texture();
  return { name: 'motion-bones-only' };
});
const pack = readCombatPack();
const fromFile = (name: string) => readFileSync(new URL('../public/models/' + name, import.meta.url));
const parse = (data: Uint8Array) => loader.parseAsync(Uint8Array.from(data).buffer, '');
const feet = ['foot_l','ball_l','foot_r','ball_r'];

// 仅比较腿部姿态，专用握点在游戏装配武器时才挂到角色上。
function floorHeight(root: Object3D, clip: AnimationClip) {
  const mixer = new AnimationMixer(root);
  const action = mixer.clipAction(new AnimationClip(clip.name, clip.duration,
    clip.tracks.filter(t => /^(pelvis|thigh_[lr]|calf_[lr]|foot_[lr]|ball_[lr])\./.test(t.name))));
  const nodes = feet.map(name => root.getObjectByName(name)!);
  const y: number[] = [];
  action.play();
  for (let i = 0; i < clip.duration * 60; i++) {
    mixer.setTime(i / 60);
    root.updateMatrixWorld(true);
    y.push(Math.min(...nodes.map(n => n.matrixWorld.elements[13]!)));
  }
  action.stop();
  mixer.uncacheRoot(root);
  return y;
}

describe('女款成年体型适配外部动作', () => {
  for (const body of ['regular','superhero'] as const) {
    for (const kind of ['mage','staff','two-hand'] as const) {
      it.runIf(kind === 'mage' || pack.size > 0)(body + ' · ' + kind + ' 保留脚底轨迹与共享动作源', async () => {
        const name = 'human_female' + (body === 'regular' ? '_regular' : '') + '.glb';
        const path = kind + '/' + name;
        const { scene: source, animations } = await parse(kind === 'mage' ? fromFile(path) : pack.get(path)!);
        const { scene: target } = await parse(fromFile(fittedBodyFile('female', body)!));
        const socket = kind === 'staff' ? source.getObjectByName('StaffSocket')!.clone(false) : undefined;
        if (socket) target.getObjectByName('hand_r')!.add(socket);
        let count = 0;
        for (const clip of animations) {
          const hip = clip.tracks.find(t => t.name === 'pelvis.position');
          if (!hip) {
            expect(fitArmorMotion(clip, source, target) === clip).toBe(true);
            continue;
          }
          const original = hip.values.slice();
          const fingers = clip.tracks.filter(t => kind === 'staff' &&
            /^(index|middle|ring|pinky|thumb)_0[1-3]_r\.quaternion$/.test(t.name));
          const beforeGrip = fingers.map(t => t.values.slice());
          const fitted = fitArmorMotion(clip, source, target);
          expect(fitted !== clip).toBe(true);
          expect(fitArmorMotion(clip, source, target) === fitted).toBe(true);
          expect(fitted.name).toBe(clip.name);
          expect(fitted.duration).toBe(clip.duration);
          expect(hip.values).toEqual(original);
          expect(fitted.tracks.filter((t, i) => t.name !== 'pelvis.position' && t !== clip.tracks[i])
            .map(t => t.name)).toEqual(fingers.map(t => t.name));
          if (socket) {
            expect(fingers).toHaveLength(15);
            expect(fingers.map(t => t.values)).toEqual(beforeGrip);
            const split = splitMotionClips({ scene: source, animations: [fitted] });
            const upper = split.upper.get(clip.name)!;
            const grip = upper.tracks.filter(t => fingers.some(f => f.name === t.name));
            expect(grip).toHaveLength(15);
            expect(grip.every(t => fitted.tracks.includes(t))).toBe(true);
            const mixer = new AnimationMixer(target);
            const action = mixer.clipAction(new AnimationClip(clip.name, clip.duration, grip)).play();
            for (let i = 0; i < 10; i++) {
              mixer.setTime(clip.duration * i / 10);
              target.updateMatrixWorld(true);
              for (const f of ['thumb','index','middle','ring','pinky']) {
                const joint = target.getObjectByName(f + '_03_r')!;
                const point = socket.worldToLocal(joint.getWorldPosition(new Vector3()));
                // 木杖半径约 32 mm，指尖一节的骨心应贴在杖柄外。
                const radius = Math.hypot(point.x, point.z);
                expect(radius, clip.name + ' ' + f).toBeGreaterThan(.036);
                expect(radius, clip.name + ' ' + f).toBeLessThan(.050);
              }
            }
            action.stop();
            mixer.uncacheRoot(target);
          }
          const before = floorHeight(source, clip);
          const after = floorHeight(target, fitted);
          expect(before.length).toBeGreaterThan(0);
          const difference = Math.max(...before.map((value,i) => Math.abs(after[i]! - value)));
          expect(difference, clip.name).toBeLessThan(.0001);
          count++;
        }
        expect(count).toBeGreaterThan(0);
      });
    }
  }
});

describe('女款护肩实装', () => {
  for (const body of ['regular', 'superhero', 'teen'] as const) {
    it(body + ' 的肩甲贴近肩峰，切换胸甲和护袖时不改共享文件或累积偏移', async () => {
      const avatar = await parse(fromFile(fittedBodyFile('female', body) ?? 'characters-v2/human_female_teen.glb'));
      const mixer = new AnimationMixer(avatar.scene);
      mixer.clipAction(avatar.animations.find(c => c.name === 'Idle_Loop')!).play();
      mixer.setTime(1);
      avatar.scene.updateMatrixWorld(true);
      const shoulders = ['l', 'r'].map(side =>
        avatar.scene.getObjectByName('upperarm_' + side)!.getWorldPosition(new Vector3()));
      for (const id of ['plate_shoulders_1', 'plate_shoulders_2', 'leather_shoulders_1',
        'wolf_guard_shoulders', 'pioneer_shoulders'] as const) {
        const { file, parts } = wornModelRef(id, 'female', body)!;
        const source = await parse(fromFile(file));
        source.scene.updateMatrixWorld(true);
        const [binding] = equipmentBindings(avatar.scene, source.scene, parts)!;
        const { original } = binding;
        const cached = original.skeleton.boneInverses.map(m => m.clone());
        const { geometry, skeleton } = equipmentSkin(binding);
        const mesh = new SkinnedMesh(geometry, original.material);
        mesh.name = original.name;
        original.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
        mesh.bindMode = original.bindMode;
        mesh.bind(skeleton, original.bindMatrix.clone());
        const group = new Object3D().add(mesh);
        group.updateMatrixWorld(true);
        const point = new Vector3();
        // 在真实的肩关节坐标下量两侧，游侠原件只有左肩。忽略共用顶点池里未引用的顶点。
        function profile() {
          const spans = shoulders.map(() => ({ radius: 0, top: -Infinity, bottom: Infinity }));
          for (const i of new Set(geometry.index!.array)) {
            mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
            const side = point.distanceToSquared(shoulders[0]) < point.distanceToSquared(shoulders[1]) ? 0 : 1;
            const offset = point.sub(shoulders[side]), span = spans[side];
            span.radius = Math.max(span.radius, offset.length());
            span.top = Math.max(span.top, offset.y);
            span.bottom = Math.min(span.bottom, offset.y);
          }
          return spans;
        }
        const raw = profile();
        const apply = femaleShoulderFit(group, body)!;
        apply(false, false);
        const solo = skeleton.boneInverses.map(m => m.clone());
        const fitted = profile();
        for (const [i, span] of fitted.entries()) {
          if (id === 'leather_shoulders_1' && i === 1) {
            expect(span.radius).toBe(0);
            continue;
          }
          expect(span.radius, id).toBeLessThan(raw[i].radius - .015);
          expect(span.top, id).toBeGreaterThan(.06);
          expect(span.bottom, id).toBeLessThan(-.025);
          if (id.startsWith('plate_') || id === 'leather_shoulders_1') {
            expect(span.bottom, id).toBeGreaterThan(-.08);
            expect(span.radius, id).toBeLessThan(body === 'teen' ? .11 : .135);
          }
        }
        apply(true, false);
        const chest = skeleton.boneInverses.map(m => m.clone());
        expect(chest).not.toEqual(solo);
        apply(false, true);
        if (id === 'pioneer_shoulders' && body !== 'teen') {
          const arm = skeleton.bones.findIndex(b => b.name === 'upperarm_l');
          expect(chest[arm]).toEqual(solo[arm]);
          expect(skeleton.boneInverses[arm]).not.toEqual(solo[arm]);
        }
        apply(true, true);
        apply(false, false);
        expect(skeleton.boneInverses).toEqual(solo);
        expect(original.skeleton.boneInverses).toEqual(cached);
      }
    });
  }
});
