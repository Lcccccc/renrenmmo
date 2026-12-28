import { describe, expect, it } from 'vitest';
import { SKILLS, SKILL_IDS } from '@mmo/shared';
import { actionIcons, skillDescription, skillLabel } from '../src/actionBar';
import { defaultBindings } from '../src/actionBindings';

describe('游侠范围射击界面', () => {
  it('名称和说明随弓枪切换，枪械说明保留弹药提示', () => {
    expect(skillLabel('volleyShot', false)).toBe('箭雨齐射');
    expect(skillLabel('volleyShot', true)).toBe('弹雨齐射');
    expect(skillLabel('piercingShot', false)).toBe('破空射击');
    expect(skillLabel('piercingShot', true)).toBe('破空射击');
    expect(skillDescription('volleyShot', false)).toBe('向目标方向射出 7 发箭，对前方 8 米内最多 6 名敌人各造成 90% 伤害。消耗 20 专注。');
    expect(skillDescription('volleyShot', true)).toContain('射出 7 发弹');
    expect(skillDescription('piercingShot', true)).toContain('破空弹');
    expect(skillDescription('piercingShot', true)).toContain('每次施放消耗 1 发弹药');
  });

  it('两个技能都有独立图标和职业归属，新角色快捷栏不预置职业技能', () => {
    for (const id of ['volleyShot', 'piercingShot'] as const) {
      expect(actionIcons[id]).toBe(id);
      expect(SKILL_IDS).toContain(id);
      expect(SKILLS[id].focusCost).toBeGreaterThan(0);
    }
    expect(defaultBindings('archer').map(binding => binding?.id)).toEqual(
      [undefined, undefined, undefined, 'potion', 'dodge', undefined, undefined, undefined, 'jump', 'bandage']);
  });
});
