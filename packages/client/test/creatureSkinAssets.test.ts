import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const directory = new URL('../public/models/', import.meta.url);
const manifest = JSON.parse(fs.readFileSync(new URL('creatures-manifest.json', directory), 'utf8'));
function read(kind: string) {
  const bytes = fs.readFileSync(new URL(`monster_${kind}.glb`, directory));
  const length = bytes.readUInt32LE(12);
  return { bytes, json: JSON.parse(bytes.subarray(20, 20 + length).toString()), binary: bytes.subarray(28 + length) };
}

describe('狼与蛮牛的正式皮肤素材', () => {
  for (const [kind, triangles, joints] of [['wolf', 1962, 51], ['bull', 2418, 42]] as const) {
    it(`${kind} 保留原有面数、骨架和全部六种动作，UV 与蒙皮有效`, () => {
      const { json: gltf, binary } = read(kind);
      const readAccessor = (id: number): number[][] => {
        const a = gltf.accessors[id], b = gltf.bufferViews[a.bufferView];
        const components: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
        const count = components[a.type];
        const bytesPerComponent = a.componentType === 5126 ? 4 : a.componentType === 5123 || a.componentType === 5122 ? 2 : 1;
        const stride = b.byteStride ?? count * bytesPerComponent;
        const start = (b.byteOffset ?? 0) + (a.byteOffset ?? 0);
        const value = (offset: number) => {
          switch (a.componentType) {
            case 5126: return binary.readFloatLE(offset);
            case 5123: return binary.readUInt16LE(offset) / (a.normalized ? 65535 : 1);
            case 5122: return Math.max(-1, binary.readInt16LE(offset) / (a.normalized ? 32767 : 1));
            case 5121: return binary.readUInt8(offset) / (a.normalized ? 255 : 1);
            case 5120: return Math.max(-1, binary.readInt8(offset) / (a.normalized ? 127 : 1));
            default: throw new Error(`未识别的顶点类型 ${a.componentType}`);
          }
        };
        return Array.from({ length: a.count }, (_, i) => Array.from({ length: count }, (_, c) => value(start + i * stride + c * bytesPerComponent)));
      };
      expect(gltf.skins).toHaveLength(1);
      expect(gltf.skins[0].joints).toHaveLength(joints);
      const parts = gltf.meshes.flatMap((m: { primitives: unknown[] }) => m.primitives);
      expect(parts).toHaveLength(1);
      expect(parts.reduce((sum: number, p: { indices: number }) => sum + gltf.accessors[p.indices].count / 3, 0)).toBe(triangles);
      expect(gltf.animations.map((a: { name: string }) => a.name).sort()).toEqual(['Attack', 'Death', 'Hit', 'Idle', 'Move', 'Walk']);
      for (const animation of gltf.animations) {
        expect(animation.channels).toHaveLength(joints * 3);
        for (const channel of animation.channels) expect(gltf.nodes[channel.target.node]).toBeDefined();
      }
      for (const part of parts) {
        const attributes = part.attributes;
        expect(gltf.accessors[attributes.TEXCOORD_0].count).toBe(gltf.accessors[attributes.POSITION].count);
        expect(gltf.accessors[attributes.TANGENT].count).toBe(gltf.accessors[attributes.POSITION].count);
        for (const uv of readAccessor(attributes.TEXCOORD_0)) for (const value of uv) {
          expect(Number.isFinite(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(1);
        }
        for (const weights of readAccessor(attributes.WEIGHTS_0)) expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2);
        for (const ids of readAccessor(attributes.JOINTS_0)) for (const id of ids) expect(id).toBeLessThan(joints);
        for (const tangent of readAccessor(attributes.TANGENT)) {
          expect(tangent.every(Number.isFinite)).toBe(true);
          expect(Math.abs(tangent[3])).toBe(1);
        }
      }
    });

    it(`${kind} 共用三张有来源的图集与一次绘制，眼鼻与毛皮保持不同粗糙度`, () => {
      const { bytes, json: gltf, binary } = read(kind);
      const asset = manifest.assets.find((entry: { id: string }) => entry.id === kind);
      expect(asset.bytes).toBe(bytes.length);
      expect(asset.skin.source.license).toBe('CC0-1.0');
      expect(gltf.textures).toHaveLength(3);
      expect(gltf.images).toHaveLength(3);
      for (const input of asset.skin.inputs) {
        const source = fs.readFileSync(new URL(`../../../tools/models/creature-skins/${input.file}`, import.meta.url));
        expect(createHash('sha256').update(source).digest('hex')).toBe(input.sha256);
      }
      for (const texture of asset.skin.textures) {
        const image = gltf.images.find((i: { name: string }) => i.name === `${kind}_${texture.role}`);
        const view = gltf.bufferViews[image.bufferView];
        const data = binary.subarray(view.byteOffset, view.byteOffset + view.byteLength);
        expect(createHash('sha256').update(data).digest('hex')).toBe(texture.sha256);
        expect(texture.width).toBe(texture.role === 'roughness' ? 512 : 1024);
        expect(texture.height).toBe(texture.width);
        if (texture.role === 'color') {
          expect(texture.alpha).toBe('roughness');
          expect(data.subarray(12, 16).toString()).toBe('VP8X');
          expect(data[20] & 0x10).toBe(0x10);
        }
      }
      expect(gltf.materials).toHaveLength(1);
      const surfaces = asset.skin.settings.surfaces;
      expect(surfaces.Main[0]).toBeGreaterThan(.8);
      expect((surfaces.Eyes_Black ?? surfaces.Eye_Black)[0]).toBeLessThan(.3);
      for (const material of gltf.materials) {
        expect(material.extras.creatureSkin).toBe(1);
        expect(material.extras.creaturePackedSurface).toBe(2);
        expect(material.alphaMode ?? 'OPAQUE').toBe('OPAQUE');
        expect(material.pbrMetallicRoughness.metallicFactor).toBe(0);
        expect(material.pbrMetallicRoughness.baseColorTexture).toBeDefined();
        expect(material.pbrMetallicRoughness.roughnessFactor ?? 1).toBe(1);
        expect(material.pbrMetallicRoughness.metallicRoughnessTexture).toBeDefined();
        expect(material.normalTexture).toBeDefined();
      }
    });
  }

  it('八个物种和六个新增形态共用 8 MiB 下载预算，所有形态均保留原骨骼动作', () => {
    const creatures = manifest.assets.filter((entry: { id: string }) => entry.id !== 'contractStand');
    expect(creatures).toHaveLength(14);
    let total = 0;
    for (const asset of creatures) {
      const { bytes, json } = read(asset.id);
      total += bytes.length;
      expect(asset.bytes).toBe(bytes.length);
      expect(json.skins.length).toBeGreaterThan(0);
      expect(json.animations.map((a: { name: string }) => a.name)).toEqual(expect.arrayContaining(['Idle', 'Move', 'Attack', 'Hit', 'Death']));
      if (asset.id !== 'wolf' && asset.id !== 'bull') {
        expect(asset.skin).toBeUndefined();
        expect(json.materials.every((m: { extras?: { creatureSkin?: number } }) => !m.extras?.creatureSkin)).toBe(true);
      }
    }
    expect(total).toBeLessThanOrEqual(8 * 1024 * 1024);
  });
});
