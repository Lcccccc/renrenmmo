import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Texture, SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { batchOutfit, outfitPart, type OutfitPart } from '../src/outfitBatch';
import { lodInput } from '../src/playerLod';
import { simplifyPlayer } from '../src/playerLodSimplify';
import catalog from '../src/armorCatalog.json';

it('全 104 款七部位合批简化不丢失受保护关节，逐索引与单件结果一致', async () => {
  const loader = new GLTFLoader().register(parser => {
    parser.loadTextureImage = async () => new Texture();
    return { name:'test-texture' };
  });
  let slots = 0, unchanged = 0, locked = 0, faces = 0, originalFaces = 0, files = 0;
  for (const row of catalog.sets) for (const sex of ['male','female']) {
    const tag = sex + '_' + row.code;
    const file = new URL('../public/models/armor-v1/' + tag + '.glb', import.meta.url);
    const { scene } = await loader.parseAsync(Uint8Array.from(readFileSync(file)).buffer, '');
    const parts: OutfitPart[] = [];
    scene.traverse(child => {
      if (child instanceof SkinnedMesh) parts.push(outfitPart(child,child.material)!);
    });
    expect(parts.length,tag).toBe(7);
    const meshes = parts.map(p => p.mesh.geometry);
    const restore = batchOutfit(parts)!;
    try {
      const data = lodInput(parts[0].mesh.geometry)!;
      const merged = (await simplifyPlayer(data)) ?? data.indices;
      let offset = 0, pos = 0;
      for (const [j,g] of meshes.entries()) {
        const child = lodInput(g,parts[j].mesh.name)!;
        const result = (await simplifyPlayer(child)) ?? child.indices;
        if (result.length === child.indices.length) unchanged++;
        const live = new Uint8Array(child.locked.length);
        for (const v of result) live[v] = 1;
        for (let k = 0; k < child.locked.length; k++) if (child.locked[k]) {
          locked++;
          if (!live[k]) throw Error(tag+' / '+j+' lost joint '+k);
        }
        if (!result.every(n => merged[pos++] === n + offset)) throw Error(tag+' / '+j+' batch mismatch');
        offset += live.length;
        slots++;
        faces+=result.length/3;
        originalFaces+=child.indices.length/3;
      }
      expect(pos,tag).toBe(merged.length);
      files++;
    } finally {
      restore();
    }
  }
  expect(slots).toBe(728);
  expect(files).toBe(104);
  expect(faces).toBeLessThan(originalFaces);
  console.log('ARMOR_DYNAMIC_LOD',JSON.stringify({files,slots,locked,unchanged,faces,originalFaces}));
}, 180_000);
