// 从 Ultimate RPG Items Pack 的真实 OBJ/MTL 构建高阶补给和材料。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, prune, quantize } from '@gltf-transform/functions';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import * as THREE from 'three';
import sharp from 'sharp';
import { weaponIcon } from './weapon-icons.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.argv[2];
if (!root) throw new Error('用法：node build-advanced-items.mjs <素材总目录> [输出目录]');
const out = process.argv[3] ?? path.join(here, '../../packages/client/public/models');
const pack = path.join(root, 'Ultimate RPG Items Pack');
const license = path.join(pack, 'License.txt');
if (!fs.readFileSync(license, 'utf8').includes('CC0 1.0 Universal')) throw new Error('物品包授权与预期不符');
const mageOnly = process.argv.includes('--mage-only');
const specs = mageOnly ? [['mana_potion', 'Potion2_Filled'], ['greater_mana_potion', 'Potion8_Filled']] : [
  ['rations', 'ChickenLeg'], ['concentrated_potion', 'Potion4_Filled'],
  ['treasure_scroll', 'Scroll'], ['fire_resist_potion', 'Potion9_Filled'],
  ['refined_iron', 'Mineral'], ['guard_bone', 'Bone'],
  ['rift_crystal', 'Crystal3'], ['dragon_ember', 'Crystal5'],
];
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const io = new NodeIO().registerExtensions([KHRMeshQuantization]);
const icons = [], assets = [];
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(path.join(out, '../ui'), { recursive: true });

for (const [id, source] of specs) {
  const objFile = path.join(pack, `OBJ/${source}.obj`), mtlFile = path.join(pack, `OBJ/${source}.mtl`);
  const color = new Map(); let current = '';
  for (const line of fs.readFileSync(mtlFile, 'utf8').split(/\r?\n/)) {
    const [key, ...values] = line.trim().split(/\s+/);
    if (key === 'newmtl') current = values.join(' ');
    if (key === 'Kd') color.set(current, values.map(Number));
  }
  const sourceObject = new OBJLoader().parse(fs.readFileSync(objFile, 'utf8'));
  const bounds = new THREE.Box3().setFromObject(sourceObject);
  const middle = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const scale = .5 / Math.max(size.x, size.y, size.z);
  const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene(id);
  doc.getRoot().setDefaultScene(scene);
  const materials = new Map(); let triangles = 0;
  sourceObject.traverse(child => {
    if (!child.isMesh) return;
    const geometry = child.geometry, p = geometry.getAttribute('position');
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
    const n = geometry.getAttribute('normal');
    const positions = new Float32Array(p.count * 3), normals = new Float32Array(n.count * 3);
    for (let i = 0; i < p.count; i++) {
      positions.set([(p.getX(i) - middle.x) * scale, (p.getY(i) - bounds.min.y) * scale,
        (p.getZ(i) - middle.z) * scale], i * 3);
      normals.set([n.getX(i), n.getY(i), n.getZ(i)], i * 3);
    }
    const position = doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer);
    const normal = doc.createAccessor().setType('VEC3').setArray(normals).setBuffer(buffer);
    const mesh = doc.createMesh('Item'), sourceMaterials = [].concat(child.material);
    const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: p.count, materialIndex: 0 }];
    for (const group of groups) {
      const name = sourceMaterials[group.materialIndex]?.name ?? 'Default';
      if (!materials.has(name)) {
        const metal = /metal|iron|gold|silver/i.test(name);
        const raw = mageOnly && /potion|liquid|red|green|purple/i.test(name) ? [.05, .28, .5] : color.get(name) ?? [.35, .35, .35];
        materials.set(name, doc.createMaterial(name)
          .setBaseColorFactor([...raw.map(value => Math.min(1, value * 2)), 1])
          .setMetallicFactor(metal ? .75 : 0).setRoughnessFactor(metal ? .3 : .65));
      }
      const indices = Uint32Array.from({ length: group.count }, (_, i) => group.start + i);
      mesh.addPrimitive(doc.createPrimitive().setAttribute('POSITION', position).setAttribute('NORMAL', normal)
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buffer))
        .setMaterial(materials.get(name)));
      triangles += group.count / 3;
    }
    scene.addChild(doc.createNode('Item').setMesh(mesh));
  });
  icons.push(await weaponIcon(doc, 'shield'));
  await doc.transform(prune(), dedup(), quantize({ quantizePosition: 14, quantizeNormal: 10 }));
  const bytes = await io.writeBinary(doc);
  const output = `item_${id}.glb`;
  fs.writeFileSync(path.join(out, output), bytes);
  assets.push({ id, output, source: path.relative(root, objFile), objSha256: sha(objFile),
    mtlSha256: sha(mtlFile), license: 'CC0-1.0', triangles, bytes: bytes.byteLength });
  console.log(`${output} ${(bytes.byteLength / 1024).toFixed(1)} KiB`);
}
await sharp({ create: { width: specs.length * 64, height: 64, channels: 4, background: '#00000000' } })
  .composite(icons.map((input, i) => ({ input, left: i * 64, top: 0 })))
  .webp({ quality: 95, alphaQuality: 100 }).toFile(path.join(out, mageOnly ? '../ui/mage-items.webp' : '../ui/advanced-items.webp'));
fs.writeFileSync(path.join(out, mageOnly ? 'mage-items-manifest.json' : 'advanced-items-manifest.json'), JSON.stringify({
  generatedBy: 'tools/models/build-advanced-items.mjs', builderSha256: sha(fileURLToPath(import.meta.url)),
  sourcePack: 'Ultimate RPG Items Pack', sourcePage: 'https://quaternius.com/packs/ultimaterpg.html',
  license: 'CC0-1.0', licenseSha256: sha(license), assets,
}, null, 2) + '\n');
