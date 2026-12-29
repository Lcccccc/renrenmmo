import { describe, expect, it, vi } from 'vitest';
import { BufferGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import { rememberArmor, retainArmor } from '../src/armorCache';

describe('大师版多贴图换装', () => {
  it('卸下最后一个部件后淘汰整套，颜色、法线和共享 ORM 各释放一次', () => {
    vi.useFakeTimers();
    try {
      const scene = new Group();
      const map = new Texture(), normalMap = new Texture(), orm = new Texture();
      const albedo = vi.spyOn(map,'dispose'), normal = vi.spyOn(normalMap,'dispose'), unit = vi.spyOn(orm,'dispose');
      const material = new MeshStandardMaterial({ map, normalMap, roughnessMap:orm, metalnessMap:orm, aoMap:orm });
      for (let j = 0; j < 7; j++) scene.add(new Mesh(new BufferGeometry(),material));
      rememberArmor('worn',scene,()=>{});
      const takeoff = retainArmor(scene)!;
      const releaseAll = () => {
        const g = new Group(); const f = String(g.id);
        rememberArmor(f,g,()=>{});
        const done = retainArmor(f)!;
        done();
      };
      for (let k = 0; k < 10; k++) releaseAll();
      expect(normal).not.toHaveBeenCalled();
      takeoff();
      for (let k = 0; k < 10; k++) releaseAll();
      vi.runAllTimers();
      expect(normal).toHaveBeenCalledTimes(1);
      expect(albedo).toHaveBeenCalledTimes(1);
      expect(unit).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
