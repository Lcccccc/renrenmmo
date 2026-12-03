import { describe, expect, it } from 'vitest';
import { AMBIENT_PATH_BUDGET, emptyMap, MONSTER_AMBIENT, setPath, TICK_MS } from '@mmo/shared';
import type { RegularMonsterKind } from '@mmo/shared';
import { World } from '../src/world';

const silent = { send() {} };

function activity(kind: RegularMonsterKind, moving: boolean) {
  const world = new World(emptyMap(256, 42), () => .9);
  const home = { x: 100.5, z: 100.5 };
  const id = world.spawnMonster(home.x, home.z, kind);
  const observer = world.join('观察者', silent, 0, { x: home.x + 20, z: home.z });
  let now = 0;
  while (now < 30_000) {
    world.tick(now += TICK_MS);
    const m = world.getMonster(id)!;
    if (m.moving === moving && Math.hypot(m.x - home.x, m.z - home.z) > 2) break;
  }
  expect(now).toBeLessThan(30_000);
  world.leave(observer);
  return { world, id, home, now };
}

describe('无人区怪物归位', () => {
  it.each([
    ['wolf', false], ['wolf', true], ['demon', false], ['demon', true],
  ] as const)('%s 在观察者离开后走回精确驻点再暂停（离开时移动=%s）', (kind, moving) => {
    const setup = activity(kind, moving), { world, id, home } = setup;
    let now = setup.now;
    const until = now + 30_000;
    let previous = world.getMonster(id)!, paths = world.monsterPathfinds;
    while (now < until) {
      world.tick(now += TICK_MS);
      const m = world.getMonster(id)!;
      expect(Math.hypot(m.x - previous.x, m.z - previous.z)).toBeLessThanOrEqual(
        world['monsters'][0].moveSpeed * MONSTER_AMBIENT[kind].speed * TICK_MS / 1000 + 1e-6);
      expect(m.ai).not.toBe('return');
      expect(world.monsterPathfinds - paths).toBeLessThanOrEqual(AMBIENT_PATH_BUDGET);
      previous = m; paths = world.monsterPathfinds;
    }
    expect(previous).toMatchObject({ ...home, ai: 'idle', moving: false });
    for (let i = 0; i < 200; i++) world.tick(now += TICK_MS);
    expect(world.monsterPathfinds).toBe(paths);
    expect(world.getMonster(id)).toMatchObject({ ...home, ai: 'idle', moving: false });
  });

  it('距驻点不足 0.6 米仍走到终点，避免阻挡恰好满足重生间距的位置', () => {
    const world = new World(emptyMap(256, 42), () => .9);
    const id = world.spawnMonster(100.5, 100.5, 'wolf');
    const m = world['monsters'][0];
    // 模拟日常路线恰好停在驻点附近，归位不能套用脱战返回的距离容差。
    m.ai = 'wander';
    setPath(m, [{ x: m.x, z: m.z }, { x: 100.2, z: 100.5 }]);
    for (let now = TICK_MS; now <= 20_000; now += TICK_MS) world.tick(now);
    expect(world.getMonster(id)).toMatchObject({ x: 100.5, z: 100.5, ai: 'idle', moving: false });
  });

  it.each(['wolf', 'demon'] as const)('%s 归位途中玩家重新靠近并攻击，正常扣血和追击', kind => {
    const setup = activity(kind, false), { world, id, home } = setup;
    let now = setup.now;
    const until = now + 15_000;
    while (!world.getMonster(id)!.moving && now < until) world.tick(now += TICK_MS);
    const m = world.getMonster(id)!;
    expect(m.moving).toBe(true);
    expect(Math.hypot(m.x - home.x, m.z - home.z)).toBeGreaterThan(1);
    const player = world.join('重新靠近', silent, now, { x: m.x, z: m.z });
    world.setTarget(player, id);
    world.tick(now += TICK_MS);
    expect(world['monsters'][0]).toMatchObject({ ai: 'chase', targetId: player });
    expect(world.getMonster(id)!.hp).toBeLessThan(m.hp);
  });

  it('归位仍沿可走路径绕过障碍，不瞬移或穿墙', () => {
    const map = emptyMap(256, 42);
    for (let z = 99; z <= 101; z++) map.blocked[z * map.size + 103] = 1;
    const world = new World(map, () => .9);
    const id = world.spawnMonster(100.5, 100.5, 'wolf'), m = world['monsters'][0];
    const pathfinder = world['monsterPathfinder'];
    const path = pathfinder.findPath(m.x, m.z, 105.5, 100.5)!;
    expect(path.length).toBeGreaterThan(2);
    m.ai = 'wander';
    setPath(m, path);
    let previous = world.getMonster(id)!, reachedOtherSide = false;
    for (let now = TICK_MS; now <= 30_000; now += TICK_MS) {
      world.tick(now);
      const current = world.getMonster(id)!;
      reachedOtherSide ||= current.x > 104.5;
      expect(pathfinder.lineOfSight(previous.x, previous.z, current.x, current.z)).toBe(true);
      expect(world.inSafeZone(current.x, current.z)).toBe(false);
      expect(Math.hypot(current.x - previous.x, current.z - previous.z)).toBeLessThanOrEqual(
        m.moveSpeed * MONSTER_AMBIENT.wolf.speed * TICK_MS / 1000 + 1e-6);
      previous = current;
    }
    expect(reachedOtherSide).toBe(true);
    expect(previous).toMatchObject({ x: 100.5, z: 100.5, ai: 'idle', moving: false });
  });

  it('120 只同时归位受日常寻路预算约束，全部归位后停止寻路', () => {
    const world = new World(emptyMap(256, 19), () => .9);
    const homes = Array.from({ length: 120 }, (_, i) => {
      const x = 50 + i % 12 * 1.5, z = 50 + Math.floor(i / 12) * 1.5;
      return { id: world.spawnMonster(x, z), x, z };
    });
    const observer = world.join('远处观察者', silent, 0, { x: 90, z: 50 });
    let now = 0;
    for (; now < 30_000;) world.tick(now += TICK_MS);
    expect(homes.some(h => {
      const m = world.getMonster(h.id)!;
      return m.x !== h.x || m.z !== h.z;
    })).toBe(true);
    world.leave(observer);
    let paths = world.monsterPathfinds;
    for (; now < 90_000;) {
      world.tick(now += TICK_MS);
      expect(world.monsterPathfinds - paths).toBeLessThanOrEqual(AMBIENT_PATH_BUDGET);
      paths = world.monsterPathfinds;
    }
    for (const h of homes) expect(world.getMonster(h.id)).toMatchObject({ x: h.x, z: h.z, ai: 'idle', moving: false });
    for (; now < 100_000;) world.tick(now += TICK_MS);
    expect(world.monsterPathfinds).toBe(paths);
  });
});
