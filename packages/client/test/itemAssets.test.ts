import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ITEM_IDS } from '@mmo/shared';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));

describe('道具发布素材', () => {
  it('每种物品都有可按需载入的 GLB', () => {
    for (const id of ITEM_IDS) {
      const file = path.join(publicDir, 'models', `item_${id}.glb`);
      expect(fs.existsSync(file), `${id} 缺少模型`).toBe(true);
      expect(fs.readFileSync(file).subarray(0, 4).toString('ascii')).toBe('glTF');
    }
  });

  it('Quaternius 道具图标集已生成', () => {
    const file = path.join(publicDir, 'ui', 'quaternius-items.webp');
    expect(fs.statSync(file).size).toBeGreaterThan(10_000);
  });
});
