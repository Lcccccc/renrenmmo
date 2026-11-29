import { describe, expect, it } from 'vitest';
import {
  defaultAppearance, DROP_LIFETIME_MS, DROP_PICKUP_DELAY_MS, emptyMap, FACTIONS, PLAYER_RESPAWN_MS,
  PVP_DISCONNECT_MS, PVP_LOOT_EXCLUSIVE_MS, STATE_DEAD, villageAt, villagePositions,
} from '@mmo/shared';
import type { AvatarModel, Faction, Inventory, ItemId, ServerMsg } from '@mmo/shared';
import type { CharacterState } from '../src/characters';
import type { LootTransfer } from '../src/pvpLoot';
import { World } from '../src/world';

function record() {
  const messages: ServerMsg[] = [];
  return { messages, conn: { send: (msg: ServerMsg) => messages.push(msg) } };
}

function put(world: World, characterId: number, faction: Faction, x: number, z: number,
  hp = 100, items: Inventory = {}, weapon: ItemId | null = null, model: AvatarModel = 'male') {
  const { conn, messages } = record();
  const id = world.join(`角色${characterId}`, conn, 0, { x, z }, hp, items, weapon,
    { characterId, faction, appearance: defaultAppearance(model) });
  return { id, messages };
}

function dropCount(messages: readonly ServerMsg[], item: ItemId): number | undefined {
  return messages.flatMap((msg) => msg.t === 'enter' ? msg.entities : [])
    .filter((entity) => entity.kind === 'drop').reverse().find((entity) => entity.item === item)?.count;
}

describe('野外阵营战斗', () => {
  it.each(FACTIONS)('%s 的同一造型在本村出生，进视野时阵营和模型分别下发', (faction) => {
    const world = new World(emptyMap());
    const { conn, messages } = record();
    const appearance = defaultAppearance('female');
    const id = world.join('守村人', conn, 0, undefined, undefined, {}, null, { characterId: 1, faction, appearance });
    const { x, z } = world.getPlayer(id)!;
    expect(villageAt(villagePositions(world.map.size), x, z)?.faction).toBe(faction);
    expect(messages.flatMap(msg => msg.t === 'enter' ? msg.entities : []).find(e => e.id === id))
      .toMatchObject({ faction, appearance });
  });

  it('在两村内都无法交战，同阵营免伤，墙会挡住近战', () => {
    const map = emptyMap();
    map.blocked[80 * map.size + 81] = 1;
    const world = new World(map);
    const attacker = put(world, 1, 'stonewatch', 80.6, 80.6);
    const ally = put(world, 2, 'stonewatch', 80.7, 80.7, 100, {}, null, 'female');
    const enemy = put(world, 3, 'tidebound', 82.3, 80.6);
    expect(world.setTarget(attacker.id, ally.id)).toBe(false);
    expect(world.setTarget(attacker.id, enemy.id)).toBe(true);
    world.tick(0);
    expect(world.getPlayer(enemy.id)?.hp).toBe(100);

    for (const village of villagePositions(map.size)) {
      const inside = put(world, 4, 'stonewatch', village.x + 13.5, village.z + 0.5);
      const outside = put(world, 5, 'tidebound', village.x + 14.5, village.z + 0.5);
      expect(world.inSafeZone(village.x + 13.5, village.z + 0.5)).toBe(true);
      expect(world.inSafeZone(village.x + 14.5, village.z + 0.5)).toBe(false);
      expect(world.setTarget(inside.id, outside.id)).toBe(false);
      expect(world.setTarget(outside.id, inside.id)).toBe(false);
    }
  });

  it('村界拒绝或解除目标时，通知客户端对应的点选请求', () => {
    const world = new World(emptyMap());
    const attacker = put(world, 1, 'stonewatch', 143.5, 128.5);
    const enemy = put(world, 2, 'tidebound', 141.8, 128.5);
    expect(world.setTarget(attacker.id, enemy.id, 1)).toBe(false);
    expect(attacker.messages.at(-1)).toEqual({ t: 'targetCleared', id: enemy.id, seq: 1 });

    expect(world.moveTo(enemy.id, 142.5, 128.5)).toBe(true);
    for (const now of [50, 100, 150]) world.tick(now);
    expect(world.setTarget(attacker.id, enemy.id, 2)).toBe(true);

    expect(world.moveTo(enemy.id, 141.8, 128.5)).toBe(true);
    for (const now of [200, 250, 300, 350]) world.tick(now);
    expect(attacker.messages.filter(({ t }) => t === 'targetCleared')).toEqual([
      { t: 'targetCleared', id: enemy.id, seq: 1 },
      { t: 'targetCleared', id: enemy.id, seq: 2 },
    ]);
  });

  it('全掉落提交后才可拾取，容量不足的余量保留并按时公开', () => {
    const pending: Array<{ state: CharacterState; change: LootTransfer; confirm: (id: string, time: number) => void }> = [];
    const world = new World(emptyMap(), () => 0.5, {
      save() {},
      transfer(_characterId, state, change, confirm) {
        pending.push({ state, change, confirm });
      },
    });
    const winner = put(world, 11, 'stonewatch', 80.5, 80.5, 100, { sword: 38, potion: 1 });
    const spectator = put(world, 12, 'tidebound', 80.5, 80.5);
    const victim = put(world, 13, 'tidebound', 80.5, 80.5, 12, { sword: 5, gold: 8, potion: 2 }, 'sword');
    world.setTarget(winner.id, victim.id);
    world.tick(0);
    expect(world.getPlayer(victim.id)).toMatchObject({ dead: true, items: {}, weapon: null });
    expect(world.dropCount).toBe(0);
    const death = pending.shift()!;
    expect(death.state).toMatchObject({ hp: 0, items: {}, weapon: null });
    expect(death.change).toMatchObject({ kind: 'death', stacks: [
      { ownerId: 11, item: 'gold', count: 8 },
      { ownerId: 11, item: 'potion', count: 2 },
      { ownerId: 11, item: 'sword', count: 6 },
    ] });
    death.confirm('death', 20);
    expect(dropCount(spectator.messages, 'sword')).toBe(6);
    world.tick(20 + DROP_PICKUP_DELAY_MS);
    world.tick(20 + DROP_PICKUP_DELAY_MS + 50);
    expect(pending).toHaveLength(1);
    expect(pending[0].change).toMatchObject({ kind: 'pickup', key: 'death:gold', count: 8 });
    expect(winner.messages.filter((msg) => msg.t === 'inv')).toHaveLength(1);
    pending.shift()!.confirm('gold', 700);
    world.tick(750);
    const next = pending.shift()!;
    next.confirm('second', 760);
    world.tick(800);
    const last = pending.shift()!;
    expect([next.change, last.change]).toEqual(expect.arrayContaining([
      { kind: 'pickup', key: 'death:sword', before: 6, count: 1 },
      { kind: 'pickup', key: 'death:potion', before: 2, count: 2 },
    ]));
    last.confirm('third', 810);
    expect(dropCount(spectator.messages, 'sword')).toBe(5);
    expect(world.getPlayer(winner.id)?.items).toEqual({ sword: 39, gold: 8, potion: 3 });
    expect(world.getPlayer(spectator.id)?.items).toEqual({});

    world.tick(20 + PVP_LOOT_EXCLUSIVE_MS);
    expect(pending[0].change).toMatchObject({ kind: 'pickup', key: 'death:sword', before: 5, count: 5 });
    pending.shift()!.confirm('public', 20 + PVP_LOOT_EXCLUSIVE_MS);
    expect(world.getPlayer(spectator.id)?.items).toEqual({ sword: 5 });
    expect(world.dropCount).toBe(0);
  });

  it('断线期间能被击败，接回原实体保留复活倒计时和阵营', () => {
    const world = new World(emptyMap());
    const winner = put(world, 1, 'stonewatch', 80.5, 80.5, 100, {}, 'sword');
    const victim = put(world, 2, 'tidebound', 80.6, 80.7, 40, { potion: 2 });
    world.setTarget(winner.id, victim.id);
    world.tick(0);
    world.disconnect(victim.id);
    expect(world.canLeave(victim.id, PVP_DISCONNECT_MS - 1)).toBe(false);
    expect(world.canLeave(victim.id, PVP_DISCONNECT_MS)).toBe(true);
    world.tick(800);
    const { conn, messages } = record();
    world.reconnect(victim.id, conn, 900);
    expect(messages[0]).toMatchObject({ t: 'welcome', selfId: victim.id });
    expect(messages.flatMap((msg) => msg.t === 'enter' ? msg.entities : []).find((e) => e.id === victim.id))
      .toMatchObject({ state: STATE_DEAD, respawnAt: 800 + PLAYER_RESPAWN_MS, faction: 'tidebound', appearance: { model: 'male' } });
    world.tick(800 + PLAYER_RESPAWN_MS);
    const state = world.getPlayer(victim.id)!;
    expect(state).toMatchObject({ hp: 100, dead: false, items: {} });
    expect(villageAt(villagePositions(world.map.size), state.x, state.z)?.faction).toBe('tidebound');
  });

  it('战利品已结算后重连，倒地期间仍会收到全掉落提示，复活后恢复普通背包', () => {
    const world = new World(emptyMap());
    const winner = put(world, 1, 'stonewatch', 80.5, 80.5);
    const victim = put(world, 2, 'tidebound', 80.6, 80.7, 12, { gold: 8 }, 'sword');
    world.setTarget(winner.id, victim.id);
    world.tick(0);

    const rejoin = (now: number) => {
      const { conn, messages } = record();
      world.disconnect(victim.id);
      world.reconnect(victim.id, conn, now);
      return messages.find((msg) => msg.t === 'inv');
    };
    expect(rejoin(100)).toEqual({ t: 'inv', gold: 0, slots: [], equipment: {}, lostInPvp: true });
    world.tick(PLAYER_RESPAWN_MS);
    expect(rejoin(PLAYER_RESPAWN_MS + 100)).toEqual({ t: 'inv', gold: 0, slots: [], equipment: {} });
  });

  it('拾取结算未返回时被杀，已保留的物品随死亡交易落地', () => {
    const pending: Array<{ change: LootTransfer; confirm: (id: string, time: number) => void }> = [];
    const world = new World(emptyMap(), () => 0.5, {
      save() {},
      transfer(_characterId, _state, change, confirm) {
        pending.push({ change, confirm });
      },
    });
    const winner = put(world, 1, 'stonewatch', 80.6, 80.5);
    const victim = put(world, 2, 'tidebound', 80.5, 80.5, 12);
    world.restoreLoot({ key: 'earlier', ownerId: 2, item: 'gold', x: 80.5, z: 80.5, count: 8, settledAt: 0 });
    world.tick(DROP_PICKUP_DELAY_MS);
    expect(pending[0].change).toMatchObject({ kind: 'pickup', key: 'earlier', count: 8 });
    world.setTarget(winner.id, victim.id);
    world.tick(DROP_PICKUP_DELAY_MS + 50);
    expect(pending[1].change).toMatchObject({ kind: 'death', stacks: [{ ownerId: 1, item: 'gold', count: 8 }] });
    pending[0].confirm('earlier-pickup', 660);
    expect(victim.messages.filter((msg) => msg.t === 'inv')).toHaveLength(1);
    expect(world.dropCount).toBe(0);
    pending[1].confirm('defeat', 680);
    expect(victim.messages.at(-1)).toMatchObject({ t: 'inv', gold: 0, slots: [], equipment: {}, lostInPvp: true });
    expect(world.dropCount).toBe(1);
  });

  it('行尸击杀保留物品，已到期的 PvP 物品无法捡起', () => {
    const world = new World(emptyMap());
    const victim = put(world, 1, 'tidebound', 80.5, 80.5, 8, { potion: 2 }, 'sword');
    world.spawnMonster(80.6, 80.6);
    world.tick(0);
    expect(world.getPlayer(victim.id)).toMatchObject({ dead: true, items: { potion: 2 }, weapon: 'sword' });
    const player = put(world, 2, 'stonewatch', 85.5, 80.5);
    world.restoreLoot({ key: 'old', ownerId: 2, item: 'gold', x: 85.5, z: 80.5, count: 8, settledAt: 0 });
    world.tick(DROP_LIFETIME_MS);
    expect(world.getPlayer(player.id)?.items).toEqual({});
    expect(world.dropCount).toBe(0);
  });
});
