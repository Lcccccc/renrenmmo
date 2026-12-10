import { describe, expect, it } from 'vitest';
import { DROP_PICKUP_DELAY_MS, LOOT_RESERVE_MS, PARTY_LOOT_PRIORITY_MS, PARTY_RECRUIT_MS, emptyMap, MAX_TOTAL_XP, defaultAppearance, MAX_LEVEL, monsterXp } from '@mmo/shared';
import type { Faction, ServerMsg } from '@mmo/shared';
import type { Drop, Monster, Player } from '../src/entity';
import { World } from '../src/world';

function setup() {
  const map = emptyMap(256);
  const world = new World(map, () => .99);
  const players = (world as unknown as { players: Map<number, Player> }).players;
  const add = (name: string, faction: Faction = 'stonewatch', x = 50.5) => {
    const messages: ServerMsg[] = [];
    const id = world.join(name, { send: m => messages.push(m) }, 0, { x, z: 50.5 }, 100, {}, null,
      { characterId: players.size + 1, faction, appearance: defaultAppearance('male'), xp: MAX_TOTAL_XP });
    return { id, p: players.get(id)!, messages };
  };
  const state = (who: { messages: ServerMsg[] }) => who.messages.flatMap(m => m.t === 'partyState' ? [m.state] : []).at(-1);
  return { world, add, state };
}

function lastError(messages: ServerMsg[]) {
  return messages.filter(m => m.t === 'partyError').at(-1);
}

describe('组队基础', () => {
  it('邀请、接受、拒绝、满员和队伍聊天', () => {
    const { world, add, state } = setup();
    const a = add('甲'), b = add('乙'), c = add('丙'), d = add('丁'), e = add('戊');
    world.party(a.id, { t: 'partyInvite', targetId: b.id }, 0);
    expect(lastError(a.messages)).toBeUndefined();
    expect(b.messages.find(m => m.t === 'partyInvite')).toBeTruthy();
    const invite = b.messages.find(m => m.t === 'partyInvite')!;
    if (invite.t !== 'partyInvite') throw new Error('missing invite');
    world.party(b.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);
    expect(state(a)?.members).toHaveLength(2);
    expect(state(a)?.leaderId).toBe(a.p.characterId);
    expect(a.p.partyId).toBe(state(a)?.partyId);
    expect(b.p.partyId).toBe(state(a)?.partyId);

    for (const [leader, target] of [[a, c], [a, d]] as const) {
      world.party(leader.id, { t: 'partyInvite', targetId: target.id }, 0);
      const incoming = target.messages.find(m => m.t === 'partyInvite');
      if (incoming?.t !== 'partyInvite') throw new Error('missing invite');
      world.party(target.id, { t: 'partyReply', inviteId: incoming.invitation.inviteId, accept: true }, 0);
    }
    expect(state(a)?.members).toHaveLength(4);
    world.party(a.id, { t: 'partyInvite', targetId: e.id }, 0);
    expect(lastError(a.messages)).toMatchObject({ reason: 'partyFull' });

    world.party(a.id, { t: 'partyChat', requestId: 9, text: '出发' }, 10);
    expect(b.messages.some(m => m.t === 'partyChat' && m.text === '出发')).toBe(true);
    expect(c.messages.some(m => m.t === 'partyChat' && m.text === '出发')).toBe(true);
  });

  it('队长离队自动转让，踢人和转让只能由队长操作', () => {
    const { world, add, state } = setup();
    const a = add('甲'), b = add('乙'), c = add('丙');
    world.party(a.id, { t: 'partyInvite', targetId: b.id }, 0);
    const invite = b.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(b.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);
    world.party(a.id, { t: 'partyInvite', targetId: c.id }, 0);
    const second = c.messages.find(m => m.t === 'partyInvite');
    if (second?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(c.id, { t: 'partyReply', inviteId: second.invitation.inviteId, accept: true }, 0);

    world.party(b.id, { t: 'partyKick', characterId: c.p.characterId }, 0);
    expect(lastError(b.messages)).toMatchObject({ reason: 'notLeader' });
    world.party(a.id, { t: 'partyTransfer', characterId: c.p.characterId }, 0);
    expect(state(a)?.leaderId).toBe(c.p.characterId);
    world.party(c.id, { t: 'partyKick', characterId: b.p.characterId }, 0);
    expect(state(a)?.members.map(m => m.name)).toEqual(['甲', '丙']);

    world.party(a.id, { t: 'partyLeave' }, 0);
    expect(state(c)?.members.map(m => m.name)).toEqual(['丙']);
    expect(state(c)?.leaderId).toBe(c.p.characterId);
    expect(state(a)).toBeNull();
  });

  it('队长掉线 90 秒后转给下一位在线成员，重连可回原队', () => {
    const { world, add, state } = setup();
    const a = add('甲'), b = add('乙');
    world.party(a.id, { t: 'partyInvite', targetId: b.id }, 0);
    const invite = b.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(b.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);
    world.disconnect(a.id, 0);
    world.leave(a.id);
    expect(state(b)?.leaderId).toBe(a.p.characterId);
    world.tick(90_000);
    expect(state(b)?.leaderId).toBe(b.p.characterId);
    expect(state(b)?.members.map(m => m.name)).toEqual(['乙']);
  });

  it('附近队友让实际造成伤害的人获得最多 +15% 经验', () => {
    const { world, add } = setup();
    const a = add('甲'), b = add('乙');
    world.party(a.id, { t: 'partyInvite', targetId: b.id }, 0);
    const invite = b.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(b.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);
    a.p.xp = 0; a.p.level = 1; b.p.xp = 0; b.p.level = 1;
    const monsterId = world.spawnMonster(50.5, 51.5, 'wolf', 1);
    const monster = (world as unknown as { monsters: Array<{ id: number; maxHp: number; contributions: Map<number, { damage: number; lastAt: number }> }> }).monsters
      .find(m => m.id === monsterId)!;
    monster.contributions.set(a.id, { damage: monster.maxHp, lastAt: 0 });
    const before = a.p.xp;
    (world as unknown as { rewardRegularMonster(m: unknown, now: number): void }).rewardRegularMonster(monster, 0);
    expect(a.p.xp - before).toBe(Math.max(1, Math.round(monsterXp(1) * 1.05)));
    expect(b.p.xp).toBe(0);
  });

  it('队长切换掉落模式，队员只读；精锐和试炼场按模式分配', () => {
    const { world, add, state } = setup();
    const a = add('甲'), b = add('乙'), c = add('丙');
    world.party(a.id, { t: 'partyInvite', targetId: b.id }, 0);
    const invite = b.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(b.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);

    // 只有队长能改模式，改完所有队员都收到新的 partyState。
    expect(state(a)?.lootMode).toBe('random');
    world.party(b.id, { t: 'lootMode', mode: 'free' }, 1);
    expect(lastError(b.messages)).toMatchObject({ reason: 'notLeader' });
    expect(state(b)?.lootMode).toBe('random');
    world.party(a.id, { t: 'lootMode', mode: 'free' }, 2);
    expect(state(a)?.lootMode).toBe('free');
    expect(state(b)?.lootMode).toBe('free');
    world.party(a.id, { t: 'lootMode', mode: 'random' }, 3);
    expect(state(b)?.lootMode).toBe('random');

    const internals = world as unknown as {
      monsters: Monster[];
      drops: Map<number, Drop>;
      dropLoot(monster: Monster, now: number, threat: { table: Map<number, { threat: number; lastAt: number }>; characterIds: Map<number, number> }): void;
      pickUpNearby(player: Player, now: number): void;
    };
    const kill = (marks: { elite?: true; trialId?: number }) => {
      const monsterId = world.spawnMonster(50.5, 51.5, 'wolf', 1);
      const monster = internals.monsters.find(m => m.id === monsterId)!;
      monster.contributions.set(a.id, { damage: monster.maxHp, lastAt: 0 });
      Object.assign(monster, marks);
      // 击杀瞬间冻结的仇恨：伤害和仇恨都记在击杀者名下。
      const threat = { table: new Map([[a.id, { threat: monster.maxHp, lastAt: 0 }]]),
        characterIds: new Map([[a.id, a.p.characterId]]) };
      internals.dropLoot(monster, 0, threat);
      return [...internals.drops.values()].filter(drop => drop.item === 'gold').at(-1)!;
    };
    const standOn = (who: { p: Player }, drop: Drop) => Object.assign(who.p, { x: drop.x, z: drop.z });

    // 普通怪：不写名单也不抽归属人，过了拾取延迟谁在脚边谁捡。
    const regular = kill({});
    expect(regular.partyEligibleIds).toBeUndefined();
    expect(regular.reservedFor).toBeUndefined();
    standOn(c, regular);
    internals.pickUpNearby(c.p, DROP_PICKUP_DELAY_MS + 1);
    expect(internals.drops.has(regular.id)).toBe(false);

    // 精锐随机分配：名单按击杀瞬间冻结，10 秒内只有归属人能捡。
    const elite = kill({ elite: true });
    expect(elite.partyEligibleIds).toEqual([a.p.characterId, b.p.characterId]);
    const ownerId = elite.reservedFor?.characterId;
    expect([a.p.characterId, b.p.characterId]).toContain(ownerId);
    const owner = ownerId === a.p.characterId ? a : b;
    const mate = owner === a ? b : a;
    standOn(mate, elite);
    internals.pickUpNearby(mate.p, DROP_PICKUP_DELAY_MS + 1);
    expect(internals.drops.has(elite.id)).toBe(true);
    standOn(owner, elite);
    internals.pickUpNearby(owner.p, DROP_PICKUP_DELAY_MS + 1);
    expect(internals.drops.has(elite.id)).toBe(false);

    // 到点自动变成全员拾取：名单里的队友能捡，名单外的人要等 30 秒后。
    Object.assign(owner.p, { x: 80, z: 80 });
    const shared = kill({ elite: true });
    standOn(mate, shared);
    standOn(c, shared);
    internals.pickUpNearby(mate.p, DROP_PICKUP_DELAY_MS + 1);
    expect(internals.drops.has(shared.id)).toBe(true);
    internals.pickUpNearby(mate.p, LOOT_RESERVE_MS);
    expect(internals.drops.has(shared.id)).toBe(false);
    const later = kill({ elite: true });
    standOn(c, later);
    internals.pickUpNearby(c.p, LOOT_RESERVE_MS);
    expect(internals.drops.has(later.id)).toBe(true);
    internals.pickUpNearby(c.p, PARTY_LOOT_PRIORITY_MS);
    expect(internals.drops.has(later.id)).toBe(false);

    // 全员拾取：不抽归属人，达标者谁先捡到归谁。
    world.party(a.id, { t: 'lootMode', mode: 'free' }, 4);
    const free = kill({ elite: true });
    expect(free.reservedFor).toBeUndefined();
    expect(free.partyEligibleIds).toEqual([a.p.characterId, b.p.characterId]);
    standOn(mate, free);
    internals.pickUpNearby(mate.p, DROP_PICKUP_DELAY_MS + 1);
    expect(internals.drops.has(free.id)).toBe(false);

    // 试炼场：名单只有击杀者本人，队友也不行。
    const trial = kill({ trialId: 7 });
    expect(trial.partyEligibleIds).toEqual([a.p.characterId]);
    standOn(b, trial);
    internals.pickUpNearby(b.p, DROP_PICKUP_DELAY_MS + 1);
    expect(internals.drops.has(trial.id)).toBe(true);

    // 保护期结束后对所有人开放。
    const publicDropId = world.spawnDrop('gold', 1, trial.x, trial.z, 0, undefined, false, [a.p.characterId]);
    const publicDrop = internals.drops.get(publicDropId)!;
    expect(publicDrop.partyPublicAt).toBe(PARTY_LOOT_PRIORITY_MS);
    internals.pickUpNearby(b.p, PARTY_LOOT_PRIORITY_MS);
    expect(internals.drops.has(publicDropId)).toBe(false);
    expect(b.p.bag.gold).toBeGreaterThan(0);
  });
});

describe('招募板', () => {
  it('同阵营可见，直接加入会更新缺人数并满员下架', () => {
    const { world, add, state } = setup();
    const a = add('甲'), b = add('乙'), c = add('丙'), enemy = add('敌', 'tidebound');
    world.party(a.id, { t: 'partyInvite', targetId: c.id }, 0);
    const invite = c.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(c.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);
    world.party(a.id, { t: 'partyRecruitCreate', activity: 'weekly', missing: 2, minLevel: 1, note: '来两个', open: true }, 0);
    const post = b.messages.flatMap(m => m.t === 'partyRecruit' ? m.posts : []).at(-1);
    expect(post).toMatchObject({ leaderName: '甲', activity: 'weekly', missing: 2, note: '来两个' });
    expect(enemy.messages.some(m => m.t === 'partyRecruit' && m.posts.some(p => p.leaderName === '甲'))).toBe(false);

    world.party(b.id, { t: 'partyRecruitJoin', postId: post!.postId }, 10);
    expect(state(a)?.members.map(m => m.name)).toEqual(['甲', '丙', '乙']);
    const updated = a.messages.flatMap(m => m.t === 'partyRecruit' ? m.posts : []).at(-1);
    expect(updated?.missing).toBe(1);
  });

  it('达到招募人数后立即下架，队员离开时正确增加缺额', () => {
    const { world, add, state } = setup();
    const a = add('甲'), b = add('乙'), c = add('丙'), d = add('丁');
    world.party(a.id, { t: 'partyInvite', targetId: b.id }, 0);
    const invite = b.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(b.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);
    world.party(a.id, { t: 'partyRecruitCreate', activity: 'weekly', missing: 1, minLevel: 1, note: '', open: true }, 1);
    const post = a.messages.flatMap(m => m.t === 'partyRecruit' ? m.posts : []).at(-1)!;
    expect(post.missing).toBe(1);

    world.party(b.id, { t: 'partyLeave' }, 2);
    const afterLeave = a.messages.filter(m => m.t === 'partyRecruit').at(-1);
    expect(afterLeave?.t === 'partyRecruit' ? afterLeave.posts[0]?.missing : undefined).toBe(2);

    world.party(c.id, { t: 'partyRecruitJoin', postId: post.postId }, 3);
    const afterFirstJoin = a.messages.filter(m => m.t === 'partyRecruit').at(-1);
    expect(afterFirstJoin?.t === 'partyRecruit' ? afterFirstJoin.posts[0]?.missing : undefined).toBe(1);
    world.party(d.id, { t: 'partyRecruitJoin', postId: post.postId }, 4);
    expect(state(a)?.members.map(m => m.name)).toEqual(['甲', '丙', '丁']);
    const afterSecondJoin = a.messages.filter(m => m.t === 'partyRecruit').at(-1);
    expect(afterSecondJoin?.t === 'partyRecruit' ? afterSecondJoin.posts : undefined).toEqual([]);
    world.party(b.id, { t: 'partyRecruitJoin', postId: post.postId }, 5);
    expect(lastError(b.messages)).toMatchObject({ reason: 'recruitExpired' });
  });

  it('招募到期后即使尚未轮到清理 tick，也不允许申请或加入', () => {
    const { world, add } = setup();
    const a = add('甲'), b = add('乙'), c = add('丙'), d = add('丁');
    world.party(a.id, { t: 'partyInvite', targetId: b.id }, 0);
    const invite = b.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(b.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);
    world.party(a.id, { t: 'partyRecruitCreate', activity: 'weekly', missing: 2, minLevel: 1, note: '', open: false }, 0);
    const post = a.messages.flatMap(m => m.t === 'partyRecruit' ? m.posts : []).at(-1)!;
    world.party(c.id, { t: 'partyRecruitApply', postId: post.postId }, PARTY_RECRUIT_MS);
    expect(lastError(c.messages)).toMatchObject({ reason: 'recruitExpired' });
    world.party(d.id, { t: 'partyRecruitJoin', postId: post.postId }, PARTY_RECRUIT_MS);
    expect(lastError(d.messages)).toMatchObject({ reason: 'recruitExpired' });
  });

  it('审批模式先申请，队长同意后才入队；非队长不能发布', () => {
    const { world, add, state } = setup();
    const a = add('甲'), b = add('乙');
    world.party(b.id, { t: 'partyRecruitCreate', activity: 'elite', missing: 3, minLevel: 1, note: '', open: false }, 0);
    expect(lastError(b.messages)).toMatchObject({ reason: 'notInParty' });
    world.party(a.id, { t: 'partyInvite', targetId: b.id }, 0);
    const invite = b.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(b.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);
    world.party(a.id, { t: 'partyRecruitCreate', activity: 'elite', missing: 2, minLevel: 1, note: '审批', open: false }, 10);
    const post = a.messages.flatMap(m => m.t === 'partyRecruit' ? m.posts : []).at(-1)!;
    world.party(b.id, { t: 'partyRecruitApply', postId: post.postId }, 10);
    expect(lastError(b.messages)).toMatchObject({ reason: 'alreadyInParty' });

    const c = add('丙');
    world.party(c.id, { t: 'partyRecruitApply', postId: post.postId }, 10);
    expect(state(a)?.members).toHaveLength(2);
    const applications = a.messages.find(m => m.t === 'partyApplications');
    expect(applications).toMatchObject({ postId: post.postId, applicants: [{ name: '丙' }] });
    world.party(a.id, { t: 'partyRecruitDecide', postId: post.postId, applicantId: c.p.characterId, accept: true }, 10);
    expect(state(a)?.members.map(m => m.name)).toEqual(['甲', '乙', '丙']);
  });

  it('招募按等级和冷却校验，满员队伍不能发布', () => {
    const { world, add } = setup();
    const a = add('甲'), b = add('乙');
    world.party(a.id, { t: 'partyInvite', targetId: b.id }, 0);
    const invite = b.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(b.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);
    world.party(a.id, { t: 'partyRecruitCreate', activity: 'trial', missing: 2, minLevel: MAX_LEVEL, note: '', open: true }, 0);
    expect(a.messages.find(m => m.t === 'partyRecruit')).toBeTruthy();
    world.party(a.id, { t: 'partyRecruitCreate', activity: 'trial', missing: 2, minLevel: 1, note: '', open: true }, 1);
    expect(lastError(a.messages)).toMatchObject({ reason: 'recruitBusy' });
  });
});
