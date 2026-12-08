import { describe, expect, it } from 'vitest';
import { DODGE_DISTANCE, emptyMap, SKILLS } from '@mmo/shared';
import type { CombatMotion } from '@mmo/shared';
import { LocalPlayer } from '../src/localPlayer';

const origin = { x: 100.5, z: 100.5 };

describe('本人跑动接闪避', () => {
  it.each([30, 60])('%i FPS 下延迟确认仍逐帧前进，最后对齐服务端落点', fps => {
    for (const rtt of [0, 100, 200, 300]) {
      const local = new LocalPlayer(emptyMap());
      local.place(origin.x, origin.z);
      local.requestMove(125.5, origin.z);
      const pressAt = 1000, ackAt = pressAt + rtt;
      local.update(.1, pressAt);
      local.display.prepareDodge(Math.PI / 2, pressAt);
      let previous = local.display.x, previousAt = pressAt;
      let motion: CombatMotion | undefined;
      for (let frame = 1; frame <= Math.ceil((rtt / 2 + SKILLS.dodge.durationMs + 50) * fps / 1000); frame++) {
        const now = pressAt + frame * 1000 / fps;
        if (!motion && now >= ackAt) {
          const from = { x: local.x - .25, z: origin.z };
          motion = { skill: 'dodge', from, to: { x: from.x + DODGE_DISTANCE, z: from.z },
            start: pressAt + rtt / 2, until: pressAt + rtt / 2 + SKILLS.dodge.durationMs };
          local.setCombatMotion(motion, now);
          expect(local.display.awaitingDodge).toBe(false);
        }
        local.update((now - previousAt) / 1000, now);
        expect(local.display.x, `RTT ${rtt}, t=${now}`).toBeGreaterThanOrEqual(previous - 1e-6);
        expect(local.display.x - previous, `RTT ${rtt}, t=${now}`).toBeLessThan(.3);
        previous = local.display.x; previousAt = now;
      }
      expect(local.display.x).toBeCloseTo(motion!.to.x);
      expect(local.x).toBeCloseTo(motion!.to.x);
      expect(local.display.z).toBe(origin.z);
    }
  });

  it('墙前截断视觉预览，拒绝后平滑回到正在跑动的位置', () => {
    const map = emptyMap();
    map.blocked[100 * map.size + 102] = 1;
    const local = new LocalPlayer(map);
    local.place(origin.x, origin.z);
    local.requestMove(101.5, origin.z);
    local.display.prepareDodge(Math.PI / 2, 0);
    local.update(.05, 50);
    const shown = local.display.x;
    expect(shown).toBeGreaterThan(origin.x);
    expect(shown).toBeLessThan(102);
    local.display.reject(50, 'dodge');
    local.update(.05, 100);
    expect(Math.abs(local.display.x - shown)).toBeLessThan(.3);
    local.update(.15, 250);
    expect(local.display.x).toBeCloseTo(local.x);
    expect(local.display.awaitingMotion).toBe(false);
  });
});
