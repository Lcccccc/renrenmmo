import { readFileSync } from 'node:fs';
import { AnimationClip, AnimationMixer, Object3D, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { readCombatPack } from '../combatPack';
import { fitArmorMotion, splitMotionClips } from '../src/armorMotion';
import { fittedBodyFile } from '../src/equipmentModels';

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
