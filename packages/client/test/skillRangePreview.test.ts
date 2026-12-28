import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MAGE, PIERCING_HALF_WIDTH, PIERCING_RANGE, VOLLEY_HALF_ANGLE, VOLLEY_RANGE } from '@mmo/shared';
import { SkillRangePreview, skillRangePreview } from '../src/skillRangePreview';

function setup() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const loader = { load: (_url: string, ready?: (texture: THREE.Texture<HTMLImageElement>) => void) => {
    const texture = new THREE.Texture<HTMLImageElement>();
    ready?.(texture);
    return texture;
  } };
  return { scene, camera, preview: new SkillRangePreview(scene, loader) };
}

function bounds(scene: THREE.Scene, name: string) {
  const mesh = scene.children.find(child => child.name === name) as THREE.Mesh | undefined;
  if (!mesh) throw new Error(`missing ${name}`);
  const attribute = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const xs: number[] = [], zs: number[] = [];
  for (let i = 0; i < 4; i++) { xs.push(attribute.getX(i)); zs.push(attribute.getZ(i)); }
  return { visible: mesh.visible, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

describe('技能范围预显示', () => {
  it('只给有明确范围形态的技能返回与服务端一致的范围', () => {
    expect(skillRangePreview('volleyShot')).toEqual({ kind: 'cone', radius: VOLLEY_RANGE, halfAngle: VOLLEY_HALF_ANGLE, color: 0x7df5b0 });
    expect(skillRangePreview('piercingShot')).toEqual({ kind: 'line', length: PIERCING_RANGE, halfWidth: PIERCING_HALF_WIDTH, color: 0x7bffd0 });
    expect(skillRangePreview('arrowRain')).toMatchObject({ kind: 'circle', radius: 4, centered: 'target' });
    expect(skillRangePreview('arcaneBurst')).toMatchObject({ kind: 'circle', radius: MAGE.burstRadius, centered: 'target' });
    expect(skillRangePreview('starfall')).toMatchObject({ kind: 'circle', radius: 5, centered: 'target' });
    expect(skillRangePreview('whirlwind')).toMatchObject({ kind: 'circle', radius: 3, centered: 'self' });
    expect(skillRangePreview('warTaunt')).toMatchObject({ kind: 'circle', radius: 6, centered: 'self' });
    expect(skillRangePreview('bastion')).toMatchObject({ kind: 'circle', radius: 8, centered: 'self' });
    for (const skill of ['fireBolt', 'dodge', 'jump', 'battleShout', 'charge'] as const)
      expect(skillRangePreview(skill)).toBeNull();
  });

  it('扇形贴图按朝向铺在真实射程上，目标圆形只画在选中目标脚下', () => {
    const { scene, camera, preview } = setup();
    preview.setPreview('volleyShot', { x: 10, z: 10 }, { x: 1, z: 0 }, null);
    preview.update(100, camera);
    expect(preview.stats).toEqual({ quads: 1, drawCalls: 1 });
    const cone = bounds(scene, '战技光效_range_cone');
    expect(cone.visible).toBe(true);
    expect(cone.minX).toBeCloseTo(2);
    expect(cone.maxX).toBeCloseTo(18);
    expect(cone.minZ).toBeCloseTo(2);
    expect(cone.maxZ).toBeCloseTo(18);

    preview.setPreview('starfall', { x: 10, z: 10 }, { x: 0, z: 1 }, null);
    preview.update(120, camera);
    expect(preview.stats.quads).toBe(0);
    expect(bounds(scene, '战技光效_range_circle').visible).toBe(false);

    preview.setPreview('starfall', { x: 10, z: 10 }, { x: 0, z: 1 }, { x: 16, z: 12 });
    preview.update(0, camera);
    expect(preview.stats).toEqual({ quads: 1, drawCalls: 1 });
    const circle = bounds(scene, '战技光效_range_circle');
    expect(circle.visible).toBe(true);
    expect(circle.minX).toBeCloseTo(11);
    expect(circle.maxX).toBeCloseTo(21);
    expect(circle.minZ).toBeCloseTo(7);
    expect(circle.maxZ).toBeCloseTo(17);
    preview.dispose();
  });

  it('实际释放时短暂闪烁真实方向，到时自动隐藏而不留下残留贴图', () => {
    const { scene, camera, preview } = setup();
    preview.flash('piercingShot', { x: 5, z: 5 }, { x: 0, z: -1 }, null, 1000);
    preview.update(1100, camera);
    expect(preview.stats).toEqual({ quads: 1, drawCalls: 1 });
    const line = bounds(scene, '战技光效_range_line');
    expect(line.visible).toBe(true);
    expect(line.minX).toBeCloseTo(5 - PIERCING_HALF_WIDTH);
    expect(line.maxX).toBeCloseTo(5 + PIERCING_HALF_WIDTH);
    expect(line.maxZ).toBeCloseTo(5);
    expect(line.minZ).toBeCloseTo(5 - PIERCING_RANGE);
    preview.update(1800, camera);
    expect(preview.stats.quads).toBe(0);
    expect(bounds(scene, '战技光效_range_line').visible).toBe(false);
    preview.clear();
    preview.dispose();
  });
});