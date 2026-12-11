import { expect, it } from 'vitest';
import { generateMap, patrolSites, villagePositions } from '@mmo/shared';
import { bossStatusRelevant } from '../src/game';

const map = generateMap(20261127);
const bridge = patrolSites(map).middleBridge;

it('离中桥 30 米内才显示首领栏，两村里不显示', () => {
  expect(bossStatusRelevant(bridge.x, bridge.z, bridge, false)).toBe(true);
  expect(bossStatusRelevant(bridge.x - 29.9, bridge.z, bridge, false)).toBe(true);
  expect(bossStatusRelevant(bridge.x - 30.1, bridge.z, bridge, false)).toBe(false);
  for (const village of villagePositions(map.size)) {
    expect(bossStatusRelevant(village.x, village.z, bridge, false)).toBe(false);
  }
});

it('与巨龙交战时不管离多远都显示', () => {
  const village = villagePositions(map.size)[0]!;
  expect(bossStatusRelevant(village.x, village.z, bridge, true)).toBe(true);
});
