import {
  MAX_MONSTER_RESPAWN_CHECKS_PER_TICK, MEME_MONSTER_RESPAWN_MAX_MS, MEME_MONSTER_RESPAWN_MIN_MS, MONSTER_RARE_RESPAWN_MAX_MS,
  MONSTER_RARE_RESPAWN_MIN_MS, MONSTER_RESPAWN_CANDIDATES, MONSTER_RESPAWN_MIN_MS, MONSTER_RESPAWN_MAX_MS, MONSTER_RESPAWN_RETRY_MS,
  mulberry32,
} from '@mmo/shared';
import type { Point } from '@mmo/shared';
import type { Monster } from './entity';

interface RespawnState {
  random: () => number;
  nextTryAt: number;
  cursor: number;
}

/** 死亡时只抽取一次；重试不能延长冷却或消耗掉落、日常活动的随机序列。 */
export function monsterRespawnDelay(random: number): number {
  return MONSTER_RESPAWN_MIN_MS + Math.floor(random * (MONSTER_RESPAWN_MAX_MS - MONSTER_RESPAWN_MIN_MS + 1));
}

/** 稀有精英的冷却明显长于普通怪，但仍只抽一次。 */
export function rareRespawnDelay(random: number): number {
  return MONSTER_RARE_RESPAWN_MIN_MS + Math.floor(random * (MONSTER_RARE_RESPAWN_MAX_MS - MONSTER_RARE_RESPAWN_MIN_MS + 1));
}

/** 梗怪换一只回来得更快，死了不用等十几分钟。 */
export function memeRespawnDelay(random: number): number {
  return MEME_MONSTER_RESPAWN_MIN_MS + Math.floor(random * (MEME_MONSTER_RESPAWN_MAX_MS - MEME_MONSTER_RESPAWN_MIN_MS + 1));
}

export class MonsterRespawns {
  private readonly states = new WeakMap<Monster, RespawnState>();
  private cursor = 0;
  constructor(private readonly seed: number) {}

  onDeath(m: Monster, now: number): void {
    if (m.monsterKind === 'ancientDragon' || m.relicGuard || m.hunter) {
      // 世界首领的复活截止时间由整场结算的数据库回执指定；遗迹守卫和挂机猎手不复活。
      m.respawnAt = Infinity;
      return;
    }
    let state = this.states.get(m);
    if (!state) {
      state = { random: mulberry32(this.seed ^ Math.imul(m.id, 0x85ebca6b)), nextTryAt: 0, cursor: 0 };
      this.states.set(m, state);
    }
    m.respawnAt = now + (m.memeId ? memeRespawnDelay(state.random())
      : m.rare ? rareRespawnDelay(state.random()) : monsterRespawnDelay(state.random()));
    state.nextTryAt = m.respawnAt;
    state.cursor = Math.floor(state.random() * (m.habitat?.points.length ?? 0));
  }

  update(monsters: readonly Monster[], now: number, canSpawn: (m: Monster, point: Point) => boolean,
    spawn: (m: Monster, point: Point, now: number) => void): void {
    let budget = MAX_MONSTER_RESPAWN_CHECKS_PER_TICK;
    const start = this.cursor;
    for (let offset = 0; offset < monsters.length; offset++) {
      const index = (start + offset) % monsters.length, m = monsters[index];
      this.cursor = (index + 1) % monsters.length;
      const state = this.states.get(m);
      if (!m.dead || !m.habitat || !state || now < m.respawnAt || now < state.nextTryAt) continue;
      const points = m.habitat.points;
      const checks = Math.min(MONSTER_RESPAWN_CANDIDATES, points.length, budget);
      state.nextTryAt = now + MONSTER_RESPAWN_RETRY_MS;
      for (let i = 0; i < checks; i++) {
        // 候选表在初始化时打乱。失败后继续向后检查，避免总抽中同一批拥挤位置。
        const point = points[state.cursor];
        state.cursor = (state.cursor + 1) % points.length;
        budget--;
        if (Math.floor(point.x) === Math.floor(m.homeX) && Math.floor(point.z) === Math.floor(m.homeZ)) continue;
        if (!canSpawn(m, point)) continue;
        spawn(m, point, now);
        break;
      }
      // 从下一只继续，优先照顾还没有得到检查额度的怪物。
      if (!budget) break;
    }
  }
}
