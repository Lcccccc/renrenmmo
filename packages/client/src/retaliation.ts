import {
  AUTO_RETALIATE_IDLE_MS, AUTO_RETALIATE_MANUAL_GRACE_MS, AUTO_RETALIATE_MAX_AGE_MS, AUTO_RETALIATE_RADIUS,
} from '@mmo/shared';
import type { attackProfile, Point, ServerMsg } from '@mmo/shared';

type Profile = ReturnType<typeof attackProfile>;
type Hint = Extract<ServerMsg, { t: 'retaliationHint' }>;
export interface RetaliationTarget extends Point {
  kind: 'player' | 'monster';
  dead: boolean;
  combatRadius: number;
}
export interface RetaliationContext {
  now: number;
  serverNow: number;
  targetSeq: number;
  self: Point;
  busy: boolean;
  alive: boolean;
  foreground: boolean;
  targetId: number;
}

/** 只决定反击资格和有限追击的落点，不碰 DOM、网络、伤害或角色位置。 */
export class Retaliation {
  enabled = true;
  private automaticTarget = 0;
  private anchor: Point | null = null;
  private lastActivityAt = -Infinity;
  private manualUntil = -Infinity;
  private afterServerTime = -Infinity;

  constructor(
    private readonly lineOfSight: (ax: number, az: number, bx: number, bz: number) => boolean,
    private readonly canStand: (x: number, z: number) => boolean,
  ) {}

  get active(): boolean { return this.automaticTarget !== 0; }

  reset(serverNow: number): void {
    this.automaticTarget = 0;
    this.anchor = null;
    this.lastActivityAt = -Infinity;
    // 切换开关等重置不能缩短仍未过去的手动保护期。
    this.afterServerTime = Math.max(this.afterServerTime, serverNow);
  }

  manual(now: number, serverNow: number): void {
    // 保护期内发生的受击即使迟到，也不能在保护期结束后补选敌。
    this.reset(serverNow + AUTO_RETALIATE_MANUAL_GRACE_MS);
    this.manualUntil = now + AUTO_RETALIATE_MANUAL_GRACE_MS;
  }

  finish(now: number): void {
    if (this.active) this.lastActivityAt = now;
    this.automaticTarget = 0;
  }

  tryStart(hint: Hint, context: RetaliationContext, target: RetaliationTarget | undefined, profile: Profile): boolean {
    const { now, serverNow, targetSeq, self, busy, alive, foreground, targetId } = context;
    if (!this.enabled || this.active || !alive || busy || !foreground || targetId || now < this.manualUntil ||
      !target || target.kind !== 'monster' || target.dead || !this.canStand(self.x, self.z) ||
      !Number.isSafeInteger(hint.from) || hint.from <= 0 || hint.targetSeq !== targetSeq ||
      !Number.isFinite(hint.time) || hint.time <= this.afterServerTime ||
      Math.abs(serverNow - hint.time) > AUTO_RETALIATE_MAX_AGE_MS) return false;

    if (now - this.lastActivityAt >= AUTO_RETALIATE_IDLE_MS) this.anchor = null;
    this.anchor ??= { x: self.x, z: self.z };
    // 够不着的攻击者仍算本轮受击，不能等六秒就悄悄把追击起点向外挪。
    this.lastActivityAt = now;
    if (!this.destination(self, target, profile, false)) return false;
    this.automaticTarget = hint.from;
    return true;
  }

  /** null 表示应放弃。只用直线可达的落点，防止寻路为绕障碍而走出反击范围。 */
  destination(self: Point, target: RetaliationTarget, profile: Profile, moving: boolean): Point | null {
    const anchor = this.anchor;
    if (!anchor || target.kind !== 'monster' || target.dead || !this.canStand(self.x, self.z) ||
      !this.canStand(target.x, target.z) || !this.inside(self, anchor) ||
      !this.lineOfSight(self.x, self.z, target.x, target.z)) return null;
    const dx = target.x - self.x, dz = target.z - self.z, distance = Math.hypot(dx, dz);
    if (!moving && distance <= profile.holdRange + target.combatRadius) return { x: self.x, z: self.z };
    const travel = Math.max(0, distance - profile.stopRange - target.combatRadius);
    const scale = distance > 0 ? travel / distance : 0;
    const point = { x: self.x + dx * scale, z: self.z + dz * scale };
    return this.inside(point, anchor) && this.canStand(point.x, point.z) &&
      this.lineOfSight(self.x, self.z, point.x, point.z) ? point : null;
  }

  private inside(point: Point, anchor: Point): boolean {
    return Math.hypot(point.x - anchor.x, point.z - anchor.z) <= AUTO_RETALIATE_RADIUS + 1e-6;
  }
}
