import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AVATAR_BODIES } from '@mmo/shared';

interface Primitive { material: number; indices: number; attributes: Record<string, number> }
interface Glb {
  materials: Array<{ name: string }>;
  meshes: Array<{ name: string; primitives: Primitive[]; extras?: { bodyLayers: number; sourceTriangles: number } }>;
  accessors: Array<{ bufferView: number; byteOffset?: number; type: string; componentType: number; count: number }>;
  bufferViews: Array<{ byteOffset?: number; byteStride?: number }>;
}
const modelDir = fileURLToPath(new URL('../public/models', import.meta.url));
const components: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const bytes: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

function read(file: string) {
  const data = fs.readFileSync(file), length = data.readUInt32LE(12);
  const json = JSON.parse(data.subarray(20, 20 + length).toString()) as Glb;
  const binary = data.subarray(28 + length);
  function elements(id: number): Buffer[] {
    const accessor = json.accessors[id], view = json.bufferViews[accessor.bufferView];
    const size = components[accessor.type] * bytes[accessor.componentType];
    const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    return Array.from({ length: accessor.count }, (_, i) => {
      const start = offset + i * (view.byteStride ?? size);
      return binary.subarray(start, start + size);
    });
  }
  const body = json.meshes.find(mesh => mesh.name === 'Body')!;
  const skin = body.primitives.find(primitive => json.materials[primitive.material].name === 'Skin')!;
  const layers = new Map<string, string[]>();
  for (const primitive of body.primitives) {
    const restored = { ...primitive.attributes };
    if (restored.TEXCOORD_0 === undefined) {
      // 旧兼容模型的纯色分区省略了 UV，但与 Skin 共用整身顶点。
      // 用旧 Skin 的原始 UV 补齐对照，仍逐三角面比较 UV，而不是忽略新增属性。
      expect(restored.POSITION).toBe(skin.attributes.POSITION);
      restored.TEXCOORD_0 = skin.attributes.TEXCOORD_0;
    }
    const attributes = Object.entries(restored).sort(([a], [b]) => a.localeCompare(b));
    const vertexData = attributes.map(([, id]) => elements(id));
    const vertices = vertexData[0].map((_, i) => vertexData.map(attribute => attribute[i].toString('hex')).join('/'));
    const indices = elements(primitive.indices).map(value => value.readUIntLE(0, value.length));
    const triangles: string[] = [];
    for (let i = 0; i < indices.length; i += 3) {
      triangles.push(indices.slice(i, i + 3).map(index => vertices[index]).join(';'));
    }
    layers.set(json.materials[primitive.material].name, triangles);
  }
  return { body, layers };
}

describe('身体分区保留 Quaternius 原网格', () => {
  it.each(AVATAR_BODIES)('%s 没有丢失、重复或修改三角面、法线、UV 与蒙皮权重', id => {
    const [model, body] = id.split('-');
    const file = `human_${model}${body === 'superhero' ? '' : `_${body}`}.glb`;
    const old = read(path.join(modelDir, file)), current = read(path.join(modelDir, 'characters-v2', file));
    expect(current.body.extras?.bodyLayers).toBe(2);
    expect([...current.layers.keys()].sort()).toEqual(['Skin', 'Shirt', 'UpperSleeves', 'LowerSleeves', 'Hands', 'Pants', 'Boots'].sort());
    const groups: Record<string, string[]> = { Skin: ['Skin', 'Hands'], Shirt: ['Shirt', 'UpperSleeves', 'LowerSleeves'], Pants: ['Pants'], Boots: ['Boots'] };
    for (const [name, parts] of Object.entries(groups)) {
      for (const part of parts) expect(current.layers.get(part)!.length, part).toBeGreaterThan(0);
      const actual = parts.flatMap(part => current.layers.get(part)!).sort(), expected = old.layers.get(name)!.sort();
      expect(actual.length, name).toBe(expected.length);
      expect(actual.findIndex((triangle, i) => triangle !== expected[i]), `${name} 首个不一致的三角面`).toBe(-1);
    }
    expect([...current.layers.values()].reduce((sum, triangles) => sum + triangles.length, 0)).toBe(current.body.extras?.sourceTriangles);
  });
});
