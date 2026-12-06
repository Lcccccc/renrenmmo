import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { ANCIENT_DRAGON, MONSTER_KINDS, MONSTERS } from '@mmo/shared';
import type { MonsterKind } from '@mmo/shared';
import { creatureLook, creaturePortraitId } from '../src/creatureLooks';
import catalog from '../src/creatureLooks.json';

const repo = new URL('../../../', import.meta.url);
const directory = new URL('../src/assets/monster-portraits/', import.meta.url);
const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', directory), 'utf8'));
const hash = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');

it('头像来源与当前模型、共享材质和构建配置一致，源素材变化必须重新生成', () => {
  for (const source of manifest.sourceFiles) {
    expect(hash(fs.readFileSync(new URL(source.file, repo))), source.file).toBe(source.sha256);
  }
  for (const asset of manifest.assets) {
    const look = creatureLook(asset.kind, asset.level);
    expect(asset.source).toBe(`packages/client/public/models/monster_${look.model ?? asset.kind}.glb`);
    expect(hash(fs.readFileSync(new URL(asset.source, repo))), asset.kind).toBe(asset.sourceSha256);
  }
});

it('每种实际等级都有独立的透明头像，按需下载一张最多 32 KiB', () => {
  const ids = MONSTER_KINDS.flatMap(kind => catalog[kind].map(look => creaturePortraitId(kind, look.level)));
  expect(manifest.assets.map((a: { file: string }) => a.file).sort()).toEqual(ids.map(id => `${id}.webp`).sort());
  expect(new Set(manifest.assets.map((a: { sha256: string }) => a.sha256)).size).toBe(ids.length);
  for (const kind of MONSTER_KINDS) {
    const min = kind === 'ancientDragon' ? ANCIENT_DRAGON.level : MONSTERS[kind].minLevel;
    const max = kind === 'ancientDragon' ? ANCIENT_DRAGON.lastLevel : MONSTERS[kind].maxLevel;
    for (let level = min; level <= max; level++) expect(creatureLook(kind, level).level).toBe(level);
  }
  for (let level = 21; level <= 30; level++) {
    const kind: MonsterKind = level <= 25 ? (level % 2 ? 'ghost' : 'skullGhost') : (level % 2 ? 'skullGhost' : 'demon');
    expect(creatureLook(kind, level).level).toBe(level);
  }
  let total = 0;
  for (const asset of manifest.assets) {
    const bytes = fs.readFileSync(new URL(asset.file, directory));
    expect(asset.file).toBe(`${creaturePortraitId(asset.kind, asset.level)}.webp`);
    expect(hash(bytes)).toBe(asset.sha256);
    expect(bytes.length).toBe(asset.bytes);
    expect(bytes.length).toBeLessThanOrEqual(32 * 1024);
    expect(bytes.subarray(0, 4).toString()).toBe('RIFF');
    expect(bytes.subarray(8, 16).toString()).toBe('WEBPVP8X');
    expect(bytes[20] & 0x10).toBe(0x10);
    expect(bytes.readUIntLE(24, 3) + 1).toBe(256);
    expect(bytes.readUIntLE(27, 3) + 1).toBe(256);
    expect(asset.width).toBe(256); expect(asset.height).toBe(256);
    total += bytes.length;
  }
  expect(total).toBeLessThanOrEqual(512 * 1024);
});
