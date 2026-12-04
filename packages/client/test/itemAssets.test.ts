import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AVATAR_MODELS, ITEMS, ITEM_IDS } from '@mmo/shared';
import { itemModelRef, outfitTargetBoneName, wornModelRef } from '../src/equipmentModels';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));

function glbJson(file: string): { scenes?: Array<{ extras?: { cuttingEdge?: unknown } }> } {
  const data = fs.readFileSync(file);
  expect(data.subarray(0, 4).toString('ascii'), file).toBe('glTF');
  expect(data.readUInt32LE(16), file).toBe(0x4e4f534a);
  const length = data.readUInt32LE(12);
  return JSON.parse(data.subarray(20, 20 + length).toString('utf8').trim());
}

describe('道具发布素材', () => {
  it('合并服装骨架的运行时重名后缀不会破坏原骨骼名', () => {
    expect(outfitTargetBoneName('root', 'root')).toBe('root');
    expect(outfitTargetBoneName('spine_01', 'root')).toBe('spine_01');
    expect(outfitTargetBoneName('root_3', 'root_3')).toBe('root');
    expect(outfitTargetBoneName('thumb_04_leaf_r_3', 'root_3')).toBe('thumb_04_leaf_r');
  });

  it('每种物品都映射到可按需载入的 Quaternius GLB', () => {
    for (const id of ITEM_IDS) {
      const ref = itemModelRef(id);
      const file = path.join(publicDir, 'models', ref.file);
      expect(fs.existsSync(file), `${id} 缺少模型`).toBe(true);
      expect(fs.readFileSync(file).subarray(0, 4).toString('ascii')).toBe('glTF');
      if (ref.part) expect(fs.readFileSync(file).includes(Buffer.from(ref.part)), `${id} 缺少服装部件`).toBe(true);
    }
  });

  it('斧头模型记录真实刃口，挥砍拖尾不会沿着斧柄绘制', () => {
    for (let tier = 1; tier <= 5; tier++) {
      const file = path.join(publicDir, 'models', `item_axe_${tier}.glb`);
      const edge = glbJson(file).scenes?.[0]?.extras?.cuttingEdge;
      expect(edge, `axe_${tier} 缺少刃口`).toEqual([
        [expect.any(Number), expect.any(Number), expect.any(Number)],
        [expect.any(Number), expect.any(Number), expect.any(Number)],
      ]);
    }
  });

  it('男女角色的每件护甲都有对应的真实蒙皮部件', () => {
    for (const id of ITEM_IDS) {
      if (!ITEMS[id].material) continue;
      for (const model of AVATAR_MODELS) {
        const ref = wornModelRef(id, model);
        expect(ref, `${id} 缺少 ${model} 穿戴映射`).not.toBeNull();
        const file = path.join(publicDir, 'models', ref!.file);
        expect(fs.readFileSync(file).includes(Buffer.from(ref!.part!)), `${id} 缺少 ${ref!.part}`).toBe(true);
      }
    }
  });

  it('模块化服装包包含许可证清单且总量不超过 8 MB', () => {
    const dir = path.join(publicDir, 'models', 'outfits');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as {
      license: { id: string }; assets: Array<{ output: string; bytes: number }>;
    };
    expect(manifest.license.id).toBe('CC0-1.0');
    expect(manifest.assets).toHaveLength(4);
    expect(manifest.assets.reduce((sum, asset) => sum + asset.bytes, 0)).toBeLessThanOrEqual(8 * 1024 * 1024);
    for (const asset of manifest.assets) expect(fs.statSync(path.join(dir, asset.output)).size).toBe(asset.bytes);
  });

  it('道具和中世纪武器都有可审计的 CC0 来源清单', () => {
    const modelDir = path.join(publicDir, 'models');
    const items = JSON.parse(fs.readFileSync(path.join(modelDir, 'items-manifest.json'), 'utf8')) as {
      license: { id: string }; assets: Array<{ output: string; bytes: number }>;
    };
    const weapons = JSON.parse(fs.readFileSync(path.join(modelDir, 'weapons-manifest.json'), 'utf8')) as {
      sourcePage: string; license: string; assets: Array<{ output: string; bytes: number }>;
    };
    expect(items.license.id).toBe('CC0-1.0');
    expect(items.assets).toHaveLength(30);
    expect(weapons.license).toBe('CC0-1.0');
    expect(weapons.sourcePage).toBe('https://quaternius.itch.io/lowpoly-medieval-weapons');
    expect(weapons.assets).toHaveLength(18);
    expect(weapons.assets.reduce((sum, asset) => sum + asset.bytes, 0)).toBeLessThanOrEqual(2 * 1024 * 1024);
    const firearms = JSON.parse(fs.readFileSync(path.join(modelDir, 'firearms-manifest.json'), 'utf8'));
    expect(firearms.license).toBe('CC0-1.0');
    expect(firearms.assets).toHaveLength(1);
    const pistol = firearms.assets[0];
    expect(pistol.bytes).toBeLessThan(256 * 1024);
    expect(fs.statSync(path.join(modelDir, pistol.output)).size).toBe(pistol.bytes);
    expect(fs.readFileSync(path.join(modelDir, pistol.output)).includes(Buffer.from('Muzzle'))).toBe(true);
    expect(fs.statSync(path.join(publicDir, 'ui/pistol_1.webp')).size).toBeGreaterThan(100);
    const sourced = new Set([...items.assets, ...weapons.assets, ...firearms.assets].map((asset) => asset.output));
    for (const id of ITEM_IDS) {
      const ref = itemModelRef(id);
      if (!ref.file.startsWith('outfits/')) expect(sourced.has(ref.file), `${id} 没有来源记录`).toBe(true);
    }
  });

  it('Quaternius 道具、武器和服装图标集已生成', () => {
    for (const name of ['quaternius-items.webp', 'quaternius-weapons.webp', 'quaternius-outfits.webp']) {
      expect(fs.statSync(path.join(publicDir, 'ui', name)).size).toBeGreaterThan(10_000);
    }
    expect(fs.existsSync(path.join(publicDir, 'ui', 'armory.webp'))).toBe(false);
  });
});
