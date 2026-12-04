// 把 Quaternius Modular Character Outfits - Fantasy Source 模块合并成游戏运行时资源。
//
// 用法：node build-outfits.mjs <素材总目录> [输出目录]
// 八个 GLB 与旧资源分开发布，只保留原始网格、骨骼和 PBR 贴图；不创建替代几何体。

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, prune, quantize, unpartition } from '@gltf-transform/functions';
import sharp from 'sharp';
import * as T from 'three';

const here = path.dirname(fileURLToPath(import.meta.url));
const sourceRoot = process.argv[2];
const catalogFile = path.join(here, '../../packages/client/src/outfitCatalog.json');
const catalog = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
const outDir = process.argv[3] ?? path.join(here, '../../packages/client/public/models', catalog.directory);
if (!sourceRoot) {
  console.error('用法：node build-outfits.mjs <素材总目录> [输出目录]');
  process.exit(1);
}

const packName = 'Modular Character Outfits - Fantasy[Source]';
const candidates = [
  sourceRoot,
  path.join(sourceRoot, packName),
  path.join(sourceRoot, packName, packName),
];
const packDir = candidates.find((entry) => fs.existsSync(path.join(entry, 'Exports/glTF (Godot-Unreal)/Modular Parts')));
if (!packDir) throw new Error(`找不到 ${packName} 的 glTF 模块目录`);
const modelDir = path.join(packDir, 'Exports/glTF (Godot-Unreal)/Modular Parts');
const licenseFile = path.join(packDir, 'License_Source.txt');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const ICON_SIZE = 64;
const ICON_COLUMNS = 6;

const bundles = catalog.bundles;
const textureCache = new Map();

function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function triangleCount(doc) {
  let count = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      count += (primitive.getIndices()?.getCount() ?? primitive.getAttribute('POSITION').getCount()) / 3;
    }
  }
  return Math.round(count);
}

async function compressTextures(doc) {
  if (!doc.getRoot().listTextures().length) return;
  doc.createExtension(EXTTextureWebP).setRequired(true);
  for (const texture of doc.getRoot().listTextures()) {
    const image = texture.getImage();
    if (!image) continue;
    const dataMap = /normal|orm|rough|metal/i.test(texture.getName());
    const key = createHash('sha256').update(image).update(String(dataMap)).digest('hex');
    let compressed = textureCache.get(key);
    if (!compressed) {
      compressed = await sharp(image)
        .resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: dataMap ? 91 : 88, alphaQuality: 96, effort: 6 }).toBuffer();
      textureCache.set(key, compressed);
    }
    texture.setImage(compressed).setMimeType('image/webp');
  }
}

async function buildBundle(name, parts) {
  const doc = new Document();
  const scene = doc.createScene(name);
  const sources = [];
  for (const [part, sourceName] of Object.entries(parts)) {
    const file = path.join(modelDir, `${sourceName}.gltf`);
    if (!fs.existsSync(file)) throw new Error(`缺少服装素材：${file}`);
    const source = await io.read(file);
    // 源服装里个别部件带跑步演示，不能合并进人物的正式动作或保留无用关键帧。
    for (const animation of source.getRoot().listAnimations()) animation.dispose();
    const sourceScene = source.getRoot().getDefaultScene() ?? source.getRoot().listScenes()[0];
    const copied = mergeDocuments(doc, source).get(sourceScene);
    if (!copied) throw new Error(`无法复制服装素材：${sourceName}`);
    const wrapper = doc.createNode(`Outfit_${part}`);
    for (const child of [...copied.listChildren()]) wrapper.addChild(child);
    scene.addChild(wrapper);
    copied.dispose();
    sources.push({
      part,
      file: path.relative(sourceRoot, file),
      gltfSha256: sha256(file),
      binSha256: sha256(path.join(modelDir, `${sourceName}.bin`)),
      textures: (JSON.parse(fs.readFileSync(file, 'utf8')).images ?? []).map(({ uri }) => {
        const textureFile = path.join(modelDir, decodeURIComponent(uri));
        return { file: path.relative(sourceRoot, textureFile), sha256: sha256(textureFile) };
      }),
    });
  }
  doc.getRoot().setDefaultScene(scene);
  await compressTextures(doc);
  await doc.transform(
    dedup(),
    prune(),
    unpartition(),
    quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeWeight: 10 }),
    prune(),
  );
  const bytes = await io.writeBinary(doc);
  if (bytes.byteLength > 3 * 1024 * 1024) throw new Error(`${name} 超过 3 MiB 上限`);
  fs.mkdirSync(outDir, { recursive: true });
  const output = `${name}.glb`;
  fs.writeFileSync(path.join(outDir, output), bytes);
  const entry = { output, sources, license: 'CC0-1.0', triangles: triangleCount(doc), bytes: bytes.byteLength };
  console.log(`${output}  ${(bytes.byteLength / 1024).toFixed(1)} KB，${entry.triangles} 个三角形`);
  return entry;
}

const iconTextures = new Map();
async function texturePixels(texture) {
  if (!texture) return null;
  if (!iconTextures.has(texture)) iconTextures.set(texture,
    await sharp(texture.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
  return iconTextures.get(texture);
}

function pixel(texture, uv) {
  if (!texture) return [1, 1, 1];
  const { data, info } = texture;
  const x = Math.min(info.width - 1, Math.floor(((uv[0] % 1 + 1) % 1) * info.width));
  const y = Math.min(info.height - 1, Math.floor(((uv[1] % 1 + 1) % 1) * info.height));
  const offset = (y * info.width + x) * info.channels;
  return [data[offset] / 255, data[offset + 1] / 255, data[offset + 2] / 255];
}

function descendants(node) {
  const out = [node];
  for (const child of node.listChildren()) out.push(...descendants(child));
  return out;
}

async function outfitIcon(spec, documents) {
  const definition = catalog.armor[spec.material];
  const style = spec.slot === 'head' ? definition.headStyle : definition.style;
  const doc = documents.get(`male_${style}`);
  const names = (spec.slot === 'chest' ? definition.chestParts[spec.tier - 1] : [spec.slot]).map(part => `Outfit_${part}`);
  const triangles = [];
  const bounds = new T.Box2();
  const rotation = new T.Matrix4().makeRotationFromEuler(new T.Euler(0.08, 0.48, 0, 'YXZ'));
  const light = new T.Vector3(-0.4, 0.75, 0.65).normalize();
  const half = light.clone().add(new T.Vector3(0, 0, 1)).normalize();
  const highlight = new T.Color(0xfff4d8);
  for (const name of names) {
    const wrapper = doc.getRoot().listNodes().find((node) => node.getName() === name);
    if (!wrapper) throw new Error(`${style} 缺少图标部件 ${name}`);
    for (const node of descendants(wrapper)) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      const world = new T.Matrix4().fromArray(node.getWorldMatrix());
      for (const primitive of mesh.listPrimitives()) {
        const position = primitive.getAttribute('POSITION');
        const indices = primitive.getIndices();
        const count = indices?.getCount() ?? position.getCount();
        const material = primitive.getMaterial();
        const skin = /^MI_Regular_(?:Male|Female)$/.test(material?.getName() ?? '');
        const baseTexture = await texturePixels(material?.getBaseColorTexture());
        const ormTexture = await texturePixels(material?.getMetallicRoughnessTexture());
        const uv = primitive.getAttribute('TEXCOORD_0');
        const factor = material?.getBaseColorFactor() ?? [1, 1, 1, 1];
        const tint = skin ? [1, 1, 1] : definition.tints[spec.tier - 1];
        const raw = [0, 0, 0];
        for (let i = 0; i + 2 < count; i += 3) {
          const vertexIndices = [0, 1, 2].map((offset) => indices ? indices.getScalar(i + offset) : i + offset);
          const vertices = vertexIndices.map((index) => {
            position.getElement(index, raw);
            return new T.Vector3(raw[0], raw[1], raw[2]).applyMatrix4(world).applyMatrix4(rotation);
          });
          const normal = vertices[1].clone().sub(vertices[0]).cross(vertices[2].clone().sub(vertices[0])).normalize();
          if (normal.z <= 0) continue;
          for (const vertex of vertices) bounds.expandByPoint(new T.Vector2(vertex.x, vertex.y));
          const centerUv = [0, 0];
          for (const index of vertexIndices) {
            if (uv) { const coords = uv.getElement(index, [0, 0]); centerUv[0] += coords[0] / 3; centerUv[1] += coords[1] / 3; }
          }
          const color = pixel(baseTexture, centerUv), orm = pixel(ormTexture, centerUv);
          const base = new T.Color().setRGB(...color, T.SRGBColorSpace)
            .multiply(new T.Color().setRGB(factor[0] * tint[0], factor[1] * tint[1], factor[2] * tint[2]));
          const roughness = (material?.getRoughnessFactor() ?? 1) * orm[1];
          const metalness = skin ? 0 : (material?.getMetallicFactor() ?? 1) * orm[2];
          const specular = Math.max(0, normal.dot(half)) ** (5 + (1 - roughness) * 28);
          const fill = base.clone()
            .multiplyScalar(0.5 + Math.max(0, normal.dot(light)) * 0.9)
            .lerp(highlight, specular * (0.05 + metalness * 0.8) * (1 - roughness))
            .getHexString(T.SRGBColorSpace);
          triangles.push({ vertices, fill, depth: vertices.reduce((sum, vertex) => sum + vertex.z, 0) });
        }
      }
    }
  }
  if (bounds.isEmpty() || !triangles.length) throw new Error(`${spec.material}_${spec.slot}_${spec.tier} 无法生成图标`);
  const size = bounds.getSize(new T.Vector2());
  const middle = bounds.getCenter(new T.Vector2());
  const scale = 56 / Math.max(size.x, size.y);
  const polygons = triangles.sort((a, b) => a.depth - b.depth).map(({ vertices, fill }) => {
    const points = vertices.map((vertex) =>
      `${(32 + (vertex.x - middle.x) * scale).toFixed(2)},${(32 - (vertex.y - middle.y) * scale).toFixed(2)}`).join(' ');
    return `<polygon points="${points}" fill="#${fill}" stroke="#${fill}" stroke-width=".18"/>`;
  });
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">${polygons.join('')}</svg>`))
    .png().toBuffer();
}

async function writeOutfitIcons() {
  const documents = new Map();
  for (const name of Object.keys(bundles)) documents.set(name, await io.read(path.join(outDir, `${name}.glb`)));
  const specs = [];
  for (const material of ['cloth', 'leather', 'plate']) {
    for (const tier of [1, 2]) {
      for (const slot of ['head', 'chest', 'hands', 'legs', 'feet']) specs.push({ material, tier, slot });
    }
  }
  const icons = [];
  for (const spec of specs) icons.push(await outfitIcon(spec, documents));
  const rows = Math.ceil(icons.length / ICON_COLUMNS);
  const uiDir = path.resolve(outDir, '../../ui');
  fs.mkdirSync(uiDir, { recursive: true });
  await sharp({
    create: {
      width: ICON_COLUMNS * ICON_SIZE,
      height: rows * ICON_SIZE,
      channels: 4,
      background: '#00000000',
    },
  }).composite(icons.map((input, index) => ({
    input,
    left: (index % ICON_COLUMNS) * ICON_SIZE,
    top: Math.floor(index / ICON_COLUMNS) * ICON_SIZE,
  }))).webp({ quality: 95, alphaQuality: 100 }).toFile(path.join(uiDir, 'quaternius-outfits-v2.webp'));
  console.log(`quaternius-outfits-v2.webp  ${icons.length} 枚图标，${ICON_COLUMNS} 列 ${rows} 行`);
}

if (!fs.existsSync(licenseFile)) throw new Error(`缺少素材许可证：${licenseFile}`);
const assets = [];
for (const [name, parts] of Object.entries(bundles)) assets.push(await buildBundle(name, parts));
await writeOutfitIcons();
const total = assets.reduce((sum, entry) => sum + entry.bytes, 0);
if (total > 12 * 1024 * 1024) throw new Error(`服装模型共 ${(total / 1048576).toFixed(2)} MiB，超过 12 MiB 上限`);
fs.copyFileSync(licenseFile, path.join(outDir, 'LICENSE.txt'));
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({
  generatedBy: 'tools/models/build-outfits.mjs',
  sourcePack: packName,
  catalogSha256: sha256(catalogFile),
  builderSha256: sha256(fileURLToPath(import.meta.url)),
  license: { file: path.relative(sourceRoot, licenseFile), sha256: sha256(licenseFile), id: 'CC0-1.0' },
  assets,
}, null, 2) + '\n');
console.log(`服装模型合计 ${(total / 1048576).toFixed(2)} MiB`);
