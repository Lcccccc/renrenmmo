import { describe, expect, it } from 'vitest';
import { DROP_PICKUP_DELAY_MS, PARTY_LOOT_PRIORITY_MS, PARTY_RECRUIT_MS, emptyMap, MAX_TOTAL_XP, defaultAppearance, MAX_LEVEL, monsterXp } from '@mmo/shared';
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
  it('可先建立单人队伍再发布招募，队友加入后同步各自角色编号', () => {
    const { world, add, state } = setup();
    const leader = add('队长'), recruit = add('队友');
    world.party(leader.id, { t: 'partyCreate' }, 0);
    expect(state(leader)).toMatchObject({
      selfCharacterId: leader.p.characterId, leaderId: leader.p.characterId,
      members: [{ characterId: leader.p.characterId, leader: true }],
    });
    world.party(leader.id, { t: 'partyRecruitCreate', activity: 'daily', missing: 1,
      minLevel: 1, note: '找队友', open: true }, 1);
    const post = recruit.messages.flatMap(m => m.t === 'partyRecruit' ? m.posts : []).at(-1);
    expect(post).toMatchObject({ partyId: state(leader)?.partyId, missing: 1 });
    world.party(recruit.id, { t: 'partyRecruitJoin', postId: post!.postId }, 2);
    expect(state(leader)?.members).toHaveLength(2);
    expect(state(recruit)).toMatchObject({
      selfCharacterId: recruit.p.characterId, leaderId: leader.p.characterId,
    });
    expect(recruit.p.partyId).toBe(leader.p.partyId);
    world.party(recruit.id, { t: 'partyRecruitCreate', activity: 'daily', missing: 1,
      minLevel: 1, note: '', open: true }, 3);
    expect(lastError(recruit.messages)).toMatchObject({ reason: 'notLeader' });
  });

  it('重复建队和倒地建队被拒，单人离队会下架招募并解散', () => {
    const { world, add, state } = setup();
    const leader = add('队长'), observer = add('旁观者');
    leader.p.dead = true;
    world.party(leader.id, { t: 'partyCreate' }, 0);
    expect(lastError(leader.messages)).toMatchObject({ reason: 'unavailable' });
    expect(state(leader)).toBeUndefined();
    leader.p.dead = false;
    world.party(leader.id, { t: 'partyCreate' }, 1);
    const partyId = state(leader)?.partyId;
    world.party(leader.id, { t: 'partyCreate' }, 2);
    expect(lastError(leader.messages)).toMatchObject({ reason: 'alreadyInParty' });
    expect(state(leader)?.partyId).toBe(partyId);
    world.party(leader.id, { t: 'partyRecruitCreate', activity: 'elite', missing: 3,
      minLevel: 1, note: '', open: false }, 3);
    expect(observer.messages.flatMap(m => m.t === 'partyRecruit' ? m.posts : []).at(-1)?.partyId).toBe(partyId);
    world.party(leader.id, { t: 'partyLeave' }, 4);
    expect(state(leader)).toBeNull();
    expect(observer.messages.filter(m => m.t === 'partyRecruit').at(-1)).toMatchObject({ posts: [] });
    world.party(leader.id, { t: 'partyCreate' }, 5);
    expect(state(leader)?.partyId).not.toBe(partyId);
  });

  it('先发邀请再创建单人队伍，接受邀请会加入原队', () => {
    const { world, add, state } = setup();
    const leader = add('队长'), friend = add('好友');
    world.party(leader.id, { t: 'partyInvite', targetId: friend.id }, 0);
    const invite = friend.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    expect(invite.invitation.partyId).toBe(0);
    world.party(leader.id, { t: 'partyCreate' }, 1);
    const partyId = state(leader)?.partyId;
    world.party(friend.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 2);
    expect(state(friend)?.partyId).toBe(partyId);
    expect(state(leader)?.members).toHaveLength(2);
  });

  it('邀请、接受、拒绝和满员', () => {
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
    const a = add('甲'), b = add('乙'), applicant = add('申请人');
    world.party(a.id, { t: 'partyInvite', targetId: b.id }, 0);
    const invite = b.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(b.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);
    world.party(a.id, { t: 'partyRecruitCreate', activity: 'daily', missing: 2, minLevel: 1, note: '', open: false }, 0);
    const post = a.messages.flatMap(m => m.t === 'partyRecruit' ? m.posts : []).at(-1)!;
    world.party(applicant.id, { t: 'partyRecruitApply', postId: post.postId }, 1);
    world.disconnect(a.id, 0);
    world.leave(a.id);
    expect(state(b)?.leaderId).toBe(a.p.characterId);
    world.tick(90_000);
    expect(state(b)?.leaderId).toBe(b.p.characterId);
    expect(state(b)?.members.map(m => m.name)).toEqual(['乙']);
    expect(b.messages.filter(m => m.t === 'partyApplications').at(-1)).toMatchObject({
      postId: post.postId, applicants: [{ name: '申请人' }],
    });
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

  it('怪物掉落只给击杀时队友优先拾取，后来入队者须等保护期结束', () => {
    const { world, add } = setup();
    const a = add('甲'), b = add('乙'), c = add('丙');
    world.party(a.id, { t: 'partyInvite', targetId: b.id }, 0);
    const invite = b.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(b.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);

    const internals = world as unknown as {
      monsters: Monster[];
      drops: Map<number, Drop>;
      dropLoot(monster: Monster, now: number): void;
      pickUpNearby(player: Player, now: number): void;
    };
    const monsterId = world.spawnMonster(50.5, 51.5, 'wolf', 1);
    const monster = internals.monsters.find(m => m.id === monsterId)!;
    monster.contributions.set(a.id, { damage: monster.maxHp, lastAt: 0 });
    internals.dropLoot(monster, 0);
    const gold = [...internals.drops.values()].find(drop => drop.item === 'gold')!;
    expect(gold.partyEligibleIds).toEqual([a.p.characterId, b.p.characterId]);

    world.party(a.id, { t: 'partyLeave' }, 1);
    world.party(b.id, { t: 'partyInvite', targetId: c.id }, 2);
    const laterInvite = c.messages.find(m => m.t === 'partyInvite');
    if (laterInvite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(c.id, { t: 'partyReply', inviteId: laterInvite.invitation.inviteId, accept: true }, 2);

    Object.assign(c.p, { x: gold.x, z: gold.z });
    internals.pickUpNearby(c.p, DROP_PICKUP_DELAY_MS + 1);
    expect(internals.drops.has(gold.id)).toBe(true);
    expect(c.p.bag.gold ?? 0).toBe(0);

    Object.assign(a.p, { x: gold.x, z: gold.z });
    internals.pickUpNearby(a.p, DROP_PICKUP_DELAY_MS + 1);
    expect(internals.drops.has(gold.id)).toBe(false);
    expect(a.p.bag.gold).toBeGreaterThan(0);

    const publicDropId = world.spawnDrop('gold', 1, gold.x, gold.z, 0, undefined, false, [a.p.characterId]);
    const publicDrop = internals.drops.get(publicDropId)!;
    expect(publicDrop.partyPublicAt).toBe(PARTY_LOOT_PRIORITY_MS);
    internals.pickUpNearby(c.p, PARTY_LOOT_PRIORITY_MS);
    expect(internals.drops.has(publicDropId)).toBe(false);
    expect(c.p.bag.gold).toBe(1);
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
    world.party(a.id, { t: 'partyRecruitCreate', activity: 'daily', missing: 2, minLevel: 1, note: '来两个', open: true }, 0);
    const post = b.messages.flatMap(m => m.t === 'partyRecruit' ? m.posts : []).at(-1);
    expect(post).toMatchObject({ leaderName: '甲', activity: 'daily', missing: 2, note: '来两个' });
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
    world.party(a.id, { t: 'partyRecruitCreate', activity: 'daily', missing: 1, minLevel: 1, note: '', open: true }, 1);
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
    world.party(a.id, { t: 'partyRecruitCreate', activity: 'daily', missing: 2, minLevel: 1, note: '', open: false }, 0);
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

  it('离线申请及时移除，倒地在线申请保留，队长收到更新', () => {
    const { world, add } = setup();
    const leader = add('队长'), mate = add('队员');
    const applicants = ['甲', '乙', '丙', '丁', '戊'].map(name => add(name));
    world.party(leader.id, { t: 'partyInvite', targetId: mate.id }, 0);
    const invite = mate.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(mate.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);
    world.party(leader.id, { t: 'partyRecruitCreate', activity: 'daily', missing: 2, minLevel: 1, note: '', open: false }, 0);
    const post = leader.messages.flatMap(m => m.t === 'partyRecruit' ? m.posts : []).at(-1)!;
    for (const applicant of applicants.slice(0, 4)) {
      world.party(applicant.id, { t: 'partyRecruitApply', postId: post.postId }, 1);
    }
    world.disconnect(applicants[0]!.id, 2);
    world.leave(applicants[0]!.id);
    const afterOffline = leader.messages.filter(m => m.t === 'partyApplications').at(-1);
    expect(afterOffline?.t === 'partyApplications' ? afterOffline.applicants.map(a => a.name) : []).toEqual(['乙', '丙', '丁']);
    applicants[1]!.p.dead = true;
    world.party(applicants[4]!.id, { t: 'partyRecruitApply', postId: post.postId }, 3);
    expect(lastError(applicants[4]!.messages)).toBeUndefined();
    const afterApply = leader.messages.filter(m => m.t === 'partyApplications').at(-1);
    expect(afterApply?.t === 'partyApplications' ? afterApply.applicants.map(a => a.name) : []).toEqual(['乙', '丙', '丁', '戊']);
  });

  it('申请人进入其他队伍后释放名额', () => {
    const { world, add } = setup();
    const leader = add('队长'), mate = add('队员'), applicant = add('申请人'), other = add('其他队长');
    world.party(leader.id, { t: 'partyInvite', targetId: mate.id }, 0);
    const invite = mate.messages.find(m => m.t === 'partyInvite');
    if (invite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(mate.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);
    world.party(leader.id, { t: 'partyRecruitCreate', activity: 'daily', missing: 2, minLevel: 1, note: '', open: false }, 0);
    const post = leader.messages.flatMap(m => m.t === 'partyRecruit' ? m.posts : []).at(-1)!;
    world.party(applicant.id, { t: 'partyRecruitApply', postId: post.postId }, 1);
    world.party(other.id, { t: 'partyInvite', targetId: applicant.id }, 2);
    const otherInvite = applicant.messages.find(m => m.t === 'partyInvite');
    if (otherInvite?.t !== 'partyInvite') throw new Error('missing invite');
    world.party(applicant.id, { t: 'partyReply', inviteId: otherInvite.invitation.inviteId, accept: true }, 2);
    const afterJoin = leader.messages.filter(m => m.t === 'partyApplications').at(-1);
    expect(afterJoin?.t === 'partyApplications' ? afterJoin.applicants : []).toEqual([]);
  });

  it('不能转让给离线成员，转让后新队长收到现有申请', () => {
    const { world, add, state } = setup();
    const leader = add('甲'), next = add('乙'), offline = add('丙'), applicant = add('丁');
    for (const member of [next, offline]) {
      world.party(leader.id, { t: 'partyInvite', targetId: member.id }, 0);
      const invite = member.messages.find(m => m.t === 'partyInvite');
      if (invite?.t !== 'partyInvite') throw new Error('missing invite');
      world.party(member.id, { t: 'partyReply', inviteId: invite.invitation.inviteId, accept: true }, 0);
    }
    world.party(leader.id, { t: 'partyRecruitCreate', activity: 'daily', missing: 1, minLevel: 1, note: '', open: false }, 0);
    const post = leader.messages.flatMap(m => m.t === 'partyRecruit' ? m.posts : []).at(-1)!;
    world.party(applicant.id, { t: 'partyRecruitApply', postId: post.postId }, 1);
    world.disconnect(offline.id, 2);
    world.leave(offline.id);
    world.party(leader.id, { t: 'partyTransfer', characterId: offline.p.characterId }, 3);
    expect(lastError(leader.messages)).toMatchObject({ reason: 'unavailable' });
    expect(state(leader)?.leaderId).toBe(leader.p.characterId);
    world.party(leader.id, { t: 'partyTransfer', characterId: next.p.characterId }, 4);
    expect(state(next)?.leaderId).toBe(next.p.characterId);
    const applications = next.messages.filter(m => m.t === 'partyApplications').at(-1);
    expect(applications).toMatchObject({ postId: post.postId, applicants: [{ name: '丁' }] });
    const updated = next.messages.filter(m => m.t === 'partyRecruit').at(-1);
    expect(updated?.t === 'partyRecruit' ? updated.posts[0]?.leaderName : undefined).toBe('乙');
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
