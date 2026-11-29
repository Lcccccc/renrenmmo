import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { createDaylightReflection, WorldReflections } from '../src/daylight';

it('同种装备共享地图反射，预览和素材原件有独立的生命周期', () => {
  const world = new WorldReflections(), preview = createDaylightReflection();
  expect(world.texture).not.toBe(preview);
  expect(world.texture.image.data).toBe(preview.image.data);
  const pixels = world.texture.image.data!;
  expect(pixels.some(value => THREE.DataUtils.fromHalfFloat(value) > 4)).toBe(true);
  const source = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const held = source.clone(), ground = source.clone();
  world.lightItem(held);
  world.lightItem(held);
  world.lightItem(ground);
  expect(ground.material).toBe(held.material);
  expect(held.material.envMap).toBe(world.texture);
  expect(source.material.envMap).toBeNull();
  const release = vi.fn(), previewRelease = vi.fn();
  held.material.addEventListener('dispose', release);
  preview.addEventListener('dispose', previewRelease);
  world.dispose();
  expect(release).toHaveBeenCalledOnce();
  expect(previewRelease).not.toHaveBeenCalled();
  preview.dispose();
  source.geometry.dispose();
  source.material.dispose();
});
