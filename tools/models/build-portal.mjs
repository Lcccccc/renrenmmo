// 生成传送阵模型「古法阵」：与河谷石砌风格一致的磨损石板圆台、刻纹内盘、
// 八座低矮风化立石、苔痕与碎石，自带走神待机动画。
// 色调沿用橄榄墨绿与暖金，不再使用青蓝辉光或悬浮晶片。全部由程序几何与 SVG 贴图生成。
// 用法：node build-portal.mjs [输出路径]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTTextureWebP } from '@gltf-transform/extensions';
import sharp from 'sharp';
import * as THREE from 'three';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const output = path.resolve(process.argv[2] ?? path.join(repo, 'packages/client/public/models/portal.glb'));
const TAU = Math.PI * 2;

// ---------- 1. 贴图 ----------
/** 固定种子的伪随机，保证每次重建的贴图完全一致。 */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 河谷石材：暖灰砂岩，带麻点、裂纹与苔斑，色调取自村屋墙面（#af9f7f / #938575 / #90877b）。 */
async function stoneTexture() {
  const rand = rng(20270101);
  let speckles = '', cracks = '', moss = '';
  for (let i = 0; i < 820; i++) {
    const x = rand() * 512, y = rand() * 512, r = .6 + rand() * 2.4;
    const light = rand() > .45;
    speckles += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="${light ? '#d3c6a9' : '#4c4437'}" opacity="${(.07 + rand() * .16).toFixed(2)}"/>`;
  }
  for (let i = 0; i < 24; i++) {
    let x = rand() * 512, y = rand() * 512;
    let d = `M${x.toFixed(1)} ${y.toFixed(1)}`;
    for (let k = 0; k < 4; k++) {
      x += (rand() - .5) * 64; y += (rand() - .5) * 64;
      d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    cracks += `<path d="${d}" fill="none" stroke="#3b3327" stroke-width="${(.6 + rand() * 1.2).toFixed(2)}" opacity="${(.22 + rand() * .26).toFixed(2)}"/>`;
  }
  for (let i = 0; i < 26; i++) {
    const x = rand() * 512, y = rand() * 512, r = 18 + rand() * 54;
    moss += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${r.toFixed(1)}" ry="${(r * (.5 + rand() * .5)).toFixed(1)}"
      fill="${rand() > .5 ? '#6f7a45' : '#5c6538'}" opacity="${(.08 + rand() * .16).toFixed(2)}"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2=".7" y2="1">
        <stop offset="0%" stop-color="#b3a68a"/><stop offset="52%" stop-color="#948872"/><stop offset="100%" stop-color="#756a58"/>
      </linearGradient>
      <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="7"/></filter>
    </defs>
    <rect width="512" height="512" fill="url(#bg)"/>
    <g filter="url(#soft)">${moss}</g>
    ${speckles}${cracks}
  </svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 88 }).toBuffer();
}

/** 阵心刻纹：磨损的暖金符线，多处断断续续，发光很弱。 */
async function runeTexture() {
  const rand = rng(7317);
  const C = 512, center = C / 2;
  const line = '#d9b071', dim = '#8d6b3a';
  let mottle = '';
  for (let i = 0; i < 420; i++) {
    const x = rand() * 512, y = rand() * 512, r = .8 + rand() * 3;
    mottle += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="${rand() > .5 ? '#a99d84' : '#4f4738'}" opacity="${(.06 + rand() * .14).toFixed(2)}"/>`;
  }
  const glyph = (a, size, seed) => {
    const x = center + Math.cos(a) * 196, y = center + Math.sin(a) * 196;
    return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(a * 180 / Math.PI + 90 + seed * 29).toFixed(1)})"
      stroke="${line}" stroke-width="4" stroke-linecap="round" fill="none" opacity=".72">
      <path d="M0 ${-size}V${size}"/>
      <path d="M${-size * .8} ${size * .3}L${size * .8} ${-size * .2}"/>
      ${seed % 3 === 0 ? `<path d="M${-size * .7} ${-size * .55}Q0 ${-size * 1.1} ${size * .7} ${-size * .5}"/>` : ''}
    </g>`;
  };
  let glyphs = '';
  for (let i = 0; i < 16; i++) if (i % 7 !== 3 && i % 11 !== 5) glyphs += glyph(TAU * i / 16 + .1, 13, i);
  let ticks = '';
  for (let i = 0; i < 40; i++) {
    if (rand() < .35) continue;
    const a = TAU * i / 40;
    const r0 = 226, r1 = 238;
    ticks += `<path d="M${(center + Math.cos(a) * r0).toFixed(1)} ${(center + Math.sin(a) * r0).toFixed(1)}
      L${(center + Math.cos(a) * r1).toFixed(1)} ${(center + Math.sin(a) * r1).toFixed(1)}"
      stroke="${dim}" stroke-width="3" stroke-linecap="round" opacity=".6"/>`;
  }
  let wear = '';
  for (let i = 0; i < 70; i++) {
    const a = rand() * TAU, r = 60 + rand() * 190;
    wear += `<ellipse cx="${(center + Math.cos(a) * r).toFixed(1)}" cy="${(center + Math.sin(a) * r).toFixed(1)}"
      rx="${(6 + rand() * 22).toFixed(1)}" ry="${(3 + rand() * 12).toFixed(1)}"
      fill="#8b7f69" opacity="${(.12 + rand() * .22).toFixed(2)}"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
    <defs>
      <radialGradient id="base" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#a0947b"/><stop offset="70%" stop-color="#8b806a"/><stop offset="100%" stop-color="#726857"/>
      </radialGradient>
    </defs>
    <rect width="512" height="512" fill="url(#base)"/>
    ${mottle}
    <circle cx="256" cy="256" r="246" fill="none" stroke="${dim}" stroke-width="7" opacity=".5"/>
    <circle cx="256" cy="256" r="232" fill="none" stroke="${line}" stroke-width="2.6" opacity=".42"/>
    ${ticks}
    <circle cx="256" cy="256" r="172" fill="none" stroke="${line}" stroke-width="4" opacity=".55"/>
    <circle cx="256" cy="256" r="118" fill="none" stroke="${dim}" stroke-width="5" opacity=".45"/>
    <circle cx="256" cy="256" r="104" fill="none" stroke="${line}" stroke-width="2" opacity=".35"/>
    <circle cx="256" cy="256" r="26" fill="none" stroke="${line}" stroke-width="3.4" opacity=".5"/>
    ${glyphs}
    ${wear}
  </svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 92 }).toBuffer();
}

/** 阵心微光：暖白到透明的柔光。 */
async function glowTexture() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
    <defs>
      <radialGradient id="g" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ffe3b4" stop-opacity=".85"/>
        <stop offset="42%" stop-color="#dfa861" stop-opacity=".34"/>
        <stop offset="100%" stop-color="#a97a3d" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <circle cx="128" cy="128" r="126" fill="url(#g)"/>
  </svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 90 }).toBuffer();
}

// ---------- 2. 几何工具 ----------
function emptyGeom() { return { pos: [], norm: [], uv: [], idx: [] }; }

function indexed(positions, uvs, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return {
    pos: Array.from(geometry.getAttribute('position').array),
    norm: Array.from(geometry.getAttribute('normal').array),
    uv: Array.from(geometry.getAttribute('uv').array),
    idx: Array.from(indices),
  };
}

function merge(...geoms) {
  const out = emptyGeom();
  for (const g of geoms) {
    const base = out.pos.length / 3;
    out.pos.push(...g.pos); out.norm.push(...g.norm); out.uv.push(...g.uv);
    for (const i of g.idx) out.idx.push(i + base);
  }
  return out;
}

/** 石块按面着色：每个三角形独立顶点与面法线，避免旋转体被平滑成一团。 */
function flat(geom) {
  const pos = [], norm = [], uv = [], idx = [];
  for (let t = 0; t < geom.idx.length; t += 3) {
    const a = geom.idx[t], b = geom.idx[t + 1], c = geom.idx[t + 2];
    const ax = geom.pos[a * 3], ay = geom.pos[a * 3 + 1], az = geom.pos[a * 3 + 2];
    const bx = geom.pos[b * 3], by = geom.pos[b * 3 + 1], bz = geom.pos[b * 3 + 2];
    const cx = geom.pos[c * 3], cy = geom.pos[c * 3 + 1], cz = geom.pos[c * 3 + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const base = pos.length / 3;
    for (const k of [a, b, c]) {
      pos.push(geom.pos[k * 3], geom.pos[k * 3 + 1], geom.pos[k * 3 + 2]);
      norm.push(nx, ny, nz);
      uv.push(geom.uv[k * 2], geom.uv[k * 2 + 1]);
    }
    idx.push(base, base + 1, base + 2);
  }
  return { pos, norm, uv, idx };
}

function xform(geom, { pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1] } = {}) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(...scale),
  );
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  const out = emptyGeom();
  const flip = (scale[0] * scale[1] * scale[2]) < 0;
  for (let i = 0; i < geom.pos.length; i += 3) {
    p.set(geom.pos[i], geom.pos[i + 1], geom.pos[i + 2]).applyMatrix4(m);
    n.set(geom.norm[i], geom.norm[i + 1], geom.norm[i + 2]).applyMatrix3(nm).normalize();
    out.pos.push(p.x, p.y, p.z);
    out.norm.push(n.x, n.y, n.z);
  }
  out.uv = geom.uv.slice();
  if (flip) {
    for (let i = 0; i < geom.idx.length; i += 3) out.idx.push(geom.idx[i], geom.idx[i + 2], geom.idx[i + 1]);
  } else out.idx = geom.idx.slice();
  return out;
}

/** 局部 +Y 对齐 y 方向，局部 +Z 对齐 z 方向。 */
function orient(geom, { pos = [0, 0, 0], y = [0, 1, 0], z = [0, 0, 1] }) {
  const Y = new THREE.Vector3(...y).normalize();
  const Z = new THREE.Vector3(...z);
  Z.addScaledVector(Y, -Z.dot(Y));
  if (Z.lengthSq() < 1e-6) Z.set(0, 0, 1).addScaledVector(Y, -Y.z);
  Z.normalize();
  const X = new THREE.Vector3().crossVectors(Y, Z).normalize();
  const Z2 = new THREE.Vector3().crossVectors(X, Y).normalize();
  const m = new THREE.Matrix4().makeBasis(X, Y, Z2).setPosition(new THREE.Vector3(...pos));
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  const out = emptyGeom();
  for (let i = 0; i < geom.pos.length; i += 3) {
    p.set(geom.pos[i], geom.pos[i + 1], geom.pos[i + 2]).applyMatrix4(m);
    n.set(geom.norm[i], geom.norm[i + 1], geom.norm[i + 2]).applyMatrix3(nm).normalize();
    out.pos.push(p.x, p.y, p.z);
    out.norm.push(n.x, n.y, n.z);
  }
  out.uv = geom.uv.slice();
  out.idx = geom.idx.slice();
  return out;
}

function torus(R, r, tubular = 48, radial = 8) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= tubular; i++) {
    const u = TAU * i / tubular;
    const cu = Math.cos(u), su = Math.sin(u);
    for (let j = 0; j <= radial; j++) {
      const v = TAU * j / radial;
      const rr = R + r * Math.cos(v);
      pos.push(rr * cu, r * Math.sin(v), rr * su);
      uv.push(i / tubular, j / radial);
    }
  }
  for (let i = 0; i < tubular; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = (i + 1) * (radial + 1) + j, c = a + 1, d = b + 1;
    idx.push(a, c, b, b, c, d);
  }
  return flat(indexed(pos, uv, idx));
}

/** 旋转体：profile 为 [[半径, y], ...]。 */
function lathe(profile, seg = 32) {
  const pos = [], uv = [], idx = [];
  const n = profile.length;
  for (let i = 0; i < n; i++) {
    const [r, y] = profile[i];
    for (let j = 0; j <= seg; j++) {
      const a = TAU * j / seg;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
      uv.push(j / seg, i / (n - 1));
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i * (seg + 1) + j, b = a + seg + 1, c = a + 1, d = b + 1;
    idx.push(a, b, c, b, d, c);
  }
  return flat(indexed(pos, uv, idx));
}

/** 平面圆片，面朝 +Z，UV 铺满整张贴图。 */
function disc(radius, seg = 48) {
  const pos = [0, 0, 0], uv = [.5, .5], idx = [];
  for (let i = 0; i <= seg; i++) {
    const a = TAU * i / seg;
    const x = Math.cos(a) * radius, y = Math.sin(a) * radius;
    pos.push(x, y, 0); uv.push(.5 + x / (2 * radius), .5 + y / (2 * radius));
  }
  for (let i = 1; i <= seg; i++) idx.push(0, i, i + 1);
  return flat(indexed(pos, uv, idx));
}

/** 方盒，UV 按面展开。 */
function box(w, h, d) {
  const pos = [], uv = [], idx = [];
  const faces = [
    [[-.5, -.5, .5], [.5, -.5, .5], [.5, .5, .5], [-.5, .5, .5]],
    [[.5, -.5, -.5], [-.5, -.5, -.5], [-.5, .5, -.5], [.5, .5, -.5]],
    [[.5, -.5, .5], [.5, -.5, -.5], [.5, .5, -.5], [.5, .5, .5]],
    [[-.5, -.5, -.5], [-.5, -.5, .5], [-.5, .5, .5], [-.5, .5, -.5]],
    [[-.5, .5, .5], [.5, .5, .5], [.5, .5, -.5], [-.5, .5, -.5]],
    [[-.5, -.5, -.5], [.5, -.5, -.5], [.5, -.5, .5], [-.5, -.5, .5]],
  ];
  for (const f of faces) {
    const base = pos.length / 3;
    for (const [i, v] of f.entries()) {
      pos.push(v[0] * w, v[1] * h, v[2] * d);
      uv.push(i === 1 || i === 2 ? 1 : 0, i < 2 ? 0 : 1);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return flat(indexed(pos, uv, idx));
}

/** 扇形石板：内外半径、起止角、底面高度与厚度，闭合实体。 */
function sector(r0, r1, a0, a1, y, h, seg = 4) {
  const pos = [], uv = [], idx = [];
  const put = (r, yy, a) => {
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    pos.push(x, yy, z);
    uv.push(x * .3 + z * .12, z * .3 + yy * .18);
  };
  for (let i = 0; i <= seg; i++) {
    const a = a0 + (a1 - a0) * i / seg;
    put(r0, y + h, a); put(r1, y + h, a); put(r1, y, a); put(r0, y, a);
  }
  const at = (i, k) => i * 4 + k;
  for (let i = 0; i < seg; i++) {
    idx.push(at(i, 0), at(i + 1, 0), at(i + 1, 1), at(i, 0), at(i + 1, 1), at(i, 1));
    idx.push(at(i, 3), at(i + 1, 2), at(i + 1, 3), at(i, 3), at(i, 2), at(i + 1, 2));
    idx.push(at(i, 1), at(i + 1, 2), at(i, 2), at(i, 1), at(i + 1, 1), at(i + 1, 2));
    idx.push(at(i, 0), at(i, 3), at(i + 1, 3), at(i, 0), at(i + 1, 3), at(i + 1, 0));
  }
  idx.push(at(0, 0), at(0, 2), at(0, 3), at(0, 0), at(0, 1), at(0, 2));
  idx.push(at(seg, 0), at(seg, 3), at(seg, 2), at(seg, 0), at(seg, 2), at(seg, 1));
  return flat(indexed(pos, uv, idx));
}

/** 钝圆风化石块，6 边平直。 */
function boulder(w, h, d = w, seg = 6) {
  const prof = [[0, 0], [w * .96, 0], [w * .88, h * .28], [w * .66, h * .64], [w * .32, h * .9], [0, h]];
  return xform(lathe(prof, seg), { scale: [1, 1, d / w] });
}

/** 风化立石：下粗上收，带一圈凿痕台阶；broken 表示顶端已经断掉。 */
function monolith(w, h, broken = false) {
  if (broken) return lathe([[0, 0], [w * 1.16, 0], [w * 1.08, h * .16], [w * .98, h * .55], [w * .9, h], [0, h]], 6);
  return lathe([[0, 0], [w * 1.16, 0], [w * 1.08, h * .14], [w * .92, h * .5], [w * .8, h * .82], [w * .52, h], [0, h]], 6);
}

// ---------- 3. glTF 文档、贴图与材质 ----------
const doc = new Document();
const buffer = doc.createBuffer();
const root = doc.getRoot();
const scene = doc.createScene('Portal');
const io = new NodeIO().registerExtensions([EXTTextureWebP]);
doc.createExtension(EXTTextureWebP).setRequired(true);

const stone = doc.createTexture('portal_stone').setImage(await stoneTexture()).setMimeType('image/webp');
const runes = doc.createTexture('portal_runes').setImage(await runeTexture()).setMimeType('image/webp');
const glow = doc.createTexture('portal_glow').setImage(await glowTexture()).setMimeType('image/webp');

function material(name, props) {
  const m = doc.createMaterial(name);
  if (props.base !== undefined) m.setBaseColorFactor([...props.base, 1]);
  if (props.metal !== undefined) m.setMetallicFactor(props.metal);
  if (props.rough !== undefined) m.setRoughnessFactor(props.rough);
  if (props.emissive !== undefined) m.setEmissiveFactor(props.emissive);
  if (props.texture) m.setBaseColorTexture(props.texture);
  if (props.emissiveTexture) m.setEmissiveTexture(props.emissiveTexture);
  if (props.blend) m.setAlphaMode('BLEND');
  m.setDoubleSided(true);
  return m;
}
const mats = {
  stone: material('PortalStone', { base: [1, 1, 1], rough: .9, metal: .02, texture: stone }),
  pale: material('PortalPaleStone', { base: [1.08, 1.04, .97], rough: .9, metal: .02, texture: stone }),
  dark: material('PortalDarkStone', { base: [.72, .67, .58], rough: .86, metal: .04, texture: stone }),
  bronze: material('PortalBronze', { base: [.46, .36, .22], rough: .5, metal: .7 }),
  moss: material('PortalMoss', { base: [.24, .27, .13], rough: .96 }),
  rune: material('PortalRune', {
    base: [1, 1, 1], rough: .62, metal: .04,
    texture: runes, emissiveTexture: runes, emissive: [.2, .13, .05],
  }),
  glow: material('PortalGlow', {
    base: [1, 1, 1], rough: .8, metal: 0, blend: true,
    texture: glow, emissiveTexture: glow, emissive: [.34, .22, .09],
  }),
};

// ---------- 4. 节点结构 ----------
const defs = [
  { name: 'Portal', parent: null, pivot: [0, 0, 0] },
  { name: 'RuneRing', parent: 'Portal', pivot: [0, .1, 0] },
  { name: 'Glow', parent: 'Portal', pivot: [0, .11, 0] },
];
const byName = new Map(defs.map(d => [d.name, d]));
function absPivot(name) {
  const d = byName.get(name);
  if (!d.parent) return d.pivot.slice();
  const p = absPivot(d.parent);
  return [p[0] + d.pivot[0], p[1] + d.pivot[1], p[2] + d.pivot[2]];
}
const parts = new Map();
/** 以世界静置坐标建模，挂到节点时换算为节点局部坐标。 */
function add(nodeName, matKey, geom) {
  const [px, py, pz] = absPivot(nodeName);
  const local = xform(geom, { pos: [-px, -py, -pz] });
  if (!parts.has(nodeName)) parts.set(nodeName, new Map());
  const list = parts.get(nodeName);
  if (!list.has(matKey)) list.set(matKey, []);
  list.get(matKey).push(local);
}

// ---------- 5. 磨损石板圆台 ----------
// 八块扇形石板留出窄缝，下面垫一层暗石，缝隙看起来像就地铺设的旧灰缝。
const rand = rng(9182);
add('Portal', 'dark', lathe([[0, -.06], [2.28, -.06], [2.28, .03], [0, .03]], 48));
for (let i = 0; i < 8; i++) {
  const a0 = TAU * i / 8 + .013, a1 = TAU * (i + 1) / 8 - .013;
  const r0 = 1.02 + rand() * .03, r1 = 2.16 + rand() * .1;
  // 两块石板已经下沉破碎，圆台不再是完美的一圈，看起来像就地铺设的旧基座。
  const sunken = i === 3 || i === 6;
  const y = (sunken ? -.09 : -.06) + (rand() - .5) * .014;
  const h = sunken ? .05 + rand() * .012 : .12 + rand() * .016;
  add('Portal', i % 2 ? 'pale' : 'stone', sector(r0, r1, a0, a1, y, h, 5));
}
// 台外一圈平贴地面的外沿石，把圆台边沿接进地面，避免看起来像浮在地表的盘子。
// 只在台缘外留一圈窄薄的落地石，厚度逐渐接到地面，不用宽台面。
for (let i = 0; i < 10; i++) {
  const a0 = TAU * i / 10 + .04, a1 = TAU * (i + 1) / 10 - .04;
  const r0 = 2.16, r1 = 2.3 + rand() * .1;
  add('Portal', i % 3 === 1 ? 'dark' : 'stone', sector(r0, r1, a0, a1, -.07, .06 + rand() * .02, 2));
}
// 内台与阵心刻纹盘
add('Portal', 'stone', lathe([[0, -.03], [1.08, -.03], [1.08, .09], [0, .09]], 40));
add('Portal', 'dark', xform(torus(2.26, .07, 56, 6), { pos: [0, .055, 0] }));
add('Portal', 'bronze', xform(torus(1.04, .028, 48, 6), { pos: [0, .1, 0] }));
add('RuneRing', 'rune', xform(disc(.82, 40), { pos: [0, .095, 0], rot: [-Math.PI / 2, 0, 0] }));

// ---------- 6. 八座风化立石 ----------
// 高低错开、半径与倾角都不相同，其中两座顶端已断，避免排成一圈整齐的“牙齿”。
const heights = [1.02, .82, 1.14, .94, .76, 1.06, .88, 1.2];
for (let i = 0; i < 8; i++) {
  const a = TAU * (i + .5) / 8 + (rand() - .5) * .12;
  const r = 1.7 + rand() * .18;
  const broken = i === 1 || i === 6;
  const h = (broken ? heights[i] * .62 : heights[i]) + rand() * .05;
  const w = .23 + rand() * .06;
  const pos = [Math.cos(a) * r, .06, Math.sin(a) * r];
  const lean = .05 + rand() * .08;
  const outward = [Math.cos(a) * lean, 1, Math.sin(a) * lean];
  const inward = [-Math.cos(a), .04, -Math.sin(a)];
  add('Portal', i % 3 === 2 ? 'dark' : 'stone', orient(monolith(w, h, broken), { pos, y: outward, z: inward }));
  if (i % 3 === 0) {
    add('Portal', 'moss', xform(boulder(.1 + rand() * .04, .04), {
      pos: [pos[0] - Math.cos(a) * .08, .06, pos[2] - Math.sin(a) * .08], rot: [0, rand() * TAU, 0],
    }));
  }
}

// ---------- 7. 台面苔痕与外围碎石 ----------
// 一座倒下的立石横在台缘，把规矩的圆环打断成废墟。
add('Portal', 'dark', orient(monolith(.26, 1.05, true), {
  pos: [1.86, .06, .58], y: [.94, .34, .04], z: [-.04, .3, -1],
}));
for (let i = 0; i < 3; i++) {
  const a = TAU * (i + .3) / 3 + .4;
  const r = 1.86 + rand() * .26;
  add('Portal', 'moss', xform(boulder(.1 + rand() * .07, .03), {
    pos: [Math.cos(a) * r, .06, Math.sin(a) * r], rot: [0, rand() * TAU, 0], scale: [1, 1, .7 + rand() * .6],
  }));
}
for (let i = 0; i < 9; i++) {
  const a = TAU * i / 9 + rand() * .3;
  const r = 2.42 + rand() * .5;
  const w = .1 + rand() * .16;
  add('Portal', i === 4 ? 'moss' : i % 2 ? 'pale' : 'stone', xform(boulder(w, w * (.45 + rand() * .5), w * (1 + rand() * .5)), {
    pos: [Math.cos(a) * r, -.03 - rand() * .03, Math.sin(a) * r], rot: [0, rand() * TAU, (rand() - .5) * .3],
  }));
}
// 台外一半嵌入地面的碎石与草丛，把石板圆台的边沿揉进地面，不像浮在地表的盘子。
for (let i = 0; i < 14; i++) {
  const a = TAU * i / 14 + rand() * .34;
  const r = 2.26 + rand() * .5;
  const w = .1 + rand() * .18;
  add('Portal', i % 4 === 1 ? 'moss' : 'dark', xform(boulder(w, w * (.35 + rand() * .35), w * (1 + rand() * .6)), {
    pos: [Math.cos(a) * r, -.04 - rand() * .02, Math.sin(a) * r], rot: [0, rand() * TAU, (rand() - .5) * .4],
  }));
}

// ---------- 8. 阵心微光 ----------
add('Glow', 'glow', xform(disc(.9, 32), { rot: [-Math.PI / 2, 0, 0] }));

// ---------- 9. 写出 mesh 节点 ----------
function toAccessor(type, array) {
  return doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
}
function toPrimitive(matKey, geoms) {
  const merged = merge(...geoms);
  return doc.createPrimitive()
    .setAttribute('POSITION', toAccessor('VEC3', new Float32Array(merged.pos)))
    .setAttribute('NORMAL', toAccessor('VEC3', new Float32Array(merged.norm)))
    .setAttribute('TEXCOORD_0', toAccessor('VEC2', new Float32Array(merged.uv)))
    .setIndices(toAccessor('SCALAR', new Uint32Array(merged.idx)))
    .setMaterial(mats[matKey]);
}
const nodeMap = new Map();
function ensureNode(name) {
  if (nodeMap.has(name)) return nodeMap.get(name);
  const def = byName.get(name);
  const node = doc.createNode(name).setTranslation(def.pivot);
  nodeMap.set(name, node);
  if (def.parent) ensureNode(def.parent).addChild(node);
  else scene.addChild(node);
  return node;
}
for (const def of defs) {
  const node = ensureNode(def.name);
  const entries = parts.get(def.name);
  if (!entries) continue;
  const mesh = doc.createMesh(`Portal_${def.name}`);
  for (const [matKey, geoms] of entries) mesh.addPrimitive(toPrimitive(matKey, geoms));
  node.setMesh(mesh);
}

// ---------- 10. 待机动画 ----------
function q(x = 0, y = 0, z = 0) {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ')).toArray();
}
function track(anim, nodeName, path, duration, frames, fn) {
  const count = frames + 1;
  const times = new Float32Array(count);
  const comps = path === 'rotation' ? 4 : 3;
  const values = new Float32Array(count * comps);
  for (let i = 0; i < count; i++) {
    const t = i / frames;
    times[i] = t * duration;
    const v = fn(t);
    if (path === 'rotation') values.set(q(v[0] || 0, v[1] || 0, v[2] || 0), i * 4);
    else values.set(v, i * comps);
  }
  const sampler = doc.createAnimationSampler()
    .setInput(toAccessor('SCALAR', times))
    .setOutput(toAccessor(path === 'rotation' ? 'VEC4' : 'VEC3', values))
    .setInterpolation('LINEAR');
  anim.addSampler(sampler)
    .addChannel(doc.createAnimationChannel().setTargetNode(nodeMap.get(nodeName)).setTargetPath(path).setSampler(sampler));
}
// 24 秒一轮：阵心刻纹极慢回转，微光轻轻呼吸，节奏与营火一类环境物一致。
const idle = doc.createAnimation('Idle');
const duration = 24, frames = 120;
track(idle, 'RuneRing', 'rotation', duration, frames, t => [0, TAU * t, 0]);
track(idle, 'Glow', 'scale', duration, frames, t => {
  const k = 1 + .05 * Math.sin(TAU * t * 2);
  return [k, 1, k];
});

const stat = await (async () => {
  await io.write(output, doc);
  return fs.statSync(output);
})();
let triangles = 0;
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) triangles += (prim.getIndices()?.getCount() ?? 0) / 3;
console.log(JSON.stringify({ output, bytes: stat.size, nodes: root.listNodes().length, meshes: root.listMeshes().length, triangles }));
