import { ATTRIBUTE_KEYS } from './attributes';
import type { AttributePoints } from './attributes';
import type { CharacterClass } from './classes';
import { MAX_LEVEL, SKILL_DESCRIPTIONS } from './progression';
import type { SkillId } from './progression';

export const TALENT_MIN_LEVEL = 2;
/** 30 级满级时一共获得 40 点天赋点。 */
export const TALENT_MAX_POINTS = 40;
/** 每条路线设计为 30 点满：主路线点满后还剩 10 点可辅助其他路线。 */
export const TALENT_ROUTE_MAX_POINTS = 30;

export const TALENT_SPEC_IDS = [
  'protection', 'fury', 'vanguard', 'warlord',
  'guardian', 'crusader', 'oathkeeper', 'inquisitor',
  'fire', 'frost', 'arcane', 'storm',
  'marksman', 'skirmisher', 'stalker', 'barrage',
] as const;
export type TalentSpecId = typeof TALENT_SPEC_IDS[number];

export type TalentIconId =
  | 'talent-protection' | 'talent-fury' | 'talent-vanguard' | 'talent-warlord'
  | 'talent-guardian' | 'talent-crusader' | 'talent-oathkeeper' | 'talent-inquisitor'
  | 'talent-fire' | 'talent-frost' | 'talent-arcane' | 'talent-storm'
  | 'talent-marksman' | 'talent-skirmisher' | 'talent-stalker' | 'talent-barrage'
  | 'talent-might' | 'talent-guard' | 'talent-precision' | 'talent-focus'
  | 'talent-vitality' | 'talent-control' | 'talent-bleed' | 'talent-swift'
  | 'talent-holy' | 'talent-arcane-focus' | 'talent-ward' | 'talent-mastery';

export type TalentNodeKind = 'skill' | 'passive';

export interface TalentNode {
  readonly id: string;
  readonly name: string;
  readonly kind: TalentNodeKind;
  /** 主动技能节点对应的技能编号；被动节点省略。 */
  readonly skillId?: SkillId;
  /** 被动节点图标；主动节点使用技能图标。 */
  readonly icon?: TalentIconId;
  readonly level: number;
  readonly maxRank: number;
  readonly requires?: { readonly nodeId: string; readonly rank: number };
  /** 学习/升级前需要在该路线已投入的基础点数（不含本次要加的点）。 */
  readonly requiredPoints?: number;
  /** 被动每级提供的永久属性，主动节点通常省略。 */
  readonly attributes?: Partial<AttributePoints>;
  /** 被动每级提供的护甲百分比加成（0.05 表示 5%）。 */
  readonly armorPct?: number;
  /** 每级提供的法术或技能伤害加成（0.03 表示 3%）。 */
  readonly damagePct?: number;
  /** 每级提供的控制时长加成（0.06 表示 6%）。 */
  readonly controlPct?: number;
  /** 被动说明；主动技能直接显示技能说明。 */
  readonly description?: string;
}

export interface TalentMilestone {
  readonly points: number;
  readonly name: string;
  readonly description: string;
  readonly attributes?: Partial<AttributePoints>;
  readonly armorPct?: number;
  readonly damagePct?: number;
  readonly controlPct?: number;
}

export interface TalentSpec {
  readonly id: TalentSpecId;
  readonly name: string;
  readonly icon: TalentIconId;
  readonly summary: string;
  readonly color: string;
  /** 路线里程碑：在该路线累计投入达到点数时自动获得的加成。 */
  readonly milestones: readonly TalentMilestone[];
  readonly nodes: readonly TalentNode[];
}

export interface TalentState {
  readonly spec: TalentSpecId | null;
  readonly investment: Readonly<Record<string, number>>;
  readonly revision: number;
}

export interface TalentEffects {
  readonly attributes: AttributePoints;
  readonly armorPct: number;
  readonly damagePct: number;
  readonly controlPct: number;
}

export const EMPTY_TALENT_STATE: Readonly<TalentState> = { spec: null, investment: {}, revision: 0 };

interface PassiveOptions {
  icon: TalentIconId;
  description: string;
  attributes?: Partial<AttributePoints>;
  armorPct?: number;
  damagePct?: number;
  controlPct?: number;
  requires?: TalentNode['requires'];
  requiredPoints?: number;
}

const passive = (id: string, name: string, level: number, maxRank: number, options: PassiveOptions): TalentNode => ({
  id, name, kind: 'passive', level, maxRank, icon: options.icon, description: options.description,
  ...(options.attributes && { attributes: options.attributes }),
  ...(options.armorPct && { armorPct: options.armorPct }),
  ...(options.damagePct && { damagePct: options.damagePct }),
  ...(options.controlPct && { controlPct: options.controlPct }),
  ...(options.requires && { requires: options.requires }),
  ...(options.requiredPoints && { requiredPoints: options.requiredPoints }),
});

const active = (id: string, name: string, skillId: SkillId, level: number,
  requires?: TalentNode['requires'], requiredPoints?: number): TalentNode => ({
  id, name, kind: 'skill', skillId, level, maxRank: 1,
  ...(requires && { requires }), ...(requiredPoints && { requiredPoints }),
});

const milestone = (points: number, name: string, description: string,
  options: Omit<TalentMilestone, 'points' | 'name' | 'description'> = {}): TalentMilestone => ({
  points, name, description,
  ...(options.attributes && { attributes: options.attributes }),
  ...(options.armorPct && { armorPct: options.armorPct }),
  ...(options.damagePct && { damagePct: options.damagePct }),
  ...(options.controlPct && { controlPct: options.controlPct }),
});

const req = (nodeId: string, rank = 1): TalentNode['requires'] => ({ nodeId, rank });

export const TALENT_SPECS: Readonly<Record<CharacterClass, readonly TalentSpec[]>> = {
  adventurer: [
    {
      id: 'protection', name: '防护', icon: 'talent-protection', color: '#c89b55',
      summary: '以战吼、格挡和嘲讽守住阵线，拥有更高的护甲，适合承担伤害。',
      milestones: [
        milestone(10, '坚守', '防护路线投入 10 点：力量 +1，护甲 +4%。', { attributes: { strength: 1 }, armorPct: .04 }),
        milestone(20, '铁壁', '防护路线投入 20 点：力量 +2，护甲 +8%。', { attributes: { strength: 2 }, armorPct: .08 }),
        milestone(30, '不动壁垒', '防护路线投入 30 点：力量 +2，护甲 +10%，控制时长 +5%。', { attributes: { strength: 2 }, armorPct: .10, controlPct: .05 }),
      ],
      nodes: [
        active('prot_battle_shout', '战吼', 'battleShout', 2),
        passive('prot_iron_body', '钢铁体魄', 4, 5, {
          icon: 'talent-guard', description: '每级力量 +1，护甲 +5%。', attributes: { strength: 1 }, armorPct: .05,
        }),
        active('prot_rend', '割裂', 'rend', 4, req('prot_battle_shout')),
        active('prot_war_taunt', '嘲讽', 'warTaunt', 5, req('prot_battle_shout')),
        active('prot_charge', '冲锋', 'charge', 6, req('prot_battle_shout')),
        active('prot_block', '格挡', 'block', 7, req('prot_war_taunt')),
        active('prot_counter', '反击', 'counter', 9, req('prot_block')),
        active('prot_guard', '坚守', 'guard', 10, req('prot_charge')),
        passive('prot_endurance', '坚韧', 12, 5, {
          icon: 'talent-vitality', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('prot_iron_body'),
        }),
        passive('prot_fortress', '堡垒', 18, 5, {
          icon: 'talent-ward', description: '每级护甲 +6%。', armorPct: .06, requires: req('prot_block'), requiredPoints: 12,
        }),
        passive('prot_bulwark', '盾墙', 24, 4, {
          icon: 'talent-guard', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('prot_guard'), requiredPoints: 20,
        }),
        passive('prot_unwavering', '不动如山', 28, 4, {
          icon: 'talent-mastery', description: '每级力量 +3。', attributes: { strength: 3 }, requires: req('prot_counter'), requiredPoints: 26,
        }),
      ],
    },
    {
      id: 'fury', name: '狂暴', icon: 'talent-fury', color: '#c85a4e',
      summary: '以蓄力重击、战意爆发、割裂和旋风斩追求持续爆发伤害，适合主动进攻。',
      milestones: [
        milestone(10, '嗜战', '狂暴路线投入 10 点：力量 +1，伤害 +3%。', { attributes: { strength: 1 }, damagePct: .03 }),
        milestone(20, '狂怒', '狂暴路线投入 20 点：力量 +2，伤害 +6%。', { attributes: { strength: 2 }, damagePct: .06 }),
        milestone(30, '血战到底', '狂暴路线投入 30 点：力量 +3，伤害 +8%。', { attributes: { strength: 3 }, damagePct: .08 }),
      ],
      nodes: [
        active('fury_charged_strike', '蓄力重击', 'chargedStrike', 2),
        passive('fury_bloodlust', '嗜战', 4, 6, {
          icon: 'talent-might', description: '每级力量 +1。', attributes: { strength: 1 },
        }),
        active('fury_rend', '割裂', 'rend', 4, req('fury_charged_strike')),
        active('fury_battle_fury', '战意爆发', 'battleFury', 5, req('fury_charged_strike')),
        active('fury_repel', '震退', 'repel', 8, req('fury_charged_strike')),
        passive('fury_rage', '狂怒', 9, 6, {
          icon: 'talent-bleed', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('fury_battle_fury'),
        }),
        active('fury_armor_break', '破甲打击', 'armorBreak', 10, req('fury_battle_fury')),
        passive('fury_edge', '利刃', 14, 6, {
          icon: 'talent-bleed', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('fury_armor_break'), requiredPoints: 10,
        }),
        active('fury_whirlwind', '旋风斩', 'whirlwind', 15, req('fury_armor_break'), 12),
        passive('fury_rush', '疾战', 20, 6, {
          icon: 'talent-swift', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('fury_whirlwind'), requiredPoints: 24,
        }),
      ],
    },
    {
      id: 'vanguard', name: '先锋', icon: 'talent-vanguard', color: '#d08a4e',
      summary: '以冲锋、盾击和震退控制战场，强化机动、破阵与控制能力，适合先手开团。',
      milestones: [
        milestone(10, '急行军', '先锋路线投入 10 点：力量 +1，控制时长 +4%。', { attributes: { strength: 1 }, controlPct: .04 }),
        milestone(20, '破阵', '先锋路线投入 20 点：力量 +2，护甲 +5%，控制时长 +6%。', { attributes: { strength: 2 }, armorPct: .05, controlPct: .06 }),
        milestone(30, '先锋宗师', '先锋路线投入 30 点：力量 +3，伤害 +6%，控制时长 +8%。', { attributes: { strength: 3 }, damagePct: .06, controlPct: .08 }),
      ],
      nodes: [
        active('vanguard_charge', '冲锋', 'charge', 6),
        passive('vanguard_march', '急行军', 4, 6, {
          icon: 'talent-swift', description: '每级力量 +1，控制时长 +2%。', attributes: { strength: 1 }, controlPct: .02, requires: req('vanguard_charge'),
        }),
        active('vanguard_shield_bash', '盾击', 'shieldBash', 4, req('vanguard_charge')),
        passive('vanguard_iron_will', '铁意', 5, 2, {
          icon: 'talent-vitality', description: '每级力量 +1，护甲 +3%。', attributes: { strength: 1 }, armorPct: .03, requires: req('vanguard_charge'),
        }),
        passive('vanguard_breakthrough', '破阵', 8, 5, {
          icon: 'talent-bleed', description: '每级力量 +1，控制时长 +2%。', attributes: { strength: 1 }, controlPct: .02, requires: req('vanguard_march'), requiredPoints: 8,
        }),
        active('vanguard_repel', '震退', 'repel', 10, req('vanguard_shield_bash'), 8),
        passive('vanguard_resolve', '决意', 10, 4, {
          icon: 'talent-ward', description: '每级护甲 +4%。', armorPct: .04, requires: req('vanguard_iron_will'), requiredPoints: 8,
        }),
        passive('vanguard_onslaught', '猛攻', 20, 5, {
          icon: 'talent-might', description: '每级力量 +2，伤害 +2%。', attributes: { strength: 2 }, damagePct: .02, requires: req('vanguard_breakthrough'), requiredPoints: 20,
        }),
        active('vanguard_taunt', '嘲讽', 'warTaunt', 28, req('vanguard_repel'), 29),
        passive('vanguard_mastery', '先锋精通', 24, 4, {
          icon: 'talent-mastery', description: '每级力量 +2，护甲 +4%。', attributes: { strength: 2 }, armorPct: .04, requires: req('vanguard_resolve'), requiredPoints: 20,
        }),
      ],
    },
    {
      id: 'warlord', name: '战魂', icon: 'talent-warlord', color: '#b85d5d',
      summary: '以战吼、战意爆发和旋风斩持续压制，强化范围伤害与团队增益。',
      milestones: [
        milestone(10, '统御', '战魂路线投入 10 点：力量 +1，伤害 +3%。', { attributes: { strength: 1 }, damagePct: .03 }),
        milestone(20, '战阵', '战魂路线投入 20 点：力量 +2，护甲 +5%，伤害 +5%。', { attributes: { strength: 2 }, armorPct: .05, damagePct: .05 }),
        milestone(30, '战魂不灭', '战魂路线投入 30 点：力量 +3，伤害 +8%，护甲 +6%。', { attributes: { strength: 3 }, damagePct: .08, armorPct: .06 }),
      ],
      nodes: [
        active('warlord_battle_shout', '战吼', 'battleShout', 2),
        passive('warlord_command', '统御', 4, 6, {
          icon: 'talent-might', description: '每级力量 +1，伤害 +2%。', attributes: { strength: 1 }, damagePct: .02, requires: req('warlord_battle_shout'),
        }),
        active('warlord_battle_fury', '战意爆发', 'battleFury', 5, req('warlord_battle_shout')),
        passive('warlord_discipline', '纪律', 5, 2, {
          icon: 'talent-guard', description: '每级护甲 +3%。', armorPct: .03, requires: req('warlord_battle_shout'),
        }),
        passive('warlord_blood', '浴血', 8, 5, {
          icon: 'talent-bleed', description: '每级力量 +2，伤害 +2%。', attributes: { strength: 2 }, damagePct: .02, requires: req('warlord_command'), requiredPoints: 8,
        }),
        active('warlord_whirlwind', '旋风斩', 'whirlwind', 15, req('warlord_battle_fury'), 8),
        passive('warlord_bulwark', '战阵', 10, 4, {
          icon: 'talent-ward', description: '每级护甲 +5%。', armorPct: .05, requires: req('warlord_discipline'), requiredPoints: 8,
        }),
        passive('warlord_onslaught', '狂战', 20, 5, {
          icon: 'talent-might', description: '每级力量 +2，伤害 +3%。', attributes: { strength: 2 }, damagePct: .03, requires: req('warlord_blood'), requiredPoints: 20,
        }),
        active('warlord_armor_break', '破甲打击', 'armorBreak', 28, req('warlord_whirlwind'), 29),
        passive('warlord_mastery', '战魂精通', 24, 4, {
          icon: 'talent-mastery', description: '每级力量 +2，伤害 +4%。', attributes: { strength: 2 }, damagePct: .04, requires: req('warlord_bulwark'), requiredPoints: 20,
        }),
      ],
    },
  ],
  knight: [
    {
      id: 'guardian', name: '守护', icon: 'talent-guardian', color: '#d2b56d',
      summary: '以盾牌、嘲讽、圣光祝福和群体护盾保护队友，拥有更高的护甲和生命。',
      milestones: [
        milestone(10, '守誓', '守护路线投入 10 点：力量 +1，护甲 +5%。', { attributes: { strength: 1 }, armorPct: .05 }),
        milestone(20, '圣墙', '守护路线投入 20 点：力量 +2，护甲 +8%。', { attributes: { strength: 2 }, armorPct: .08 }),
        milestone(30, '不灭堡垒', '守护路线投入 30 点：力量 +2，护甲 +10%，控制时长 +5%。', { attributes: { strength: 2 }, armorPct: .10, controlPct: .05 }),
      ],
      nodes: [
        active('guard_shield_bash', '盾击', 'shieldBash', 2),
        passive('guard_iron_body', '守誓体魄', 4, 6, {
          icon: 'talent-guard', description: '每级力量 +1，护甲 +5%。', attributes: { strength: 1 }, armorPct: .05,
        }),
        active('guard_taunt', '群体嘲讽', 'taunt', 5, req('guard_shield_bash')),
        active('guard_blessing', '圣光祝福', 'blessing', 6, req('guard_shield_bash')),
        active('guard_holy_guard', '圣盾防御', 'holyGuard', 8, req('guard_shield_bash')),
        passive('guard_faith', '信念', 10, 5, {
          icon: 'talent-holy', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('guard_shield_bash'),
        }),
        active('guard_pledge', '守护誓言', 'pledge', 12, req('guard_taunt')),
        passive('guard_wall', '圣墙', 16, 5, {
          icon: 'talent-ward', description: '每级护甲 +6%。', armorPct: .06, requires: req('guard_holy_guard'), requiredPoints: 10,
        }),
        active('guard_bastion', '神圣壁垒', 'bastion', 18, req('guard_holy_guard'), 14),
        passive('guard_vow', '誓言', 24, 4, {
          icon: 'talent-vitality', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('guard_pledge'), requiredPoints: 20,
        }),
        passive('guard_light', '圣光', 28, 4, {
          icon: 'talent-mastery', description: '每级力量 +3。', attributes: { strength: 3 }, requires: req('guard_bastion'), requiredPoints: 26,
        }),
      ],
    },
    {
      id: 'crusader', name: '惩戒', icon: 'talent-crusader', color: '#b7c9df',
      summary: '以圣光冲击和守护誓言进攻，兼顾一定防护与团队辅助。',
      milestones: [
        milestone(10, '热忱', '惩戒路线投入 10 点：力量 +1，伤害 +3%。', { attributes: { strength: 1 }, damagePct: .03 }),
        milestone(20, '圣裁', '惩戒路线投入 20 点：力量 +2，伤害 +6%。', { attributes: { strength: 2 }, damagePct: .06 }),
        milestone(30, '圣光化身', '惩戒路线投入 30 点：力量 +3，伤害 +8%，护甲 +5%。', { attributes: { strength: 3 }, damagePct: .08, armorPct: .05 }),
      ],
      nodes: [
        active('crus_shield_bash', '盾击', 'shieldBash', 2),
        passive('crus_might', '战意', 4, 6, {
          icon: 'talent-might', description: '每级力量 +1。', attributes: { strength: 1 },
        }),
        active('crus_holy_shock', '圣光冲击', 'holyShock', 5, req('crus_shield_bash')),
        active('crus_blessing', '圣光祝福', 'blessing', 6, req('crus_shield_bash')),
        active('crus_holy_guard', '圣盾防御', 'holyGuard', 8, req('crus_shield_bash')),
        passive('crus_zeal', '热忱', 9, 6, {
          icon: 'talent-holy', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('crus_holy_shock'),
        }),
        active('crus_pledge', '守护誓言', 'pledge', 12, req('crus_holy_shock')),
        passive('crus_ward', '圣佑', 15, 5, {
          icon: 'talent-ward', description: '每级护甲 +5%。', armorPct: .05, requires: req('crus_holy_guard'), requiredPoints: 10,
        }),
        active('crus_bastion', '神圣壁垒', 'bastion', 18, req('crus_holy_guard'), 14),
        passive('crus_judgment', '审判', 22, 4, {
          icon: 'talent-bleed', description: '每级力量 +3。', attributes: { strength: 3 }, requires: req('crus_bastion'), requiredPoints: 18,
        }),
        passive('crus_radiance', '光辉', 28, 3, {
          icon: 'talent-mastery', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('crus_pledge'), requiredPoints: 27,
        }),
      ],
    },
    {
      id: 'oathkeeper', name: '誓约', icon: 'talent-oathkeeper', color: '#8fb8a8',
      summary: '以圣光祝福、守护誓言和神圣壁垒保护队友，强化护甲、团队减伤与持续支援。',
      milestones: [
        milestone(10, '虔诚', '誓约路线投入 10 点：力量 +1，护甲 +5%。', { attributes: { strength: 1 }, armorPct: .05 }),
        milestone(20, '庇护', '誓约路线投入 20 点：力量 +2，护甲 +8%，控制时长 +4%。', { attributes: { strength: 2 }, armorPct: .08, controlPct: .04 }),
        milestone(30, '圣域', '誓约路线投入 30 点：力量 +2，护甲 +12%，控制时长 +6%。', { attributes: { strength: 2 }, armorPct: .12, controlPct: .06 }),
      ],
      nodes: [
        active('oath_blessing', '圣光祝福', 'blessing', 6),
        passive('oath_devotion', '虔诚', 6, 6, {
          icon: 'talent-holy', description: '每级力量 +1，护甲 +4%。', attributes: { strength: 1 }, armorPct: .04, requires: req('oath_blessing'),
        }),
        active('oath_pledge', '守护誓言', 'pledge', 12, req('oath_blessing')),
        passive('oath_vow', '誓约', 8, 2, {
          icon: 'talent-ward', description: '每级护甲 +3%，控制时长 +2%。', armorPct: .03, controlPct: .02, requires: req('oath_blessing'),
        }),
        passive('oath_shelter', '庇护', 10, 5, {
          icon: 'talent-guard', description: '每级力量 +1，护甲 +5%。', attributes: { strength: 1 }, armorPct: .05, requires: req('oath_devotion'), requiredPoints: 8,
        }),
        active('oath_holy_guard', '圣盾防御', 'holyGuard', 12, req('oath_pledge'), 8),
        passive('oath_mercy', '怜悯', 12, 4, {
          icon: 'talent-vitality', description: '每级护甲 +4%，控制时长 +3%。', armorPct: .04, controlPct: .03, requires: req('oath_vow'), requiredPoints: 8,
        }),
        passive('oath_sanctuary', '圣域', 20, 5, {
          icon: 'talent-ward', description: '每级护甲 +6%。', armorPct: .06, requires: req('oath_shelter'), requiredPoints: 20,
        }),
        active('oath_bastion', '神圣壁垒', 'bastion', 28, req('oath_holy_guard'), 29),
        passive('oath_mastery', '誓约精通', 24, 4, {
          icon: 'talent-mastery', description: '每级力量 +1，护甲 +5%。', attributes: { strength: 1 }, armorPct: .05, requires: req('oath_mercy'), requiredPoints: 20,
        }),
      ],
    },
    {
      id: 'inquisitor', name: '审判', icon: 'talent-inquisitor', color: '#d07a5a',
      summary: '以盾击、群体嘲讽和圣光冲击压制敌人，强化伤害、控制与破阵能力。',
      milestones: [
        milestone(10, '热忱', '审判路线投入 10 点：力量 +1，伤害 +3%。', { attributes: { strength: 1 }, damagePct: .03 }),
        milestone(20, '裁决', '审判路线投入 20 点：力量 +2，伤害 +5%，控制时长 +5%。', { attributes: { strength: 2 }, damagePct: .05, controlPct: .05 }),
        milestone(30, '圣裁', '审判路线投入 30 点：力量 +3，伤害 +8%，控制时长 +6%。', { attributes: { strength: 3 }, damagePct: .08, controlPct: .06 }),
      ],
      nodes: [
        active('inq_shield_bash', '盾击', 'shieldBash', 2),
        passive('inq_zeal', '热忱', 4, 6, {
          icon: 'talent-might', description: '每级力量 +1，伤害 +2%。', attributes: { strength: 1 }, damagePct: .02, requires: req('inq_shield_bash'),
        }),
        active('inq_taunt', '群体嘲讽', 'taunt', 5, req('inq_shield_bash')),
        passive('inq_judgment', '裁决', 5, 2, {
          icon: 'talent-control', description: '每级控制时长 +4%。', controlPct: .04, requires: req('inq_shield_bash'),
        }),
        passive('inq_faith', '信念', 8, 5, {
          icon: 'talent-holy', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('inq_zeal'), requiredPoints: 8,
        }),
        active('inq_holy_shock', '圣光冲击', 'holyShock', 8, req('inq_taunt'), 8),
        passive('inq_retribution', '惩戒', 10, 4, {
          icon: 'talent-bleed', description: '每级伤害 +3%，控制时长 +3%。', damagePct: .03, controlPct: .03, requires: req('inq_judgment'), requiredPoints: 8,
        }),
        passive('inq_radiance', '圣裁', 20, 5, {
          icon: 'talent-holy', description: '每级力量 +2，伤害 +3%。', attributes: { strength: 2 }, damagePct: .03, requires: req('inq_faith'), requiredPoints: 20,
        }),
        active('inq_bastion', '神圣壁垒', 'bastion', 28, req('inq_holy_shock'), 29),
        passive('inq_mastery', '审判精通', 24, 4, {
          icon: 'talent-mastery', description: '每级力量 +2，伤害 +3%。', attributes: { strength: 2 }, damagePct: .03, requires: req('inq_retribution'), requiredPoints: 20,
        }),
      ],
    },
  ],
  mage: [
    {
      id: 'fire', name: '火焰', icon: 'talent-fire', color: '#e07b45',
      summary: '以灼焰弹和奥术爆破持续输出，强化法术伤害和法力续航。',
      milestones: [
        milestone(10, '烈焰', '火焰路线投入 10 点：智慧 +1，伤害 +4%。', { attributes: { intelligence: 1 }, damagePct: .04 }),
        milestone(20, '过载', '火焰路线投入 20 点：智慧 +2，伤害 +7%。', { attributes: { intelligence: 2 }, damagePct: .07 }),
        milestone(30, '火法宗师', '火焰路线投入 30 点：智慧 +2，伤害 +10%。', { attributes: { intelligence: 2 }, damagePct: .10 }),
      ],
      nodes: [
        active('fire_fire_bolt', '灼焰弹', 'fireBolt', 2),
        passive('fire_power', '烈焰', 4, 6, {
          icon: 'talent-focus', description: '每级智慧 +1，法术伤害 +3%。', attributes: { intelligence: 1 }, damagePct: .03,
        }),
        active('fire_mana_flow', '魔力回流', 'manaFlow', 5, req('fire_fire_bolt')),
        active('fire_arcane_shield', '奥术护盾', 'arcaneShield', 8, req('fire_fire_bolt')),
        passive('fire_focus', '专注', 9, 6, {
          icon: 'talent-arcane-focus', description: '每级智慧 +2，法术伤害 +2%。', attributes: { intelligence: 2 }, damagePct: .02, requires: req('fire_mana_flow'),
        }),
        active('fire_arcane_burst', '奥术爆破', 'arcaneBurst', 10, req('fire_mana_flow')),
        passive('fire_barrier', '炽盾', 14, 5, {
          icon: 'talent-ward', description: '每级智慧 +1，护甲 +4%。', attributes: { intelligence: 1 }, armorPct: .04, requires: req('fire_arcane_shield'),
        }),
        active('fire_starfall', '星辰陨落', 'starfall', 18, req('fire_arcane_burst'), 14),
        passive('fire_overload', '过载', 22, 4, {
          icon: 'talent-arcane-focus', description: '每级智慧 +2，法术伤害 +4%。', attributes: { intelligence: 2 }, damagePct: .04, requires: req('fire_starfall'), requiredPoints: 20,
        }),
        passive('fire_mastery', '火法精通', 28, 4, {
          icon: 'talent-mastery', description: '每级智慧 +2，法术伤害 +5%。', attributes: { intelligence: 2 }, damagePct: .05, requires: req('fire_arcane_burst'), requiredPoints: 26,
        }),
      ],
    },
    {
      id: 'frost', name: '冰霜', icon: 'talent-frost', color: '#63b7d8',
      summary: '以寒霜弹减速敌人，配合护盾和寒霜风暴控制战场，伤害低于火焰但控制更久。',
      milestones: [
        milestone(10, '寒息', '冰霜路线投入 10 点：智慧 +1，控制时长 +6%。', { attributes: { intelligence: 1 }, controlPct: .06 }),
        milestone(20, '极寒', '冰霜路线投入 20 点：智慧 +2，控制时长 +10%。', { attributes: { intelligence: 2 }, controlPct: .10 }),
        milestone(30, '冰法宗师', '冰霜路线投入 30 点：智慧 +2，控制时长 +14%。', { attributes: { intelligence: 2 }, controlPct: .14 }),
      ],
      nodes: [
        active('frost_frost_bolt', '寒霜弹', 'frostBolt', 2),
        passive('frost_focus', '寒息', 4, 6, {
          icon: 'talent-frost', description: '每级智慧 +1，控制时长 +6%。', attributes: { intelligence: 1 }, controlPct: .06,
        }),
        active('frost_mana_flow', '魔力回流', 'manaFlow', 5, req('frost_frost_bolt')),
        active('frost_arcane_shield', '奥术护盾', 'arcaneShield', 8, req('frost_frost_bolt')),
        passive('frost_resolve', '冰心', 9, 6, {
          icon: 'talent-ward', description: '每级智慧 +2，护甲 +3%。', attributes: { intelligence: 2 }, armorPct: .03, requires: req('frost_mana_flow'),
        }),
        active('frost_arcane_burst', '奥术爆破', 'arcaneBurst', 12, req('frost_mana_flow')),
        passive('frost_barrier', '冰甲', 14, 5, {
          icon: 'talent-vitality', description: '每级智慧 +1，护甲 +4%，控制时长 +4%。', attributes: { intelligence: 1 }, armorPct: .04, controlPct: .04, requires: req('frost_arcane_shield'),
        }),
        active('frost_starfall', '寒霜风暴', 'frostStorm', 18, req('frost_arcane_burst'), 14),
        passive('frost_overload', '极寒', 22, 4, {
          icon: 'talent-control', description: '每级智慧 +2，控制时长 +8%。', attributes: { intelligence: 2 }, controlPct: .08, requires: req('frost_starfall'), requiredPoints: 20,
        }),
        passive('frost_mastery', '冰法精通', 28, 4, {
          icon: 'talent-mastery', description: '每级智慧 +2，控制时长 +10%。', attributes: { intelligence: 2 }, controlPct: .10, requires: req('frost_arcane_burst'), requiredPoints: 26,
        }),
      ],
    },
    {
      id: 'arcane', name: '奥术', icon: 'talent-arcane', color: '#9b7fe0',
      summary: '以奥术护盾、魔力回流和奥术爆破维持循环，强化法力续航、护盾与法术爆发。',
      milestones: [
        milestone(10, '法力涌动', '奥术路线投入 10 点：智慧 +1，护甲 +3%。', { attributes: { intelligence: 1 }, armorPct: .03 }),
        milestone(20, '奥术回响', '奥术路线投入 20 点：智慧 +2，伤害 +6%。', { attributes: { intelligence: 2 }, damagePct: .06 }),
        milestone(30, '奥术宗师', '奥术路线投入 30 点：智慧 +3，伤害 +9%。', { attributes: { intelligence: 3 }, damagePct: .09 }),
      ],
      nodes: [
        active('arcane_mana_flow', '魔力回流', 'manaFlow', 5),
        passive('arcane_focus', '奥术专注', 5, 6, {
          icon: 'talent-focus', description: '每级智慧 +1，法术伤害 +3%。', attributes: { intelligence: 1 }, damagePct: .03, requires: req('arcane_mana_flow'),
        }),
        active('arcane_shield', '奥术护盾', 'arcaneShield', 8, req('arcane_mana_flow')),
        passive('arcane_ward', '法盾', 8, 2, {
          icon: 'talent-ward', description: '每级护甲 +4%。', armorPct: .04, requires: req('arcane_mana_flow'),
        }),
        passive('arcane_surge', '涌动', 10, 5, {
          icon: 'talent-arcane-focus', description: '每级智慧 +2，法术伤害 +2%。', attributes: { intelligence: 2 }, damagePct: .02, requires: req('arcane_focus'), requiredPoints: 8,
        }),
        active('arcane_burst', '奥术爆破', 'arcaneBurst', 12, req('arcane_shield'), 8),
        passive('arcane_reservoir', '法力池', 12, 4, {
          icon: 'talent-focus', description: '每级智慧 +2，法术伤害 +2%。', attributes: { intelligence: 2 }, damagePct: .02, requires: req('arcane_ward'), requiredPoints: 8,
        }),
        passive('arcane_overload', '过载', 20, 5, {
          icon: 'talent-arcane-focus', description: '每级智慧 +2，法术伤害 +3%。', attributes: { intelligence: 2 }, damagePct: .03, requires: req('arcane_surge'), requiredPoints: 20,
        }),
        active('arcane_starfall', '星辰陨落', 'starfall', 28, req('arcane_burst'), 29),
        passive('arcane_mastery', '奥术精通', 24, 4, {
          icon: 'talent-mastery', description: '每级智慧 +2，法术伤害 +4%。', attributes: { intelligence: 2 }, damagePct: .04, requires: req('arcane_reservoir'), requiredPoints: 20,
        }),
      ],
    },
    {
      id: 'storm', name: '风暴', icon: 'talent-storm', color: '#6fb7d9',
      summary: '以灼焰弹、寒霜弹和寒霜风暴组合冰火元素，强化元素伤害与控制。',
      milestones: [
        milestone(10, '元素亲和', '风暴路线投入 10 点：智慧 +1，伤害 +3%。', { attributes: { intelligence: 1 }, damagePct: .03 }),
        milestone(20, '冰火共鸣', '风暴路线投入 20 点：智慧 +2，控制时长 +6%。', { attributes: { intelligence: 2 }, controlPct: .06 }),
        milestone(30, '风暴之主', '风暴路线投入 30 点：智慧 +3，伤害 +7%，控制时长 +8%。', { attributes: { intelligence: 3 }, damagePct: .07, controlPct: .08 }),
      ],
      nodes: [
        active('storm_fire_bolt', '灼焰弹', 'fireBolt', 2),
        passive('storm_ember', '余烬', 4, 6, {
          icon: 'talent-focus', description: '每级智慧 +1，法术伤害 +2%。', attributes: { intelligence: 1 }, damagePct: .02, requires: req('storm_fire_bolt'),
        }),
        active('storm_frost_bolt', '寒霜弹', 'frostBolt', 4, req('storm_fire_bolt')),
        passive('storm_chill', '寒潮', 5, 2, {
          icon: 'talent-control', description: '每级控制时长 +5%。', controlPct: .05, requires: req('storm_fire_bolt'),
        }),
        passive('storm_power', '元素强化', 8, 5, {
          icon: 'talent-arcane-focus', description: '每级智慧 +2，法术伤害 +2%。', attributes: { intelligence: 2 }, damagePct: .02, requires: req('storm_ember'), requiredPoints: 8,
        }),
        active('storm_arcane_burst', '奥术爆破', 'arcaneBurst', 12, req('storm_frost_bolt'), 8),
        passive('storm_resonance', '共鸣', 10, 4, {
          icon: 'talent-focus', description: '每级智慧 +1，控制时长 +4%。', attributes: { intelligence: 1 }, controlPct: .04, requires: req('storm_chill'), requiredPoints: 8,
        }),
        passive('storm_overflow', '元素过载', 20, 5, {
          icon: 'talent-arcane-focus', description: '每级智慧 +2，法术伤害 +3%。', attributes: { intelligence: 2 }, damagePct: .03, requires: req('storm_power'), requiredPoints: 20,
        }),
        active('storm_frost_storm', '寒霜风暴', 'frostStorm', 28, req('storm_arcane_burst'), 29),
        passive('storm_mastery', '风暴精通', 24, 4, {
          icon: 'talent-mastery', description: '每级智慧 +2，控制时长 +5%。', attributes: { intelligence: 2 }, controlPct: .05, requires: req('storm_resonance'), requiredPoints: 20,
        }),
      ],
    },
  ],
  archer: [
    {
      id: 'marksman', name: '神射', icon: 'talent-marksman', color: '#7fbf8a',
      summary: '以猎人印记、强力射击和疾风连射进行单体爆发，并能借队友的控制与急速放大伤害。',
      milestones: [
        milestone(10, '凝神', '神射路线投入 10 点：敏捷 +1，伤害 +3%。', { attributes: { dexterity: 1 }, damagePct: .03 }),
        milestone(20, '致命', '神射路线投入 20 点：敏捷 +2，伤害 +6%。', { attributes: { dexterity: 2 }, damagePct: .06 }),
        milestone(30, '神射宗师', '神射路线投入 30 点：敏捷 +3，伤害 +9%。', { attributes: { dexterity: 3 }, damagePct: .09 }),
      ],
      nodes: [
        active('marks_power_shot', '强力射击', 'powerShot', 2),
        passive('marks_steady', '稳定', 4, 6, {
          icon: 'talent-precision', description: '每级力量 +1。', attributes: { strength: 1 },
        }),
        active('marks_mark', '猎人印记', 'mark', 5, req('marks_power_shot')),
        active('marks_multi_shot', '多重射击', 'multiShot', 8, req('marks_mark')),
        passive('marks_focus', '凝神', 9, 6, {
          icon: 'talent-focus', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('marks_mark'),
        }),
        active('marks_flurry', '疾风连射', 'flurry', 12, req('marks_multi_shot')),
        active('marks_haste', '猎手急速', 'haste', 12, req('marks_multi_shot')),
        passive('marks_lethal', '致命', 14, 5, {
          icon: 'talent-bleed', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('marks_multi_shot'),
        }),
        active('marks_piercing', '破空射击', 'piercingShot', 15, req('marks_multi_shot'), 12),
        passive('marks_precision', '精准', 22, 4, {
          icon: 'talent-precision', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('marks_piercing'), requiredPoints: 20,
        }),
        passive('marks_mastery', '神射精通', 28, 3, {
          icon: 'talent-mastery', description: '每级力量 +3。', attributes: { strength: 3 }, requires: req('marks_flurry'), requiredPoints: 27,
        }),
      ],
    },
    {
      id: 'skirmisher', name: '游击', icon: 'talent-skirmisher', color: '#b0cf5a',
      summary: '以后跃、箭雨齐射和箭雨覆盖战场，擅长范围清怪和灵活走位。',
      milestones: [
        milestone(10, '灵巧', '游击路线投入 10 点：敏捷 +1，伤害 +3%。', { attributes: { dexterity: 1 }, damagePct: .03 }),
        milestone(20, '箭雨', '游击路线投入 20 点：敏捷 +2，伤害 +5%，护甲 +4%。', { attributes: { dexterity: 2 }, damagePct: .05, armorPct: .04 }),
        milestone(30, '游击宗师', '游击路线投入 30 点：敏捷 +3，伤害 +8%，护甲 +6%。', { attributes: { dexterity: 3 }, damagePct: .08, armorPct: .06 }),
      ],
      nodes: [
        active('skirm_power_shot', '强力射击', 'powerShot', 2),
        passive('skirm_agility', '灵巧', 4, 6, {
          icon: 'talent-swift', description: '每级力量 +1。', attributes: { strength: 1 },
        }),
        active('skirm_backstep', '后跃', 'backstep', 5, req('skirm_power_shot')),
        active('skirm_volley', '箭雨齐射', 'volleyShot', 8, req('skirm_power_shot')),
        passive('skirm_evasion', '闪身', 9, 6, {
          icon: 'talent-ward', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('skirm_backstep'),
        }),
        active('skirm_arrow_rain', '箭雨', 'arrowRain', 12, req('skirm_volley'), 10),
        active('skirm_haste', '猎手急速', 'haste', 12, req('skirm_volley')),
        passive('skirm_barrage', '弹幕', 14, 5, {
          icon: 'talent-bleed', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('skirm_volley'),
        }),
        active('skirm_mark', '猎人印记', 'mark', 15, req('skirm_volley')),
        passive('skirm_storm', '风暴', 22, 4, {
          icon: 'talent-control', description: '每级力量 +2。', attributes: { strength: 2 }, requires: req('skirm_arrow_rain'), requiredPoints: 18,
        }),
        passive('skirm_mastery', '游击精通', 28, 3, {
          icon: 'talent-mastery', description: '每级力量 +3。', attributes: { strength: 3 }, requires: req('skirm_mark'), requiredPoints: 27,
        }),
      ],
    },
    {
      id: 'stalker', name: '追猎', icon: 'talent-stalker', color: '#a8845c',
      summary: '以猎人印记、后跃和破空射击追击单体，强化精准、机动与单体爆发。',
      milestones: [
        milestone(10, '追踪', '追猎路线投入 10 点：敏捷 +1，伤害 +4%。', { attributes: { dexterity: 1 }, damagePct: .04 }),
        milestone(20, '致命', '追猎路线投入 20 点：敏捷 +2，伤害 +7%。', { attributes: { dexterity: 2 }, damagePct: .07 }),
        milestone(30, '追猎宗师', '追猎路线投入 30 点：敏捷 +3，伤害 +10%。', { attributes: { dexterity: 3 }, damagePct: .10 }),
      ],
      nodes: [
        active('stalker_mark', '猎人印记', 'mark', 5),
        passive('stalker_tracking', '追踪', 5, 6, {
          icon: 'talent-precision', description: '每级敏捷 +1，伤害 +2%。', attributes: { dexterity: 1 }, damagePct: .02, requires: req('stalker_mark'),
        }),
        active('stalker_backstep', '后跃', 'backstep', 6, req('stalker_mark')),
        passive('stalker_instinct', '本能', 6, 2, {
          icon: 'talent-swift', description: '每级护甲 +3%。', armorPct: .03, requires: req('stalker_mark'),
        }),
        passive('stalker_lethal', '致命', 10, 5, {
          icon: 'talent-bleed', description: '每级敏捷 +2，伤害 +3%。', attributes: { dexterity: 2 }, damagePct: .03, requires: req('stalker_tracking'), requiredPoints: 8,
        }),
        active('stalker_piercing', '破空射击', 'piercingShot', 15, req('stalker_backstep'), 8),
        passive('stalker_evasion', '闪避', 10, 4, {
          icon: 'talent-ward', description: '每级敏捷 +1，护甲 +4%。', attributes: { dexterity: 1 }, armorPct: .04, requires: req('stalker_instinct'), requiredPoints: 8,
        }),
        passive('stalker_precision', '精准', 20, 5, {
          icon: 'talent-precision', description: '每级敏捷 +2，伤害 +3%。', attributes: { dexterity: 2 }, damagePct: .03, requires: req('stalker_lethal'), requiredPoints: 20,
        }),
        active('stalker_flurry', '疾风连射', 'flurry', 28, req('stalker_piercing'), 29),
        passive('stalker_mastery', '追猎精通', 24, 4, {
          icon: 'talent-mastery', description: '每级敏捷 +2，伤害 +4%。', attributes: { dexterity: 2 }, damagePct: .04, requires: req('stalker_evasion'), requiredPoints: 20,
        }),
      ],
    },
    {
      id: 'barrage', name: '弹幕', icon: 'talent-barrage', color: '#c9a65a',
      summary: '以多重射击、箭雨齐射和箭雨覆盖区域，强化范围伤害与急速连射。',
      milestones: [
        milestone(10, '弹幕', '弹幕路线投入 10 点：力量 +1，伤害 +4%。', { attributes: { strength: 1 }, damagePct: .04 }),
        milestone(20, '箭暴', '弹幕路线投入 20 点：力量 +2，伤害 +6%，控制时长 +4%。', { attributes: { strength: 2 }, damagePct: .06, controlPct: .04 }),
        milestone(30, '弹幕宗师', '弹幕路线投入 30 点：力量 +3，伤害 +9%，控制时长 +6%。', { attributes: { strength: 3 }, damagePct: .09, controlPct: .06 }),
      ],
      nodes: [
        active('barrage_multi_shot', '多重射击', 'multiShot', 8),
        passive('barrage_volley', '弹幕', 8, 6, {
          icon: 'talent-might', description: '每级力量 +1，伤害 +2%。', attributes: { strength: 1 }, damagePct: .02, requires: req('barrage_multi_shot'),
        }),
        active('barrage_volley_shot', '箭雨齐射', 'volleyShot', 8, req('barrage_multi_shot')),
        passive('barrage_rapid', '急速装填', 8, 2, {
          icon: 'talent-swift', description: '每级敏捷 +1，伤害 +2%。', attributes: { dexterity: 1 }, damagePct: .02, requires: req('barrage_multi_shot'),
        }),
        passive('barrage_spread', '散射', 12, 5, {
          icon: 'talent-bleed', description: '每级力量 +2，伤害 +2%。', attributes: { strength: 2 }, damagePct: .02, requires: req('barrage_volley'), requiredPoints: 8,
        }),
        active('barrage_arrow_rain', '箭雨', 'arrowRain', 12, req('barrage_volley_shot'), 8),
        passive('barrage_haste', '疾风', 12, 4, {
          icon: 'talent-swift', description: '每级敏捷 +2，伤害 +2%。', attributes: { dexterity: 2 }, damagePct: .02, requires: req('barrage_rapid'), requiredPoints: 8,
        }),
        passive('barrage_storm', '箭暴', 20, 5, {
          icon: 'talent-bleed', description: '每级力量 +2，伤害 +3%。', attributes: { strength: 2 }, damagePct: .03, requires: req('barrage_spread'), requiredPoints: 20,
        }),
        active('barrage_haste_cap', '猎手急速', 'haste', 28, req('barrage_arrow_rain'), 29),
        passive('barrage_mastery', '弹幕精通', 24, 4, {
          icon: 'talent-mastery', description: '每级敏捷 +2，伤害 +4%。', attributes: { dexterity: 2 }, damagePct: .04, requires: req('barrage_haste'), requiredPoints: 20,
        }),
      ],
    },
  ],
};

export function isTalentSpecId(value: unknown): value is TalentSpecId {
  return typeof value === 'string' && (TALENT_SPEC_IDS as readonly string[]).includes(value);
}

export function talentSpec(classId: CharacterClass, spec: TalentSpecId | null | undefined): TalentSpec | undefined {
  return spec ? TALENT_SPECS[classId].find(item => item.id === spec) : undefined;
}

export function allTalentNodes(classId: CharacterClass): readonly TalentNode[] {
  return TALENT_SPECS[classId].flatMap(spec => spec.nodes);
}

export function talentNode(classId: CharacterClass, nodeId: string): TalentNode | undefined {
  return allTalentNodes(classId).find(node => node.id === nodeId);
}

/** 节点所属路线；同职业路线节点 ID 唯一。 */
export function talentNodeSpec(classId: CharacterClass, nodeId: string): TalentSpec | undefined {
  return TALENT_SPECS[classId].find(spec => spec.nodes.some(node => node.id === nodeId));
}

export function talentSpecSpent(spec: TalentSpec, investment: Readonly<Record<string, number>>): number {
  return spec.nodes.reduce((sum, node) => sum + nodeRank({ investment }, node.id), 0);
}

/** 主修路线只按实际加点自动归纳，用于界面提示和连招展示，不限制跨路线投入。 */
export function dominantTalentSpec(classId: CharacterClass, investment: Readonly<Record<string, number>>): TalentSpecId | null {
  let best: TalentSpecId | null = null;
  let bestSpent = 0;
  for (const spec of TALENT_SPECS[classId]) {
    const spent = talentSpecSpent(spec, investment);
    if (spent > bestSpent) { best = spec.id; bestSpent = spent; }
  }
  return best;
}

/** 30 级满级共 40 点；2 级起按比例获得，保证满级正好 40 点。 */
export function talentPointsForLevel(level: number): number {
  const current = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  if (current < TALENT_MIN_LEVEL) return 0;
  return Math.floor((current - 1) * TALENT_MAX_POINTS / (MAX_LEVEL - 1));
}

export function talentSpent(state: Pick<TalentState, 'investment'>): number {
  return Object.values(state.investment).reduce((sum, rank) => sum + Math.max(0, Math.floor(rank || 0)), 0);
}

export function talentAvailable(_classId: CharacterClass, level: number, state: Pick<TalentState, 'investment'>): number {
  return talentPointsForLevel(level) - talentSpent(state);
}

export function nodeRank(state: Pick<TalentState, 'investment'>, nodeId: string): number {
  const rank = state.investment[nodeId];
  return Number.isSafeInteger(rank) && rank > 0 ? rank : 0;
}

/** 基础翻滚和跳跃始终可用；职业主动技能必须先在任一职业路线中学习。 */
export function learnedSkills(classId: CharacterClass, state: Pick<TalentState, 'investment'>): SkillId[] {
  const learned = new Set<SkillId>(['dodge', 'jump']);
  for (const node of allTalentNodes(classId)) {
    if (node.kind === 'skill' && node.skillId && nodeRank(state, node.id) > 0) learned.add(node.skillId);
  }
  return [...learned];
}

export function hasLearnedSkill(classId: CharacterClass, state: Pick<TalentState, 'investment'>, skill: SkillId): boolean {
  if (skill === 'dodge' || skill === 'jump') return true;
  return learnedSkills(classId, state).includes(skill);
}

/** 节点加点 + 路线里程碑加成的合计效果。 */
export function talentEffects(classId: CharacterClass, state: Pick<TalentState, 'investment'>): TalentEffects {
  const attributes: AttributePoints = { strength: 0, dexterity: 0, intelligence: 0 };
  let armorPct = 0, damagePct = 0, controlPct = 0;
  for (const spec of TALENT_SPECS[classId]) {
    for (const node of spec.nodes) {
      const rank = Math.min(node.maxRank, nodeRank(state, node.id));
      if (!rank) continue;
      if (node.attributes) for (const key of ATTRIBUTE_KEYS) attributes[key] += (node.attributes[key] ?? 0) * rank;
      if (node.armorPct) armorPct += node.armorPct * rank;
      if (node.damagePct) damagePct += node.damagePct * rank;
      if (node.controlPct) controlPct += node.controlPct * rank;
    }
    const spent = talentSpecSpent(spec, state.investment);
    for (const bonus of spec.milestones) {
      if (spent < bonus.points) continue;
      if (bonus.attributes) for (const key of ATTRIBUTE_KEYS) attributes[key] += bonus.attributes[key] ?? 0;
      if (bonus.armorPct) armorPct += bonus.armorPct;
      if (bonus.damagePct) damagePct += bonus.damagePct;
      if (bonus.controlPct) controlPct += bonus.controlPct;
    }
  }
  return { attributes, armorPct, damagePct, controlPct };
}

export function talentNodeDescription(node: TalentNode): string {
  if (node.kind === 'skill' && node.skillId) return SKILL_DESCRIPTIONS[node.skillId];
  return node.description ?? '';
}

export interface TalentNodePlacement {
  readonly node: TalentNode;
  readonly tier: number;
  readonly lane: number;
}

export interface TalentRouteLayout {
  readonly placements: readonly TalentNodePlacement[];
  readonly tiers: number;
  readonly lanes: number;
}

/** 根据 requires 前置关系自动排出分叉路线图：层级 = 依赖深度，同层按节点顺序分叉。 */
export function talentSpecLayout(spec: TalentSpec): TalentRouteLayout {
  const byId = new Map(spec.nodes.map(node => [node.id, node]));
  const tiers = new Map<string, number>();
  const resolveTier = (node: TalentNode, stack: Set<string>): number => {
    const cached = tiers.get(node.id);
    if (cached !== undefined) return cached;
    if (!node.requires || stack.has(node.id)) { tiers.set(node.id, 0); return 0; }
    const parent = byId.get(node.requires.nodeId);
    if (!parent) { tiers.set(node.id, 0); return 0; }
    stack.add(node.id);
    const tier = resolveTier(parent, stack) + 1;
    stack.delete(node.id);
    tiers.set(node.id, tier);
    return tier;
  };
  const grouped = new Map<number, TalentNode[]>();
  for (const node of spec.nodes) {
    const tier = resolveTier(node, new Set());
    const list = grouped.get(tier) ?? [];
    list.push(node);
    grouped.set(tier, list);
  }
  const placements: TalentNodePlacement[] = [];
  let maxTier = 0, maxLane = 0;
  for (const [tier, nodes] of [...grouped.entries()].sort((a, b) => a[0] - b[0])) {
    maxTier = Math.max(maxTier, tier);
    nodes.forEach((node, lane) => {
      maxLane = Math.max(maxLane, lane);
      placements.push({ node, tier, lane });
    });
  }
  return { placements, tiers: maxTier + 1, lanes: maxLane + 1 };
}

export function talentNodeAvailable(classId: CharacterClass, _level: number, state: TalentState, nodeId: string): { node: TalentNode; rank: number } | undefined {
  const node = talentNode(classId, nodeId);
  return node ? { node, rank: nodeRank(state, node.id) } : undefined;
}

export function learnTalentProblem(classId: CharacterClass, level: number, state: TalentState, nodeId: string, count = 1): string | undefined {
  if (level < TALENT_MIN_LEVEL) return `${TALENT_MIN_LEVEL} 级可学习天赋。`;
  const found = talentNodeAvailable(classId, level, state, nodeId);
  if (!found) return '天赋不存在。';
  const { node, rank } = found;
  if (!Number.isSafeInteger(count) || count < 1) return '学习点数无效。';
  if (level < node.level) return `${node.level} 级可学习该天赋。`;
  if (rank >= node.maxRank) return '该天赋已满级。';
  if (rank + count > node.maxRank) return '学习点数超过该天赋上限。';
  if (node.requires && nodeRank(state, node.requires.nodeId) < node.requires.rank) return '需要先学习前置天赋。';
  const spec = talentNodeSpec(classId, node.id);
  if (node.requiredPoints && spec && talentSpecSpent(spec, state.investment) < node.requiredPoints) {
    return `需要在本路线先投入 ${node.requiredPoints} 点天赋。`;
  }
  if (talentAvailable(classId, level, state) < count) return '可用天赋点不足。';
}

/** 服务器和客户端共用的一条推荐顺序：优先当前主修路线，再补其他路线，直到不能继续。 */
export function autoLearnTalentState(classId: CharacterClass, level: number, state: TalentState): TalentState | undefined {
  const specs = TALENT_SPECS[classId];
  const focus = talentSpec(classId, dominantTalentSpec(classId, state.investment)) ?? specs[0];
  const nodes = [...focus.nodes, ...specs.filter(spec => spec.id !== focus.id).flatMap(spec => spec.nodes)];
  const next: Record<string, number> = { ...state.investment };
  let changed = false;
  for (const node of nodes) {
    while (talentAvailable(classId, level, { investment: next }) > 0) {
      const current: TalentState = { ...state, investment: next, revision: state.revision };
      if (learnTalentProblem(classId, level, current, node.id, 1)) break;
      next[node.id] = nodeRank(current, node.id) + 1;
      changed = true;
    }
  }
  return changed ? { ...state, investment: next } : undefined;
}

/** 读库校验：存档损坏必须报错，不能当成空加点清零。 */
export function talentStateProblem(classId: CharacterClass, level: number, state: TalentState): string | undefined {
  if (!Number.isSafeInteger(state.revision) || state.revision < 0) return '天赋版本号无效。';
  if (state.spec !== null && !talentSpec(classId, state.spec)) return '天赋路线与职业不匹配。';
  const nodes = allTalentNodes(classId);
  let spent = 0;
  for (const [id, rank] of Object.entries(state.investment)) {
    const node = nodes.find(item => item.id === id);
    if (!node || !Number.isSafeInteger(rank) || rank < 0 || rank > node.maxRank) return '天赋加点存档无效。';
    spent += rank;
  }
  if (spent > talentPointsForLevel(level)) return '天赋加点超过可用点数。';
  // 前置条件按最终结果检查：有足够点数且节点已学习时必须能看到前置。
  for (const node of nodes) {
    const rank = nodeRank(state, node.id);
    if (!rank) continue;
    if (level < node.level) return '天赋学习等级超过当前等级。';
    if (node.requires && nodeRank(state, node.requires.nodeId) < node.requires.rank) return '天赋前置条件未满足。';
    // requiredPoints 只约束新增学习（learnTalentProblem）；旧存档中已经学过的节点不强制回退，
    // 避免新增路线门槛让老角色直接无法读档。
  }
}

export function readTalentState(value: unknown, classId: CharacterClass, level: number): TalentState | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as { spec?: unknown; investment?: unknown; revision?: unknown };
  if (!Number.isSafeInteger(raw.revision) || (raw.revision as number) < 0) return undefined;
  if (raw.spec !== null && raw.spec !== undefined && (!isTalentSpecId(raw.spec) || !talentSpec(classId, raw.spec))) return undefined;
  const investment: Record<string, number> = {};
  if (raw.investment !== undefined) {
    if (!raw.investment || typeof raw.investment !== 'object' || Array.isArray(raw.investment)) return undefined;
    for (const [id, rank] of Object.entries(raw.investment as Record<string, unknown>)) {
      if (!Number.isSafeInteger(rank) || (rank as number) < 0) return undefined;
      if (rank) investment[id] = rank as number;
    }
  }
  const state: TalentState = { spec: dominantTalentSpec(classId, investment), investment, revision: raw.revision as number };
  if (talentStateProblem(classId, level, state)) return undefined;
  return state;
}

export interface LearnTalent { t: 'learnTalent'; requestId: number; revision: number; nodeId: string; count: number }
export interface AutoLearnTalents { t: 'autoLearnTalents'; requestId: number; revision: number }
export interface ResetTalents { t: 'resetTalents'; requestId: number; revision: number }

export interface TalentStateMessage {
  t: 'talentState';
  classId: CharacterClass;
  level: number;
  /** 当前投入最多的主修路线，只用于展示，不阻止跨路线加点。 */
  spec: TalentSpecId | null;
  investment: Readonly<Record<string, number>>;
  spent: number;
  available: number;
  revision: number;
  learned: SkillId[];
  requestId?: number;
}
export interface TalentError { t: 'talentError'; requestId: number; text: string }

const MAX_TALENT_REVISION = 1023;
const validRequest = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const validRevision = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= MAX_TALENT_REVISION;

export function readLearnTalent(m: Record<string, unknown>): LearnTalent | null {
  if (Object.keys(m).length !== 5 || !validRequest(m.requestId) || !validRevision(m.revision) ||
    typeof m.nodeId !== 'string' || !m.nodeId || m.nodeId.length > 48 ||
    !Number.isSafeInteger(m.count) || (m.count as number) < 1 || (m.count as number) > TALENT_MAX_POINTS) return null;
  return { t: 'learnTalent', requestId: m.requestId, revision: m.revision, nodeId: m.nodeId, count: m.count as number };
}

export function readAutoLearnTalents(m: Record<string, unknown>): AutoLearnTalents | null {
  if (Object.keys(m).length !== 3 || !validRequest(m.requestId) || !validRevision(m.revision)) return null;
  return { t: 'autoLearnTalents', requestId: m.requestId, revision: m.revision };
}

export function readResetTalents(m: Record<string, unknown>): ResetTalents | null {
  if (Object.keys(m).length !== 3 || !validRequest(m.requestId) || !validRevision(m.revision)) return null;
  return { t: 'resetTalents', requestId: m.requestId, revision: m.revision };
}
