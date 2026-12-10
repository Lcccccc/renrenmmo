import { ANCIENT_DRAGON, DRAGON_LEGENDARIES, dragonLegendaryPercent, dragonStats, MONSTER_CONTRIBUTION_WINDOW_MS,
  pickDamageOwner } from '@mmo/shared';
import type { Affix, BossStatus, ItemId } from '@mmo/shared';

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
  /** 上一次击败的墙钟时间；从未被击败过则为 null。 */
  defeatedAt: number | null;
}

export interface DragonReward {
  worldKey: string;
  encounter: number;
  characterId: number;
  xp: number;
  gold: number;
  sigils: number;
  embers: number;
  /** 达标者每人一份的锻造材料。 */
  items: readonly { item: ItemId; count: number }[];
  story: boolean;
  /** 改成落地分配之前留在凭据里的装备，按老规则直接进背包；新场次不再写。 */
  equipment?: ItemId | null;
  equipmentAffixes?: readonly Affix[];
}

export interface DragonBattle {
  worldKey: string;
  encounter: number;
  /** 击败时的墙钟时间，必须随本场凭据固定，不能用数据库确认时间代替。 */
  defeatedAt: number;
  rewards: DragonReward[];
  /** 本场掉落的装备：结算确认后落地，按队伍模式分配，不进任何人的背包。 */
  equipment: ItemId;
  equipmentAffixes: readonly Affix[];
  /** 达标者及其贡献伤害，用来抽归属人。 */
  candidates: { characterId: number; damage: number }[];
  /** 结算时抽出的归属人；全员拾取时为 null，由世界按队伍模式写入。 */
  ownerCharacterId: number | null;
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
  status: BossStatus = { level: ANCIENT_DRAGON.level, defeats: 0, phase: 'alive' };

  constructor(readonly worldKey: string) {}

  restore(cycle: DragonCycle): void {
    this.defeats = cycle.defeats;
    this.status = { level: ANCIENT_DRAGON.level, defeats: cycle.defeats, phase: 'alive' };
  }

  /** 每次刷新按世界难度定级，整场战斗不再变级。 */
  awaken(level: number): void {
    this.damage.clear();
    this.status = { level, defeats: this.defeats, phase: 'alive' };
  }

  /** 脱战回满血：本场贡献作废，狂暴计时重新开始。 */
  reset(): void {
    this.damage.clear();
  }

  /** 本窗口已经被击败：等到下一个刷新钟点。 */
  sleep(nextSpawnAt: number): void {
    this.status = { level: this.status.level, defeats: this.defeats, phase: 'cooldown', nextSpawnAt };
  }

  hit(characterId: number, amount: number, now: number, story: boolean): void {
    const previous = this.damage.get(characterId);
    this.damage.set(characterId, { characterId, damage: (previous?.damage ?? 0) + amount, lastAt: now, story });
  }

  leave(characterId: number, story: boolean): void {
    const contribution = this.damage.get(characterId);
    if (contribution) contribution.story = story;
  }

  finish(now: number, random: () => number, currentStory: (characterId: number) => boolean | undefined,
    defeatedAt: number): DragonBattle {
    const { level } = this.status;
    const stats = dragonStats(level);
    const window = MONSTER_CONTRIBUTION_WINDOW_MS;
    const active = [...this.damage.values()].filter(entry => now - entry.lastAt <= window);
    if (!active.length) throw new Error('巨龙击败时缺少有效贡献');
    // 达标：伤害达到 1% 生命。
    const eligible = active.filter(entry => entry.damage >= stats.maxHp * ANCIENT_DRAGON.reward.contributionRatio);
    let fallback: number | null = null;
    if (!eligible.length) {
      // 百人以上可能无人达标，末击也是普通的一次有效命中：只给伤害加权抽到的那一位发零奖励。
      fallback = pickDamageOwner(active.map(entry =>
        ({ characterId: entry.characterId, damage: entry.damage, canEquip: true })), random());
    }
    const candidates = eligible.length ? eligible : [active.find(entry => entry.characterId === fallback)!];
    const equipment = rollEquipment(level, random());
    // 新掉落不带词条：词条只来自符文。旧场次留在库里的词条照常发放。
    const equipmentAffixes: readonly Affix[] = [];
    const encounter = this.defeats + 1;
    const rewards: DragonReward[] = candidates.map(entry => ({
      worldKey: this.worldKey, encounter, characterId: entry.characterId,
      xp: eligible.length ? stats.xp : 0,
      gold: eligible.length ? stats.goldMin + Math.floor(random() * (stats.goldMax - stats.goldMin + 1)) : 0,
      sigils: eligible.length ? ANCIENT_DRAGON.reward.sigils : 0,
      embers: eligible.length ? ANCIENT_DRAGON.reward.embers : 0,
      items: eligible.length ? ANCIENT_DRAGON.reward.materials : [],
      story: eligible.length > 0 && (currentStory(entry.characterId) ?? entry.story),
    }));
    this.damage.clear();
    this.status = { level, defeats: this.defeats, phase: 'settling' };
    return { worldKey: this.worldKey, encounter, defeatedAt, rewards, equipment, equipmentAffixes,
      candidates: candidates.map(entry => ({ characterId: entry.characterId, damage: entry.damage })),
      ownerCharacterId: null };
  }

  confirm(encounter: number, nextSpawnAt: number): void {
    this.defeats = encounter;
    this.status = { level: this.status.level, defeats: encounter, phase: 'cooldown', nextSpawnAt };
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
