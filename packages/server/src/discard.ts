import { DISCARD_DIRECTIONS, DISCARD_RADII, isWalkable, PICKUP_RADIUS } from '@mmo/shared';
import type { GameMap, Point } from '@mmo/shared';

/** 固定候选顺序，不使用怪物掉落随机源；窄路不能退回脚下。 */
export function discardPosition(map: GameMap, at: Point, lineOfSight: (x: number, z: number) => boolean): Point | null {
  for (const radius of DISCARD_RADII) for (let i = 0; i < DISCARD_DIRECTIONS; i++) {
    const angle = i * Math.PI * 2 / DISCARD_DIRECTIONS;
    const x = Math.round((at.x + Math.sin(angle) * radius) * 100) / 100;
    const z = Math.round((at.z - Math.cos(angle) * radius) * 100) / 100;
    if (Math.hypot(x - at.x, z - at.z) > PICKUP_RADIUS && isWalkable(map, x, z) && lineOfSight(x, z)) return { x, z };
  }
  return null;
}
