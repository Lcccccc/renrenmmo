import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { defaultAppearance } from '@mmo/shared';

beforeEach(() => vi.resetModules());
afterEach(() => vi.restoreAllMocks());

function gltf(): GLTF {
  const scene = new THREE.Group();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial()));
  return { scene, animations: [] } as unknown as GLTF;
}

describe('人物和基础衣物资源加载', () => {
  it('衣物失败后仍可同步取得身体供头像和预览使用，下一次加载可恢复', async () => {
    const { CharacterAssets } = await import('../src/entities');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let unavailable = true;
    const loader = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async file => {
      if (file.includes('outfits-v2') && unavailable) throw new Error('测试离线');
      return gltf();
    });
    const assets = new CharacterAssets(), appearance = defaultAppearance('female', 'teen');
    const fallback = await assets.load(appearance, false, true);
    expect(fallback?.base).toBeNull();
    expect(fallback?.model.height).toBeGreaterThan(0);
    expect(assets.cached(appearance, false, true)).toEqual(fallback);
    unavailable = false;
    const recovered = await assets.load(appearance, false, true);
    expect(recovered?.base).not.toBeNull();
    expect(recovered?.model).toBe(fallback?.model);
    expect(assets.cached(appearance, false, true)).toEqual(recovered);
    expect(loader.mock.calls.filter(([file]) => file.includes('outfits-v2'))).toHaveLength(2);
    expect(loader.mock.calls.filter(([file]) => file.includes('characters-v2'))).toHaveLength(1);
  });

  it('同体型并发请求复用资源；NPC 不加载基础衣物，玩家加载结果仍包含四部位的源包', async () => {
    const { CharacterAssets } = await import('../src/entities');
    const loader = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async () => gltf());
    const assets = new CharacterAssets(), appearance = defaultAppearance('male');
    await assets.load(appearance);
    expect(loader.mock.calls.some(([file]) => file.includes('outfits-v2'))).toBe(false);
    const loaded = await Promise.all(Array.from({ length: 5 }, () => assets.load(appearance, false, true)));
    expect(loader.mock.calls.filter(([file]) => file.includes('outfits-v2'))).toHaveLength(1);
    expect(loaded[0]?.base).not.toBeNull();
    expect(loaded.every(outfit => outfit?.base === loaded[0]?.base)).toBe(true);
  });

  it('穿戴和掉落同时请求同一套装时共用解析结果，其他模型仍由原有缓存管理', async () => {
    const { loadModelSource } = await import('../src/modelSources');
    const load = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async () => gltf());
    const wornLoader = new GLTFLoader(), dropLoader = new GLTFLoader();
    const [worn, drop] = await Promise.all([
      loadModelSource(wornLoader, 'outfits-v2/male_knight.glb'),
      loadModelSource(dropLoader, 'outfits-v2/male_knight.glb'),
    ]);
    expect(drop).toBe(worn);
    expect(load).toHaveBeenCalledTimes(1);
    await loadModelSource(dropLoader, 'item_sword.glb');
    expect(load).toHaveBeenCalledTimes(2);
  });
});
