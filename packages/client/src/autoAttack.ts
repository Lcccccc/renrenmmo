import { AUTO_ATTACK_MANUAL_GRACE_MS, AUTO_ATTACK_SCAN_MS, MONSTER_EVADE_RETRY_MS } from '@mmo/shared';
import type { attackProfile, Point } from '@mmo/shared';

type Profile = ReturnType<typeof attackProfile>;
export interface AutoAttackTarget extends Point {
  kind: 'player' | 'monster';
  dead: boolean;
  combatRadius: number;
}
export interface AutoAttackContext {
  now: number;
  self: Point;
  busy: boolean;
  alive: boolean;
  foreground: boolean;
  selectedId: number;
}

/** 只从射程内选怪物，不产生移动、伤害或自动追击。 */
export class AutoAttack {
  enabled = true;
  private automaticTarget = 0;
  private nextScanAt = -Infinity;
  private manualUntil = -Infinity;
  private readonly rejectedUntil = new Map<number, number>();

  constructor(
    private readonly lineOfSight: (ax: number, az: number, bx: number, bz: number) => boolean,
    private readonly canStand: (x: number, z: number) => boolean,
  ) {}

  get active(): boolean { return this.automaticTarget !== 0; }

  reset(): void {
    this.automaticTarget = 0;
    this.nextScanAt = -Infinity;
    // 重连或切换开关不能缩短手动操作的保护期。
  }

  manual(now: number): void {
    this.reset();
    this.delayAcquire(now);
  }

  /** 手动位移暂缓下一次自动索敌，但不改变当前已选目标的自动攻击模式。 */
  delayAcquire(now: number): void {
    this.manualUntil = Math.max(this.manualUntil, now + AUTO_ATTACK_MANUAL_GRACE_MS);
  }

  finish(): void { this.automaticTarget = 0; }

  /** 服务端拒绝硬脱战怪后，不要每次扫描都重新选它。 */
  reject(id: number, now: number): void {
    this.rejectedUntil.set(id, now + MONSTER_EVADE_RETRY_MS);
    if (this.automaticTarget === id) this.automaticTarget = 0;
  }

  acquire(context: AutoAttackContext, candidates: Iterable<readonly [number, AutoAttackTarget]>, profile: Profile): number {
    const { now, self, busy, alive, foreground, selectedId } = context;
    if (!this.enabled || this.active || !alive || busy || !foreground || selectedId ||
      now < this.manualUntil || now < this.nextScanAt || !this.canStand(self.x, self.z)) return 0;
    this.nextScanAt = now + AUTO_ATTACK_SCAN_MS;
    let chosen = 0, closest = Infinity;
    for (const [id, target] of candidates) {
      if ((this.rejectedUntil.get(id) ?? 0) > now) continue;
      this.rejectedUntil.delete(id);
      if (!Number.isSafeInteger(id) || id <= 0 || !this.inRange(self, target, profile)) continue;
      const distance = Math.max(0, Math.hypot(target.x - self.x, target.z - self.z) - target.combatRadius);
      // 同距离按编号固定选择，快照顺序改变时也不会来回切换。
      if (distance < closest || (distance === closest && id < chosen)) { chosen = id; closest = distance; }
    }
    this.automaticTarget = chosen;
    return chosen;
  }

  inRange(self: Point, target: AutoAttackTarget, profile: Profile): boolean {
    return target.kind === 'monster' && !target.dead &&
      Math.hypot(target.x - self.x, target.z - self.z) <= profile.range + target.combatRadius &&
      this.canStand(self.x, self.z) && this.canStand(target.x, target.z) &&
      this.lineOfSight(self.x, self.z, target.x, target.z);
  }
}
