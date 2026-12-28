import type { Material, Mesh, MeshStandardMaterial, Object3D, Texture } from 'three';

// 一套含七个可独立装卸的部件。角色、试衣窗和掉落物共享贴图，最后一件卸下才可淘汰。
interface Suit {
  file: string;
  scene: Object3D;
  users: number;
  cleanup: Array<() => void>;
}
const sources = new Map<string, Suit>();
const byScene = new WeakMap<Object3D, Suit>();
const idle = new Set<Suit>();
const warmLimit = 8;

function rest(entry: Suit): void {
  idle.add(entry);
  if (idle.size <= warmLimit) return;
  const oldest = idle.values().next().value!;
  idle.delete(oldest);
  sources.delete(oldest.file);
  byScene.delete(oldest.scene);
  for (const cleanup of oldest.cleanup) cleanup();
  // 释放整套原件的 GPU 副本。只收集这套 GLB 自带的贴图，不释放场景的光照和反射。
  const maps = new Set<Texture>();
  const materials = new Set<Material>();
  oldest.scene.traverse(child => {
    const mesh = child as Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      materials.add(mat);
      const { map, roughnessMap, metalnessMap, aoMap, normalMap } = mat as MeshStandardMaterial;
      // 共用的 ORM 与独立的颜色、法线贴图都按对象去重。
      for (const texture of [map, roughnessMap, metalnessMap, aoMap, normalMap]) if (texture) maps.add(texture);
    }
  });
  for (const material of materials) material.dispose();
  for (const map of maps) map.dispose();
}

export function rememberArmor(file: string, scene: Object3D, forget: () => void): void {
  const entry: Suit = { file, scene, users: 0, cleanup:[forget] };
  sources.set(file,entry);
  byScene.set(scene,entry);
  // 本轮所有并发请求的使用者都可先完成装配，避免同时加载大量角色时逐出待挂载的模型。
  setTimeout(() => { if (entry.users === 0 && sources.get(file) === entry) rest(entry); }, 0);
}

export function onArmorEviction<T extends object>(file: string, owner: T, remove: (current: T) => void): void {
  const entry = sources.get(file);
  if (!entry) return;
  const ref = new WeakRef(owner);
  entry.cleanup.push(() => {
    const actual = ref.deref();
    if (actual) remove(actual);
  });
}

export function retainArmor(source: Object3D | string): (() => void) | undefined {
  const entry = typeof source === 'string' ? sources.get(source) : byScene.get(source);
  if (!entry) return;
  idle.delete(entry);
  entry.users++;
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    if (--entry.users === 0) rest(entry);
  };
}
