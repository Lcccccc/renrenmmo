import { describe, expect, it } from 'vitest';
import { attackProfile, emptyMap, isWalkable, Pathfinder } from '@mmo/shared';
import type { Point } from '@mmo/shared';
import { Retaliation } from '../src/retaliation';
import type { RetaliationContext, RetaliationTarget } from '../src/retaliation';
import { Targeting } from '../src/targeting';

const melee = attackProfile({}), pistol = attackProfile({ mainHand: 'pistol_1' });
const self = { x: 100.5, z: 100.5 };
const target: RetaliationTarget = { kind: 'monster', dead: false, combatRadius: 0, x: 101.5, z: 100.5 };
const hint = { t: 'retaliationHint' as const, from: 7, time: 20000, targetSeq: 0 };
const context: RetaliationContext = {
  now: 10000, serverNow: 20000, targetSeq: 0, self, busy: false, alive: true, foreground: true, targetId: 0,
};
function setup(blocked: [number, number][] = [], safe: (x: number, z: number) => boolean = () => false) {
  const map = emptyMap();
  for (const [x, z] of blocked) map.blocked[z * map.size + x] = 1;
  const paths = new Pathfinder(map);
  return new Retaliation((...args) => paths.lineOfSight(...args), (x, z) => isWalkable(map, x, z) && !safe(x, z));
}
const at = (now: number, point: Point = self) => ({ ...context, now, serverNow: now + 10000, self: point });

describe('怪物自动反击', () => {
  it('站定且无目标时响应新受击；重复受击与其他攻击者不能抢当前目标', () => {
    const auto = setup();
    expect(auto.tryStart(hint, context, target, melee)).toBe(true);
    expect(auto.active).toBe(true);
    expect(auto.tryStart(hint, context, target, melee)).toBe(false);
    expect(auto.tryStart({ ...hint, from: 8 }, context, target, melee)).toBe(false);
    expect(auto.destination(self, target, melee, false)).toEqual(self);
  });

  it.each([
    { busy: true }, { alive: false }, { foreground: false }, { targetId: 9 }, { targetSeq: 1 },
  ])('移动、死亡、后台、已有目标或新指令时不触发：%j', change => {
    const auto = setup();
    expect(auto.tryStart(hint, { ...context, ...change }, target, melee)).toBe(false);
    expect(auto.active).toBe(false);
  });

  it('不反击玩家、尸体或未知实体，也不能在安全区触发', () => {
    for (const enemy of [undefined, { ...target, kind: 'player' as const }, { ...target, dead: true }]) {
      expect(setup().tryStart(hint, context, enemy, melee)).toBe(false);
    }
    expect(setup([], x => x < 101).tryStart(hint, context, target, melee)).toBe(false);
  });

  it('过期、未来异常、无效编号和旧指令提示不能补反击', () => {
    for (const change of [{ time: 18499 }, { time: 21501 }, { time: NaN }, { from: 0 }, { from: 1.5 }, { targetSeq: -1 }]) {
      expect(setup().tryStart({ ...hint, ...change }, context, target, melee)).toBe(false);
    }
    const auto = setup(); auto.manual(10000, 20000);
    expect(auto.tryStart({ ...hint, time: 20999, targetSeq: 1 }, { ...at(10999), targetSeq: 1 }, target, melee)).toBe(false);
    expect(auto.tryStart(hint, at(11000), target, melee)).toBe(false);
    expect(auto.tryStart({ ...hint, time: 20500, targetSeq: 1 }, { ...at(11200), targetSeq: 1 }, target, melee)).toBe(false);
    expect(auto.tryStart({ ...hint, time: 21200, targetSeq: 1 }, { ...at(11200), targetSeq: 1 }, target, melee)).toBe(true);
  });

  it('追到射程内的落点，最多离起点六米；手枪和大体型按各自射程判断', () => {
    const auto = setup(); auto.tryStart(hint, context, target, melee);
    expect(auto.destination(self, { ...target, x: 108 }, melee, false)).toEqual({ x: 106.5, z: 100.5 });
    expect(auto.destination(self, { ...target, x: 108.1 }, melee, false)).toBeNull();
    expect(auto.destination(self, { ...target, x: 110 }, pistol, false)).toEqual(self);
    expect(auto.destination(self, { ...target, x: 116 }, pistol, false)).toEqual({ x: 106.5, z: 100.5 });
    expect(auto.destination(self, { ...target, x: 111, combatRadius: 3 }, melee, false)).toEqual({ x: 106.5, z: 100.5 });
  });

  it('目标与落点不可达、隔墙、进入安全区或自身越界后放弃，不绕远', () => {
    const blocked = setup([[103, 100]]); blocked.tryStart(hint, context, target, melee);
    expect(blocked.destination(self, { ...target, x: 105.5 }, melee, false)).toBeNull();
    const safe = setup([], x => x >= 103); safe.tryStart(hint, context, target, melee);
    expect(safe.destination(self, { ...target, x: 105.5 }, melee, false)).toBeNull();
    expect(safe.destination(self, { ...target, dead: true }, melee, false)).toBeNull();
    const auto = setup(); auto.tryStart(hint, context, target, melee);
    expect(auto.destination({ x: 106.6, z: 100.5 }, { ...target, x: 107 }, melee, false)).toBeNull();
  });

  it('连续受击及更换攻击者不移动起点，安静六秒后才允许新起点', () => {
    const auto = setup(); auto.tryStart(hint, context, target, melee);
    const edge = { x: 106.5, z: 100.5 }, further = { ...target, x: 108.5 };
    auto.finish(11000);
    for (const now of [12000, 16000, 20000]) {
      expect(auto.tryStart({ ...hint, from: 8, time: now + 10000 }, at(now, edge), further, melee)).toBe(false);
    }
    expect(auto.tryStart({ ...hint, from: 8, time: 36000 }, at(26000, edge), further, melee)).toBe(true);
  });

  it('手动接管结束本轮，复活或重新启用后只响应新的通知', () => {
    const auto = setup(); auto.tryStart(hint, context, target, melee);
    auto.manual(10000, 20000);
    expect(auto.active).toBe(false);
    const moved = { x: 110.5, z: 100.5 };
    expect(auto.tryStart({ ...hint, time: 22000 }, at(12000, moved), { ...target, x: 112 }, melee)).toBe(true);
    auto.enabled = false; auto.reset(23000);
    expect(auto.tryStart({ ...hint, time: 24000 }, at(14000), target, melee)).toBe(false);
    auto.enabled = true; auto.reset(25000);
    expect(auto.tryStart({ ...hint, time: 24999 }, at(15000), target, melee)).toBe(false);
    expect(auto.tryStart({ ...hint, time: 25001 }, at(15001), target, melee)).toBe(true);
  });

  it('保护期内切换设置也不能补触发该期间发生的攻击', () => {
    const auto = setup(); auto.manual(10000, 20000);
    auto.enabled = false; auto.reset(20400);
    auto.enabled = true; auto.reset(20500);
    expect(auto.tryStart({ ...hint, time: 20900 }, at(11200), target, melee)).toBe(false);
    expect(auto.tryStart({ ...hint, time: 21200 }, at(11200), target, melee)).toBe(true);
  });

  it('有限落点复用追击节流，手动模式仍直接追目标', () => {
    const auto = setup(); auto.tryStart(hint, context, target, melee);
    const enemy = { ...target, x: 107.5 };
    const tracking = new Targeting(() => true); tracking.set(7);
    const destination = auto.destination(self, enemy, melee, false)!;
    expect(tracking.update(0, { ...self, moving: false }, enemy, melee, destination)).toEqual({ x: 106, z: 100.5 });
    expect(tracking.update(100, { x: 101, z: 100.5, moving: true }, enemy, melee, destination)).toBeNull();
    tracking.clear(); tracking.set(7);
    expect(tracking.update(101, { ...self, moving: false }, enemy, melee)).toEqual({ x: enemy.x, z: enemy.z });
  });
});
