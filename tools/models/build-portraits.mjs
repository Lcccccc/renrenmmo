// 从游戏实际使用的 GLB 离线拍摄头像；只在模型、材质或取景变更时运行。
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { PORTRAIT_SETTINGS, PORTRAIT_SIZE, RENDER_SIZE, IDLE_TIME, WEBP_QUALITY } from './portrait-settings.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, '../..');
const client = path.join(repo, 'packages/client');
const { values } = parseArgs({ options: { chromium: { type: 'string' }, output: { type: 'string' } } });
const output = values.output ? path.resolve(values.output) : path.join(client, 'src/assets/monster-portraits');
// Vite 复用客户端已经安装的版本，保证材质源码与游戏使用同一套转换规则。
const requireClient = createRequire(path.join(client, 'package.json'));
const { createServer } = await import(pathToFileURL(requireClient.resolve('vite')).href);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const inputs = [
  'tools/models/package.json',
  'tools/models/build-portraits.mjs', 'tools/models/portrait-settings.mjs', 'tools/models/portrait-scene.ts',
  'packages/client/src/creatureMaterials.ts', 'packages/client/src/daylight.ts',
  'packages/client/src/creatureLooks.ts', 'packages/client/src/creatureLooks.json',
];
const sourceFiles = await Promise.all(inputs.map(async file => ({ file, sha256: sha256(await fs.readFile(path.join(repo, file))) })));
const server = await createServer({
  configFile: false, root: repo, publicDir: false,
  resolve: { alias: [
    { find: 'three/addons', replacement: path.join(here, 'node_modules/three/examples/jsm') },
    { find: /^three$/, replacement: path.join(here, 'node_modules/three/build/three.module.js') },
  ] },
  server: { host: '127.0.0.1', port: 0 }, logLevel: 'error',
  plugins: [{ name: 'monster-portrait-page', configureServer(vite) {
    vite.middlewares.use((req, res, next) => {
      if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
      if (req.url !== '/__portraits') return next();
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><meta charset="utf-8"><script type="module" src="/tools/models/portrait-scene.ts"></script>');
    });
  } }],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: values.chromium ?? process.env.CHROMIUM_PATH,
    headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__portraits`);
  await page.waitForFunction(() => typeof window.renderMonsterPortrait === 'function');
  const assets = [], images = new Map();
  const looks = JSON.parse(await fs.readFile(path.join(client, 'src/creatureLooks.json'), 'utf8'));
  for (const kind of Object.keys(PORTRAIT_SETTINGS)) for (const look of looks[kind]) {
    const id = look === looks[kind][0] ? kind : `${kind}-${look.level}`;
    const source = `packages/client/public/models/monster_${look.model ?? kind}.glb`;
    const result = await page.evaluate(([kind, level]) => window.renderMonsterPortrait(kind, level), [kind, look.level]);
    const image = await sharp(Buffer.from(result.image.split(',')[1], 'base64')).resize(PORTRAIT_SIZE, PORTRAIT_SIZE)
      .webp({ quality: WEBP_QUALITY, alphaQuality: 100, effort: 6 }).toBuffer();
    if (errors.length) throw new Error(errors.join('\n'));
    const file = `${id}.webp`;
    images.set(file, image);
    assets.push({ kind, level: look.level, file, source, sourceSha256: sha256(await fs.readFile(path.join(repo, source))),
      sha256: sha256(image), bytes: image.length, width: PORTRAIT_SIZE, height: PORTRAIT_SIZE, frame: result.frame });
    console.log(`${id}: ${(image.length / 1024).toFixed(1)} KiB`);
  }
  const total = assets.reduce((sum, asset) => sum + asset.bytes, 0);
  if (assets.some(asset => asset.bytes > 32 * 1024) || total > 512 * 1024) throw new Error('头像资源超过每张 32 KiB 或合计 512 KiB 预算');
  // 全部拍摄成功才写出，缺少模型时不留下半套新头像。
  await fs.mkdir(output, { recursive: true });
  for (const [file, image] of images) await fs.writeFile(path.join(output, file), image);
  await fs.writeFile(path.join(output, 'manifest.json'), JSON.stringify({ license: 'CC0-1.0',
    renderSize: RENDER_SIZE, idleTime: IDLE_TIME, quality: WEBP_QUALITY, sourceFiles, assets }, null, 2) + '\n');
  console.log(`${assets.length} 种怪物外观的头像合计 ${(total / 1024).toFixed(1)} KiB，输出到 ${output}`);
} finally {
  await browser?.close();
  await server.close();
}
