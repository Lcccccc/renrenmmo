import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SKIN_TONES } from '@mmo/shared';
import type { AvatarModel, Faction, SkinTone } from '@mmo/shared';

export interface CrowdMember { id: number; distance2: number; detailed: boolean; pinned: boolean }

/** 稍微偏好已穿戴完整模型的邻居，排在名额边缘的两个人走动时不会不断重建骨骼。 */
export function detailedCrowd(members: CrowdMember[], low: boolean): Set<number> {
  const nearest = members.filter(m => m.pinned || m.distance2 <= (low ? 24 : 36) ** 2);
  const score = (m: CrowdMember) => m.distance2 * (m.detailed ? .8 : 1);
  nearest.sort((a, b) => Number(b.pinned) - Number(a.pinned) || score(a) - score(b) || a.id - b.id);
  return new Set(nearest.slice(0, low ? 12 : 24).map(m => m.id));
}

const figures = new Map<string, THREE.BufferGeometry>();
let cloth: THREE.MeshStandardMaterial | undefined;

/** 远景用一份带顶点色的人形网格画整套衣饰，几何体与材质按阵营复用。 */
export function crowdFigure(faction: Faction | undefined, model: AvatarModel, skinTone: SkinTone = 'skin-1'): THREE.Mesh {
  const key = `${faction}-${model}-${skinTone}`;
  let geometry = figures.get(key);
  if (!geometry) {
    const pieces: THREE.BufferGeometry[] = [];
    const coat = faction === 'tidebound' ? 0x30758b : 0x954b39;
    const trim = faction === 'tidebound' ? 0xadd1c6 : 0xd0ac67;
    const width = model === 'male' ? 1 : .88;
    const skin = new THREE.Color(0xc79878).multiply(new THREE.Color(SKIN_TONES[skinTone].tint)).getHex();
    const part = (g: THREE.BufferGeometry, color: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, tilt = 0) => {
      g.scale(sx, sy, sz).rotateZ(tilt).translate(x, y, z);
      const rgb = new THREE.Color(color);
      const colors = new Float32Array(g.getAttribute('position').count * 3);
      for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      pieces.push(g);
    };
    const round = () => new THREE.SphereGeometry(1, 8, 6);
    part(round(), coat, 0, 1.07, 0, .28 * width, .41, .16);
    part(new THREE.CylinderGeometry(.72, 1, 1, 8), coat, 0, .79, -.015, .27, .28, .17);
    part(new THREE.CylinderGeometry(1, 1, 1, 8), 0x503829, 0, .91, 0, .24 * width, .075, .16);
    part(round(), skin, 0, 1.55, .015, .155, .2, .14);
    part(round(), 0x493b33, 0, 1.66, -.018, .158, .115, .145);
    for (const side of [-1, 1]) {
      part(round(), trim, side * .239 * width, 1.31, 0, .135, .116, .16);
      part(round(), coat, side * .296 * width, 1.07, .012, .089, .245, .09, side * .1);
      part(round(), skin, side * .315 * width, .84, .025, .074, .09, .072);
      part(round(), 0x3d4346, side * .12, .49, 0, .105, .29, .12);
      part(round(), 0x43372f, side * .12, .17, .028, .105, .17, .15);
    }
    geometry = mergeGeometries(pieces)!;
    for (const piece of pieces) piece.dispose();
    figures.set(key, geometry);
  }
  cloth ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .83 });
  return new THREE.Mesh(geometry, cloth);
}
