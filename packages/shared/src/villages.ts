import { valleyLayout } from './worldLayout';
import { insideCapitalCity } from './capital';
import { LEGACY_MAP_SIZE, MAP_SIZE, VALLEY_V12_SIZE, SAFE_ZONE_RADIUS } from './constants';
import type { Point } from './pathfinding';

export const FACTIONS = ['stonewatch', 'tidebound'] as const;
export type Faction = typeof FACTIONS[number];

export const FACTION_NAMES: Record<Faction, string> = { stonewatch: '石溪守望', tidebound: '晨潮同盟' };
export const CAPITAL_NAME = '归桥城';
export const VILLAGE_NAMES: Record<Faction, string> = { stonewatch: CAPITAL_NAME, tidebound: CAPITAL_NAME };

export function isFaction(value: unknown): value is Faction {
  return typeof value === 'string' && Object.hasOwn(FACTION_NAMES, value);
}

export interface Village extends Point {
  faction: Faction;
  name: string;
}

function oldVillagePosition(size: number, faction: Faction): Village {
  const center = Math.floor(size / 2);
  if (size === MAP_SIZE || size === VALLEY_V12_SIZE) {
    return { faction, name: faction === 'stonewatch' ? '石溪村' : '晨渡村',
      x: valleyLayout(size, true).homes[faction], z: center };
  }
  return { faction, name: faction === 'stonewatch' ? '石溪村' : '晨渡村',
    x: faction === 'tidebound' && size >= LEGACY_MAP_SIZE ? LEGACY_MAP_SIZE - 17 : center, z: center };
}

/** 当前标准地图只有一座位于河谷中央的主城，两脉共用同一处出生与安全区。 */
export function villagePosition(size: number, faction: Faction): Village {
  if (size === MAP_SIZE) {
    return { faction, name: CAPITAL_NAME, x: Math.floor(size / 2), z: Math.floor(size / 2) };
  }
  return oldVillagePosition(size, faction);
}

/** 旧双村地图与迁移链仍按原来的东西两岸位置重建，不能跟随主城并城改变。 */
export function legacyVillagePosition(size: number, faction: Faction): Village {
  return oldVillagePosition(size, faction);
}

export function villagePositions(size: number): Village[] {
  const factions = size >= LEGACY_MAP_SIZE ? FACTIONS : [FACTIONS[0]];
  return factions.map((faction) => villagePosition(size, faction));
}

export function legacyVillagePositions(size: number): Village[] {
  const factions = size >= LEGACY_MAP_SIZE ? FACTIONS : [FACTIONS[0]];
  return factions.map((faction) => legacyVillagePosition(size, faction));
}

/** 并城后两脉共用一处主城，按坐标去重，避免服务 NPC、地毯和地图标记重复绘制。 */
export function serviceVillages(size: number): Village[] {
  const seen = new Set<string>();
  return villagePositions(size).filter((village) => {
    const key = `${village.x}:${village.z}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** 归桥城各服务点统一使用一套坐标，不随玩家阵营镜像出第二套 NPC。 */
export function capitalServicePoint(size: number): boolean {
  return size === MAP_SIZE;
}

/** 用格子中心判断，和怪物寻路标为不可走的格子完全一致。 */
export function villageAt(villages: readonly Village[], x: number, z: number): Village | undefined {
  const cellX = Math.floor(x) + 0.5;
  const cellZ = Math.floor(z) + 0.5;
  return villages.find((village) => (village.name === CAPITAL_NAME && insideCapitalCity(cellX, cellZ))
    || Math.hypot(cellX - village.x, cellZ - village.z) < SAFE_ZONE_RADIUS);
}

export interface VillageCombatant extends Point { faction?: Faction }

/** 归桥城城约庇护所有进城者；旧小图仍按原来的本阵营村庄判定。 */
export function protectedVillage(villages: readonly Village[], player: VillageCombatant): Village | undefined {
  const village = villageAt(villages, player.x, player.z);
  if (!village) return undefined;
  if (village.name === CAPITAL_NAME) return { ...village, faction: player.faction ?? village.faction };
  return player.faction && village.faction === player.faction ? village : undefined;
}

export type VillagePvpProblem = 'protectedTarget' | 'protectedBorder';

/** 只判断城约/村庄保护；敌对关系、单挑授权、射程和视线由调用方继续校验。 */
export function villagePvpProblem(
  villages: readonly Village[], attacker: VillageCombatant, target: VillageCombatant,
): VillagePvpProblem | null {
  if (protectedVillage(villages, target)) return 'protectedTarget';
  const home = protectedVillage(villages, attacker);
  if (home && (home.name === CAPITAL_NAME || !villageAt(villages, target.x, target.z))) return 'protectedBorder';
  return null;
}