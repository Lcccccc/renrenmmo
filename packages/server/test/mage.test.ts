import { describe, expect, it } from 'vitest';
import { defaultAppearance, emptyMap, levelDamage, maxMana, mentorPosition, totalXpForLevel } from '@mmo/shared';
import type { BagSlots, ServerMsg } from '@mmo/shared';
import { World } from '../src/world';
import type { WorldPersistence } from '../src/world';

function setup(level = 15, persistence?: WorldPersistence) {
  const map = emptyMap(256), messages: ServerMsg[] = [];
  const world = new World(map, () => .9, persistence, undefined, () => .9, () => .5, () => 1);
  const id = world.join('法师测试', { send: m => messages.push(m) }, 0, { x: 80.5, z: 80.5 }, undefined,
    { mana_potion: 2, greater_mana_potion: 2, sword: 1, cloth_chest_1: 1 }, null,
    { characterId: 1, classId: 'mage', faction: 'stonewatch', appearance: defaultAppearance('male'), xp: totalXpForLevel(level), equipment: { mainHand: 'pistol_1' } });
  const monster = world.spawnMonster(85.5, 80.5, 'demon', 30);
  world.setTarget(id, monster, 1, false, true);
  return { world, id, monster, messages, p: world['players'].get(id)!, m: world['monstersById'].get(monster)! };
}
const hit = (messages: ServerMsg[], skill: string) => messages.find(m => m.t === 'hit' && m.skillFx?.spell === skill);

describe('法师的权威战斗与资源', () => {
  it('空弹匣也可立即施法，扣法力不扣子弹，并延后普通攻击', () => {
    const s = setup(15), before = s.p.mana;
    s.p.nextAttackAt = 1500;
    expect(s.world.useSkill(s.id, 'fireBolt', 0)).toBe(true);
    expect(s.p.mana).toBe(before - 15); expect(s.p.firearm.rounds).toBe(0);
    expect(s.p.nextAttackAt).toBe(1500);
    expect(hit(s.messages, 'fireBolt')).toMatchObject({ damage: Math.round(levelDamage(s.p.stats.damage, 15) * 1.6) });
    expect(s.world.useSkill(s.id, 'frostBolt', 799)).toBe(false);
    expect(s.world.useSkill(s.id, 'frostBolt', 800)).toBe(true);
  });
  it('移动单体法术降低伤害，不改变法力与冷却，换弹被已接受法术取消', () => {
    const s = setup();
    s.p.moving = true; s.p.firearm.reloadUntil = 2000;
    expect(s.world.useSkill(s.id, 'fireBolt', 0)).toBe(true);
    expect(s.p.firearm.reloadUntil).toBeNull();
    expect(hit(s.messages, 'fireBolt')).toMatchObject({ damage: Math.round(levelDamage(s.p.stats.damage, 15) * 1.6 * .8) });
    expect(s.p.skillCooldowns.fireBolt).toBe(6000);
  });
  it('职业、等级、法力、武器和安全区均由服务端校验', () => {
    const s = setup(1);
    expect(s.world.useSkill(s.id, 'guard', 0)).toBe(false);
    expect(s.world.useSkill(s.id, 'frostBolt', 0)).toBe(false);
    s.p.mana = 14; expect(s.world.useSkill(s.id, 'fireBolt', 0)).toBe(false);
    s.p.mana = 100; s.p.publishedEquipment = {};
    expect(s.world.useSkill(s.id, 'fireBolt', 0)).toBe(false);
    const a = setup(); a.p.publishedEquipment = {};
    expect(a.world.useSkill(a.id, 'arcaneShield', 0)).toBe(true);
    const adv = a.world.join('旧冒险者', { send() {} }, 0);
    expect(a.world.useSkill(adv, 'fireBolt', 0)).toBe(false);
    a.world['stopPlayer'](a.p); Object.assign(a.p, mentorPosition(256, 'stonewatch'));
    a.p.publishedEquipment = { mainHand: 'pistol_1' };
    expect(a.world.useSkill(a.id, 'fireBolt', 1000)).toBe(false);
  });
  it('护盾按护甲后的伤害吸收，吸满不扣血仍施加寒霜；不触发虚假吸血', () => {
    const s = setup();
    const target = s.world.join('敌方法师', { send() {} }, 0, { x: 81.5, z: 80.5 }, undefined, {}, null,
      { characterId: 2, classId: 'mage', faction: 'tidebound', appearance: defaultAppearance('female'), xp: totalXpForLevel(30) });
    const p = s.world['players'].get(target)!;
    expect(s.world.useSkill(target, 'arcaneShield', 0)).toBe(true);
    const before = p.hp; s.p.hp -= 50; const hp = s.p.hp;
    s.p.stats.lifesteal = .2;
    s.world.setTarget(s.id, target, 2, false, true);
    expect(s.world.useSkill(s.id, 'frostBolt', 0)).toBe(true);
    expect(p.hp).toBe(before); expect(p.frostUntil).toBe(2000); expect(s.p.hp).toBe(hp);
    expect(p.shieldAmount).toBeLessThan(Math.round(p.maxHp * .3));
  });
  it('翻滚躲避冰弹时不加减速，巨龙免疫寒霜', () => {
    const s = setup();
    const target = s.world.join('敌方', { send() {} }, 0, { x: 81.5, z: 80.5 }, undefined, {}, null,
      { characterId: 2, faction: 'tidebound', appearance: defaultAppearance('male') });
    const p = s.world['players'].get(target)!; p.dodgeUntil = 1000;
    s.world.setTarget(s.id, target, 2, false, true);
    s.world.useSkill(s.id, 'frostBolt', 0);
    expect(p.frostUntil).toBeUndefined(); expect(p.hp).toBe(p.maxHp);
    const a = setup(); Object.assign(a.m, { monsterKind: 'ancientDragon' });
    a.world.useSkill(a.id, 'frostBolt', 0); expect(a.m.frostUntil).toBeUndefined();
  });
  it('范围法术锁定原地点，读条结束才付费；最多五个目标，吸血合计上限 4%', () => {
    const s = setup(); s.p.hp = 1; s.p.stats.lifesteal = 1;
    for (let i = 0; i < 7; i++) s.world.spawnMonster(84.5 + i * .15, 81, 'demon', 30);
    const before = s.p.mana;
    expect(s.world.useSkill(s.id, 'arcaneBurst', 0)).toBe(true);
    expect(s.p.mana).toBe(before); expect(s.p.skillCooldowns.arcaneBurst).toBeUndefined();
    const center = { ...s.p.mageCast!.center }; s.m.x = 100;
    expect(s.p.mageCast?.center).toEqual(center);
    s.world['tickMage'](s.p, 1200);
    expect(s.messages.filter(m => m.t === 'hit' && m.skillFx?.spell === 'arcaneBurst')).toHaveLength(5);
    expect(s.p.mageCast).toBeUndefined(); expect(s.p.skillCooldowns.arcaneBurst).toBe(19200);
    // 1 秒自然回复 8 点，随后扣 35（本来满法力）。
    expect(s.p.mana).toBe(before - 35);
    expect(s.p.hp).toBe(1 + Math.floor(s.p.maxHp * .04));
  });
  it.each([false, true])('原目标死亡、离场或脱战不打断地面爆破（手动攻击模式：%s）', manual => {
    for (const change of ['death', 'leave', 'evade'] as const) {
      const s = setup();
      s.world.setTarget(s.id, s.monster, 2, false, manual);
      s.p.firearm.rounds = 6;
      const nearby = s.world.spawnMonster(86, 80.5, 'demon', 30);
      const other = s.world['monstersById'].get(nearby)!;
      const mana = s.p.mana;
      expect(s.world.useSkill(s.id, 'arcaneBurst', 0)).toBe(true);
      const cast = s.p.mageCast!;
      if (change === 'evade') {
        Object.assign(s.m, { ai: 'return', homeX: 50, nextThinkAt: Infinity });
      } else {
        s.world['kill'](s.m, s.p, 100);
        if (change === 'leave') {
          s.world['removeFromView'](s.m, false);
          s.m.inWorld = false;
        }
      }
      s.world.tick(150);
      expect(s.p.mageCast, change).toBe(cast);
      expect(s.p.mana).toBe(mana);
      expect(s.messages.filter(m => m.t === 'spellRelease')).toHaveLength(0);
      s.world.tick(cast.until);
      const releases = s.messages.filter(m => m.t === 'spellRelease');
      expect(releases).toHaveLength(1);
      expect(releases[0]).toMatchObject({ skill: 'arcaneBurst', to: cast.center });
      expect(s.messages.filter(m => m.t === 'hit' && m.skillFx?.spell === 'arcaneBurst'))
        .toEqual([expect.objectContaining({ to: nearby })]);
      expect(other.hp).toBeLessThan(other.maxHp);
      expect(s.p.mana).toBe(mana - 35);
      expect(s.p.skillCooldowns.arcaneBurst).toBe(cast.until + 18000);
      expect(s.p.firearm.rounds).toBe(6);
      expect(s.p.mageCast).toBeUndefined();
      // 完成后普通选敌仍会清理失效目标，不留下永久自动攻击。
      s.world['playerAttack'](s.p, cast.until);
      expect(s.p.targetId).toBe(0);
    }
  });
  it('原目标死亡后，玩家主动切换目标仍可取消尚未完成的爆破', () => {
    const s = setup();
    s.world.setTarget(s.id, s.monster, 2, false, false);
    const next = s.world.spawnMonster(86, 80.5, 'demon', 30);
    expect(s.world.useSkill(s.id, 'arcaneBurst', 0)).toBe(true);
    s.world['kill'](s.m, s.p, 100);
    s.world.tick(150);
    expect(s.p.mageCast).toBeDefined();
    expect(s.world.setTarget(s.id, next, 3)).toBe(true);
    expect(s.p.mageCast).toBeUndefined();
    expect(s.p.mana).toBe(maxMana('mage', 15));
    expect(s.p.skillCooldowns.arcaneBurst).toBeUndefined();
  });
  it.each(['move', 'attack', 'target', 'jump', 'equip', 'unequip', 'disconnect', 'cancel'] as const)('%s 取消读条，不消耗法力或完整冷却', action => {
    const s = setup(); const before = s.p.mana;
    expect(s.world.useSkill(s.id, 'arcaneBurst', 0)).toBe(true);
    const castId = s.p.mageCast!.id;
    if (action === 'move') s.world.moveTo(s.id, 81.5, 80.5, 100);
    if (action === 'attack') s.world.attackInput(s.id, true, 100);
    if (action === 'target') s.world.setTarget(s.id, 0);
    if (action === 'jump') s.world.useSkill(s.id, 'jump', 100, { x: 1, z: 0 });
    if (action === 'equip') s.world.equip(s.id, 'cloth_chest_1');
    if (action === 'unequip') s.world.unequip(s.id, 'mainHand', 'pistol_1');
    if (action === 'disconnect') s.world.disconnect(s.id, 100);
    if (action === 'cancel') s.world.cancelCast(s.id, 100, castId);
    expect(s.p.mageCast).toBeUndefined(); expect(s.p.mana).toBe(before);
    expect(s.p.skillCooldowns.arcaneBurst).toBeUndefined();
    expect(s.p.spellReadyAt).toBeGreaterThanOrEqual(500);
  });
  it('迟到取消不能打断新读条，普通受击不打断，移动时不可开始大法术', () => {
    const s = setup(); s.p.moving = true;
    expect(s.world.useSkill(s.id, 'arcaneBurst', 0)).toBe(false); s.p.moving = false;
    s.world.useSkill(s.id, 'arcaneBurst', 0); const old = s.p.mageCast!.id;
    s.world.cancelCast(s.id, 1, old); s.world.useSkill(s.id, 'arcaneBurst', 1000);
    const current = s.p.mageCast;
    s.world.cancelCast(s.id, 1001, old);
    s.world['dealDamage'](s.m, s.p, 1, 1001);
    expect(s.p.mageCast).toBe(current);
  });
  it('只允许手枪与布甲，冒险者仍可穿戴原装备', () => {
    const s = setup(); expect(s.world.equip(s.id, 'sword')).toBe(false);
    expect(s.world.equip(s.id, 'cloth_chest_1')).toBe(true);
    const a = s.world.join('原角色', { send() {} }, 0, undefined, undefined, { sword: 1 });
    expect(s.world.equip(a, 'sword')).toBe(true);
  });
  it('跳跃可躲避地面爆破，但不能躲避寒霜弹；玩家法术伤害按八折结算', () => {
    const s = setup();
    const id = s.world.join('跳跃对手', { send() {} }, 0, { x: 82.5, z: 80.5 }, undefined, {}, null,
      { characterId: 2, faction: 'tidebound', appearance: defaultAppearance('male'), xp: totalXpForLevel(30) });
    const p = s.world['players'].get(id)!;
    s.world.setTarget(s.id, id, 2, false, true);
    s.world.useSkill(s.id, 'arcaneBurst', 0);
    p.motion = { skill: 'jump', from: { x: p.x, z: p.z }, to: { x: p.x, z: p.z }, start: 1000, until: 1700 };
    s.world['tickMage'](s.p, 1200);
    expect(p.hp).toBe(p.maxHp);
    p.motion = { ...p.motion, start: 1900, until: 2600 };
    expect(s.world.useSkill(s.id, 'frostBolt', 2100)).toBe(true);
    expect(p.maxHp - p.hp).toBe(Math.round(levelDamage(s.p.stats.damage, 15) * 1.1 * .8));
    expect(p.frostUntil).toBe(4100);
  });
  it('切磋结束移除本场寒霜但不回满法力，同阵营不能继续受法术伤害', () => {
    const s = setup(), otherMessages: ServerMsg[] = [];
    const id = s.world.join('同阵营法师', { send: m => otherMessages.push(m) }, 0, { x: 81.5, z: 80.5 }, undefined, {}, null,
      { characterId: 2, classId: 'mage', faction: 'stonewatch', appearance: defaultAppearance('male'), xp: totalXpForLevel(15) });
    const p = s.world['players'].get(id)!;
    s.world.setTarget(s.id, 0);
    s.world.duel(s.id, { t: 'duelInvite', targetId: id }, 0);
    const invite = otherMessages.find(m => m.t === 'duelState');
    expect(invite?.t).toBe('duelState');
    if (invite?.t !== 'duelState') throw new Error('未收到切磋邀请');
    s.world.duel(id, { t: 'duelReply', duelId: invite.state.duelId, accept: true }, 0);
    s.world.setTarget(s.id, id, 3, false, true);
    const mana = s.p.mana;
    expect(s.world.useSkill(s.id, 'frostBolt', 0)).toBe(true);
    expect(p.frostUntil).toBe(2000);
    s.world.duel(id, { t: 'duelSurrender', duelId: invite.state.duelId }, 100);
    expect(p.frostUntil).toBeUndefined(); expect(s.p.mana).toBe(mana - 20);
    expect(p.hp).toBe(p.maxHp);
    s.p.targetId = id;
    expect(s.world.useSkill(s.id, 'fireBolt', 1000)).toBe(false);
    expect(p.hp).toBe(p.maxHp);
  });
  it('法力恢复、药水共用冷却、重连不补满，离线不恢复，复活才补满', () => {
    const s = setup(); s.p.mana = 0; s.p.lastCombatAt = -10000;
    s.world['tickMage'](s.p, 1000); expect(s.p.mana).toBe(8);
    s.p.lastCombatAt = 1500; s.world['tickMage'](s.p, 2000); expect(s.p.mana).toBe(10);
    expect(s.world.useItem(s.id, 'mana_potion', 6000)).toBe(true); expect(s.p.mana).toBe(50);
    expect(s.world.useItem(s.id, 'greater_mana_potion', 6001)).toBe(false);
    s.world.disconnect(s.id, 6100); s.world['tickMage'](s.p, 20000); expect(s.p.mana).toBe(50);
    s.world.reconnect(s.id, { send() {} }, 20000); s.world['tickMage'](s.p, 20000); expect(s.p.mana).toBe(50);
    expect(s.world.getSaveState(s.id)?.mana).toBe(50);
    s.world['respawn'](s.p, 21000); expect(s.p.mana).toBe(maxMana('mage', 15));
  });
});

describe('法师背包确认顺序', () => {
  it('法力药水与导师发枪在存档确认前不发布背包、法力和任务', () => {
    let confirm: ((id: string, now: number) => void) | undefined;
    let saved: unknown;
    const persistence = { transfer(_id, state, _change, done) { saved = state; confirm = done; } } as WorldPersistence;
    const s = setup(15, persistence); s.p.mana = 0; s.messages.length = 0;
    expect(s.world.useItem(s.id, 'mana_potion', 6000)).toBe(true);
    expect(saved).toMatchObject({ mana: 40, items: { mana_potion: 1 } });
    expect(s.messages.some(m => m.t === 'inv' || m.t === 'manaState')).toBe(false);
    expect(s.world.useSkill(s.id, 'fireBolt', 8000)).toBe(false);
    confirm!('potion', 6001);
    expect(s.messages).toContainEqual({ t: 'manaState', mana: 40, maxMana: 142 });
    Object.assign(s.p, mentorPosition(256, 'stonewatch')); s.messages.length = 0;
    expect(s.world.acceptStory(s.id, 0)).toBe(true);
    expect(saved).toMatchObject({ items: { apprentice_pistol: 1 }, quests: { mageInitiationClaimed: true, storyAccepted: true } });
    expect(s.messages.some(m => m.t === 'inv' || m.t === 'quests')).toBe(false);
    expect(s.world.acceptStory(s.id, 0)).toBe(false);
    confirm!('mentor', 9000);
    expect(s.messages.filter(m => m.t === 'inv')).toHaveLength(1);
    expect(s.messages).toContainEqual(expect.objectContaining({ t: 'quests', state: expect.objectContaining({ mageInitiationClaimed: true }) }));
  });
});

describe('法师导师引导', () => {
  it('第一次接令一次性原子授予手枪，重接不会复制，满包不接令', () => {
    const map = emptyMap(256), world = new World(map, () => .9);
    const create = (n: number, slots?: BagSlots) => world.join(`法师${n}`, { send() {} }, 0, mentorPosition(256, 'stonewatch'), undefined, {}, null,
      { characterId: n, classId: 'mage', faction: 'stonewatch', appearance: defaultAppearance('male'), slots });
    const id = create(1);
    expect(world.acceptStory(id, 0)).toBe(true);
    expect(world.getPlayer(id)?.items.apprentice_pistol).toBe(1);
    expect(world.getPlayer(id)?.quests.mageInitiationClaimed).toBe(true);
    expect(world.acceptStory(id, 0)).toBe(false);
    const full = create(2, Array.from({ length: 40 }, () => ({ item: 'sword', count: 1 })));
    expect(world.acceptStory(full, 0)).toBe(false);
    expect(world.getPlayer(full)?.quests.storyAccepted).toBe(false);
    expect(world.getPlayer(full)?.quests.mageInitiationClaimed).not.toBe(true);
  });
});
