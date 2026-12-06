import { ANCIENT_DRAGON, DRAGON_LEGENDARIES, dragonLegendaryPercent, dragonStage, dragonStats, MONSTER_CONTRIBUTION_WINDOW_MS } from '@mmo/shared';
import type { BossStatus, ItemId } from '@mmo/shared';

const RARE_EQUIPMENT = [
  ['blade_5', 'axe_5', 'hammer_5', 'pistol_5'],
  ['blade_6', 'axe_6', 'hammer_6', 'pistol_6'],
] as const satisfies readonly (readonly ItemId[])[];

/** 一次随机数决定品质和该品质中的装备，领奖、断线补领都沿用本次结果。 */
function rollEquipment(level: number, roll: number): ItemId {
  const legendaryChance = dragonLegendaryPercent(level) / 100;
  const rareChance = 1 - legendaryChance;
  if (roll < rareChance) {
    const pool = RARE_EQUIPMENT[level < 25 ? 0 : 1];
    return pool[Math.floor(roll / rareChance * pool.length)]!;
  }
  const pick = Math.floor((roll - rareChance) / legendaryChance * DRAGON_LEGENDARIES.length);
  return DRAGON_LEGENDARIES[Math.min(pick, DRAGON_LEGENDARIES.length - 1)]!;
}

export interface DragonCycle {
  defeats: number;
  readyAt: number;
}

export interface DragonReward {
  worldKey: string;
  encounter: number;
  characterId: number;
  xp: number;
  gold: number;
  sigils: number;
  embers: number;
  story: boolean;
  equipment: ItemId | null;
}

export interface DragonBattle {
  worldKey: string;
  encounter: number;
  rewards: DragonReward[];
}

interface Contribution {
  characterId: number;
  damage: number;
  lastAt: number;
  story: boolean;
}

export function dragonWorldKey(seed: number): string {
  return `ancientDragon:${seed}`;
}

/** 本场战斗随进程结束；击败次数、冷却和已抽出的个人凭据由存档恢复。 */
export class DragonChallenge {
  private defeats = 0;
  private readonly damage = new Map<number, Contribution>();
  private readonly unpaid = new Map<number, Set<DragonReward>>();
  status: BossStatus = { ...dragonStage(0), phase: 'alive' };

  constructor(readonly worldKey: string) {}

  restore(cycle: DragonCycle, now: number): void {
    this.defeats = cycle.defeats;
    const stage = dragonStage(this.defeats);
    this.status = cycle.readyAt > now
      ? { ...stage, phase: 'cooldown', respawnAt: cycle.readyAt }
      : { ...stage, phase: 'alive' };
  }

  awaken(): void {
    this.status = { ...dragonStage(this.defeats), phase: 'alive' };
  }

  hit(characterId: number, amount: number, now: number, story: boolean): void {
    const previous = this.damage.get(characterId);
    this.damage.set(characterId, { characterId, damage: (previous?.damage ?? 0) + amount, lastAt: now, story });
  }

  leave(characterId: number, story: boolean): void {
    const contribution = this.damage.get(characterId);
    if (contribution) contribution.story = story;
  }

  finish(now: number, random: () => number, currentStory: (characterId: number) => boolean | undefined): DragonBattle {
    const { level, round } = this.status;
    const stats = dragonStats(level);
    const active = [...this.damage.values()].filter(entry => now - entry.lastAt <= MONSTER_CONTRIBUTION_WINDOW_MS);
    const eligible = active.filter(entry => entry.damage >= stats.maxHp * ANCIENT_DRAGON.reward.contributionRatio);
    // 百人以上可能无人达标，末击也是普通的一次有效命中。
    const candidates = eligible.length ? eligible : active;
    if (!candidates.length) throw new Error('巨龙击败时缺少有效贡献');
    let roll = random() * candidates.reduce((sum, entry) => sum + entry.damage, 0);
    let winner = candidates[candidates.length - 1]!;
    for (const entry of candidates) {
      if (roll < entry.damage) {
        winner = entry;
        break;
      }
      roll -= entry.damage;
    }
    const equipment = rollEquipment(level, random());
    const encounter = this.defeats + 1;
    const rewards = (eligible.length ? eligible : [winner]).map(entry => ({
      worldKey: this.worldKey, encounter, characterId: entry.characterId,
      xp: eligible.length ? stats.xp : 0,
      gold: eligible.length ? stats.goldMin + Math.floor(random() * (stats.goldMax - stats.goldMin + 1)) : 0,
      sigils: eligible.length ? ANCIENT_DRAGON.reward.sigils : 0,
      embers: eligible.length ? ANCIENT_DRAGON.reward.embers : 0,
      story: eligible.length > 0 && (currentStory(entry.characterId) ?? entry.story),
      equipment: entry === winner ? equipment : null,
    }));
    this.damage.clear();
    this.status = { round, level, phase: 'settling' };
    return { worldKey: this.worldKey, encounter, rewards };
  }

  confirm(encounter: number, respawnAt: number): void {
    this.defeats = encounter;
    this.status = { ...dragonStage(encounter), phase: 'cooldown', respawnAt };
  }

  remember(rewards: readonly DragonReward[]): void {
    for (const reward of rewards) {
      const saved = this.unpaid.get(reward.characterId) ?? new Set<DragonReward>();
      saved.add(reward);
      this.unpaid.set(reward.characterId, saved);
    }
  }

  pending(characterId: number): readonly DragonReward[] {
    return [...(this.unpaid.get(characterId) ?? [])];
  }

  claimed(reward: DragonReward): void {
    const saved = this.unpaid.get(reward.characterId);
    saved?.delete(reward);
    if (!saved?.size) this.unpaid.delete(reward.characterId);
  }
}
