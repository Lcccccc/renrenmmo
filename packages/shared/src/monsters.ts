export const MONSTER_KINDS = [
  'wolf', 'slime', 'mushroom', 'bull', 'ghost', 'skullGhost', 'demon', 'ancientDragon',
] as const;
export type MonsterKind = (typeof MONSTER_KINDS)[number];
export type RegularMonsterKind = Exclude<MonsterKind, 'ancientDragon'>;

export interface MonsterDefinition {
  readonly name: string;
  readonly minLevel: number;
  readonly maxLevel: number;
  /** 旧地图的配额决定原始等级比例和驻点顺序。 */
  readonly baseCount: number;
  /** 标准地图的野外配额，村外新手怪和精锐单独计算。 */
  readonly count: number;
  readonly hpMultiplier: number;
  readonly damageMultiplier: number;
  readonly speed: number;
  readonly separationRadius: number;
  readonly combatRadius: number;
}

export const HIGH_LEVEL_MONSTER_MULTIPLIER = 4;

function population(minLevel: number, maxLevel: number, baseCount: number) {
  const count = minLevel >= 10 ? baseCount * HIGH_LEVEL_MONSTER_MULTIPLIER : baseCount;
  return { minLevel, maxLevel, baseCount, count };
}

export const MONSTERS: Readonly<Record<RegularMonsterKind, MonsterDefinition>> = {
  wolf: { name: '灰脊狼', ...population(1, 3, 24), hpMultiplier: 0.9, damageMultiplier: 0.9, speed: 3.5, separationRadius: 0.45, combatRadius: 0 },
  slime: { name: '沼泽软泥', ...population(4, 6, 18), hpMultiplier: 1.15, damageMultiplier: 0.85, speed: 2.8, separationRadius: 0.45, combatRadius: 0 },
  mushroom: { name: '孢子菇怪', ...population(7, 9, 16), hpMultiplier: 1, damageMultiplier: 1, speed: 3, separationRadius: 0.45, combatRadius: 0 },
  bull: { name: '荒原蛮牛', ...population(10, 12, 16), hpMultiplier: 1.35, damageMultiplier: 1.1, speed: 3.2, separationRadius: 0.7, combatRadius: 0.25 },
  ghost: { name: '游荡幽魂', ...population(13, 15, 16), hpMultiplier: 0.85, damageMultiplier: 1.2, speed: 3.8, separationRadius: 0.5, combatRadius: 0 },
  skullGhost: { name: '骷髅幽魂', ...population(16, 18, 18), hpMultiplier: 1.1, damageMultiplier: 1.15, speed: 3.5, separationRadius: 0.55, combatRadius: 0.1 },
  demon: { name: '裂隙恶魔', ...population(19, 20, 12), hpMultiplier: 1.3, damageMultiplier: 1.25, speed: 3.6, separationRadius: 0.65, combatRadius: 0.2 },
};

export const REGULAR_MONSTER_KINDS = Object.keys(MONSTERS) as RegularMonsterKind[];
export const WILD_MONSTER_COUNT = REGULAR_MONSTER_KINDS.reduce((sum, kind) => sum + MONSTERS[kind].count, 0);
export const ELITE_MONSTER_COUNT = 20 * HIGH_LEVEL_MONSTER_MULTIPLIER;
export const STARTER_MONSTERS = [
  { kind: 'wolf', perVillage: 18, minRadius: 22, preferredRadius: 48, maxRadius: 56 },
  { kind: 'slime', perVillage: 12, minRadius: 42, preferredRadius: 68, maxRadius: 76 },
] as const;
export const STARTER_MONSTERS_PER_VILLAGE = STARTER_MONSTERS.reduce((sum, entry) => sum + entry.perVillage, 0);
export function monsterPopulation(villages: number): number {
  return WILD_MONSTER_COUNT + STARTER_MONSTERS_PER_VILLAGE * villages + (villages === 2 ? ELITE_MONSTER_COUNT : 0);
}
export const MONSTER_SPAWN_SPACING = 8;
export const MONSTER_SPAWN_SAFE_MARGIN = 6;
export const MONSTER_SPAWN_OBJECT_MARGIN = 2;
export const MONSTER_HABITAT_RADIUS = 46;
export const STARTER_HIGH_LEVEL_MARGIN = 12;
export const STARTER_SECTOR_OFFSET = 6;
export const STARTER_DISTANCE_BAND = 8;

/**
 * 归桥城城郊四道城门外的练级道：1–9 级怪物沿四门均分，等级越高的种类离城越远。
 * 半径以城心为原点，每段各占 90°，整圈仍留在归桥城城郊。
 */
export const MONSTER_APRON_BANDS: Readonly<Record<'wolf' | 'slime' | 'mushroom', readonly [number, number]>> = {
  wolf: [50, 72],
  slime: [68, 84],
  mushroom: [80, 96],
};
/** 11–20 级四片田野：同一片里等级越高的种类离城越远，每片都能从 11 级一路打到 20 级。 */
export const MONSTER_FIELD_BANDS: Readonly<Record<'bull' | 'ghost' | 'skullGhost' | 'demon', readonly [number, number]>> = {
  bull: [104, 138],
  ghost: [134, 170],
  skullGhost: [166, 206],
  demon: [200, 262],
};
/** 21–30 级边地：四个远角，东西两岸各占一半，每级 8 只。 */
export const MONSTER_CORNER = { east: 303, north: 272, south: 286, radius: 84 } as const;

export type MonsterQuadrantId = 'nw' | 'ne' | 'sw' | 'se';
/**
 * 梗怪的独特机制：
 * enrage 破防、flee 掉头就跑、thorns 反弹近战、split 死亡分裂、explode 死亡爆炸、
 * feast 真香干饭、wail 难受想哭、ambush 阴人偷袭、slack 躺平摆烂、cheer 打气、snub 呵呵、ranged 隔空打字、
 * grind 越打越快、bounce 受击敲木鱼、boast 满血吹牛、sneeze 打喷嚏打偏、dodge 装傻躲一半、kpi 战斗中打卡回血、
 * sticky 缠着不放、laststand 濒死硬气、lazy 打一会儿摸会儿鱼、sleepy 出手慢但一下最痛、
 * clumsy 每第 4 下打到自己、nightowl 熬夜越打越精神、frosty 命中附带减速、emo 越受伤越没劲。
 */
export type MemeMonsterTrait = 'enrage' | 'flee' | 'thorns' | 'split' | 'explode'
  | 'feast' | 'wail' | 'ambush' | 'slack' | 'cheer' | 'snub' | 'ranged'
  | 'grind' | 'bounce' | 'boast' | 'sneeze' | 'dodge' | 'kpi' | 'sticky' | 'laststand'
  | 'lazy' | 'sleepy' | 'clumsy' | 'nightowl' | 'frosty' | 'emo';
/** 每次刷新只触发一次的梗怪事件，重生后清空。 */
export type MemeTrigger = 'taunt' | 'enrage' | 'feast' | 'wail' | 'ambush' | 'cheer';
/** 稀有精英：固定驻点、15–25 分钟冷却，刷新时全图公告，掉落与经验按精锐计算并额外加成。 */
export interface RareMonsterSpawn {
  readonly id: string;
  readonly name: string;
  /** 公告里使用的方位名。 */
  readonly zone: string;
  readonly quadrant: MonsterQuadrantId;
  readonly kind: RegularMonsterKind;
  readonly level: number;
  /** 梗怪的独特机制；普通稀有精英省略。 */
  readonly meme?: MemeMonsterTrait;
  /** 索敌时喊给附近玩家的梗台词，只有梗怪有。 */
  readonly taunt?: string;
}
export interface MemeMonsterSpawn extends RareMonsterSpawn {
  readonly meme: MemeMonsterTrait;
  readonly taunt: string;
}
/**
 * 网络梗怪物：借用现有物种模型，用专属名字、台词和独特机制区分。
 * 它们共用固定刷怪位和刷新公告，也按精锐结算奖励；每个刷怪位每次刷新都从同象限同物种的名册里随机抽一只。
 * 梗怪的冷却比稀有精英短（见 `MEME_MONSTER_RESPAWN_MIN_MS`），死了很快换一只回来。
 * 名册按象限和物种分组，刷新位见 MEME_MONSTER_SLOTS。
 */
export const MEME_MONSTER_SPAWNS: readonly MemeMonsterSpawn[] = [
  { id: 'meme_overtime', name: '加班牛马', zone: '西北林间', quadrant: 'nw', kind: 'bull', level: 21,
    meme: 'enrage', taunt: '打工人打工魂，加班使我快乐……才怪！' },
  { id: 'meme_contrarian', name: '杠精', zone: '西北林间', quadrant: 'nw', kind: 'ghost', level: 22,
    meme: 'thorns', taunt: '你说得都对，但我就是要杠你。' },
  { id: 'meme_hehe', name: '呵呵', zone: '西北林间', quadrant: 'nw', kind: 'ghost', level: 24,
    meme: 'snub', taunt: '呵呵。' },
  { id: 'meme_zhenxiang', name: '真香', zone: '西北林间', quadrant: 'nw', kind: 'bull', level: 25,
    meme: 'feast', taunt: '我就算饿死，死外边，从这跳下去，也不会吃你们一点东西！' },
  { id: 'meme_retreat', name: '退退退', zone: '东北遗迹', quadrant: 'ne', kind: 'ghost', level: 23,
    meme: 'flee', taunt: '退退退！你再靠近我可就退了！' },
  { id: 'meme_lanhou', name: '蓝瘦香菇', zone: '东北遗迹', quadrant: 'ne', kind: 'ghost', level: 24,
    meme: 'wail', taunt: '蓝瘦，香菇，本来今颠高高兴兴……' },
  { id: 'meme_keyboard', name: '键盘侠', zone: '东北遗迹', quadrant: 'ne', kind: 'ghost', level: 25,
    meme: 'ranged', taunt: '你号没了，我顺着网线就过来。' },
  { id: 'meme_lying', name: '躺平', zone: '西南草甸', quadrant: 'sw', kind: 'skullGhost', level: 22,
    meme: 'slack', taunt: '不想努力了，就这样吧。' },
  { id: 'meme_laoliu', name: '老六', zone: '西南草甸', quadrant: 'sw', kind: 'skullGhost', level: 23,
    meme: 'ambush', taunt: '蹲你半天了，惊不惊喜？' },
  { id: 'meme_repeater', name: '复读机', zone: '西南草甸', quadrant: 'sw', kind: 'skullGhost', level: 24,
    meme: 'split', taunt: '你说得对，你说得对，你说得对！' },
  { id: 'meme_olige', name: '奥利给', zone: '东南裂隙', quadrant: 'se', kind: 'demon', level: 25,
    meme: 'cheer', taunt: '奥利给！干就完了！' },
  { id: 'meme_bbq', name: '芭比Q', zone: '东南裂隙', quadrant: 'se', kind: 'demon', level: 26,
    meme: 'explode', taunt: '这下真的芭比Q了！' },
  { id: 'meme_muyu', name: '电子木鱼', zone: '西北林间', quadrant: 'nw', kind: 'bull', level: 23,
    meme: 'bounce', taunt: '功德+1，功德+1，功德+1……' },
  { id: 'meme_grind', name: '卷王', zone: '西北林间', quadrant: 'nw', kind: 'ghost', level: 23,
    meme: 'grind', taunt: '别人都下班了，你怎么还在打怪？' },
  { id: 'meme_showoff', name: '显眼包', zone: '东北遗迹', quadrant: 'ne', kind: 'ghost', level: 23,
    meme: 'boast', taunt: '全场注意！我要开始表演了！' },
  { id: 'meme_sneeze', name: '喷嚏精', zone: '东北遗迹', quadrant: 'ne', kind: 'ghost', level: 26,
    meme: 'sneeze', taunt: '阿——嚏！不好意思，刚才那下打偏了。' },
  { id: 'meme_dududu', name: '尊嘟假嘟', zone: '西南草甸', quadrant: 'sw', kind: 'skullGhost', level: 25,
    meme: 'dodge', taunt: '尊嘟假嘟？你打得到我？' },
  { id: 'meme_clockin', name: '打卡机', zone: '西南草甸', quadrant: 'sw', kind: 'skullGhost', level: 26,
    meme: 'kpi', taunt: '下班前记得打卡，不然算旷工。' },
  { id: 'meme_shuanq', name: '栓Q', zone: '东南裂隙', quadrant: 'se', kind: 'demon', level: 23,
    meme: 'sticky', taunt: '栓Q，谢谢你一直追着我跑。' },
  { id: 'meme_juejuezi', name: '绝绝子', zone: '东南裂隙', quadrant: 'se', kind: 'demon', level: 26,
    meme: 'laststand', taunt: '这波操作，绝绝子。' },
  { id: 'meme_lazyman', name: '摸鱼佬', zone: '西北林间', quadrant: 'nw', kind: 'ghost', level: 24,
    meme: 'lazy', taunt: '先别打，我摸会儿鱼……好了，继续。' },
  { id: 'meme_zaoba', name: '早八', zone: '西北林间', quadrant: 'nw', kind: 'bull', level: 22,
    meme: 'sleepy', taunt: '早八了……让我再睡五分钟……哈欠——' },
  { id: 'meme_nightowl', name: '熬夜', zone: '东北遗迹', quadrant: 'ne', kind: 'ghost', level: 26,
    meme: 'nightowl', taunt: '都几点了还不睡？那就陪你熬到底。' },
  { id: 'meme_slip', name: '手滑', zone: '西南草甸', quadrant: 'sw', kind: 'skullGhost', level: 25,
    meme: 'clumsy', taunt: '这一下……手滑了，不好意思。' },
  { id: 'meme_frost', name: '雪王', zone: '东南裂隙', quadrant: 'se', kind: 'demon', level: 24,
    meme: 'frosty', taunt: '喝杯冰的，冷静一下。' },
  { id: 'meme_emo', name: '网抑云', zone: '东南裂隙', quadrant: 'se', kind: 'demon', level: 24,
    meme: 'emo', taunt: '都别管我，我一个人待着就好。' },
];
/**
 * 梗怪刷新位：每个象限固定几格，每格只定物种，具体是哪只梗怪在每次刷新时随机抽。
 * 每种物种的格数比同组名册少一只，保证同一象限不会同时刷出同名的两只；格数按同物种的名册扣减田野配额，常驻怪物总数不变。
 */
export const MEME_MONSTER_SLOTS: Readonly<Record<MonsterQuadrantId, readonly RegularMonsterKind[]>> = {
  nw: ['bull', 'bull', 'bull', 'bull', 'ghost', 'ghost', 'ghost', 'ghost'],
  ne: ['ghost', 'ghost', 'ghost', 'ghost', 'ghost', 'ghost'],
  sw: ['skullGhost', 'skullGhost', 'skullGhost', 'skullGhost', 'skullGhost', 'skullGhost'],
  se: ['demon', 'demon', 'demon', 'demon', 'demon', 'demon'],
};
/** 某象限某物种里可以随机刷出的梗怪名册。 */
export const memeMonsterPool = (quadrant: MonsterQuadrantId, kind: RegularMonsterKind): readonly MemeMonsterSpawn[] =>
  MEME_MONSTER_SPAWNS.filter(entry => entry.quadrant === quadrant && entry.kind === kind);
/**
 * 一次出手的节奏：前摇、连击段数、射程、吸血和后退都集中在这里。
 * 普通怪按物种轮换（见 `MONSTER_ATTACKS`），梗怪按机制选用（见 `MEME_MONSTER_ATTACKS`）。
 * 服务端按它决定出手节奏，客户端只从命中消息看到结果，不需要额外协议。
 * 连击的每段倍率乘段数应接近 1，出手方式只改变节奏，不白送伤害。
 */
export interface MonsterAttackStyle {
  /** 覆盖普攻间隔；缺省沿用怪物原本的 1.5 秒。 */
  readonly intervalMs?: number;
  /** 出手前摇：到点才结算第一段，期间目标失效就整次作废。 */
  readonly windupMs?: number;
  /** 一次出手分成几段。 */
  readonly hits?: number;
  /** 段与段之间的间隔。 */
  readonly gapMs?: number;
  /** 每段伤害相对普攻的倍率；连击时把一次普攻拆成几下。 */
  readonly damageScale?: number;
  /** 在普通近战射程之外多出来的距离。 */
  readonly reach?: number;
  /** 命中后按实际伤害回血的比例。 */
  readonly lifesteal?: number;
  /** 整次出手结束后向后退开的距离。 */
  readonly stepBack?: number;
  /** 命中后让目标移动减速的时长，复用寒霜减速的移速系数。 */
  readonly slowMs?: number;
  /** 这一下按重击显示，只影响飘字与音效，伤害已含在 `damageScale` 里。 */
  readonly heavy?: boolean;
  /** 范围伤害半径：结算时打到身边这个范围内所有玩家，不只是当前目标。 */
  readonly aoe?: number;
  /** 范围伤害的中心：横扫、裂地围着怪物自己，孢子云落在目标身上；缺省是自己。 */
  readonly aoeAt?: 'self' | 'target';
  /** 扑咬和冲锋：蓄力期间目标拉开距离时先扑上去，最多扑这么远。 */
  readonly lunge?: number;
}
/** 梗怪沿用同一个出手结构，保留旧名字给现有引用。 */
export type MemeAttackStyle = MonsterAttackStyle;
/** 12 只梗怪平时的出手方式；破防、诈尸等状态变化见 MEME_MONSTER_TUNING。 */
export const MEME_MONSTER_ATTACKS: Readonly<Record<MemeMonsterTrait, MemeAttackStyle>> = {
  /** 加班牛马：平时按部就班，破防后连轴转。 */
  enrage: {},
  /** 杠精：普攻照常，另外按 thorns.riposte 抬杠反击。 */
  thorns: {},
  /** 呵呵：冷笑蓄力，慢但一刀最痛。 */
  snub: { intervalMs: 2400, windupMs: 700, damageScale: 1.5 },
  /** 真香：吧唧两口，每口回半口血。 */
  feast: { intervalMs: 1600, hits: 2, gapMs: 250, damageScale: .5, lifesteal: .5 },
  /** 退退退：打一下就退一步。 */
  flee: { intervalMs: 1400, reach: 1, stepBack: 1.5 },
  /** 蓝瘦香菇：隔着八米哭着扔泪弹。 */
  wail: { intervalMs: 2000, reach: 8 },
  /** 键盘侠：刷屏三连。 */
  ranged: { intervalMs: 1800, hits: 3, gapMs: 120, damageScale: .35 },
  /** 躺平：平时不动手，起身那一击见 slack.reviveAttack。 */
  slack: {},
  /** 老六：每次出手都可能摸到你身后，见 ambush.repeatEvery。 */
  ambush: {},
  /** 复读机：一句话说两遍。 */
  split: { intervalMs: 1700, hits: 2, gapMs: 300, damageScale: .5 },
  /** 奥利给：蓄力干就完了。 */
  cheer: { intervalMs: 2800, windupMs: 900, damageScale: 1.9 },
  /** 芭比Q：噼里啪啦烤三下。 */
  explode: { intervalMs: 2000, windupMs: 500, hits: 3, gapMs: 400, damageScale: .4 },
  /** 卷王：越打越快，见 grind。 */
  grind: {},
  /** 电子木鱼：受击敲木鱼回血，见 bounce。 */
  bounce: {},
  /** 显眼包：满血时最嚣张，见 boast。 */
  boast: {},
  /** 喷嚏精：每第 5 次出手打偏，见 sneeze。 */
  sneeze: {},
  /** 尊嘟假嘟：每第 3 次受击装傻只吃一半，见 dodge。 */
  dodge: {},
  /** 打卡机：战斗中定期打卡回血，见 kpi。 */
  kpi: {},
  /** 栓Q：追着目标不撒手，见 sticky。 */
  sticky: {},
  /** 绝绝子：濒死时硬气 1.5 秒，见 laststand。 */
  laststand: {},
  /** 摸鱼佬：打一会儿摸会儿鱼，见 lazy。 */
  lazy: {},
  /** 早八：站着打哈欠蓄力，慢但一下最痛。 */
  sleepy: { intervalMs: 2600, windupMs: 900, damageScale: 1.8, heavy: true },
  /** 手滑：平时照常打，每第 4 下抡到自己身上，见 clumsy。 */
  clumsy: {},
  /** 熬夜：平时照常打，越受伤越精神，见 nightowl。 */
  nightowl: {},
  /** 雪王：命中附带一段减速，伤害略低。 */
  frosty: { intervalMs: 1700, damageScale: .9, slowMs: 3000 },
  /** 网抑云：平时照常打，越受伤越没劲，见 emo。 */
  emo: {},
};
/** 梗怪机制的数值；掉落和冷却沿用稀有精英，只在这里调整特殊行为。 */
export const MEME_MONSTER_TUNING = {
  /** 加班牛马：生命降到 40% 时破防，普攻 +60%、移速 +20%，每次刷新只触发一次。 */
  enrage: { hpRatio: .4, damageMultiplier: 1.6, speedMultiplier: 1.2,
    /** 破防后换成连轴转三连：出手更密，总量和破防伤害接近。 */
    enragedAttack: { intervalMs: 1300, hits: 3, gapMs: 180, damageScale: .34 } satisfies MemeAttackStyle },
  /** 真香：生命降到 40% 时当场干饭，回复 35% 生命并加 20% 攻击，每次刷新只触发一次。 */
  feast: { hpRatio: .4, healRatio: .35, damageMultiplier: 1.2 },
  /** 蓝瘦香菇：生命降到一半时哭出来，5 米内玩家移动减速 4 秒，每次刷新只触发一次。 */
  wail: { hpRatio: .5, radius: 5, slowMs: 4000 },
  /** 退退退：生命降到 35% 时掉头返家，返家移速 +50%，到家休息后解除。 */
  flee: { hpRatio: .35, speedMultiplier: 1.5 },
  /** 杠精：近战打它会被反弹 30% 伤害，单次不超过攻击者最大生命的 5%。 */
  thorns: { rate: .3,
    /** 抬杠反击：挨了近战隔半秒回一句，2.5 秒内最多一次。 */
    riposte: { delayMs: 500, cooldownMs: 2500, multiplier: 1.3 } },
  /** 躺平：生命降到一半时原地躺平 3 秒，期间不还手、不移动，受到的伤害提高 30%。 */
  slack: { hpRatio: .5, durationMs: 3000, damageTakenMultiplier: 1.3,
    /** 诈尸：躺平结束起身的第一击翻倍。 */
    reviveAttack: { damageScale: 2 } satisfies MemeAttackStyle },
  /** 老六：蹲草，索敌距离只有 4 米，首次出手造成 2.5 倍伤害。 */
  ambush: { aggroRadius: 4, firstHitMultiplier: 2.5,
    /** 之后每第三次出手再摸到你身后，造成 1.6 倍伤害。 */
    repeatEvery: 3, repeatMultiplier: 1.6 },
  /** 奥利给：开打时给自己打气，普攻 +25%，每次刷新只触发一次。 */
  cheer: { damageMultiplier: 1.25 },
  /** 键盘侠：隔空打字，近战距离外多 4 米射程，但伤害只有 85%。 */
  ranged: { reach: 4, damageMultiplier: .85 },
  /** 复读机：死亡时复制 2 个分身，生命 45%、普攻 60%，分身不会再分裂，也不会复活。 */
  split: { count: 2, hpRatio: .45, damageRatio: .6, radius: 1.6 },
  /** 芭比Q：死亡时爆炸，4 米内玩家受到它最大生命 12% 的伤害。 */
  explode: { radius: 4, damageRatio: .12 },
  /** 卷王：每命中一次出手间隔 -8%，最多 -40%，脱战回家后恢复。 */
  grind: { perHit: .08, maxReduction: .4 },
  /** 电子木鱼：每第 4 次受击敲一下，回复 4% 生命。 */
  bounce: { everyHits: 4, healRatio: .04 },
  /** 显眼包：满血时普攻 +20%，一旦掉血就蔫了。 */
  boast: { damageMultiplier: 1.2 },
  /** 喷嚏精：每第 5 次出手打偏，这一下不造成伤害。 */
  sneeze: { everyStrikes: 5 },
  /** 尊嘟假嘟：每第 3 次受击只吃一半伤害。 */
  dodge: { everyHits: 3, damageMultiplier: .5 },
  /** 打卡机：交战中每 6 秒打卡回 3% 生命。 */
  kpi: { everyMs: 6000, healRatio: .03 },
  /** 栓Q：追击时移速 +30%，甩不掉。 */
  sticky: { speedMultiplier: 1.3 },
  /** 绝绝子：生命降到 20% 时 1.5 秒内不吃伤害，每次刷新只触发一次。 */
  laststand: { hpRatio: .2, durationMs: 1500 },
  /** 摸鱼佬：交战中每打 4 秒就摸鱼 1.5 秒，期间不还手，受到的伤害 ×1.25。 */
  lazy: { everyMs: 4000, slackMs: 1500, damageTakenMultiplier: 1.25 },
  /** 早八：挨第一下就被打醒，下一击提前到点。 */
  sleepy: {},
  /** 手滑：每第 4 次出手抡到自己身上，损失 5% 最大生命（至少 1 点）。 */
  clumsy: { everyStrikes: 4, selfDamageRatio: .05 },
  /** 熬夜：生命降到 30% 时越熬越精神，出手间隔 ×0.6、移速 ×1.2。 */
  nightowl: { hpRatio: .3, intervalScale: .6, speedMultiplier: 1.2 },
  /** 雪王：出手自带减速，见 MEME_MONSTER_ATTACKS.frosty。 */
  frosty: {},
  /** 网抑云：普攻按当前生命比例打折，满血全额，残血只剩 60%。 */
  emo: { minDamageRatio: .6 },
} as const;
export const RARE_ELITE_SPAWNS: readonly RareMonsterSpawn[] = [
  { id: 'nw_bull', name: '松影蛮牛王', zone: '西北林间', quadrant: 'nw', kind: 'bull', level: 20 },
  { id: 'ne_ghost', name: '遗迹幽魂领主', zone: '东北遗迹', quadrant: 'ne', kind: 'ghost', level: 20 },
  { id: 'sw_skull', name: '草甸骷髅头目', zone: '西南草甸', quadrant: 'sw', kind: 'skullGhost', level: 20 },
  { id: 'se_demon', name: '裂隙恶魔督军', zone: '东南裂隙', quadrant: 'se', kind: 'demon', level: 20 },
];
export const MONSTER_RARE_SPAWNS: readonly RareMonsterSpawn[] = [
  ...RARE_ELITE_SPAWNS,
  ...MEME_MONSTER_SPAWNS,
];
export const MONSTER_RARE_RESPAWN_MIN_MS = 15 * 60_000;
export const MONSTER_RARE_RESPAWN_MAX_MS = 25 * 60_000;
export const MONSTER_RARE_GOLD_MULTIPLIER = 2;
/** 梗怪的冷却短于稀有精英：倒地后很快换一只回来，方便反复遇到不同的梗。 */
export const MEME_MONSTER_RESPAWN_MIN_MS = 4 * 60_000;
export const MEME_MONSTER_RESPAWN_MAX_MS = 7 * 60_000;

/**
 * 裂隙涌动：每 30 分钟在西南裂隙石阵出现 5 分钟，全部是 26–30 级恶魔。
 * 只有启动入口调用 `World.scheduleRiftSurge` 后才会触发，测试与单世界对局不受影响。
 */
export const RIFT_SURGE = {
  name: '裂隙涌动',
  site: '裂隙石阵',
  intervalMs: 30 * 60_000,
  warnMs: 60_000,
  durationMs: 5 * 60_000,
  count: 6,
  minLevel: 26,
  maxLevel: 30,
  radius: 16,
  goldMultiplier: 2,
  xpMultiplier: 1.5,
} as const;
/** 固定钟点：按 30 分钟整点算下一次涌动。 */
export function nextRiftSurgeAt(now: number): number {
  const interval = RIFT_SURGE.intervalMs;
  return Math.floor(now / interval) * interval + interval;
}
/**
 * 挂机猎手：玩家长时间没有任何操作时，在附近刷出一只主动索敌的怪物。
 * 只在启动入口调用 `World.scheduleAfkHunter` 后启用，单测和单世界对局不受影响。
 */
export const AFK_HUNTER = {
  name: '裂影猎手',
  /** 连续没有操作的时长。 */
  idleMs: 5 * 60_000,
  /** 刷出点与玩家的距离范围，必须小于索敌半径。 */
  minRadius: 7,
  maxRadius: 11,
  aggroRadius: 16,
  /** 比玩家慢，醒来还来得及跑掉。 */
  speed: 4.2,
  /** 同一名玩家两次刷出之间的冷却。 */
  cooldownMs: 10 * 60_000,
  /** 同时存在的猎手上限。 */
  maxActive: 6,
  /** 没人击败也会在这么久后消散。 */
  durationMs: 2 * 60_000,
  hpMultiplier: 1.5,
  damageMultiplier: 1.1,
  goldMultiplier: 2,
  xpMultiplier: 1.5,
} as const;

export const MONSTER_CONTRIBUTION_WINDOW_MS = 60_000;
export const MONSTER_QUEST_CREDIT_RATIO = 0.2;
export const ANCIENT_DRAGON = {
  name: '远古巨龙', level: 20, lastLevel: 30,
  /** 固定钟点刷新：每天 0、4、8、12、16、20 点整各一只，到点移除旧龙。 */
  spawnIntervalMs: 4 * 60 * 60_000,
  /** 刷新前这么久在全图预告一次，避免打断进行中的战斗。 */
  warnMs: 5 * 60_000,
  /** 世界难度取在线玩家等级前几名的平均。 */
  worldDifficultyPlayers: 5,
  attackIntervalMs: 1_600,
  combatRadius: 1.8, aggroRadius: 18, skillIntervalMs: 10_000,
  /** 狂暴只提高伤害，持续交战时不回血。 */
  enrageMs: 6 * 60_000, enrageMultiplier: 2,
  /** 仇恨范围内连续这么久没有有效目标，才回满血并清空本场贡献。 */
  resetMs: 30_000,
  breath: { warningMs: 1_200, range: 14, halfAngle: Math.PI / 6 },
  slam: { warningMs: 1_500, radius: 4 },
  reward: {
    contributionRatio: 0.01, xp: 250, goldMin: 100, goldMax: 160, sigils: 6,
    embers: 1, privateDropMs: 120_000,
    /** 达标者每人一份的锻造材料，缓解精铁矿等材料的瓶颈。 */
    materials: [{ item: 'refined_iron', count: 2 }, { item: 'rift_crystal', count: 3 }, { item: 'guard_bone', count: 3 }],
  },
} as const;

export function isMonsterKind(value: unknown): value is MonsterKind {
  return typeof value === 'string' && MONSTER_KINDS.some((kind) => kind === value);
}

export function monsterMaxHp(kind: RegularMonsterKind, level: number): number {
  return Math.max(1, Math.round((54 + 13 * level) * MONSTERS[kind].hpMultiplier));
}

export function monsterDamage(kind: RegularMonsterKind, level: number): number {
  return Math.max(1, Math.round((7.8 + 1.1 * level) * MONSTERS[kind].damageMultiplier));
}

export function monsterXp(level: number): number {
  const lv = Math.min(30, Math.floor(level));
  return lv <= 5 ? 3 : lv <= 7 ? 4 : lv <= 9 ? 5 : lv - 4;
}

export const XP_SCALE = 1000;

/** 贡献、等级差和组队加成全部算完再取千分之一，避免多人蹭伤害每次保底 1 点。 */
export function monsterXpMilli(level: number, elite: boolean, playerLevel: number,
  contribution = 1, partyBonus = 0): number {
  const base = monsterXp(Math.min(level, playerLevel + 2));
  const gap = playerLevel - level;
  const scale = gap >= 7 ? 100 : gap >= 4 ? 500 : XP_SCALE;
  return Math.round(base * scale * (elite ? 1.5 : 1) * (playerLevel <= 4 ? 2 : 1)
    * Math.max(0, Math.min(1, contribution)) * (1 + partyBonus));
}

export type BossSkill = 'breath' | 'slam';
export interface BossCast {
  skill: BossSkill;
  x: number;
  z: number;
  yaw: number;
  resolvesAt: number;
}

export type BossStatus = { level: number; defeats: number } & (
  /** enrageAt 是本场首次交战时确定的狂暴时刻，未开战时省略。 */
  | { phase: 'alive'; enrageAt?: number }
  | { phase: 'settling' }
  | { phase: 'cooldown'; nextSpawnAt: number }
);

/** 世界难度：在线玩家等级前几名的平均，夹到巨龙的等级区间；没有玩家时取最低等级。 */
export function dragonLevelFor(levels: readonly number[]): number {
  const ranked = levels.filter((level) => Number.isFinite(level)).sort((a, b) => b - a)
    .slice(0, ANCIENT_DRAGON.worldDifficultyPlayers);
  if (!ranked.length) return ANCIENT_DRAGON.level;
  const average = ranked.reduce((sum, level) => sum + level, 0) / ranked.length;
  return Math.max(ANCIENT_DRAGON.level, Math.min(ANCIENT_DRAGON.lastLevel, Math.round(average)));
}

/** 固定钟点刷新：返回不早于 now 的下一个刷新整点（服务器本地时区的 0/4/8/12/16/20 点）。 */
export function nextDragonSpawnAt(now: number): number {
  const hours = ANCIENT_DRAGON.spawnIntervalMs / 3_600_000;
  const at = new Date(now);
  at.setHours(Math.floor(at.getHours() / hours) * hours + hours, 0, 0, 0);
  return at.getTime();
}

/** 当前窗口的起点：最近一个已经过去的刷新整点。 */
export function dragonWindowStart(now: number): number {
  const hours = ANCIENT_DRAGON.spawnIntervalMs / 3_600_000;
  const at = new Date(now);
  at.setHours(Math.floor(at.getHours() / hours) * hours, 0, 0, 0);
  return at.getTime();
}

/** 每场只抽一件装备。这里的百分比是品质概率，独立于个人的贡献抽奖权重。 */
export function dragonLegendaryPercent(level: number): number {
  if (level >= ANCIENT_DRAGON.lastLevel) return 100;
  return level >= 25 ? 10 + (level - 25) * 5 : 0;
}

/**
 * 20–30 级各档的生命与伤害，按 4–5 名该等级标准装备玩家可在狂暴前击杀校准。
 * 25 级和 30 级对应玩家换装的档位，所以生命在这两级上一个台阶。
 */
export const DRAGON_LEVEL_STATS = [
  { maxHp: 78_000, damage: 40, breath: 55, slam: 60 },
  { maxHp: 79_000, damage: 41, breath: 56, slam: 61 },
  { maxHp: 80_000, damage: 42, breath: 57, slam: 62 },
  { maxHp: 81_000, damage: 43, breath: 58, slam: 63 },
  { maxHp: 82_000, damage: 44, breath: 59, slam: 64 },
  { maxHp: 96_000, damage: 45, breath: 60, slam: 65 },
  { maxHp: 97_000, damage: 46, breath: 61, slam: 66 },
  { maxHp: 98_000, damage: 47, breath: 62, slam: 67 },
  { maxHp: 99_000, damage: 48, breath: 63, slam: 68 },
  { maxHp: 100_000, damage: 49, breath: 64, slam: 69 },
  { maxHp: 110_000, damage: 50, breath: 65, slam: 70 },
] as const;

export function dragonStats(level: number) {
  const step = Math.round(level) - ANCIENT_DRAGON.level;
  const index = Math.max(0, Math.min(DRAGON_LEVEL_STATS.length - 1, step));
  const { maxHp, damage, breath, slam } = DRAGON_LEVEL_STATS[index]!;
  return {
    maxHp, damage, breath, slam,
    xp: ANCIENT_DRAGON.reward.xp + index * 20,
    goldMin: ANCIENT_DRAGON.reward.goldMin + step * 10,
    goldMax: ANCIENT_DRAGON.reward.goldMax + step * 10,
  };
}

/** 日常活动使用独立配置，追击速度和战斗规则保持独立。 */
export const MONSTER_AMBIENT: Record<RegularMonsterKind, { mode: 'wander' | 'patrol'; radius: number; speed: number; pause: readonly [number, number] }> = {
  wolf: { mode: 'wander', radius: 6, speed: .65, pause: [2000, 5000] },
  slime: { mode: 'wander', radius: 3, speed: .6, pause: [3000, 6000] },
  mushroom: { mode: 'wander', radius: 3, speed: .6, pause: [4000, 7000] },
  bull: { mode: 'wander', radius: 4, speed: .6, pause: [4000, 8000] },
  ghost: { mode: 'wander', radius: 6, speed: .65, pause: [2000, 4000] },
  skullGhost: { mode: 'patrol', radius: 6, speed: .65, pause: [1000, 3000] },
  demon: { mode: 'patrol', radius: 5, speed: .6, pause: [2000, 4000] },
};
/**
 * 普通怪按物种轮换的出手方式：每只怪出手一次就轮到下一段，循环使用。
 * 同一物种的各段共用射程（停步距离按最长的一段算），一轮的伤害除以用时与原来的单段普攻接近；
 * 蓄力重击看得见前摇，连击和减速只改变节奏，不额外增加总伤害。
 */
export const MONSTER_ATTACKS: Readonly<Record<RegularMonsterKind, readonly MonsterAttackStyle[]>> = {
  /** 灰脊狼：撕咬一口，接着两口快咬，再扑出去重咬。 */
  wolf: [
    { intervalMs: 1500, damageScale: 1 },
    { intervalMs: 1200, hits: 2, gapMs: 450, damageScale: .4 },
    { intervalMs: 1900, windupMs: 450, damageScale: 1.27, heavy: true, lunge: 2.5 },
  ],
  /** 沼泽软泥：拍一下，再从 3.5 米外甩一记黏糊，黏住脚下一小会儿。 */
  slime: [
    { intervalMs: 1500, damageScale: 1 },
    { intervalMs: 1600, damageScale: 1.07, slowMs: 1200, reach: 3.5 },
  ],
  /** 孢子菇怪：隔着 2.5 米喷孢子，两口快喷之后是一团蓄力孢子云，溅到身边所有人。 */
  mushroom: [
    { intervalMs: 1300, hits: 2, gapMs: 400, damageScale: .45, reach: 2.5 },
    { intervalMs: 1700, windupMs: 400, damageScale: .95, reach: 2.5, slowMs: 1800, aoe: 2.6, aoeAt: 'target' },
  ],
  /** 荒原蛮牛：低头冲锋撞过来，再甩头补一下。 */
  bull: [
    { intervalMs: 1900, windupMs: 500, damageScale: 1.4, heavy: true, lunge: 3 },
    { intervalMs: 1100, damageScale: .6 },
  ],
  /** 游荡幽魂：抓挠一下，再哀嚎着吸一口生命。 */
  ghost: [
    { intervalMs: 1350, damageScale: .9 },
    { intervalMs: 1900, windupMs: 650, damageScale: 1.27, lifesteal: .35, heavy: true },
  ],
  /** 骷髅幽魂：三连爪抓一串，再举起骨刀横扫一圈。 */
  skullGhost: [
    { intervalMs: 1600, hits: 3, gapMs: 400, damageScale: .32 },
    { intervalMs: 1800, windupMs: 450, damageScale: 1.31, heavy: true, aoe: 2.2 },
  ],
  /** 裂隙恶魔：两段裂隙连击，接着蓄力裂地，碎石砸到身边所有人。 */
  demon: [
    { intervalMs: 1300, hits: 2, gapMs: 450, damageScale: .42 },
    { intervalMs: 2100, windupMs: 600, damageScale: 1.43, heavy: true, aoe: 2.6 },
  ],
};
export const AMBIENT_PATH_BUDGET = 2;
export const AMBIENT_PATH_EXPANSIONS = 500;
export const AMBIENT_PATH_TIMEOUT = 15_000;
export const AMBIENT_CANDIDATES = 6;
