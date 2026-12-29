import { describe, expect, it } from 'vitest';
import {
  autoAttributesForLevel, combatStats, defaultAppearance, emptyMap, EMPTY_TALENT_STATE, REGEN_DELAY_MS, talentEffects, totalXpForLevel, TALENT_SPECS, TALENT_ROUTE_MAX_POINTS, talentPointsForLevel, learnTalentProblem,
} from '@mmo/shared';
import type { CharacterClass, Equipment, ServerMsg, TalentState } from '@mmo/shared';
import { World, type WorldPersistence } from '../src/world';

const now = REGEN_DELAY_MS + 10;
const pos = { x: 80.5, z: 80.5 };

function setup(role: CharacterClass = 'adventurer', level = 10, persistence?: WorldPersistence,
  equipment: Equipment = {}, talents: TalentState = EMPTY_TALENT_STATE) {
  const world = new World(emptyMap(256), () => .99, persistence, undefined, undefined, undefined, () => .99,
    undefined, undefined, undefined, undefined, undefined, undefined, () => .99);
  const messages: ServerMsg[] = [];
  const profile = {
    characterId: 12, faction: 'stonewatch' as const, appearance: defaultAppearance('male'),
    classId: role, xp: totalXpForLevel(level), equipment, talents, mana: 66.75, focus: 31,
  };
  const id = world.join('天赋验证', { send: msg => messages.push(msg) }, 0, pos, 60, { battle_sigil: 5 }, null, profile);
  const p = world['players'].get(id)!;
  return { world, id, messages, p, profile };
}

const learn = (nodeId: string, requestId: number, revision: number, count = 1) =>
  ({ t: 'learnTalent' as const, requestId, revision, nodeId, count });
const reset = (requestId: number, revision: number) =>
  ({ t: 'resetTalents' as const, requestId, revision });

describe('职业天赋与自由加点', () => {
  it('2 级起无需预选路线，可跨四条路线自由学习，主修按投入最多的路线自动归纳', () => {
    const { world, id, messages, p } = setup('adventurer', 6);
    expect(messages).toContainEqual(expect.objectContaining({
      t: 'talentState', classId: 'adventurer', spec: null, available: 6, learned: ['dodge', 'jump'],
    }));

    world.learnTalent(id, learn('prot_battle_shout', 1, 0), now);
    expect(p.learnedSkills.has('battleShout')).toBe(true);
    expect(p.talents).toMatchObject({ spec: 'protection', revision: 1, investment: { prot_battle_shout: 1 } });
    expect(messages).toContainEqual(expect.objectContaining({
      t: 'talentState', requestId: 1, spec: 'protection', available: 5, revision: 1,
    }));

    // 不锁定路线：防护投入 1 点后仍可直接学习狂暴路线的蓄力重击。
    world.learnTalent(id, learn('fury_charged_strike', 2, 1), now);
    expect(p.learnedSkills.has('chargedStrike')).toBe(true);
    expect(p.talents.investment).toEqual({ prot_battle_shout: 1, fury_charged_strike: 1 });
    expect(p.talents.spec).toBe('protection');
    expect(messages).toContainEqual(expect.objectContaining({
      t: 'talentState', requestId: 2, available: 4, revision: 2,
    }));

    // 再投入两点狂暴后主修自动切换。
    world.learnTalent(id, learn('fury_bloodlust', 3, 2, 2), now);
    expect(p.talents.spec).toBe('fury');
    expect(p.talents.investment).toEqual({ prot_battle_shout: 1, fury_charged_strike: 1, fury_bloodlust: 2 });

    messages.length = 0;
    world.learnTalent(id, learn('prot_war_taunt', 4, 3), now);
    expect(p.learnedSkills.has('warTaunt')).toBe(true);
    expect(messages.filter(m => m.t === 'talentError')).toHaveLength(0);
  });

  it('等级不足或前置未满足时拒绝，重置返还全部天赋点并清空已学技能', () => {
    const { world, id, messages, p } = setup('adventurer', 6);
    world.learnTalent(id, learn('prot_war_taunt', 1, 0), now);
    expect(messages).toContainEqual({ t: 'talentError', requestId: 1, text: '需要先学习前置天赋。' });
    world.learnTalent(id, learn('prot_battle_shout', 2, 0), now);
    world.learnTalent(id, learn('prot_war_taunt', 3, 1), now);
    messages.length = 0;
    world.learnTalent(id, learn('fury_whirlwind', 4, 2), now);
    expect(messages).toContainEqual({ t: 'talentError', requestId: 4, text: '15 级可学习该天赋。' });
    expect(p.talents.investment).toEqual({ prot_battle_shout: 1, prot_war_taunt: 1 });

    world.resetTalents(id, reset(5, 2), now);
    expect(p.talents).toEqual({ spec: null, investment: {}, revision: 3 });
    expect(p.learnedSkills.has('warTaunt')).toBe(false);
    expect(p.learnedSkills.has('dodge')).toBe(true);
    expect(messages).toContainEqual(expect.objectContaining({
      t: 'talentState', requestId: 5, spec: null, available: 6, spent: 0, revision: 3,
    }));
  });

  it('被动天赋叠加到自动属性与护甲，已学技能才能通过严格校验释放', () => {
    const { world, id, messages, p } = setup('adventurer', 6);
    const baseHp = p.maxHp;
    expect(p.attributes.strength).toBe(autoAttributesForLevel('adventurer', 6).strength);
    world.learnTalent(id, learn('prot_iron_body', 1, 0), now);
    expect(p.talents.investment.prot_iron_body).toBe(1);
    expect(p.attributes.strength).toBe(autoAttributesForLevel('adventurer', 6).strength + 1);
    expect(p.maxHp).toBe(baseHp + 2);
    expect(p.stats.armor).toBe(combatStats({}, {}, {}, 'adventurer', 6, .05).armor);

    messages.length = 0;
    expect(world.useSkill(id, 'charge', now)).toBe(false);
    expect(messages).toContainEqual({ t: 'skillError', skill: 'charge', reason: 'unlearned' });
    world.learnTalent(id, learn('prot_battle_shout', 2, 1), now);
    world.learnTalent(id, learn('prot_charge', 3, 2), now);
    messages.length = 0;
    world.useSkill(id, 'charge', now);
    expect(messages.filter(m => m.t === 'skillError' && m.reason === 'unlearned')).toHaveLength(0);
  });

  it('推荐加点优先填满当前主修路线，未投入时默认第一条路线', () => {
    const { world, id, messages, p } = setup('adventurer', 12);
    world.autoLearnTalents(id, { t: 'autoLearnTalents', requestId: 1, revision: 0 }, now);
    expect(p.talents.revision).toBe(1);
    expect(p.talents.spec).toBe('protection');
    expect(p.talents.investment.prot_battle_shout).toBe(1);
    expect(p.learnedSkills.has('battleShout')).toBe(true);
    expect(p.learnedSkills.has('chargedStrike')).toBe(false);
    expect(messages.find(m => m.t === 'talentState' && m.requestId === 1)).toMatchObject({
      spec: 'protection', available: 0, spent: 15, revision: 1,
    });

    const second = setup('adventurer', 12);
    second.world.learnTalent(second.id, learn('fury_charged_strike', 1, 0), now);
    second.world.autoLearnTalents(second.id, { t: 'autoLearnTalents', requestId: 2, revision: 1 }, now);
    expect(second.p.talents.spec).toBe('fury');
    expect(second.p.learnedSkills.has('chargedStrike')).toBe(true);
    expect(second.p.learnedSkills.has('battleShout')).toBe(false);
  });

  it('法师专精与混搭：火法伤害最高，冰法控制最久，混搭介于两者之间', () => {
    const fire = talentEffects('mage', {
      investment: {
        fire_fire_bolt: 1, fire_power: 6, fire_mana_flow: 1, fire_focus: 6, fire_arcane_burst: 1, fire_overload: 4, fire_mastery: 3,
      },
    });
    const frost = talentEffects('mage', {
      investment: {
        frost_frost_bolt: 1, frost_focus: 6, frost_mana_flow: 1, frost_resolve: 6, frost_arcane_burst: 1, frost_overload: 4, frost_mastery: 3,
      },
    });
    const hybrid = talentEffects('mage', {
      investment: { fire_fire_bolt: 1, fire_power: 6, frost_frost_bolt: 1, frost_focus: 6, frost_mana_flow: 1 },
    });
    expect(fire.damagePct).toBeGreaterThan(hybrid.damagePct);
    expect(hybrid.damagePct).toBeGreaterThan(0);
    expect(frost.controlPct).toBeGreaterThan(hybrid.controlPct);
    expect(hybrid.controlPct).toBeGreaterThan(0);
    expect(fire.damagePct).toBeGreaterThan(0);
  });

  it('每个职业有 4 条 30 点路线，30 级共 40 点，高阶节点需要路线基础点数', () => {
    for (const role of ['adventurer', 'knight', 'mage', 'archer'] as const) {
      const specs = TALENT_SPECS[role];
      expect(specs).toHaveLength(4);
      for (const spec of specs) {
        expect(spec.nodes.reduce((sum, node) => sum + node.maxRank, 0)).toBe(TALENT_ROUTE_MAX_POINTS);
        expect(spec.milestones.map(m => m.points)).toEqual([10, 20, 30]);
      }
    }
    expect(talentPointsForLevel(30)).toBe(40);
    expect(talentPointsForLevel(1)).toBe(0);

    const state = { spec: null, investment: { vanguard_charge: 1, vanguard_shield_bash: 1 }, revision: 0 };
    expect(learnTalentProblem('adventurer', 30, state, 'vanguard_repel', 1)).toBe('需要在本路线先投入 8 点天赋。');
    const ready = { spec: 'vanguard' as const, investment: {
      vanguard_charge: 1, vanguard_march: 6, vanguard_shield_bash: 1,
    }, revision: 0 };
    expect(learnTalentProblem('adventurer', 30, ready, 'vanguard_repel', 1)).toBeUndefined();
  });

  it('路线里程碑按投入点数自动生效，主路线 30 点加副路线 10 点可同时触发', () => {
    const effects = talentEffects('adventurer', {
      investment: {
        prot_battle_shout: 1, prot_iron_body: 5, prot_rend: 1, prot_war_taunt: 1, prot_charge: 1, prot_guard: 1,
        vanguard_charge: 1, vanguard_march: 6, vanguard_shield_bash: 1, vanguard_iron_will: 2,
      },
    });
    // 防护 10 点里程碑：力量 +1，护甲 +4%；先锋 10 点里程碑：力量 +1，控制时长 +4%。
    expect(effects.attributes.strength).toBeGreaterThanOrEqual(10);
    expect(effects.armorPct).toBeGreaterThanOrEqual(.29);
    expect(effects.controlPct).toBeGreaterThanOrEqual(.04);
  });

  it('存档确认前不生效，确认后发回执与属性，重复请求号和过期版本被拒绝', () => {
    const pending: Parameters<WorldPersistence['transfer']>[] = [];
    const { world, id, messages, p } = setup('adventurer', 6, { save() {}, transfer: (...args) => pending.push(args) });
    world.learnTalent(id, learn('prot_battle_shout', 5, 0), now);
    world.learnTalent(id, learn('prot_battle_shout', 5, 0), now);
    expect(pending).toHaveLength(1);
    expect(pending[0][2]).toEqual({
      kind: 'talents', classId: 'adventurer', revision: 0, spec: 'protection', investment: { prot_battle_shout: 1 },
    });
    expect(p.talents).toEqual({ spec: null, investment: {}, revision: 0 });
    pending[0][3]('第一次', now + 2);
    expect(p.talents).toMatchObject({ spec: 'protection', revision: 1, investment: { prot_battle_shout: 1 } });
    expect(messages).toContainEqual(expect.objectContaining({ t: 'talentState', requestId: 5, spec: 'protection' }));
    expect(messages).toContainEqual(expect.objectContaining({ t: 'attributeState' }));

    messages.length = 0;
    world.learnTalent(id, learn('fury_charged_strike', 6, 0), now);
    expect(messages).toContainEqual({ t: 'talentError', requestId: 6, text: '天赋状态已变化，请重新学习。' });
    expect(messages.some(m => m.t === 'talentState' && m.requestId === undefined)).toBe(true);
    expect(p.talents.investment).toEqual({ prot_battle_shout: 1 });
  });
});