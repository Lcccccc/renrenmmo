import fs from 'node:fs';
import { expect, it } from 'vitest';
it('特效贴图完整、限制解码尺寸并保留授权来源', () => {
  const dir = new URL('../public/effects/', import.meta.url);
  const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', dir), 'utf8'));
  expect(manifest.license).toBe('CC0-1.0');
  expect(manifest.files.map((f: { name: string }) => f.name)).toEqual([
    'flame_01.png', 'spark_04.png', 'slash_02.png', 'magic_02.png', 'circle_03.png', 'light_01.png', 'flame_05.png',
    'ranger_shot.png', 'range_cone.png', 'range_line.png', 'range_circle.png',
    'mage_fire.png', 'mage_frost.png', 'mage_arcane.png', 'mage_star.png', 'paladin_sigil.png', 'warrior_sigil.png',
    'frost_field.png', 'fire_pillar.png',
  ]);
  for (const { name, sourceSha256, origin } of manifest.files) {
    const data = fs.readFileSync(new URL(name, dir));
    expect(data.subarray(1,4).toString()).toBe('PNG');
    expect(data.readUInt32BE(16)).toBe(256);
    expect(data.readUInt32BE(20)).toBe(256);
    expect(sourceSha256).toMatch(/^[a-f0-9]{64}$/);
    if (origin === 'generated') expect(name).toMatch(/^(range_(cone|line|circle)|ranger_shot|mage_(fire|frost|arcane|star)|paladin_sigil|warrior_sigil|frost_field|fire_pillar)\.png$/);
  }
  expect(fs.readFileSync(new URL('LICENSE.txt', dir), 'utf8')).toContain('Creative Commons Zero, CC0');
});
