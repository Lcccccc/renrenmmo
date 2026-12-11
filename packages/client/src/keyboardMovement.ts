import type { Point } from '@mmo/shared';

type MoveKey = 'KeyW' | 'KeyA' | 'KeyS' | 'KeyD' | 'KeyQ' | 'KeyE';
const LOOK_AHEAD = 4;
const RENEW_DISTANCE = 1.5;
const RENEW_INTERVAL_MS = 150;
const HEADING_CHANGE = 8 * Math.PI / 180;

export function isMoveKey(code: string): code is MoveKey {
  return code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
    code === 'KeyQ' || code === 'KeyE';
}

/** 只保存键盘意图；位置和碰撞仍由现有的 moveTo 路线处理。 */
export class KeyboardMovement {
  private readonly held = new Set<MoveKey>();
  private yielded = false;

  get active(): boolean { return this.held.size > 0 && !this.yielded; }

  press(code: MoveKey): boolean {
    if (this.held.has(code)) return false;
    this.held.add(code);
    return true;
  }

  release(code: MoveKey): boolean {
    if (!this.held.delete(code)) return false;
    if (this.held.size === 0) this.yielded = false;
    return true;
  }

  /** 点击接管后，必须先松开原有按键才能重新使用键盘。 */
  yieldToPointer(): boolean {
    const wasActive = this.active;
    if (this.held.size) this.yielded = true;
    return wasActive;
  }

  clear(): boolean {
    const wasActive = this.active;
    this.held.clear();
    this.yielded = false;
    return wasActive;
  }

  /** 镜头水平朝向决定屏幕上下左右；Q/E 分别等同于 W+A/W+D，斜向不会加速。 */
  direction(cameraYawDegrees: number): Point | null {
    if (!this.active) return null;
    const forward = Number(this.held.has('KeyW') || this.held.has('KeyQ') || this.held.has('KeyE')) -
      Number(this.held.has('KeyS'));
    const right = Number(this.held.has('KeyD') || this.held.has('KeyE')) -
      Number(this.held.has('KeyA') || this.held.has('KeyQ'));
    const length = Math.hypot(forward, right);
    if (!length) return null;
    const yaw = cameraYawDegrees * Math.PI / 180;
    return {
      x: (-Math.sin(yaw) * forward + Math.cos(yaw) * right) / length,
      z: (-Math.cos(yaw) * forward - Math.sin(yaw) * right) / length,
    };
  }
}

/** 无法短距离绕行时，退回到障碍前的直线落点。 */
export function straightMoveGoal(
  from: Point, direction: Point,
  lineOfSight: (ax: number, az: number, bx: number, bz: number) => boolean,
): Point | null {
  const at = (distance: number): Point => ({ x: from.x + direction.x * distance, z: from.z + direction.z * distance });
  const far = at(LOOK_AHEAD);
  if (lineOfSight(from.x, from.z, far.x, far.z)) return far;
  let clear = 0, blocked = LOOK_AHEAD;
  for (let i = 0; i < 8; i++) {
    const distance = (clear + blocked) / 2;
    const point = at(distance);
    if (lineOfSight(from.x, from.z, point.x, point.z)) clear = distance;
    else blocked = distance;
  }
  const distance = clear - 0.05;
  return distance >= 0.15 ? at(distance) : null;
}

/** 持续方向输入沿附近路径绕障；不能为了输入沿长墙大幅迂回。 */
export function directionalMovePlan(
  from: Point, direction: Point, findPath: (x: number, z: number) => Point[] | null,
  lineOfSight: (ax: number, az: number, bx: number, bz: number) => boolean,
): { goal: Point; path: Point[] } | null {
  const ahead = { x: from.x + direction.x * LOOK_AHEAD, z: from.z + direction.z * LOOK_AHEAD };
  const perpendicular = { x: -direction.z, z: direction.x };
  for (const lateral of [0, 1, -1, 2, -2]) {
    const goal = {
      x: ahead.x + perpendicular.x * lateral,
      z: ahead.z + perpendicular.z * lateral,
    };
    const path = findPath(goal.x, goal.z);
    if (!path) continue;
    let length = 0;
    for (let i = 1; i < path.length; i++)
      length += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
    if (length <= LOOK_AHEAD * 2) return { goal, path };
  }
  const goal = straightMoveGoal(from, direction, lineOfSight);
  const path = goal && findPath(goal.x, goal.z);
  return goal && path ? { goal, path } : null;
}

/** 接近或跳过短目标时续行，镜头改向时按 150 毫秒节流。 */
export function shouldRefreshKeyboardGoal(
  lastGoal: Point | null, lastDirection: Point | null, lastAt: number,
  from: Point, direction: Point, now: number, keyChanged = false,
): boolean {
  if (now - lastAt < RENEW_INTERVAL_MS) return false;
  if (!lastGoal || !lastDirection) return true;
  const delta = Math.atan2(
    lastDirection.x * direction.z - lastDirection.z * direction.x,
    lastDirection.x * direction.x + lastDirection.z * direction.z,
  );
  if (keyChanged && Math.abs(delta) > 1e-3) return true;
  const remainingX = lastGoal.x - from.x, remainingZ = lastGoal.z - from.z;
  // 跳跃可能越过四米短目标；目标在身后时不能再等“接近目标”才续跑。
  return Math.abs(delta) >= HEADING_CHANGE || remainingX * direction.x + remainingZ * direction.z <= 0 ||
    Math.hypot(remainingX, remainingZ) <= RENEW_DISTANCE;
}
