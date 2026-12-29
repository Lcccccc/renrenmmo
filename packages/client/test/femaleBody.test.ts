import { readFileSync } from 'node:fs';
import { AnimationMixer, LoopOnce, Matrix3, Matrix4, Quaternion, SkinnedMesh, Texture, Vector3 } from 'three';
import type { AnimationClip, Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { BASE_BODY_LAYERS, fittedBodyFile } from '../src/equipmentModels';

const loader = new GLTFLoader().register(parser => {
  parser.loadTextureImage = async () => new Texture();
  return { name: 'body-geometry-test' };
});
const open = (file: string) => loader.parseAsync(
  Uint8Array.from(readFileSync(new URL('../public/models/' + file, import.meta.url))).buffer, '',
);

function sections(root: Object3D) {
  const parts = new Map<string, SkinnedMesh>();
  root.traverse(node => {
    if (node instanceof SkinnedMesh && !Array.isArray(node.material) && node.name.startsWith('Body_'))
      parts.set(node.material.name, node);
  });
  expect([...parts.keys()].sort()).toEqual(['Skin', ...BASE_BODY_LAYERS].sort());
  return parts;
}

// 以截面穿过三角形边的交点量外宽，避免依赖某个顶点编号或细分密度。
function widthAt(mesh: SkinnedMesh, height: number) {
  const { index, attributes: { position: p } } = mesh.geometry;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < index!.count; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = index!.getX(i + j), b = index!.getX(i + (j + 1) % 3);
      const y = p.getY(a), top = p.getY(b);
      if ((height < y) === (height < top)) continue;
      const x = p.getX(a) + (p.getX(b) - p.getX(a)) * (height - y) / (top - y);
      lo = Math.min(lo, x);
      hi = Math.max(hi, x);
    }
  }
  return hi - lo;
}

function sampler(root: Object3D) {
  const body = sections(root);
  const skin = body.get('Skin')!;
  const ids = [...new Set([...body.values()].flatMap(m => Array.from(m.geometry.index!.array)))];
  const mixer = new AnimationMixer(root), v = new Vector3();
  return (clip: AnimationClip, phase: number) => {
    const action = mixer.clipAction(clip);
    action.setLoop(LoopOnce, 1).play();
    mixer.setTime(phase * clip.duration);
    root.updateMatrixWorld(true);
    let low = Infinity;
    for (const id of ids) {
      skin.getVertexPosition(id, v).applyMatrix4(skin.matrixWorld);
      low = Math.min(low, v.y);
    }
    action.stop();
    mixer.uncacheClip(clip);
    return low;
  };
}

// 以绑定面积归一化，在角色实际运动后，将面法线与蒙皮后的平均法线比较。
function shoulderPatch(mesh: SkinnedMesh, parts: Map<string, SkinnedMesh>) {
  const { position, normal, skinIndex, skinWeight } = mesh.geometry.attributes;
  const ids = new Set<number>();
  const faces: [number, number, number, number][] = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const inPatch = (i: number) => {
    const x = Math.abs(position.getX(i)), y = position.getY(i);
    return x > .058 && x < .266 && y > 1.35 && y < 1.55;
  };
  for (const part of parts.values()) {
    const index = part.geometry.index!;
    for (let j = 0; j < index.count; j += 3) {
      const i = index.getX(j), k = index.getX(j + 1), l = index.getX(j + 2);
      if (!inPatch(i) && !inPatch(k) && !inPatch(l)) continue;
      ids.add(i); ids.add(k); ids.add(l);
      a.fromBufferAttribute(position, i);
      b.fromBufferAttribute(position, k).sub(a);
      c.fromBufferAttribute(position, l).sub(a);
      faces.push([i, k, l, b.cross(c).length()]);
    }
  }
  expect(faces.length).toBeGreaterThan(3000);
  const normals: Vector3[] = [], points: Vector3[] = [];
  const transforms = mesh.skeleton.bones.map(() => new Matrix3());
  const tmp = new Matrix4();
  function evaluate() {
    mesh.skeleton.bones.forEach((bone, i) => {
      transforms[i]!.setFromMatrix4(tmp.multiplyMatrices(bone.matrixWorld, mesh.skeleton.boneInverses[i]!));
    });
    for (const i of ids) {
      mesh.getVertexPosition(i, points[i] ??= new Vector3()).applyMatrix4(mesh.matrixWorld);
      const n = normals[i] ??= new Vector3();
      n.setScalar(0);
      for (let j = 0; j < 4; j++) {
        const w = skinWeight.getComponent(i, j);
        if (w) n.addScaledVector(a.fromBufferAttribute(normal, i).applyMatrix3(transforms[skinIndex.getComponent(i, j)]!), w);
      }
      n.normalize();
    }
    let min = Infinity;
    for (const [i, j, k, area] of faces) {
      a.subVectors(points[j]!, points[i]!);
      b.subVectors(points[k]!, points[i]!);
      c.addVectors(normals[i]!, normals[j]!).add(normals[k]!).normalize();
      min = Math.min(min, a.cross(b).dot(c) / area);
    }
    return min;
  }
  function shoulderY(x: number) {
    let top = -Infinity;
    for (const [i, j, k] of faces) {
      const corners = [points[i]!, points[j]!, points[k]!];
      for (let d = 0; d < 3; d++) {
        const p = corners[d]!, q = corners[(d + 1) % 3]!;
        if ((p.x < x) === (q.x < x)) continue;
        top = Math.max(top, p.y + (q.y - p.y) * (x - p.x) / (q.x - p.x));
      }
    }
    return top;
  }
  return { evaluate, shoulderY };
}

describe('成年女体 · 模特比例与腿长修正', () => {
  for (const body of ['regular', 'superhero'] as const) {
    const fitted = fittedBodyFile('female', body)!;
    const regular = body === 'regular';

    it(body + ' 双手左右等长，弯指关节随掌收小，腕骨和武器挂点保持原尺寸', async () => {
      const { scene, animations } = await open(fitted);
      scene.updateMatrixWorld(true);
      const { scene: base } = await open('characters-v2/human_female' + (regular ? '_regular' : '') + '.glb');
      base.updateMatrixWorld(true);
      const hands = sections(scene).get('Hands')!;
      const { position } = hands.geometry.attributes;
      const ids = [...new Set(hands.geometry.index!.array)];
      const rest = (node: Object3D) => node.getWorldPosition(new Vector3());
      const scales = hands.skeleton.bones.filter(b => b.userData.gloveFit);
      expect(scales).toHaveLength(32);
      expect(scales.every(b => b.scale.equals(new Vector3(1, 1, 1)) && b.userData.gloveFit[0] === .895)).toBe(true);
      for (const side of ['l', 'r']) {
        const wrist = rest(scene.getObjectByName('hand_' + side)!);
        const orig = rest(base.getObjectByName('hand_' + side)!);
        expect(wrist.distanceTo(orig.add(new Vector3(0, .030, 0)))).toBeLessThan(1e-6);
        const sign = side === 'l' ? 1 : -1;
        const length = Math.max(...ids.map(i => sign * (position.getX(i) - wrist.x)));
        expect(length).toBeCloseTo(regular ? .176 : .178, 3);
        for (const finger of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
          for (const segment of ['02', '03']) {
            const name = finger + '_' + segment + '_' + side;
            const ratio = scene.getObjectByName(name)!.position.length() / base.getObjectByName(name)!.position.length();
            expect(ratio).toBeCloseTo(.895, 6);
          }
        }
      }
      for (const name of ['Weapon_R', 'Pistol_R', 'Shield_L']) {
        const after = scene.getObjectByName(name)!, before = base.getObjectByName(name)!;
        expect(after.matrix.toArray()).toEqual(before.matrix.toArray());
      }
      const points = new Vector3(), vertex = new Vector3();
      let bindError = 0;
      for (const id of ids) {
        hands.getVertexPosition(id, points).applyMatrix4(hands.matrixWorld);
        bindError = Math.max(bindError, points.distanceTo(vertex.fromBufferAttribute(position, id)));
      }
      expect(bindError).toBeLessThan(.00001);
      expect(animations).toHaveLength(40);
      const names = new Set(scales.map(b => b.name));
      for (const clip of animations) {
        const tracks = clip.tracks.filter(t => names.has(t.name.split('.')[0]));
        expect(tracks).toHaveLength(32);
        expect(tracks.every(t => t.name.endsWith('.quaternion'))).toBe(true);
      }
    });

    it(body + ' 的分区共享顶点流，腰胯轮廓和膝踝高度保持稳定', async () => {
      const { scene, parser } = await open(fitted);
      scene.updateMatrixWorld(true);
      const parts = sections(scene), skin = parts.get('Skin')!;
      const attrs = skin.geometry.attributes;
      expect(parser.json.asset.extras.figure).toBe('runway-v3');
      expect(skin.skeleton.bones).toHaveLength(65);
      expect(attrs.position.count).toBeLessThan(65536);
      expect(scene.getObjectByName('calf_l')!.matrixWorld.elements[13]).toBeCloseTo(.5697, 3);
      expect(scene.getObjectByName('foot_r')!.matrixWorld.elements[13]).toBeCloseTo(.0707, 3);
      expect(widthAt(parts.get('Shirt')!, 1.20)).toBeCloseTo(regular ? .194 : .208, 2);
      expect(widthAt(parts.get('Pants')!, .90)).toBeCloseTo(regular ? .368 : .386, 2);
      for (const [name, part] of parts) {
        for (const key of ['position', 'normal', 'uv', 'skinWeight', 'skinIndex'])
          expect(part.geometry.attributes[key] === attrs[key]).toBe(true);
        const mat = parser.json.materials.find((m: { name: string }) => m.name === name);
        expect(mat.pbrMetallicRoughness.baseColorTexture.index).toBe(
          parser.json.materials.find((m: { name: string }) => m.name === 'Skin').pbrMetallicRoughness.baseColorTexture.index,
        );
      }
      let weightError = 0;
      for (let i = 0; i < attrs.position.count; i++) {
        let sum = 0;
        for (let j = 0; j < 4; j++) sum += attrs.skinWeight.getComponent(i, j);
        weightError = Math.max(weightError, Math.abs(1 - sum));
      }
      expect(weightError).toBeLessThan(1e-6);
    });
    it(body + ' 的脸部、手足有近景网格，眉睫与眼球跟随头骨且各分区纹理可用', async () => {
      const { scene } = await open(fitted);
      const parts = sections(scene);
      const { position } = parts.get('Skin')!.geometry.attributes;
      let face = 0, hands = 0, feet = 0;
      for (let i = 0; i < position.count; i++) {
        const y = position.getY(i);
        if (y > 1.565 && y < 1.72 && position.getZ(i) > .04) face++;
        if (Math.abs(position.getX(i)) > .65) hands++;
        if (y < .08) feet++;
      }
      expect(face).toBeGreaterThan(2000);
      expect(hands).toBeGreaterThan(5000);
      expect(feet).toBeGreaterThan(2200);

      const detail = ['Eyes', 'Eyebrows'].map(name => scene.getObjectByName(name) as SkinnedMesh);
      for (const mesh of detail) {
        const { skinWeight, skinIndex } = mesh.geometry.attributes;
        const head = mesh.skeleton.bones.findIndex(bone => bone.name === 'Head');
        expect(head).toBeGreaterThanOrEqual(0);
        expect(mesh.geometry.index!.count / 3).toBeGreaterThan(mesh.name === 'Eyes' ? 1200 : 2900);
        let loose = 0;
        for (let i = 0; i < skinWeight.count; i++)
          if (skinWeight.getX(i) !== 1 || skinIndex.getX(i) !== head) loose++;
        expect(loose).toBe(0);
      }
      let triangles = 0, invalidUV = 0;
      for (const mesh of [...parts.values(), ...detail]) {
        const idx = mesh.geometry.index!;
        const { uv } = mesh.geometry.attributes;
        triangles += idx.count / 3;
        for (let i = 0; i < idx.count; i += 3) {
          const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
          const area = (uv.getX(b) - uv.getX(a)) * (uv.getY(c) - uv.getY(a))
            - (uv.getX(c) - uv.getX(a)) * (uv.getY(b) - uv.getY(a));
          if (!Number.isFinite(area) || Math.abs(area) < 1e-11) invalidUV++;
        }
      }
      expect(invalidUV).toBe(0);
      expect(triangles).toBeLessThan(55000);
    });
    it(body + ' 垂臂后肩线左右对称，攻击、换弹和翻滚时肩部不翻面', async () => {
      const { scene, animations } = await open(fitted);
      const parts = sections(scene);
      const patch = shoulderPatch(parts.get('Skin')!, parts);
      const mixer = new AnimationMixer(scene);
      for (const [name, phase] of [
        ['Idle_Loop', .12], ['Sword_Attack', .626], ['Pistol_Aim_Down', 0],
        ['Pistol_Reload', .255], ['Hit_Shoulder_L', 0], ['Roll', .2], ['Punch_Cross', .25],
      ] as const) {
        const clip = animations.find(action => action.name === name)!;
        mixer.clipAction(clip).play();
        mixer.setTime(phase * clip.duration);
        scene.updateMatrixWorld(true);
        expect(patch.evaluate(), name).toBeGreaterThan(0);
        mixer.stopAllAction();
      }
      scene.updateMatrixWorld(true);
      for (const side of ['l', 'r']) {
        const node = scene.getObjectByName('upperarm_' + side)!;
        const axis = new Vector3(0, 0, 1).applyQuaternion(node.parent!.getWorldQuaternion(new Quaternion()).invert());
        node.quaternion.premultiply(new Quaternion().setFromAxisAngle(axis, (side === 'l' ? -1 : 1) * 77.7 * Math.PI / 180));
      }
      scene.updateMatrixWorld(true);
      expect(patch.evaluate()).toBeGreaterThan(.1);
      for (const [x, y] of [[.06, 1.531], [.10, 1.509], [.14, 1.498], [.18, 1.483]] as const) {
        const left = patch.shoulderY(x), right = patch.shoulderY(-x);
        expect(Math.abs(left - right)).toBeLessThan(.001);
        expect(Math.abs(left - y)).toBeLessThan(.004);
      }
    });
    it(body + ' 移动、落地和翻滚等 40 段动作保持原时长与接地轨迹', async () => {
      const original = await open('characters-v2/human_female' + (regular ? '_regular' : '') + '.glb');
      const next = await open(fitted);
      const before = sampler(original.scene), after = sampler(next.scene);
      expect(next.animations).toHaveLength(40);
      for (const [i, clip] of original.animations.entries()) {
        const mapped = next.animations[i]!;
        expect(mapped.name).toBe(clip.name);
        expect(mapped.duration).toBe(clip.duration);
        const phases = clip.name === 'Jog_Left_Loop' ? [.23, .869565, .93] : [.23, .71];
        for (const phase of phases)
          expect(Math.abs(before(clip, phase) - after(mapped, phase)), clip.name).toBeLessThan(.0003);
      }
    }, 30_000);
  }
});
