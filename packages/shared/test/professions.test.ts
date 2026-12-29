import { describe, expect, it } from 'vitest';
import {
  CHARACTER_CLASSES, CLASS_SETS, CLASS_SKILLS, EQUIPMENT_SETS, ITEM_IDS, ITEMS, PASSIVES, SKILLS,
  STARTING_ITEMS, canEquip, canEquipClass, decodeClientMsg, readFocus, skillForClass,
} from '../src';

describe('职业目录一致性', () => {
  it('每个职业有完整独有主动技能、两个被动和完整的七件军装成长路线', () => {
    expect(new Set(Object.values(CLASS_SKILLS).flat()).size).toBe(35);
    expect(new Set(Object.values(CLASS_SETS).flat()).size).toBe(28);
    for (const role of CHARACTER_CLASSES) {
      expect(CLASS_SKILLS[role].map(id => SKILLS[id].level)).toEqual(
        role === 'adventurer' ? [2, 2, 8, 5, 6, 7, 10, 9, 10, 5, 15, 2, 4]
          : role === 'archer' ? [2, 5, 5, 8, 8, 12, 15, 12, 12] : role === 'knight' ? [2, 5, 8, 5, 12, 18, 6] : [2, 2, 8, 5, 10, 18, 18]);
      expect(PASSIVES[role].map(p => p.level)).toEqual([20, 25]);
      expect(skillForClass(role, 'jump') && skillForClass(role, 'dodge')).toBe(true);
      for (const id of CLASS_SKILLS[role]) expect(CHARACTER_CLASSES.filter(c => skillForClass(c, id))).toEqual(id === 'shieldBash' ? ['adventurer', 'knight'] : [role]);
      for (const item of STARTING_ITEMS[role]) expect(canEquip(role, 1, item), item).toBe(true);
      for (const [n, id] of CLASS_SETS[role].entries()) {
        const set = EQUIPMENT_SETS[id];
        expect(set.tier).toBe(n + 1);
        expect(Object.keys(set.items)).toHaveLength(7);
        for (const item of Object.values(set.items)) {
          expect(canEquipClass(role, item), item).toBe(true);
          expect(ITEMS[item].material).toBe(({ adventurer: 'mail', knight: 'plate', archer: 'leather', mage: 'cloth' })[role]);
        }
      }
    }
  });
  it('职业限定覆盖所有装备，只有拾荒者共用', () => {
    for (const item of ITEM_IDS.filter(id => ITEMS[id].slot)) {
      expect(CHARACTER_CLASSES.filter(c => canEquipClass(c, item)), item)
        .toHaveLength(ITEMS[item].set === 'scavenger' ? 4 : 1);
    }
  });
  it('重塑请求仅允许选职业，后跃必须传有效方向', () => {
    const msg = { t: 'confirmProfession', classId: 'archer' };
    expect(decodeClientMsg(JSON.stringify(msg))).toEqual(msg);
    for (const bad of [{ ...msg, gold: 1 }, { ...msg, classId: 'ranger' }, { t: 'skill', skill: 'backstep' },
      { t: 'skill', skill: 'backstep', direction: { x: 0, z: 0 } },
      { t: 'skill', skill: 'volleyShot' }, { t: 'skill', skill: 'piercingShot', direction: { x: 0, z: 0 } }]) {
      expect(decodeClientMsg(JSON.stringify(bad))).toBeNull();
    }
    for (const skill of ['volleyShot', 'piercingShot']) {
      expect(decodeClientMsg(JSON.stringify({ t: 'skill', skill, direction: { x: 0, z: 1 } })))
        .toEqual({ t: 'skill', skill, direction: { x: 0, z: 1 } });
    }
    expect([0, -1, 1.9, 200, NaN].map(readFocus)).toEqual([0, 0, 2, 100, 100]);
  });
});
