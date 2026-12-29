import type { CellRect } from './map';
import type { Point } from './pathfinding';

export type CapitalGateSide = 'north' | 'south' | 'east' | 'west';

export interface CapitalGate extends CellRect {
  side: CapitalGateSide;
  name: string;
}

export interface CapitalTower extends CellRect {
  corner: boolean;
  side?: CapitalGateSide;
}

/**
 * 归桥城是整张标准地图唯一的主城：一圈真正围合的石质城墙、四座门楼、
 * 十二座角楼/门侧塔，以及墙内围绕十字街布置的八栋可进入商铺。
 * 坐标已经按 724 格标准地图的 362 城心换算成绝对格子。
 */
export const CAPITAL_CITY = {
  center: { x: 362, z: 362 },
  /** 城墙外轮廓，正好围住 96×64 的城址。 */
  outer: { x: 314, z: 330, w: 96, d: 64 },
  /** 墙内可行走范围，安全区与建筑排布都以这里为准。 */
  inner: { x: 316, z: 332, w: 92, d: 60 },
  /** 城墙、塔楼外留出的石板裙边，遮挡零散草木和旧河道。 */
  ground: { x: 308, z: 324, w: 108, d: 76 },
  wallHeight: 5.6,
  towerHeight: 8.4,
  gateHeight: 8.2,
  /** 四门各留 10 格宽的门洞，对准东西与南北两条主街。 */
  gates: [
    { side: 'north', name: '望河门', x: 357, z: 330, w: 10, d: 2 },
    { side: 'south', name: '迎炬门', x: 357, z: 392, w: 10, d: 2 },
    { side: 'west', name: '石溪门', x: 314, z: 357, w: 2, d: 10 },
    { side: 'east', name: '晨渡门', x: 408, z: 357, w: 2, d: 10 },
  ] as const satisfies readonly CapitalGate[],
  /** 八段实体墙，门洞处断开；由客户端 cityWalls 统一建模。 */
  wallSegments: [
    { x: 314, z: 330, w: 43, d: 2 },
    { x: 367, z: 330, w: 43, d: 2 },
    { x: 314, z: 392, w: 43, d: 2 },
    { x: 367, z: 392, w: 43, d: 2 },
    { x: 314, z: 330, w: 2, d: 27 },
    { x: 314, z: 367, w: 2, d: 27 },
    { x: 408, z: 330, w: 2, d: 27 },
    { x: 408, z: 367, w: 2, d: 27 },
  ] as const satisfies readonly CellRect[],
  /** 四座转角楼与八座门侧塔。 */
  towers: [
    { x: 312, z: 328, w: 5, d: 5, corner: true },
    { x: 407, z: 328, w: 5, d: 5, corner: true },
    { x: 312, z: 391, w: 5, d: 5, corner: true },
    { x: 407, z: 391, w: 5, d: 5, corner: true },
    { x: 352, z: 328, w: 5, d: 6, corner: false, side: 'north' },
    { x: 367, z: 328, w: 5, d: 6, corner: false, side: 'north' },
    { x: 352, z: 390, w: 5, d: 6, corner: false, side: 'south' },
    { x: 367, z: 390, w: 5, d: 6, corner: false, side: 'south' },
    { x: 312, z: 352, w: 6, d: 5, corner: false, side: 'west' },
    { x: 312, z: 367, w: 6, d: 5, corner: false, side: 'west' },
    { x: 406, z: 352, w: 6, d: 5, corner: false, side: 'east' },
    { x: 406, z: 367, w: 6, d: 5, corner: false, side: 'east' },
  ] as const satisfies readonly CapitalTower[],
  /** 城内八栋房子按城门、主街和四条坊巷重新排布，全部保留原 houseId 以复用外观与室内模型。 */
  houses: {
    stonewatch_northwest: { x: 327, z: 338 },
    stonewatch_north: { x: 339, z: 338 },
    tidebound_northeast: { x: 369, z: 337 },
    tidebound_northwest: { x: 382, z: 338 },
    stonewatch_southwest: { x: 322, z: 349 },
    tidebound_southeast: { x: 397, z: 349 },
    stonewatch_southeast: { x: 334, z: 378 },
    tidebound_southwest: { x: 380, z: 378 },
  } as const satisfies Record<string, Point>,
  /** 每栋房子的门面招牌；铁匠炉与铁匠都设在西北角的铁匠铺屋里。 */
  shopNames: {
    stonewatch_northwest: '铁匠铺',
    stonewatch_north: '训练所',
    tidebound_northeast: '仓廪',
    tidebound_northwest: '悬赏所',
    stonewatch_southwest: '河市商栈',
    tidebound_southeast: '东市货栈',
    stonewatch_southeast: '南街药铺',
    tidebound_southwest: '南街酒馆',
  } as const satisfies Record<string, string>,
  /** 交互 NPC 都站在各自商铺屋内，玩家需要进门才能交谈和办事。 */
  servicePoints: {
    merchant: { x: 325.5, z: 351.5 },
    warehouse: { x: 372.5, z: 340.5 },
    mentor: { x: 342.5, z: 340.5 },
    contractBoard: { x: 384.5, z: 339.5 },
    bountyOfficer: { x: 385.5, z: 340.5 },
  } as const satisfies Record<string, Point>,
  /** 城心初火台：唯一出生点北侧的火台，留存余烬之夜后重燃的第一堆火。 */
  firstFlame: { x: 361, z: 356, w: 2, d: 2 } as const,
  /** 城门内外的街口石灯柱，既作夜景也把十字主街的轴线点出来。 */
  lanterns: [
    { x: 350.5, z: 350.5 },
    { x: 373.5, z: 350.5 },
    { x: 350.5, z: 373.5 },
    { x: 373.5, z: 373.5 },
  ] as const satisfies readonly Point[],
} as const;

export const CAPITAL_SHOP_TOTAL = Object.keys(CAPITAL_CITY.shopNames).length;

/** 任意世界坐标是否落在归桥城墙围合范围内（含门洞和城墙本身）。 */
export function insideCapitalCity(x: number, z: number): boolean {
  const { outer } = CAPITAL_CITY;
  return x >= outer.x && x < outer.x + outer.w && z >= outer.z && z < outer.z + outer.d;
}

/** 城址石板裙边范围：地形贴图和植被都避让，不能把主城长回草坪或杂草。 */
export function insideCapitalGround(x: number, z: number): boolean {
  const { ground } = CAPITAL_CITY;
  return x >= ground.x && x < ground.x + ground.w && z >= ground.z && z < ground.z + ground.d;
}