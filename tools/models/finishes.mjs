import sharp from 'sharp';

// 物品各部分在同一张小贴图里取各自的粗糙度和金属度，每个骨骼部件仍可一次画完。
export const finishes = {
  cloth: { roughness: 0.91, metalness: 0 },
  leather: { roughness: 0.48, metalness: 0 },
  wood: { roughness: 0.69, metalness: 0 },
  plate: { roughness: 0.34, metalness: 0.83 },
  polished: { roughness: 0.23, metalness: 0.91 },
  edge: { roughness: 0.16, metalness: 0.95 },
  glass: { roughness: 0.14, metalness: 0 },
};
const names = Object.keys(finishes);
const byte = (value) => Math.round(255 * value);
const pixels = Object.values(finishes).flatMap(({ roughness, metalness }) => [255, byte(roughness), byte(metalness)]);
const palette = sharp(Buffer.from(pixels), { raw: { width: names.length, height: 1, channels: 3 } }).png().toBuffer();
export const finishU = Object.fromEntries(names.map((name, i) => [name, byte((i + 0.5) / names.length)]));

export async function applyFinishPalette(doc, material) {
  const texture = doc.createTexture('Surface').setMimeType('image/png').setImage(await palette);
  material.setMetallicFactor(1).setRoughnessFactor(1).setMetallicRoughnessTexture(texture);
  material.getMetallicRoughnessTextureInfo().setMagFilter(9728).setMinFilter(9728);
}

export async function finishBaseItem(doc, id, material) {
  if (id === 'gold') {
    material.setMetallicFactor(finishes.polished.metalness).setRoughnessFactor(finishes.polished.roughness);
    return;
  }
  await applyFinishPalette(doc, material);
  const root = doc.getRoot();
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
    const colors = prim.getAttribute('COLOR_0');
    const uv = new Uint8Array(colors.getCount() * 2);
    const rgb = [];
    for (let i = 0; i < colors.getCount(); i++) {
      // 原素材以独立顶点色绘制各部分。铜剑有深色缠柄、铜面和亮刃，红药瓶有棕色瓶塞。
      const [r, g] = colors.getElement(i, rgb);
      const finish = id === 'sword'
        ? (r < 0.32 ? 'leather' : r > 0.6 ? 'edge' : 'polished')
        : (g > 0.03 ? 'wood' : 'glass');
      uv[i * 2] = finishU[finish];
      uv[i * 2 + 1] = 128;
    }
    prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setBuffer(root.listBuffers()[0])
      .setArray(uv).setNormalized(true));
  }
}
