import { expect, it } from 'vitest';
import { ANCIENT_DRAGON, defaultAppearance, generateMap, TICK_MS, totalXpForLevel } from '@mmo/shared';
import type { BossCast, Equipment, ServerMsg } from '@mmo/shared';
import { World } from '../src/world';

const weapons = ['blade_7', 'pistol_7', 'axe_6', 'pistol_6', 'pistol_7'] as const;
const map = generateMap(20261127);

/** 桥面较窄，近战穿过吐息起点，远程退到扇形外，震地沿桥向外走。 */
function escapeOffset(cast: BossCast, dx: number, dz: number): number | undefined {
  const distance = Math.hypot(dx, dz), side = Math.sign(dx);
  if (cast.skill === 'slam') return distance <= ANCIENT_DRAGON.slam.radius ? side * (ANCIENT_DRAGON.slam.radius + .8) : undefined;
  const along = dx * Math.sin(cast.yaw) + dz * Math.cos(cast.yaw);
  const { range, halfAngle } = ANCIENT_DRAGON.breath;
  if (distance > range || along < distance * Math.cos(halfAngle)) return;
  return Math.abs(dx) < 5 ? -side * 2 : side * (range + 1);
}

it.each([3, 4, 5])('%i 名满级角色混用近战和手枪，走位、用药后在 1.5–4 分钟内击败 30 级巨龙', count => {
  const world = new World(map, () => .4);
  const bossId = world.spawnWorldBoss({ defeats: 10, readyAt: 0 })!;
  const boss = world.getMonster(bossId)!;
  const warnings: { cast: BossCast | null } = { cast: null };
  const connection = { send(m: ServerMsg) { if (m.t === 'bossCast') warnings.cast = m.cast; } };
  const party = weapons.slice(0, count).map((mainHand, index) => {
    const gun = mainHand.startsWith('pistol');
    const gear: Equipment = { mainHand, chest: 'plate_chest_4', head: 'plate_head_3', hands: 'plate_hands_2',
      legs: 'plate_legs_2', feet: 'plate_feet_2', ...(!gun && { offHand: 'shield_5' }) };
    const start = { x: boss.x + (gun ? 9 : 2) * (index % 2 ? -1 : 1), z: boss.z + (index ? .25 : 0) };
    const id = world.join('团员' + index, connection, 0, start, undefined, { battle_sigil: 50, concentrated_potion: 30 }, null,
      { characterId: 100 + index, faction: 'stonewatch', appearance: defaultAppearance('male'), xp: totalXpForLevel(30), equipment: gear });
    world.setTarget(id, bossId);
    return { id, mainHand, start, avoiding: false };
  });

  let elapsed = 0;
  while (elapsed < 240_000 && !world.getMonster(bossId)!.dead) {
    elapsed += TICK_MS;
    const cast = warnings.cast;
    for (const member of party) {
      const { id, mainHand, start } = member, player = world.getPlayer(id)!;
      if (cast && !member.avoiding) {
        const offset = escapeOffset(cast, player.x - boss.x, player.z - boss.z);
        if (offset !== undefined) {
          world.setTarget(id, 0);
          world.moveTo(id, boss.x + offset, boss.z, elapsed);
          member.avoiding = true;
        }
      } else if (!cast && member.avoiding) {
        world.moveTo(id, start.x, start.z, elapsed);
        world.setTarget(id, bossId);
        member.avoiding = false;
      }
      if (player.hp < 91) world.useItem(id, 'concentrated_potion', elapsed);
      if (elapsed % 1000 === 0) {
        if (mainHand === 'axe_6') world.useSkill(id, 'armorBreak', elapsed);
        if (mainHand === 'blade_7' && player.hp < 125) world.useSkill(id, 'guard', elapsed);
      }
    }
    world.tick(elapsed);
  }
  expect(world.getMonster(bossId)!.dead).toBe(true);
  expect(elapsed).toBeGreaterThanOrEqual(90_000);
});
