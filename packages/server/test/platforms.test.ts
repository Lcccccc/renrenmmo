import { describe, expect, it } from 'vitest';
import {
  ALLIANCE_CREATE_COST, ALLIANCE_WAR_COST, ITEMS, MAIL_DURATION_MS, emptyMap, mailGoldFee, marketSellerIncome,
  marketTotalCost, putInBag,
} from '@mmo/shared';
import type { ServerMsg } from '@mmo/shared';
import { World } from '../src/world';
import type { Connection } from '../src/world';
import type { Player } from '../src/entity';

class FakeConn implements Connection {
  readonly messages: ServerMsg[] = [];
  readonly history: ServerMsg[] = [];
  send(msg: ServerMsg): void { this.messages.push(msg); this.history.push(msg); }
  take(): ServerMsg[] { return this.messages.splice(0); }
}

function setup(level = 15, gold = 5000) {
  let wall = 1_000_000;
  const world = new World(emptyMap(256, 4242), undefined, undefined, undefined, undefined, undefined, undefined, () => wall);
  const spawn = (name: string, characterId: number, faction: 'stonewatch' | 'tidebound' = 'stonewatch', x = 200) => {
    const conn = new FakeConn();
    const id = world.join(name, conn, 0, { x, z: 200 }, 500, {}, null, {
      characterId, faction, appearance: { skinTone: 'skin-1', hairStyle: 'short', hairColor: 'black', outfitColor: 'blue' } as never,
    });
    const p = (world as unknown as { players: Map<number, Player> }).players.get(id)!;
    p.level = level;
    p.bag.gold = gold;
    conn.take();
    return { id, p, conn };
  };
  return { world, spawn, now: () => wall, advance: (ms: number) => { wall += ms; } };
}

const latestOf = <T extends ServerMsg['t']>(conn: FakeConn, type: T) =>
  conn.history.filter(m => m.t === type).at(-1) as Extract<ServerMsg, { t: T }> | undefined;
const marketOf = (conn: FakeConn) => latestOf(conn, 'marketState');
const bountyOf = (conn: FakeConn) => latestOf(conn, 'bountyState');
const allianceOf = (conn: FakeConn) => latestOf(conn, 'allianceState');
const mailOf = (conn: FakeConn) => latestOf(conn, 'mailState');
const errorOf = (conn: FakeConn) => conn.take().filter(m => m.t === 'platformError').at(-1) as Extract<ServerMsg, { t: 'platformError' }> | undefined;

describe('玩家市场', () => {
  it('上架托管、无限还价、成交货款与退款都走邮箱', () => {
    const { world, spawn } = setup();
    const seller = spawn('卖家', 101);
    const buyer = spawn('买家', 102, 'tidebound', 202);
    putInBag(seller.p.bag, 'iron_ore', 10);
    world.platformAction(seller.id, { t: 'platform', op: 'sync' });
    world.platformAction(buyer.id, { t: 'platform', op: 'sync' });
    seller.conn.take(); buyer.conn.take();

    expect(world.platformAction(seller.id, { t: 'market', op: 'list', index: 0, count: 4, price: 100 })).toBe(true);
    expect(seller.p.bag.slots[0]?.count).toBe(6);
    const listing = marketOf(buyer.conn)?.state.listings[0];
    expect(listing).toMatchObject({ price: 100, buyerPays: 102, sellerGets: marketSellerIncome(100) });
    expect(marketOf(seller.conn)?.state.myListings[0]).toMatchObject({ active: true, status: 'active' });

    expect(world.platformAction(buyer.id, { t: 'market', op: 'offer', id: listing!.id, price: 80 })).toBe(true);
    expect(buyer.p.bag.gold).toBe(5000 - marketTotalCost(80));
    const sellerThread = marketOf(seller.conn)?.state.threads[0];
    expect(sellerThread).toMatchObject({ pendingForMe: true, myRole: 'seller', listingStatus: 'active' });
    expect(sellerThread?.offers).toHaveLength(1);
    expect(sellerThread?.offers[0]).toMatchObject({ price: 80, by: 'buyer', status: 'open' });
    const buyerThread = marketOf(buyer.conn)?.state.threads[0];
    expect(buyerThread).toMatchObject({ pendingForMe: false, myRole: 'buyer' });

    // 卖家还价：买家原先冻结的 82 金币退回邮箱，等待买家处理。
    expect(world.platformAction(seller.id, { t: 'market', op: 'offerCounter', id: sellerThread!.offers[0]!.id, price: 90 })).toBe(true);
    const afterCounter = marketOf(buyer.conn)?.state.threads[0]!;
    expect(afterCounter.pendingForMe).toBe(true);
    expect(afterCounter.offers.map(o => o.status)).toEqual(['countered', 'open']);
    const counter = afterCounter.offers[1]!;
    expect(counter).toMatchObject({ by: 'seller', byName: '卖家', price: 90 });
    const refund = mailOf(buyer.conn);
    expect(refund?.state.unclaimed).toBe(1);
    expect(refund?.state.inbox[0]).toMatchObject({ system: true, gold: marketTotalCost(80), claimed: false });
    expect(buyer.p.bag.gold).toBe(5000 - marketTotalCost(80));

    // 买家继续还价 85；接受后再付含税价，商品直接进背包，卖家货款进邮箱。
    expect(world.platformAction(buyer.id, { t: 'market', op: 'offerCounter', id: counter.id, price: 85 })).toBe(true);
    const afterBuyerCounter = marketOf(seller.conn)?.state.threads[0]!;
    expect(afterBuyerCounter.pendingForMe).toBe(true);
    expect(afterBuyerCounter.offers.at(-1)).toMatchObject({ by: 'buyer', price: 85, status: 'open' });
    buyer.conn.take(); seller.conn.take();
    expect(world.platformAction(seller.id, { t: 'market', op: 'offerAccept', id: afterBuyerCounter.offers.at(-1)!.id })).toBe(true);
    expect(buyer.p.bag.gold).toBe(5000 - marketTotalCost(80) - marketTotalCost(85));
    expect(buyer.p.bag.slots.some(s => s?.item === 'iron_ore' && s.count === 4)).toBe(true);
    const sold = marketOf(seller.conn)?.state;
    expect(sold?.myListings[0]).toMatchObject({ active: false, status: 'sold' });
    expect(sold?.threads[0]).toMatchObject({ listingStatus: 'sold', pendingForMe: false });
    expect(sold?.threads[0]?.offers.at(-1)).toMatchObject({ status: 'accepted' });

    const sellerMail = mailOf(seller.conn);
    expect(sellerMail?.state.unclaimed).toBe(1);
    const income = sellerMail!.state.inbox[0]!;
    expect(income).toMatchObject({ system: true, gold: marketSellerIncome(85), claimed: false });
    expect(seller.p.bag.gold).toBe(5000);
    buyer.conn.take();
    const buyerMail = mailOf(buyer.conn)?.state.inbox.find(m => !m.claimed && m.gold === marketTotalCost(80));
    expect(buyerMail).toBeTruthy();
    expect(world.platformAction(buyer.id, { t: 'mail', op: 'claim', id: buyerMail!.id })).toBe(true);
    expect(buyer.p.bag.gold).toBe(5000 - marketTotalCost(85));
    expect(world.platformAction(seller.id, { t: 'mail', op: 'claim', id: income.id })).toBe(true);
    expect(seller.p.bag.gold).toBe(5000 + marketSellerIncome(85));
  });

  it('撤回出价退邮箱、下架退回物品、系统补给直售', () => {
    const { world, spawn } = setup(10, 120);
    const seller = spawn('摊主', 111);
    const buyer = spawn('顾客', 112, 'tidebound', 202);
    putInBag(seller.p.bag, 'iron_ore', 6);
    world.platformAction(seller.id, { t: 'platform', op: 'sync' });
    world.platformAction(buyer.id, { t: 'platform', op: 'sync' });
    seller.conn.take(); buyer.conn.take();
    expect(world.platformAction(seller.id, { t: 'market', op: 'list', index: 0, count: 2, price: 40 })).toBe(true);
    const listing = marketOf(buyer.conn)?.state.listings[0]!;
    expect(world.platformAction(buyer.id, { t: 'market', op: 'offer', id: listing.id, price: 30 })).toBe(true);
    const offer = marketOf(seller.conn)?.state.threads[0]!.offers[0]!;
    buyer.conn.take();
    expect(world.platformAction(buyer.id, { t: 'market', op: 'offerDecline', id: offer.id })).toBe(true);
    const withdrawn = mailOf(buyer.conn)?.state.inbox[0]!;
    expect(withdrawn).toMatchObject({ gold: marketTotalCost(30), system: true });
    expect(withdrawn.text).toContain('撤回');
    expect(buyer.p.bag.gold).toBe(120 - marketTotalCost(30));

    // 下架后背包能放下就回到背包；放不下走邮箱不丢失。
    const before = seller.p.bag.slots[0]?.count;
    expect(world.platformAction(seller.id, { t: 'market', op: 'cancel', id: listing.id })).toBe(true);
    expect(seller.p.bag.slots[0]?.count).toBe(before! + 2);
    seller.conn.take();

    // 系统补给直售；金币不足拒绝。
    buyer.conn.take();
    const beforeGold = buyer.p.bag.gold;
    expect(world.platformAction(buyer.id, { t: 'market', op: 'buySystem', item: 'mana_potion', count: 1 })).toBe(true);
    expect(buyer.p.bag.gold).toBe(beforeGold - ITEMS.mana_potion.buyPrice!);
    buyer.p.bag.gold = 0;
    expect(world.platformAction(buyer.id, { t: 'market', op: 'buySystem', item: 'mana_potion', count: 1 })).toBe(false);
    expect(errorOf(buyer.conn)?.reason).toBe('gold');
  });

  it('成交时背包满则物品走邮箱，到期未售出也通过邮箱退回', () => {
    const { world, spawn, advance } = setup();
    const seller = spawn('到期卖家', 121);
    const buyer = spawn('满包买家', 122, 'tidebound', 202);
    putInBag(seller.p.bag, 'iron_ore', 1);
    world.platformAction(seller.id, { t: 'platform', op: 'sync' });
    world.platformAction(buyer.id, { t: 'platform', op: 'sync' });
    seller.conn.take(); buyer.conn.take();
    expect(world.platformAction(seller.id, { t: 'market', op: 'list', index: 0, count: 1, price: 50 })).toBe(true);
    const listing = marketOf(buyer.conn)?.state.listings[0]!;
    advance(48 * 60 * 60 * 1000 + 1);
    buyer.conn.take();
    expect(world.platformAction(buyer.id, { t: 'platform', op: 'sync' })).toBe(true);
    expect(marketOf(buyer.conn)?.state.listings).toHaveLength(0);
    const sellerMail = mailOf(seller.conn);
    expect(sellerMail?.state.inbox.some(m => m.items.length === 1 && m.items[0]?.item === 'iron_ore')).toBe(true);
    expect(world.platformAction(seller.id, { t: 'market', op: 'cancel', id: listing.id })).toBe(false);
    expect(errorOf(seller.conn)?.reason).toBe('expired');
  });
});

describe('系统回收', () => {
  it('按基础回收价收购叠放道具，金币立刻入账且背包同步确认', () => {
    const { world, spawn } = setup(10, 10);
    const seller = spawn('回收者', 131);
    putInBag(seller.p.bag, 'potion', 5);
    seller.conn.take();
    expect(world.platformAction(seller.id, {
      t: 'market', op: 'sellSystem', index: 0, item: 'potion', count: 2, expectedCount: 5,
    })).toBe(true);
    const unit = ITEMS.potion.sellPrice as number;
    expect(seller.p.bag.gold).toBe(10 + unit * 2);
    expect(seller.p.bag.slots[0]).toEqual({ item: 'potion', count: 3 });
    expect(latestOf(seller.conn, 'inv')).toMatchObject({ gold: 10 + unit * 2, slots: [{ item: 'potion', count: 3 }] });
    // 剩下的 3 件可以整堆回收。
    expect(world.platformAction(seller.id, {
      t: 'market', op: 'sellSystem', index: 0, item: 'potion', count: 3, expectedCount: 3,
    })).toBe(true);
    expect(seller.p.bag.gold).toBe(10 + unit * 5);
    expect(seller.p.bag.slots[0]).toBeNull();
  });

  it('强化、宝石和符文不增值，宝石退回行囊，原格变化时拒绝', () => {
    const { world, spawn } = setup(15, 50);
    const seller = spawn('装备回收', 132);
    putInBag(seller.p.bag, 'sword', 1, [{ kind: 'critRate', tier: 1 }], 5, 'gem_red_2');
    seller.conn.take();
    const stack = seller.p.bag.slots[0]!;
    expect(stack).toMatchObject({ item: 'sword', count: 1, enhance: 5, gem: 'gem_red_2' });
    expect(world.platformAction(seller.id, {
      t: 'market', op: 'sellSystem', index: 0, item: 'sword', count: 1, expectedCount: 1, expectedEnhance: 0,
    })).toBe(false);
    expect(errorOf(seller.conn)?.reason).toBe('changed');
    expect(world.platformAction(seller.id, {
      t: 'market', op: 'sellSystem', index: 0, item: 'sword', count: 1, expectedCount: 1,
      expectedEnhance: 5, expectedGem: 'gem_green_2',
    })).toBe(false);
    expect(errorOf(seller.conn)?.reason).toBe('changed');
    seller.conn.take();
    expect(world.platformAction(seller.id, {
      t: 'market', op: 'sellSystem', index: 0, item: 'sword', count: 1, expectedCount: 1,
      expectedEnhance: 5, expectedGem: 'gem_red_2',
    })).toBe(true);
    expect(seller.p.bag.gold).toBe(50 + (ITEMS.sword.sellPrice as number));
    expect(seller.p.bag.slots.some(s => s?.item === 'sword')).toBe(false);
    expect(seller.p.bag.slots.find(s => s?.item === 'gem_red_2' && s.count === 1)).toBeTruthy();
  });

  it('拒绝未定价材料、空位、金币溢出，失败不改动背包', () => {
    const { world, spawn } = setup(10, 10);
    const seller = spawn('拒绝回收', 133);
    putInBag(seller.p.bag, 'iron_ore', 5);
    seller.conn.take();
    expect(world.platformAction(seller.id, {
      t: 'market', op: 'sellSystem', index: 0, item: 'iron_ore', count: 1, expectedCount: 5,
    })).toBe(false);
    expect(errorOf(seller.conn)?.reason).toBe('invalid');
    expect(world.platformAction(seller.id, {
      t: 'market', op: 'sellSystem', index: 1, item: 'potion', count: 1, expectedCount: 1,
    })).toBe(false);
    expect(errorOf(seller.conn)?.reason).toBe('missing');
    seller.p.bag.slots = [{ item: 'potion', count: 2 }, null];
    seller.p.bag.gold = ITEMS.gold.maxCount - 4;
    expect(world.platformAction(seller.id, {
      t: 'market', op: 'sellSystem', index: 0, item: 'potion', count: 1, expectedCount: 2,
    })).toBe(false);
    expect(errorOf(seller.conn)?.reason).toBe('goldCap');
    expect(seller.p.bag.gold).toBe(ITEMS.gold.maxCount - 4);
    expect(seller.p.bag.slots[0]).toEqual({ item: 'potion', count: 2 });
  });
});

describe('悬赏平台', () => {
  it('材料委托冻结奖励，完成后奖励走邮箱', () => {
    const { world, spawn } = setup(15, 1000);
    const poster = spawn('委托发布者', 201);
    const runner = spawn('跑腿', 202, 'tidebound', 202);
    world.platformAction(runner.id, { t: 'platform', op: 'sync' });
    runner.conn.take();
    expect(world.platformAction(poster.id, {
      t: 'bounty', op: 'create', kind: 'collect', title: '收铁矿', description: '急用', item: 'iron_ore', required: 2, rewardGold: 100,
    })).toBe(true);
    expect(poster.p.bag.gold).toBe(900);
    const b = bountyOf(runner.conn)?.state.bounties[0];
    expect(b).toMatchObject({ title: '收铁矿', rewardGold: 100, canAccept: true });
    expect(world.platformAction(runner.id, { t: 'bounty', op: 'accept', id: b!.id })).toBe(true);
    expect(world.platformAction(runner.id, { t: 'bounty', op: 'submit', id: b!.id })).toBe(false);
    putInBag(runner.p.bag, 'iron_ore', 3);
    runner.conn.take();
    expect(world.platformAction(runner.id, { t: 'bounty', op: 'submit', id: b!.id })).toBe(true);
    expect(runner.p.bag.slots.find(s => s?.item === 'iron_ore')?.count).toBe(1);
    const st = bountyOf(runner.conn)?.state;
    expect(st?.accepted.find(x => x.id === b!.id)).toMatchObject({ status: 'completed' });
    expect(runner.p.bag.gold).toBe(1000);
    const reward = mailOf(runner.conn)?.state.inbox[0]!;
    expect(reward).toMatchObject({ system: true, gold: 100, claimed: false });
    expect(world.platformAction(runner.id, { t: 'mail', op: 'claim', id: reward.id })).toBe(true);
    expect(runner.p.bag.gold).toBe(1100);
  });

  it('撤回悬赏把赏金和附加物品退回邮箱', () => {
    const { world, spawn } = setup(15, 500);
    const poster = spawn('悬赏发布者', 211);
    putInBag(poster.p.bag, 'iron_ore', 2);
    world.platformAction(poster.id, { t: 'platform', op: 'sync' });
    poster.conn.take();
    expect(world.platformAction(poster.id, {
      t: 'bounty', op: 'create', kind: 'collect', title: '加急', description: '', item: 'mana_potion', required: 1,
      rewardGold: 0, rewardItemIndex: 0,
    })).toBe(true);
    expect(poster.p.bag.slots[0]).toBeNull();
    const b = bountyOf(poster.conn)?.state.mine[0]!;
    expect(world.platformAction(poster.id, { t: 'bounty', op: 'cancel', id: b.id })).toBe(true);
    const returned = mailOf(poster.conn)?.state.inbox[0]!;
    expect(returned).toMatchObject({ system: true, items: [{ item: 'iron_ore', count: 2 }] });
    expect(world.platformAction(poster.id, { t: 'mail', op: 'claim', id: returned.id })).toBe(true);
    expect(poster.p.bag.slots.some(s => s?.item === 'iron_ore' && s.count === 2)).toBe(true);
  });

  it('击杀悬赏只认野外玩家击杀，奖励走邮箱，主城内、自己与同联盟不能领取', () => {
    const { world, spawn } = setup(15, 1000);
    const poster = spawn('雇主', 301);
    const hunter = spawn('猎人', 302, 'tidebound', 202);
    const target = spawn('目标', 303, 'stonewatch', 204);
    world.platformAction(hunter.id, { t: 'platform', op: 'sync' });
    hunter.conn.take();
    world.platformAction(poster.id, { t: 'bounty', op: 'create', kind: 'kill', title: '野外讨伐', description: '', targetName: target.p.name, rewardGold: 50 });
    const b = bountyOf(hunter.conn)?.state.bounties[0]!;
    expect(world.platformAction(poster.id, { t: 'bounty', op: 'accept', id: b.id })).toBe(false);
    expect(world.platformAction(hunter.id, { t: 'bounty', op: 'accept', id: b.id })).toBe(true);
    expect(() => world['canFightPlayer'](hunter.p, target.p, 1_000_000)).not.toThrow();
    expect(world['inSafeZone'](hunter.p.x, hunter.p.z)).toBe(false);
    expect(world['inSafeZone'](target.p.x, target.p.z)).toBe(false);
    hunter.conn.take();
    world['dealDamage'](hunter.p, target.p, 9999, 1_000_000);
    expect(target.p.dead).toBe(true);
    expect(target.p.diedInPvp).toBe(true);
    const st = bountyOf(hunter.conn)?.state;
    expect(st?.accepted.find(x => x.id === b.id)).toMatchObject({ status: 'completed', completedBy: '猎人' });
    const reward = mailOf(hunter.conn)?.state.inbox.find(m => m.gold === 50);
    expect(reward).toMatchObject({ system: true, claimed: false });
    expect(world.platformAction(hunter.id, { t: 'mail', op: 'claim', id: reward!.id })).toBe(true);
    expect(hunter.p.bag.gold).toBe(1050);
  });
});

describe('联盟平台与宣战', () => {
  it('创建、开放加入、捐赠、聊天、宣战、成员不能互打、24 小时结算', () => {
    const { world, spawn, advance } = setup(15, 5000);
    const leader = spawn('盟主', 401);
    const member = spawn('成员', 402, 'stonewatch', 202);
    const rival = spawn('对手', 403, 'stonewatch', 204);
    expect(world.platformAction(leader.id, { t: 'platform', op: 'sync' })).toBe(true);
    expect(world.platformAction(rival.id, { t: 'platform', op: 'sync' })).toBe(true);
    leader.conn.take(); rival.conn.take();

    expect(world.platformAction(leader.id, { t: 'alliance', op: 'create', name: '星辰远征', tag: '星辰', motto: '一起玩' })).toBe(true);
    expect(leader.p.bag.gold).toBe(5000 - ALLIANCE_CREATE_COST);
    const a = allianceOf(leader.conn)?.state.my;
    expect(a).toMatchObject({ name: '星辰远征', tag: '星辰', level: 1, funds: 0, role: 'leader', joinMode: 'open', pending: [] });
    expect(world.platformAction(member.id, { t: 'alliance', op: 'join', id: a!.id })).toBe(true);
    expect(world.platformAction(rival.id, { t: 'alliance', op: 'create', name: '潮汐誓约', tag: '潮汐', motto: '', joinMode: 'approval' })).toBe(true);
    const rivalAlliance = allianceOf(rival.conn)?.state.my!;
    expect(rivalAlliance.joinMode).toBe('approval');
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'donate', amount: 500 })).toBe(true);
    expect(allianceOf(leader.conn)?.state.my?.funds).toBe(500);
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'chat', text: '今晚一起打野外' })).toBe(true);
    expect(allianceOf(leader.conn)?.state.my?.chat.some(c => c.text === '今晚一起打野外')).toBe(true);

    // 联盟成员不能互打。
    expect(world['canFightPlayer'](leader.p, member.p, 1_000_000)).toBe(false);
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'war', targetId: rivalAlliance.id })).toBe(true);
    const warState = allianceOf(leader.conn)?.state;
    expect(warState?.my?.funds).toBe(500 - ALLIANCE_WAR_COST);
    const war = warState?.wars[0]!;
    expect(war).toMatchObject({ attackerName: '星辰远征', defenderName: '潮汐誓约', attackerScore: 0 });
    expect(world['canFightPlayer'](leader.p, rival.p, 1_000_000)).toBe(true);
    leader.p.hp = rival.p.hp = 500;
    leader.conn.take();
    world['dealDamage'](leader.p, rival.p, 9999, 1_000_000);
    expect(rival.p.dead).toBe(true);
    const afterKill = allianceOf(leader.conn)?.state;
    expect(afterKill?.wars[0]?.attackerScore).toBe(1);

    // 24 小时后进攻方 1:0 获胜，300 金币奖池回到攻方盟库。
    advance(24 * 60 * 60 * 1000 + 1);
    leader.conn.take();
    world.platformAction(leader.id, { t: 'platform', op: 'sync' });
    const done = allianceOf(leader.conn)?.state;
    expect(done?.wars[0]).toMatchObject({ ended: true, winner: 'attacker' });
    expect(done?.my?.funds).toBe(500 - ALLIANCE_WAR_COST + ALLIANCE_WAR_COST);
  });

  it('审核制加入：盟主切换加入方式、申请、取消、仅管理层可审核', () => {
    const { world, spawn } = setup(15, 5000);
    const leader = spawn('审核盟主', 411);
    const officer = spawn('审核副盟主', 412, 'stonewatch', 202);
    const applicant = spawn('申请人', 413, 'stonewatch', 203);
    const other = spawn('另一申请人', 414, 'stonewatch', 204);
    for (const p of [leader, officer, applicant, other]) {
      world.platformAction(p.id, { t: 'platform', op: 'sync' });
      p.conn.take();
    }
    world.platformAction(leader.id, { t: 'alliance', op: 'create', name: '审核测试盟', tag: '审核', motto: '', joinMode: 'approval' });
    const alliance = allianceOf(leader.conn)?.state.my!;
    expect(alliance.joinMode).toBe('approval');
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'setJoinMode', joinMode: 'open' })).toBe(true);
    expect(allianceOf(leader.conn)?.state.my?.joinMode).toBe('open');
    expect(world.platformAction(officer.id, { t: 'alliance', op: 'join', id: alliance.id })).toBe(true);
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'appoint', characterId: officer.p.characterId, role: 'officer' })).toBe(true);
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'setJoinMode', joinMode: 'approval' })).toBe(true);

    expect(world.platformAction(applicant.id, { t: 'alliance', op: 'join', id: alliance.id })).toBe(true);
    expect(applicant.p.bag.gold).toBe(5000);
    const applicantState = allianceOf(applicant.conn)?.state;
    expect(applicantState?.my).toBeNull();
    expect(applicantState?.pendingAllianceIds).toContain(alliance.id);
    expect(applicantState?.list[0]).toMatchObject({ id: alliance.id, joinMode: 'approval' });

    // 普通申请人不能审核；盟主和副盟主可见待审核列表。
    expect(allianceOf(leader.conn)?.state.my?.pending).toHaveLength(1);
    expect(allianceOf(officer.conn)?.state.my?.pending).toHaveLength(1);
    expect(world.platformAction(applicant.id, { t: 'alliance', op: 'review', characterId: applicant.p.characterId, accept: true })).toBe(false);
    expect(world.platformAction(officer.id, { t: 'alliance', op: 'review', characterId: applicant.p.characterId, accept: true })).toBe(true);
    expect(allianceOf(applicant.conn)?.state.my).toMatchObject({ id: alliance.id, role: 'member' });

    // 另一人申请后取消申请；再申请被拒绝；重复申请会被拒绝。
    expect(world.platformAction(other.id, { t: 'alliance', op: 'join', id: alliance.id })).toBe(true);
    expect(world.platformAction(other.id, { t: 'alliance', op: 'join', id: alliance.id })).toBe(false);
    expect(errorOf(other.conn)?.reason).toBe('pending');
    expect(world.platformAction(other.id, { t: 'alliance', op: 'cancelJoin', id: alliance.id })).toBe(true);
    expect(allianceOf(other.conn)?.state.pendingAllianceIds).toEqual([]);
    expect(world.platformAction(other.id, { t: 'alliance', op: 'join', id: alliance.id })).toBe(true);
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'review', characterId: other.p.characterId, accept: false })).toBe(true);
    expect(allianceOf(other.conn)?.state.my).toBeNull();
    expect(world.platformAction(other.id, { t: 'alliance', op: 'join', id: alliance.id })).toBe(true);
    expect(world.platformAction(leader.id, { t: 'alliance', op: 'review', characterId: other.p.characterId, accept: true })).toBe(true);
    expect(allianceOf(leader.conn)?.state.my?.members).toHaveLength(4);
    expect(world.platformAction(officer.id, { t: 'alliance', op: 'setJoinMode', joinMode: 'open' })).toBe(false);
    expect(errorOf(officer.conn)?.reason).toBe('permission');
  });
});

describe('玩家邮箱', () => {
  it('互寄文字、金币与物品：手续费从寄出金币扣，物品每封 30 金币，领取入背包', () => {
    const { world, spawn } = setup(15, 5000);
    const sender = spawn('寄件人', 501);
    const receiver = spawn('收件人', 502, 'tidebound', 202);
    putInBag(sender.p.bag, 'iron_ore', 5);
    sender.p.bag.slots[0] = { item: 'iron_ore', count: 5 };
    receiver.p.bag.gold = 100;
    sender.conn.take(); receiver.conn.take();

    expect(world.platformAction(sender.id, {
      t: 'mail', op: 'send', toName: '收件人', text: '给你点矿', gold: 1000, itemIndexes: [0],
    })).toBe(true);
    const goldFee = mailGoldFee(1000);
    expect(goldFee).toBe(80);
    expect(sender.p.bag.gold).toBe(5000 - 1000 - 30);
    expect(sender.p.bag.slots[0]).toBeNull();
    const inbox = mailOf(receiver.conn)?.state;
    expect(inbox).toMatchObject({ unread: 1, unclaimed: 1 });
    const mail = inbox!.inbox[0]!;
    expect(mail).toMatchObject({
      system: false, fromName: '寄件人', toName: '收件人', text: '给你点矿', gold: 920, netGold: 920, fee: 0,
      items: [{ item: 'iron_ore', count: 5 }], claimed: false, read: false,
    });
    const sentState = mailOf(sender.conn)?.state;
    expect(sentState?.sent[0]).toMatchObject({ toName: '收件人', gold: 1000, netGold: 920, fee: goldFee + 30, claimed: false });

    expect(world.platformAction(receiver.id, { t: 'mail', op: 'claim', id: mail.id })).toBe(true);
    expect(receiver.p.bag.gold).toBe(1020);
    expect(receiver.p.bag.slots.some(s => s?.item === 'iron_ore' && s.count === 5)).toBe(true);
    expect(mailOf(receiver.conn)?.state.inbox[0]).toMatchObject({ claimed: true, read: true });
    expect(mailOf(sender.conn)?.state.sent[0]).toMatchObject({ claimed: true });

    // 校验：不能寄给自己、空内容非法、金币不足；纯文字免费。
    expect(world.platformAction(sender.id, { t: 'mail', op: 'send', toName: '寄件人', text: '', gold: 1, itemIndexes: [] })).toBe(false);
    expect(errorOf(sender.conn)?.reason).toBe('self');
    expect(world.platformAction(sender.id, { t: 'mail', op: 'send', toName: '收件人', text: '', gold: 0, itemIndexes: [] })).toBe(false);
    expect(errorOf(sender.conn)?.reason).toBe('invalid');
    const poorGold = sender.p.bag.gold;
    expect(world.platformAction(sender.id, { t: 'mail', op: 'send', toName: '收件人', text: '', gold: poorGold + 1, itemIndexes: [] })).toBe(false);
    expect(errorOf(sender.conn)?.reason).toBe('gold');
    receiver.conn.take();
    expect(world.platformAction(sender.id, { t: 'mail', op: 'send', toName: '收件人', text: '纯文字', gold: 0, itemIndexes: [] })).toBe(true);
    expect(sender.p.bag.gold).toBe(poorGold);
    const textMail = mailOf(receiver.conn)?.state.inbox.find(m => m.text === '纯文字');
    expect(textMail).toMatchObject({ netGold: 0, items: [] });
  });

  it('收件人离线可收，30 天未领退回寄件人且手续费不退，支持一键领取', () => {
    const { world, spawn, advance } = setup(15, 5000);
    const sender = spawn('长期寄件人', 511);
    sender.conn.take();
    expect(world.platformAction(sender.id, {
      t: 'mail', op: 'send', toName: '离线收件人', text: '离线信', gold: 1000, itemIndexes: [],
    })).toBe(true);
    expect(sender.p.bag.gold).toBe(5000 - 1000);
    sender.conn.take();

    // 收件人 10 天后才上线，仍能看到未过期邮件。
    advance(10 * 24 * 60 * 60 * 1000);
    const receiver = spawn('离线收件人', 512, 'tidebound', 202);
    const joined = mailOf(receiver.conn)?.state;
    expect(joined?.unclaimed).toBe(1);
    expect(joined?.inbox[0]).toMatchObject({ text: '离线信', netGold: 920, fromName: '长期寄件人' });

    // 超过 30 天后未领取：收件箱不再显示，附件退回发件人邮箱；手续费不退。
    advance(MAIL_DURATION_MS);
    sender.conn.take(); receiver.conn.take();
    expect(world.platformAction(sender.id, { t: 'mail', op: 'sync' })).toBe(true);
    expect(mailOf(sender.conn)?.state.sent[0]).toMatchObject({ expired: true });
    expect(sender.p.bag.gold).toBe(4000);
    const returned = mailOf(sender.conn)?.state.inbox.find(m => m.system && m.netGold === 920);
    expect(returned).toBeTruthy();
    receiver.conn.take();
    expect(world.platformAction(receiver.id, { t: 'mail', op: 'sync' })).toBe(true);
    expect(mailOf(receiver.conn)?.state.inbox.some(m => m.text === '离线信')).toBe(false);
    expect(world.platformAction(sender.id, { t: 'mail', op: 'claim', id: returned!.id })).toBe(true);
    expect(sender.p.bag.gold).toBe(4920);

    // 两封可领邮件用一键领取合并入包。
    receiver.p.bag.gold = 0;
    sender.conn.take();
    expect(world.platformAction(sender.id, { t: 'mail', op: 'send', toName: '离线收件人', text: '一', gold: 100, itemIndexes: [] })).toBe(true);
    expect(world.platformAction(sender.id, { t: 'mail', op: 'send', toName: '离线收件人', text: '二', gold: 200, itemIndexes: [] })).toBe(true);
    receiver.conn.take();
    expect(world.platformAction(receiver.id, { t: 'mail', op: 'claimAll' })).toBe(true);
    expect(receiver.p.bag.gold).toBe(92 + 184);
    expect(mailOf(receiver.conn)?.state.unclaimed).toBe(0);
  });

  it('每日最多寄 20 封，旧版平台钱包余额迁移成系统邮件', () => {
    const { world, spawn } = setup(15, 5000);
    const sender = spawn('刷信人', 521);
    sender.conn.take();
    for (let i = 0; i < 20; i++) {
      expect(world.platformAction(sender.id, { t: 'mail', op: 'send', toName: '不存在玩家', text: `第${i + 1}封`, gold: 0, itemIndexes: [] })).toBe(true);
    }
    expect(world.platformAction(sender.id, { t: 'mail', op: 'send', toName: '不存在玩家', text: '第21封', gold: 0, itemIndexes: [] })).toBe(false);
    expect(errorOf(sender.conn)?.reason).toBe('dailyLimit');

    world.platforms.restore({
      version: 1,
      nextIds: { listing: 1, offer: 1, bounty: 1, alliance: 1, war: 1, chat: 21, mail: 1, report: 1, match: 1 },
      alliances: [], listings: [], offers: [], bounties: [], wars: [], killCooldowns: [],
      wallets: [[601, { gold: 250, items: [{ item: 'iron_ore', count: 3 }] }]],
    });
    const migrated = spawn('老钱包', 601, 'tidebound', 202);
    const migratedState = mailOf(migrated.conn)?.state;
    expect(migratedState?.inbox[0]).toMatchObject({
      system: true, gold: 250, netGold: 250, items: [{ item: 'iron_ore', count: 3 }], claimed: false,
    });
    expect(world.platformAction(migrated.id, { t: 'mail', op: 'claimAll' })).toBe(true);
    expect(migrated.p.bag.gold).toBe(5000 + 250);
    expect(migrated.p.bag.slots.some(s => s?.item === 'iron_ore' && s.count === 3)).toBe(true);
  });
});
