import { readFileSync } from 'node:fs';
import { AnimationClip, AnimationMixer, Object3D, Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { readCombatPack } from '../combatPack';
import { fitArmorMotion } from '../src/armorMotion';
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
        let count = 0;
        for (const clip of animations) {
          const hip = clip.tracks.find(t => t.name === 'pelvis.position');
          if (!hip) {
            expect(fitArmorMotion(clip, source, target) === clip).toBe(true);
            continue;
          }
          const original = hip.values.slice();
          const fitted = fitArmorMotion(clip, source, target);
          expect(fitted !== clip).toBe(true);
          expect(fitArmorMotion(clip, source, target) === fitted).toBe(true);
          expect(fitted.name).toBe(clip.name);
          expect(fitted.duration).toBe(clip.duration);
          expect(hip.values).toEqual(original);
          expect(fitted.tracks.every((t, i) => t.name === 'pelvis.position' || t === clip.tracks[i])).toBe(true);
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
