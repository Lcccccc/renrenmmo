// 生成新年坐骑「岁焰瑞牛」：赤金瑞兽、织锦鞍毯、鎏金鞍桥、铜钱纹章、岁火灯笼，
// 自带 Idle / Walk / Gallop 动画。全部由程序几何与 SVG 贴图生成，不依赖外部模型。
// 用法：node build-newyear-mount.mjs [输出路径]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTTextureWebP } from '@gltf-transform/extensions';
import sharp from 'sharp';
import * as THREE from 'three';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const output = path.resolve(process.argv[2] ?? path.join(repo, 'packages/client/public/models/mount_newyear.glb'));
const TAU = Math.PI * 2;

// ---------- 1. 织锦与徽章贴图 ----------
async function brocadeTexture() {
  const gold = '#efc76b';
  const motif = (cx, cy, s = 1) => `
    <g transform="translate(${cx} ${cy}) scale(${s})" fill="none" stroke="${gold}" stroke-linecap="round">
      <circle r="46" stroke-width="5"/>
      <circle r="34" stroke-width="3" stroke-dasharray="5 6"/>
      <rect x="-14" y="-14" width="28" height="28" rx="4" fill="rgba(70,10,10,.55)" stroke-width="4"/>
      <path d="M-66 -16 C-78 -36 -58 -54 -40 -46 M66 -16 C78 -36 58 -54 40 -46
               M-66 16 C-78 36 -58 54 -40 46 M66 16 C78 36 58 54 40 46" stroke-width="4"/>
      <path d="M-92 0 C-78 -18 -60 -18 -52 0 C-42 -18 -22 -18 -10 0 M92 0 C78 18 60 18 52 0 C42 18 22 18 10 0" stroke-width="4"/>
    </g>`;
  const rows = [92, 256, 420];
  const cols = [92, 256, 420];
  let motifs = '';
  for (const y of rows) for (const x of cols) motifs += motif(x, y, x === 256 && y === 256 ? 1.05 : .88);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#8d1815"/><stop offset="48%" stop-color="#6a0c0d"/><stop offset="100%" stop-color="#460708"/>
      </linearGradient>
      <pattern id="weave" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="12" height="12" fill="none"/>
        <path d="M0 0H12M0 6H12" stroke="rgba(255,205,130,.08)" stroke-width="1.5"/>
        <path d="M0 0V12M6 0V12" stroke="rgba(30,0,0,.14)" stroke-width="1.5"/>
      </pattern>
      <pattern id="keys" width="26" height="26" patternUnits="userSpaceOnUse">
        <path d="M3 3H23V23H8V9H18V17H13" fill="none" stroke="${gold}" stroke-width="3"/>
      </pattern>
    </defs>
    <rect width="512" height="512" fill="url(#bg)"/>
    <rect width="512" height="512" fill="url(#weave)"/>
    <rect x="12" y="12" width="488" height="488" fill="none" stroke="${gold}" stroke-width="7" opacity=".9"/>
    <rect x="24" y="24" width="464" height="464" fill="url(#keys)" opacity=".72"/>
    <rect x="50" y="50" width="412" height="412" fill="none" stroke="${gold}" stroke-width="3" opacity=".75"/>
    <rect x="56" y="56" width="400" height="400" fill="rgba(72,8,9,.55)"/>
    ${motifs}
    <g fill="${gold}" opacity=".9">
      ${[72, 184, 296, 408].map(y => [72, 184, 296, 408].map(x => `<circle cx="${x}" cy="${y}" r="4"/>`).join('')).join('')}
    </g>
  </svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 92 }).toBuffer();
}

async function emblemTexture() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
    <defs>
      <radialGradient id="g" cx="50%" cy="40%" r="68%">
        <stop offset="0%" stop-color="#c13428"/><stop offset="68%" stop-color="#761110"/><stop offset="100%" stop-color="#3f0708"/>
      </radialGradient>
      <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fff2b8"/><stop offset="45%" stop-color="#ecc15a"/><stop offset="100%" stop-color="#9c6918"/>
      </linearGradient>
    </defs>
    <circle cx="128" cy="128" r="126" fill="url(#g)"/>
    <circle cx="128" cy="128" r="117" fill="none" stroke="url(#gold)" stroke-width="13"/>
    <circle cx="128" cy="128" r="97" fill="none" stroke="#f0c86c" stroke-width="3" stroke-dasharray="6 7"/>
    <g stroke="url(#gold)" stroke-width="6" fill="none" stroke-linecap="round">
      <path d="M128 32 C150 48 156 64 144 78 M128 32 C106 48 100 64 112 78"/>
      <path d="M44 84 C68 80 86 90 96 108 M44 84 C64 102 68 122 56 140"/>
      <path d="M212 84 C188 80 170 90 160 108 M212 84 C192 102 188 122 200 140"/>
    </g>
    <circle cx="128" cy="128" r="73" fill="url(#gold)"/>
    <circle cx="128" cy="128" r="63" fill="none" stroke="#7d4d10" stroke-width="5"/>
    <circle cx="128" cy="128" r="49" fill="none" stroke="#fff0b6" stroke-width="2.5"/>
    <rect x="103" y="103" width="50" height="50" rx="5" fill="#5a0c0c"/>
    <rect x="109" y="109" width="38" height="38" rx="4" fill="none" stroke="#fff0b6" stroke-width="4"/>
    <g fill="#ffe58f">
      <circle cx="128" cy="42" r="6"/><circle cx="128" cy="214" r="6"/>
      <circle cx="42" cy="128" r="6"/><circle cx="214" cy="128" r="6"/>
    </g>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

// ---------- 2. 几何工具：统一输出 { pos, norm, uv, idx } ----------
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

/** 按任意朝向摆放几何：局部 +Y 对齐 y 方向，局部 +Z（弯曲方向）尽量对齐 z 方向。 */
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

/** 椭球：解析法线，避免极点出现接缝或发黑。 */
function ellipsoid(rx, ry, rz, seg = 24, rings = 16) {
  const pos = [], norm = [], uv = [], idx = [];
  for (let j = 0; j <= rings; j++) {
    const phi = Math.PI * j / rings;
    const sp = Math.sin(phi), cp = Math.cos(phi);
    for (let i = 0; i <= seg; i++) {
      const theta = TAU * i / seg;
      const x = rx * sp * Math.cos(theta), y = ry * cp, z = rz * sp * Math.sin(theta);
      pos.push(x, y, z);
      const nx = x / (rx * rx || 1), ny = y / (ry * ry || 1), nz = z / (rz * rz || 1);
      const len = Math.hypot(nx, ny, nz) || 1;
      norm.push(nx / len, ny / len, nz / len);
      uv.push(i / seg, 1 - j / rings);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  return { pos, norm, uv, idx };
}
function sphere(radius, seg = 20, rings = 14) { return ellipsoid(radius, radius, radius, seg, rings); }

/** 圆环：默认躺在 XZ 平面，轴为 Y。 */
function torus(R, r, tubular = 40, radial = 10) {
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
  return indexed(pos, uv, idx);
}

/** 沿点列扫出的圆管，半径由 radii 插值。 */
function tube(points, radii, { sides = 12, segments = 28, caps = true, ellipse = 1 } = {}) {
  const pts = points.map(p => new THREE.Vector3(...p));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', .45);
  const segs = Math.max(6, segments);
  const frames = curve.computeFrenetFrames(segs, false);
  const radiusAt = t => {
    if (typeof radii === 'number') return radii;
    const f = t * (radii.length - 1);
    const i = Math.min(radii.length - 2, Math.floor(f));
    const k = f - i;
    return radii[i] * (1 - k) + radii[i + 1] * k;
  };
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPointAt(t);
    const N = frames.normals[i], B = frames.binormals[i];
    const r = Math.max(.001, radiusAt(t));
    for (let j = 0; j <= sides; j++) {
      const a = TAU * j / sides;
      const cx = Math.cos(a) * r, sy = Math.sin(a) * r * ellipse;
      pos.push(p.x + N.x * cx + B.x * sy, p.y + N.y * cx + B.y * sy, p.z + N.z * cx + B.z * sy);
      uv.push(j / sides, t);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < sides; j++) {
    const a = i * (sides + 1) + j, b = a + sides + 1, c = a + 1, d = b + 1;
    idx.push(a, b, c, b, d, c);
  }
  if (caps) {
    for (const end of [0, 1]) {
      const t = end;
      const p = curve.getPointAt(t);
      const r = Math.max(.001, radiusAt(t));
      const tangent = curve.getTangentAt(t).multiplyScalar(end ? 1 : -1);
      const center = pos.length / 3;
      pos.push(p.x, p.y, p.z); uv.push(.5, .5);
      for (let j = 0; j <= sides; j++) {
        const a = TAU * j / sides;
        const N = frames.normals[end ? segs : 0], B = frames.binormals[end ? segs : 0];
        const cx = Math.cos(a) * r, sy = Math.sin(a) * r * ellipse;
        pos.push(p.x + N.x * cx + B.x * sy, p.y + N.y * cx + B.y * sy, p.z + N.z * cx + B.z * sy);
        uv.push(.5, .5);
      }
      for (let j = 0; j < sides; j++) {
        if (end) idx.push(center, center + 1 + j, center + 2 + j);
        else idx.push(center, center + 2 + j, center + 1 + j);
      }
      void tangent;
    }
  }
  return indexed(pos, uv, idx);
}

/** 旋转体：profile 为 [[半径, y], ...]。 */
function lathe(profile, seg = 28) {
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
  return indexed(pos, uv, idx);
}

/** 飘带：沿中心线生成双面细长条带；side 为横向方向。 */
function ribbon(centers, width, side = [1, 0, 0]) {
  const sideV = new THREE.Vector3(...side).normalize();
  const pts = centers.map(p => new THREE.Vector3(...p));
  const pos = [], uv = [], idx = [];
  let normal = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
    const tangent = next.clone().sub(prev).normalize();
    const n = new THREE.Vector3().crossVectors(sideV, tangent).normalize();
    if (n.lengthSq() > .01) normal = n;
    if (normal.dot(new THREE.Vector3(0, 0, 1)) < 0 && Math.abs(normal.y) < .5) normal.negate();
    const taper = 1 - .35 * (i / Math.max(1, pts.length - 1));
    const w = width * .5 * taper;
    const l = pts[i].clone().addScaledVector(sideV, -w), r = pts[i].clone().addScaledVector(sideV, w);
    pos.push(l.x, l.y, l.z, r.x, r.y, r.z);
    uv.push(0, i / (pts.length - 1), 1, i / (pts.length - 1));
    void normal;
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, b, c, b, d, c);
  }
  return indexed(pos, uv, idx);
}

/** 火焰/鬃毛簇：沿 +Y 生长，末端向 +Z 弯曲，根部较厚、尖端收细。 */
function tuft(length = .32, radius = .09, bend = .45, { sides = 10, segs = 12, flatten = .62 } = {}) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = length * t;
    const z = bend * length * t * t;
    const shape = Math.sin(Math.PI * (.16 + .84 * t));
    const r = Math.max(.002, radius * Math.pow(Math.max(0, shape), .72));
    for (let j = 0; j <= sides; j++) {
      const a = TAU * j / sides;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r * flatten + z);
      uv.push(j / sides, t);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < sides; j++) {
    const a = i * (sides + 1) + j, b = a + sides + 1, c = a + 1, d = b + 1;
    idx.push(a, b, c, b, d, c);
  }
  // 尖端补一个收口点
  const tip = pos.length / 3;
  const y = length, z = bend * length;
  pos.push(0, y, z); uv.push(.5, 1);
  const last = segs * (sides + 1);
  for (let j = 0; j < sides; j++) idx.push(last + j, tip, last + j + 1);
  return indexed(pos, uv, idx);
}

/** 平面圆片，面朝 +Z，UV 映射整张徽章贴图。 */
function disc(radius, seg = 36) {
  const pos = [0, 0, 0], uv = [.5, .5], idx = [];
  for (let i = 0; i <= seg; i++) {
    const a = TAU * i / seg;
    const x = Math.cos(a) * radius, y = Math.sin(a) * radius;
    pos.push(x, y, 0); uv.push(.5 + x / (2 * radius), .5 + y / (2 * radius));
  }
  for (let i = 1; i <= seg; i++) idx.push(0, i, i + 1);
  return indexed(pos, uv, idx);
}

// ---------- 3. 瑞牛躯干参数与曲面 ----------
const BODY = { centerY: 1.06, halfZ: 1.0, rx: .43, ry: .45 };
function bodyAt(z) {
  const s = THREE.MathUtils.clamp(z / BODY.halfZ, -1, 1);
  const radial = Math.sqrt(Math.max(.0001, 1 - Math.pow(Math.abs(s), 2.3)));
  return { rx: BODY.rx * radial, ry: BODY.ry * radial, cy: BODY.centerY + .05 * s };
}
function torso() {
  const seg = 40, rings = 36;
  const pos = [], norm = [], uv = [], idx = [];
  const zMin = -.985, zMax = .985;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const z = zMin + (zMax - zMin) * t;
    const { rx, ry, cy } = bodyAt(z);
    for (let j = 0; j <= seg; j++) {
      const a = TAU * j / seg;
      pos.push(rx * Math.cos(a), cy + ry * Math.sin(a), z);
      uv.push(j / seg, t);
    }
  }
  // 用解析椭圆截面近似法线，光滑且没有接缝
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const z = zMin + (zMax - zMin) * t;
    const { rx, ry } = bodyAt(z);
    for (let j = 0; j <= seg; j++) {
      const a = TAU * j / seg;
      const nx = Math.cos(a) / Math.max(.05, rx), ny = Math.sin(a) / Math.max(.05, ry);
      const len = Math.hypot(nx, ny) || 1;
      norm.push(nx / len, ny / len, .14 * Math.sign(z));
    }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
    const a = i * (seg + 1) + j, b = a + seg + 1, c = a + 1, d = b + 1;
    idx.push(a, c, b, c, d, b);
  }
  // 前后端补面，遮住小开口
  for (const [end, z] of [[0, zMin], [rings, zMax]]) {
    const center = pos.length / 3;
    const { cy } = bodyAt(z);
    pos.push(0, cy, z + (end ? .012 : -.012)); norm.push(0, 0, end ? 1 : -1); uv.push(.5, .5);
    const ringStart = end * (seg + 1);
    for (let j = 0; j < seg; j++) {
      if (end) idx.push(center, ringStart + j, ringStart + j + 1);
      else idx.push(center, ringStart + j + 1, ringStart + j);
    }
  }
  return { pos, norm, uv, idx };
}

function clothAt(theta, z, offset = .018) {
  const { rx, ry, cy } = bodyAt(z);
  const k = 1 + offset / .44;
  return [rx * Math.sin(theta) * k, cy + ry * Math.cos(theta) * k, z];
}
function clothSurface(thetaMin, thetaMax, zMin, zMax, { segT = 40, segZ = 22, offset = .02 } = {}) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= segZ; j++) {
    const v = j / segZ;
    const z = zMin + (zMax - zMin) * v;
    for (let i = 0; i <= segT; i++) {
      const u = i / segT;
      const theta = thetaMin + (thetaMax - thetaMin) * u;
      const p = clothAt(theta, z, offset);
      pos.push(...p);
      uv.push(u, v);
    }
  }
  for (let j = 0; j < segZ; j++) for (let i = 0; i < segT; i++) {
    const a = j * (segT + 1) + i, b = a + segT + 1, c = a + 1, d = b + 1;
    idx.push(a, b, c, b, d, c);
  }
  return indexed(pos, uv, idx);
}

// ---------- 4. glTF 文档、贴图与材质 ----------
const doc = new Document();
const buffer = doc.createBuffer();
const root = doc.getRoot();
const scene = doc.createScene('NewYearMount');
const io = new NodeIO().registerExtensions([EXTTextureWebP]);
doc.createExtension(EXTTextureWebP).setRequired(true);

const brocade = doc.createTexture('newyear_brocade').setImage(await brocadeTexture()).setMimeType('image/webp');
const emblem = doc.createTexture('newyear_emblem').setImage(await emblemTexture()).setMimeType('image/png');

function material(name, props) {
  const m = doc.createMaterial(name);
  if (props.base !== undefined) m.setBaseColorFactor([...props.base, 1]);
  if (props.metal !== undefined) m.setMetallicFactor(props.metal);
  if (props.rough !== undefined) m.setRoughnessFactor(props.rough);
  if (props.emissive !== undefined) m.setEmissiveFactor(props.emissive);
  if (props.texture) m.setBaseColorTexture(props.texture);
  m.setDoubleSided(true);
  return m;
}
const mats = {
  body: material('NewYearBody', { base: [.47, .045, .032], rough: .46, metal: .08 }),
  deep: material('NewYearDeepRed', { base: [.25, .022, .028], rough: .62, metal: .06 }),
  gold: material('NewYearGold', { base: [.96, .71, .23], rough: .26, metal: .9, emissive: [.11, .055, .008] }),
  paleGold: material('NewYearPaleGold', { base: [1, .84, .48], rough: .24, metal: .82, emissive: [.12, .07, .015] }),
  cream: material('NewYearCream', { base: [.95, .84, .62], rough: .88, metal: 0 }),
  mane: material('NewYearMane', { base: [.96, .75, .38], rough: .58, metal: .18, emissive: [.055, .024, .004] }),
  muzzle: material('NewYearMuzzle', { base: [.52, .24, .18], rough: .62, metal: .02 }),
  hoof: material('NewYearHoof', { base: [.085, .04, .018], rough: .42, metal: .34 }),
  dark: material('NewYearDark', { base: [.045, .026, .022], rough: .3, metal: .08 }),
  eye: material('NewYearEye', { base: [.015, .012, .01], rough: .08, metal: .05 }),
  glow: material('NewYearLantern', { base: [1, .42, .11], rough: .5, metal: .05, emissive: [.86, .3, .045] }),
  gem: material('NewYearGem', { base: [1, .16, .12], rough: .16, metal: .12, emissive: [.7, .08, .04] }),
  cloth: material('NewYearBrocade', { base: [1, 1, 1], rough: .64, metal: .12, texture: brocade }),
  emblem: material('NewYearEmblem', { base: [1, 1, 1], rough: .36, metal: .48, texture: emblem }),
};

// ---------- 5. 节点结构 ----------
const defs = [
  { name: 'Body', parent: null, pivot: [0, 0, 0] },
  { name: 'Neck', parent: 'Body', pivot: [0, 1.31, .67] },
  { name: 'Head', parent: 'Neck', pivot: [0, .25, .38] },
  { name: 'BellSwing', parent: 'Neck', pivot: [0, -.21, .27] },
  { name: 'LegFL', parent: 'Body', pivot: [-.30, 1.0, .53] },
  { name: 'KneeFL', parent: 'LegFL', pivot: [0, -.41, 0] },
  { name: 'LegFR', parent: 'Body', pivot: [.30, 1.0, .53] },
  { name: 'KneeFR', parent: 'LegFR', pivot: [0, -.41, 0] },
  { name: 'LegBL', parent: 'Body', pivot: [-.31, .98, -.60] },
  { name: 'KneeBL', parent: 'LegBL', pivot: [0, -.40, .02] },
  { name: 'LegBR', parent: 'Body', pivot: [.31, .98, -.60] },
  { name: 'KneeBR', parent: 'LegBR', pivot: [0, -.40, .02] },
  { name: 'TailBase', parent: 'Body', pivot: [0, 1.20, -.965] },
  { name: 'TailMid', parent: 'TailBase', pivot: [0, -.16, -.34] },
  { name: 'TailTip', parent: 'TailMid', pivot: [0, -.10, -.27] },
  { name: 'LanternL', parent: 'Body', pivot: [-.64, 1.48, -.48] },
  { name: 'LanternR', parent: 'Body', pivot: [.64, 1.48, -.48] },
];
const byName = new Map(defs.map(d => [d.name, d]));
function absPivot(name) {
  const d = byName.get(name);
  if (!d.parent) return d.pivot.slice();
  const p = absPivot(d.parent);
  return [p[0] + d.pivot[0], p[1] + d.pivot[1], p[2] + d.pivot[2]];
}
const parts = new Map();
/** 以世界静置坐标建模，挂到节点时自动换算为节点局部坐标。 */
function add(nodeName, matKey, geom) {
  const [px, py, pz] = absPivot(nodeName);
  const local = xform(geom, { pos: [-px, -py, -pz] });
  if (!parts.has(nodeName)) parts.set(nodeName, new Map());
  const list = parts.get(nodeName);
  if (!list.has(matKey)) list.set(matKey, []);
  list.get(matKey).push(local);
}

// ---------- 6. 躯干 ----------
add('Body', 'body', torso());

// 肩背与后臀的鎏金卷云纹
for (const s of [1, -1]) {
  add('Body', 'gold', tube([
    [s * .40, 1.36, .38], [s * .445, 1.30, .30], [s * .447, 1.24, .20],
    [s * .43, 1.27, .12], [s * .415, 1.33, .16], [s * .42, 1.29, .23],
  ], [.022, .024, .020, .016, .010, .006], { sides: 8, segments: 24 }));
  add('Body', 'gold', tube([
    [s * .37, 1.31, -.72], [s * .405, 1.27, -.63], [s * .392, 1.32, -.54],
    [s * .365, 1.37, -.58], [s * .362, 1.32, -.65], [s * .34, 1.28, -.62],
  ], [.02, .023, .02, .014, .01, .005], { sides: 8, segments: 22 }));
}

// ---------- 7. 鞍具 ----------
// 织锦鞍毯：从马背盖到两侧腹肋
const cloth = { tMin: -1.96, tMax: 1.96, zMin: -.69, zMax: .41 };
add('Body', 'cloth', clothSurface(cloth.tMin, cloth.tMax, cloth.zMin, cloth.zMax, { segT: 48, segZ: 26, offset: .022 }));
// 四边金线包边（略微浮在织锦外）
add('Body', 'gold', merge(
  clothSurface(cloth.tMin, cloth.tMin + .10, cloth.zMin, cloth.zMax, { segT: 4, segZ: 26, offset: .028 }),
  clothSurface(cloth.tMax - .10, cloth.tMax, cloth.zMin, cloth.zMax, { segT: 4, segZ: 26, offset: .028 }),
  clothSurface(cloth.tMin, cloth.tMax, cloth.zMin, cloth.zMin + .045, { segT: 48, segZ: 3, offset: .028 }),
  clothSurface(cloth.tMin, cloth.tMax, cloth.zMax - .045, cloth.zMax, { segT: 48, segZ: 3, offset: .028 }),
));
// 下摆绒球流苏
for (const side of [-1, 1]) {
  const theta = side * (cloth.tMax - .03);
  for (let i = 0; i < 9; i++) {
    const z = cloth.zMin + .075 + i * ((cloth.zMax - cloth.zMin - .14) / 8);
    const p = clothAt(theta, z, .03);
    add('Body', 'paleGold', xform(sphere(.026, 10, 8), { pos: [p[0] + side * .012, p[1] - .015, p[2]] }));
    add('Body', 'deep', tube([
      [p[0] + side * .018, p[1] - .035, p[2]], [p[0] + side * .022, p[1] - .10, p[2]],
      [p[0] + side * .018, p[1] - .175, p[2] + .008],
    ], [.023, .026, .008], { sides: 8, segments: 8 }));
  }
}
// 鞍毯两侧铜钱纹章
for (const s of [1, -1]) {
  const theta = s * 1.38, z = -.11;
  const p = clothAt(theta, z, .042);
  add('Body', 'emblem', xform(disc(.098), { pos: [p[0], p[1], z], rot: [0, s * Math.PI / 2, 0] }));
  add('Body', 'gold', xform(torus(.104, .018, 32, 8), { pos: [p[0] + s * .008, p[1], z], rot: [0, 0, Math.PI / 2] }));
  add('Body', 'gold', xform(sphere(.022, 10, 6), { pos: [p[0] + s * .015, p[1] + .145, z] }));
}
// 绒面坐垫与鎏金滚边
add('Body', 'deep', xform(ellipsoid(.28, .06, .37, 26, 14), { pos: [0, 1.53, -.20] }));
add('Body', 'gold', xform(torus(.288, .018, 44, 8), { pos: [0, 1.528, -.20], scale: [.96, 1, 1.27] }));
// 前鞍桥（如意弧）与后靠背
add('Body', 'gold', tube([
  [-.235, 1.50, .03], [-.215, 1.58, .07], [-.12, 1.645, .12], [0, 1.67, .145],
  [.12, 1.645, .12], [.215, 1.58, .07], [.235, 1.50, .03],
], [.026, .032, .036, .04, .036, .032, .026], { sides: 12, segments: 36 }));
add('Body', 'deep', xform(ellipsoid(.19, .062, .065, 20, 12), { pos: [0, 1.60, .085] }));
add('Body', 'paleGold', merge(
  xform(sphere(.042, 16, 12), { pos: [-.235, 1.505, .03] }),
  xform(sphere(.042, 16, 12), { pos: [.235, 1.505, .03] }),
  xform(sphere(.044, 16, 12), { pos: [0, 1.686, .148] }),
  xform(tuft(.13, .038, .5, { sides: 8, segs: 8 }), { pos: [0, 1.69, .148], rot: [-.25, 0, 0] }),
  xform(tuft(.1, .03, .5, { sides: 8, segs: 8 }), { pos: [-.055, 1.675, .13], rot: [-.25, 0, .6] }),
  xform(tuft(.1, .03, .5, { sides: 8, segs: 8 }), { pos: [.055, 1.675, .13], rot: [-.25, 0, -.6] }),
));
add('Body', 'gem', xform(sphere(.028, 16, 12), { pos: [0, 1.712, .158] }));
add('Body', 'gold', tube([
  [-.225, 1.50, -.52], [-.21, 1.615, -.585], [-.12, 1.70, -.63], [0, 1.73, -.65],
  [.12, 1.70, -.63], [.21, 1.615, -.585], [.225, 1.50, -.52],
], [.028, .034, .038, .042, .038, .034, .028], { sides: 12, segments: 36 }));
add('Body', 'deep', xform(ellipsoid(.18, .105, .036, 20, 12), { pos: [0, 1.64, -.598] }));
add('Body', 'paleGold', merge(
  xform(sphere(.036, 14, 10), { pos: [-.225, 1.505, -.52] }),
  xform(sphere(.036, 14, 10), { pos: [.225, 1.505, -.52] }),
));
add('Body', 'emblem', xform(disc(.062), { pos: [0, 1.645, -.64], rot: [0, Math.PI, 0] }));
add('Body', 'gold', xform(torus(.068, .014, 24, 8), { pos: [0, 1.645, -.647], rot: [0, 0, 0] }));
// 鞍侧小铃与流苏
for (const s of [1, -1]) {
  add('Body', 'gold', xform(sphere(.03, 12, 8), { pos: [s * .395, 1.50, .19] }));
  add('Body', 'deep', tube([[s * .405, 1.475, .19], [s * .42, 1.39, .19], [s * .425, 1.31, .195]], [.02, .024, .008], { sides: 8, segments: 8 }));
  // 马镫：红皮吊带 + 金环
  add('Body', 'deep', tube([
    [s * .425, 1.48, -.16], [s * .462, 1.29, -.15], [s * .472, 1.10, -.14],
  ], [.024, .022, .02], { sides: 8, segments: 10, ellipse: 1.8 }));
  add('Body', 'gold', xform(sphere(.032, 12, 8), { pos: [s * .452, 1.36, -.15] }));
  add('Body', 'gold', xform(torus(.075, .018, 28, 8), { pos: [s * .474, 1.03, -.14], rot: [0, 0, Math.PI / 2] }));
}
// 鞍后灯架（刚性）与悬挂灯笼
for (const s of [1, -1]) {
  add('Body', 'gold', tube([
    [s * .33, 1.48, -.53], [s * .46, 1.57, -.50], [s * .565, 1.59, -.49],
    [s * .635, 1.54, -.485], [s * .645, 1.485, -.48],
  ], [.024, .026, .026, .022, .018], { sides: 10, segments: 26 }));
  add('Body', 'paleGold', xform(sphere(.038, 12, 8), { pos: [s * .565, 1.59, -.49] }));
  const node = s < 0 ? 'LanternL' : 'LanternR';
  const lx = s * .64, ly = 1.47, lz = -.48;
  add(node, 'gold', tube([[lx, ly, lz], [lx, ly - .09, lz]], [.011, .011], { sides: 8, segments: 6 }));
  add(node, 'gold', lathe([
    [.001, ly - .085], [.075, ly - .10], [.088, ly - .135], [.06, ly - .15],
  ], 22).pos.length ? xform(lathe([
    [.001, ly - .085], [.075, ly - .10], [.088, ly - .135], [.06, ly - .15],
  ], 22), { pos: [lx, 0, lz] }) : emptyGeom());
  // 灯笼纸罩（饱和发光的六角圆灯笼）
  add(node, 'glow', xform(lathe([
    [.062, ly - .15], [.112, ly - .20], [.128, ly - .27], [.112, ly - .34], [.066, ly - .395],
  ], 22), { pos: [lx, 0, lz] }));
  add(node, 'gold', xform(lathe([
    [.001, ly - .39], [.075, ly - .40], [.08, ly - .425], [.028, ly - .445], [.001, ly - .45],
  ], 22), { pos: [lx, 0, lz] }));
  add(node, 'paleGold', xform(sphere(.024, 10, 6), { pos: [lx, ly - .455, lz] }));
  // 灯笼金骨（竖向四条 + 上下金箍）
  for (let k = 0; k < 6; k++) {
    const a = TAU * k / 6;
    const dx = Math.cos(a), dz = Math.sin(a);
    const pts = [[.064, -.15], [.113, -.2], [.129, -.27], [.113, -.34], [.067, -.395]].map(([r, dy]) => [lx + dx * r, ly + dy, lz + dz * r]);
    add(node, 'gold', tube(pts, [.009, .01, .011, .01, .008], { sides: 6, segments: 12, caps: false }));
  }
  add(node, 'gold', xform(torus(.126, .011, 26, 6), { pos: [lx, ly - .27, lz] }));
  add(node, 'deep', tube([
    [lx, ly - .46, lz], [lx, ly - .51, lz], [lx, ly - .60, lz + .006],
  ], [.015, .024, .007], { sides: 8, segments: 8 }));
}

// ---------- 8. 颈部、颈圈与铜铃 ----------
add('Neck', 'body', tube([
  [0, 1.20, .56], [0, 1.32, .72], [0, 1.42, .86], [0, 1.55, 1.02],
], [.335, .315, .285, .25], { sides: 28, segments: 22, caps: true }));
// 颈根绒鬃：两层细密鬃毛贴着颈肩向后下方披散，像狮鬃一样围成一圈
{
  const C0 = new THREE.Vector3(0, 1.30, .65);
  const A = new THREE.Vector3(0, .606, .795).normalize();
  const T = new THREE.Vector3(0, .795, -.606).normalize();
  const X = new THREE.Vector3(1, 0, 0);
  const radius = .315;
  const around = (angle, mat, len, rad, layer) => {
    const O = X.clone().multiplyScalar(Math.cos(angle)).addScaledVector(T, Math.sin(angle));
    const base = C0.clone().addScaledVector(O, radius * layer).addScaledVector(A, -.02);
    const yDir = O.clone().multiplyScalar(.62).addScaledVector(A, -.76).add(new THREE.Vector3(0, -.16, 0)).normalize();
    const zDir = O.clone().multiplyScalar(.48).addScaledVector(A, -.88).normalize();
    add('Body', mat, orient(tuft(len, rad, .55, { sides: 10, segs: 10, flatten: .86 }), {
      pos: base.toArray(), y: yDir.toArray(), z: zDir.toArray(),
    }));
  };
  for (let i = 0; i < 16; i++) {
    const a = TAU * i / 16 + .12;
    const mat = i % 4 === 0 ? 'paleGold' : 'mane';
    around(a, mat, .31 + .035 * Math.sin(i * 1.9), .082 + .008 * Math.cos(i * 1.4), 1.02);
  }
  for (let i = 0; i < 8; i++) {
    const a = TAU * i / 8 + .45;
    around(a, i % 2 ? 'paleGold' : 'mane', .235, .072, 1.13);
  }
}
// 颈脊鬃毛：从额后沿颈脊一路层叠披到肩背
{
  const A = new THREE.Vector3(0, .606, .795).normalize();
  const T = new THREE.Vector3(0, .795, -.606).normalize();
  const yDir = T.clone().multiplyScalar(.22).addScaledVector(A, -.975).normalize();
  const zDir = T.clone().multiplyScalar(.9).addScaledVector(A, -.43).normalize();
  for (let i = 0; i < 10; i++) {
    const t = .1 + i * .09;
    const z = .56 + .46 * t, cy = 1.20 + .35 * t, r = .33 - .09 * t;
    const side = (i % 2 ? 1 : -1) * .04;
    const P = new THREE.Vector3(side, cy + T.y * r * .98 + T.y * .02, z + T.z * r * .98 + T.z * .01);
    const len = .4 - .11 * t;
    add('Neck', i % 3 === 2 ? 'paleGold' : 'mane', orient(tuft(len, .105, .55, { sides: 10, segs: 12, flatten: .88 }), {
      pos: P.toArray(), y: yDir.toArray(), z: zDir.toArray(),
    }));
  }
}
// 胸前垂鬃
for (const [x, y, z, len, rad, mat] of [
  [0, .985, .80, .34, .11, 'mane'],
  [-.17, 1.0, .765, .31, .10, 'mane'],
  [.17, 1.0, .765, .31, .10, 'mane'],
]) add('Body', mat, xform(tuft(len, rad, .5, { sides: 10, segs: 10, flatten: .84 }), { pos: [x, y, z], rot: [2.58, 0, x * 2.2] }));
// 红金颈圈
add('Neck', 'deep', xform(torus(.305, .052, 40, 10), { pos: [0, 1.35, .76], rot: [.98, 0, 0] }));
add('Neck', 'gold', merge(
  xform(torus(.322, .018, 40, 8), { pos: [0, 1.360, .775], rot: [.98, 0, 0] }),
  xform(torus(.322, .018, 40, 8), { pos: [0, 1.340, .745], rot: [.98, 0, 0] }),
));
// 大铜铃（挂在 Neck 下的摆动节点）
{
  const bx = 0, top = 1.098, bz = .94;
  add('BellSwing', 'gold', tube([[bx, top, bz], [bx, top - .045, bz + .01]], [.022, .022], { sides: 8, segments: 6 }));
  add('BellSwing', 'gold', xform(sphere(.098, 22, 16), { pos: [bx, top - .135, bz + .01], scale: [1, 1.04, .96] }));
  add('BellSwing', 'gold', xform(torus(.078, .016, 24, 6), { pos: [bx, top - .228, bz + .01], rot: [Math.PI / 2, 0, 0] }));
  add('BellSwing', 'dark', xform(ellipsoid(.022, .016, .014, 12, 8), { pos: [bx, top - .165, bz + .101] }));
  add('BellSwing', 'paleGold', xform(sphere(.028, 12, 8), { pos: [bx, top - .255, bz + .01] }));
  add('BellSwing', 'deep', tube([[bx, top - .27, bz + .01], [bx, top - .33, bz + .012], [bx, top - .43, bz + .02]], [.018, .028, .007], { sides: 8, segments: 8 }));
}

// ---------- 9. 头部 ----------
const HP = [0, 1.56, 1.05]; // 头部参考中心（世界坐标）
const headPoint = (x, y, z) => [HP[0] + x, HP[1] + y, HP[2] + z];
add('Head', 'body', merge(
  xform(ellipsoid(.255, .245, .275, 28, 20), { pos: headPoint(0, .03, .02) }),
  xform(ellipsoid(.205, .125, .17, 24, 16), { pos: headPoint(0, .155, .10) }),
  xform(ellipsoid(.16, .15, .16, 24, 16), { pos: headPoint(0, -.075, .16) }),
));
// 口鼻
add('Head', 'muzzle', xform(ellipsoid(.17, .135, .185, 26, 18), { pos: headPoint(0, -.10, .27) }));
add('Head', 'dark', merge(
  xform(ellipsoid(.038, .028, .018, 14, 10), { pos: headPoint(-.075, -.085, .437), rot: [-.25, 0, .28] }),
  xform(ellipsoid(.038, .028, .018, 14, 10), { pos: headPoint(.075, -.085, .437), rot: [-.25, 0, -.28] }),
  xform(tube([headPoint(-.055, -.205, .385), headPoint(0, -.225, .405), headPoint(.055, -.205, .385)], [.014, .016, .014], { sides: 8, segments: 12 })),
));
// 金鼻环
add('Head', 'gold', xform(torus(.062, .015, 28, 8), { pos: headPoint(0, -.155, .435), rot: [Math.PI / 2 - .12, 0, 0] }));
// 眼睛与眉间金焰
for (const s of [1, -1]) {
  add('Head', 'eye', xform(ellipsoid(.048, .05, .042, 18, 14), { pos: headPoint(s * .172, .085, .276) }));
  add('Head', 'cream', xform(sphere(.012, 8, 6), { pos: headPoint(s * .187, .102, .312) }));
  add('Head', 'paleGold', xform(sphere(.023, 12, 8), { pos: headPoint(s * .135, .155, .305) }));
  add('Head', 'gold', tube([
    headPoint(s * .105, .185, .295), headPoint(s * .17, .245, .24),
    headPoint(s * .225, .26, .15), headPoint(s * .245, .225, .05),
  ], [.026, .028, .022, .008], { sides: 9, segments: 20 }));
  // 耳廓
  add('Head', 'body', xform(ellipsoid(.135, .065, .075, 18, 12), { pos: headPoint(s * .275, .12, -.02), rot: [-.25, s * .42, s * .58] }));
  add('Head', 'muzzle', xform(ellipsoid(.085, .036, .048, 16, 10), { pos: headPoint(s * .282, .125, .005), rot: [-.25, s * .42, s * .58] }));
}
// 金角：大弧度向上扬起
for (const s of [1, -1]) {
  add('Head', 'gold', tube([
    headPoint(s * .105, .185, .015), headPoint(s * .22, .25, .025), headPoint(s * .34, .30, .065),
    headPoint(s * .445, .375, .125), headPoint(s * .505, .475, .185), headPoint(s * .505, .565, .235),
    headPoint(s * .475, .635, .265),
  ], [.078, .072, .062, .052, .04, .026, .008], { sides: 16, segments: 40 }));
  add('Head', 'paleGold', xform(sphere(.085, 18, 12), { pos: headPoint(s * .10, .18, .015), scale: [1, .9, 1] }));
  add('Head', 'gold', xform(torus(.079, .018, 26, 8), { pos: headPoint(s * .205, .242, .025), rot: [.2, 0, -s * 1.01] }));
  add('Head', 'gold', xform(torus(.068, .016, 26, 8), { pos: headPoint(s * .30, .283, .048), rot: [.2, 0, -s * 1.18] }));
  // 角根红金飘带
  const ribbonPts = [
    headPoint(s * .235, .265, .02), headPoint(s * .33, .235, -.08), headPoint(s * .41, .17, -.2),
    headPoint(s * .445, .085, -.31), headPoint(s * .43, .005, -.4), headPoint(s * .46, -.075, -.46),
  ];
  add('Head', 'deep', ribbon(ribbonPts, .085, [1, 0, 0]));
  add('Head', 'gold', ribbon(ribbonPts.map(([x, y, z]) => [x, y + .01, z]), .018, [1, 0, 0]));
}
// 额饰：金焰托宝石
add('Head', 'gold', xform(disc(.074), { pos: headPoint(0, .19, .33), rot: [0, 0, 0] }));
add('Head', 'paleGold', xform(torus(.075, .018, 26, 8), { pos: headPoint(0, .19, .335), rot: [0, 0, 0] }));
add('Head', 'gem', xform(sphere(.036, 16, 12), { pos: headPoint(0, .19, .355) }));
add('Head', 'gold', merge(
  xform(tuft(.16, .036, .35, { sides: 8, segs: 10 }), { pos: headPoint(0, .215, .33), rot: [.1, 0, 0] }),
  xform(tuft(.15, .034, .4, { sides: 8, segs: 10 }), { pos: headPoint(-.055, .205, .32), rot: [.12, 0, .62] }),
  xform(tuft(.15, .034, .4, { sides: 8, segs: 10 }), { pos: headPoint(.055, .205, .32), rot: [.12, 0, -.62] }),
));
// 额顶卷鬃
{
  const poll = [
    { pos: headPoint(0, .225, -.04), y: [0, .34, -.94], z: [0, .94, .34], len: .22, rad: .07, mat: 'cream' },
    { pos: headPoint(-.08, .21, -.03), y: [-.22, .3, -.93], z: [-.06, .95, .3], len: .19, rad: .06, mat: 'paleGold' },
    { pos: headPoint(.08, .21, -.03), y: [.22, .3, -.93], z: [.06, .95, .3], len: .19, rad: .06, mat: 'paleGold' },
    { pos: headPoint(0, .12, -.19), y: [0, .05, -1], z: [0, 1, .05], len: .24, rad: .07, mat: 'cream' },
  ];
  for (const p of poll) add('Head', p.mat, orient(tuft(p.len, p.rad, .5, { sides: 9, segs: 10, flatten: .78 }), {
    pos: p.pos, y: p.y, z: p.z,
  }));
}

// ---------- 10. 四肢 ----------
function buildLeg(names, s, back, pivotX, pivotZ) {
  const upper = names.upper, knee = names.knee;
  const hipY = back ? .98 : 1.0;
  const kneeY = hipY - (back ? .40 : .41);
  const kneeZ = back ? pivotZ + .02 : pivotZ;
  const bx = s * pivotX;
  // 大腿：上粗下收，后腿带一点飞节弧度
  const upperPts = back ? [
    [bx, hipY + .02, pivotZ - .015], [bx + s * .005, hipY - .16, pivotZ - .03],
    [bx + s * .005, hipY - .29, pivotZ - .005], [bx, kneeY, kneeZ],
  ] : [
    [bx, hipY + .02, pivotZ], [bx + s * .006, hipY - .15, pivotZ + .025],
    [bx + s * .004, hipY - .29, pivotZ + .012], [bx, kneeY, kneeZ],
  ];
  add(upper, 'body', tube(upperPts, back ? [.205, .185, .145, .118] : [.185, .165, .13, .12], { sides: 20, segments: 18 }));
  add(upper, 'gold', xform(torus(.168, .022, 28, 8), {
    pos: [bx, hipY - .12, back ? pivotZ - .03 : pivotZ + .012], rot: [back ? .12 : -.08, 0, 0], scale: [1, .9, .88],
  }));
  // 膝部金环与向上卷起的金焰护膝
  add(knee, 'gold', xform(torus(.122, .026, 26, 8), { pos: [bx, kneeY - .005, kneeZ], scale: [1, 1, .9] }));
  add(knee, 'paleGold', orient(tuft(.18, .062, .65, { sides: 10, segs: 12, flatten: .55 }), {
    pos: [bx + s * .02, kneeY + .01, kneeZ + .085],
    y: [s * .08, .82, .56], z: [s * .05, .58, -.81],
  }));
  // 小腿：向蹄腕收细，后腿保留飞节弯曲
  const ankleZ = back ? pivotZ : pivotZ + .012;
  const lowerPts = back ? [
    [bx, kneeY - .005, kneeZ], [bx + s * .003, kneeY - .13, kneeZ + .045],
    [bx, kneeY - .25, kneeZ + .055], [bx, kneeY - .325, kneeZ + .03],
  ] : [
    [bx, kneeY - .005, kneeZ], [bx, kneeY - .11, kneeZ + .012],
    [bx, kneeY - .22, kneeZ + .008], [bx, kneeY - .325, ankleZ],
  ];
  add(knee, 'body', tube(lowerPts, back ? [.12, .105, .088, .082] : [.118, .098, .082, .082], { sides: 18, segments: 14 }));
  // 蹄腕白绒：六簇向外下垂的绒毛
  const fluffY = kneeY - .255, fluffZ = back ? kneeZ + .02 : ankleZ;
  for (let k = 0; k < 6; k++) {
    const a = TAU * k / 6 + .28;
    const ox = Math.cos(a), oz = Math.sin(a);
    add(knee, 'mane', orient(tuft(.145, .05, .35, { sides: 8, segs: 8 }), {
      pos: [bx + ox * .055, fluffY + .035, fluffZ + oz * .05],
      y: [ox * .42, -.86, oz * .42], z: [ox * .25, -.25, oz * .25],
    }));
  }
  // 鎏金蹄箍与厚实的深金蹄
  const bottom = -kneeY + .008;
  const hoofTop = bottom + .155;
  add(knee, 'gold', xform(lathe([
    [.082, hoofTop + .105], [.104, hoofTop + .09], [.115, hoofTop + .04], [.112, hoofTop - .005],
  ], 24), { pos: [bx, kneeY, ankleZ] }));
  add(knee, 'hoof', xform(lathe([
    [.002, bottom], [.112, bottom + .012], [.14, bottom + .055], [.142, bottom + .095],
    [.126, hoofTop + .005], [.11, hoofTop + .025], [.105, hoofTop + .04],
  ], 24), { pos: [bx, kneeY, ankleZ] }));
  add(knee, 'paleGold', xform(ellipsoid(.07, .05, .022, 16, 10), {
    pos: [bx, kneeY + bottom + .064, ankleZ + .125], rot: [-.22, 0, 0],
  }));
  add(knee, 'gold', xform(torus(.113, .014, 24, 8), { pos: [bx, kneeY + hoofTop + .014, ankleZ], scale: [1, 1, 1.02] }));
}
buildLeg({ upper: 'LegFL', knee: 'KneeFL' }, -1, false, .30, .53);
buildLeg({ upper: 'LegFR', knee: 'KneeFR' }, 1, false, .30, .53);
buildLeg({ upper: 'LegBL', knee: 'KneeBL' }, -1, true, .31, -.60);
buildLeg({ upper: 'LegBR', knee: 'KneeBR' }, 1, true, .31, -.60);

// ---------- 11. 尾巴 ----------
add('TailBase', 'body', tube([
  [0, 1.22, -.965], [0, 1.14, -1.09], [0, 1.035, -1.22], [0, .975, -1.30],
], [.09, .082, .072, .062], { sides: 16, segments: 14 }));
add('TailMid', 'body', tube([
  [0, .975, -1.30], [0, .91, -1.41], [0, .84, -1.50], [0, .805, -1.545],
], [.062, .055, .046, .04], { sides: 14, segments: 12 }));
add('TailMid', 'gold', xform(torus(.064, .018, 22, 8), { pos: [0, .955, -1.33], rot: [-2.15, 0, 0] }));
{
  const tx = 0, ty = .805, tz = -1.545;
  add('TailTip', 'gold', xform(torus(.06, .017, 24, 8), { pos: [tx, ty - .005, tz - .01], rot: [-2.15, 0, 0] }));
  add('TailTip', 'paleGold', xform(sphere(.036, 12, 8), { pos: [tx, ty - .03, tz - .025] }));
  const plume = [
    { pos: [tx, ty - .02, tz - .01], y: [0, -.4, -.92], z: [0, -.92, .4], len: .4, rad: .125, mat: 'mane' },
    { pos: [tx - .065, ty, tz - .02], y: [-.34, -.44, -.83], z: [-.18, -.88, .44], len: .32, rad: .105, mat: 'mane' },
    { pos: [tx + .065, ty, tz - .02], y: [.34, -.44, -.83], z: [.18, -.88, .44], len: .32, rad: .105, mat: 'mane' },
    { pos: [tx - .03, ty + .06, tz - .03], y: [-.15, .06, -.99], z: [-.08, .99, .06], len: .28, rad: .095, mat: 'paleGold' },
    { pos: [tx + .03, ty + .06, tz - .03], y: [.15, .06, -.99], z: [.08, .99, .06], len: .26, rad: .09, mat: 'mane' },
  ];
  for (const p of plume) add('TailTip', p.mat, orient(tuft(p.len, p.rad, .55, { sides: 10, segs: 12, flatten: .82 }), {
    pos: p.pos, y: p.y, z: p.z,
  }));
  add('TailTip', 'deep', xform(ribbon([
    [tx - .025, ty - .02, tz - .04], [tx - .08, ty - .14, tz - .13], [tx - .12, ty - .28, tz - .17], [tx - .14, ty - .42, tz - .22],
  ], .075, [1, 0, 0])));
  add('TailTip', 'gold', ribbon([
    [tx + .025, ty - .02, tz - .04], [tx + .08, ty - .14, tz - .13], [tx + .12, ty - .28, tz - .17], [tx + .14, ty - .42, tz - .22],
  ], .075, [1, 0, 0]));
}

// ---------- 12. 写出 mesh 节点 ----------
function toAccessor(type, array) {
  return doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
}
function toPrimitive(matKey, geoms) {
  const merged = merge(...geoms);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', toAccessor('VEC3', new Float32Array(merged.pos)))
    .setAttribute('NORMAL', toAccessor('VEC3', new Float32Array(merged.norm)))
    .setAttribute('TEXCOORD_0', toAccessor('VEC2', new Float32Array(merged.uv)))
    .setIndices(toAccessor('SCALAR', new Uint32Array(merged.idx)))
    .setMaterial(mats[matKey]);
  return prim;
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
  const entries = parts.get(def.name);
  if (!entries) { ensureNode(def.name); continue; }
  const node = ensureNode(def.name);
  const mesh = doc.createMesh(`NewYearMount_${def.name}`);
  for (const [matKey, geoms] of entries) mesh.addPrimitive(toPrimitive(matKey, geoms));
  node.setMesh(mesh);
}

// ---------- 13. 动作：Idle / Walk / Gallop ----------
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
    if (path === 'rotation') {
      const qq = q(v[0] || 0, v[1] || 0, v[2] || 0);
      values.set(qq, i * 4);
    } else values.set(v, i * comps);
  }
  const sampler = doc.createAnimationSampler()
    .setInput(toAccessor('SCALAR', times))
    .setOutput(toAccessor(path === 'rotation' ? 'VEC4' : 'VEC3', values))
    .setInterpolation('LINEAR');
  anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodeMap.get(nodeName)).setTargetPath(path).setSampler(sampler));
}
function buildAnimation(name, duration, frames, add) {
  const anim = doc.createAnimation(name);
  add((nodeName, rx, ry, rz) => track(anim, nodeName, 'rotation', duration, frames, t => [rx(t), ry ? ry(t) : 0, rz ? rz(t) : 0]));
  return anim;
}
const S = (freq = 1, phase = 0) => t => Math.sin(TAU * freq * t + phase);

buildAnimation('Idle', 3.2, 40, (rot) => {
  rot('Neck', t => .025 + .032 * Math.sin(TAU * t), () => 0, t => .028 * Math.sin(TAU * t + .6));
  rot('Head', t => -.04 * Math.sin(TAU * t + .4), t => .025 * Math.sin(TAU * t + .8), t => -.02 * Math.sin(TAU * t + .6));
  rot('TailBase', t => .04 * Math.sin(TAU * t + .4), () => 0, t => .17 * Math.sin(TAU * t));
  rot('TailMid', t => .05 * Math.sin(TAU * t + 1.1), () => 0, t => .22 * Math.sin(TAU * t - .55));
  rot('TailTip', t => .06 * Math.sin(TAU * t + 1.7), () => 0, t => .28 * Math.sin(TAU * t - 1.05));
  rot('LanternL', t => .05 * Math.sin(TAU * t + .7), () => 0, t => .075 * Math.sin(TAU * t));
  rot('LanternR', t => .05 * Math.sin(TAU * t + 1.4), () => 0, t => -.075 * Math.sin(TAU * t + .15));
  rot('BellSwing', t => .055 * Math.sin(TAU * t + .35), () => 0, t => .07 * Math.sin(TAU * t + .9));
});

function quadrupedAnimation(name, duration, frames, cfg) {
  buildAnimation(name, duration, frames, (rot) => {
    const w = TAU * cfg.freq;
    const swing = t => cfg.swing * Math.sin(w * t + cfg.frontPhase);
    rot('LegFL', swing);
    rot('LegFR', t => cfg.swing * Math.sin(w * t + cfg.frontPhase + cfg.sideOffset));
    rot('LegBL', t => cfg.swing * Math.sin(w * t + cfg.backPhase));
    rot('LegBR', t => cfg.swing * Math.sin(w * t + cfg.backPhase + cfg.sideOffset));
    const kneeFront = phase => t => cfg.kneeBase + cfg.kneeAmp * Math.max(0, Math.sin(w * t + phase));
    const kneeBack = phase => t => cfg.kneeBase + cfg.kneeAmp * Math.max(0, Math.sin(w * t + phase + .55));
    rot('KneeFL', kneeFront(cfg.frontPhase + Math.PI * .55));
    rot('KneeFR', kneeFront(cfg.frontPhase + cfg.sideOffset + Math.PI * .55));
    rot('KneeBL', kneeBack(cfg.backPhase));
    rot('KneeBR', kneeBack(cfg.backPhase + cfg.sideOffset));
    rot('Neck', t => cfg.neckBase + cfg.neckNod * Math.sin(w * t + cfg.frontPhase + 1.1), () => 0,
      t => cfg.sway * Math.sin(w * t));
    rot('Head', t => -cfg.neckNod * .8 * Math.sin(w * t + cfg.frontPhase + 1.1), () => 0,
      t => -cfg.sway * .6 * Math.sin(w * t + .3));
    rot('TailBase', t => cfg.tailLift + cfg.tailNod * Math.sin(w * 2 * t + .4), () => 0,
      t => cfg.tailSway * Math.sin(w * t));
    rot('TailMid', t => cfg.tailLift * .55 + cfg.tailNod * .8 * Math.sin(w * 2 * t), () => 0,
      t => cfg.tailSway * 1.3 * Math.sin(w * t - .5));
    rot('TailTip', t => cfg.tailNod * .6 * Math.sin(w * 2 * t + .5), () => 0,
      t => cfg.tailSway * 1.6 * Math.sin(w * t - .9));
    rot('LanternL', t => cfg.lanternSwing * .7 * Math.sin(w * t + .9), () => 0,
      t => (cfg.lanternSwing + .02) * Math.sin(w * t + .25));
    rot('LanternR', t => cfg.lanternSwing * .7 * Math.sin(w * t + 1.7), () => 0,
      t => -(cfg.lanternSwing + .02) * Math.sin(w * t + .4));
    rot('BellSwing', t => cfg.bellSwing * Math.sin(w * t + 1.2), () => 0,
      t => cfg.bellSwing * .45 * Math.sin(w * t + .6));
  });
}
quadrupedAnimation('Walk', 1.05, 30, {
  freq: 1, swing: .32, frontPhase: 0, backPhase: Math.PI, sideOffset: Math.PI,
  kneeBase: .12, kneeAmp: .42, neckBase: .03, neckNod: .022, sway: .02,
  tailLift: -.08, tailNod: .06, tailSway: .13, lanternSwing: .075, bellSwing: .09,
});
quadrupedAnimation('Gallop', .64, 24, {
  freq: 1, swing: .55, frontPhase: .35, backPhase: .35 + Math.PI, sideOffset: .1,
  kneeBase: .28, kneeAmp: .62, neckBase: -.03, neckNod: .075, sway: .03,
  tailLift: -.24, tailNod: .13, tailSway: .17, lanternSwing: .17, bellSwing: .21,
});

const stat = await (async () => {
  await io.write(output, doc);
  return fs.statSync(output);
})();
let triangles = 0;
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) triangles += (prim.getIndices()?.getCount() ?? 0) / 3;
console.log(JSON.stringify({ output, bytes: stat.size, nodes: root.listNodes().length, meshes: root.listMeshes().length, triangles }));