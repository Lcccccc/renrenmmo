import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HitSparks, WeaponTrail } from '../src/meleeEffects';

describe('武器轨迹', () => {
  it('按实际刃口采样，角色转动后旧刃尖仍留在原处，换武器会清掉旧采样', () => {
    const scene = new THREE.Scene(), owner = new THREE.Group(), socket = new THREE.Group();
    scene.add(owner);
    owner.position.set(19, 0, 37);
    owner.rotation.y = 0.6;
    owner.add(socket);
    socket.position.set(-0.2, 0.9, 0.4);
    const edge = { inner: new THREE.Vector3(-0.21, 0.54, 0), tip: new THREE.Vector3(-0.32, 0.98, 0) };
    const trail = new WeaponTrail();
    trail.start(owner, 'axe');
    const mesh = scene.getObjectByName('挥砍轨迹') as THREE.Mesh;
    trail.update(0.03, socket, edge);
    const oldTip = socket.localToWorld(edge.tip.clone());
    expect(mesh.visible).toBe(false);
    owner.position.x += 0.15;
    owner.rotation.y += 0.3;
    socket.rotation.z = -0.8;
    trail.update(0.04, socket, edge);
    expect(mesh.visible).toBe(true);
    const position = mesh.geometry.getAttribute('position'), color = mesh.geometry.getAttribute('color');
    const worldPoint = (index: number) => mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(position, index));
    expect(worldPoint(0).distanceTo(socket.localToWorld(edge.inner.clone()))).toBeLessThan(1e-6);
    expect(worldPoint(2).distanceTo(socket.localToWorld(edge.tip.clone()))).toBeLessThan(1e-6);
    expect(worldPoint(5).distanceTo(oldTip)).toBeLessThan(1e-6);
    expect(color.getW(5)).toBeLessThan(color.getW(2));
    trail.start(owner, 'blade');
    trail.update(0.03, socket, edge);
    expect(mesh.visible).toBe(false);
    trail.update(0.03, socket, edge);
    expect(mesh.visible).toBe(true);
    trail.update(0.17, null);
    expect(mesh.visible).toBe(false);
    trail.dispose();
    expect(mesh.parent).toBeNull();
  });

  it('一次出招只留有限时间的轨迹，高低刷新率下都能消退', () => {
    for (const fps of [10, 60, 144]) {
      const scene = new THREE.Scene(), socket = new THREE.Group();
      scene.add(socket);
      const trail = new WeaponTrail();
      trail.start(socket, 'blade');
      const mesh = scene.getObjectByName('挥砍轨迹') as THREE.Mesh;
      const edge = { inner: new THREE.Vector3(0, 0.26, 0), tip: new THREE.Vector3(0, 1, 0) };
      let appeared = false;
      for (let i = 0; i < fps; i++) {
        socket.rotation.z -= 1 / fps;
        trail.update(1 / fps, socket, edge);
        if (mesh.visible) {
          appeared = true;
          expect(mesh.geometry.drawRange.count).toBeLessThanOrEqual(mesh.geometry.index!.count);
        }
      }
      expect(appeared).toBe(true);
      expect(mesh.visible).toBe(false);
      trail.dispose();
    }
  });
});

describe('命中碎光', () => {
  it.each([5, 10, 60])('正常近战在 %s 帧/秒下仍只在接触时反馈一次', fps => {
    const scene = new THREE.Scene(), target = new THREE.Group();
    scene.add(target);
    let now = 0;
    const sparks = new HitSparks(scene, () => now), onImpact = vi.fn();
    sparks.hit({ target, height: 2, swing: true, onImpact });
    const dt = Math.min(.1, 1 / fps);
    for (let frame = 1; frame <= Math.ceil(.17 / dt); frame++) {
      now = frame * 1000 / fps;
      sparks.update(dt);
      expect(onImpact).toHaveBeenCalledTimes(frame * dt < .17 ? 0 : 1);
    }
    expect(scene.getObjectByName('命中碎光')?.visible).toBe(true);
    now += 1000; sparks.update(.1);
    expect(onImpact).toHaveBeenCalledOnce();
    sparks.dispose();
  });

  it.each([false, true])('后台恢复后不因截断帧时长而补播过期命中（延迟接触：%s）', swing => {
    const scene = new THREE.Scene(), target = new THREE.Group();
    scene.add(target);
    let now = 1000;
    const sparks = new HitSparks(scene, () => now), onImpact = vi.fn();
    sparks.hit({ target, height: 2, swing, onImpact });
    now += 6000;
    sparks.update(.1); sparks.update(.1);
    expect(onImpact).not.toHaveBeenCalled();
    expect(scene.getObjectByName('命中碎光')).toBeUndefined();
    sparks.hit({ target, height: 2, swing, onImpact });
    now += 200; sparks.update(.1); sparks.update(.1);
    expect(onImpact).toHaveBeenCalledOnce();
    expect(scene.getObjectByName('命中碎光')?.visible).toBe(true);
    sparks.dispose();
  });

  it('接触前目标已离开场景时立即取消，重新挂回也不会补播', () => {
    const scene = new THREE.Scene(), target = new THREE.Group();
    scene.add(target);
    const sparks = new HitSparks(scene), onImpact = vi.fn();
    sparks.hit({ target, height: 2, swing: true, onImpact });
    target.removeFromParent(); sparks.update(.01);
    scene.add(target); sparks.update(.2);
    expect(onImpact).not.toHaveBeenCalled();
    sparks.dispose();
  });

  it('武器接触时跟到受击者的新位置，之后独立消散，目标提前离开视野会取消', () => {
    const scene = new THREE.Scene(), target = new THREE.Group();
    scene.add(target);
    const sparks = new HitSparks(scene);
    const onImpact = vi.fn();
    sparks.hit({ target, height: 2, from: new THREE.Vector3(2, 0, 0), kind: 'blade', swing: true, onImpact });
    sparks.update(0.1);
    expect(onImpact).not.toHaveBeenCalled();
    expect(scene.getObjectByName('命中碎光')).toBeUndefined();
    target.position.x = 5;
    sparks.update(0.1);
    expect(onImpact).toHaveBeenCalledOnce();
    const mesh = scene.getObjectByName('命中碎光') as THREE.Mesh;
    expect(mesh.visible).toBe(true);
    expect(mesh.position.x).toBeCloseTo(5.26);
    expect(mesh.position.y).toBeCloseTo(1.16);
    target.position.x++;
    sparks.update(0.09);
    expect(mesh.position.x).toBeCloseTo(5.26);
    sparks.update(0.2);
    expect(mesh.visible).toBe(false);
    sparks.hit({ target, height: 2, kind: 'blade', swing: true, onImpact });
    target.removeFromParent();
    sparks.update(0.18);
    expect(mesh.visible).toBe(false);
    expect(onImpact).toHaveBeenCalledOnce();
    sparks.dispose();
    expect(mesh.parent).toBeNull();
  });

  it('多人同时出招时复用最早的碎光，徒手立即反馈且范围小于重锤', () => {
    const scene = new THREE.Scene(), target = new THREE.Group();
    scene.add(target);
    const sparks = new HitSparks(scene);
    const onImpact = vi.fn();
    for (let i = 0; i < 24; i++) sparks.hit({ target, height: i, kind: 'hammer', swing: true, onImpact });
    sparks.update(0.2);
    expect(onImpact).toHaveBeenCalledTimes(24);
    const visible = scene.children.filter(o => o.name === '命中碎光' && o.visible);
    expect(visible).toHaveLength(16);
    expect(Math.min(...visible.map(o => o.position.y))).toBeCloseTo(8 * 0.58);
    const hammer = visible[0].scale.x;
    sparks.update(0.3);
    sparks.hit({ target, height: 2, swing: false });
    sparks.update(0.03);
    const fist = visible.filter(o => o.visible);
    expect(fist).toHaveLength(1);
    expect(fist[0].scale.x).toBeLessThan(hammer);
    sparks.dispose();
    expect(scene.children).toEqual([target]);
  });
});
