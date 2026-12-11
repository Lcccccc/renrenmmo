import { describe, expect, it, vi } from 'vitest';
import {
  CLIENT_MOVE_DISTANCE, CLIENT_QUEST_INTERACTION_RANGE, emptyMap, FACTIONS, generateMap, isValidMoveTarget,
  mentorPosition, Pathfinder,
} from '@mmo/shared';
import type { GameMap, Point } from '@mmo/shared';
import { LocalPlayer } from '../src/localPlayer';
import { QuestNavigation } from '../src/questNavigation';
import { QuestView } from '../src/questView';

function setup(map: GameMap, from: Point) {
  const local = new LocalPlayer(map), pathfinder = new Pathfinder(map), navigation = new QuestNavigation(pathfinder);
  local.place(from.x, from.z);
  const orders: Point[] = [], steps: Point[] = [];
  const move = vi.fn((x: number, z: number) => {
    expect(Math.hypot(x - local.x, z - local.z)).toBeLessThanOrEqual(CLIENT_MOVE_DISTANCE);
    expect(isValidMoveTarget(map, local.x, local.z, x, z)).toBe(true);
    orders.push({ x, z });
    return local.requestMove(x, z);
  });
  const finish = () => {
    let result: ReturnType<QuestNavigation['update']> = 'idle';
    for (let i = 0; i < 12_000 && navigation.active; i++) {
      local.update(.05, i * 50);
      steps.push({ x: local.x, z: local.z });
      result = navigation.update(local, local.hasMovement, move);
    }
    expect(result).toBe('arrived'); expect(navigation.active).toBe(false);
  };
  return { local, pathfinder, navigation, orders, steps, move, finish };
}

describe('任务分段导航', () => {
  it.each([20, 56, 80, 180])('距离 %i 米也只发合法的普通移动，站定到达后才完成', distance => {
    const s = setup(emptyMap(256), { x: 20.5, z: 40.5 }), target = { x: 20.5 + distance, z: 40.5 };
    expect(s.navigation.start(s.local, target, s.move)).toBe('moving');
    for (let i = 0; i < 100; i++) expect(s.navigation.update(s.local, s.local.hasMovement, s.move)).toBe('moving');
    expect(s.move).toHaveBeenCalledTimes(1);
    s.finish();
    expect(Math.hypot(s.local.x - target.x, s.local.z - target.z)).toBeLessThan(CLIENT_QUEST_INTERACTION_RANGE);
    if (distance > CLIENT_MOVE_DISTANCE) expect(s.orders.length).toBeGreaterThan(1);
  });

  it('路线先绕墙再分段，目标方向上的直线截点不可走时也能到达', () => {
    const map = emptyMap(256);
    for (let z = 15; z < 80; z++) map.blocked[z * map.size + 70] = 1;
    const target = { x: 125.5, z: 50.5 }, s = setup(map, { x: 15.5, z: 50.5 });
    expect(s.pathfinder.lineOfSight(s.local.x, s.local.z, target.x, target.z)).toBe(false);
    expect(s.navigation.start(s.local, target, s.move)).toBe('moving'); s.finish();
    expect(s.steps.some(point => point.z < 15 || point.z >= 80)).toBe(true);
    expect(s.steps.every(point => map.blocked[Math.floor(point.z) * map.size + Math.floor(point.x)] === 0)).toBe(true);
    expect(s.pathfinder.lineOfSight(s.local.x, s.local.z, target.x, target.z)).toBe(true);
  });

  it.each(FACTIONS)('%s 能从另一岸导航回本村导师', faction => {
    const map = generateMap(20261127), target = mentorPosition(map.size, faction);
    const s = setup(map, mentorPosition(map.size, faction === 'stonewatch' ? 'tidebound' : 'stonewatch'));
    expect(s.navigation.start(s.local, target, s.move)).toBe('moving'); s.finish();
    expect(s.orders.length).toBeGreaterThan(1);
    expect(Math.hypot(s.local.x - target.x, s.local.z - target.z)).toBeLessThan(CLIENT_QUEST_INTERACTION_RANGE);
  });

  it('在导师附近已有移动时，先停止旧路线再完成导航', () => {
    const s = setup(emptyMap(256), { x: 20.5, z: 40.5 });
    s.local.requestMove(40.5, 40.5);
    expect(s.navigation.start(s.local, { x: 21.5, z: 40.5 }, s.move)).toBe('moving');
    expect(s.orders).toEqual([{ x: 20.5, z: 40.5 }]);
    expect(s.navigation.update(s.local, s.local.hasMovement, s.move)).toBe('moving');
    s.finish(); expect(s.local.x).toBe(20.5);
  });

  it('整条路线不可达时不移动，并清除之前的后续路段', () => {
    const map = emptyMap(128);
    for (let z = 0; z < map.size; z++) map.blocked[z * map.size + 70] = 1;
    const s = setup(map, { x: 10.5, z: 40.5 });
    s.navigation.start(s.local, { x: 60.5, z: 40.5 }, s.move); s.move.mockClear();
    expect(s.navigation.start(s.local, { x: 100.5, z: 40.5 }, s.move)).toBe('unreachable');
    expect(s.navigation.active).toBe(false); expect(s.move).not.toHaveBeenCalled();
  });

  it('首段或下一段被移动校验拒绝后不再重发', () => {
    const s = setup(emptyMap(256), { x: 20.5, z: 40.5 }), target = { x: 180.5, z: 40.5 }, reject = vi.fn(() => false);
    expect(s.navigation.start(s.local, target, reject)).toBe('rejected');
    expect(s.navigation.update(s.local, false, reject)).toBe('idle'); expect(reject).toHaveBeenCalledTimes(1);
    s.navigation.start(s.local, target, s.move);
    s.local.place(s.orders[0].x, s.orders[0].z);
    expect(s.navigation.update(s.local, false, reject)).toBe('rejected');
    for (let i = 0; i < 100; i++) expect(s.navigation.update(s.local, false, reject)).toBe('idle');
    expect(reject).toHaveBeenCalledTimes(2);
  });

  it('取消、换目标和未到路段终点就停止，都不会偷偷恢复旧导航', () => {
    const s = setup(emptyMap(256), { x: 20.5, z: 40.5 });
    s.navigation.start(s.local, { x: 200.5, z: 40.5 }, s.move);
    s.navigation.clear(); s.local.place(75.5, 40.5);
    expect(s.navigation.update(s.local, false, s.move)).toBe('idle'); expect(s.move).toHaveBeenCalledTimes(1);
    s.navigation.start(s.local, { x: 100.5, z: 40.5 }, s.move);
    s.local.place(80, 40.5);
    expect(s.navigation.update(s.local, false, s.move)).toBe('interrupted');
    expect(s.navigation.active).toBe(false);
    expect(s.navigation.update(s.local, false, s.move)).toBe('idle');
    s.navigation.start(s.local, { x: 60.5, z: 40.5 }, s.move); s.finish();
    expect(s.local.x).toBeLessThan(63);
  });
});

/** 不创建 WebGL 场景，保留真实导航和预测，用于验证日志提示与对话触发时机。 */
function viewSetup(map: GameMap, origin: Point, target: Point, reject = false) {
  const s = setup(map, origin), view: QuestView = Object.create(QuestView.prototype);
  const dialog = { close: vi.fn(), show: vi.fn(), open: false }, notice = { hidden: true, textContent: '', scrollIntoView: vi.fn() };
  Object.assign(view, {
    navigation: s.navigation, pathfinder: s.pathfinder, move: reject ? () => false : s.move,
    pendingVisit: null, x: origin.x, z: origin.z, landmarks: [{ ...target, kind: 'mentor', pickId: -20 }],
    dialog, navigationNotice: notice, mentorPoint: target, boardPoint: target, state: null,
    mentor: { update: vi.fn(), say: vi.fn() }, officer: { update: vi.fn(), say: vi.fn() }, officerPoint: target,
    renderActions: vi.fn(), hint: { textContent: '' },
    content: {}, toggle: { setAttribute: vi.fn() }, toggleLabel: {}, hud: { quest: { scrollTop: 0 } },
  });
  return { ...s, view, dialog, notice };
}

describe('日志导航反馈', () => {
  it('80 米导航经过中间段时不打开对话，到达导师并站定后才打开', () => {
    const s = viewSetup(emptyMap(256), { x: 20.5, z: 40.5 }, { x: 100.5, z: 40.5 });
    expect(s.view.select(-20)).toBe(true);
    for (let i = 0; i < 1000 && !s.dialog.show.mock.calls.length; i++) {
      s.local.update(.05, i * 50);
      s.view.update(s.local.x, s.local.z, i * 50, false, .05, s.local.hasMovement);
      if (s.local.x < 98) expect(s.dialog.show).not.toHaveBeenCalled();
    }
    expect(s.dialog.show).toHaveBeenCalledExactlyOnceWith('mentor');
    expect(Reflect.get(s.view, 'pendingVisit')).toBeNull(); expect(s.navigation.active).toBe(false);
  });

  it.each([false, true])('寻路失败或移动被拒绝（拒绝=%s）时清除等待并显示原因', reject => {
    const map = emptyMap(128);
    if (!reject) for (let z = 0; z < map.size; z++) map.blocked[z * map.size + 70] = 1;
    const s = viewSetup(map, { x: 20.5, z: 40.5 }, { x: 100.5, z: 40.5 }, reject);
    expect(s.view.select(-20)).toBe(true);
    expect(s.navigation.active).toBe(false); expect(Reflect.get(s.view, 'pendingVisit')).toBeNull();
    expect(s.notice.hidden).toBe(false); expect(s.notice.textContent).toContain(reject ? '无法开始' : '找不到');
    s.view.update(20.5, 40.5, 0, false, .05, false);
    expect(s.notice.hidden).toBe(false); expect(s.dialog.show).not.toHaveBeenCalled();
    s.view.interrupt(); expect(s.notice.hidden).toBe(true);
  });

  it.each(['interrupt', 'death'] as const)('%s 后不续行、不自动弹出对话', reason => {
    const s = viewSetup(emptyMap(256), { x: 20.5, z: 40.5 }, { x: 100.5, z: 40.5 });
    s.view.select(-20);
    if (reason === 'interrupt') s.view.interrupt();
    else s.view.update(20.5, 40.5, 0, true, .05, true);
    s.local.place(s.orders[0].x, s.orders[0].z);
    s.view.update(s.local.x, s.local.z, 1, false, .05, false);
    expect(s.move).toHaveBeenCalledTimes(1); expect(s.dialog.show).not.toHaveBeenCalled();
    expect(s.navigation.active).toBe(false); expect(Reflect.get(s.view, 'pendingVisit')).toBeNull();
  });
});
