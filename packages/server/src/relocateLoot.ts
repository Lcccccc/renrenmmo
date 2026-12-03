import { isWalkable, villageAt, villagePositions } from '@mmo/shared';
import type { GameMap, Point } from '@mmo/shared';
/** 地图更新后把被新障碍覆盖的旧战利品移到最近的野外可走格，保留归属与有效期。 */
export function relocateLoot(map: GameMap, x: number, z: number): Point {
  if (isWalkable(map, x, z)) return { x, z };
  const villages = villagePositions(map.size);
  for (let r = 1; r < map.size; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const px = Math.floor(x) + dx + 0.5,
          pz = Math.floor(z) + dz + 0.5;
        if (isWalkable(map, px, pz) && !villageAt(villages, px, pz)) return { x: px, z: pz };
      }
  throw new Error('地图没有可恢复战利品的位置');
}
