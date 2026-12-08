import { describe, expect, it } from 'vitest';
import { KeyboardMovement, shouldRefreshKeyboardGoal, straightMoveGoal } from '../src/keyboardMovement';

describe('屏幕方向键盘移动', () => {
  it('镜头旋转后四向仍对应屏幕，斜向速度不叠加', () => {
    const movement = new KeyboardMovement();
    movement.press('KeyW');
    expect(movement.direction(0)?.x).toBeCloseTo(0);
    expect(movement.direction(0)?.z).toBe(-1);
    expect(movement.direction(90)?.x).toBeCloseTo(-1);
    expect(movement.direction(90)?.z).toBeCloseTo(0);
    movement.press('KeyD');
    expect(Math.hypot(...Object.values(movement.direction(0)!))).toBeCloseTo(1);
    expect(movement.direction(0)?.x).toBeCloseTo(Math.SQRT1_2);
    movement.release('KeyW');
    expect(movement.direction(0)?.x).toBe(1);
    expect(movement.direction(0)?.z).toBeCloseTo(0);
    movement.press('KeyA');
    expect(movement.direction(0)).toBeNull();
  });

  it('点击接管后按键不会抢回控制，松完再按才恢复', () => {
    const movement = new KeyboardMovement();
    expect(movement.press('KeyW')).toBe(true);
    expect(movement.press('KeyW')).toBe(false);
    expect(movement.yieldToPointer()).toBe(true);
    expect(movement.active).toBe(false);
    movement.press('KeyA');
    expect(movement.active).toBe(false);
    movement.release('KeyW');
    movement.release('KeyA');
    movement.press('KeyS');
    expect(movement.direction(0)).toEqual({ x: 0, z: 1 });
    expect(movement.clear()).toBe(true);
    expect(movement.active).toBe(false);
  });

  it('墙前的短目标不穿墙、不绕路，紧贴墙时停下', () => {
    const reach = (_ax: number, _az: number, bx: number) => bx <= 2;
    const goal = straightMoveGoal({ x: 0, z: 0 }, { x: 1, z: 0 }, reach);
    expect(goal?.x).toBeGreaterThan(1.8);
    expect(goal?.x).toBeLessThan(2);
    expect(straightMoveGoal({ x: 1.95, z: 0 }, { x: 1, z: 0 }, reach)).toBeNull();
  });

  it('直跑临近目标才续行，镜头和按键改向都有发送节流', () => {
    const goal = { x: 0, z: 4 }, forward = { x: 0, z: 1 };
    const turned = { x: Math.sin(.2), z: Math.cos(.2) };
    expect(shouldRefreshKeyboardGoal(goal, forward, 1000, { x: 0, z: 1 }, forward, 1100)).toBe(false);
    expect(shouldRefreshKeyboardGoal(goal, forward, 1000, { x: 0, z: 2.6 }, forward, 1149)).toBe(false);
    expect(shouldRefreshKeyboardGoal(goal, forward, 1000, { x: 0, z: 2.6 }, forward, 1150)).toBe(true);
    expect(shouldRefreshKeyboardGoal(goal, forward, 1000, { x: 0, z: 1 }, turned, 1100)).toBe(false);
    expect(shouldRefreshKeyboardGoal(goal, forward, 1000, { x: 0, z: 1 }, turned, 1100, true)).toBe(false);
    expect(shouldRefreshKeyboardGoal(goal, forward, 1000, { x: 0, z: 1 }, turned, 1150, true)).toBe(true);
  });

  it.each([
    ['W', { x: 0, z: -1 }], ['A', { x: -1, z: 0 }],
    ['S', { x: 0, z: 1 }], ['D', { x: 1, z: 0 }],
    ['W+D', { x: Math.SQRT1_2, z: -Math.SQRT1_2 }],
  ])('跳跃越过 %s 方向的短目标后刷新续跑路线', (_keys, direction) => {
    const goal = { x: direction.x * 4, z: direction.z * 4 };
    const landed = { x: direction.x * 6, z: direction.z * 6 };
    expect(shouldRefreshKeyboardGoal(goal, direction, 0, landed, direction, 149)).toBe(false);
    expect(shouldRefreshKeyboardGoal(goal, direction, 0, landed, direction, 150)).toBe(true);
  });
});
