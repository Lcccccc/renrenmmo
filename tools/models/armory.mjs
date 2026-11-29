// 新道具由几何体拼成。每个穿戴部件单独合批，地面模型、装备和物品图鉴用同一份几何体。
import fs from 'node:fs/promises';
import path from 'node:path';
import * as T from 'three';
import { KHRMeshQuantization } from '@gltf-transform/extensions';
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';
import { applyFinishPalette, finishes, finishU } from './finishes.mjs';

const io = new NodeIO().registerExtensions([KHRMeshQuantization]);
const paint = (color, finish) => ({ color, finish });
const steel = paint('#9cb5bd', 'plate'),
  iron = paint('#465662', 'plate'),
  gold = paint('#e6b764', 'polished'),
  dark = paint('#312b2a', 'leather'),
  wood = paint('#805036', 'wood');
const gems = ['#a2d0b4', '#6ab9c5', '#56cb93', '#ff865a', '#7bcfff'].map(c => paint(c, 'glass'));
const metals = ['#a49b7d', '#acbbc4', '#96c6bb', '#cbad8d', '#bed5eb'].map(c => paint(c, 'polished'));
const trimColors = ['#b4905f', '#cfaa69', '#cfb778', '#f3c575', '#fae1a4'].map(c => paint(c, 'polished'));
const clothColors = {
  cloth: ['#525c83', '#354c83'],
  leather: ['#78523c', '#4d6957'],
  plate: ['#657981', '#546f8b'],
};
const zero = [0, 0, 0];

function part(name, display = zero) {
  return { name, display, shapes: [] };
}
function shape(p, geometry, color, at = zero, scale = [1, 1, 1], rotation = zero) {
  const matrix = new T.Matrix4().compose(
    new T.Vector3(...at),
    new T.Quaternion().setFromEuler(new T.Euler(...rotation)),
    new T.Vector3(...scale),
  );
  geometry.applyMatrix4(matrix);
  const { color: tint, finish } = typeof color === 'string' ? paint(color, 'cloth') : color;
  p.shapes.push({ geometry, color: new T.Color(tint), finish });
}
function box(p, color, at, size, rotation) {
  shape(p, new T.BoxGeometry(...size), color, at, undefined, rotation);
}
function ring(p, color, at, top, bottom, height, depth = 1, sides = 12, rotation) {
  shape(p, new T.CylinderGeometry(top, bottom, height, sides), color, at, [1, 1, depth], rotation);
}
function oval(p, color, at, size, hem = false) {
  shape(p, new T.SphereGeometry(1, 16, 9, 0, Math.PI * 2, 0, hem ? Math.PI / 2 : Math.PI), color, at, size);
}
function badge(p, color, at, radius) {
  shape(p, new T.OctahedronGeometry(radius), color, at, [0.8, 1.2, 0.45]);
}
// 倒角轮廓和贯穿剑身的脊线使金属在侧光下仍能辨认。
function outline(p, color, coords, depth, at = zero) {
  const contour = new T.Shape(coords.map(([x, y]) => new T.Vector2(x, y)));
  const g = new T.ExtrudeGeometry(contour, {
    depth,
    bevelEnabled: true,
    bevelSize: 0.008,
    bevelThickness: 0.006,
    bevelSegments: 1,
  });
  g.translate(0, 0, -depth / 2);
  shape(p, g, color, at);
}
function weapon(kind, tier) {
  const p = part('item'),
    color = metals[tier - 1],
    trim = trimColors[tier - 1],
    gem = gems[tier - 1];
  const blade = kind === 'blade';
  const end = blade ? 0.17 : 0.72 + tier * 0.025;
  ring(p, wood, [0, (end - 0.19) / 2, 0], 0.033, 0.041, end + 0.19, 1, 10);
  for (let i = 0; i < (blade ? 6 : 10); i++)
    ring(p, i % 2 ? paint('#57382b', 'leather') : dark, [0, -0.13 + i * 0.041, 0], 0.042, 0.041, 0.022, 1, 10);
  oval(p, trim, [0, -0.18, 0], [0.055, 0.052, 0.048]);
  if (blade) {
    const w = 0.041 + tier * 0.006,
      y = 0.85 + tier * 0.045;
    p.cuttingEdge = [[w, 0.26, 0], [0, y, 0]];
    outline(
      p,
      color,
      [
        [-w, 0.13],
        [-w * 1.25, 0.27],
        [-w * 0.82, y - 0.15],
        [0, y],
        [w * 0.88, y - 0.15],
        [w, 0.26],
        [w, 0.13],
      ],
      0.024,
    );
    outline(
      p,
      paint('#e0e7dc', 'edge'),
      [
        [-0.012, 0.2],
        [0, y - 0.035],
        [0.014, 0.23],
      ],
      0.014,
      [0, 0, 0.017],
    );
    outline(
      p,
      trim,
      [
        [-0.17, 0.13],
        [-0.19, 0.19],
        [-0.12, 0.18],
        [0, 0.13],
        [0.12, 0.18],
        [0.19, 0.19],
        [0.17, 0.13],
        [0, 0.075],
      ],
      0.05,
    );
    badge(p, gem, [0, 0.14, 0.035], 0.047);
  } else if (kind === 'axe') {
    const y = end - 0.08,
      w = 0.23 + tier * 0.022;
    const edge = [
      [-0.03, y + 0.085],
      [-w * 0.62, y + 0.13],
      [-w, y + 0.22],
      [-w * 1.14, y + 0.04],
      [-w * 0.99, y - 0.13],
      [-w * 0.65, y - 0.2],
      [-w * 0.66, y - 0.08],
      [-0.03, y - 0.045],
    ];
    p.cuttingEdge = [[...edge[5], 0], [...edge[2], 0]];
    outline(p, color, edge, 0.058);
    outline(
      p,
      paint('#d5ddd6', 'edge'),
      [edge[2], edge[3], edge[4], edge[5], [-w * 0.88, y - 0.09], [-w * 0.98, y + 0.035]],
      0.062,
    );
    if (tier >= 3)
      outline(
        p,
        color,
        [
          [0, y + 0.07],
          [w * 0.63, y + 0.15],
          [w * 0.76, y - 0.08],
          [0, y - 0.03],
        ],
        0.05,
      );
    ring(p, trim, [0, y, 0], 0.065, 0.066, 0.23, 1, 8);
    badge(p, gem, [-0.092, y + 0.006, 0.035], 0.042);
  } else {
    const y = end - 0.025,
      w = 0.26 + tier * 0.022;
    box(p, color, [0, y, 0], [w * 1.7, 0.18, 0.19]);
    for (const side of [-1, 1]) {
      ring(p, iron, [side * w * 0.75, y, 0], 0.138, 0.131, 0.052, 1, 8, [0, 0, Math.PI / 2]);
      ring(p, trim, [side * w * 0.61, y, 0], 0.133, 0.133, 0.028, 1, 8, [0, 0, Math.PI / 2]);
    }
    box(p, trim, [0, y, 0], [0.082, 0.21, 0.204]);
    badge(p, gem, [0, y, 0.114], 0.059);
  }
  return [p];
}
function shield(tier) {
  const p = part('shield'),
    length = [0.56, 0.68, 0.82][tier - 1];
  const contour =
    tier === 1
      ? Array.from({ length: 20 }, (_, i) => [
          Math.cos((i * Math.PI) / 10) * 0.26,
          Math.sin((i * Math.PI) / 10) * 0.27,
        ])
      : [
          [0, length * 0.54],
          [-0.25, length * 0.38],
          [-0.24, -length * 0.12],
          [-0.13, -length * 0.38],
          [0, -length * 0.5],
          [0.15, -length * 0.36],
          [0.24, -length * 0.12],
          [0.25, length * 0.38],
        ];
  outline(p, tier === 3 ? gold : steel, contour, 0.07);
  outline(
    p,
    tier === 3 ? paint('#344f68', 'plate') : paint('#71503a', 'wood'),
    contour.map(([x, y]) => [x * 0.92, y * 0.91]),
    0.022,
    [0, 0, 0.044],
  );
  for (const s of [-1, 1]) {
    box(p, tier === 3 ? gold : iron, [s * 0.106, 0, 0.063], [0.018, length * 0.68, 0.012]);
    for (const y of [-0.13, 0, 0.13]) oval(p, gold, [s * 0.18, y, 0.065], [0.014, 0.014, 0.011]);
  }
  oval(p, tier === 1 ? iron : gold, [0, 0, 0.075], [0.088, 0.094, 0.046]);
  if (tier > 1) badge(p, gems[tier], [0, 0, 0.124], 0.046);
  return [p];
}
function armor(material, slot, tier) {
  const parts = [],
    fabric = paint(clothColors[material][tier - 1], material),
    trim = tier === 2 ? gold : material === 'plate' ? steel : paint('#bd9b6b', 'leather');
  const plate = material === 'plate',
    cloth = material === 'cloth',
    lining = cloth ? '#333249' : paint('#43382c', 'leather');
  const add = (name, display) => {
    const p = part(name, display);
    parts.push(p);
    return p;
  };
  if (slot === 'head') {
    const p = add('Head');
    oval(p, fabric, [0, 0.136, 0.001], [0.148, cloth ? 0.178 : 0.146, 0.148], true);
    ring(p, trim, [0, 0.141, 0.001], 0.148, 0.145, 0.026, 1.02, 18);
    for (const s of [-1, 1]) oval(p, fabric, [s * 0.119, 0.091, -0.035], [0.031, cloth ? 0.112 : 0.073, 0.088]);
    if (plate) {
      for (const side of [-1, 1]) {
        outline(
          p,
          fabric,
          [
            [-0.025, 0.032],
            [0.014, -0.045],
            [0.035, 0.024],
            [0.021, 0.095],
          ],
          0.024,
          [side * 0.109, 0.05, 0.079],
        );
        oval(p, trim, [side * 0.119, 0.123, 0.066], [0.017, 0.017, 0.012]);
      }
      if (tier === 2) {
        oval(p, trim, [0, 0.244, -0.012], [0.022, 0.038, 0.12]);
        oval(p, '#7b453f', [0, 0.27, -0.026], [0.017, 0.029, 0.084]);
      }
    }
    if (cloth) {
      oval(p, fabric, [0, 0.131, -0.072], [0.139, 0.149, 0.119]);
      ring(p, lining, [0, 0.011, -0.034], 0.125, 0.152, 0.052, 0.87);
    }
    if (plate)
      outline(
        p,
        trim,
        [
          [-0.025, 0.145],
          [0, 0.065],
          [0.025, 0.145],
        ],
        0.01,
        [0, 0, 0.152],
      );
    if (tier === 2) badge(p, paint(cloth ? '#74c7dc' : '#a74133', 'glass'), [0, 0.163, 0.15], 0.03);
  } else if (slot === 'chest') {
    const p = add('spine_03');
    ring(p, fabric, [0, -0.035, 0], 0.256, 0.193, 0.315, 0.66, 14);
    ring(p, lining, [0, -0.192, 0], 0.196, 0.197, 0.041, 0.7);
    box(p, trim, [0, -0.19, 0.141], [0.069, 0.038, 0.012]);
    if (cloth) {
      for (const side of [-1, 1])
        box(p, trim, [side * 0.063, -0.011, 0.151], [0.024, 0.237, 0.012], [0, 0, side * -0.32]);
      const skirt = add('pelvis', [0, -0.35, 0]);
      ring(skirt, fabric, [0, 0.015, 0.026], 0.186, 0.23, 0.22, 0.72, 16);
      ring(skirt, trim, [0, -0.093, 0.026], 0.229, 0.232, 0.018, 0.72, 16);
    } else {
      for (const s of [-1, 1]) {
        const shoulder = add('upperarm_' + (s > 0 ? 'l' : 'r'), [s * 0.206, 0.145, -0.04]);
        oval(shoulder, fabric, [s * 0.026, 0.024, 0], [plate ? 0.143 : 0.109, plate ? 0.105 : 0.075, 0.128], true);
        ring(
          shoulder,
          trim,
          [s * 0.026, 0.018, 0],
          plate ? 0.143 : 0.11,
          plate ? 0.14 : 0.11,
          0.022,
          plate ? 0.9 : 1.1,
        );
      }
      if (plate) {
        oval(p, fabric, [0, 0.025, 0.047], [0.229, 0.141, 0.118]);
        for (const side of [-1, 1]) {
          box(p, trim, [side * 0.075, 0.014, 0.161], [0.141, 0.015, 0.009], [0, side * 0.18, side * 0.35]);
          for (const y of [-0.076, -0.107, -0.138])
            box(p, iron, [side * 0.069, y, 0.132], [0.127, 0.015, 0.018], [0, side * 0.2, side * 0.12]);
          oval(p, trim, [side * 0.149, 0.071, 0.138], [0.013, 0.013, 0.009]);
        }
        ring(p, iron, [0, 0.132, -0.024], 0.128, 0.185, 0.058, 0.76, 16);
        ring(p, trim, [0, 0.162, -0.024], 0.127, 0.132, 0.011, 0.76, 16);
      } else box(p, lining, [0, 0.002, 0.152], [0.055, 0.3, 0.022], [0, 0, -0.64]);
    }
    badge(p, trim, [0, 0.054, plate ? 0.181 : 0.168], tier === 2 ? 0.049 : 0.029);
  } else {
    for (const s of [-1, 1]) {
      const side = s > 0 ? 'l' : 'r';
      if (slot === 'hands') {
        const p = add('hand_' + side, [s * 0.12, 0, 0]);
        const r = [0, 0, (s * Math.PI) / 2];
        ring(p, fabric, [-s * 0.032, 0, 0], 0.066, 0.055, 0.138, 0.93, 12, r);
        ring(p, trim, [-s * 0.095, 0, 0], 0.066, 0.067, 0.022, 0.94, 12, r);
        oval(p, fabric, [s * 0.038, 0.003, 0], [0.086, 0.043, 0.057]);
        for (let i = 0; i < 4; i++)
          oval(
            p,
            plate ? steel : fabric,
            [s * (0.098 - Math.abs(i - 1.2) * 0.009), -0.007, (i - 1.5) * 0.024],
            [0.038, 0.022, 0.014],
          );
        oval(p, lining, [s * 0.046, -0.014, 0.046], [0.042, 0.024, 0.025]);
        if (tier === 2) ring(p, trim, [-s * 0.064, 0, 0], 0.063, 0.063, 0.012, 0.98, 12, r);
      } else if (slot === 'legs') {
        const p = add('thigh_' + side, [s * 0.115, 0, 0]);
        ring(p, fabric, [0, -0.21, 0.008], 0.11, 0.084, 0.32, 1.16, 12);
        ring(p, trim, [0, -0.345, 0.008], 0.09, 0.088, 0.026, 1.17, 12);
        if (plate) oval(p, fabric, [0, -0.28, 0.078], [0.09, 0.129, 0.048]);
        if (!cloth) {
          const shin = add('calf_' + side, [s * 0.115, -0.43, 0]);
          oval(shin, plate ? fabric : lining, [0, -0.056, 0.058], [0.087, 0.14, 0.071]);
          ring(shin, trim, [0, -0.14, 0], 0.085, 0.082, 0.017, 1.08);
          badge(shin, trim, [0, -0.026, 0.127], tier === 2 ? 0.028 : 0.017);
        }
      } else {
        const p = add('foot_' + side, [s * 0.11, 0, 0]);
        oval(p, fabric, [0, -0.018, 0.073], [0.089, 0.065, 0.16]);
        ring(p, fabric, [0, 0.055, 0.005], 0.076, 0.078, 0.14, 1.08);
        ring(p, trim, [0, 0.126, 0.005], 0.083, 0.08, 0.022, 1.12);
        box(p, lining, [0, -0.058, 0.075], [0.146, 0.022, 0.245]);
        if (tier === 2) box(p, trim, [0, 0.024, 0.139], [0.136, 0.023, 0.035]);
        if (!cloth) oval(p, plate ? steel : lining, [0, -0.025, 0.167], [0.085, 0.046, 0.077]);
      }
    }
  }
  return parts;
}
function supply(id) {
  const p = part('item');
  if (id === 'bandage') {
    ring(p, '#ddd1af', zero, 0.15, 0.15, 0.19, 1, 18, [0, 0, 0.45]);
    for (let i = 0; i < 4; i++)
      ring(p, '#b1a185', [0, 0.015 + i * 0.014, 0], 0.153, 0.153, 0.004, 1, 18, [0, 0, 0.45]);
    oval(p, '#c4976f', [0, 0.089, 0], [0.073, 0.016, 0.08]);
    box(p, '#e4d6af', [0.131, -0.082, 0.034], [0.206, 0.014, 0.16], [0, 0, -0.1]);
  } else {
    oval(p, paint('#aa2847', 'glass'), [0, 0.085, 0], [0.13, 0.16, 0.1]);
    ring(p, gold, [0, 0.085, 0], 0.131, 0.13, 0.034, 0.8);
    ring(p, paint('#82a6a7', 'glass'), [0, 0.233, 0], 0.062, 0.044, 0.085);
    ring(p, gold, [0, 0.267, 0], 0.069, 0.069, 0.024);
    ring(p, wood, [0, 0.291, 0], 0.04, 0.046, 0.046);
    badge(p, paint('#ffdfb4', 'glass'), [0, 0.081, 0.116], 0.054);
  }
  return [p];
}

async function bake(parts) {
  const doc = new Document(),
    buffer = doc.createBuffer(),
    scene = doc.createScene();
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  const material = doc.createMaterial('Equipment').setDoubleSided(true);
  await applyFinishPalette(doc, material);
  const accessor = (type, data) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(data);
  for (const p of parts) {
    if (p.cuttingEdge) scene.setExtras({ cuttingEdge: p.cuttingEdge });
    const pos = [],
      norm = [],
      rgb = [],
      uv = [],
      indices = [];
    for (const { geometry, color, finish } of p.shapes) {
      const offset = pos.length / 3,
        v = geometry.attributes.position,
        n = geometry.attributes.normal;
      for (let i = 0; i < v.count; i++) {
        pos.push(v.getX(i), v.getY(i), v.getZ(i));
        norm.push(n.getX(i), n.getY(i), n.getZ(i));
        rgb.push(...color.toArray().map((c) => Math.round(c * 255)));
        uv.push(finishU[finish], 128);
      }
      if (geometry.index) for (const i of geometry.index.array) indices.push(offset + i);
      else for (let i = 0; i < v.count; i++) indices.push(offset + i);
    }
    const prim = doc
      .createPrimitive()
      .setMaterial(material)
      .setIndices(accessor('SCALAR', new Uint16Array(indices)))
      .setAttribute('POSITION', accessor('VEC3', new Float32Array(pos)))
      .setAttribute(
        'NORMAL',
        accessor('VEC3', new Int8Array(norm.map((v) => Math.round(v * 127)))).setNormalized(true),
      )
      .setAttribute('COLOR_0', accessor('VEC3', new Uint8Array(rgb)).setNormalized(true))
      .setAttribute('TEXCOORD_0', accessor('VEC2', new Uint8Array(uv)).setNormalized(true));
    scene.addChild(
      doc.createNode(p.name).setTranslation(p.display).setMesh(doc.createMesh(p.name).addPrimitive(prim)),
    );
  }
  return doc;
}
// 正交投影同一网格生成透明物品图标，背包、商店无需为每格创建绘图上下文。
function icon(parts, lean) {
  const triangles = [],
    all = new T.Box2(),
    light = new T.Vector3(-0.45, 0.73, 0.7).normalize();
  const half = light.clone().add(new T.Vector3(0, 0, 1)).normalize();
  const highlight = new T.Color(0xffeed1);
  const rot = new T.Matrix4().makeRotationFromEuler(new T.Euler(0.16, -0.31, lean, 'ZYX'));
  for (const p of parts)
    for (const { geometry, color, finish } of p.shapes) {
      const g = geometry.index ? geometry.toNonIndexed() : geometry;
      const vertices = g.attributes.position;
      for (let i = 0; i < vertices.count; i += 3) {
        const vs = [0, 1, 2].map((j) =>
          new T.Vector3()
            .fromBufferAttribute(vertices, i + j)
            .add(new T.Vector3(...p.display))
            .applyMatrix4(rot),
        );
        const normal = vs[1].clone().sub(vs[0]).cross(vs[2].clone().sub(vs[0])).normalize();
        if (normal.z <= 0) continue;
        for (const v of vs) all.expandByPoint(new T.Vector2(v.x, v.y));
        const { metalness, roughness } = finishes[finish];
        const specular = Math.max(0, normal.dot(half)) ** (4 + (1 - roughness) * 27);
        const fill = color
          .clone()
          .multiplyScalar(0.48 + Math.max(0, normal.dot(light)) * 0.95)
          .lerp(highlight, specular * (0.04 + metalness * 0.9) * (1 - roughness))
          .getHexString();
        triangles.push({ vs, fill, z: vs.reduce((a, v) => a + v.z, 0) });
      }
    }
  const size = all.getSize(new T.Vector2()),
    mid = all.getCenter(new T.Vector2()),
    scale = 55 / Math.max(size.x, size.y);
  const polys = triangles
    .sort((a, b) => a.z - b.z)
    .map(({ vs, fill }) => {
      const pts = vs
        .map((v) => (32 + (v.x - mid.x) * scale).toFixed(2) + ',' + (32 - (v.y - mid.y) * scale).toFixed(2))
        .join(' ');
      return '<polygon points="' + pts + '" fill="#' + fill + '" stroke="#' + fill + '" stroke-width=".20"/>';
    });
  return Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">' + polys.join('') + '</svg>',
  );
}
export async function buildArmory(outDir) {
  await fs.mkdir(outDir, { recursive: true });
  const icons = [];
  async function write(id, parts, lean) {
    await io.write(path.join(outDir, 'item_' + id + '.glb'), await bake(parts));
    const i = icons.length;
    icons.push({
      input: await sharp(icon(parts, lean)).png().toBuffer(),
      left: (i % 10) * 64,
      top: Math.floor(i / 10) * 64,
    });
  }
  for (const kind of ['blade', 'axe', 'hammer'])
    for (let t = 1; t <= 5; t++) await write(kind + '_' + t, weapon(kind, t), -0.64);
  for (const mat of ['cloth', 'leather', 'plate'])
    for (let t = 1; t <= 2; t++)
      for (const slot of ['head', 'chest', 'hands', 'legs', 'feet'])
        await write(mat + '_' + slot + '_' + t, armor(mat, slot, t), -0.09);
  for (let t = 1; t <= 3; t++) await write('shield_' + t, shield(t), -0.2);
  for (const id of ['bandage', 'greater_potion']) await write(id, supply(id), -0.2);
  const ui = path.resolve(outDir, '../ui');
  await fs.mkdir(ui, { recursive: true });
  await sharp({ create: { width: 640, height: 320, channels: 4, background: '#00000000' } })
    .composite(icons)
    .webp({ quality: 94, alphaQuality: 100 })
    .toFile(path.join(ui, 'armory.webp'));
}
