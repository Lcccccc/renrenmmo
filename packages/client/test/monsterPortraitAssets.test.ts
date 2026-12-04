import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { MONSTER_KINDS } from '@mmo/shared';

const repo = new URL('../../../', import.meta.url);
const directory = new URL('../src/assets/monster-portraits/', import.meta.url);
const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', directory), 'utf8'));
const hash = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');

it('头像来源与当前模型、共享材质和构建配置一致，源素材变化必须重新生成', () => {
  for (const source of manifest.sourceFiles) {
    expect(hash(fs.readFileSync(new URL(source.file, repo))), source.file).toBe(source.sha256);
  }
  for (const asset of manifest.assets) {
    expect(asset.source).toBe(`packages/client/public/models/monster_${asset.kind}.glb`);
    expect(hash(fs.readFileSync(new URL(asset.source, repo))), asset.kind).toBe(asset.sourceSha256);
  }
});

it('八种头像独立、透明、256 像素，总大小不超过 256 KiB', () => {
  expect(manifest.assets.map((a: { kind: string }) => a.kind).sort()).toEqual([...MONSTER_KINDS].sort());
  expect(new Set(manifest.assets.map((a: { sha256: string }) => a.sha256)).size).toBe(8);
  let total = 0;
  for (const asset of manifest.assets) {
    const bytes = fs.readFileSync(new URL(asset.file, directory));
    expect(asset.file).toBe(`${asset.kind}.webp`);
    expect(hash(bytes)).toBe(asset.sha256);
    expect(bytes.length).toBe(asset.bytes);
    expect(bytes.subarray(0, 4).toString()).toBe('RIFF');
    expect(bytes.subarray(8, 16).toString()).toBe('WEBPVP8X');
    expect(bytes[20] & 0x10).toBe(0x10);
    expect(bytes.readUIntLE(24, 3) + 1).toBe(256);
    expect(bytes.readUIntLE(27, 3) + 1).toBe(256);
    expect(asset.width).toBe(256); expect(asset.height).toBe(256);
    total += bytes.length;
  }
  expect(total).toBeLessThanOrEqual(256 * 1024);
});
