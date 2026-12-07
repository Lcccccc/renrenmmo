import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AVATAR_BODIES, AVATAR_HAIRSTYLES } from '@mmo/shared';

const modelDir = fileURLToPath(new URL('../public/models', import.meta.url));
const requiredAnimations = [
  'Idle_Loop', 'Idle_LookAround_Loop', 'Idle_Talking_Loop', 'Idle_Tired_Loop',
  'Jog_Fwd_Loop', 'Jog_Fwd_LeanL_Loop', 'Jog_Fwd_LeanR_Loop',
  'Jog_Bwd_Loop', 'Jog_Left_Loop', 'Jog_Right_Loop', 'Punch_Jab', 'Punch_Cross', 'Sword_Idle', 'Sword_Attack',
  'Hit_Chest', 'Hit_Head', 'Hit_Shoulder_L', 'Hit_Shoulder_R', 'Hit_Stomach',
  'Drink', 'Death01', 'Death02', 'Roll', 'Fixing_Kneeling', 'Kick', 'Jump_Start', 'Jump_Loop', 'Jump_Land',
  'GroundSit_Enter', 'GroundSit_Idle_Loop', 'GroundSit_Exit', 'Interact',
  'Pistol_Idle_Loop', 'Pistol_Aim_Down', 'Pistol_Aim_Neutral', 'Pistol_Aim_Up', 'Pistol_Shoot', 'Pistol_Reload',
];

function bodyFile(id: string): string {
  const [model, body] = id.split('-');
  return path.join(modelDir, 'characters-v2', `human_${model}${body === 'superhero' ? '' : `_${body}`}.glb`);
}

function glbJson(file: string): Record<string, unknown> {
  const data = fs.readFileSync(file);
  expect(data.subarray(0, 4).toString('ascii'), file).toBe('glTF');
  expect(data.readUInt32LE(16), file).toBe(0x4e4f534a);
  const length = data.readUInt32LE(12);
  return JSON.parse(data.subarray(20, 20 + length).toString('utf8').trim());
}

describe('人物发布素材', () => {
  it('6 种身体都包含完整的 38 段无位移动作，单个文件不超过 1.6 MiB', () => {
    expect(AVATAR_BODIES).toHaveLength(6);
    for (const id of AVATAR_BODIES) {
      const file = bodyFile(id);
      expect(fs.statSync(file).size, id).toBeLessThanOrEqual(1.6 * 1024 * 1024);
      const json = glbJson(file);
      expect((json.materials as Array<{ name: string }>).map(material => material.name), id)
        .toEqual(expect.arrayContaining(['Skin', 'Shirt', 'UpperSleeves', 'LowerSleeves', 'Hands', 'Pants', 'Boots']));
      expect((json.nodes as Array<{ name: string }>).map(node => node.name), id)
        .toEqual(expect.arrayContaining(['Head', 'neck_01', 'Weapon_R', 'Pistol_R', 'Shield_L', 'hand_l', 'hand_r']));
      const names = (json.animations as Array<{ name?: string }>).map(({ name }) => name);
      expect(names, id).toEqual(expect.arrayContaining(requiredAnimations));
      expect(names, id).toHaveLength(requiredAnimations.length);
    }
  });

  it('六种体型的持盾挂点位于左手，握姿只包含五根手指且不改原动画', () => {
    const positions: number[][] = [];
    for (const id of AVATAR_BODIES) {
      const json = glbJson(bodyFile(id));
      const nodes = json.nodes as Array<{ name: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; extras?: { shieldGripPose?: Record<string, number[]> } }>;
      const index = nodes.findIndex(node => node.name === 'Shield_L'), socket = nodes[index]!;
      expect(nodes.find(node => node.name === 'hand_l')!.children).toContain(index);
      expect(Math.hypot(...socket.translation!)).toBeGreaterThan(.04);
      expect(Math.hypot(...socket.translation!)).toBeLessThan(.2);
      positions.push(socket.translation!);
      expect(Math.hypot(...socket.rotation!)).toBeCloseTo(1);
      const objects = nodes.map(node => {
        const object = new THREE.Object3D();
        if (node.translation) object.position.fromArray(node.translation);
        if (node.rotation) object.quaternion.fromArray(node.rotation);
        if (node.scale) object.scale.fromArray(node.scale);
        return object;
      });
      nodes.forEach((node, i) => node.children?.forEach(child => objects[i]!.add(objects[child]!)));
      const at = (name: string) => objects[nodes.findIndex(node => node.name === name)]!;
      const position = (name: string) => at(name).getWorldPosition(new THREE.Vector3());
      const indexAxis = position('index_01_l').sub(position('pinky_01_l')).normalize();
      const fingerAxis = position('middle_01_l').sub(position('hand_l'));
      const palm = fingerAxis.cross(indexAxis).normalize();
      const front = new THREE.Vector3(0, 0, 1).applyQuaternion(at('Shield_L').getWorldQuaternion(new THREE.Quaternion()));
      expect(front.dot(palm), `${id} 的盾板必须朝手背外侧`).toBeLessThan(-.999);
      const pose = socket.extras!.shieldGripPose!;
      expect(Object.keys(pose)).toHaveLength(15);
      for (const [name, quaternion] of Object.entries(pose)) {
        expect(name).toMatch(/^(index|middle|ring|pinky|thumb)_0[123]_l$/);
        expect(nodes.some(node => node.name === name)).toBe(true);
        expect(quaternion).toHaveLength(4);
        expect(Math.hypot(...quaternion)).toBeCloseTo(1);
      }
    }
    expect(new Set(positions.map(p => JSON.stringify(p))).size).toBe(6);
  });

  it('六种身体的全部分区保留同一套 UV，运行时皮肤与原素材内衣不会错位', () => {
    for (const id of AVATAR_BODIES) {
      const json = glbJson(bodyFile(id));
      const materials = json.materials as Array<{ name: string; pbrMetallicRoughness?: { baseColorTexture?: { index: number } } }>;
      const meshes = json.meshes as Array<{ name: string; primitives: Array<{ material: number; attributes: Record<string, number> }> }>;
      const accessors = json.accessors as Array<{ count: number; type: string }>;
      const parts = meshes.find(mesh => mesh.name === 'Body')!.primitives;
      const skin = parts.find(part => materials[part.material]!.name === 'Skin')!;
      expect(materials[skin.material]!.pbrMetallicRoughness?.baseColorTexture).toBeDefined();
      expect(parts).toHaveLength(7);
      for (const part of parts) {
        const uv = part.attributes.TEXCOORD_0;
        expect(uv, `${id}/${materials[part.material]!.name}`).toBeDefined();
        expect(uv).toBe(skin.attributes.TEXCOORD_0);
        expect(accessors[uv!]!.type).toBe('VEC2');
        expect(accessors[uv!]!.count).toBe(accessors[part.attributes.POSITION!]!.count);
        for (const name of ['POSITION', 'JOINTS_0', 'WEIGHTS_0']) {
          expect(part.attributes[name]).toBe(skin.attributes[name]);
        }
      }
    }
  });

  it('32 种发型都有可按需载入的 GLB', () => {
    expect(Object.keys(AVATAR_HAIRSTYLES)).toHaveLength(32);
    for (const id of Object.keys(AVATAR_HAIRSTYLES)) {
      const json = glbJson(path.join(modelDir, 'hair', `${id}.glb`));
      expect(json.skins, `${id} 不能携带会截获身体动作的骨架`).toBeUndefined();
      expect((json.nodes as unknown[]).length, id).toBe(1);
    }
  });

  it('精选自然模型包完整且总下载量不超过 8 MB', () => {
    const expected = { trees: 15, rocks: 12, plants: 29 } as const;
    let total = 0;
    for (const [pack, count] of Object.entries(expected)) {
      const file = path.join(modelDir, 'nature', `${pack}.glb`);
      total += fs.statSync(file).size;
      const json = glbJson(file);
      const names = new Set((json.nodes as Array<{ name?: string }>).map(({ name }) => name));
      expect([...names].filter((name) => name && /^(Common|Pine|Giant|Birch|Dead|Cherry|Twisted|Tall|Rock|Pebble|Bush|Fern|Mushroom|Flower|Plant|Grass)/.test(name)).length)
        .toBeGreaterThanOrEqual(count);
    }
    expect(total).toBeLessThanOrEqual(8 * 1024 * 1024);
  });
});
