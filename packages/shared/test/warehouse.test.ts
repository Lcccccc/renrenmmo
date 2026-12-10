import { describe, expect, it } from 'vitest';
import { MAP_SIZE, Pathfinder, WAREHOUSE_RANGE, generateMap, isWalkable, villageAt, villagePositions, warehousePosition } from '../src';

describe('安全区仓库管理员', () => {
  it('两个村庄各有一个可走、且在安全区内的仓库位置', () => {
    const map = generateMap(MAP_SIZE);
    const villages = villagePositions(MAP_SIZE);
    expect(villages).toHaveLength(2);
    for (const { faction } of villages) {
      const at = warehousePosition(map.size, faction);
      expect(villageAt(villages, at.x, at.z)?.faction).toBe(faction);
      expect(isWalkable(map, at.x, at.z)).toBe(true);
      expect(Math.hypot(at.x - villages.find(v => v.faction === faction)!.x,
        at.z - villages.find(v => v.faction === faction)!.z)).toBeLessThan(WAREHOUSE_RANGE + 10);
    }
  });
  it('仓库和商人、导师、任务板分开站位，避免两个固定 NPC 重叠', () => {
    const map = generateMap(MAP_SIZE);
    for (const { faction, x, z } of villagePositions(MAP_SIZE)) {
      const at = warehousePosition(map.size, faction);
      expect(Math.hypot(at.x - x, at.z - z)).toBeGreaterThan(3);
    }
  });
  it('从村庄中心能走到仓库管理员身边，不会被建筑挡住', () => {
    const map = generateMap(MAP_SIZE);
    for (const village of villagePositions(MAP_SIZE)) {
      const at = warehousePosition(map.size, village.faction);
      const path = new Pathfinder(map).findPath(village.x, village.z, at.x, at.z);
      expect(path, village.faction).not.toBeNull();
    }
  });
});
