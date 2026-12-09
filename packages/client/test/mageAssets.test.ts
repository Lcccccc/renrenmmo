import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { itemModelRef } from '../src/equipmentModels';
const root = new URL('../public/models/', import.meta.url);
function glb(file: string) {
  const bytes = readFileSync(new URL(file, root));
  return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
}
describe('法师来源素材与预算', () => {
  it('六种体型独立加载八个真实施法动作，原身体保持 38 动作和 1.6 MiB 预算', () => {
    const manifest = JSON.parse(readFileSync(new URL('mage/manifest.json', root), 'utf8'));
    expect(manifest.license).toBe('CC0-1.0'); expect(manifest.assets).toHaveLength(6);
    for (const asset of manifest.assets) {
      expect(statSync(new URL(asset.output, root)).size).toBeLessThan(512 * 1024);
      const doc = glb(asset.output);
      expect(doc.meshes ?? []).toHaveLength(0);
      expect(doc.animations.map((a: { name: string }) => a.name).sort()).toEqual([
        'Spell_Double_Enter', 'Spell_Double_Exit', 'Spell_Double_Idle_Loop', 'Spell_Double_Shoot_Loop',
        'Spell_Simple_Enter', 'Spell_Simple_Exit', 'Spell_Simple_Idle_Loop', 'Spell_Simple_Shoot',
      ]);
      for (const animation of doc.animations) {
        expect(animation.channels.length).toBeGreaterThan(50);
        for (const channel of animation.channels) expect(doc.nodes[channel.target.node]?.name).toBeTruthy();
      }
      const body = asset.output.replace('mage/', 'characters-v2/');
      expect(statSync(new URL(body, root)).size).toBeLessThan(1.6 * 1024 * 1024);
      expect(glb(body).animations).toHaveLength(38);
    }
  });
  it('练习枪复用枪械，法力药水使用两个独立源模型并保留蓝色液体', () => {
    expect(itemModelRef('apprentice_pistol')).toEqual(itemModelRef('pistol_1'));
    for (const item of ['mana_potion', 'greater_mana_potion'] as const) {
      const doc = glb(itemModelRef(item).file);
      const liquid = doc.materials.find((m: { name: string }) => /liquid/i.test(m.name));
      expect(liquid).toBeDefined(); const color = liquid.pbrMetallicRoughness.baseColorFactor;
      expect(color[2]).toBeGreaterThan(color[0]);
    }
  });
});
