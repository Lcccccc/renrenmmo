import { describe, expect, it } from 'vitest';
import {
  ALLIANCE_NAME_MAX, ALLIANCE_TAG_MAX, BOUNTY_DESC_MAX, BOUNTY_TITLE_MAX, MAIL_MAX_GOLD, MAIL_TEXT_MAX,
  cleanPlatformText, mailGoldFee, mailGoldNet, marketSellerIncome, marketTotalCost, readPlatformStack,
  validAllianceName, validAllianceTag, validPlatformPrice,
} from '../src/platforms';
import { decodeClientMsg } from '../src/protocol';

describe('平台共享规则', () => {
  it('交易行手续费和成交税分别由卖家与买家承担并向上取整', () => {
    expect(marketTotalCost(100)).toBe(102);
    expect(marketSellerIncome(100)).toBe(95);
    expect(marketTotalCost(1)).toBe(2);
    expect(marketSellerIncome(1)).toBe(0);
    expect(marketSellerIncome(99)).toBe(94);
  });

  it('邮箱手续费向上取整且净额不为负', () => {
    expect(mailGoldFee(1000)).toBe(80);
    expect(mailGoldNet(1000)).toBe(920);
    expect(mailGoldFee(1)).toBe(1);
    expect(mailGoldNet(1)).toBe(0);
    expect(mailGoldFee(10)).toBe(1);
    expect(mailGoldNet(10)).toBe(9);
    expect(mailGoldFee(0)).toBe(0);
  });

  it('联盟名称、简称和平台文本校验拒绝不可见字符与过长输入', () => {
    expect(validAllianceName('枢光远征')).toBe(true);
    expect(validAllianceName('a')).toBe(false);
    expect(validAllianceName('枢 光')).toBe(false);
    expect(Array.from('名'.repeat(ALLIANCE_NAME_MAX + 1)).length).toBeGreaterThan(ALLIANCE_NAME_MAX);
    expect(validAllianceName('名'.repeat(ALLIANCE_NAME_MAX + 1))).toBe(false);
    expect(validAllianceTag('星辰')).toBe(true);
    expect(validAllianceTag('星'.repeat(ALLIANCE_TAG_MAX + 1))).toBe(false);
    expect(validAllianceTag('A-1')).toBe(false);
    expect(cleanPlatformText('  你好\n世界  ', 20)).toBe('你好 世界');
    expect(cleanPlatformText('带\u202e方向符', 20)).toBeNull();
    expect(cleanPlatformText('', 20)).toBeNull();
    expect(validPlatformPrice(1)).toBe(true);
    expect(validPlatformPrice(0)).toBe(false);
    expect(validPlatformPrice(1.5)).toBe(false);
  });

  it('平台物品堆拒绝金币、符文掉落物和超量堆叠', () => {
    expect(readPlatformStack({ item: 'iron_ore', count: 10 })).toEqual({ item: 'iron_ore', count: 10 });
    expect(readPlatformStack({ item: 'gold', count: 1 })).toBeNull();
    expect(readPlatformStack({ item: 'iron_ore', count: 999 })).toBeNull();
    expect(readPlatformStack({ item: 'iron_ore', count: 1.5 })).toBeNull();
  });

  it('平台客户端消息严格校验字段与文本长度', () => {
    expect(decodeClientMsg(JSON.stringify({ t: 'market', op: 'list', index: 0, count: 1, price: 100 })))
      .toEqual({ t: 'market', op: 'list', index: 0, count: 1, price: 100 });
    expect(decodeClientMsg(JSON.stringify({ t: 'market', op: 'list', index: 0, count: 1, price: 0 }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({ t: 'market', op: 'buy', id: 2, extra: 1 }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({
      t: 'bounty', op: 'create', kind: 'kill', title: '讨伐', description: '', targetName: '对手', rewardGold: 50,
    }))?.t).toBe('bounty');
    expect(decodeClientMsg(JSON.stringify({
      t: 'bounty', op: 'create', kind: 'kill', title: '字'.repeat(BOUNTY_TITLE_MAX + 1), description: '', targetName: '对手', rewardGold: 50,
    }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({
      t: 'bounty', op: 'create', kind: 'collect', title: '收矿', description: '字'.repeat(BOUNTY_DESC_MAX + 1), item: 'iron_ore', required: 3, rewardGold: 50,
    }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({ t: 'alliance', op: 'join', id: 1 }))).toEqual({ t: 'alliance', op: 'join', id: 1 });
    expect(decodeClientMsg(JSON.stringify({ t: 'alliance', op: 'leave' }))).toEqual({ t: 'alliance', op: 'leave' });
    expect(decodeClientMsg(JSON.stringify({ t: 'alliance', op: 'chat', text: '' }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({ t: 'alliance', op: 'create', name: '测试盟', tag: '测试', joinMode: 'approval' })))
      .toEqual({ t: 'alliance', op: 'create', name: '测试盟', tag: '测试', motto: '', joinMode: 'approval' });
    expect(decodeClientMsg(JSON.stringify({ t: 'alliance', op: 'create', name: '测试盟', tag: '测试', motto: '', joinMode: 'open' })))
      .toEqual({ t: 'alliance', op: 'create', name: '测试盟', tag: '测试', motto: '', joinMode: 'open' });
    expect(decodeClientMsg(JSON.stringify({ t: 'alliance', op: 'create', name: '测试盟', tag: '测试', joinMode: 'other' }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({ t: 'alliance', op: 'cancelJoin', id: 3 }))).toEqual({ t: 'alliance', op: 'cancelJoin', id: 3 });
    expect(decodeClientMsg(JSON.stringify({ t: 'alliance', op: 'setJoinMode', joinMode: 'approval' })))
      .toEqual({ t: 'alliance', op: 'setJoinMode', joinMode: 'approval' });
    expect(decodeClientMsg(JSON.stringify({ t: 'alliance', op: 'review', characterId: 5, accept: true })))
      .toEqual({ t: 'alliance', op: 'review', characterId: 5, accept: true });
    expect(decodeClientMsg(JSON.stringify({ t: 'alliance', op: 'review', characterId: 5, accept: 'yes' }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({ t: 'platform', op: 'sync' }))).toEqual({ t: 'platform', op: 'sync' });
    expect(decodeClientMsg(JSON.stringify({ t: 'platform', op: 'claimItem', index: 79 }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({ t: 'mail', op: 'sync' }))).toEqual({ t: 'mail', op: 'sync' });
    expect(decodeClientMsg(JSON.stringify({ t: 'mail', op: 'claimAll' }))).toEqual({ t: 'mail', op: 'claimAll' });
    expect(decodeClientMsg(JSON.stringify({
      t: 'mail', op: 'send', toName: '收件人_1', text: '你好', gold: 1000, itemIndexes: [0, 39],
    }))).toEqual({
      t: 'mail', op: 'send', toName: '收件人_1', text: '你好', gold: 1000, itemIndexes: [0, 39],
    });
    expect(decodeClientMsg(JSON.stringify({
      t: 'mail', op: 'send', toName: '收件人', text: '', gold: 0, itemIndexes: [],
    }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({
      t: 'mail', op: 'send', toName: '收件人', text: '', gold: 0, itemIndexes: [0, 0],
    }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({
      t: 'mail', op: 'send', toName: '收件人', text: '', gold: 0, itemIndexes: [0, 1, 2, 3],
    }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({
      t: 'mail', op: 'send', toName: '收件人', text: '字'.repeat(MAIL_TEXT_MAX + 1), gold: 0, itemIndexes: [],
    }))).toBeNull();
    expect(decodeClientMsg(JSON.stringify({
      t: 'mail', op: 'send', toName: '收件人', text: '', gold: MAIL_MAX_GOLD + 1, itemIndexes: [],
    }))).toBeNull();
  });
});
