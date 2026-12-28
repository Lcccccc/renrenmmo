import { ATTRIBUTE_KEYS } from './attributes';
import type { AttributePoints } from './attributes';
import type { CharacterClass } from './classes';
import { MAX_LEVEL, SKILL_DESCRIPTIONS } from './progression';
import type { SkillId } from './progression';

export const TALENT_MIN_LEVEL = 2;

export const TALENT_SPEC_IDS = ['protection', 'fury', 'guardian', 'crusader', 'fire', 'frost', 'marksman', 'skirmisher'] as const;
export type TalentSpecId = typeof TALENT_SPEC_IDS[number];

export type TalentNodeKind = 'skill' | 'passive';

export interface TalentNode {
  readonly id: string;
  readonly name: string;
  readonly kind: TalentNodeKind;
  /** 主动技能节点对应的技能编号；被动节点省略。 */
  readonly skillId?: SkillId;
  readonly level: number;
  readonly maxRank: number;
  readonly requires?: { readonly nodeId: string; readonly rank: number };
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

export interface TalentSpec {
  readonly id: TalentSpecId;
  readonly name: string;
  readonly summary: string;
  readonly color: string;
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

const passive = (id: string, name: string, level: number, maxRank: number, description: string,
  attributes?: Partial<AttributePoints>, armorPct?: number, requires?: TalentNode['requires'],
  damagePct?: number, controlPct?: number): TalentNode => ({
    id, name, kind: 'passive', level, maxRank, description,
    ...(attributes && { attributes }), ...(armorPct && { armorPct }),
    ...(damagePct && { damagePct }), ...(controlPct && { controlPct }), ...(requires && { requires }),
  });
const active = (id: string, name: string, skillId: SkillId, level: number, requires?: TalentNode['requires']): TalentNode => ({
  id, name, kind: 'skill', skillId, level, maxRank: 1, ...(requires && { requires }),
});

export const TALENT_SPECS: Readonly<Record<CharacterClass, readonly TalentSpec[]>> = {
  adventurer: [
    {
      id: 'protection', name: '防护', color: '#c89b55',
      summary: '以战吼、格挡和嘲讽守住阵线，拥有更高的护甲，适合承担伤害。',
      nodes: [
        active('prot_battle_shout', '战吼', 'battleShout', 2),
        passive('prot_iron_body', '钢铁体魄', 4, 5, '每级力量 +1，护甲 +5%。', { strength: 1 }, 0.05),
        active('prot_rend', '割裂', 'rend', 4, { nodeId: 'prot_battle_shout', rank: 1 }),
        active('prot_war_taunt', '嘲讽', 'warTaunt', 5, { nodeId: 'prot_battle_shout', rank: 1 }),
        active('prot_charge', '冲锋', 'charge', 6, { nodeId: 'prot_battle_shout', rank: 1 }),
        active('prot_block', '格挡', 'block', 7, { nodeId: 'prot_war_taunt', rank: 1 }),
        active('prot_counter', '反击', 'counter', 9, { nodeId: 'prot_block', rank: 1 }),
        active('prot_guard', '坚守', 'guard', 10, { nodeId: 'prot_charge', rank: 1 }),
        passive('prot_endurance', '坚韧', 12, 5, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'prot_iron_body', rank: 1 }),
        passive('prot_fortress', '堡垒', 18, 5, '每级护甲 +6%。', undefined, 0.06, { nodeId: 'prot_block', rank: 1 }),
        passive('prot_bulwark', '盾墙', 24, 4, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'prot_guard', rank: 1 }),
        passive('prot_unwavering', '不动如山', 28, 4, '每级力量 +3。', { strength: 3 }, 0, { nodeId: 'prot_counter', rank: 1 }),
      ],
    },
    {
      id: 'fury', name: '狂暴', color: '#c85a4e',
      summary: '以蓄力重击、战意爆发、割裂和旋风斩追求持续爆发伤害，适合主动进攻。',
      nodes: [
        active('fury_charged_strike', '蓄力重击', 'chargedStrike', 2),
        passive('fury_bloodlust', '嗜战', 4, 6, '每级力量 +1。', { strength: 1 }),
        active('fury_rend', '割裂', 'rend', 4, { nodeId: 'fury_charged_strike', rank: 1 }),
        active('fury_battle_fury', '战意爆发', 'battleFury', 5, { nodeId: 'fury_charged_strike', rank: 1 }),
        active('fury_repel', '震退', 'repel', 8, { nodeId: 'fury_charged_strike', rank: 1 }),
        passive('fury_rage', '狂怒', 9, 6, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'fury_battle_fury', rank: 1 }),
        active('fury_armor_break', '破甲打击', 'armorBreak', 10, { nodeId: 'fury_battle_fury', rank: 1 }),
        passive('fury_edge', '利刃', 14, 6, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'fury_armor_break', rank: 1 }),
        active('fury_whirlwind', '旋风斩', 'whirlwind', 15, { nodeId: 'fury_armor_break', rank: 1 }),
        passive('fury_rush', '疾战', 20, 6, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'fury_whirlwind', rank: 1 }),
      ],
    },
  ],
  knight: [
    {
      id: 'guardian', name: '守护', color: '#d2b56d',
      summary: '以盾牌、嘲讽、圣光祝福和群体护盾保护队友，拥有更高的护甲和生命。',
      nodes: [
        active('guard_shield_bash', '盾击', 'shieldBash', 2),
        passive('guard_iron_body', '守誓体魄', 4, 6, '每级力量 +1，护甲 +5%。', { strength: 1 }, 0.05),
        active('guard_taunt', '群体嘲讽', 'taunt', 5, { nodeId: 'guard_shield_bash', rank: 1 }),
        active('guard_blessing', '圣光祝福', 'blessing', 6, { nodeId: 'guard_shield_bash', rank: 1 }),
        active('guard_holy_guard', '圣盾防御', 'holyGuard', 8, { nodeId: 'guard_shield_bash', rank: 1 }),
        passive('guard_faith', '信念', 10, 5, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'guard_shield_bash', rank: 1 }),
        active('guard_pledge', '守护誓言', 'pledge', 12, { nodeId: 'guard_taunt', rank: 1 }),
        passive('guard_wall', '圣墙', 16, 5, '每级护甲 +6%。', undefined, 0.06, { nodeId: 'guard_holy_guard', rank: 1 }),
        active('guard_bastion', '神圣壁垒', 'bastion', 18, { nodeId: 'guard_holy_guard', rank: 1 }),
        passive('guard_vow', '誓言', 24, 4, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'guard_pledge', rank: 1 }),
        passive('guard_light', '圣光', 28, 4, '每级力量 +3。', { strength: 3 }, 0, { nodeId: 'guard_bastion', rank: 1 }),
      ],
    },
    {
      id: 'crusader', name: '惩戒', color: '#b7c9df',
      summary: '以圣光冲击和守护誓言进攻，兼顾一定防护与团队辅助。',
      nodes: [
        active('crus_shield_bash', '盾击', 'shieldBash', 2),
        passive('crus_might', '战意', 4, 6, '每级力量 +1。', { strength: 1 }),
        active('crus_holy_shock', '圣光冲击', 'holyShock', 5, { nodeId: 'crus_shield_bash', rank: 1 }),
        active('crus_blessing', '圣光祝福', 'blessing', 6, { nodeId: 'crus_shield_bash', rank: 1 }),
        active('crus_holy_guard', '圣盾防御', 'holyGuard', 8, { nodeId: 'crus_shield_bash', rank: 1 }),
        passive('crus_zeal', '热忱', 9, 6, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'crus_holy_shock', rank: 1 }),
        active('crus_pledge', '守护誓言', 'pledge', 12, { nodeId: 'crus_holy_shock', rank: 1 }),
        passive('crus_ward', '圣佑', 15, 5, '每级护甲 +5%。', undefined, 0.05, { nodeId: 'crus_holy_guard', rank: 1 }),
        active('crus_bastion', '神圣壁垒', 'bastion', 18, { nodeId: 'crus_holy_guard', rank: 1 }),
        passive('crus_judgment', '审判', 22, 4, '每级力量 +3。', { strength: 3 }, 0, { nodeId: 'crus_bastion', rank: 1 }),
        passive('crus_radiance', '光辉', 28, 3, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'crus_pledge', rank: 1 }),
      ],
    },
  ],
  mage: [
    {
      id: 'fire', name: '火焰', color: '#e07b45',
      summary: '以灼焰弹和奥术爆破持续输出，强化法术伤害和法力续航。',
      nodes: [
        active('fire_fire_bolt', '灼焰弹', 'fireBolt', 2),
        passive('fire_power', '烈焰', 4, 6, '每级智慧 +1，法术伤害 +3%。', { intelligence: 1 }, 0, undefined, 0.03),
        active('fire_mana_flow', '魔力回流', 'manaFlow', 5, { nodeId: 'fire_fire_bolt', rank: 1 }),
        active('fire_arcane_shield', '奥术护盾', 'arcaneShield', 8, { nodeId: 'fire_fire_bolt', rank: 1 }),
        passive('fire_focus', '专注', 9, 6, '每级智慧 +2，法术伤害 +2%。', { intelligence: 2 }, 0, { nodeId: 'fire_mana_flow', rank: 1 }, 0.02),
        active('fire_arcane_burst', '奥术爆破', 'arcaneBurst', 10, { nodeId: 'fire_mana_flow', rank: 1 }),
        passive('fire_barrier', '炽盾', 14, 5, '每级智慧 +1，护甲 +4%。', { intelligence: 1 }, 0.04, { nodeId: 'fire_arcane_shield', rank: 1 }),
        active('fire_starfall', '星辰陨落', 'starfall', 18, { nodeId: 'fire_arcane_burst', rank: 1 }),
        passive('fire_overload', '过载', 22, 4, '每级智慧 +2，法术伤害 +4%。', { intelligence: 2 }, 0, { nodeId: 'fire_starfall', rank: 1 }, 0.04),
        passive('fire_mastery', '火法精通', 28, 3, '每级智慧 +2，法术伤害 +5%。', { intelligence: 2 }, 0, { nodeId: 'fire_arcane_burst', rank: 1 }, 0.05),
      ],
    },
    {
      id: 'frost', name: '冰霜', color: '#63b7d8',
      summary: '以寒霜弹减速敌人，配合护盾和星辰陨落控制战场，伤害低于火焰但控制更久。',
      nodes: [
        active('frost_frost_bolt', '寒霜弹', 'frostBolt', 2),
        passive('frost_focus', '寒息', 4, 6, '每级智慧 +1，控制时长 +6%。', { intelligence: 1 }, 0, undefined, 0, 0.06),
        active('frost_mana_flow', '魔力回流', 'manaFlow', 5, { nodeId: 'frost_frost_bolt', rank: 1 }),
        active('frost_arcane_shield', '奥术护盾', 'arcaneShield', 8, { nodeId: 'frost_frost_bolt', rank: 1 }),
        passive('frost_resolve', '冰心', 9, 6, '每级智慧 +2，护甲 +3%。', { intelligence: 2 }, 0.03, { nodeId: 'frost_mana_flow', rank: 1 }),
        active('frost_arcane_burst', '奥术爆破', 'arcaneBurst', 12, { nodeId: 'frost_mana_flow', rank: 1 }),
        passive('frost_barrier', '冰甲', 14, 5, '每级智慧 +1，护甲 +4%，控制时长 +4%。', { intelligence: 1 }, 0.04, { nodeId: 'frost_arcane_shield', rank: 1 }, 0, 0.04),
        active('frost_starfall', '星辰陨落', 'starfall', 18, { nodeId: 'frost_arcane_burst', rank: 1 }),
        passive('frost_overload', '极寒', 22, 4, '每级智慧 +2，控制时长 +8%。', { intelligence: 2 }, 0, { nodeId: 'frost_starfall', rank: 1 }, 0, 0.08),
        passive('frost_mastery', '冰法精通', 28, 3, '每级智慧 +2，控制时长 +10%。', { intelligence: 2 }, 0, { nodeId: 'frost_arcane_burst', rank: 1 }, 0, 0.1),
      ],
    },
  ],
  archer: [
    {
      id: 'marksman', name: '神射', color: '#7fbf8a',
      summary: '以猎人印记、强力射击和疾风连射进行单体爆发，并能借队友的控制与急速放大伤害。',
      nodes: [
        active('marks_power_shot', '强力射击', 'powerShot', 2),
        passive('marks_steady', '稳定', 4, 6, '每级力量 +1。', { strength: 1 }),
        active('marks_mark', '猎人印记', 'mark', 5, { nodeId: 'marks_power_shot', rank: 1 }),
        active('marks_multi_shot', '多重射击', 'multiShot', 8, { nodeId: 'marks_mark', rank: 1 }),
        passive('marks_focus', '凝神', 9, 6, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'marks_mark', rank: 1 }),
        active('marks_flurry', '疾风连射', 'flurry', 12, { nodeId: 'marks_multi_shot', rank: 1 }),
        active('marks_haste', '猎手急速', 'haste', 12, { nodeId: 'marks_multi_shot', rank: 1 }),
        passive('marks_lethal', '致命', 14, 5, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'marks_multi_shot', rank: 1 }),
        active('marks_piercing', '破空射击', 'piercingShot', 15, { nodeId: 'marks_multi_shot', rank: 1 }),
        passive('marks_precision', '精准', 22, 4, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'marks_piercing', rank: 1 }),
        passive('marks_mastery', '神射精通', 28, 3, '每级力量 +3。', { strength: 3 }, 0, { nodeId: 'marks_flurry', rank: 1 }),
      ],
    },
    {
      id: 'skirmisher', name: '游击', color: '#b0cf5a',
      summary: '以后跃、箭雨齐射和箭雨覆盖战场，擅长范围清怪和灵活走位。',
      nodes: [
        active('skirm_power_shot', '强力射击', 'powerShot', 2),
        passive('skirm_agility', '灵巧', 4, 6, '每级力量 +1。', { strength: 1 }),
        active('skirm_backstep', '后跃', 'backstep', 5, { nodeId: 'skirm_power_shot', rank: 1 }),
        active('skirm_volley', '箭雨齐射', 'volleyShot', 8, { nodeId: 'skirm_power_shot', rank: 1 }),
        passive('skirm_evasion', '闪身', 9, 6, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'skirm_backstep', rank: 1 }),
        active('skirm_arrow_rain', '箭雨', 'arrowRain', 12, { nodeId: 'skirm_volley', rank: 1 }),
        active('skirm_haste', '猎手急速', 'haste', 12, { nodeId: 'skirm_volley', rank: 1 }),
        passive('skirm_barrage', '弹幕', 14, 5, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'skirm_volley', rank: 1 }),
        active('skirm_mark', '猎人印记', 'mark', 15, { nodeId: 'skirm_volley', rank: 1 }),
        passive('skirm_storm', '风暴', 22, 4, '每级力量 +2。', { strength: 2 }, 0, { nodeId: 'skirm_arrow_rain', rank: 1 }),
        passive('skirm_mastery', '游击精通', 28, 3, '每级力量 +3。', { strength: 3 }, 0, { nodeId: 'skirm_mark', rank: 1 }),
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

/** 主修路线只按实际加点自动归纳，用于界面提示和连招展示，不限制跨路线投入。 */
export function dominantTalentSpec(classId: CharacterClass, investment: Readonly<Record<string, number>>): TalentSpecId | null {
  let best: TalentSpecId | null = null;
  let bestSpent = 0;
  for (const spec of TALENT_SPECS[classId]) {
    const spent = spec.nodes.reduce((sum, node) => sum + nodeRank({ investment }, node.id), 0);
    if (spent > bestSpent) { best = spec.id; bestSpent = spent; }
  }
  return best;
}

export function talentPointsForLevel(level: number): number {
  return Math.max(0, Math.min(MAX_LEVEL, Math.floor(level)) - 1);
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

export function talentEffects(classId: CharacterClass, state: Pick<TalentState, 'investment'>): TalentEffects {
  const attributes: AttributePoints = { strength: 0, dexterity: 0, intelligence: 0 };
  let armorPct = 0, damagePct = 0, controlPct = 0;
  for (const node of allTalentNodes(classId)) {
    const rank = Math.min(node.maxRank, nodeRank(state, node.id));
    if (!rank) continue;
    if (node.attributes) for (const key of ATTRIBUTE_KEYS) attributes[key] += (node.attributes[key] ?? 0) * rank;
    if (node.armorPct) armorPct += node.armorPct * rank;
    if (node.damagePct) damagePct += node.damagePct * rank;
    if (node.controlPct) controlPct += node.controlPct * rank;
  }
  return { attributes, armorPct, damagePct, controlPct };
}

export function talentNodeDescription(node: TalentNode): string {
  if (node.kind === 'skill' && node.skillId) return SKILL_DESCRIPTIONS[node.skillId];
  return node.description ?? '';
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
  if (talentAvailable(classId, level, state) < count) return '可用天赋点不足。';
}

/** 服务器和客户端共用的一条推荐顺序：优先当前主修路线，再补另一条路线，直到不能继续。 */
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

const validRequest = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const validRevision = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) < MAX_LEVEL;

export function readLearnTalent(m: Record<string, unknown>): LearnTalent | null {
  if (Object.keys(m).length !== 5 || !validRequest(m.requestId) || !validRevision(m.revision) ||
    typeof m.nodeId !== 'string' || !m.nodeId || m.nodeId.length > 48 ||
    !Number.isSafeInteger(m.count) || (m.count as number) < 1 || (m.count as number) > MAX_LEVEL) return null;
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