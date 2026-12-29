import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AVATAR_MODELS, CLASS_SERIES, CLASS_SETS, ITEMS, SET_PIECE_SLOTS } from '@mmo/shared';
import type { ItemId } from '@mmo/shared';
import catalog from '../src/armorCatalog.json';
import { armorDesign, fittedBodyFile, itemModelRef, wornModelRef } from '../src/equipmentModels';
import { equipmentIcon } from '../src/equipmentIcons';

const slots = ['head', 'chest', 'shoulders', 'hands', 'belt', 'legs', 'feet'] as const;
const cm = { archer:3, adventurer:4, knight:5, mage:6 } as const;
const bytes = (file: string) => readFileSync(new URL('../public/' + file, import.meta.url));
const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
function glb(data: Buffer) {
  expect(data.toString('ascii',0,4)).toBe('glTF');
  expect(data.readUInt32LE(8)).toBe(data.length);
  return JSON.parse(data.toString('utf8',20,20 + data.readUInt32LE(12)));
}

describe('成人防具与少年原版分件', () => {
  it('四个职业各六套职业装和七套军装，按原 ID 逐件装卸，军装保留原来的五件计数规则', () => {
    const ids = new Set<string>();
    const icons = new Set<string>();
    expect(catalog.sets).toHaveLength(52);
    for (const role of Object.keys(cm) as Array<keyof typeof cm>) {
      const suits = catalog.sets.filter(set => set.role === role);
      expect(suits.map(set => set.id).sort()).toEqual([...CLASS_SERIES[role], ...CLASS_SETS[role]].sort());
      for (const suit of suits) {
        expect(suit.heel).toBe(cm[role]);
        expect(Object.keys(suit.items).sort()).toEqual([...slots].sort());
        for (const slot of slots) {
          const id = suit.items[slot] as ItemId;
          expect(ITEMS[id].slot).toBe(slot);
          expect(ITEMS[id].series || ITEMS[id].set).toBe(suit.id);
          expect(armorDesign(id)).toBe(suit);
          const icon = 'armor-' + suit.code + '-' + slot + '.webp';
          expect(equipmentIcon(id)).toEqual({ file:icon });
          icons.add(icon);
          ids.add(id);
          const drop = itemModelRef(id);
          expect(drop).toEqual(wornModelRef(id,'male','regular'));
          for (const sex of AVATAR_MODELS) {
            const ref = wornModelRef(id, sex, 'regular')!;
            expect(ref.file).toBe(`armor-v1/${sex}_${suit.code}.glb`);
            expect(ref.parts).toEqual(['Outfit_' + slot]);
            expect(ref).toEqual(wornModelRef(id, sex, 'superhero'));
            expect(wornModelRef(id, sex, 'teen')!.file).toMatch(/^outfits-v2\//);
            if (slot === 'head') expect(ref.covers).toEqual(suit.hair ? [] : suit.face ? ['Hair'] : ['Skin','Eyes','Hair']);
          }
        }
      }
    }
    expect([...SET_PIECE_SLOTS].sort()).toEqual(['chest', 'feet', 'hands', 'head', 'legs']);
    expect(ids.size).toBe(364);
    expect(icons.size).toBe(364);
    for (const id of ['plate_head_2', 'cloth_belt_1', 'scavenger_chest'] as const) {
      expect(armorDesign(id)).toBeUndefined();
      expect(wornModelRef(id, 'female', 'regular')).toEqual(wornModelRef(id, 'female', 'teen'));
    }
  });

  it('104 个男女版都有单独的蒙皮节点、内嵌贴图和有效图标，摘要与发布清单相符', () => {
    const manifest = JSON.parse(bytes('models/armor-v1-manifest.json').toString());
    const assets = new Map<string, {sha256:string}>(manifest.assets.map((asset: {output:string}) => [asset.output,asset]));
    expect(assets.size).toBe(106);
    const focus = readFileSync(new URL('../src/armorFocus.ts', import.meta.url),'utf8').replaceAll('\r\n','\n');
    expect(sha(Buffer.from(focus))).toBe(manifest.focusSha256);
    const motion = readFileSync(new URL('../src/armorMotion.ts', import.meta.url),'utf8').replaceAll('\r\n','\n');
    expect(sha(Buffer.from(motion))).toBe(manifest.motionSha256);
    expect(Object.keys(manifest.icons)).toHaveLength(364);
    for (const set of catalog.sets) {
      for (const sex of AVATAR_MODELS) {
        const file = `armor-v1/${sex}_${set.code}.glb`;
        const buffer = bytes('models/' + file);
        expect(sha(buffer),file).toBe(assets.get(file)?.sha256);
        const doc = glb(buffer);
        expect(doc.skins).toHaveLength(7);
        expect(doc.meshes).toHaveLength(7);
        expect(doc.animations || []).toHaveLength(0);
        expect(buffer.length).toBeLessThan(3 * 1024 * 1024);
        expect(doc.images).toMatchObject([
          { mimeType:'image/webp', bufferView:0 },
          { mimeType:'image/webp', bufferView:1 },
          { mimeType:'image/webp', bufferView:2 },
        ]);
        expect(doc.textures).toMatchObject([
          { extensions:{ EXT_texture_webp:{ source:0 } } },
          { extensions:{ EXT_texture_webp:{ source:1 } } },
          { extensions:{ EXT_texture_webp:{ source:2 } } },
        ]);
        expect(doc.extensionsRequired).toContain('KHR_mesh_quantization');
        expect(doc.materials[0].pbrMetallicRoughness).toMatchObject({
          baseColorTexture:{ index:0 }, metallicRoughnessTexture:{ index:1 }, roughnessFactor:1, metallicFactor:1,
        });
        expect(doc.materials[0].name).toBe('RRA_Armor');
        expect(doc.materials[0].normalTexture).toMatchObject({ index:2, scale:0.65 });
        expect(doc.materials[0].occlusionTexture).toMatchObject({ index:1, strength:0.84 });
        const scene = doc.scenes[0];
        expect(scene.extras.heightHeelCM).toBe(sex === 'female' ? set.heel : 1);
        expect(scene.nodes).toHaveLength(7);
        slots.forEach((slot, i) => {
          const part = doc.nodes[scene.nodes[i]];
          expect(part.name).toBe('Outfit_' + slot);
          expect(part.extras.item).toBe(set.items[slot]);
          const skin = doc.skins[part.skin];
          expect(skin.joints.length).toBeGreaterThan(0);
          expect(skin.joints.length).toBeLessThanOrEqual(65);
          const attr = doc.meshes[part.mesh].primitives[0].attributes;
          expect(doc.accessors[attr.TANGENT]).toMatchObject({ componentType:5120, type:'VEC4', normalized:true });
          const pos = doc.accessors[attr.POSITION];
          expect(pos).toMatchObject({ componentType:5122, type:'VEC3', normalized:true });
          expect(pos.extras.restBounds[3] / 65534).toBeLessThan(.00002);
          expect(doc.accessors[attr.NORMAL]).toMatchObject({ componentType:5120, type:'VEC3', normalized:true });
          expect(attr).toMatchObject({
            JOINTS_0:expect.any(Number), WEIGHTS_0:expect.any(Number), TEXCOORD_0:expect.any(Number),
          });
        });
      }
      for (const slot of slots) {
        const file = `ui/armor-${set.code}-${slot}.webp`;
        const image = bytes(file);
        expect(image.toString('ascii',8,12)).toBe('WEBP');
        expect(sha(image),file).toBe(manifest.icons[file]);
      }
    }
  });

  it('跑动时膝盖以下没有跨两条腿拉扯的面，靴口和裤腿均按所属腿绑定', () => {
    for (const set of catalog.sets) for (const sex of AVATAR_MODELS) {
      const file = 'models/armor-v1/' + sex + '_' + set.code + '.glb';
      const buf = bytes(file), doc = glb(buf);
      const start = 28 + buf.readUInt32LE(12);
      const at = (index: number) => {
        const a = doc.accessors[index];
        return start + (doc.bufferViews[a.bufferView].byteOffset || 0) + (a.byteOffset || 0);
      };
      for (const slot of ['legs','feet'] as const) {
        const part = doc.nodes[doc.scenes[0].nodes[slots.indexOf(slot)]];
        const pr = doc.meshes[part.mesh].primitives[0], attr = pr.attributes;
        const side: number[] = doc.skins[part.skin].joints.map((id: number) => {
          const match = /^(?:thigh|calf|foot|ball)_([lr])_\d+$/.exec(doc.nodes[id].name);
          return !match ? 0 : match[1] === 'l' ? 1 : -1;
        });
        const acc = doc.accessors[attr.POSITION], offset = at(attr.POSITION);
        const [,y,,radius] = acc.extras.restBounds;
        const joints = at(attr.JOINTS_0), weights = at(attr.WEIGHTS_0), tri = at(pr.indices);
        const group = new Int8Array(acc.count);
        for (let i = 0; i < group.length; i++) {
          // 裤裆和披挂在大腿上部有两侧混合权重，左右独立的裤管和靴子不应跨腿。
          if (y + radius * buf.readInt16LE(offset + 8 * i + 2) / 32767 >= .80) continue;
          let k = 4 * i;
          for (let j = k + 1; j < i * 4 + 4; j++) if (buf[weights + j]! > buf[weights + k]!) k = j;
          group[i] = side[buf[joints + k]!]!;
        }
        const index = new Uint16Array(buf.buffer, buf.byteOffset + tri, doc.accessors[pr.indices].count);
        let torn = 0;
        for (let i = 0; i < index.length; i += 3) {
          const a = group[index[i]!]!, b = group[index[i + 1]!]!, c = group[index[i + 2]!]!;
          if (Math.min(a,b,c) < 0 && Math.max(a,b,c) > 0) torn++;
        }
        expect(torn,file + ' ' + slot).toBe(0);
      }
    }
  });

  it('两款成年女性体型保留原骨骼和片段，男性及少年继续用原身体', () => {
    expect(fittedBodyFile('female','teen')).toBeUndefined();
    for (const body of ['regular','superhero'] as const) {
      expect(fittedBodyFile('male',body)).toBeUndefined();
      const base = 'human_female' + (body === 'regular' ? '_regular' : '');
      const original = glb(bytes('models/characters-v2/' + base + '.glb'));
      const path = fittedBodyFile('female',body)!;
      expect(path).toBe('armor-v1/' + base + '_fit.glb');
      const fit = glb(bytes('models/' + path));
      const names = (rows: Array<{name?:string}>) => rows.map(row => row.name);
      expect(names(fit.animations)).toEqual(names(original.animations));
      expect(fit.animations.length).toBeGreaterThan(0);
      expect(fit.skins.map((s: {joints:number[]}) => s.joints))
        .toEqual(original.skins.map((s: {joints:number[]}) => s.joints));
      expect(names(fit.nodes)).toEqual(names(original.nodes));
    }
  });
});
