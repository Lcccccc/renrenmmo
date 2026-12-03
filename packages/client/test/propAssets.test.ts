import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const directory = new URL('../public/models/props/', import.meta.url);
function readPack(name: string) {
  const bytes = fs.readFileSync(new URL(`${name}.glb`, directory));
  expect(bytes.subarray(0, 4).toString()).toBe('glTF');
  return { bytes, json: JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString()) };
}
describe('真实场景道具资源', () => {
  it('四包包含 31 个清单模型，满足下载预算并附带授权', () => {
    const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', directory), 'utf8'));
    expect(manifest.models).toHaveLength(31);
    let total = 0;
    for (const pack of manifest.packs) {
      const { bytes, json } = readPack(pack.pack);
      total += bytes.length;
      expect(bytes.length).toBe(pack.bytes);
      for (const model of manifest.models.filter((m: { pack: string }) => m.pack === pack.pack))
        expect(json.nodes.some((n: { name: string }) => n.name === model.name), model.name).toBe(true);
    }
    expect(total).toBeLessThanOrEqual(8 * 1024 * 1024);
    expect(readPack('core').bytes.length).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(fs.readFileSync(new URL('LICENSE.txt', directory), 'utf8')).toContain('CC0 1.0');
  });
  it('两种宝箱保留独立骨架和四种开合动画，不混用节点', () => {
    const { json } = readPack('core');
    for (const name of ['Chest_Wood', 'Chest_Legendary']) {
      const meshes = json.nodes.filter((n: { name: string; skin?: number }) => n.name.startsWith(name + '__') && n.skin !== undefined);
      expect(meshes.length).toBeGreaterThan(0);
      for (const mesh of meshes) for (const joint of json.skins[mesh.skin].joints)
        expect(json.nodes[joint].name.startsWith(name + '__')).toBe(true);
      for (const suffix of ['Open', 'Opened', 'Close', 'Closed']) {
        const clip = json.animations.find((a: { name: string }) => a.name === `${name}:${suffix}`);
        expect(clip).toBeDefined();
        for (const channel of clip.channels)
          expect(json.nodes[channel.target.node].name.startsWith(name + '__')).toBe(true);
      }
    }
  });
});
