import { describe, expect, it } from 'vitest';
import { emptyMap, JUMP_DISTANCE, MOVE_SPEED, RUNNING_JUMP_DISTANCE, Pathfinder, sampleCombatMotion, SKILLS } from '@mmo/shared';
import type { CombatMotion } from '@mmo/shared';
import { LocalPlayer } from '../src/localPlayer';

const origin = { x: 100.5, z: 100.5 };
const duration = SKILLS.jump.durationMs;

function jump(fromX: number, toX: number, start: number): CombatMotion {
  return { skill: 'jump', from: { x: fromX, z: origin.z }, to: { x: toX, z: origin.z }, start, until: start + duration };
}

describe('本人跑动接跳跃', () => {
  // 来自平地直跑复现。v0.14.1 在 RTT 100 / 200 ms 确认后的第一帧分别回退了 0.58 / 1.05 米。
  it.each([30, 60])('%i FPS 下各档延迟都从按键时的脚下连续起跳', fps => {
    for (const [rtt, serverX] of [[0, 106.5], [50, 106.8], [100, 106.5], [200, 106.5], [300, 106.5]]) {
      const local = new LocalPlayer(emptyMap());
      local.place(origin.x, origin.z);
      const pressAt = 1231, ackAt = pressAt + rtt;
      const motion = jump(serverX, serverX + RUNNING_JUMP_DISTANCE, pressAt + rtt / 2);
      const goal = { x: 125.5, z: origin.z };
      let frame = 0, previousFrame = 0, lastX = origin.x;
      for (let now = 0; now <= motion.until + 100; now++) {
        if (now === 203) local.requestMove(goal.x, goal.z);
        if (now === pressAt) local.display.prepare(Math.PI / 2, now);
        if (now === ackAt) local.setCombatMotion(motion, now);
        const render = now === Math.round(frame * 1000 / fps);
        if (!render && now !== motion.until) continue;
        if (render) frame++;
        local.update((now - previousFrame) / 1000, now, goal);
        previousFrame = now;
        if (now > pressAt) expect(local.display.x, `RTT ${rtt}, t=${now}`).toBeGreaterThan(lastX);
        if (now >= ackAt && now <= motion.until) expect(local.x).toBeCloseTo(sampleCombatMotion(motion, now).x, 5);
        if (now >= motion.until) {
          expect(local.display.x).toBeCloseTo(motion.to.x + MOVE_SPEED * (now - motion.until) / 1000, 5);
          expect(local.moving).toBe(true);
        }
        lastX = local.display.x;
      }
      expect(local.display.z).toBe(origin.z);
    }
  });

  it('按键后立即预览 6 米跳跃，墙前截断且不改变模拟坐标', () => {
    const map = emptyMap();
    map.blocked[100 * map.size + 102] = 1;
    const local = new LocalPlayer(map);
    local.place(origin.x, origin.z);
    local.display.prepare(Math.PI / 2, 0);
    let previous = origin.x;
    for (const now of [40, 80, 200, 450, 800]) {
      local.update(.04, now);
      expect(local.display.x).toBeGreaterThan(previous);
      expect(local.display.x).toBeLessThan(102);
      expect(local.x).toBe(origin.x);
      expect(local.display.z).toBe(origin.z);
      previous = local.display.x;
    }
  });

  it('平地按键后首帧就向前，0.8 秒达到 6 米，护送时距离同比缩短', () => {
    for (const factor of [1, .85]) {
      const local = new LocalPlayer(emptyMap());
      local.place(origin.x, origin.z);
      local.display.prepare(Math.PI / 2, 1000, factor);
      local.update(.016, 1016);
      expect(local.display.x).toBeGreaterThan(origin.x);
      expect(local.x).toBe(origin.x);
      local.update(.784, 1800);
      expect(local.display.x - origin.x).toBeCloseTo(JUMP_DISTANCE * factor);
    }
  });

  it.each(['拒绝', '超时'])('%s后平滑追上正在跑动的位置，迟到确认只用剩余时间', reason => {
    const local = new LocalPlayer(emptyMap());
    local.place(origin.x, origin.z); local.requestMove(125.5, origin.z);
    local.display.prepare(Math.PI / 2, 0);
    for (let now = 20; now <= 800; now += 20) {
      if (reason === '拒绝' && now === 200) local.display.reject(now);
      const previous = local.display.x;
      local.update(.02, now);
      if (reason === '拒绝' && now === 200) expect(local.display.x).toBe(previous);
    }
    for (let now = 820; now <= 1000; now += 20) local.update(.02, now);
    expect(local.display.x).toBeCloseTo(local.x);
    expect(local.display.awaitingReply).toBe(reason === '超时');
    if (reason === '超时') {
      const before = local.display.x, motion = jump(before - 1, before + .95, 600);
      local.setCombatMotion(motion, 1000);
      local.update(.016, 1016); expect(local.display.x - before).toBeLessThan(.05);
      local.update(.016, motion.until); expect(local.display.x).toBe(motion.to.x);
      expect(local.display.awaitingReply).toBe(false);
    }
  });

  it('沿可通行的短折线绕开墙角', () => {
    const map = emptyMap(); map.blocked[101 * map.size + 101] = 1;
    const finder = new Pathfinder(map), local = new LocalPlayer(map);
    const from = { x: 100.5, z: 101.5 }, to = { x: 101.5, z: 100.5 };
    expect(finder.lineOfSight(from.x, from.z, to.x, to.z)).toBe(false);
    local.place(from.x, from.z); local.display.prepare(Math.PI / 2, 0);
    local.setCombatMotion({ skill: 'jump', from: { x: 100, z: to.z }, to, start: 0, until: duration }, 50);
    let previous = from;
    for (let now = 50; now <= duration; now += 10) {
      local.update(.01, now);
      const { x, z } = local.display;
      expect(finder.lineOfSight(previous.x, previous.z, x, z)).toBe(true);
      expect(Math.hypot(x - previous.x, z - previous.z)).toBeLessThan(.1);
      previous = { x, z };
    }
    expect(previous).toEqual(to);
  });

  it('画面位置与权威路线隔墙时直接采用权威路线', () => {
    const map = emptyMap();
    for (let z = 0; z < map.size; z++) map.blocked[z * map.size + 101] = 1;
    const local = new LocalPlayer(map);
    local.place(origin.x, origin.z); local.display.prepare(Math.PI / 2, 0);
    const motion = jump(102.5, 103.4, 50);
    local.setCombatMotion(motion, 100);
    for (const now of [110, 300, 600, motion.until]) {
      local.update(.016, now);
      expect(local.display.x).toBeCloseTo(sampleCombatMotion(motion, now).x);
      expect(local.display.z).toBe(origin.z);
    }
  });

  it('掉帧使服务器跑在前面时，确认首帧只按已渲染的时间前进', () => {
    const local = new LocalPlayer(emptyMap());
    local.place(origin.x, origin.z); local.display.prepare(Math.PI / 2, 0);
    const motion = jump(origin.x + 6, origin.x + 7.95, 50);
    local.setCombatMotion(motion, 130);
    local.update(.05, 150);
    expect(local.display.x - origin.x).toBeLessThan(.25);
    local.update(.1, 450);
    expect(local.display.x).toBeGreaterThan(origin.x);
    expect(local.display.x).toBeLessThan(local.x);
    local.update(.1, motion.until);
    expect(local.display.x).toBe(motion.to.x);
  });

  it('强制位移抢占预备，过期的跳跃确认只校准落点', () => {
    const local = new LocalPlayer(emptyMap());
    local.place(origin.x, origin.z); local.display.prepare(0, 0);
    const forced = { ...jump(origin.x, origin.x - 1, 20), skill: 'repel' as const, until: 320 };
    local.setCombatMotion(forced, 100); local.update(.016, 120);
    expect(local.display.x).toBe(local.x);
    expect(local.display.yaw).toBeUndefined();
    expect(local.display.awaitingReply).toBe(true);
    local.display.reject(130);
    expect(local.display.awaitingReply).toBe(false);
    local.update(.1, 400); local.display.prepare(0, 500);
    const late = jump(local.x, local.x + 1.95, 600);
    local.setCombatMotion(late, 1500); local.update(.016, 1500);
    expect(local.inCombatMotion).toBe(false);
    expect(local.display.yaw).toBeUndefined();
    local.update(.1, 1700); expect(local.display.x).toBe(late.to.x);
  });

  it('落点确实在身后时逐帧校正且保持起跳朝向，重新进场直接采用出生点', () => {
    const local = new LocalPlayer(emptyMap());
    local.place(origin.x, origin.z); local.display.prepare(Math.PI / 2, 0);
    const motion = jump(origin.x - JUMP_DISTANCE, origin.x - .5, 20);
    local.setCombatMotion(motion, 50);
    local.update(.016, 60); expect(origin.x - local.display.x).toBeLessThan(.02);
    local.update(.016, 200);
    expect(local.display.x).toBeLessThan(origin.x);
    expect(local.display.x).toBeGreaterThan(motion.to.x);
    expect(local.display.yaw).toBeCloseTo(Math.PI / 2);
    local.place(40, 60);
    expect(local.display).toMatchObject({ x: 40, z: 60, awaitingReply: false });
    expect(local.display.yaw).toBeUndefined();
  });
});
