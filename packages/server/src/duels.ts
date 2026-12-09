import { DUEL_BREAK_RANGE, DUEL_DURATION_MS, DUEL_INVITE_COOLDOWN_MS, DUEL_INVITE_MS, duelInvitationProblem } from '@mmo/shared';
import type { DuelEndReason, DuelErrorReason, DuelRequest, DuelState } from '@mmo/shared';
import type { Character, Player } from './entity';

interface Duel {
  id: number;
  players: [Player, Player];
  until: number;
  /** 接受时才记录开局血量；邀请本身不能提供治疗。 */
  startHp?: [number, number];
  frostBefore?: [number | undefined, number | undefined];
  armorBefore?: [number | undefined, number | undefined];
}

interface DuelHost {
  player(id: number): Player | undefined;
  sameParty(a: Player, b: Player): boolean;
  safe(p: Player): boolean;
  visible(a: Player, b: Player): boolean;
  start(p: Player, other: Player): void;
  finish(p: Player, other: Player, now: number): void;
}

/** 同步状态机，不访问存档或网络 I/O；发送仍经过 Connection 的有序队列。 */
export class Duels {
  private nextId = 1;
  private readonly byPlayer = new Map<number, Duel>();
  private readonly sessions = new Set<Duel>();
  private readonly nextInvite = new WeakMap<Player, number>();

  constructor(private readonly host: DuelHost) {}

  request(p: Player, msg: DuelRequest, now: number): void {
    if (p.dead || p.disconnectedUntil !== null) return this.error(p, 'unavailable');
    this.refresh(p.id, now);
    if (msg.t === 'duelInvite') {
      if (now < (this.nextInvite.get(p) ?? 0)) return this.error(p, 'cooldown');
      this.nextInvite.set(p, now + DUEL_INVITE_COOLDOWN_MS);
      this.refresh(msg.targetId, now);
      const other = this.host.player(msg.targetId);
      const problem = this.problem(p, other);
      if (problem) return this.error(p, problem);
      if (this.byPlayer.has(p.id) || this.byPlayer.has(other!.id)) return this.error(p, 'busy');
      const duel: Duel = { id: this.nextId++, players: [p, other!], until: now + DUEL_INVITE_MS };
      this.sessions.add(duel);
      for (const player of duel.players) this.byPlayer.set(player.id, duel);
      this.publish(duel);
      return;
    }
    const duel = this.byPlayer.get(p.id);
    if (!duel || duel.id !== msg.duelId) return this.error(p, 'expired');
    if (msg.t === 'duelReply') {
      if (duel.startHp || duel.players[1] !== p) return this.error(p, 'expired');
      if (!msg.accept) return this.end(duel, 'declined', now);
      const [a, b] = duel.players;
      const problem = this.problem(a, b);
      if (problem) {
        this.end(duel, 'unavailable', now);
        return this.error(p, problem);
      }
      duel.startHp = [a.hp, b.hp];
      duel.frostBefore = [a.frostUntil, b.frostUntil];
      duel.armorBefore = [a.brokenArmorUntil, b.brokenArmorUntil];
      duel.until = now + DUEL_DURATION_MS;
      this.host.start(a, b); this.host.start(b, a);
      this.publish(duel);
    } else if (msg.t === 'duelCancel' && !duel.startHp && duel.players[0] === p) {
      this.end(duel, 'cancelled', now);
    } else if (msg.t === 'duelSurrender' && duel.startHp) {
      this.end(duel, 'surrender', now, this.other(duel, p).id);
    } else this.error(p, 'expired');
  }

  pair(a: number, b: number, now: number): boolean {
    const duel = this.refresh(a, now);
    return !!duel?.startHp && duel === this.byPlayer.get(b) && a !== b;
  }

  /** 接受后即保留对手的视野名额，不依赖玩家是否已经选敌出手。 */
  opponentId(id: number): number {
    const duel = this.byPlayer.get(id);
    return duel?.startHp ? (duel.players[0].id === id ? duel.players[1].id : duel.players[0].id) : 0;
  }

  /** 外人介入时先恢复切磋血量，再由调用方结算真实伤害。主动攻击其他对象也结束切磋。 */
  beforeDamage(a: Character, b: Character, now: number): boolean {
    if (this.pair(a.id, b.id, now)) return true;
    this.interrupt(a.id, 'interrupted', now);
    this.interrupt(b.id, 'interrupted', now);
    return false;
  }

  defeated(winner: Player, loser: Player, now: number): void {
    const duel = this.byPlayer.get(winner.id);
    if (duel?.startHp && duel === this.byPlayer.get(loser.id)) this.end(duel, 'defeated', now, winner.id);
  }

  savedHp(p: Player): number {
    const duel = this.byPlayer.get(p.id);
    const baseline = duel?.startHp?.[duel.players[0] === p ? 0 : 1] ?? 0;
    return p.dead ? 0 : Math.min(p.maxHp, Math.max(p.hp, baseline));
  }

  interrupt(id: number, reason: DuelEndReason, now: number): void {
    const duel = this.byPlayer.get(id);
    if (duel) this.end(duel, reason, now);
  }

  tick(now: number): void { for (const duel of this.sessions) this.refresh(duel.players[0].id, now); }

  private refresh(id: number, now: number): Duel | undefined {
    const duel = this.byPlayer.get(id);
    if (!duel) return;
    const [a, b] = duel.players;
    let reason: DuelEndReason | undefined;
    if (a.disconnectedUntil !== null || b.disconnectedUntil !== null) reason = 'disconnected';
    else if (a.dead || b.dead) reason = 'unavailable';
    else if (this.host.safe(a) || this.host.safe(b)) reason = 'safeZone';
    else if (now >= duel.until) reason = duel.startHp ? 'timeout' : 'expired';
    else if (Math.hypot(a.x - b.x, a.z - b.z) > DUEL_BREAK_RANGE) reason = 'distance';
    if (reason) { this.end(duel, reason, now); return; }
    return duel;
  }

  private problem(a: Player, b: Player | undefined): DuelErrorReason | null {
    if (!b || b.disconnectedUntil !== null) return 'unavailable';
    if (this.host.sameParty(a, b)) return 'blocked';
    const reason = duelInvitationProblem({ ...a, safe: this.host.safe(a) }, { ...b, safe: this.host.safe(b) });
    if (reason) return reason;
    return this.host.visible(a, b) ? null : 'blocked';
  }

  private other(duel: Duel, p: Player): Player { return duel.players[0] === p ? duel.players[1] : duel.players[0]; }

  private publish(duel: Duel): void {
    for (const p of duel.players) {
      const other = this.other(duel, p);
      const state: DuelState = { duelId: duel.id, opponentId: other.id, opponentName: other.name, until: duel.until,
        ...(duel.startHp ? { phase: 'active' as const } : { phase: 'pending' as const, incoming: duel.players[1] === p }) };
      p.conn.send({ t: 'duelState', state });
    }
  }

  private end(duel: Duel, reason: DuelEndReason, now: number, winnerId?: number): void {
    // 先摘掉两侧引用，任何回调与同一 tick 的下一次攻击都看不到旧授权。
    for (const p of duel.players) {
      p.hp = this.savedHp(p);
      this.byPlayer.delete(p.id);
    }
    this.sessions.delete(duel);
    for (const [i, p] of duel.players.entries()) {
      const other = this.other(duel, p);
      if (duel.startHp) {
        p.frostUntil = (duel.frostBefore?.[i] ?? 0) > now ? duel.frostBefore![i] : undefined;
        p.brokenArmorUntil = (duel.armorBefore?.[i] ?? 0) > now ? duel.armorBefore![i] : undefined;
        this.host.finish(p, other, now);
      }
      p.conn.send({ t: 'duelState', state: { phase: 'ended', duelId: duel.id, opponentId: other.id,
        opponentName: other.name, reason, result: winnerId === undefined ? 'cancelled' : winnerId === p.id ? 'win' : 'loss' } });
    }
  }

  private error(p: Player, reason: DuelErrorReason): void { p.conn.send({ t: 'duelError', reason }); }
}
