// 把 Quaternius Modular Character Outfits - Fantasy 的免费模块合并成游戏运行时资源。
//
// 用法：node build-outfits.mjs <素材总目录> [输出目录]
// 输出的四个 GLB 只保留 Quaternius 原始网格、骨骼和 PBR 贴图；不创建替代几何体。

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
const outDir = process.argv[3] ?? path.join(here, '../../packages/client/public/models/outfits');
if (!sourceRoot) {
  console.error('用法：node build-outfits.mjs <素材总目录> [输出目录]');
  process.exit(1);
}

const packName = 'Modular Character Outfits - Fantasy[Standard]';
const candidates = [
  sourceRoot,
  path.join(sourceRoot, packName),
  path.join(sourceRoot, packName, packName),
];
const packDir = candidates.find((entry) => fs.existsSync(path.join(entry, 'Exports/glTF (Godot-Unreal)/Modular Parts')));
if (!packDir) throw new Error(`找不到 ${packName} 的 glTF 模块目录`);
const modelDir = path.join(packDir, 'Exports/glTF (Godot-Unreal)/Modular Parts');
const licenseFile = path.join(packDir, 'License_Standard.txt');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const ICON_SIZE = 64;
const ICON_COLUMNS = 6;

const bundles = {
  male_peasant: {
    chest: 'Male_Peasant_Body', hands: 'Male_Peasant_Arms', legs: 'Male_Peasant_Legs', feet: 'Male_Peasant_Feet',
  },
  female_peasant: {
    chest: 'Female_Peasant_Body', hands: 'Female_Peasant_Arms', legs: 'Female_Peasant_Legs', feet: 'Female_Peasant_Feet',
  },
  male_ranger: {
    head: 'Male_Ranger_Head_Hood', chest: 'Male_Ranger_Body', hands: 'Male_Ranger_Arms',
    legs: 'Male_Ranger_Legs', feet: 'Male_Ranger_Feet_Boots', shoulders: 'Male_Ranger_Acc_Pauldron',
  },
  female_ranger: {
    head: 'Female_Ranger_Head_Hood', chest: 'Female_Ranger_Body', hands: 'Female_Ranger_Arms',
    legs: 'Female_Ranger_Legs', feet: 'Female_Ranger_Feet', shoulders: 'Female_Ranger_Acc_Pauldrons',
  },
};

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
    texture.setImage(await sharp(image)
      .resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: dataMap ? 91 : 88, alphaQuality: 96, effort: 6 })
      .toBuffer()).setMimeType('image/webp');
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

const iconColors = {
  cloth: [0x7484ae, 0x5069a0],
  leather: [0x8c6848, 0x4e7258],
  plate: [0x93a8b2, 0xc7aa59],
};

function descendants(node) {
  const out = [node];
  for (const child of node.listChildren()) out.push(...descendants(child));
  return out;
}

async function outfitIcon(spec, documents) {
  const style = spec.slot === 'head' || spec.material !== 'cloth' ? 'ranger' : 'peasant';
  const doc = documents.get(`male_${style}`);
  const names = [`Outfit_${spec.slot}`];
  if (spec.slot === 'chest' && style === 'ranger' && (spec.material === 'plate' || spec.tier >= 2)) {
    names.push('Outfit_shoulders');
  }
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
        const skin = /^MI_Regular_(?:Male|Female)$/.test(primitive.getMaterial()?.getName() ?? '');
        const base = new T.Color(skin ? 0xc99772 : iconColors[spec.material][spec.tier - 1]);
        const roughness = skin ? 0.6 : spec.material === 'plate' ? 0.3 : spec.material === 'leather' ? 0.58 : 0.82;
        const metalness = !skin && spec.material === 'plate' ? 0.72 : 0;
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
  }))).webp({ quality: 95, alphaQuality: 100 }).toFile(path.join(uiDir, 'quaternius-outfits.webp'));
  const obsolete = path.join(uiDir, 'armory.webp');
  if (fs.existsSync(obsolete)) fs.unlinkSync(obsolete);
  console.log(`quaternius-outfits.webp  ${icons.length} 枚图标，${ICON_COLUMNS} 列 ${rows} 行`);
}

if (!fs.existsSync(licenseFile)) throw new Error(`缺少素材许可证：${licenseFile}`);
const assets = [];
for (const [name, parts] of Object.entries(bundles)) assets.push(await buildBundle(name, parts));
await writeOutfitIcons();
const total = assets.reduce((sum, entry) => sum + entry.bytes, 0);
if (total > 8 * 1024 * 1024) throw new Error(`服装模型共 ${(total / 1048576).toFixed(2)} MiB，超过 8 MiB 上限`);
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({
  generatedBy: 'tools/models/build-outfits.mjs',
  sourcePack: packName,
  license: { file: path.relative(sourceRoot, licenseFile), sha256: sha256(licenseFile), id: 'CC0-1.0' },
  assets,
}, null, 2) + '\n');
console.log(`服装模型合计 ${(total / 1048576).toFixed(2)} MiB`);
