import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { disposeSkeletons, equipmentBindings } from '../src/skinnedEquipment';

function fixture() {
  const target = new THREE.Group(), source = new THREE.Group();
  const names = ['root', 'spine_01', 'upperarm_l', 'lowerarm_l', 'hand_l'];
  const bones = names.map(name => { const bone = new THREE.Bone(); bone.name = name; target.add(bone); return bone; });
  function part(name: string) {
    const group = new THREE.Group(); group.name = name; source.add(group);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0], 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
    const mesh = new THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material>(geometry, new THREE.MeshStandardMaterial());
    const sourceBones = names.map(name => { const bone = new THREE.Bone(); bone.name = `${name}_3`; return bone; });
    mesh.bind(new THREE.Skeleton(sourceBones));
    group.add(mesh);
    return mesh;
  }
  const chest = part('Outfit_chest'), shoulders = part('Outfit_shoulders');
  return { target, source, bones, chest, shoulders };
}

describe('蒙皮装备完整性', () => {
  it('胸甲和肩甲所有子网格都映射到当前人物骨骼，保留原骨骼数字', () => {
    const { target, source, bones, chest, shoulders } = fixture();
    expect(equipmentBindings(target, source, ['Outfit_chest', 'Outfit_shoulders']))
      .toEqual([{ original: chest, bones }, { original: shoulders, bones }]);
    expect(chest.skeleton.bones[1].name).toBe('spine_01_3');
    expect(target.children).toHaveLength(bones.length);
  });

  it.each(['missing-part', 'empty-part', 'missing-bone', 'not-bone', 'missing-weights', 'wrong-material', 'static-mesh'])(
    '第二个部件不完整时整件装备拒绝绑定：%s', reason => {
      const { target, source, shoulders } = fixture();
      const wrapper = source.getObjectByName('Outfit_shoulders')!;
      if (reason === 'missing-part') wrapper.removeFromParent();
      if (reason === 'empty-part') wrapper.clear();
      if (reason === 'missing-bone') shoulders.skeleton.bones.at(-1)!.name = 'missing_3';
      if (reason === 'not-bone') {
        target.getObjectByName('hand_l')!.removeFromParent();
        const invalid = new THREE.Object3D(); invalid.name = 'hand_l'; target.add(invalid);
      }
      if (reason === 'missing-weights') shoulders.geometry.deleteAttribute('skinWeight');
      if (reason === 'wrong-material') shoulders.material = new THREE.MeshBasicMaterial();
      if (reason === 'static-mesh') { wrapper.clear(); wrapper.add(new THREE.Mesh()); }
      expect(equipmentBindings(target, source, ['Outfit_chest', 'Outfit_shoulders'])).toBeNull();
      expect(target.children.some(child => child instanceof THREE.Mesh)).toBe(false);
    },
  );

  it('移除实例只释放自己的骨骼纹理，同一骨架只释放一次', () => {
    const { source, chest, shoulders } = fixture();
    shoulders.skeleton = chest.skeleton;
    chest.skeleton.computeBoneTexture();
    const texture = chest.skeleton.boneTexture!;
    const textureDispose = vi.spyOn(texture, 'dispose');
    const skeletonDispose = vi.spyOn(chest.skeleton, 'dispose');
    const geometryDispose = vi.spyOn(chest.geometry, 'dispose');
    const materialDispose = vi.spyOn(chest.material as THREE.Material, 'dispose');
    disposeSkeletons(source);
    expect(skeletonDispose).toHaveBeenCalledTimes(1);
    expect(textureDispose).toHaveBeenCalledTimes(1);
    expect(chest.skeleton.boneTexture).toBeNull();
    expect(geometryDispose).not.toHaveBeenCalled();
    expect(materialDispose).not.toHaveBeenCalled();
  });
});
