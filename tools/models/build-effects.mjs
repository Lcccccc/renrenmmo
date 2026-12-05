// 保留授权贴图，缩小后用于公告板特效；不生成模型或替代图案。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
const source = path.join(
  process.argv[2] ?? '/root/workspace/material',
  'Kenney Particle Pack/addons/kenney_particle_pack',
);
const output = new URL('../../packages/client/public/effects/', import.meta.url);
fs.mkdirSync(output, { recursive: true });
const license = fs.readFileSync(path.join(source, 'LICENSE.txt'), 'utf8');
if (!license.includes('Creative Commons Zero, CC0')) throw Error('特效素材许可证不符');
const files = [];
for (const name of ['flame_01.png', 'spark_04.png', 'slash_02.png', 'magic_02.png', 'circle_03.png', 'light_01.png', 'flame_05.png']) {
  const bytes = fs.readFileSync(path.join(source, name));
  await sharp(bytes).resize(256, 256, { fit: 'inside' }).png().toFile(new URL(name, output).pathname);
  files.push({ name, sourceSha256: createHash('sha256').update(bytes).digest('hex') });
}
fs.writeFileSync(new URL('LICENSE.txt', output), license);
fs.writeFileSync(
  new URL('manifest.json', output),
  JSON.stringify(
    {
      source: 'https://kenney.nl/assets/particle-pack',
      mirror: 'https://github.com/Calinou/kenney-particle-pack',
      license: 'CC0-1.0',
      files,
    },
    null,
    2,
  ) + '\n',
);
