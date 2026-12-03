// 将来源明确的毛皮贴图投射到原始绑定姿态，再离线烘焙；运行时只采样 PBR 图集。
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { joinPrimitives, tangents, unwrap, unweld, weld } from '@gltf-transform/functions';
import { generateTangents } from 'mikktspace';
import * as watlas from 'watlas';
import sharp from 'sharp';

const SIZE = 1024;
const PADDING = 8;
const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const normalize = v => { const length = Math.hypot(...v) || 1; return v.map(x => x / length); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sha256 = data => createHash('sha256').update(data).digest('hex');
const srgb = x => Math.round(clamp(x <= .0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - .055) * 255);

// 单张图集给每个材质分区留出足够的边缘，缩小 mipmap 时才不会出现黑缝。
const paddedAtlas = {
  Initialize: watlas.Initialize,
  Atlas: class {
    constructor() {
      const atlas = new watlas.Atlas();
      const generate = atlas.generate.bind(atlas);
      atlas.generate = () => {
        generate({}, { padding: PADDING, resolution: SIZE, bilinear: true });
        if (atlas.atlasCount !== 1) throw new Error('动物 UV 超出单张图集');
      };
      return atlas;
    }
  },
};

export const SKIN_SETTINGS = {
  wolf: { frequency: 1.05, bump: .0014, contrast: 1.4, lift: 1.12, smoothAngle: 65,
    surfaces: { Main: [.9, 1], Main_Light: [.94, 1], Nose: [.3, .16], Eyes_Black: [.14, 0] } },
  bull: { frequency: .6, bump: .001, contrast: 1.4, lift: 2.1, smoothAngle: 65,
    surfaces: { Main: [.88, 1], Main_Light: [.91, 1], Hooves: [.48, .22], Muzzle: [.36, .2],
      Eye_Black: [.16, 0], Eye_White: [.24, 0], Horns: [.52, .3] } },
};

function smoothFurNormals(doc, angle) {
  const groups = new Map(), primitives = [];
  const key = (p, i) => ['POSITION', 'JOINTS_0', 'WEIGHTS_0'].map(semantic =>
    p.getAttribute(semantic).getElement(i, []).map(x => x.toFixed(6)).join(',')).join('|');
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    if (!['Main', 'Main_Light'].includes(p.getMaterial().getName())) continue;
    primitives.push(p);
    const positions = p.getAttribute('POSITION'), indices = p.getIndices();
    const count = indices?.getCount() ?? positions.getCount();
    for (let i = 0; i < count; i += 3) {
      const ids = [0, 1, 2].map(k => indices ? indices.getScalar(i + k) : i + k);
      const points = ids.map(id => positions.getElement(id, []));
      const edge = (a, b) => points[a].map((x, k) => x - points[b][k]);
      const face = normalize(cross(edge(1, 0), edge(2, 0)));
      for (let corner = 0; corner < 3; corner++) {
        const weight = Math.acos(clamp(dot(normalize(edge((corner + 1) % 3, corner)), normalize(edge((corner + 2) % 3, corner))), -1, 1));
        const id = key(p, ids[corner]);
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id).push({ face, weight });
      }
    }
  }
  const threshold = Math.cos(angle * Math.PI / 180);
  for (const p of primitives) {
    const old = p.getAttribute('NORMAL');
    const next = doc.createAccessor().setType('VEC3').setArray(new Float32Array(old.getCount() * 3));
    for (let i = 0; i < old.getCount(); i++) {
      const original = old.getElement(i, []), sum = [0, 0, 0];
      for (const { face, weight } of groups.get(key(p, i)) ?? []) {
        if (dot(original, face) < threshold) continue;
        for (let k = 0; k < 3; k++) sum[k] += face[k] * weight;
      }
      next.setElement(i, Math.hypot(...sum) > 1e-8 ? normalize(sum) : original);
    }
    p.setAttribute('NORMAL', next);
  }
}

/** 展开只能复制顶点，不能改变任意三角形上的位置、法线或蒙皮数据。 */
function shapeSignature(doc, semantics = ['POSITION', 'NORMAL', 'JOINTS_0', 'WEIGHTS_0']) {
  const hash = createHash('sha256');
  // 按属性连接三角形数据，材质分组或顶点索引重排不影响比较。
  for (const semantic of semantics) {
    for (const mesh of doc.getRoot().listMeshes()) for (const primitive of mesh.listPrimitives()) {
      const indices = primitive.getIndices();
      const attribute = primitive.getAttribute(semantic);
      if (!attribute) throw new Error(`动物缺少 ${semantic}`);
      const count = indices?.getCount() ?? attribute.getCount();
      const values = new Float32Array(count * attribute.getElementSize());
      for (let i = 0; i < count; i++) values.set(attribute.getElement(indices ? indices.getScalar(i) : i, []), i * attribute.getElementSize());
      hash.update(Buffer.from(values.buffer));
    }
  }
  return hash.digest('hex');
}

async function readMap(file) {
  const bytes = fs.readFileSync(new URL(file, import.meta.url));
  const { data, info } = await sharp(bytes).greyscale().removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let total = 0;
  for (const value of data) total += value;
  return { data, width: info.width, height: info.height, mean: total / data.length / 255,
    file, sha256: sha256(bytes) };
}

function sample(map, u, v) {
  const x = (u - Math.floor(u)) * map.width, y = (v - Math.floor(v)) * map.height;
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const nx = (ix + 1) % map.width, ny = (iy + 1) % map.height;
  const a = map.data[iy * map.width + ix] * (1 - fx) + map.data[iy * map.width + nx] * fx;
  const b = map.data[ny * map.width + ix] * (1 - fx) + map.data[ny * map.width + nx] * fx;
  return (a * (1 - fy) + b * fy) / 255;
}

function projected(map, x, y, z, weights, height, frequency) {
  const f = frequency / height;
  // 原模型朝 +Z：躯干毛流朝尾部，低处四肢逐渐转成向下；绑定姿态烘焙后随蒙皮一起移动。
  const body = smooth(.30, .52, y / height);
  const side = sample(map, y * f, -z * f) * body + sample(map, z * f, -y * f) * (1 - body);
  return side * weights[0] + sample(map, x * f, -z * f) * weights[1] + sample(map, x * f, -y * f) * weights[2];
}

function dilate(mask, buffers) {
  const queue = new Int32Array(mask.length), distance = new Uint8Array(mask.length).fill(255);
  let read = 0, write = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) { queue[write++] = i; distance[i] = 0; }
  while (read < write) {
    const from = queue[read++];
    if (distance[from] >= PADDING) continue;
    const x = from % SIZE, y = Math.floor(from / SIZE);
    for (const to of [x > 0 ? from - 1 : -1, x + 1 < SIZE ? from + 1 : -1,
      y > 0 ? from - SIZE : -1, y + 1 < SIZE ? from + SIZE : -1]) {
      if (to < 0 || distance[to] !== 255) continue;
      distance[to] = distance[from] + 1;
      queue[write++] = to;
      for (const buffer of buffers) for (let c = 0; c < 3; c++) buffer[to * 3 + c] = buffer[from * 3 + c];
    }
  }
}

function rasterize(primitive, maps, settings, height, buffers, mask) {
  const { color, normal, roughness } = buffers;
  const positions = primitive.getAttribute('POSITION'), normals = primitive.getAttribute('NORMAL');
  const tangentAttribute = primitive.getAttribute('TANGENT');
  const uv = primitive.getAttribute('TEXCOORD_0'), indices = primitive.getIndices();
  const material = primitive.getMaterial(), name = material.getName();
  const profile = settings.surfaces[name];
  if (!profile) throw new Error(`未知动物材质 ${name}`);
  const [roughnessFactor, strength] = profile;
  const furry = name === 'Main' || name === 'Main_Light';
  const base = material.getBaseColorFactor().slice(0, 3).map(x => x * (furry ? settings.lift : 1));
  const count = indices?.getCount() ?? positions.getCount();
  for (let i = 0; i < count; i += 3) {
    const ids = [0, 1, 2].map(k => indices ? indices.getScalar(i + k) : i + k);
    const p = ids.map(id => positions.getElement(id, [])), n = ids.map(id => normals.getElement(id, []));
    const vertexTangents = ids.map(id => tangentAttribute.getElement(id, []));
    const t = ids.map(id => uv.getElement(id, []).map(x => x * SIZE));
    if (t.flat().some(x => !Number.isFinite(x) || x < 0 || x > SIZE)) throw new Error('UV 超出图集');
    const du1 = t[1][0] - t[0][0], dv1 = t[1][1] - t[0][1];
    const du2 = t[2][0] - t[0][0], dv2 = t[2][1] - t[0][1];
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-9) continue;
    const xMin = Math.max(0, Math.floor(Math.min(...t.map(v => v[0]))));
    const xMax = Math.min(SIZE - 1, Math.ceil(Math.max(...t.map(v => v[0]))));
    const yMin = Math.max(0, Math.floor(Math.min(...t.map(v => v[1]))));
    const yMax = Math.min(SIZE - 1, Math.ceil(Math.max(...t.map(v => v[1]))));
    for (let py = yMin; py <= yMax; py++) for (let px = xMin; px <= xMax; px++) {
      const dx = px + .5 - t[0][0], dy = py + .5 - t[0][1];
      const b = (dx * dv2 - dy * du2) / det, c = (dy * du1 - dx * dv1) / det, a = 1 - b - c;
      if (Math.min(a, b, c) < -1e-7) continue;
      const point = p[0].map((x, k) => a * x + b * p[1][k] + c * p[2][k]);
      const nn = normalize(n[0].map((x, k) => a * x + b * n[1][k] + c * n[2][k]));
      const weights = nn.map(x => Math.abs(x) ** 4);
      const sum = weights.reduce((x, y) => x + y, 0);
      for (let k = 0; k < 3; k++) weights[k] /= sum;
      const frequency = settings.frequency * (furry ? 1 : 4);
      const get = (map, offset = null, delta = 0) => projected(map,
        point[0] + (offset?.[0] ?? 0) * delta, point[1] + (offset?.[1] ?? 0) * delta,
        point[2] + (offset?.[2] ?? 0) * delta, weights, height, frequency);
      const variation = clamp((get(maps.color) - maps.color.mean) * settings.contrast, -.3, .3);
      const pixel = py * SIZE + px, out = pixel * 3;
      mask[pixel] = 1;
      // 颜色只含毛色层次，宏观光影由游戏灯光计算。
      for (let k = 0; k < 3; k++) color[out + k] = srgb(base[k] * (1 + variation * (furry ? 1 : .3)));
      // 图集同时保存部位差异和微小变化，毛皮、眼鼻、角蹄可以共用一次绘制。
      const r = roughnessFactor * clamp(1 + (get(maps.roughness) - maps.roughness.mean) * .18);
      roughness[out] = 255; roughness[out + 1] = Math.round(r * 255); roughness[out + 2] = 0;
      // 在物体空间计算细节坡度，再转到当前 UV 的切线基底，避免 UV 岛旋转后毛纹凹凸方向反转。
      const tangent = normalize(vertexTangents[0].slice(0, 3).map((x, k) => a * x + b * vertexTangents[1][k] + c * vertexTangents[2][k]));
      const tt = normalize(tangent.map((x, k) => x - nn[k] * dot(nn, tangent)));
      const bb = cross(nn, tt).map(x => x * vertexTangents[0][3]);
      const step = height / 2048, amount = settings.bump * height * strength;
      const nx = -(get(maps.height, tt, step) - get(maps.height, tt, -step)) * amount / (2 * step);
      const ny = -(get(maps.height, bb, step) - get(maps.height, bb, -step)) * amount / (2 * step);
      const norm = normalize([nx, ny, 1]);
      for (let k = 0; k < 3; k++) normal[out + k] = Math.round((norm[k] * .5 + .5) * 255);
    }
  }
}

export async function bakeCreatureSkin(doc, kind) {
  const settings = SKIN_SETTINGS[kind];
  if (!settings) return null;
  const manifest = JSON.parse(fs.readFileSync(new URL('sources.json', import.meta.url), 'utf8'));
  const source = manifest[kind];
  if (!source) throw new Error(`缺少 ${kind} 毛皮来源清单`);
  const maps = {};
  for (const role of ['color', 'height', 'roughness']) maps[role] = await readMap(source.files[role]);
  const before = shapeSignature(doc);
  await doc.transform(unwrap({ watlas: paddedAtlas, texcoord: 0, groupBy: 'mesh' }));
  if (shapeSignature(doc) !== before) throw new Error(`${kind} 展开 UV 后改变了原始几何体或蒙皮`);
  // 只平滑毛皮的光照法线；轮廓、面数、关节和角蹄等硬表面保持原样。
  smoothFurNormals(doc, settings.smoothAngle);
  // 同一套 MikkTSpace 基底用于烘焙和着色；同时省去像素着色器逐片元重建切线的开销。
  await doc.transform(unweld(), tangents({ generateTangents }), weld());
  const size = SIZE * SIZE;
  const buffers = { color: new Uint8Array(size * 3), normal: new Uint8Array(size * 3), roughness: new Uint8Array(size * 3) };
  for (let i = 0; i < size; i++) {
    buffers.normal.set([128, 128, 255], i * 3);
    buffers.roughness.set([255, 230, 0], i * 3);
  }
  const mask = new Uint8Array(size);
  let height = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const primitive of mesh.listPrimitives())
    height = Math.max(height, primitive.getAttribute('POSITION').getMax([])[1]);
  for (const mesh of doc.getRoot().listMeshes()) for (const primitive of mesh.listPrimitives())
    rasterize(primitive, maps, settings, height, buffers, mask);
  dilate(mask, Object.values(buffers));
  const textures = {};
  const textureInfo = [];
  for (const role of ['color', 'normal', 'roughness']) {
    let dataPixels = buffers[role], channels = 3;
    if (role === 'color') {
      // OPAQUE 材质不使用颜色图的 A；借用它保存粗糙度，高低画质都可复用颜色采样。
      dataPixels = new Uint8Array(size * 4); channels = 4;
      for (let i = 0; i < size; i++) {
        dataPixels.set(buffers.color.subarray(i * 3, i * 3 + 3), i * 4);
        dataPixels[i * 4 + 3] = buffers.roughness[i * 3 + 1];
      }
    }
    let image = sharp(dataPixels, { raw: { width: SIZE, height: SIZE, channels } });
    if (role === 'roughness') image = image.resize(512, 512);
    // 法线用无损 PNG，避免有损压缩破坏中性法线；颜色的 WebP 扩展由构建入口注册。
    const data = role === 'color' ? await image.webp({ quality: 92, alphaQuality: 100 }).toBuffer() : await image.png().toBuffer();
    textures[role] = doc.createTexture(`${kind}_${role}`).setImage(data).setMimeType(role === 'color' ? 'image/webp' : 'image/png');
    textureInfo.push({ role, width: role === 'roughness' ? 512 : SIZE, height: role === 'roughness' ? 512 : SIZE,
      ...(role === 'color' ? { alpha: 'roughness' } : {}), bytes: data.length, sha256: sha256(data) });
  }
  const material = doc.createMaterial(`${kind}_skin`).setDoubleSided(true)
    .setBaseColorFactor([1, 1, 1, 1]).setBaseColorTexture(textures.color)
    .setRoughnessFactor(1).setMetallicFactor(0).setMetallicRoughnessTexture(textures.roughness)
    .setNormalTexture(textures.normal).setNormalScale(1)
    .setAlphaMode('OPAQUE').setExtras({ creatureSkin: 1, creaturePackedSurface: 2 });
  // 同一骨架上的各部位已共用图集，合并索引即可减少绘制，不移动顶点或改动蒙皮。
  const semantics = ['POSITION', 'NORMAL', 'JOINTS_0', 'WEIGHTS_0', 'TEXCOORD_0', 'TANGENT'];
  const beforeMerge = shapeSignature(doc, semantics);
  for (const mesh of doc.getRoot().listMeshes()) {
    const primitives = mesh.listPrimitives();
    for (const primitive of primitives) primitive.setMaterial(material);
    if (primitives.length < 2) continue;
    const merged = joinPrimitives(primitives);
    for (const primitive of primitives) primitive.dispose();
    mesh.addPrimitive(merged);
  }
  if (shapeSignature(doc, semantics) !== beforeMerge) throw new Error(`${kind} 合批后改变了几何体、蒙皮或 UV`);
  return { version: 1, source: { name: source.name, author: source.author, url: source.url, license: source.license,
    licenseUrl: source.licenseUrl, archive: source.archive },
    inputs: Object.values(maps).map(({ file, sha256 }) => ({ file, sha256 })), settings,
    geometrySha256: before, pipelineSha256: sha256(fs.readFileSync(fileURLToPath(import.meta.url))), textures: textureInfo };
}
