import { describe, expect, it } from 'vitest';
import {
  defaultAppearance, emptyMap, generateMap, MEME_MONSTER_ATTACKS, MEME_MONSTER_RESPAWN_MAX_MS, MEME_MONSTER_RESPAWN_MIN_MS,
  MEME_MONSTER_SLOTS, MEME_MONSTER_SPAWNS, MEME_MONSTER_TUNING, MONSTER_CORPSE_MS, MONSTER_COUNT, MONSTER_STOP_DISTANCE,
  monsterDamage, monsterMaxHp, readQuestState, TICK_MS, thornsDamage, totalXpForLevel,
} from '@mmo/shared';
import type { ServerMsg } from '@mmo/shared';
import type { Monster, Player } from '../src/entity';
import { World } from '../src/world';

const bridge = { x: 176, z: 125, w: 8, d: 6 };
const map = { ...emptyMap(256), bridges: [bridge, bridge] };
const spawnOf = (id: string) => MEME_MONSTER_SPAWNS.find(entry => entry.id === id)!;

/** 一只梗怪和一名站在 3 米外的 10 级玩家；世界不推进 tick，伤害直接调用结算入口。 */
function setup(id: string, gap = 3) {
  const world = new World(map, () => 0.5);
  const spawn = spawnOf(id);
  const monsterId = world.spawnMonster(100.5, 100.5, spawn.kind, spawn.level, null, true, false, { rare: true, rareId: id });
  const monster = world['monstersById'].get(monsterId)!;
  const messages: ServerMsg[] = [];
  const playerId = world.join('梗怪验收', { send: msg => messages.push(msg) }, 0, { x: 100.5 + gap, z: 100.5 },
    undefined, {}, null, { characterId: 1, classId: 'adventurer', xp: totalXpForLevel(10), faction: 'stonewatch',
      appearance: defaultAppearance('male'), quests: readQuestState(undefined, 10) });
  const player = world['players'].get(playerId)!;
  return { world, monster, player, messages };
}

const damage = (world: World, attacker: Player, target: Monster, amount: number, now: number,
  kind: 'melee' | 'ranged' = 'melee') => world['dealDamage'](attacker, target, amount, now, undefined, {}, kind);
const clones = (world: World) => [...world['monstersById'].values()].filter(m => m.clone);
/** 本人挨的每一下伤害，按到达顺序排列。 */
const incoming = (messages: ServerMsg[], id: number) =>
  messages.flatMap(m => (m.t === 'hit' && m.to === id ? [m.damage] : []));
const notices = (messages: ServerMsg[]) => messages.flatMap(m => (m.t === 'systemNotice' ? [m.text] : []));
/** 推进 tick 直到本人累计挨打次数达到 count；打不到就返回 -1。 */
function untilHits(world: World, player: Player, messages: ServerMsg[], from: number, count: number, ticks = 200) {
  let now = from;
  for (let i = 0; i < ticks; i++) {
    world.tick(now += TICK_MS);
    if (incoming(messages, player.id).length >= count) return now;
  }
  return -1;
}

describe('网络梗怪物', () => {
  it('名册沿用稀有精英的驻点、奖励和等级，名字与机制按梗单独设置', () => {
    for (const spawn of MEME_MONSTER_SPAWNS) {
      const { monster } = setup(spawn.id);
      expect(monster).toMatchObject({ rare: true, elite: true, meme: spawn.meme, level: spawn.level });
      expect(monster.name).toBe(`梗怪·${spawn.name}`);
      expect(monster.memeTaunt).toBe(spawn.taunt);
    }
  });

  it('加班牛马生命降到四成后破防，普攻只提高一次', () => {
    const { world, monster, player, messages } = setup('meme_overtime');
    const base = monster.attackDamage;
    damage(world, player, monster, Math.round(monster.maxHp * .5), 1000);
    expect(monster.enraged).toBeUndefined();
    damage(world, player, monster, Math.round(monster.maxHp * .15), 1100);
    expect(monster.enraged).toBe(true);
    expect(monster.attackDamage).toBe(Math.round(base * MEME_MONSTER_TUNING.enrage.damageMultiplier));
    damage(world, player, monster, 1, 1200);
    expect(monster.attackDamage).toBe(Math.round(base * MEME_MONSTER_TUNING.enrage.damageMultiplier));
    expect(messages.some(m => m.t === 'systemNotice' && m.text.includes('破防'))).toBe(true);
  });

  it('退退退血量见底后掉头返家，逃跑期间挨打也不回头', () => {
    const { world, monster, player, messages } = setup('meme_retreat');
    damage(world, player, monster, Math.round(monster.maxHp * .5), 1000);
    expect(monster.fleeing).toBeUndefined();
    damage(world, player, monster, Math.round(monster.maxHp * .2), 1100);
    expect(monster.fleeing).toBe(true);
    expect(monster.ai).toBe('return');
    expect(monster.targetId).toBe(0);
    damage(world, player, monster, 5, 1200);
    expect(monster.ai).toBe('return');
    expect(monster.targetId).toBe(0);
    expect(messages.some(m => m.t === 'systemNotice' && m.text.includes('掉头就跑'))).toBe(true);
  });

  it('杠精只反弹近战伤害，按攻击者生命上限封顶', () => {
    const { world, monster, player, messages } = setup('meme_contrarian');
    player.hp = player.maxHp;
    const raw = 40;
    damage(world, player, monster, raw, 1000);
    const reflected = thornsDamage(raw, MEME_MONSTER_TUNING.thorns.rate, player.maxHp, false, false);
    expect(reflected).toBeGreaterThan(0);
    expect(player.hp).toBe(player.maxHp - reflected);
    expect(messages.some(m => m.t === 'hit' && m.from === monster.id && m.to === player.id && m.skillFx?.thorns)).toBe(true);
    const before = player.hp;
    damage(world, player, monster, raw, 1100, 'ranged');
    expect(player.hp).toBe(before);
  });

  it('复读机死亡后分裂出两个分身，分身不再分裂，尸体消失后移除', () => {
    const { world, monster, player } = setup('meme_repeater');
    damage(world, player, monster, monster.hp, 1000);
    expect(monster.dead).toBe(true);
    const split = clones(world);
    expect(split).toHaveLength(MEME_MONSTER_TUNING.split.count);
    for (const clone of split) {
      expect(clone.name).toBe(`${monster.name}·分身`);
      expect(clone.meme).toBeUndefined();
      expect(clone.rare).toBeUndefined();
      expect(clone.elite).toBeUndefined();
      expect(clone.habitat).toBeNull();
      expect(clone.maxHp).toBe(Math.round(monsterMaxHp(spawnOf('meme_repeater').kind, monster.level) * MEME_MONSTER_TUNING.split.hpRatio));
    }
    const clone = split[0]!;
    damage(world, player, clone, clone.hp, 1100);
    expect(clones(world)).toHaveLength(MEME_MONSTER_TUNING.split.count);
    let now = 1100;
    while (now < 1100 + MONSTER_CORPSE_MS + TICK_MS * 2) world.tick(now += TICK_MS);
    expect(world['monstersById'].has(clone.id)).toBe(false);
  });

  it('芭比Q死亡时炸伤四米内的玩家，远处的人不受影响', () => {
    const { world, monster, player, messages } = setup('meme_bbq');
    const farMessages: ServerMsg[] = [];
    const farId = world.join('远处', { send: msg => farMessages.push(msg) }, 0, { x: 112.5, z: 100.5 },
      undefined, {}, null, { characterId: 2, classId: 'adventurer', xp: totalXpForLevel(10), faction: 'stonewatch',
        appearance: defaultAppearance('male'), quests: readQuestState(undefined, 10) });
    const far = world['players'].get(farId)!;
    player.maxHp = player.hp = 10_000;
    far.maxHp = far.hp = 10_000;
    damage(world, player, monster, monster.hp, 1000);
    expect(monster.dead).toBe(true);
    expect(player.hp).toBeLessThan(10_000);
    expect(far.hp).toBe(10_000);
    expect(messages.some(m => m.t === 'hit' && m.from === monster.id && m.to === player.id && m.damage > 0)).toBe(true);
    // 附近玩家能看到别人的受伤通知，这里只关心远处的人自己有没有挨炸。
    expect(farMessages.some(m => m.t === 'hit' && m.to === far.id)).toBe(false);
  });

  it('梗怪第一次锁住玩家时喊一次台词', () => {
    const { world, monster, player, messages } = setup('meme_bbq');
    player.maxHp = player.hp = 10_000;
    let now = 1000;
    for (let i = 0; i < 30; i++) world.tick(now += TICK_MS);
    expect(monster.memeTaunted).toBe(true);
    expect(messages.filter(m => m.t === 'systemNotice' && m.text === spawnOf('meme_bbq').taunt)).toHaveLength(1);
  });

  it('真香生命降到四成时干饭回血并提高普攻', () => {
    const { world, monster, player, messages } = setup('meme_zhenxiang');
    const base = monster.attackDamage;
    damage(world, player, monster, Math.round(monster.maxHp * .65), 1000);
    expect(monster.feasted).toBe(true);
    // 干饭按当前生命加上回复量结算，伤害取整后可能和“正好七成”差 1 点。
    const afterDamage = monster.maxHp - Math.round(monster.maxHp * .65);
    expect(monster.hp).toBe(Math.min(monster.maxHp, afterDamage + Math.round(monster.maxHp * MEME_MONSTER_TUNING.feast.healRatio)));
    expect(monster.attackDamage).toBe(Math.round(base * MEME_MONSTER_TUNING.feast.damageMultiplier));
    expect(messages.some(m => m.t === 'heal' && m.id === monster.id && m.amount > 0)).toBe(true);
    damage(world, player, monster, 1, 1100);
    expect(monster.attackDamage).toBe(Math.round(base * MEME_MONSTER_TUNING.feast.damageMultiplier));
  });

  it('蓝瘦香菇生命降到一半时哭出来，附近的玩家被减速', () => {
    const { world, monster, player, messages } = setup('meme_lanhou');
    damage(world, player, monster, Math.round(monster.maxHp * .55), 1000);
    expect(monster.wailed).toBe(true);
    expect(player.frostUntil).toBeGreaterThan(1000);
    expect(messages.some(m => m.t === 'systemNotice' && m.text.includes('难受想哭'))).toBe(true);
    const until = player.frostUntil;
    damage(world, player, monster, 1, 1100);
    expect(player.frostUntil).toBe(until);
  });

  it('键盘侠在近战距离外多出四米射程，伤害按机制打折', () => {
    const { monster } = setup('meme_keyboard');
    const tuning = MEME_MONSTER_TUNING.ranged;
    expect(monster.reach).toBe(tuning.reach);
    expect(monster.stopDistance).toBe(MONSTER_STOP_DISTANCE + monster.combatRadius + tuning.reach);
    const raw = Math.round(monsterDamage(spawnOf('meme_keyboard').kind, monster.level) * 1.25);
    expect(monster.attackDamage).toBe(Math.round(raw * tuning.damageMultiplier));
  });

  it('躺平生命降到一半时原地摆烂，期间不还手但挨打更疼', () => {
    const { world, monster, player, messages } = setup('meme_lying');
    player.maxHp = player.hp = 10_000;
    damage(world, player, monster, Math.round(monster.maxHp * .55), 1000);
    expect(monster.slackUntil).toBe(1000 + MEME_MONSTER_TUNING.slack.durationMs);
    const hp = player.hp;
    let now = 1000;
    for (let i = 0; i < 20; i++) world.tick(now += TICK_MS);
    expect(player.hp).toBe(hp);
    const before = monster.hp;
    damage(world, player, monster, 100, now);
    expect(before - monster.hp).toBe(Math.round(100 * MEME_MONSTER_TUNING.slack.damageTakenMultiplier));
    expect(messages.some(m => m.t === 'systemNotice' && m.text.includes('躺平'))).toBe(true);
  });

  it('老六蹲草时只索敌四米内的玩家，首次出手打出背刺', () => {
    const { world, monster, player } = setup('meme_laoliu');
    expect(monster.aggroRadius).toBe(MEME_MONSTER_TUNING.ambush.aggroRadius);
    expect(monster.ambushReady).toBe(true);
    player.maxHp = player.hp = 100_000;
    let now = 1000;
    for (let i = 0; i < 40 && player.hp === 100_000; i++) world.tick(now += TICK_MS);
    expect(monster.ambushReady).toBe(false);
    expect(player.hp).toBe(100_000 - Math.round(monster.attackDamage * MEME_MONSTER_TUNING.ambush.firstHitMultiplier));
    const after = player.hp;
    // 攻击间隔 1.5 秒，tick 是 50 毫秒；等到下一击落下就停，确保只结算一次普通攻击。
    let ticks = 0;
    while (player.hp === after && ticks++ < 40) world.tick(now += TICK_MS);
    expect(after - player.hp).toBe(monster.attackDamage);
  });

  it('呵呵从不主动挑事，只有挨打才还手', () => {
    const { world, monster, player } = setup('meme_hehe');
    let now = 1000;
    for (let i = 0; i < 40; i++) world.tick(now += TICK_MS);
    expect(monster.targetId).toBe(0);
    expect(monster.ai).toBe('idle');
    damage(world, player, monster, 10, now);
    expect(monster.ai).toBe('chase');
    expect(monster.targetId).toBe(player.id);
  });

  it('奥利给开打时给自己打气，普攻只提高一次', () => {
    const { world, monster, player } = setup('meme_olige');
    const base = monster.attackDamage;
    player.maxHp = player.hp = 100_000;
    let now = 1000;
    for (let i = 0; i < 40 && !monster.cheered; i++) world.tick(now += TICK_MS);
    expect(monster.cheered).toBe(true);
    expect(monster.attackDamage).toBe(Math.round(base * MEME_MONSTER_TUNING.cheer.damageMultiplier));
  });

  it('呵呵冷笑先站着蓄力，前摇走完才落一刀，伤害翻到 1.5 倍', () => {
    const { world, monster, player, messages } = setup('meme_hehe', 1.5);
    player.maxHp = player.hp = 100_000;
    const style = MEME_MONSTER_ATTACKS.snub;
    // 呵呵从不主动挑事，先推它一把让它出手。
    damage(world, player, monster, 10, 1000);
    let now = 1000;
    for (let i = 0; i < 10; i++) world.tick(now += TICK_MS);
    expect(incoming(messages, player.id)).toHaveLength(0);
    expect(untilHits(world, player, messages, now, 1)).toBeGreaterThanOrEqual(1000 + (style.windupMs ?? 0));
    expect(incoming(messages, player.id)).toEqual([Math.max(1, Math.round(monster.attackDamage * (style.damageScale ?? 1)))]);
  });

  it('奥利给蓄力干就完了，一刀就是 1.9 倍', () => {
    const { world, monster, player, messages } = setup('meme_olige', 1.5);
    player.maxHp = player.hp = 100_000;
    const style = MEME_MONSTER_ATTACKS.cheer;
    let now = 1000;
    for (let i = 0; i < 8; i++) world.tick(now += TICK_MS);
    expect(incoming(messages, player.id)).toHaveLength(0);
    expect(untilHits(world, player, messages, now, 1)).toBeGreaterThanOrEqual(1000 + (style.windupMs ?? 0));
    expect(incoming(messages, player.id)).toEqual([Math.max(1, Math.round(monster.attackDamage * (style.damageScale ?? 1)))]);
  });

  it('键盘侠一出手就刷屏三连，每段都只是零头伤害', () => {
    const { world, monster, player, messages } = setup('meme_keyboard', 6);
    player.maxHp = player.hp = 100_000;
    const style = MEME_MONSTER_ATTACKS.ranged;
    expect(untilHits(world, player, messages, 1000, style.hits ?? 1)).toBeGreaterThan(0);
    const each = Math.max(1, Math.round(monster.attackDamage * (style.damageScale ?? 1)));
    expect(incoming(messages, player.id)).toEqual(Array.from({ length: style.hits ?? 1 }, () => each));
  });

  it('复读机一句话说两遍，一次出手结算两段', () => {
    const { world, monster, player, messages } = setup('meme_repeater', 1.5);
    player.maxHp = player.hp = 100_000;
    const style = MEME_MONSTER_ATTACKS.split;
    expect(untilHits(world, player, messages, 1000, style.hits ?? 1)).toBeGreaterThan(0);
    const each = Math.max(1, Math.round(monster.attackDamage * (style.damageScale ?? 1)));
    expect(incoming(messages, player.id)).toEqual(Array.from({ length: style.hits ?? 1 }, () => each));
  });

  it('芭比Q先起手再噼里啪啦烤三下', () => {
    const { world, monster, player, messages } = setup('meme_bbq', 1.5);
    player.maxHp = player.hp = 100_000;
    const style = MEME_MONSTER_ATTACKS.explode;
    expect(untilHits(world, player, messages, 1000, style.hits ?? 1)).toBeGreaterThanOrEqual(1000 + (style.windupMs ?? 0));
    const each = Math.max(1, Math.round(monster.attackDamage * (style.damageScale ?? 1)));
    expect(incoming(messages, player.id)).toEqual(Array.from({ length: style.hits ?? 1 }, () => each));
  });

  it('真香吧唧两口，每口都咬回半口血', () => {
    const { world, monster, player, messages } = setup('meme_zhenxiang', 1.5);
    player.maxHp = player.hp = 100_000;
    const style = MEME_MONSTER_ATTACKS.feast;
    damage(world, player, monster, 100, 1000);
    const before = monster.hp;
    expect(untilHits(world, player, messages, 1000, style.hits ?? 1)).toBeGreaterThan(0);
    const each = Math.max(1, Math.round(monster.attackDamage * (style.damageScale ?? 1)));
    expect(incoming(messages, player.id)).toEqual(Array.from({ length: style.hits ?? 1 }, () => each));
    expect(monster.hp).toBe(before + Math.round(each * (style.lifesteal ?? 0)) * (style.hits ?? 1));
    expect(messages.some(m => m.t === 'heal' && m.id === monster.id)).toBe(true);
  });

  it('退退退打完就后退一步，不给近战黏上来', () => {
    const { world, monster, player, messages } = setup('meme_retreat', 1.5);
    player.maxHp = player.hp = 100_000;
    const style = MEME_MONSTER_ATTACKS.flee;
    expect(untilHits(world, player, messages, 1000, 1)).toBeGreaterThan(0);
    expect(Math.hypot(monster.x - player.x, monster.z - player.z)).toBeGreaterThanOrEqual(1.5 + (style.stepBack ?? 0) - .01);
  });

  it('加班牛马破防后改打连轴转三连', () => {
    const { world, monster, player, messages } = setup('meme_overtime', 1.5);
    player.maxHp = player.hp = 100_000;
    damage(world, player, monster, Math.round(monster.maxHp * .65), 1000);
    expect(monster.enraged).toBe(true);
    const style = MEME_MONSTER_TUNING.enrage.enragedAttack;
    expect(untilHits(world, player, messages, 1000, style.hits ?? 1)).toBeGreaterThan(0);
    const each = Math.max(1, Math.round(monster.attackDamage * (style.damageScale ?? 1)));
    expect(incoming(messages, player.id)).toEqual(Array.from({ length: style.hits ?? 1 }, () => each));
  });

  it('杠精挨了近战隔半秒抬杠回一句', () => {
    const { world, monster, player, messages } = setup('meme_contrarian', 1.5);
    player.maxHp = player.hp = 100_000;
    damage(world, player, monster, 20, 1000);
    expect(monster.riposteAt).toBe(1000 + MEME_MONSTER_TUNING.thorns.riposte.delayMs);
    // 抬杠不占普攻冷却，它自己照样会挥一刀；这里只盯那句抬杠要等半秒。
    const reflected = incoming(messages, player.id).length;
    let now = 1000;
    for (let i = 0; i < 60 && monster.riposteAt; i++) world.tick(now += TICK_MS);
    expect(now).toBeGreaterThanOrEqual(1500);
    expect(incoming(messages, player.id).length).toBeGreaterThan(reflected);
    expect(incoming(messages, player.id).at(-1)).toBe(Math.max(1, Math.round(monster.attackDamage * MEME_MONSTER_TUNING.thorns.riposte.multiplier)));
    expect(monster.riposteAt).toBe(0);
  });

  it('躺平起身那一击是诈尸，伤害翻倍', () => {
    const { world, monster, player, messages } = setup('meme_lying', 1.5);
    player.maxHp = player.hp = 100_000;
    damage(world, player, monster, Math.round(monster.maxHp * .55), 1000);
    const at = untilHits(world, player, messages, 1000, 1);
    expect(at).toBeGreaterThanOrEqual(monster.slackUntil!);
    expect(incoming(messages, player.id)).toEqual([Math.max(1, Math.round(monster.attackDamage * (MEME_MONSTER_TUNING.slack.reviveAttack.damageScale ?? 1)))]);
    expect(notices(messages).some(text => text.includes('摊牌'))).toBe(true);
  });

  it('老六每第三次出手再摸到你身后', () => {
    const { world, monster, player, messages } = setup('meme_laoliu', 1.5);
    player.maxHp = player.hp = 100_000;
    const tuning = MEME_MONSTER_TUNING.ambush;
    expect(untilHits(world, player, messages, 1000, 4)).toBeGreaterThan(0);
    const each = monster.attackDamage;
    expect(incoming(messages, player.id)).toEqual([
      Math.max(1, Math.round(each * tuning.firstHitMultiplier)), each, each, Math.max(1, Math.round(each * tuning.repeatMultiplier)),
    ]);
    expect(notices(messages).some(text => text.includes('身后'))).toBe(true);
  });

  it('梗怪刷新位每次入场随机抽一只，同象限不重复，重生按新名册重算数值', () => {
    const world = new World(map, () => 0.5);
    const ids = [0, 1, 2].map(() => world.spawnMonster(100.5, 100.5, 'ghost', 1, null, true, false,
      { rare: true, memeSlot: 'ne' }));
    const got = ids.map(id => world['monstersById'].get(id)!);
    const pool = MEME_MONSTER_SPAWNS.filter(entry => entry.quadrant === 'ne' && entry.kind === 'ghost');
    expect(new Set(got.map(m => m.memeId)).size).toBe(3);
    for (const m of got) {
      const entry = pool.find(e => e.id === m.memeId)!;
      expect(entry).toBeDefined();
      expect(m).toMatchObject({ name: `梗怪·${entry.name}`, meme: entry.meme, level: entry.level, rare: true, elite: true });
      expect(m.maxHp).toBe(Math.round(monsterMaxHp('ghost', entry.level) * 1.6));
    }
    // 重生：同一格按新抽到的名册重算等级、名字和生命。
    const m = got[0]!;
    m.hp = 1;
    m.level = 99;
    m.name = '旧名字';
    m.meme = undefined;
    world['dressMemeSlot'](m);
    const entry = pool.find(e => e.id === m.memeId)!;
    expect(m.level).toBe(entry.level);
    expect(m.name).toBe(`梗怪·${entry.name}`);
    expect(m.hp).toBe(m.maxHp);
  });

  it('不同地图种子的刷新位抽到不同的梗怪', () => {
    const draw = (seed: number) => {
      const w = new World({ ...map, seed }, () => 0.5);
      return [0, 1]
        .map(() => w.spawnMonster(100.5, 100.5, 'demon', 1, null, true, false, { rare: true, memeSlot: 'se' }))
        .map(id => w['monstersById'].get(id)!.memeId).join(',');
    };
    expect(new Set(Array.from({ length: 8 }, (_, i) => draw(i + 1))).size).toBeGreaterThan(1);
  });

  it('显眼包满血时普攻更高，挨一下就不吹了', () => {
    const { world, monster, player } = setup('meme_showoff');
    expect(monster.boasting).toBe(true);
    expect(monster.attackDamage).toBeGreaterThan(monster.baseDamage!);
    damage(world, player, monster, 10, 1000);
    expect(monster.boasting).toBe(false);
    expect(monster.attackDamage).toBe(monster.baseDamage);
  });

  it('电子木鱼每挨四下敲一次，回复少量生命', () => {
    const { world, monster, player, messages } = setup('meme_muyu');
    const heal = Math.round(monster.maxHp * MEME_MONSTER_TUNING.bounce.healRatio);
    for (let i = 0; i < 3; i++) damage(world, player, monster, 50, 1000 + i * 100);
    expect(monster.hp).toBe(monster.maxHp - 150);
    damage(world, player, monster, 50, 1400);
    expect(monster.taps).toBe(4);
    expect(monster.hp).toBe(Math.min(monster.maxHp, monster.maxHp - 200 + heal));
    expect(messages.some(m => m.t === 'heal' && m.id === monster.id)).toBe(true);
  });

  it('尊嘟假嘟每第三次受击只吃一半伤害', () => {
    const { world, monster, player } = setup('meme_dududu');
    const full = monster.hp;
    for (let i = 0; i < 3; i++) damage(world, player, monster, 100, 1000 + i * 100);
    expect(monster.dodges).toBe(3);
    expect(full - monster.hp).toBe(250);
  });

  it('绝绝子生命降到两成时硬气一秒半，期间不吃伤害', () => {
    const { world, monster, player, messages } = setup('meme_juejuezi');
    const tuning = MEME_MONSTER_TUNING.laststand;
    damage(world, player, monster, monster.hp - Math.round(monster.maxHp * .15), 1000);
    expect(monster.laststood).toBe(true);
    expect(monster.laststandUntil).toBe(1000 + tuning.durationMs);
    const hp = monster.hp;
    expect(damage(world, player, monster, 9999, 1100)).toBe(0);
    expect(monster.hp).toBe(hp);
    expect(notices(messages).some(text => text.includes('硬气'))).toBe(true);
    expect(damage(world, player, monster, 10, 1000 + tuning.durationMs + 1)).toBe(10);
  });

  it('卷王每命中一次出手加快，脱战后恢复', () => {
    const { world, monster, player, messages } = setup('meme_grind', 1.5);
    player.maxHp = player.hp = 100_000;
    expect(untilHits(world, player, messages, 1000, 1)).toBeGreaterThan(0);
    expect(monster.intervalScale).toBeCloseTo(1 - MEME_MONSTER_TUNING.grind.perHit, 5);
  });

  it('喷嚏精每第五次出手打偏', () => {
    const { world, monster, player, messages } = setup('meme_sneeze', 1.5);
    player.maxHp = player.hp = 100_000;
    const ai = world['ai'];
    for (let i = 0; i < 5; i++) ai['swing'](monster, player, 1000 + i * 2000);
    expect(monster.sneezes).toBe(5);
    expect(incoming(messages, player.id)).toHaveLength(4);
    expect(notices(messages).some(text => text.includes('打偏'))).toBe(true);
  });

  it('打卡机交战中每六秒打卡回血', () => {
    const { world, monster, player, messages } = setup('meme_clockin', 1.5);
    player.maxHp = player.hp = 100_000;
    damage(world, player, monster, Math.round(monster.maxHp * .5), 1000);
    const before = monster.hp;
    let now = 1000;
    for (let i = 0; i < 240; i++) world.tick(now += TICK_MS);
    expect(monster.kpiAt).toBeGreaterThan(0);
    expect(monster.hp).toBeGreaterThan(before);
    expect(messages.some(m => m.t === 'heal' && m.id === monster.id)).toBe(true);
  });

  it('栓Q追人时移速更快，甩不掉', () => {
    const step = (id: string) => {
      const { world, monster } = setup(id, 6);
      let now = 0;
      for (let i = 0; i < 200 && !(monster.ai === 'chase' && monster.path); i++) world.tick(now += TICK_MS);
      expect(monster.path).not.toBeNull();
      const x = monster.x, z = monster.z;
      world.tick(now += TICK_MS);
      return Math.hypot(monster.x - x, monster.z - z) / (monster.moveSpeed * TICK_MS / 1000);
    };
    expect(step('meme_shuanq')).toBeGreaterThan(1.15);
    expect(step('meme_olige')).toBeLessThan(1.15);
  });

  it('标准地图入场时就按刷新位抽好名册', () => {
    const world = new World(generateMap(20261127));
    expect(world.spawnMonsters(MONSTER_COUNT)).toBe(MONSTER_COUNT);
    const slots = world['monsters'].filter(m => m.memeSlot);
    expect(slots).toHaveLength(Object.values(MEME_MONSTER_SLOTS).flat().length);
    const seen = new Set<string>();
    for (const monster of slots) {
      const entry = spawnOf(monster.memeId!);
      expect(entry.quadrant).toBe(monster.memeSlot);
      expect(monster).toMatchObject({
        rare: true, elite: true, meme: entry.meme, level: entry.level, name: `梗怪·${entry.name}`,
      });
      expect(world['rareById'].get(monster.id)).toBe(entry);
      const key = `${monster.memeSlot}:${monster.memeId}`;
      expect(seen.has(key), `同象限重复抽到 ${key}`).toBe(false);
      seen.add(key);
    }
  });

  it('梗怪倒地后 6–10 分钟就换一只回来，比稀有精英快', () => {
    const world = new World(generateMap(20261127));
    world.spawnMonsters(MONSTER_COUNT);
    const slots = world['monsters'].filter(m => m.memeSlot);
    const elite = world['monsters'].find(m => m.rare && !m.memeSlot)!;
    const ai = world['ai'];
    for (const monster of [...slots, elite]) ai.onDeath(monster, 1000);
    for (const monster of slots) {
      expect(monster.respawnAt - 1000).toBeGreaterThanOrEqual(MEME_MONSTER_RESPAWN_MIN_MS);
      expect(monster.respawnAt - 1000).toBeLessThanOrEqual(MEME_MONSTER_RESPAWN_MAX_MS);
    }
    expect(elite.respawnAt - 1000).toBeGreaterThan(MEME_MONSTER_RESPAWN_MAX_MS);
  });

  /** 先摸一下建立仇恨，再直接进入交战，跳过等仇恨、等决策的时间。 */
  const engage = (world: World, monster: Monster, player: Player) => {
    damage(world, player, monster, 1, 0);
    monster.ai = 'chase';
    monster.targetId = player.id;
    monster.nextThinkAt = 0;
    monster.nextAttackAt = 0;
  };

  it('摸鱼佬打一会儿就摸会儿鱼，摸鱼期间站着挨打更疼', () => {
    const { world, monster, player, messages } = setup('meme_lazyman', 2);
    engage(world, monster, player);
    monster.lazyAt = TICK_MS;
    world.tick(TICK_MS);
    expect(monster.lazyUntil ?? 0).toBeGreaterThan(TICK_MS);
    expect(monster.burst).toBeUndefined();
    const hits = incoming(messages, player.id).length;
    for (let i = 1; i <= 5; i++) world.tick(TICK_MS * (1 + i));
    expect(incoming(messages, player.id)).toHaveLength(hits);
    expect(damage(world, player, monster, 100, TICK_MS * 2)).toBe(125);
  });

  it('早八蓄力更久、一下最痛，挨打就被吵醒', () => {
    const { world, monster, player } = setup('meme_zaoba', 2);
    expect(MEME_MONSTER_ATTACKS.sleepy).toMatchObject({ intervalMs: 2600, windupMs: 900, damageScale: 1.8, heavy: true });
    damage(world, player, monster, 5, 1000);
    expect(monster.woken).toBe(true);
    expect(monster.nextAttackAt).toBe(0);
  });

  it('手滑每第 4 下抡到自己身上，目标毫发无伤', () => {
    const { world, monster, player, messages } = setup('meme_slip', 2);
    engage(world, monster, player);
    monster.clumsyStrikes = 3;
    const hp = monster.hp;
    world.tick(TICK_MS);
    expect(monster.clumsyStrikes).toBe(4);
    expect(monster.hp).toBe(Math.max(1, hp - Math.round(monster.maxHp * MEME_MONSTER_TUNING.clumsy.selfDamageRatio)));
    expect(incoming(messages, player.id)).toHaveLength(0);
    expect(notices(messages).some(text => text.includes('手滑'))).toBe(true);
  });

  it('熬夜血量掉到三成后越熬越精神，出手更快', () => {
    const { world, monster, player } = setup('meme_nightowl', 2);
    engage(world, monster, player);
    damage(world, player, monster, Math.round(monster.maxHp * .75), 1000);
    expect(monster.nightowlAt).toBeUndefined();
    world.tick(1000 + TICK_MS);
    expect(monster.nightowlAt).toBeGreaterThan(0);
    expect(monster.intervalScale).toBe(MEME_MONSTER_TUNING.nightowl.intervalScale);
  });

  it('雪王命中附带减速，伤害略低', () => {
    const { world, monster, player, messages } = setup('meme_frost', 2);
    engage(world, monster, player);
    expect(untilHits(world, player, messages, 0, 1)).toBeGreaterThan(0);
    expect(incoming(messages, player.id)).toEqual([Math.max(1, Math.round(monster.attackDamage * .9))]);
    expect(player.frostUntil ?? 0).toBeGreaterThan(0);
    expect(messages.some(m => m.t === 'effects' && m.id === player.id && m.effects.some(e => e.id === 'frostSlow'))).toBe(true);
  });

  it('网抑云越受伤越没劲，伤害跟着生命比例往下掉', () => {
    const { world, monster, player, messages } = setup('meme_emo', 2);
    engage(world, monster, player);
    const floor = MEME_MONSTER_TUNING.emo.minDamageRatio;
    const weaken = (hp: number) => Math.max(1, Math.round(monster.attackDamage * (floor + (1 - floor) * hp / monster.maxHp)));
    expect(untilHits(world, player, messages, 0, 1)).toBeGreaterThan(0);
    expect(incoming(messages, player.id)).toEqual([weaken(monster.hp)]);
    damage(world, player, monster, Math.round(monster.maxHp * .8), 5000);
    monster.nextAttackAt = 0;
    monster.nextThinkAt = 0;
    expect(untilHits(world, player, messages, 5000, 2)).toBeGreaterThan(0);
    expect(incoming(messages, player.id)[1]).toBe(weaken(monster.hp));
    expect(incoming(messages, player.id)[1]).toBeLessThan(incoming(messages, player.id)[0]);
  });
});
