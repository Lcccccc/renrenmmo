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

describe('人物与装备资源加载', () => {
  it('装备失败不影响基础身体、头像和预览，装备可独立重试', async () => {
    const { CharacterAssets } = await import('../src/entities');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let unavailable = true;
    const loader = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async file => {
      if (file.includes('outfits-v2') && unavailable) throw new Error('测试离线');
      return gltf();
    });
    const assets = new CharacterAssets(), appearance = defaultAppearance('female', 'teen');
    const body = await assets.load(appearance);
    expect(body?.model.height).toBeGreaterThan(0);
    expect(loader.mock.calls.some(([file]) => file.includes('outfits-v2'))).toBe(false);
    expect(await assets.loadEquipment('plate_chest_1', 'female')).toBeNull();
    expect(assets.cached(appearance)).toEqual(body);
    unavailable = false;
    expect(await assets.loadEquipment('plate_chest_1', 'female')).not.toBeNull();
    expect((await assets.load(appearance))?.model).toBe(body?.model);
    expect(assets.cached(appearance)).toEqual(body);
    expect(loader.mock.calls.filter(([file]) => file.includes('outfits-v2'))).toHaveLength(2);
    expect(loader.mock.calls.filter(([file]) => file.includes('characters-v2'))).toHaveLength(1);
  });

  it('出生、预览和 NPC 复用同一身体缓存，加载身体本身不请求服装包', async () => {
    const { CharacterAssets } = await import('../src/entities');
    const loader = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async () => gltf());
    const assets = new CharacterAssets(), appearance = defaultAppearance('male');
    const npc = await assets.load(appearance, true);
    const loaded = await Promise.all(Array.from({ length: 5 }, () => assets.load(appearance)));
    expect(loaded[0]?.model).toBe(npc?.model);
    expect(loaded.every(outfit => outfit?.model === loaded[0]?.model && outfit?.hair === loaded[0]?.hair)).toBe(true);
    expect(loader.mock.calls.filter(([file]) => file.includes('characters-v2'))).toHaveLength(1);
    expect(loader.mock.calls.filter(([file]) => file.includes('/hair/'))).toHaveLength(1);
    expect(loader.mock.calls.some(([file]) => file.includes('outfits'))).toBe(false);
  });

  it('NPC 农夫服按造型独立缓存，并发共用请求，失败后可重试', async () => {
    const { CharacterAssets } = await import('../src/entities');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let unavailable = true;
    const loader = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async file => {
      if (file.endsWith('/male_peasant.glb') && unavailable) throw new Error('测试离线');
      return gltf();
    });
    const assets = new CharacterAssets();
    expect(await assets.loadNpcOutfit('male')).toBeNull();
    expect(assets.cachedNpcOutfit('male')).toBeNull();
    unavailable = false;
    const [a, b] = await Promise.all([assets.loadNpcOutfit('male'), assets.loadNpcOutfit('male')]);
    expect(a?.model).toBe(b?.model);
    expect(a?.parts).toEqual(['Outfit_chest', 'Outfit_hands', 'Outfit_legs', 'Outfit_feet']);
    expect(assets.cachedNpcOutfit('male')).toEqual(a);
    expect(assets.cachedNpcOutfit('female')).toBeNull();
    expect((await assets.loadNpcOutfit('female'))?.model).not.toBe(a?.model);
    expect(loader.mock.calls).toHaveLength(3);
  });

  it('七个装备位共用一份防具源，失败会重试，体型不会混入装备缓存', async () => {
    const { loadModelSource } = await import('../src/modelSources');
    const loader = new GLTFLoader();
    const load = vi.spyOn(loader, 'loadAsync').mockRejectedValueOnce(new Error('测试离线'))
      .mockImplementation(async () => gltf());
    const file = 'armor-v1/female_MR7.glb';
    await expect(loadModelSource(loader,file)).rejects.toThrow('测试离线');
    const pieces = await Promise.all(Array.from({length:7}, () => loadModelSource(loader,file)));
    expect(new Set(pieces).size).toBe(1);
    expect(load).toHaveBeenCalledTimes(2);
    await loadModelSource(loader,'armor-v1/male_MR7.glb');
    const body = 'armor-v1/human_female_regular_fit.glb';
    await loadModelSource(loader,body);
    await loadModelSource(loader,body);
    expect(load).toHaveBeenCalledTimes(5);
  });

  it('换过整批防具后按套释放，衣服、预览和掉落的最后一个引用离场前保留共用资源', async () => {
    const { loadModelSource } = await import('../src/modelSources');
    const { retainArmor } = await import('../src/armorCache');
    const { CharacterAssets } = await import('../src/entities');
    const loader = new GLTFLoader();
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async () => gltf());
    const file = 'armor-v1/male_MR7.glb';
    const assets = new CharacterAssets();
    const outfit = await assets.loadEquipment('mil_archer_7_feet','male');
    const first = await loadModelSource(loader,file);
    expect(outfit?.model.scene).toBe(first.scene);
    const mesh = first.scene.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
    mesh.material.map = new THREE.Texture();
    mesh.material.roughnessMap = mesh.material.metalnessMap = new THREE.Texture();
    mesh.material.envMap = new THREE.Texture();
    const releaseFinish = vi.spyOn(mesh.material.roughnessMap,'dispose');
    const releaseLight = vi.spyOn(mesh.material.envMap,'dispose');
    const releaseMap = vi.spyOn(mesh.material.map,'dispose');
    const releaseMesh = vi.spyOn(mesh.geometry,'dispose');
    const wearer = retainArmor(first.scene)!, second = retainArmor(first.scene)!, drop = retainArmor(file)!;
    wearer();
    wearer();
    const browse = async (sex: string) => {
      for (const role of ['W','M']) for (let tier = 1; tier <= 6; tier++)
        await loadModelSource(loader, 'armor-v1/' + sex + '_C' + role + tier + '.glb');
      await new Promise(resolve => setTimeout(resolve, 5));
    };
    await browse('male');
    expect(await loadModelSource(loader,file)).toBe(first);
    second();
    expect(releaseMap).not.toHaveBeenCalled();
    expect(releaseFinish).not.toHaveBeenCalled();
    expect(releaseMesh).not.toHaveBeenCalled();
    drop();
    await browse('female');
    expect(releaseMesh).toHaveBeenCalledTimes(1);
    expect(releaseMap).toHaveBeenCalledTimes(1);
    expect(releaseFinish).toHaveBeenCalledTimes(1);
    expect(releaseLight).not.toHaveBeenCalled();
    expect(assets.cachedEquipment('mil_archer_7_feet','male')).toBeNull();
    const fresh = await assets.loadEquipment('mil_archer_7_feet','male');
    expect(fresh?.model.scene).not.toBe(first.scene);
    expect(fresh?.model.scene).toBe((await loadModelSource(loader,file)).scene);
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
