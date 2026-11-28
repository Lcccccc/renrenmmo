import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { rockMesh } from '../src/rockMeshes';
import type { RockShape } from '../src/rockMeshes';

const shapes: RockShape[] = ['rock', 'slab', 'pebble'];

describe('岩石网格', () => {
  it.each(shapes)('%s 的近远轮廓保持在相同的占地范围内', (shape) => {
    const near = rockMesh(shape, false);
    const far = rockMesh(shape, true);
    for (const mesh of [near, far]) {
      mesh.computeBoundingBox();
      const bounds = mesh.boundingBox!;
      expect(bounds.min.y).toBe(-0.5);
      expect([bounds.min.x, bounds.min.z].every((edge) => edge >= -0.5)).toBe(true);
      expect([bounds.max.x, bounds.max.y, bounds.max.z].every((edge) => edge <= 0.5)).toBe(true);
      expect(mesh.getAttribute('color').count).toBe(mesh.getAttribute('position').count);
      const unit = new THREE.Vector3();
      const normals = mesh.getAttribute('normal');
      for (let i = 0; i < normals.count; i++) {
        expect(unit.fromBufferAttribute(normals, i).length()).toBeCloseTo(1);
      }
    }
    expect(far.boundingBox!.min.distanceTo(near.boundingBox!.min)).toBeLessThan(0.04);
    expect(far.boundingBox!.max.distanceTo(near.boundingBox!.max)).toBeLessThan(0.04);
    const triangleCount = (mesh: THREE.BufferGeometry) => (mesh.index?.count ?? mesh.getAttribute('position').count) / 3;
    expect(triangleCount(far)).toBeLessThan(triangleCount(near));
    near.dispose();
    far.dispose();
  });
});
