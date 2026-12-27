import { frostSpeedFactor } from '@mmo/shared';
import {
  MONSTER_AMBIENT, AMBIENT_PATH_BUDGET, AMBIENT_PATH_EXPANSIONS, AMBIENT_PATH_TIMEOUT, AMBIENT_CANDIDATES, mulberry32,
  MEME_MONSTER_ATTACKS, MEME_MONSTER_TUNING, MONSTER_ATTACKS,
  addThreat, chooseThreatTarget, THREAT_ENABLED, THREAT_INITIAL, validThreatIds,
  ATTACK_RANGE,
  MAX_MONSTER_PATHFINDS_PER_TICK,
  MONSTER_CORPSE_MS,
  MONSTER_LEASH_RADIUS,
  MONSTER_LOSE_RADIUS,
  MONSTER_RECOVERY,
  MONSTER_THINK_MS,
  setPath,
  stepMover,
  TICK_MS,
  TICK_RATE,
} from '@mmo/shared';
import type { MemeAttackStyle, Pathfinder, Point } from '@mmo/shared';
import type { Character, Monster, Player } from './entity';
import { MonsterSeparation } from './separation';
import { MonsterRespawns } from './monsterRespawns';
import { clearThreat, forgetThreat } from './threat';

/** 同一只怪物两次追击寻路的最小间隔。 */
const REPATH_MS = 300;
/** 目标离当前追击路径的终点超过这个距离时，重新寻路。 */
const REPATH_DISTANCE = 1;
/** 追击寻路的展开上限。目标都在附近，用不着搜很远。 */
const CHASE_PATH_EXPANSIONS = 1500;
/** 同一对怪物和玩家之间没有可用追击路线时，暂缓重复搜索。 */
const UNREACHABLE_RETRY_MS = 2000;
/** 回到离出生位置这么近就算到家。 */
const HOME_DISTANCE = 0.6;
const DT = 1 / TICK_RATE;
const THINK_TICKS = Math.max(1, Math.round(MONSTER_THINK_MS / TICK_MS));
/** 没有梗怪机制的怪物和分身用的空出手方式。 */
const NO_STYLE: MemeAttackStyle = {};
/** 巨龙不走这套普通怪轮换，留一段空招式兜底。 */
const NO_ROTATION: readonly MemeAttackStyle[] = [NO_STYLE];

/** 怪物 AI 需要世界提供的能力。 */
export interface AiHost {
  readonly pathfinder: Pathfinder;
  /** 怪物视野（所在格和周围 8 格）里活着的玩家。返回的数组在下一次调用时会被复用。 */
  playersNear(m: Monster): readonly Player[];
  findPlayer(id: number): Player | undefined;
  inSafeZone(x: number, z: number): boolean;
  /** 命中返回实际扣血量，未命中返回 false；梗怪按它结算吸血。 */
  dealDamage(attacker: Character, target: Character, amount: number, now: number, fx?: { crit?: true }): number | false;
  healed(m: Monster, amount: number): void;
  /** 命中后的黏糊和孢子：复用寒霜减速，只影响普通移动速度。 */
  slowed(p: Player, until: number, now: number): void;
  /** 范围出手：以 center 为中心，打到这个半径内的所有玩家；没有实现时按单体结算。 */
  areaDamage?(m: Monster, center: Point, radius: number, damage: number, now: number,
    fx: { crit?: true } | undefined, slowMs: number): void;
  /** 怪物的位置变了，更新 AOI 并通知视野变化。 */
  moved(m: Monster): void;
  /** 把怪物移出 AOI，周围的玩家收到 leave。 */
  hide(m: Monster): void;
  /** 把怪物放进 AOI，周围的玩家收到 enter。 */
  show(m: Monster): void;
  /** 在候选位置检查实际玩家和怪物占用，不能使用限额后的观察者名单。 */
  canRespawn(m: Monster, point: Point): boolean;
  /** 怪物的攻击目标变了，通知能看到它的连接；previousId 是换之前的那个。 */
  targetChanged(m: Monster, previousId: number): void;
  /** 稀有精英复活到世界后由世界发全图公告；没有实现时静默。 */
  rareSpawned?(m: Monster): void;
  /** 梗怪第一次锁住玩家时喊台词；没有实现时静默。 */
  memeAggroed?(m: Monster): void;
  /** 退退退血量见底掉头返家；没有实现时静默。 */
  memeFled?(m: Monster): void;
  /** 梗怪的特殊出手喊一句话，由世界按节流发给附近的玩家；没有实现时静默。 */
  memeStrike?(m: Monster, text: string): void;
  /** 梗怪刷新位重生前重新抽一只，由世界换名字、机制和数值；没有实现时沿用原怪。 */
  memeReroll?(m: Monster): void;
}

/**
 * 怪物的行为：闲逛、巡逻、发现玩家、追击、攻击、脱战回家、死亡和重生。
 * 全部是同步计算，每个 tick 由世界调用一次 update。
 */
export class MonsterAi {
  /** 累计的怪物寻路次数。 */
  pathfinds = 0;
  private pathBudget = 0;
  private readonly separation = new MonsterSeparation();
  private readonly respawns: MonsterRespawns;
  private readonly unreachableUntil = new WeakMap<Monster, WeakMap<Player, number>>();

  private readonly ambient = new WeakMap<Monster, { random: () => number; next: number; started: number; points: Point[]; index: number }>();
  private cursor = 0;
  constructor(private readonly host: AiHost, private readonly seed = 0) {
    this.respawns = new MonsterRespawns(seed);
  }

  private activity(m: Monster, now: number) {
    let state = this.ambient.get(m);
    if (!state) {
      const random = mulberry32(this.seed ^ Math.imul(m.id, 0x9e3779b9) ^ Math.imul(Math.floor(m.homeX * 100), 31) ^ Math.floor(m.homeZ * 100));
      state = { random, next: now + 1000 + random() * 4000, started: now, points: [], index: 0 };
      this.ambient.set(m, state);
    }
    return state;
  }

  private rest(m: Monster, now: number): void {
    if (m.monsterKind === 'ancientDragon') return;
    const state = this.activity(m, now), config = MONSTER_AMBIENT[m.monsterKind];
    m.ai = 'idle'; m.path = null; m.moving = false;
    m.fleeing = false;
    state.next = now + config.pause[0] + state.random() * (config.pause[1] - config.pause[0]);
  }

  /** 战斗和回家处理完后，才使用剩余额度；轮转起点避免饿死队尾。 */
  private updateAmbient(monsters: readonly Monster[], now: number): void {
    let budget = Math.min(AMBIENT_PATH_BUDGET, this.pathBudget);
    for (let offset = 0; offset < monsters.length; offset++) {
      const i = (this.cursor + offset) % monsters.length, m = monsters[i];
      if (m.motion || m.dead || !m.inWorld || m.relicGuard || m.monsterKind === 'ancientDragon' || m.ai !== 'idle') continue;
      const observed = this.host.playersNear(m).length > 0;
      // 无人时要走到精确驻点再休眠；停在闲逛终点或驻点附近都可能永久挡住重生候选格。
      if (!observed && m.x === m.homeX && m.z === m.homeZ) continue;
      const state = this.activity(m, now), config = MONSTER_AMBIENT[m.monsterKind];
      if (now < state.next) continue;
      if (budget <= 0) { this.cursor = i; return; }
      // 日常归位不触发脱战，也不改变已有的回复计时。
      let target: Point | undefined = observed ? undefined : { x: m.homeX, z: m.homeZ };
      if (observed && config.mode === 'patrol' && state.points.length >= 2 && !(state.points.length === 2 && state.index % 2 === 0)) target = state.points[state.index % state.points.length];
      for (let attempt = 0; !target && attempt < AMBIENT_CANDIDATES; attempt++) {
        const angle = state.random() * Math.PI * 2, radius = Math.sqrt(state.random()) * config.radius;
        const candidate = { x: m.homeX + Math.cos(angle) * radius, z: m.homeZ + Math.sin(angle) * radius };
        if (distance(m.x, m.z, candidate.x, candidate.z) >= 1 && this.host.pathfinder.lineOfSight(candidate.x, candidate.z, candidate.x, candidate.z)) target = candidate;
      }
      state.next = now + 2000 + state.random() * 2000;
      if (!target) {
        if (observed && config.mode === 'patrol' && state.points.length === 2) { state.points.push(...state.points); state.index = 0; }
        continue;
      }
      budget--; this.pathBudget--; this.pathfinds++;
      const path = this.host.pathfinder.findPath(m.x, m.z, target.x, target.z, AMBIENT_PATH_EXPANSIONS);
      if (!path || path.some(p => distance(p.x, p.z, m.homeX, m.homeZ) > config.radius)) {
        if (observed && config.mode === 'patrol' && state.points.length === 2) { state.points.push(...state.points); state.index = 0; }
        continue;
      }
      if (observed && config.mode === 'patrol' && state.points.length < 2) {
        state.points = [target, { x: m.homeX, z: m.homeZ }]; state.index = 0;
      }
      else if (observed && config.mode === 'patrol' && state.points.length === 2 && state.index % 2 === 0) {
        state.points.push(target, { x: m.homeX, z: m.homeZ }); state.index = 2;
      }
      if (observed) state.index++;
      state.started = now; m.ai = config.mode; setPath(m, path);
    }
    this.cursor = monsters.length ? (this.cursor + 1) % monsters.length : 0;
  }

  update(monsters: readonly Monster[], now: number): void {
    this.pathBudget = MAX_MONSTER_PATHFINDS_PER_TICK;
    for (const m of monsters) {
      if (m.dead) {
        this.updateDead(m, now);
        continue;
      }
      if (m.motion || (m.stunnedUntil ?? 0) > now || m.monsterKind === 'ancientDragon') continue;
      // 躺平：到点之前不还手也不挪窝，受到的伤害由世界结算时放大。
      if ((m.slackUntil ?? 0) > now) { m.moving = false; continue; }
      // 躺平结束：起身那一击是诈尸，伤害翻倍。
      if (m.slacked && !m.revived) {
        m.revived = true;
        m.reviveReady = true;
        // 诈尸是本轮的重要变化，清掉喊话节流，让起身那一句能喊出来。
        m.memeLineAt = 0;
      }
      if (m.tauntBy !== null) {
        if (!this.chaseable(m, m.tauntBy)) forgetThreat(m, m.tauntBy);
        else if (now >= m.tauntUntil) {
          m.tauntBy = null;
          m.tauntUntil = 0;
          m.nextThinkAt = 0;
        }
      }
      if (now >= m.nextThinkAt) {
        // 第一次决策之后按 id 错开，不让所有怪物挤在同一个 tick 做决策。
        const stagger = m.nextThinkAt < 0 ? (m.id % THINK_TICKS) * TICK_MS : 0;
        m.nextThinkAt = now + MONSTER_THINK_MS + stagger;
        this.think(m, now);
      }
      if (m.ai === 'chase') this.fight(m, now);
      if (m.path) {
        const ambient = m.ai === 'wander' || m.ai === 'patrol';
        // 破防、掉头逃跑、栓Q和熬夜只改变这只怪自己的速度，不改 MONSTER_SPEED 或其他怪物。
        const scale = (ambient ? MONSTER_AMBIENT[m.monsterKind].speed : 1) *
          (m.fleeing ? MEME_MONSTER_TUNING.flee.speedMultiplier : 1) *
          (m.enraged ? MEME_MONSTER_TUNING.enrage.speedMultiplier : 1) *
          (this.excited(m) ? MEME_MONSTER_TUNING.nightowl.speedMultiplier : 1) *
          (m.meme === 'sticky' && m.ai === 'chase' ? MEME_MONSTER_TUNING.sticky.speedMultiplier : 1);
        m.moving = stepMover(m, m.moveSpeed * scale * frostSpeedFactor(false, m.frostUntil, now) * DT);
        this.host.moved(m);
        if (m.ai === 'chase' && this.host.inSafeZone(m.x, m.z)) this.startReturn(m, now);
      } else {
        m.moving = false;
      }
      if ((m.ai === 'wander' || m.ai === 'patrol') && (!m.path || now - this.activity(m, now).started >= AMBIENT_PATH_TIMEOUT)) this.rest(m, now);
      if (m.ai === 'return' && !m.path && distance(m.x, m.z, m.homeX, m.homeZ) < HOME_DISTANCE) this.rest(m, now);
      if (m.recovery && now >= m.recovery.nextAt) this.recover(m, now);
    }
    this.respawns.update(monsters, now, (m, point) => this.host.canRespawn(m, point),
      (m, point, at) => this.respawn(m, point, at));
    // 所有怪物都走完这一步之后，再把挤在一起的推开。
    this.updateAmbient(monsters, now);
    this.separation.update(monsters, this.host);
  }

  /** 返家途中也能被重新拉入战斗；追击仍受出生点边界约束。 */
  onDamaged(m: Monster, attacker: Player, now: number): void {
    if (m.dead || m.fleeing) return;
    // 早八：挨第一下就被吵醒，下一击提前到点。
    if (m.meme === 'sleepy' && !m.woken) {
      m.woken = true;
      m.nextAttackAt = 0;
      this.host.memeStrike?.(m, '「谁啊……大早上的，吵死了。」');
    }
    // 退退退：血量见底后掉头就跑，逃跑期间挨打也不回头，直到回家休息。
    if (m.meme === 'flee' && m.hp > 0 && m.hp <= m.maxHp * MEME_MONSTER_TUNING.flee.hpRatio) {
      m.fleeing = true;
      this.startReturn(m, now);
      this.host.memeFled?.(m);
      return;
    }
    if ((m.ai !== 'idle' && m.ai !== 'wander' && m.ai !== 'patrol' && m.ai !== 'return') ||
      (m.ai === 'return' && distance(m.x, m.z, m.homeX, m.homeZ) > MONSTER_LEASH_RADIUS)) return;
    // 表里没有有效目标时（闲逛、巡逻、返家）才直接咬住攻击者；已经在追击时换不换由仇恨表决定。
    this.startChase(m, attacker, now);
    m.nextThinkAt = 0;
  }

  onDeath(m: Monster, now: number): void {
    this.ambient.delete(m);
    this.unreachableUntil.delete(m);
    m.recovery = undefined;
    m.ai = 'idle';
    m.burst = undefined;
    m.riposteAt = 0;
    m.strikes = 0;
    m.reviveReady = false;
    m.attackStep = 0;
    if (m.targetId) { const previous = m.targetId; m.targetId = 0; this.host.targetChanged(m, previous); }
    m.path = null;
    m.moving = false;
    m.hideAt = now + MONSTER_CORPSE_MS;
    clearThreat(m);
    this.respawns.onDeath(m, now);
  }

  /** 受击、主动索敌和嘲讽都能中断脱战回复。 */
  private startChase(m: Monster, target: Player, now: number): void {
    this.unreachableUntil.get(m)?.delete(target);
    m.recovery = undefined;
    m.ai = 'chase';
    m.path = null; m.moving = false; m.nextPathAt = 0;
    this.setTarget(m, target.id, now);
    // 受击和嘲讽已经记过仇恨，只有主动索敌才补初始值。
    if (!m.threat.has(target.id)) addThreat(m.threat, target.id, THREAT_INITIAL, now);
    // 梗怪第一次锁住玩家时喊一句台词，每次刷新只喊一次。
    if (m.memeTaunt && !m.memeTaunted) {
      m.memeTaunted = true;
      this.host.memeAggroed?.(m);
    }
  }

  /** 换目标：通知视野内的玩家，并让下一次追击重新寻路。 */
  private setTarget(m: Monster, targetId: number, now: number): void {
    if (m.targetId === targetId) return;
    const previous = m.targetId;
    m.targetId = targetId;
    m.threatSwitchAt = now;
    m.path = null;
    m.nextPathAt = 0;
    this.host.targetChanged(m, previous);
  }

  private think(m: Monster, now: number): void {
    // 逃跑期间只往家跑，嘲讽也不能把它拉回来。
    if (m.fleeing) {
      if (!m.path) this.pathHome(m);
      return;
    }
    // 成功嘲讽能把还在返家的怪拉回来，不受主动索敌的重试时间影响。
    const taunt = this.tauntTarget(m, now);
    if (taunt && m.ai !== 'chase') this.startChase(m, taunt, now);
    if (m.ai === 'chase') {
      this.thinkChase(m, now);
    } else if (m.ai === 'return') {
      if (!m.path) this.pathHome(m);
    } else {
      // 呵呵：从不主动挑事，只有挨打才会还手。
      if (m.meme === 'snub') return;
      const target = this.findTarget(m, now);
      if (!target) return;
      if (this.closeEnough(m, target)) this.startChase(m, target, now);
      else this.pathToTarget(m, target, now);
    }
  }

  private findTarget(m: Monster, now: number): Player | null {
    let best: Player | null = null;
    let bestDistance = Infinity;
    const retries = this.unreachableUntil.get(m);
    for (const p of this.host.playersNear(m)) {
      if (p.disconnectedUntil !== null) continue;
      const d = distance(m.x, m.z, p.x, p.z);
      if (d <= bestDistance && d <= m.aggroRadius && !this.host.inSafeZone(p.x, p.z)) {
        // 一方绕出障碍，已经可以直达时不用等满重试间隔。
        if ((retries?.get(p) ?? 0) > now && !this.host.pathfinder.lineOfSight(m.x, m.z, p.x, p.z)) continue;
        best = p;
        bestDistance = d;
      }
    }
    return best;
  }

  private thinkChase(m: Monster, now: number): void {
    if (distance(m.x, m.z, m.homeX, m.homeZ) > MONSTER_LEASH_RADIUS) {
      this.startReturn(m, now);
      return;
    }
    const target = THREAT_ENABLED ? this.threatTarget(m, now) : this.heldTarget(m);
    if (!target) {
      this.startReturn(m, now);
      return;
    }
    if (this.closeEnough(m, target)) return;
    const needPath = !m.path || distance(target.x, target.z, m.chaseX, m.chaseZ) > REPATH_DISTANCE;
    if (!needPath || now < m.nextPathAt) return;
    this.pathToTarget(m, target, now);
  }

  /** 主动索敌先确认有路可走，再锁定目标并停止回血。已交战的怪物失去路线时返家。 */
  private pathToTarget(m: Monster, target: Player, now: number): void {
    if (this.pathBudget === 0) {
      // 这个 tick 的寻路次数用完了：下个 tick 马上再试，不用等到下一次决策。
      m.nextThinkAt = now;
      return;
    }
    this.pathBudget--;
    this.pathfinds++;
    const path = this.host.pathfinder.findPath(m.x, m.z, target.x, target.z, CHASE_PATH_EXPANSIONS);
    const acquiring = m.ai !== 'chase';
    // 绕出活动圈才能到达的路线会在途中触发返家，不能用来发起战斗。
    if (!path || (acquiring && path.some(p => distance(p.x, p.z, m.homeX, m.homeZ) > MONSTER_LEASH_RADIUS))) {
      let retries = this.unreachableUntil.get(m);
      if (!retries) {
        retries = new WeakMap();
        this.unreachableUntil.set(m, retries);
      }
      retries.set(target, now + UNREACHABLE_RETRY_MS);
      if (!acquiring) this.startReturn(m, now);
      return;
    }
    if (acquiring) this.startChase(m, target, now);
    m.nextPathAt = now + REPATH_MS;
    setPath(m, path);
    m.chaseX = target.x;
    m.chaseZ = target.z;
  }

  /** 开关关闭时的旧规则：一直追当前目标，目标失效就放弃。 */
  private heldTarget(m: Monster): Player | null {
    const target = this.host.findPlayer(m.targetId);
    return target && !target.dead && target.disconnectedUntil === null && !this.host.inSafeZone(target.x, target.z) &&
      distance(m.x, m.z, target.x, target.z) <= MONSTER_LOSE_RADIUS ? target : null;
  }

  /** 嘲讽期间强制目标；否则按仇恨表选，候选必须在场、存活、不在安全区且没有跑出追击范围。 */
  private threatTarget(m: Monster, now: number): Player | null {
    const taunt = this.tauntTarget(m, now);
    if (taunt) {
      this.setTarget(m, taunt.id, now);
      return taunt;
    }
    const id = chooseThreatTarget(m.threat, validThreatIds(m.threat, playerId => this.chaseable(m, playerId)),
      now, m.targetId, m.threatSwitchAt);
    const target = id ? this.host.findPlayer(id) : undefined;
    if (!target) return null;
    this.setTarget(m, id, now);
    return target;
  }

  private chaseable(m: Monster, playerId: number): boolean {
    const p = this.host.findPlayer(playerId);
    return !!p && !p.dead && p.disconnectedUntil === null && !this.host.inSafeZone(p.x, p.z) &&
      distance(m.x, m.z, p.x, p.z) <= MONSTER_LOSE_RADIUS;
  }

  private tauntTarget(m: Monster, now: number): Player | null {
    if (m.tauntBy === null || m.tauntUntil <= now) return null;
    return this.host.findPlayer(m.tauntBy) ?? null;
  }

  /** 每个 tick 都检查：贴近目标就站住，够得着就打。 */
  private fight(m: Monster, now: number): void {
    const target = this.host.findPlayer(m.targetId);
    if (!target || target.dead || target.disconnectedUntil !== null || this.host.inSafeZone(target.x, target.z)) {
      m.burst = undefined;
      return;
    }
    // 杠精的抬杠反击不占普攻冷却：挨了近战，隔半秒回一句。
    if (this.riposte(m, target, now)) return;
    // 打卡机：交战中定期打卡回一点血。
    if (m.meme === 'kpi') {
      const tuning = MEME_MONSTER_TUNING.kpi;
      if (!m.kpiAt) m.kpiAt = now + tuning.everyMs;
      else if (now >= m.kpiAt) {
        m.kpiAt = now + tuning.everyMs;
        const heal = Math.min(m.maxHp - m.hp, Math.round(m.maxHp * tuning.healRatio));
        if (heal > 0) { m.hp += heal; this.host.healed(m, heal); }
      }
    }
    // 熬夜：血量掉到三成时越熬越精神，出手变快、移速提高。
    if (m.meme === 'nightowl' && !m.nightowlAt && m.hp <= m.maxHp * MEME_MONSTER_TUNING.nightowl.hpRatio) {
      m.nightowlAt = now;
      m.intervalScale = Math.min(m.intervalScale ?? 1, MEME_MONSTER_TUNING.nightowl.intervalScale);
      this.host.memeStrike?.(m, '「这个点还不睡？那正好，我也不困。」');
    }
    // 摸鱼佬：打一会儿就得摸会儿鱼，摸鱼期间站着不还手。
    if (m.meme === 'lazy') {
      const tuning = MEME_MONSTER_TUNING.lazy;
      if (!m.lazyAt) m.lazyAt = now + tuning.everyMs;
      else if (now >= m.lazyAt) {
        m.lazyUntil = now + tuning.slackMs;
        m.lazyAt = m.lazyUntil + tuning.everyMs;
        this.host.memeStrike?.(m, '「先歇会儿，摸会儿鱼……」');
      }
      if (now < (m.lazyUntil ?? 0)) {
        m.moving = false;
        m.burst = undefined;
        return;
      }
    }
    // 连击和蓄力期间不重新判断出手冷却，也不用重走后面的贴身逻辑。
    if (this.strike(m, target, now)) return;
    if (!this.inRange(m, target)) return;
    if (!this.host.pathfinder.lineOfSight(m.x, m.z, target.x, target.z)) return;
    if (this.closeEnough(m, target)) m.path = null;
    if (now < m.nextAttackAt) return;
    this.swing(m, target, now);
  }

  /** 普通怪按物种轮换，梗怪用自己的机制；加班牛马破防后换成连轴转三连。 */
  private style(m: Monster): MemeAttackStyle {
    const rotation = this.rotation(m);
    if (!m.meme) return rotation[(m.attackStep ?? 0) % rotation.length] ?? NO_STYLE;
    return m.meme === 'enrage' && m.enraged ? MEME_MONSTER_TUNING.enrage.enragedAttack : MEME_MONSTER_ATTACKS[m.meme];
  }

  /** 取本次出手的招式；普通怪同时轮到下一段。 */
  private nextStyle(m: Monster): MemeAttackStyle {
    const style = this.style(m);
    if (!m.meme) m.attackStep = ((m.attackStep ?? 0) + 1) % this.rotation(m).length;
    return style;
  }

  private rotation(m: Monster): readonly MemeAttackStyle[] {
    return m.monsterKind === 'ancientDragon' ? NO_ROTATION : MONSTER_ATTACKS[m.monsterKind];
  }

  /** 够得着：普通近战射程加上键盘侠、蓝瘦香菇多出来的那截，视线另算。 */
  private inRange(m: Monster, target: Player): boolean {
    const reach = Math.max(m.reach ?? 0, this.style(m).reach ?? 0);
    return distance(m.x, m.z, target.x, target.z) <= ATTACK_RANGE + m.combatRadius + reach;
  }

  /** 熬夜：血量掉到三成后进入越熬越精神的状态。 */
  private excited(m: Monster): boolean {
    return m.meme === 'nightowl' && m.hp <= m.maxHp * MEME_MONSTER_TUNING.nightowl.hpRatio;
  }

  /** 开始一次出手：前摇到点才结算，多段伤害按 gapMs 拆开。 */
  private swing(m: Monster, target: Player, now: number): void {
    const style = this.nextStyle(m);
    const hits = Math.max(1, style.hits ?? 1);
    // 喷嚏精：每第 5 次出手打偏，这一下不造成伤害，冷却照常计。
    if (m.meme === 'sneeze' && (m.sneezes = (m.sneezes ?? 0) + 1) % MEME_MONSTER_TUNING.sneeze.everyStrikes === 0) {
      m.nextAttackAt = now + (style.intervalMs ?? m.attackIntervalMs) * (m.intervalScale ?? 1);
      this.host.memeStrike?.(m, '「啊嚏！」这一下打偏了。');
      return;
    }
    // 手滑：每第 4 次出手抡到自己身上，目标毫发无伤。
    if (m.meme === 'clumsy' && (m.clumsyStrikes = (m.clumsyStrikes ?? 0) + 1) % MEME_MONSTER_TUNING.clumsy.everyStrikes === 0) {
      m.nextAttackAt = now + (style.intervalMs ?? m.attackIntervalMs) * (m.intervalScale ?? 1);
      const loss = Math.max(1, Math.round(m.maxHp * MEME_MONSTER_TUNING.clumsy.selfDamageRatio));
      m.hp = Math.max(1, m.hp - loss);
      this.host.memeStrike?.(m, '「哎哟，手滑了，这一下抡到自己了。」');
      return;
    }
    let damage = Math.max(1, Math.round(m.attackDamage * (style.damageScale ?? 1)));
    // 网抑云：越受伤越没劲，普攻按当前生命比例打折。
    if (m.meme === 'emo') {
      const floor = MEME_MONSTER_TUNING.emo.minDamageRatio;
      damage = Math.max(1, Math.round(damage * (floor + (1 - floor) * m.hp / m.maxHp)));
    }
    const fx: { crit?: true } = {};
    if (m.meme === 'ambush') {
      const tuning = MEME_MONSTER_TUNING.ambush;
      // 蹲草的第一击是背刺；之后每第三次出手再摸到你身后。
      if (m.ambushReady) {
        m.ambushReady = false;
        damage = Math.max(1, Math.round(damage * tuning.firstHitMultiplier));
        fx.crit = true;
      } else if ((m.strikes = (m.strikes ?? 0) + 1) % tuning.repeatEvery === 0) {
        damage = Math.max(1, Math.round(damage * tuning.repeatMultiplier));
        fx.crit = true;
        this.host.memeStrike?.(m, '老六又摸到你身后了。');
      }
    }
    // 躺平：起身那一击是诈尸，伤害翻倍。
    if (m.meme === 'slack' && m.reviveReady) {
      m.reviveReady = false;
      damage = Math.max(1, Math.round(damage * (MEME_MONSTER_TUNING.slack.reviveAttack.damageScale ?? 1)));
      fx.crit = true;
      this.host.memeStrike?.(m, '「我不装了，摊牌了。」');
    }
    // 蓄力重击只按重击显示，伤害已经算在 damageScale 里。
    if (style.heavy) fx.crit = true;
    m.nextAttackAt = now + (style.intervalMs ?? m.attackIntervalMs) * (m.intervalScale ?? 1);
    const burst = { remaining: hits, damage, gapMs: style.gapMs ?? 0, nextHitAt: now,
      lifesteal: style.lifesteal ?? 0, stepBack: style.stepBack ?? 0, slowMs: style.slowMs ?? 0,
      aoe: style.aoe ?? 0, aoeAt: style.aoeAt ?? 'self', lunge: style.lunge ?? 0, lunged: false, fx };
    const windup = style.windupMs ?? 0;
    if (windup > 0) {
      // 前摇：站着蓄力，到点才结算；目标跑掉就整次作废。
      m.burst = { ...burst, nextHitAt: now + windup };
      m.moving = false;
      return;
    }
    m.burst = burst;
    this.strike(m, target, now);
  }

  /** 返回 true 表示这次出手还没结算完，本次 tick 已经用在这套连击上。 */
  private strike(m: Monster, target: Player, now: number): boolean {
    const burst = m.burst;
    if (!burst) return false;
    if (now < burst.nextHitAt) return true;
    // 扑咬和冲锋：目标在蓄力期间拉开距离时先扑上去，扑不到就整次作废，不补刀。
    if (burst.lunge > 0 && !burst.lunged) {
      burst.lunged = true;
      if (!this.inRange(m, target)) this.lunge(m, target, burst.lunge);
    }
    // 段与段之间目标可能走了、死了或隔了墙：整次出手作废，不补刀。
    if (!this.inRange(m, target) || !this.host.pathfinder.lineOfSight(m.x, m.z, target.x, target.z)) {
      m.burst = undefined;
      return true;
    }
    burst.remaining--;
    // 范围出手打到落点周围所有人；单体出手仍只打当前目标。
    if (burst.aoe > 0)
      this.host.areaDamage?.(m, burst.aoeAt === 'target' ? target : m, burst.aoe, burst.damage, now, burst.fx, burst.slowMs);
    else this.land(m, target, burst.damage, now, burst.fx, burst.lifesteal, burst.slowMs);
    if (burst.remaining > 0) burst.nextHitAt = now + burst.gapMs;
    else {
      m.burst = undefined;
      this.stepBack(m, target, burst.stepBack);
    }
    return true;
  }

  /** 杠精的抬杠反击：挨了近战隔半秒回一句，冷却期间不重复安排。 */
  private riposte(m: Monster, target: Player, now: number): boolean {
    if (m.meme !== 'thorns' || !m.riposteAt || now < m.riposteAt) return false;
    m.riposteAt = 0;
    if (!this.inRange(m, target) || !this.host.pathfinder.lineOfSight(m.x, m.z, target.x, target.z)) return true;
    const tuning = MEME_MONSTER_TUNING.thorns.riposte;
    this.land(m, target, Math.max(1, Math.round(m.attackDamage * tuning.multiplier)), now, { crit: true }, 0);
    this.host.memeStrike?.(m, '你说的都对，但我还是要杠你。');
    return true;
  }

  /** 一次实际扣血；梗怪按实际伤害回血，黏糊和孢子命中后减速，回血走 heal 广播，不参与仇恨与奖励。 */
  private land(m: Monster, target: Player, damage: number, now: number, fx: { crit?: true }, lifesteal: number,
    slowMs = 0): void {
    const dealt = this.host.dealDamage(m, target, damage, now, Object.keys(fx).length ? fx : undefined);
    if (typeof dealt !== 'number') return;
    // 卷王：命中一次就多卷一点，出手越来越快，脱战回家后恢复。
    if (m.meme === 'grind' && dealt > 0) {
      const tuning = MEME_MONSTER_TUNING.grind;
      m.intervalScale = Math.max(1 - tuning.maxReduction, (m.intervalScale ?? 1) - tuning.perHit);
    }
    if (dealt <= 0) return;
    if (slowMs > 0) this.host.slowed(target, now + slowMs, now);
    if (lifesteal <= 0) return;
    const heal = Math.min(m.maxHp - m.hp, Math.round(dealt * lifesteal));
    if (heal <= 0) return;
    m.hp += heal;
    this.host.healed(m, heal);
  }

  /** 退退退打一下就退一步；退不进墙里、不出活动圈，也退不进安全区。 */
  private stepBack(m: Monster, target: Player, stepBack: number): void {
    if (stepBack <= 0) return;
    const angle = Math.atan2(m.z - target.z, m.x - target.x);
    const x = m.x + Math.cos(angle) * stepBack, z = m.z + Math.sin(angle) * stepBack;
    if (distance(x, z, m.homeX, m.homeZ) > MONSTER_LEASH_RADIUS) return;
    if (!this.host.pathfinder.lineOfSight(x, z, x, z) || this.host.inSafeZone(x, z)) return;
    m.x = x;
    m.z = z;
    this.host.moved(m);
  }

  /** 扑咬和冲锋：朝目标冲一段，不进墙、不进安全区、不出活动圈。 */
  private lunge(m: Monster, target: Player, amount: number): void {
    const reach = ATTACK_RANGE + m.combatRadius;
    const gap = distance(m.x, m.z, target.x, target.z) - reach;
    if (gap <= .2) return;
    const step = Math.min(amount, gap), angle = Math.atan2(target.z - m.z, target.x - m.x);
    const x = m.x + Math.cos(angle) * step, z = m.z + Math.sin(angle) * step;
    if (distance(x, z, m.homeX, m.homeZ) > MONSTER_LEASH_RADIUS) return;
    if (!this.host.pathfinder.lineOfSight(m.x, m.z, x, z) || !this.host.pathfinder.lineOfSight(x, z, x, z)) return;
    if (this.host.inSafeZone(x, z)) return;
    m.x = x;
    m.z = z;
    this.host.moved(m);
  }

  private closeEnough(m: Monster, target: Player): boolean {
    return (
      distance(m.x, m.z, target.x, target.z) <= m.stopDistance &&
      this.host.pathfinder.lineOfSight(m.x, m.z, target.x, target.z)
    );
  }

  /** 脱战立刻清仇恨，血量回满后才结束本场贡献。 */
  private startReturn(m: Monster, now: number): void {
    m.ai = 'return';
    m.burst = undefined;
    if (m.targetId) { const previous = m.targetId; m.targetId = 0; this.host.targetChanged(m, previous); }
    clearThreat(m);
    if (m.hp < m.maxHp) {
      const rule = m.elite ? MONSTER_RECOVERY.elite : MONSTER_RECOVERY.regular;
      m.recovery = { nextAt: now + rule.delayMs, ticks: 0 };
    } else this.finishRecovery(m);
    m.path = null;
    this.pathHome(m);
  }

  private recover(m: Monster, now: number): void {
    const recovery = m.recovery!;
    const rule = m.elite ? MONSTER_RECOVERY.elite : MONSTER_RECOVERY.regular;
    // 按累计值取整，避免每秒丢失小数。服务器错过多个时间点时合并为一次飘字。
    const steps = 1 + Math.floor((now - recovery.nextAt) / 1000);
    const total = (ticks: number) => Math.round(m.maxHp * rule.percent * ticks / 100);
    const amount = Math.min(m.maxHp - m.hp, total(recovery.ticks + steps) - total(recovery.ticks));
    recovery.ticks += steps;
    recovery.nextAt += steps * 1000;
    if (amount > 0) {
      m.hp += amount;
      this.host.healed(m, amount);
    }
    if (m.hp === m.maxHp) this.finishRecovery(m);
  }

  private finishRecovery(m: Monster): void {
    m.recovery = undefined;
    m.contributions.clear();
    m.rewards?.clear();
  }

  private pathHome(m: Monster): void {
    if (distance(m.x, m.z, m.homeX, m.homeZ) < HOME_DISTANCE) return;
    if (this.pathBudget === 0) {
      // 这个 tick 的寻路次数用完了：先站着，下个 tick 再试。
      m.nextThinkAt = 0;
      return;
    }
    this.pathBudget--;
    this.pathfinds++;
    const path = this.host.pathfinder.findPath(m.x, m.z, m.homeX, m.homeZ);
    if (path) {
      setPath(m, path);
      return;
    }
    // 找不到回家的路（理论上不会发生）：直接放回出生位置，不让它卡在外面。
    this.host.hide(m);
    m.x = m.homeX;
    m.z = m.homeZ;
    this.host.show(m);
  }

  private updateDead(m: Monster, now: number): void {
    if (m.inWorld && now >= m.hideAt) this.host.hide(m);
  }

  private respawn(m: Monster, point: Point, now: number): void {
    if (m.inWorld) this.host.hide(m);
    m.x = m.homeX = point.x;
    m.z = m.homeZ = point.z;
    m.hp = m.maxHp;
    m.attackDamage = m.baseDamage ?? m.attackDamage;
    m.enraged = false;
    m.feasted = false;
    m.wailed = false;
    m.cheered = false;
    m.ambushReady = m.meme === 'ambush';
    m.boasting = m.meme === 'boast';
    m.intervalScale = undefined;
    m.taps = 0;
    m.dodges = 0;
    m.sneezes = 0;
    m.kpiAt = 0;
    m.laststandUntil = undefined;
    m.laststood = false;
    m.slackUntil = undefined;
    m.slacked = false;
    m.revived = false;
    m.reviveReady = false;
    m.lazyAt = 0;
    m.lazyUntil = undefined;
    m.woken = false;
    m.clumsyStrikes = 0;
    m.nightowlAt = undefined;
    m.attackStep = 0;
    m.burst = undefined;
    m.riposteAt = 0;
    m.nextRiposteAt = 0;
    m.strikes = 0;
    m.memeLineAt = 0;
    m.fleeing = false;
    m.memeTaunted = false;
    m.dead = false;
    m.respawnAt = 0;
    m.ai = 'idle';
    m.targetId = 0;
    m.path = null;
    m.pathIndex = 0;
    m.moving = false;
    m.nextThinkAt = now + MONSTER_THINK_MS;
    m.nextPathAt = 0;
    m.nextAttackAt = 0;
    m.chaseX = point.x;
    m.chaseZ = point.z;
    this.finishRecovery(m);
    clearThreat(m);
    // 梗怪刷新位：重生时换一只，名字、机制和数值随新抽到的名册重算。
    this.host.memeReroll?.(m);
    this.host.show(m);
    if (m.rare) this.host.rareSpawned?.(m);
  }
}

function distance(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}
