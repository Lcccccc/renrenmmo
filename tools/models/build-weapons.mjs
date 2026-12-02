// 把 Quaternius 的 LowPoly Medieval Weapons 免费包转换成游戏武器和图标。
//
// 用法：node build-weapons.mjs <素材总目录> [输出目录]
// 源包只有 OBJ/FBX/Blend；这里直接读取 OBJ 和 MTL，不创建或替换任何网格。

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, prune, quantize } from '@gltf-transform/functions';
import sharp from 'sharp';
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const sourceRoot = process.argv[2];
const outDir = process.argv[3] ?? path.join(here, '../../packages/client/public/models');
if (!sourceRoot) {
  console.error('用法：node build-weapons.mjs <素材总目录> [输出目录]');
  process.exit(1);
}

const packName = 'Medieval Weapons Pack by Quaternius';
const candidates = [sourceRoot, path.join(sourceRoot, packName)];
const packDir = candidates.find((entry) => fs.existsSync(path.join(entry, 'OBJ/Sword.obj')));
if (!packDir) throw new Error(`找不到 ${packName} 的 OBJ 目录`);
const modelDir = path.join(packDir, 'OBJ');
const sourcePage = 'https://quaternius.itch.io/lowpoly-medieval-weapons';
const io = new NodeIO().registerExtensions([KHRMeshQuantization]);
const loader = new OBJLoader();
const ICON_SIZE = 64;
const ICON_COLUMNS = 6;

const specs = [
  { id: 'blade_1', source: 'Sword', kind: 'blade' },
  { id: 'blade_2', source: 'Sword_2', kind: 'blade' },
  { id: 'blade_3', source: 'Sword_Big', kind: 'blade' },
  { id: 'blade_4', source: 'Claymore', kind: 'blade' },
  { id: 'blade_5', source: 'Sword_Golden', kind: 'blade' },
  { id: 'axe_1', source: 'Axe_Small', kind: 'axe' },
  { id: 'axe_2', source: 'Axe', kind: 'axe' },
  { id: 'axe_3', source: 'Axe_Double', kind: 'axe' },
  { id: 'axe_4', source: 'Axe_Double', kind: 'axe' },
  { id: 'axe_5', source: 'Axe_Double', kind: 'axe' },
  { id: 'hammer_1', source: 'Hammer_Small', kind: 'hammer' },
  { id: 'hammer_2', source: 'Hammer_Double', kind: 'hammer' },
  { id: 'hammer_3', source: 'Hammer_Double', kind: 'hammer' },
  { id: 'hammer_4', source: 'Hammer_Double', kind: 'hammer' },
  { id: 'hammer_5', source: 'Hammer_Double', kind: 'hammer' },
  { id: 'shield_1', source: 'Shield_Round', kind: 'shield' },
  { id: 'shield_2', source: 'Shield_Heater_2', kind: 'shield' },
  { id: 'shield_3', source: 'Shield_Celtic_Golden', kind: 'shield' },
];

const TARGET_SIZE = { blade: 1.38, axe: 1.18, hammer: 1.18, shield: 0.78 };
const GRIP_RATIO = { blade: 0.12, axe: 0.28, hammer: 0.28 };

function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function materialColors(file) {
  const colors = new Map();
  let current = '';
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const [command, ...values] = raw.trim().split(/\s+/);
    if (command === 'newmtl') current = values.join(' ');
    if (command === 'Kd' && current && values.length >= 3) colors.set(current, values.slice(0, 3).map(Number));
  }
  return colors;
}

function finish(name) {
  if (/gold/i.test(name)) return { metalness: 0.88, roughness: 0.2 };
  if (/steel|iron|metal|silver|blade/i.test(name)) return { metalness: 0.82, roughness: 0.27 };
  if (/wood/i.test(name)) return { metalness: 0, roughness: 0.72 };
  return { metalness: 0.08, roughness: 0.58 };
}

function sourceBounds(object) {
  const bounds = new THREE.Box3();
  object.updateMatrixWorld(true);
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const position = child.geometry.getAttribute('position');
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld);
      bounds.expandByPoint(point);
    }
  });
  if (bounds.isEmpty()) throw new Error('OBJ 没有顶点');
  return bounds;
}

function materialBounds(object, pattern) {
  const bounds = new THREE.Box3();
  object.updateMatrixWorld(true);
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const position = child.geometry.getAttribute('position');
    const index = child.geometry.getIndex();
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    const groups = child.geometry.groups.length
      ? child.geometry.groups
      : [{ start: 0, count: index?.count ?? position.count, materialIndex: 0 }];
    const point = new THREE.Vector3();
    for (const group of groups) {
      const name = materials[group.materialIndex ?? 0]?.name ?? '';
      if (!pattern.test(name)) continue;
      for (let i = group.start; i < group.start + group.count; i++) {
        point.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(child.matrixWorld);
        bounds.expandByPoint(point);
      }
    }
  });
  return bounds;
}

function convert(spec) {
  const objFile = path.join(modelDir, `${spec.source}.obj`);
  const mtlFile = path.join(modelDir, `${spec.source}.mtl`);
  const object = loader.parse(fs.readFileSync(objFile, 'utf8'));
  const colors = materialColors(mtlFile);
  const sourceBox = sourceBounds(object);
  const sourceSize = sourceBox.getSize(new THREE.Vector3());
  const sourceCenter = sourceBox.getCenter(new THREE.Vector3());
  const handleBox = materialBounds(object, /wood|leather|grip|handle/i);
  const handleCenter = spec.kind === 'shield' || handleBox.isEmpty()
    ? sourceCenter
    : handleBox.getCenter(new THREE.Vector3());
  const longSide = spec.kind === 'shield' ? Math.max(sourceSize.x, sourceSize.y, sourceSize.z) : sourceSize.y;
  if (!(longSide > 0)) throw new Error(`${spec.source} 没有尺寸`);
  const scale = TARGET_SIZE[spec.kind] / longSide;
  const gripY = spec.kind === 'shield' ? sourceCenter.y : sourceBox.min.y + sourceSize.y * GRIP_RATIO[spec.kind];

  const bladeBox = spec.kind === 'axe' ? materialBounds(object, /steel|iron|metal|gold|blade/i) : null;
  const bladeCenter = bladeBox && !bladeBox.isEmpty() ? bladeBox.getCenter(new THREE.Vector3()) : null;
  const cuttingEdge = bladeBox && bladeCenter ? [
    [(bladeBox.max.x - handleCenter.x) * scale, (bladeBox.min.y - gripY) * scale,
      (bladeCenter.z - handleCenter.z) * scale],
    [(bladeBox.max.x - handleCenter.x) * scale, (bladeBox.max.y - gripY) * scale,
      (bladeCenter.z - handleCenter.z) * scale],
  ] : null;

  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene(spec.id);
  if (cuttingEdge) scene.setExtras({ cuttingEdge });
  doc.getRoot().setDefaultScene(scene);
  const materials = new Map();
  let triangles = 0;
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const geometry = child.geometry;
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
    const sourcePosition = geometry.getAttribute('position');
    const sourceNormal = geometry.getAttribute('normal');
    const positions = new Float32Array(sourcePosition.count * 3);
    const normals = new Float32Array(sourceNormal.count * 3);
    const point = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(child.matrixWorld);
    for (let i = 0; i < sourcePosition.count; i++) {
      point.fromBufferAttribute(sourcePosition, i).applyMatrix4(child.matrixWorld);
      positions[i * 3] = (point.x - handleCenter.x) * scale;
      positions[i * 3 + 1] = (point.y - gripY) * scale;
      positions[i * 3 + 2] = (point.z - handleCenter.z) * scale;
      normal.fromBufferAttribute(sourceNormal, i).applyMatrix3(normalMatrix).normalize().toArray(normals, i * 3);
    }
    const position = doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer);
    const normalsAccessor = doc.createAccessor().setType('VEC3').setArray(normals).setBuffer(buffer);
    const threeMaterials = Array.isArray(child.material) ? child.material : [child.material];
    const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: sourcePosition.count, materialIndex: 0 }];
    const mesh = doc.createMesh('Item');
    for (const group of groups) {
      const sourceMaterial = threeMaterials[group.materialIndex ?? 0];
      const name = sourceMaterial?.name || 'Default';
      let material = materials.get(name);
      if (!material) {
        const color = colors.get(name) ?? [0.45, 0.45, 0.45];
        const surface = finish(name);
        material = doc.createMaterial(name)
          .setBaseColorFactor([color[0], color[1], color[2], 1])
          .setMetallicFactor(surface.metalness)
          .setRoughnessFactor(surface.roughness)
          .setDoubleSided(true);
        materials.set(name, material);
      }
      const indexArray = sourcePosition.count <= 65535 ? new Uint16Array(group.count) : new Uint32Array(group.count);
      for (let i = 0; i < group.count; i++) indexArray[i] = group.start + i;
      mesh.addPrimitive(doc.createPrimitive()
        .setAttribute('POSITION', position)
        .setAttribute('NORMAL', normalsAccessor)
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(indexArray).setBuffer(buffer))
        .setMaterial(material));
      triangles += group.count / 3;
    }
    scene.addChild(doc.createNode('Item').setMesh(mesh));
  });
  return { doc, objFile, mtlFile, triangles: Math.round(triangles) };
}

async function icon(doc, kind) {
  const triangles = [];
  const bounds = new THREE.Box2();
  const rotation = new THREE.Matrix4().makeRotationFromEuler(
    new THREE.Euler(kind === 'shield' ? 0.12 : 0.2, -0.46, kind === 'shield' ? 0.08 : -0.62, 'ZYX'),
  );
  const light = new THREE.Vector3(-0.45, 0.75, 0.65).normalize();
  const half = light.clone().add(new THREE.Vector3(0, 0, 1)).normalize();
  const highlight = new THREE.Color(0xfff3d5);
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION');
      const indices = primitive.getIndices();
      const count = indices?.getCount() ?? position.getCount();
      const factor = primitive.getMaterial()?.getBaseColorFactor() ?? [0.6, 0.6, 0.6, 1];
      const roughness = primitive.getMaterial()?.getRoughnessFactor() ?? 0.6;
      const metalness = primitive.getMaterial()?.getMetallicFactor() ?? 0;
      const raw = [0, 0, 0];
      for (let i = 0; i + 2 < count; i += 3) {
        const vertexIndices = [0, 1, 2].map((offset) => indices ? indices.getScalar(i + offset) : i + offset);
        const vertices = vertexIndices.map((index) => {
          position.getElement(index, raw);
          return new THREE.Vector3(raw[0], raw[1], raw[2]).applyMatrix4(rotation);
        });
        const normal = vertices[1].clone().sub(vertices[0]).cross(vertices[2].clone().sub(vertices[0])).normalize();
        if (normal.z <= 0) continue;
        for (const vertex of vertices) bounds.expandByPoint(new THREE.Vector2(vertex.x, vertex.y));
        const specular = Math.max(0, normal.dot(half)) ** (5 + (1 - roughness) * 28);
        const fill = new THREE.Color(factor[0], factor[1], factor[2])
          .multiplyScalar(0.5 + Math.max(0, normal.dot(light)) * 0.9)
          .lerp(highlight, specular * (0.05 + metalness * 0.8) * (1 - roughness))
          .getHexString(THREE.SRGBColorSpace);
        triangles.push({ vertices, fill, depth: vertices.reduce((sum, vertex) => sum + vertex.z, 0) });
      }
    }
  }
  if (bounds.isEmpty() || !triangles.length) throw new Error('武器模型无法生成图标');
  const size = bounds.getSize(new THREE.Vector2());
  const middle = bounds.getCenter(new THREE.Vector2());
  const scale = 56 / Math.max(size.x, size.y);
  const polygons = triangles.sort((a, b) => a.depth - b.depth).map(({ vertices, fill }) => {
    const points = vertices.map((vertex) =>
      `${(32 + (vertex.x - middle.x) * scale).toFixed(2)},${(32 - (vertex.y - middle.y) * scale).toFixed(2)}`).join(' ');
    return `<polygon points="${points}" fill="#${fill}" stroke="#${fill}" stroke-width=".18"/>`;
  });
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">${polygons.join('')}</svg>`))
    .png().toBuffer();
}

async function build(spec) {
  const converted = convert(spec);
  const image = await icon(converted.doc, spec.kind);
  await converted.doc.transform(
    prune(),
    dedup(),
    quantize({ quantizePosition: 14, quantizeNormal: 10 }),
    prune(),
  );
  const bytes = await io.writeBinary(converted.doc);
  fs.mkdirSync(outDir, { recursive: true });
  const output = `item_${spec.id}.glb`;
  fs.writeFileSync(path.join(outDir, output), bytes);
  console.log(`${output}  ${(bytes.byteLength / 1024).toFixed(1)} KB，${converted.triangles} 个三角形`);
  return {
    icon: { input: image },
    asset: {
      id: spec.id,
      output,
      source: path.relative(sourceRoot, converted.objFile),
      objSha256: sha256(converted.objFile),
      mtlSha256: sha256(converted.mtlFile),
      license: 'CC0-1.0',
      triangles: converted.triangles,
      bytes: bytes.byteLength,
    },
  };
}

const built = [];
for (const spec of specs) built.push(await build(spec));
const total = built.reduce((sum, entry) => sum + entry.asset.bytes, 0);
if (total > 2 * 1024 * 1024) throw new Error(`武器模型共 ${(total / 1048576).toFixed(2)} MiB，超过 2 MiB 上限`);

const rows = Math.ceil(built.length / ICON_COLUMNS);
const uiDir = path.resolve(outDir, '../ui');
fs.mkdirSync(uiDir, { recursive: true });
await sharp({
  create: {
    width: ICON_COLUMNS * ICON_SIZE,
    height: rows * ICON_SIZE,
    channels: 4,
    background: '#00000000',
  },
}).composite(built.map((entry, index) => ({
  input: entry.icon.input,
  left: (index % ICON_COLUMNS) * ICON_SIZE,
  top: Math.floor(index / ICON_COLUMNS) * ICON_SIZE,
}))).webp({ quality: 95, alphaQuality: 100 }).toFile(path.join(uiDir, 'quaternius-weapons.webp'));

fs.writeFileSync(path.join(outDir, 'weapons-manifest.json'), JSON.stringify({
  generatedBy: 'tools/models/build-weapons.mjs',
  sourcePack: packName,
  sourcePage,
  license: 'CC0-1.0',
  assets: built.map((entry) => entry.asset),
}, null, 2) + '\n');
console.log(`武器模型合计 ${(total / 1024).toFixed(1)} KB，图标 ${built.length} 枚`);
