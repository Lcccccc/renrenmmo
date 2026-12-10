import { describe, expect, it } from 'vitest';
import { distanceVolume, HEARING_DISTANCE, inventoryFeedbackDelta, inventorySound, SoundThrottle } from '../src/sound';

describe('distanceVolume', () => {
  it('脚边最响，越远越小，到听不见的距离正好是 0', () => {
    expect(distanceVolume(0)).toBe(1);
    let last = 1;
    for (let d = 1; d < HEARING_DISTANCE; d++) {
      const v = distanceVolume(d);
      expect(v).toBeLessThan(last);
      expect(v).toBeGreaterThan(0);
      last = v;
    }
    expect(distanceVolume(HEARING_DISTANCE)).toBe(0);
    expect(distanceVolume(HEARING_DISTANCE + 50)).toBe(0);
    // 快到边上时已经很小了，声音不是突然消失的。
    expect(distanceVolume(HEARING_DISTANCE - 1)).toBeLessThan(0.01);
  });

  it('距离不是有效的数时不出声', () => {
    expect(distanceVolume(Number.NaN)).toBe(0);
    expect(distanceVolume(Infinity)).toBe(0);
    expect(distanceVolume(-1)).toBe(1);
  });
});

describe('inventorySound', () => {
  it('仓库存药和取药不触发饮用冷却或拾取反馈，同批真正变化仍保留', () => {
    const deposit = { item: 'potion', amount: -1 } as const;
    const withdraw = { item: 'potion', amount: 1 } as const;
    expect(inventorySound({ potion: 2 }, {}, { potion: 1 }, {}, undefined, deposit)).toBeNull();
    expect(inventorySound({ potion: 1 }, {}, { potion: 2 }, {}, undefined, withdraw)).toBeNull();
    expect(inventorySound({ potion: 2 }, {}, { potion: 2 }, {}, undefined, deposit)).toBe('pickup');
    expect(inventorySound({ potion: 2 }, {}, {}, {}, undefined, deposit)).toBe('drink');
    expect(inventoryFeedbackDelta({ potion: 1 }, { potion: 2 }, 'potion', withdraw)).toBe(0);
    expect(inventoryFeedbackDelta({ potion: 2 }, { potion: 2 }, 'potion', deposit)).toBe(1);
  });
  it('仓库金币存取与扩容不冒充捡金币或买卖，同批真正拾取仍有反馈', () => {
    expect(inventorySound({ gold: 100 }, {}, { gold: 70 }, {}, undefined,
      { item: 'gold', amount: -30 })).toBeNull();
    expect(inventorySound({ gold: 70 }, {}, { gold: 100 }, {}, undefined,
      { item: 'gold', amount: 30 })).toBeNull();
    expect(inventorySound({ gold: 200 }, {}, { gold: 100, potion: 1 }, {}, undefined,
      { item: 'gold', amount: -100 })).toBe('pickup');
    expect(inventoryFeedbackDelta({ gold: 70 }, { gold: 100 }, 'gold', { item: 'gold', amount: 30 })).toBe(0);
  });
  it('确认丢弃药水不当成饮用，实际使用或额外拾取仍有反馈', () => {
    const discarded = { item: 'potion', count: 2 } as const;
    expect(inventorySound({ potion: 3 }, {}, { potion: 1 }, {}, discarded)).toBeNull();
    expect(inventorySound({ potion: 3 }, {}, {}, {}, discarded)).toBe('drink');
    expect(inventorySound({ potion: 3 }, {}, { potion: 1, sword: 1 }, {}, discarded)).toBe('pickup');
    expect(inventorySound({ potion: 3 }, {}, { potion: 2 }, {})).toBe('drink');
  });
  it('捡到金币是金币声，捡到别的东西是拾取声；金币和别的一起捡到时响金币声', () => {
    expect(inventorySound({ gold: 3 }, null, { gold: 8 }, null)).toBe('coin');
    expect(inventorySound({}, null, { gold: 5 }, null)).toBe('coin');
    expect(inventorySound({ gold: 3 }, null, { gold: 3, potion: 1 }, null)).toBe('pickup');
    expect(inventorySound({ gold: 3 }, 'sword', { gold: 3, sword: 1 }, 'sword')).toBe('pickup');
    expect(inventorySound({ gold: 3 }, null, { gold: 9, potion: 1 }, null)).toBe('coin');
  });

  it('喝掉药水是喝药的声音', () => {
    expect(inventorySound({ gold: 3, potion: 2 }, null, { gold: 3, potion: 1 }, null)).toBe('drink');
    expect(inventorySound({ potion: 1 }, 'sword', {}, 'sword')).toBe('drink');
  });

  it('买和卖都是硬币的声音', () => {
    expect(inventorySound({ gold: 40 }, null, { gold: 25, potion: 1 }, null)).toBe('trade');
    expect(inventorySound({ gold: 100 }, null, { sword: 1 }, null)).toBe('trade');
    expect(inventorySound({ gold: 3, potion: 2 }, null, { gold: 8, potion: 1 }, null)).toBe('trade');
    expect(inventorySound({ sword: 2 }, 'sword', { gold: 50 }, 'sword')).toBe('trade');
  });

  it('装备盾甲和试穿后的交换不触发拾取；两种新补给共用治疗反馈', () => {
    expect(inventorySound({ shield_3: 1 }, { offHand: 'shield_1' }, { shield_1: 1 }, { offHand: 'shield_3' })).toBeNull();
    expect(inventorySound({ bandage: 2 }, {}, { bandage: 1 }, {})).toBe('drink');
    expect(inventorySound({ fire_resist_potion: 1 }, {}, {}, {})).toBe('drink');
    expect(inventorySound({ treasure_scroll: 1 }, {}, {}, {})).toBeNull();
    expect(inventorySound({ greater_potion: 1 }, {}, { gold: 14 }, {})).toBe('trade');
  });

  it('装备、卸下和没有变化时不响（换装声跟随 equipment 消息）', () => {
    expect(inventorySound({ gold: 3, sword: 1 }, null, { gold: 3 }, 'sword')).toBeNull();
    expect(inventorySound({ gold: 3 }, 'sword', { gold: 3, sword: 1 }, null)).toBeNull();
    expect(inventorySound({ gold: 3, potion: 1 }, null, { gold: 3, potion: 1 }, null)).toBeNull();
    expect(inventorySound({}, null, {}, null)).toBeNull();
  });
});

describe('SoundThrottle', () => {
  it('同一种声音挨得太近时只响第一下，隔开之后又能响；不同的声音互不影响', () => {
    const throttle = new SoundThrottle();
    expect(throttle.tryStart('punch', 1000)).toBe(true);
    expect(throttle.tryStart('punch', 1010)).toBe(false);
    expect(throttle.tryStart('claw', 1010)).toBe(true);
    expect(throttle.tryStart('punch', 1060)).toBe(true);
  });

  it('刚响过的声音，更响的一下仍然放行：远处别人的一拳挡不住自己的一拳', () => {
    const throttle = new SoundThrottle();
    expect(throttle.tryStart('punch', 1000, 0.1)).toBe(true);
    expect(throttle.tryStart('punch', 1005, 0.1)).toBe(false);
    expect(throttle.tryStart('punch', 1010, 1)).toBe(true);
    // 自己的已经响了，同样响或者更轻的不再放行。
    expect(throttle.tryStart('punch', 1015, 1)).toBe(false);
    expect(throttle.tryStart('punch', 1020, 0.5)).toBe(false);
    // 间隔从第一下算起，过了就恢复正常。
    expect(throttle.tryStart('punch', 1046, 0.1)).toBe(true);
  });

  it('同时响的声音有上限，响完的让出位置', () => {
    const throttle = new SoundThrottle();
    let started = 0;
    for (let i = 0; i < 40; i++) if (throttle.tryStart('step', i * 100)) started++;
    expect(started).toBeGreaterThan(4);
    expect(started).toBeLessThan(40);
    expect(throttle.tryStart('coin', 10000)).toBe(false);
    throttle.finish();
    expect(throttle.tryStart('coin', 10000)).toBe(true);
    expect(throttle.tryStart('click', 10000)).toBe(false);
    // 多调几次 finish 也不会让上限失效。
    for (let i = 0; i < 100; i++) throttle.finish();
    started = 0;
    for (let i = 0; i < 40; i++) if (throttle.tryStart('step', 20000 + i * 100)) started++;
    expect(started).toBeLessThan(40);
  });
});
