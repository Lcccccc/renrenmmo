import { describe, expect, it } from 'vitest';
import { SKILLS, defaultAppearance, emptyMap, maxMana, totalXpForLevel } from '@mmo/shared';
import type { ServerMsg } from '@mmo/shared';
import { World } from '../src/world';

function setup() {
  const messages: ServerMsg[] = [];
  const world = new World(emptyMap(256), () => .99, undefined, undefined, () => .99, () => .99, () => .99);
  const id = world.join('寒霜验证', { send: m => messages.push(m) }, 0, { x: 80.5, z: 80.5 }, undefined,
    {}, null, { characterId: 1, classId: 'mage', faction: 'stonewatch', appearance: defaultAppearance('male'),
      xp: totalXpForLevel(30), equipment: { mainHand: 'mage_staff_7' } });
  const p = world['players'].get(id)!;
  p.mana = maxMana('mage', 30);
  const targetId = world.spawnMonster(81.5, 80.5, 'demon', 30);
  const m = world['monstersById'].get(targetId)!;
  m.maxHp = m.hp = 10000;
  world.setTarget(id, targetId, 1, false, true);
  return { world, id, p, m, messages };
}

describe('寒霜风暴', () => {
  it('读条结束才结算范围伤害并减速目标', () => {
    const { world, id, p, m, messages } = setup();
    expect(world.useSkill(id, 'frostStorm', 0)).toBe(true);
    expect(p.mageCast?.skill).toBe('frostStorm');
    expect(m.hp).toBe(m.maxHp);
    world.tick(SKILLS.frostStorm.castMs!);
    expect(m.hp).toBeLessThan(m.maxHp);
    expect(m.frostUntil).toBeGreaterThanOrEqual(SKILLS.frostStorm.castMs!);
    expect(p.mageCast).toBeUndefined();
    expect(p.skillCooldowns.frostStorm).toBe(SKILLS.frostStorm.castMs! + SKILLS.frostStorm.cooldownMs);
    expect(messages.some(msg => msg.t === 'spellRelease' && msg.skill === 'frostStorm')).toBe(true);
  });
});