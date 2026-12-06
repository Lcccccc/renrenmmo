import { Group, Object3D, Points, ShaderMaterial, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ITEMS, ITEM_IDS } from '@mmo/shared';
import { weaponEnchantment } from '../src/enchantments';
import { WeaponEnchantEffect } from '../src/weaponEnchantEffect';

describe('武器附魔', () => {
  it('旧武器按品质自动获得对应外观，四种传奇武器各有自己的配色', () => {
    for (const id of ITEM_IDS) {
      const def = ITEMS[id];
      expect(!!weaponEnchantment(id)).toBe(!!def.weapon && (def.quality === 'rare' || def.quality === 'legendary'));
    }
    const weapons = ['dragon_blade', 'dragon_axe', 'dragon_hammer', 'dragon_pistol'] as const;
    expect(new Set(weapons.map(id => weaponEnchantment(id)!.color)).size).toBe(4);
  });

  it('手铳光效沿枪口轴线，换装移除光效并释放材质，低画质可减少光点', () => {
    const item = new Group(), muzzle = new Object3D();
    muzzle.name = 'Muzzle'; muzzle.position.set(.02,.16,.52); item.add(muzzle);
    const effect = new WeaponEnchantEffect(item, { inner: new Vector3(), tip: new Vector3(0,1,0) },
      'pistol', weaponEnchantment('dragon_pistol')!, true);
    const points = item.getObjectByName('WeaponEnchantment') as Points;
    expect(points.localToWorld(new Vector3(0,1,0)).distanceTo(muzzle.position)).toBeLessThan(1e-6);
    const material = points.material as ShaderMaterial, dispose = vi.spyOn(material, 'dispose');
    effect.setReduced(true);
    expect(material.uniforms.reduced.value).toBe(1);
    effect.strike(); expect(material.uniforms.surge.value).toBe(1);
    effect.update(.4); expect(material.uniforms.surge.value).toBe(0);
    effect.dispose(); expect(dispose).toHaveBeenCalledOnce();
    expect(item.getObjectByName('WeaponEnchantment')).toBeUndefined();
  });
});
