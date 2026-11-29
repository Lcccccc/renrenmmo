import { describe, expect, it } from 'vitest';
import {
  carriedFire, defaultAppearance, EMPTY_EXPEDITION, expeditionSites, FACTIONS, fireAggroRadius, generateMap,
  guideLampPosition, routeUnlocked,
} from '@mmo/shared';
import type { ExpeditionProgress, Point, ServerMsg } from '@mmo/shared';
import { World } from '../src/world';

describe('双村寻火', () => {
  it.each(FACTIONS)('%s 阵营独立取火、结算和解锁，重连恢复已取状态', (faction) => {
    const map = generateMap(20261127);
    const home = guideLampPosition(map.size, faction);
    const otherHome = guideLampPosition(map.size, faction === 'stonewatch' ? 'tidebound' : 'stonewatch');
    const [outer, inner, north] = expeditionSites(map, faction);
    let world = new World(map);
    let id: number;
    const conn = { send(_msg: ServerMsg) {} };
    const join = (point: Point, expedition: ExpeditionProgress) =>
      world.join('旅人', conn, 0, point, 100, {}, null, { characterId: 4, faction, appearance: defaultAppearance('male'), expedition });
    const moveTestPlayer = (point: Point) => {
      const progress = world.getPlayer(id)!.expedition!;
      world.leave(id);
      id = join(point, progress);
    };
    id = join(otherHome, EMPTY_EXPEDITION);
    expect(world.explore(id, { action: 'start' })).toBe(false);
    moveTestPlayer(home);
    expect(world.explore(id, { action: 'start' })).toBe(true);
    expect(world.explore(id, { action: 'collect', site: 'outer' })).toBe(false);
    moveTestPlayer(inner);
    expect(world.explore(id, { action: 'collect', site: 'inner' })).toBe(false);
    moveTestPlayer(outer);
    expect(world.explore(id, { action: 'collect', site: 'outer' })).toBe(true);
    expect(world.explore(id, { action: 'collect', site: 'outer' })).toBe(false);

    const saved = world.getPlayer(id)!.expedition!;
    world = new World(map);
    id = join(inner, saved);
    expect(carriedFire(world.getPlayer(id)!.expedition!)).toBe(1);
    expect(world.explore(id, { action: 'collect', site: 'inner' })).toBe(true);
    moveTestPlayer(home);
    expect(world.explore(id, { action: 'turnIn' })).toBe(true);
    expect(world.getPlayer(id)?.expedition).toMatchObject({ banked: 3, taken: null });
    expect(world.explore(id, { action: 'unlock', route: 'north' })).toBe(true);
    expect(world.explore(id, { action: 'unlock', route: 'north' })).toBe(false);
    expect(routeUnlocked(world.getPlayer(id)!.expedition!, 'north')).toBe(true);
    expect(world.explore(id, { action: 'start' })).toBe(true);
    moveTestPlayer(north);
    expect(world.explore(id, { action: 'collect', site: 'north' })).toBe(true);
    expect(carriedFire(world.getPlayer(id)!.expedition!)).toBe(2);
  });

  it('携带火种改变发现范围，倒地清空当趟火种', () => {
    const world = new World(generateMap(20261127), () => 0.5);
    const outer = expeditionSites(world.map, 'stonewatch')[0];
    const player = world.join('旅人', { send() {} }, 0, outer, 8, {}, null,
      { characterId: 1, faction: 'stonewatch', appearance: defaultAppearance('female'), expedition: { banked: 5, routes: 4, taken: 1 } });
    expect([0, 1, 2, 3, 7].map(fireAggroRadius)).toEqual([8, 10, 12, 14, 14]);
    world.spawnMonster(outer.x, outer.z);
    world.tick(0);
    expect(world.getPlayer(player)).toMatchObject({ dead: true, expedition: { banked: 5, routes: 4, taken: null } });
  });
});
