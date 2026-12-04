import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AVATAR_BODIES, AVATAR_HAIRSTYLES } from '@mmo/shared';

const modelDir = fileURLToPath(new URL('../public/models', import.meta.url));
const requiredAnimations = [
  'Idle_Loop', 'Idle_LookAround_Loop', 'Idle_Talking_Loop', 'Idle_Tired_Loop',
  'Jog_Fwd_Loop', 'Punch_Jab', 'Punch_Cross', 'Sword_Idle', 'Sword_Attack',
  'Hit_Chest', 'Hit_Head', 'Hit_Shoulder_L', 'Hit_Shoulder_R', 'Hit_Stomach',
  'Drink', 'Death01', 'Death02',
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
  it('6 种身体都包含完整的 27 段无位移动作，单个文件不超过 1.5 MB', () => {
    expect(AVATAR_BODIES).toHaveLength(6);
    for (const id of AVATAR_BODIES) {
      const file = bodyFile(id);
      expect(fs.statSync(file).size, id).toBeLessThanOrEqual(1.5 * 1024 * 1024);
      const json = glbJson(file);
      expect((json.materials as Array<{ name: string }>).map(material => material.name), id)
        .toEqual(expect.arrayContaining(['Skin', 'Shirt', 'UpperSleeves', 'LowerSleeves', 'Hands', 'Pants', 'Boots']));
      expect((json.nodes as Array<{ name: string }>).map(node => node.name), id)
        .toEqual(expect.arrayContaining(['Head', 'neck_01', 'Weapon_R', 'Pistol_R', 'hand_l', 'hand_r']));
      const names = (json.animations as Array<{ name?: string }>).map(({ name }) => name);
      expect(names, id).toEqual(expect.arrayContaining(requiredAnimations));
      expect(names, id).toHaveLength(requiredAnimations.length);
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
