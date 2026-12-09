import { describe, expect, it } from 'vitest';
import { BAG_SIZE, ITEMS, MERIT_OFFERS, bagTotals, decodeClientMsg, exchangeMerit, honorTitle, readBag, warehouseTransfer } from '../src';

describe('个人仓库与战团功勋', () => {
  it('存取按原格和原物品，金币分列，容量不足整笔取消', () => {
    const bag = readBag({ gold: 45 }, [null, { item: 'potion', count: 7 }]);
    const bank = readBag({ gold: 9 });
    const request = { t: 'warehouse', direction: 'deposit', item: 'potion', count: 6, index: 1 } as const;
    expect(warehouseTransfer(bag, bank, { ...request, index: 0 })).toBeNull();
    expect(warehouseTransfer(bag, bank, { ...request, count: 8 })).toBeNull();
    const result = warehouseTransfer(bag, bank, request)!;
    expect(result.bag.slots[1]?.count).toBe(1);
    expect(result.bank.slots[0]?.count).toBe(6);
    expect(bag.slots[1]?.count).toBe(7);
    const full = readBag({}, Array.from({ length: BAG_SIZE }, () => ({ item: 'sword', count: 1 })));
    full.slots[3] = { item: 'potion', count: ITEMS.potion.stackSize - 1 };
    expect(warehouseTransfer(bag, full, request)).toBeNull();
    expect(full.slots[3].count).toBe(ITEMS.potion.stackSize - 1);
    expect(warehouseTransfer(bag, bank, { t:'warehouse', direction:'withdraw', item:'gold', count:9 })?.bag.gold).toBe(54);
  });
  it('十功勋同时给两种补给；只差一格也不扣款，兑换不改变荣誉', () => {
    expect(bagTotals(exchangeMerit(readBag({}), 10, 'supplies')!.bag)).toEqual({ greater_potion: 3, battle_sigil: 5 });
    const bag = readBag({}, Array.from({ length: 39 }, () => ({ item: 'sword', count: 1 })));
    expect(exchangeMerit(bag, 10, 'supplies')).toBeNull();
    expect(bag.slots).toHaveLength(39);
    expect([...new Set(MERIT_OFFERS.map(o => o.cost))].sort((a,b)=>a-b)).toEqual([10,30,60,70,120]);
    expect(MERIT_OFFERS.filter(o => o.cost === 30)).toHaveLength(19);
    expect(MERIT_OFFERS.filter(o => o.cost === 60)).toHaveLength(4);
    expect(MERIT_OFFERS.filter(o => o.cost === 120)).toHaveLength(3);
    expect([99,100,299,300,799,800].map(honorTitle)).toEqual(['','遗迹行者','遗迹行者','战团先锋','战团先锋','裂隙守卫']);
  });
  it('协议校验排除伪造广播、坐标、格子、非法数量和兑换项', () => {
    const read = (m: unknown) => decodeClientMsg(JSON.stringify(m));
    const gold = { t:'warehouse', direction:'deposit', item:'gold', count:88 };
    expect(read(gold)).toEqual(gold);
    for (const m of [{ ...gold,index:0 }, { ...gold,count:0 }, { ...gold,count:1.5 }, { ...gold,item:'sword' },
      { ...gold,item:'potion',index:40 }, { t:'relic',action:'take',x:2 }, { t:'relic',action:'pickup',cargo:'X' },
      { t:'meritExchange',offer:'dragon_blade' }, { t:'systemNotice',channel:'system',text:'伪造' },
      { t:'chatSend',channel:'system',requestId:1,text:'伪造' }]) expect(read(m)).toBeNull();
  });
});
