import { describe, expect, it } from 'vitest';
import { AnimationClip, AnimationMixer, Group, NumberKeyframeTrack } from 'three';
import type { ChestState } from '@mmo/shared';
import { InteractionView } from '../src/interactionView';

function setup(open = false) {
  const root = new Group();
  const mixer = new AnimationMixer(root);
  const clips = [
    ['Closed', 0, 0], ['Opened', 1, 1], ['Open', 0, 1], ['Close', 1, 0],
  ].map(([name, from, to]) => new AnimationClip(`Chest_Wood:${name}`, 1, [
    new NumberKeyframeTrack('.rotation[x]', [0, 1], [Number(from), Number(to)]),
  ]));
  // 只测试实际的动画状态处理，不创建 HUD 或网络连接。
  const target = { object: { id: 'chest_test', model: 'Chest_Wood' }, root, mixer, clips };
  const view: InteractionView = Object.create(InteractionView.prototype);
  const state: ChestState = { id: 'chest_test', phase: open ? 'cooldown' : 'ready', generation: 0, until: 0 };
  Object.assign(view, { states: new Map([[state.id, state]]), targets: [target], cue() {} });
  Reflect.apply(Reflect.get(view, 'animate'), view, [target, true]);
  mixer.update(0);
  const receive = (phase: ChestState['phase']) => view.chests([{ ...state, phase }]);
  return { root, mixer, receive };
}

describe('宝箱开合状态', () => {
  it('读条、结算和取消不提前打开箱盖', () => {
    const { root, mixer, receive } = setup();
    for (const phase of ['opening', 'settling', 'ready'] as const) {
      receive(phase);
      mixer.update(0.1);
      expect(root.rotation.x).toBe(0);
    }
  });
  it('只在领取成功与冷却结束时开合，重复状态不会重启动画', () => {
    const { root, mixer, receive } = setup();
    receive('cooldown'); mixer.update(0.4);
    expect(root.rotation.x).toBeCloseTo(0.4);
    receive('cooldown'); mixer.update(0.2);
    expect(root.rotation.x).toBeCloseTo(0.6);
    mixer.update(1);
    expect(root.rotation.x).toBe(1);
    receive('ready'); mixer.update(0.5);
    expect(root.rotation.x).toBeCloseTo(0.5);
    mixer.update(1);
    expect(root.rotation.x).toBe(0);
  });
  it('重新进入直接恢复打开姿势', () => {
    const { root } = setup(true);
    expect(root.rotation.x).toBe(1);
  });
});
