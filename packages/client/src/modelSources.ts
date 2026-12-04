import type { GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import catalog from './outfitCatalog.json';

const outfitLoads = new Map<string, Promise<GLTF>>();

/** 服装源包由穿戴、预览和掉落共用；调用者只克隆实例，不能染色或释放源材质。 */
export function loadModelSource(loader: GLTFLoader, file: string): Promise<GLTF> {
  const url = `${import.meta.env.BASE_URL}models/${file}`;
  if (!file.startsWith(`${catalog.directory}/`)) return loader.loadAsync(url);
  const existing = outfitLoads.get(file);
  if (existing) return existing;
  const loading = loader.loadAsync(url).catch((error: unknown) => {
    // 拒绝的请求不能阻止下一次换装或进场重试。
    outfitLoads.delete(file);
    throw error;
  });
  outfitLoads.set(file, loading);
  return loading;
}
