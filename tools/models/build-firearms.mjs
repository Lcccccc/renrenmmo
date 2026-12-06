// 从 Ultimate Gun Pack 的真实 OBJ/MTL 构建七档手枪，不生成替代网格。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, prune, quantize } from '@gltf-transform/functions';
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import sharp from 'sharp';
import { weaponIcon } from './weapon-icons.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const sourceRoot = process.argv[2];
if (!sourceRoot) throw new Error('用法：node build-firearms.mjs <素材总目录> [输出目录]');
const out = process.argv[3] ?? path.join(here, '../../packages/client/public/models');
const pack = path.join(sourceRoot, 'Ultimate Gun Pack');
const licenseFile = path.join(pack, 'License.txt');
if (!fs.readFileSync(licenseFile, 'utf8').includes('CC0 1.0 Universal')) throw new Error('枪械包授权与预期不符');
const specs = [
  ['pistol_1', 'Pistol_2'], ['pistol_2', 'Pistol_1'], ['pistol_3', 'Pistol_3'],
  ['pistol_4', 'Pistol_3'], ['pistol_5', 'Pistol_4'], ['pistol_6', 'Pistol_5'],
  ['pistol_7', 'Pistol_6'],
];
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const assets = [];
for (const [id, source] of specs) {
const obj = path.join(pack, `OBJ/${source}.obj`), mtl = path.join(pack, `OBJ/${source}.mtl`);
const colors = new Map(); let current = '';
for (const line of fs.readFileSync(mtl, 'utf8').split(/\r?\n/)) {
  const [key, ...values] = line.trim().split(/\s+/);
  if (key === 'newmtl') current = values.join(' ');
  if (key === 'Kd') colors.set(current, values.map(Number));
}
const object = new OBJLoader().parse(fs.readFileSync(obj, 'utf8'));
const bounds = new THREE.Box3().setFromObject(object);
const grip = new THREE.Box3();
object.traverse(child => {
  if (!child.isMesh) return;
  const materials = [].concat(child.material), p = child.geometry.getAttribute('position');
  for (const group of child.geometry.groups) {
    if (!/wood/i.test(materials[group.materialIndex].name)) continue;
    for (let i = group.start; i < group.start + group.count; i++) grip.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, i));
  }
});
// 四至六号枪没有木质材质。这组模型共用坐标系，握柄沿用同包手枪的标定。
const center = grip.isEmpty() ? new THREE.Vector3(0, -0.1, 0) : grip.getCenter(new THREE.Vector3());
const scale = .30 / (bounds.max.x - bounds.min.x);
const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene(id);
doc.getRoot().setDefaultScene(scene);
const materials = new Map(); let triangles = 0;
object.traverse(child => {
  if (!child.isMesh) return;
  const geometry = child.geometry, p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
  const positions = new Float32Array(p.count * 3), normals = new Float32Array(n.count * 3);
  for (let i = 0; i < p.count; i++) {
    positions.set([-p.getZ(i) * scale, (p.getY(i) - center.y) * scale, (p.getX(i) - center.x) * scale], i * 3);
    normals.set([-n.getZ(i), n.getY(i), n.getX(i)], i * 3);
  }
  const position = doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer);
  const normal = doc.createAccessor().setType('VEC3').setArray(normals).setBuffer(buffer);
  const mesh = doc.createMesh('Pistol'), sourceMaterials = [].concat(child.material);
  for (const group of geometry.groups) {
    const name = sourceMaterials[group.materialIndex].name;
    if (!materials.has(name)) {
      const metal = /metal/i.test(name), wood = /wood/i.test(name);
      const tone = id === 'pistol_4' ? [1.2, .94, .72] : id === 'pistol_7' ? [.92, 1.15, 1.2] : [1, 1, 1];
      materials.set(name, doc.createMaterial(name).setBaseColorFactor([...(colors.get(name) ?? [.15,.15,.15])
        .map((value, i) => Math.min(1, value * 2.5 * tone[i])), 1])
        .setMetallicFactor(metal ? .85 : 0).setRoughnessFactor(metal ? .28 : wood ? .68 : .48));
    }
    const indices = Uint16Array.from({ length: group.count }, (_, i) => group.start + i);
    mesh.addPrimitive(doc.createPrimitive().setAttribute('POSITION', position).setAttribute('NORMAL', normal)
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buffer)).setMaterial(materials.get(name)));
    triangles += group.count / 3;
  }
  scene.addChild(doc.createNode('Pistol').setMesh(mesh));
});
// 枪口取原模型前端截面的中心，避免用包围盒顶点把闪光放到准星上。
const muzzle = new THREE.Box3();
object.traverse(child => {
  if (!child.isMesh) return;
  const p = child.geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) if (p.getX(i) > bounds.max.x - .03)
    muzzle.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, i));
});
const tip = muzzle.getCenter(new THREE.Vector3());
scene.addChild(doc.createNode('Muzzle').setTranslation([-tip.z * scale, (tip.y - center.y) * scale, (tip.x - center.x) * scale]));
// 图标沿侧面取景；仅旋转原几何体绘制，不改变发布模型。
const iconDoc = await new NodeIO().readJSON(await new NodeIO().writeJSON(doc));
for (const mesh of iconDoc.getRoot().listMeshes()) for (const primitive of mesh.listPrimitives()) {
  const p = primitive.getAttribute('POSITION');
  // 多个材质共享同一访问器，只处理一次。
  if (p.getExtras().iconRotated) continue;
  const data = p.getArray();
  for (let i = 0; i < data.length; i += 3) { const x = data[i]; data[i] = data[i + 2]; data[i + 2] = -x; }
  p.setArray(data).setExtras({ iconRotated: true });
}
const png = await weaponIcon(iconDoc, 'pistol');
await doc.transform(prune({ keepLeaves: true }), dedup(), quantize({ quantizePosition: 14, quantizeNormal: 10 }));
const bytes = await new NodeIO().registerExtensions([KHRMeshQuantization]).writeBinary(doc);
if (bytes.byteLength > 256 * 1024) throw new Error(`${id} 超过 256 KiB 预算`);
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(path.join(out, '../ui'), { recursive: true });
fs.writeFileSync(path.join(out, `item_${id}.glb`), bytes);
await sharp(png).webp({ quality: 95, alphaQuality: 100 }).toFile(path.join(out, `../ui/${id}.webp`));
assets.push({ id, output: `item_${id}.glb`, source: path.relative(sourceRoot, obj),
  objSha256: hash(obj), mtlSha256: hash(mtl), triangles, bytes: bytes.byteLength,
  grip: grip.isEmpty() ? '同系握柄标定' : '木质握把中心', forward: '+Z', muzzle: 'Muzzle' });
console.log(`${id}：${triangles} 个三角形，${(bytes.byteLength / 1024).toFixed(1)} KiB`);
}
fs.writeFileSync(path.join(out, 'firearms-manifest.json'), JSON.stringify({
  generatedBy: 'tools/models/build-firearms.mjs', builderSha256: hash(fileURLToPath(import.meta.url)),
  sourcePack: 'Ultimate Gun Pack', license: 'CC0-1.0',
  sourcePage: 'https://quaternius.com/packs/ultimategun.html',
  licenseFile: 'Ultimate Gun Pack/License.txt', licenseSha256: hash(licenseFile),
  assets,
}, null, 2) + '\n');
