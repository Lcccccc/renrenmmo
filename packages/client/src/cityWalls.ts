import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAPITAL_CITY, type CapitalGate, type CapitalTower, type GameMap } from '@mmo/shared';
import { WorldLabel } from './worldLabels';

type MaterialKey =
  | 'stone' | 'stoneLight' | 'stoneDark' | 'trim'
  | 'wood' | 'red' | 'door' | 'roof' | 'roofTrim'
  | 'gold' | 'plaster' | 'glow' | 'slit' | 'crimson';

const PALETTE: Record<MaterialKey, THREE.MeshStandardMaterialParameters> = {
  stone: { color: 0x938d7e, roughness: .94 },
  stoneLight: { color: 0xb3ab97, roughness: .93 },
  stoneDark: { color: 0x6f6c63, roughness: .96 },
  trim: { color: 0xa79d86, roughness: .92 },
  wood: { color: 0x5e3d2b, roughness: .9 },
  red: { color: 0x8f2f27, roughness: .86 },
  door: { color: 0x4a2a1d, roughness: .9 },
  roof: { color: 0x76392c, roughness: .88, flatShading: true },
  roofTrim: { color: 0x54291f, roughness: .9, flatShading: true },
  gold: { color: 0xcaa35a, roughness: .6, metalness: .18 },
  plaster: { color: 0xd1bf9d, roughness: .95 },
  glow: { color: 0xffbd62, emissive: 0xff8d2e, emissiveIntensity: 1.35, roughness: .7 },
  slit: { color: 0x28241f, roughness: 1 },
  crimson: { color: 0x9d2d2b, roughness: .9 },
};

const SQRT2 = Math.SQRT2;

/**
 * 归桥城的整圈城墙、角楼、四座门楼、石灯和店铺招牌。
 * 碰撞仍来自 shared/map 的 wall 障碍；这里只负责把同一套布局建成真正立起来的城防模型。
 */
export class CityWalls {
  readonly group = new THREE.Group();
  private readonly parts = new Map<MaterialKey, THREE.BufferGeometry[]>();
  private readonly materials = new Map<MaterialKey, THREE.MeshStandardMaterial>();
  private readonly labels: WorldLabel[] = [];
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];

  constructor(map: GameMap) {
    this.group.name = 'return-bridge-city';
    this.buildWalls();
    this.buildTowers();
    for (const gate of CAPITAL_CITY.gates) this.buildGate(gate);
    this.buildLanterns();
    this.buildFirstFlame();
    this.buildShopSigns(map);
    this.flush();
  }

  private material(key: MaterialKey): THREE.MeshStandardMaterial {
    let material = this.materials.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial(PALETTE[key]);
      this.materials.set(key, material);
    }
    return material;
  }

  private queue(key: MaterialKey, geometry: THREE.BufferGeometry): void {
    const list = this.parts.get(key);
    if (list) list.push(geometry);
    else this.parts.set(key, [geometry]);
  }

  private box(key: MaterialKey, width: number, height: number, depth: number,
    x: number, y: number, z: number, yaw = 0): void {
    if (width <= 0 || height <= 0 || depth <= 0) return;
    const geometry = new THREE.BoxGeometry(width, height, depth);
    if (yaw) geometry.rotateY(yaw);
    geometry.translate(x, y, z);
    this.queue(key, geometry);
  }

  private cylinder(key: MaterialKey, top: number, bottom: number, height: number,
    x: number, y: number, z: number, segments = 8): void {
    const geometry = new THREE.CylinderGeometry(top, bottom, height, segments);
    geometry.translate(x, y, z);
    this.queue(key, geometry);
  }

  private roof(key: MaterialKey, width: number, depth: number, height: number,
    x: number, baseY: number, z: number): void {
    const geometry = new THREE.ConeGeometry(1, 1, 4, 1);
    geometry.rotateY(Math.PI / 4);
    geometry.scale(width / SQRT2, height, depth / SQRT2);
    geometry.translate(x, baseY + height / 2, z);
    this.queue(key, geometry);
  }

  private flush(): void {
    for (const [key, geometries] of this.parts) {
      const merged = mergeGeometries(geometries, false);
      for (const geometry of geometries) geometry.dispose();
      if (!merged) continue;
      this.ownedGeometries.push(merged);
      const mesh = new THREE.Mesh(merged, this.material(key));
      mesh.name = `city-${key}`;
      mesh.castShadow = key !== 'glow' && key !== 'slit';
      mesh.receiveShadow = key !== 'glow';
      this.group.add(mesh);
    }
    this.parts.clear();
  }

  private buildWalls(): void {
    const { center } = CAPITAL_CITY;
    for (const segment of CAPITAL_CITY.wallSegments) {
      const horizontal = segment.w >= segment.d;
      const length = horizontal ? segment.w : segment.d;
      const cx = segment.x + segment.w / 2;
      const cz = segment.z + segment.d / 2;
      const outer = horizontal ? (cz < center.z ? -1 : 1) : (cx < center.x ? -1 : 1);
      const inner = -outer;
      const at = (u: number, across: number): [number, number] => horizontal ? [cx + u, cz + across] : [cx + across, cz + u];
      const size = (along: number, tall: number, across: number): [number, number, number] =>
        horizontal ? [along, tall, across] : [across, tall, along];

      let [w, h, d] = size(length, .85, 2.5);
      this.box('stoneDark', w, h, d, cx, .425, cz);
      [w, h, d] = size(length, 4.3, 2.02);
      this.box('stone', w, h, d, cx, 2.95, cz);
      [w, h, d] = size(length, .26, 2.32);
      this.box('trim', w, h, d, cx, 3.08, cz);
      [w, h, d] = size(length, .2, 2.3);
      this.box('trim', w, h, d, cx, 5.12, cz);
      [w, h, d] = size(length, .18, 1.86);
      this.box('stoneLight', w, h, d, cx, 5.3, cz);

      // 外侧雉堞与内侧低矮女墙，从城外和城内都能看出这是有厚度的城墙。
      const [pw, ph, pd] = size(length, .52, .26);
      const [px, pz] = at(0, inner * .82);
      this.box('stoneLight', pw, ph, pd, px, 5.64, pz);

      const count = Math.max(2, Math.floor(length / 1.42));
      const pitch = length / count;
      for (let i = 0; i < count; i++) {
        const u = -length / 2 + (i + .5) * pitch;
        const [cbW, cbH, cbD] = size(.78, 1.04, .42);
        const [bx, bz] = at(u, outer * .8);
        this.box(i % 2 ? 'stoneLight' : 'trim', cbW, cbH, cbD, bx, 5.25 + cbH / 2, bz);
      }

      const ribs = Math.floor(length / 7.2);
      for (let i = 1; i <= ribs; i++) {
        const u = -length / 2 + (i * length) / (ribs + 1);
        const [rw, rh, rd] = size(.72, 4.2, .34);
        const [rx, rz] = at(u, outer * 1.06);
        this.box('stoneDark', rw, rh, rd, rx, 2.9, rz);
      }
    }
  }

  private buildTowers(): void {
    for (const tower of CAPITAL_CITY.towers) this.buildTower(tower);
  }

  private buildTower(tower: CapitalTower): void {
    const cx = tower.x + tower.w / 2;
    const cz = tower.z + tower.d / 2;
    const w = tower.w;
    const d = tower.d;
    const top = tower.corner ? 7.35 : 7.05;

    this.box('stoneDark', w + .45, .86, d + .45, cx, .43, cz);
    this.box('stone', w - .48, top - .62, d - .48, cx, (.66 + top) / 2, cz);
    this.box('trim', w + .06, .26, d + .06, cx, top - .18, cz);
    this.box('stoneLight', w - .22, .2, d - .22, cx, top + .12, cz);

    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      this.box('stoneDark', .62, top - .55, .62, cx + sx * (w / 2 - .48), (.45 + top) / 2, cz + sz * (d / 2 - .48));
    }

    // 四面垛口。
    const alongX = Math.max(2, Math.floor((w - .7) / 1.28));
    const alongZ = Math.max(2, Math.floor((d - .7) / 1.28));
    for (let i = 0; i < alongX; i++) {
      const x = cx - (w - 1.05) / 2 + (i * (w - 1.05)) / (alongX - 1);
      for (const side of [-1, 1]) {
        this.box(i % 2 ? 'stoneLight' : 'trim', .7, 1.04, .4, x, top + .22 + .52, cz + side * (d / 2 - .36));
      }
    }
    for (let i = 0; i < alongZ; i++) {
      const z = cz - (d - 1.05) / 2 + (i * (d - 1.05)) / (alongZ - 1);
      for (const side of [-1, 1]) {
        this.box(i % 2 ? 'trim' : 'stoneLight', .4, 1.04, .7, cx + side * (w / 2 - .36), top + .22 + .52, z);
      }
    }

    // 箭孔，深色窄槽让塔身不再是光板。
    const slitY = top * .56;
    for (const side of [-1, 1]) {
      this.box('slit', .18, 1.28, .08, cx, slitY, cz + side * (d / 2 - .3));
      this.box('slit', .08, 1.28, .18, cx + side * (w / 2 - .3), slitY, cz);
    }

    if (tower.corner) {
      // 转角楼：垛口上竖石杆与两面城旗。
      this.cylinder('stoneDark', .11, .14, 2.05, cx, top + 1.68, cz, 6);
      this.box('crimson', 1.42, .84, .07, cx + .62, top + 2.2, cz);
      this.box('gold', 1.5, .08, .11, cx + .62, top + 2.66, cz);
      this.box('gold', .22, .22, .14, cx, top + 2.85, cz);
    } else {
      // 门侧塔：垛口上再加一层四坡小顶，让四座城门从远处就有高低起伏。
      this.box('roofTrim', w + .42, .18, d + .42, cx, top + 1.3, cz);
      this.roof('roof', w + .72, d + .72, 1.48, cx, top + 1.39, cz);
      this.cylinder('gold', 0, .16, .5, cx, top + 3.05, cz, 6);
    }
  }

  private buildGate(gate: CapitalGate): void {
    const cx = gate.x + gate.w / 2;
    const cz = gate.z + gate.d / 2;
    const spansX = gate.side === 'north' || gate.side === 'south';
    const outerSign = gate.side === 'north' || gate.side === 'west' ? -1 : 1;
    const innerSign = -outerSign;
    const pos = (u: number, across: number): [number, number] => spansX ? [cx + u, cz + across] : [cx + across, cz + u];
    const dims = (along: number, tall: number, across: number): [number, number, number] =>
      spansX ? [along, tall, across] : [across, tall, along];

    let [w, h, d] = dims(11.3, .96, 2.72);
    this.box('trim', w, h, d, cx, 5.46, cz);
    [w, h, d] = dims(10.95, .2, 2.36);
    this.box('stoneDark', w, h, d, cx, 4.92, cz);
    [w, h, d] = dims(10.7, .24, 2.24);
    this.box('wood', w, h, d, cx, 6.05, cz);

    // 门楼上层：白墙木柱的小殿，四面都留出通透的柱廊。
    [w, h, d] = dims(8.1, .24, 2.5);
    this.box('wood', w, h, d, cx, 6.28, cz);
    [w, h, d] = dims(6.4, 1.78, 1.2);
    this.box('plaster', w, h, d, cx, 7.3, cz);
    for (const u of [-3.15, -1.08, 1.08, 3.15]) {
      for (const side of [-1, 1]) {
        const [px, pz] = pos(u, side * 1.03);
        this.cylinder('red', .12, .15, 1.86, px, 7.33, pz, 8);
      }
    }
    for (const u of [-3.15, 3.15]) {
      for (const side of [-1, 1]) {
        const [px, pz] = pos(u, side * 1.03);
        this.box('gold', .32, .13, .32, px, 6.36, pz);
      }
    }
    // 正面与背面的木格窗，在柱廊后面露出深色格子。
    for (const side of [-1, 1]) {
      for (const u of [-2.05, -1.02, 0, 1.02, 2.05]) {
        const [px, pz] = pos(u, side * .63);
        const [ww, wh, wd] = dims(.52, .82, .06);
        this.box(Math.abs(u) < .1 ? 'gold' : 'door', ww, wh, wd, px, 7.42, pz);
      }
    }
    [w, h, d] = dims(7.45, .24, 2.38);
    this.box('red', w, h, d, cx, 8.25, cz);
    [w, h, d] = dims(9.75, .2, 4.32);
    this.box('roofTrim', w, h, d, cx, 8.4, cz);
    this.roof('roof', 10.15, 4.72, 1.86, cx, 8.48, cz);
    this.cylinder('gold', 0, .18, .62, cx, 10.57, cz, 8);
    this.cylinder('gold', .08, .08, .32, cx, 10.35, cz, 6);

    // 门洞保持通透，不设挡在通道里的门扇；用内壁铁箍和门内锦旗交代城门身份。
    for (const side of [-1, 1]) {
      const [bx, bz] = pos(side * 5.08, innerSign * .9);
      const [bw, bh, bd] = dims(.34, 3.62, .55);
      this.box('stoneDark', bw, bh, bd, bx, 1.9, bz);
    }

    // 门内两侧悬挂的锦旗；玩家从城内看向城门就能看见。
    for (const u of [-2.55, 2.55]) {
      const [bx, bz] = pos(u, innerSign * 1.36);
      const [bw, bh, bd] = dims(.72, 1.72, .08);
      this.box('crimson', bw, bh, bd, bx, 7.15, bz);
      const [gw, gh, gd] = dims(.8, .1, .13);
      this.box('gold', gw, gh, gd, bx, 8.0, bz);
      const [tw, th, td] = dims(.8, .1, .13);
      this.box('gold', tw, th, td, bx, 6.3, bz);
    }

    // 门外左右各一座石灯，门槛和路面齐平，不破坏通行。
    for (const u of [-6.6, 6.6]) {
      const [lx, lz] = pos(u, outerSign * 1.56);
      this.cylinder('stoneDark', .42, .5, .26, lx, .13, lz, 8);
      this.box('stone', .32, 1.34, .32, lx, .92, lz);
      this.box('stoneLight', .62, .14, .62, lx, 1.64, lz);
      this.box('glow', .34, .3, .34, lx, 1.85, lz);
      this.roof('roofTrim', .82, .82, .38, lx, 2.02, lz);
    }

    this.addLabel(gate.name, cx, 10.85, cz, 'landmark-sign city-gate-label');
  }

  private buildFirstFlame(): void {
    const { x, z, w, d } = CAPITAL_CITY.firstFlame;
    const cx = x + w / 2;
    const cz = z + d / 2;
    // 八角石台与铜火盆：余烬之夜后城中重燃的第一堆火，也在出生点北侧留下明确地标。
    this.cylinder('stoneDark', 1.42, 1.54, .22, cx, .11, cz, 8);
    this.cylinder('stone', 1.16, 1.28, .3, cx, .37, cz, 8);
    this.cylinder('trim', .96, 1.06, .17, cx, .6, cz, 8);
    this.cylinder('stoneDark', .8, .58, .42, cx, .89, cz, 8);
    this.cylinder('gold', .86, .82, .12, cx, 1.16, cz, 8);
    this.cylinder('glow', .62, .55, .15, cx, 1.28, cz, 10);
    for (const [size, y, height] of [[.46, 1.56, .62], [.3, 1.92, .66], [.16, 2.28, .52]] as const)
      this.cylinder('glow', 0, size, height, cx, y, cz, 7);
    for (let i = 0; i < 4; i++) {
      const angle = i * Math.PI / 2 + Math.PI / 4;
      const px = cx + Math.cos(angle) * 1.2;
      const pz = cz + Math.sin(angle) * 1.2;
      this.box('gold', .18, .3, .18, px, .78, pz);
      this.cylinder('stoneLight', .12, .16, .38, px, .32, pz, 6);
    }
    this.addLabel('初火台', cx, 3.15, cz, 'landmark-sign city-shop-label');
  }

  private buildLanterns(): void {
    for (const point of CAPITAL_CITY.lanterns) {
      const x = Math.floor(point.x) + .5;
      const z = Math.floor(point.z) + .5;
      this.box('stoneDark', .74, .2, .74, x, .1, z);
      this.box('stone', .3, 1.28, .3, x, .84, z);
      this.box('stoneLight', .68, .13, .68, x, 1.52, z);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        this.box('door', .08, .5, .08, x + sx * .23, 1.82, z + sz * .23);
      }
      this.box('glow', .42, .4, .42, x, 1.82, z);
      this.roof('roof', .84, .84, .4, x, 2.07, z);
      this.cylinder('gold', 0, .08, .24, x, 2.58, z, 6);
    }
  }

  private buildShopSigns(map: GameMap): void {
    const names = CAPITAL_CITY.shopNames as Record<string, string>;
    for (const house of map.obstacles) {
      if (house.kind !== 'house') continue;
      const name = names[house.houseId];
      if (!name) continue;
      this.addLabel(name, house.x + house.w / 2, house.h + 1.48, house.z + house.d / 2,
        'landmark-sign signpost-label city-shop-label');
    }
  }

  private addLabel(text: string, x: number, y: number, z: number, className: string): void {
    const element = document.createElement('span');
    element.className = className;
    element.textContent = text;
    const label = new WorldLabel(element);
    label.position.set(x, y, z);
    this.group.add(label);
    this.labels.push(label);
  }

  dispose(): void {
    for (const label of this.labels) {
      label.removeFromParent();
      label.element.remove();
    }
    this.labels.length = 0;
    for (const geometry of this.ownedGeometries) geometry.dispose();
    this.ownedGeometries.length = 0;
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
    this.group.removeFromParent();
  }
}