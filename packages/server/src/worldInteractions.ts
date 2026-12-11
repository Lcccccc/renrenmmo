import {
  CAMP_HEAL_FRACTION,
  CHESTS,
  CHEST_OPEN_MS,
  CHEST_EXCLUSIVE_MS,
  CHEST_LOOT_LIFETIME_MS,
  INTERACTION_RANGE,
  REGEN_DELAY_MS,
  chestRewards,
  bagTotals,
  takeFromBag,
  prepareForge,
  addRune,
  payRuneRoll,
  rollRuneCandidates,
  runeRollProblem,
  RUNE_RECIPES,
} from '@mmo/shared';
import type {
  ChestState,
  InteractionState,
  InteractionError,
  WorldObject,
  ItemId,
  ServerMsg,
} from '@mmo/shared';
import type { Player } from './entity';
import type { LootStack, LootTransfer } from './pvpLoot';

export interface InteractionHost {
  worldKey: string;
  objects: readonly WorldObject[];
  reachable(p: Player, object: WorldObject): boolean;
  broadcast(message: ServerMsg): void;
  transfer(p: Player, change: LootTransfer, now: number, done: (id: string, at: number) => void): void;
  drops(stacks: LootStack[], id: string, at: number): void;
  rest(p: Player, object: WorldObject | null): void;
  chestOpened?(p: Player): void;
}
interface Action {
  p: Player;
  object: WorldObject;
  state: InteractionState;
  nextHeal: number;
}
/** 场景物的同步状态机。所有落库工作都经宿主的事务队列完成。 */
export class WorldInteractions {
  readonly chests = new Map<string, ChestState>();
  private readonly actions = new Map<number, Action>();
  private readonly objects: Map<string, WorldObject>;
  private nextOfferId = 1;
  constructor(
    private readonly host: InteractionHost,
    private readonly random: () => number = Math.random,
    /** 抽符文候选专用，不复用掉落和宝箱的随机序列。 */
    private readonly affixRandom: () => number = Math.random,
  ) {
    this.objects = new Map(host.objects.map((o) => [o.id, o]));
    for (const object of host.objects)
      if (object.kind === 'chest')
        this.chests.set(object.id, { id: object.id, phase: 'ready', generation: 0, until: 0 });
  }
  restore(states: readonly ChestState[], now: number): void {
    for (const state of states)
      if (this.chests.has(state.id))
        this.chests.set(state.id, { ...state, phase: state.until > now ? 'cooldown' : 'ready' });
  }
  abort(playerId: number): void {
    this.actions.delete(playerId);
  }
  busy(playerId: number): boolean { return this.actions.has(playerId); }
  refresh(states: readonly ChestState[], now: number): void {
    this.restore(states, now);
    for (const s of states) {
      const current = this.chests.get(s.id);
      if (current) this.publish(current);
    }
  }
  welcome(p: Player): void {
    if (!this.objects.size) return;
    p.conn.send({ t: 'chests', states: [...this.chests.values()].map((s) => ({ ...s })) });
    p.conn.send({ t: 'interaction', state: this.actions.get(p.id)?.state ?? null });
    // 重连回到同一个实体时，把还没选的候选补发给玩家。
    this.sendOffer(p);
  }
  private sendOffer(p: Player): void {
    const offer = p.runeOffer;
    p.conn.send({ t: 'runeOffer', offerId: offer?.id ?? 0, recipe: offer?.recipe ?? '', candidates: offer?.candidates ?? [] });
  }
  private error(p: Player, reason: InteractionError): false {
    p.conn.send({ t: 'interactionError', reason });
    return false;
  }
  private valid(p: Player, object: WorldObject): InteractionError | null {
    if (p.dead || p.disconnectedUntil !== null) return 'dead';
    if (p.lootWrites || p.moving || p.path || p.pendingTarget || p.targetId) return 'busy';
    if (
      Math.hypot(p.x - object.at.x, p.z - object.at.z) > INTERACTION_RANGE ||
      !this.host.reachable(p, object)
    )
      return 'distance';
    return null;
  }
  start(p: Player, id: string, now: number): boolean {
    const object = this.objects.get(id);
    if (!object || object.kind === 'forge') return this.error(p, 'invalid');
    const problem = this.valid(p, object);
    if (problem) return this.error(p, problem);
    if (this.actions.has(p.id)) return this.error(p, 'busy');
    if (object.kind === 'chest') {
      const chest = this.chests.get(id)!;
      if (chest.phase !== 'ready') return this.error(p, 'busy');
      const key = CHESTS[object.chest!].key;
      if (key && !(bagTotals(p.bag)[key] ?? 0)) return this.error(p, 'key');
      chest.phase = 'opening';
      chest.until = now + CHEST_OPEN_MS;
      this.publish(chest);
    } else if (now - p.lastCombatAt < REGEN_DELAY_MS) return this.error(p, 'combat');
    const state: InteractionState = {
      objectId: id,
      phase: object.kind === 'chest' ? 'opening' : 'resting',
      until: object.kind === 'chest' ? now + CHEST_OPEN_MS : 0,
    };
    this.actions.set(p.id, { p, object, state, nextHeal: now + 1000 });
    if (state.phase === 'resting') this.host.rest(p, object);
    p.conn.send({ t: 'interaction', state: { ...state } });
    return true;
  }
  cancel(p: Player): void {
    const action = this.actions.get(p.id);
    if (!action || action.state.phase === 'settling') return;
    this.actions.delete(p.id);
    if (action.state.phase === 'resting') this.host.rest(p, null);
    const chest = this.chests.get(action.object.id);
    if (chest?.phase === 'opening') {
      chest.phase = 'ready';
      chest.until = 0;
      this.publish(chest);
    }
    p.conn.send({ t: 'interaction', state: null });
  }
  /**
   * 刻符文：付一次材料换三个候选符文，距离、阵营与忙碌校验与打造共用。
   * 候选先在内存里定下来，材料落库确认后才发给玩家；重新刻会作废上一轮候选，材料不退。
   */
  rollRunes(p: Player, id: string, recipe: string, now: number): boolean {
    const object = this.objects.get(id);
    if (!object || object.kind !== 'forge') return this.error(p, 'invalid');
    const problem = this.valid(p, object);
    if (problem) return this.error(p, problem);
    if (object.faction !== p.faction) return this.error(p, 'faction');
    if (this.actions.has(p.id)) return this.error(p, 'busy');
    const cost = runeRollProblem(p.bag, p.level, recipe);
    if (cost) {
      p.conn.send({ t: 'runeError', reason: cost });
      return false;
    }
    const paid = payRuneRoll(p.bag, recipe);
    if (!paid) {
      p.conn.send({ t: 'runeError', reason: 'materials' });
      return false;
    }
    p.bag = paid;
    const offer = {
      id: this.nextOfferId++,
      recipe,
      candidates: rollRuneCandidates(RUNE_RECIPES.find((entry) => entry.id === recipe)!, this.affixRandom),
    };
    p.runeOffer = offer;
    const state: InteractionState = { objectId: id, phase: 'settling', until: 0 };
    this.actions.set(p.id, { p, object, state, nextHeal: 0 });
    p.conn.send({ t: 'interaction', state });
    this.host.transfer(p, { kind: 'inventory' }, now, () => {
      this.actions.delete(p.id);
      p.conn.send({ t: 'interaction', state: null });
      p.conn.send({ t: 'runeOffer', offerId: offer.id, recipe: offer.recipe, candidates: offer.candidates });
    });
    return true;
  }

  forge(p: Player, id: string, recipe: string, index: number, item: ItemId, now: number): boolean {
    const object = this.objects.get(id);
    if (!object || object.kind !== 'forge') return this.error(p, 'invalid');
    const problem = this.valid(p, object);
    if (problem) return this.error(p, problem);
    if (object.faction !== p.faction) return this.error(p, 'faction');
    if (this.actions.has(p.id)) return this.error(p, 'busy');
    const result = prepareForge(p.bag, p.level, recipe, index, item);
    if (result.problem) return this.error(p, result.problem);
    p.bag = result.bag!;
    // 新装备带不走的符文回到符文袋，不能凭空消失。
    for (const rune of result.returnedRunes!) {
      const pouch = addRune(p.runes, rune);
      if (pouch) p.runes = pouch;
    }
    const state: InteractionState = { objectId: id, phase: 'settling', until: 0 };
    this.actions.set(p.id, { p, object, state, nextHeal: 0 });
    p.conn.send({ t: 'interaction', state });
    this.host.transfer(p, { kind: 'inventory' }, now, () => {
      this.actions.delete(p.id);
      p.conn.send({ t: 'interaction', state: null });
    });
    return true;
  }
  tick(now: number): void {
    for (const chest of this.chests.values())
      if (chest.phase === 'cooldown' && now >= chest.until) {
        chest.phase = 'ready';
        this.publish(chest);
      }
    for (const action of this.actions.values()) {
      const { p, object, state } = action;
      if (state.phase === 'settling') continue;
      if (this.valid(p, object)) {
        this.cancel(p);
        continue;
      }
      if (state.phase === 'resting') {
        if (now - p.lastCombatAt < REGEN_DELAY_MS || p.hp >= p.maxHp) {
          this.cancel(p);
          continue;
        }
        if (now >= action.nextHeal) {
          p.hp = Math.min(p.maxHp, p.hp + Math.max(1, Math.floor(p.maxHp * CAMP_HEAL_FRACTION)));
          action.nextHeal = now + 1000;
        }
        if (p.hp >= p.maxHp) this.cancel(p);
        continue;
      }
      if (now < state.until) continue;
      const chest = this.chests.get(object.id)!,
        config = CHESTS[object.chest!];
      if (config.key && !takeFromBag(p.bag, config.key, 1)) {
        this.cancel(p);
        this.error(p, 'key');
        continue;
      }
      const stacks: LootStack[] = chestRewards(object.chest!, this.random).map((r, i) => {
        return {
          ...r,
          ownerId: p.characterId,
          x: object.at.x + Math.sin(i * 2.4) * 0.35,
          z: object.at.z + Math.cos(i * 2.4) * 0.35,
          exclusiveMs: CHEST_EXCLUSIVE_MS,
          lifetimeMs: CHEST_LOOT_LIFETIME_MS,
        };
      });
      state.phase = 'settling';
      state.until = 0;
      chest.phase = 'settling';
      chest.until = 0;
      this.publish(chest);
      p.conn.send({ t: 'interaction', state: { ...state } });
      this.host.transfer(
        p,
        {
          kind: 'chest',
          worldKey: this.host.worldKey,
          objectId: object.id,
          generation: chest.generation,
          cooldownMs: config.cooldownMs,
          stacks,
        },
        now,
        (id, at) => {
          chest.generation++;
          chest.phase = 'cooldown';
          chest.until = at + config.cooldownMs;
          this.actions.delete(p.id);
          this.publish(chest);
          this.host.drops(stacks, id, at);
          this.host.chestOpened?.(p);
          p.conn.send({ t: 'interaction', state: null });
        },
      );
    }
  }
  private publish(chest: ChestState): void {
    this.host.broadcast({ t: 'chests', states: [{ ...chest }] });
  }
}
