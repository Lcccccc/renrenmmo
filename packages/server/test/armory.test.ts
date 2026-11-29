import { describe, expect, it } from 'vitest';
import {
  BAG_SIZE,
  DROP_PICKUP_DELAY_MS,
  EQUIP_SLOTS,
  MONSTER_ATTACK_DAMAGE,
  POTION_COOLDOWN_MS,
  REGEN_DELAY_MS,
  TREASURE_LOOT,
  armoredDamage,
  bagTotals,
  combatStats,
  defaultAppearance,
  emptyMap,
  expeditionSites,
  generateMap,
} from '@mmo/shared';
import type { Equipment, Faction, Inventory, ItemId, ServerMsg } from '@mmo/shared';
import { World } from '../src/world';

function join(
  world: World,
  faction: Faction,
  gear: Equipment = {},
  items: Inventory = {},
  hp = 100,
  x = 80.5,
  z = 80.5,
) {
  const messages: ServerMsg[] = [];
  const id = world.join(faction, { send: (msg) => messages.push(msg) }, 0, { x, z }, hp, items, null, {
    characterId: faction === 'stonewatch' ? 1 : 2,
    faction,
    appearance: defaultAppearance('male'),
    equipment: gear,
  });
  return { id, messages };
}
const armor: Equipment = {
  head: 'plate_head_2',
  chest: 'plate_chest_2',
  hands: 'plate_hands_2',
  legs: 'plate_legs_2',
  feet: 'plate_feet_2',
  offHand: 'shield_3',
  mainHand: 'hammer_5',
};

describe('装备进入权威世界', () => {
  it('玩家与行尸攻击共享护甲减伤，下一击使用武器间隔', () => {
    const pvp = new World(emptyMap(), () => 0.9);
    const a = join(pvp, 'stonewatch', { mainHand: 'axe_2' }),
      b = join(pvp, 'tidebound', armor);
    pvp.setTarget(a.id, b.id);
    pvp.tick(0);
    const attacker = combatStats({ mainHand: 'axe_2' }),
      target = combatStats(armor);
    const dmg = armoredDamage(attacker.damage, target.armor);
    expect(pvp.getPlayer(b.id)?.hp).toBe(100 - dmg);
    pvp.tick(attacker.interval - 1);
    expect(pvp.getPlayer(b.id)?.hp).toBe(100 - dmg);
    pvp.tick(attacker.interval);
    expect(pvp.getPlayer(b.id)?.hp).toBe(100 - 2 * dmg);

    const pve = new World(emptyMap(), () => 0.9);
    const p = join(pve, 'tidebound', armor);
    pve.spawnMonster(80.6, 80.5);
    pve.tick(0);
    expect(pve.getPlayer(p.id)?.hp).toBe(100 - armoredDamage(MONSTER_ATTACK_DAMAGE, target.armor));
  });
  it('七件穿戴物和行囊按种类合堆，获胜者收到全部，重新进入视野时装备与私有背包一致', () => {
    const world = new World(emptyMap(), () => 0.9);
    const a = join(world, 'stonewatch'),
      b = join(world, 'tidebound', armor, { hammer_5: 1, shield_3: 1, gold: 20 }, 1);
    world.setTarget(a.id, b.id);
    world.tick(0);
    expect(world.getPlayer(b.id)).toMatchObject({ equipment: {}, slots: [], items: {} });
    expect(b.messages).toContainEqual({ t: 'equipment', id: b.id, equipment: {} });
    const drops = b.messages.flatMap((m) => (m.t === 'enter' ? m.entities : [])).filter((e) => e.kind === 'drop');
    expect(drops).toHaveLength(8);
    expect(drops.find((d) => d.item === 'hammer_5')?.count).toBe(2);
    for (let n = 0; n < 9; n++) world.tick(DROP_PICKUP_DELAY_MS + n * 50);
    const won = world.getPlayer(a.id)!;
    expect(won.items).toMatchObject({ gold: 20, hammer_5: 2, shield_3: 2 });
    Object.values(armor).forEach((id) => expect(won.items[id]).toBeGreaterThan(0));
    for (const slot of EQUIP_SLOTS) expect(world.equip(a.id, armor[slot]!)).toBe(true);
    const observer = join(world, 'tidebound');
    const entered = observer.messages
      .flatMap((m) => (m.t === 'enter' ? m.entities : []))
      .find((e) => e.id === a.id);
    expect(entered).toMatchObject({ equipment: armor });
    const inv = a.messages.filter((m) => m.t === 'inv').at(-1)!;
    expect(bagTotals(inv)).toEqual({ gold: 20, hammer_5: 1, shield_3: 1 });
  });
  it('普通掉落也允许部分拾取，剩余堆向所有观察者重新展示', () => {
    const world = new World(emptyMap(), () => 0.9);
    const p = join(world, 'stonewatch', {}, { sword: BAG_SIZE - 1, potion: 19 });
    const drop = world.spawnDrop('potion', 7, 80.5, 80.5, 0);
    world.tick(DROP_PICKUP_DELAY_MS);
    expect(world.getPlayer(p.id)?.items.potion).toBe(20);
    expect(world.dropCount).toBe(1);
    expect(
      p.messages
        .flatMap((m) => (m.t === 'enter' ? m.entities : []))
        .filter((e) => e.id === drop)
        .at(-1),
    ).toMatchObject({ count: 6 });
  });
  it('补给共用冷却，绷带要求脱战且站定，恢复量受最大生命值限制', () => {
    const world = new World(emptyMap(), () => 0.9);
    const p = join(world, 'stonewatch', {}, { bandage: 2, greater_potion: 1, potion: 1 }, 1);
    expect(world.useItem(p.id, 'bandage', POTION_COOLDOWN_MS)).toBe(false);
    world.moveTo(p.id, 82, 80.5);
    expect(world.useItem(p.id, 'bandage', REGEN_DELAY_MS)).toBe(false);
    expect(world.useItem(p.id, 'greater_potion', REGEN_DELAY_MS)).toBe(true);
    expect(world.getPlayer(p.id)?.hp).toBe(66);
    expect(world.useItem(p.id, 'potion', REGEN_DELAY_MS + 1)).toBe(false);
    expect(world.useItem(p.id, 'potion', REGEN_DELAY_MS + POTION_COOLDOWN_MS)).toBe(true);
    expect(world.getPlayer(p.id)?.hp).toBe(100);
    const b = join(world, 'tidebound', {}, { bandage: 1 }, 30);
    expect(world.useItem(b.id, 'bandage', REGEN_DELAY_MS)).toBe(true);
    expect(world.getPlayer(b.id)?.hp).toBe(50);
  });
  it('布甲的脱战回复随时间生效', () => {
    const world = new World(emptyMap(), () => 0.9);
    const cloth = join(world, 'stonewatch', { chest: 'cloth_chest_2' }, {}, 10);
    const plate = join(world, 'tidebound', { chest: 'plate_chest_2' }, {}, 10);
    for (let now = 0; now <= REGEN_DELAY_MS + 3000; now += 50) world.tick(now);
    expect(world.getPlayer(cloth.id)!.hp - world.getPlayer(plate.id)!.hp).toBeGreaterThanOrEqual(5);
  });
  it('同一掉落随机数在火点可以命中珍品池', () => {
    const map = generateMap(20261127),
      point = expeditionSites(map, 'stonewatch')[0];
    function drops(x: number, z: number): ItemId[] {
      const rolls = [0.5, 0.5, 0.5, 0.9, 0.9, 0.15, 0.4, 0.5];
      let i = 0;
      const world = new World(map, () => rolls[i++] ?? 0.9);
      const { id, messages } = join(world, 'stonewatch', armor, {}, 100, x, z);
      const mob = world.spawnMonster(x + 0.3, z);
      world.setTarget(id, mob);
      for (let t = 0; t < 5000 && !world.getMonster(mob)?.dead; t += 50) world.tick(t);
      return messages
        .flatMap((m) => (m.t === 'enter' ? m.entities : []))
        .flatMap((e) => (e.kind === 'drop' ? [e.item] : []));
    }
    expect(drops(point.x, point.z).some((id) => TREASURE_LOOT.includes(id))).toBe(true);
    expect(drops(40.5, 40.5).some((id) => TREASURE_LOOT.includes(id))).toBe(false);
  });
});
