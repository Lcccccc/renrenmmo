import { describe, expect, it, vi } from 'vitest';
import { FORGE_RECIPES, prepareForge, readBag } from '@mmo/shared';
import type { Bag, ForgeRecipe } from '@mmo/shared';
import { InteractionView } from '../src/interactionView';

const recipe = FORGE_RECIPES.find(r => r.id === 'blade_2')!;
function setup() {
  const bag = readBag({ blade_1: 2, whetstone: 4, gold: 200 });
  const index = bag.slots.findIndex(s => s?.item === 'blade_1');
  const object = { id: 'forge_test', kind: 'forge', at: { x: 0, z: 0 }, faction: 'stonewatch' };
  const panel = { open: true, activity: vi.fn(), inventory: vi.fn(), feedback: vi.fn(), hide: vi.fn(), runes: vi.fn(), runeFeedback: vi.fn() };
  const send = vi.fn(), cue = vi.fn();
  const view: InteractionView = Object.create(InteractionView.prototype);
  Object.assign(view, {
    selected: object, bag, level: 10, forgeEligible: true, state: null, attempt: null, forgePhase: 'idle',
    forgeAwaitingInventory: false, pending: false, forgePanel: panel, send, cue,
    pouch: {}, offer: null, runePending: false, runePendingAt: 0,
    effects: { forge: vi.fn(), update: vi.fn() }, notify: vi.fn(), hint: { textContent: '' }, prompt: {},
    targets: [], batches: [], decorations: [], states: new Map(), notice: {}, nextFireSound: Infinity,
    action: {}, progress: {},
    hud: { setExternalPanel: vi.fn(), clearForgeReturn: vi.fn() },
  });
  const forge = (r: ForgeRecipe = recipe, slot = index) => Reflect.apply(Reflect.get(view, 'forge'), view, [r, slot]);
  const after = () => prepareForge(bag, 10, recipe.id, index, recipe.input).bag!;
  return { view, panel, send, cue, bag, index, forge, after };
}

describe('铁匠请求与权威确认', () => {
  it('连点只发一次，交互结束与背包发布之间仍锁住提交', () => {
    const { view, panel, send, cue, forge, after } = setup();
    forge(); forge();
    expect(send).toHaveBeenCalledTimes(1);
    expect(panel.activity).toHaveBeenLastCalledWith('confirming', false);
    view.receive({ objectId: 'forge_test', phase: 'settling', until: 0 });
    view.receive(null);
    forge();
    expect(send).toHaveBeenCalledTimes(1);
    expect(cue).not.toHaveBeenCalled();
    expect(view.inventory(after())).toBe(true);
    expect(panel.activity).toHaveBeenLastCalledWith('idle', false);
    expect(panel.feedback).toHaveBeenLastCalledWith(expect.stringContaining('打造完成'), true);
    view.inventory(after());
    expect(cue).toHaveBeenCalledTimes(1);
    forge();
    expect(send).toHaveBeenCalledTimes(1); // 原格已经换成成品，旧点击不能重复消费。
  });
  it('失败保留库存且可以重新选择，未收到结果时更新背包不会提前解锁', () => {
    const { view, panel, send, forge, bag } = setup();
    forge();
    view.inventory(bag);
    forge();
    expect(send).toHaveBeenCalledTimes(1);
    view.error('materials');
    expect(panel.feedback).toHaveBeenLastCalledWith('打造材料不足', false);
    forge();
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('关闭面板不抹掉结算中的请求，迟到的成功仍只反馈一次', () => {
    const { view, panel, cue, forge, after } = setup();
    forge();
    view.close();
    panel.open = false;
    view.receive({ objectId: 'forge_test', phase: 'settling', until: 0 });
    view.receive(null);
    expect(view.inventory(after())).toBe(true);
    expect(cue).toHaveBeenCalledTimes(1);
  });
  it('事务合并产生不同库存时解除等待，不伪造成功声效', () => {
    const { view, panel, cue, forge, after } = setup();
    forge();
    view.receive({ objectId: 'forge_test', phase: 'settling', until: 0 });
    view.receive(null);
    const combined: Bag = { ...after(), gold: 101 };
    expect(view.inventory(combined)).toBe(false);
    expect(cue).not.toHaveBeenCalled();
    expect(panel.activity).toHaveBeenLastCalledWith('idle', false);
    expect(panel.feedback).toHaveBeenLastCalledWith('背包已更新，请核对装备与材料。', false);
  });
  it('PvP 丢失不能当作打造成功，普通库存同步不清除其他交互的等待', () => {
    const { view, cue, forge, after } = setup();
    forge();
    expect(view.inventory(after(), true)).toBe(false);
    expect(cue).not.toHaveBeenCalled();
    Reflect.set(view, 'pending', true);
    view.inventory(after());
    expect(Reflect.get(view, 'pending')).toBe(true);
  });
  it('超过确认时间也不重发、不解锁；后来的结算仍能正常完成', () => {
    const { view, panel, send, forge, after } = setup();
    forge();
    Reflect.set(view, 'pendingAt', performance.now() - 9000);
    view.update(0, 0, 0, .016, false, 'stonewatch', false);
    expect(panel.activity).toHaveBeenLastCalledWith('uncertain', false);
    forge();
    expect(send).toHaveBeenCalledTimes(1);
    view.receive({ objectId: 'forge_test', phase: 'settling', until: 0 });
    view.receive(null);
    expect(view.inventory(after())).toBe(true);
  });
  it('离开范围清掉背包返回入口，死亡后不再允许操作', () => {
    const { view, panel, send, forge } = setup();
    const hud = Reflect.get(view, 'hud');
    Reflect.set(view, 'returningFromBag', true);
    view.update(10, 0, 0, .016, false, 'stonewatch', false);
    expect(hud.clearForgeReturn).toHaveBeenCalled();
    expect(panel.hide).toHaveBeenCalled();
    forge();
    expect(send).not.toHaveBeenCalled();
    view.update(0, 0, 0, .016, true, 'stonewatch', false);
    expect(Reflect.get(view, 'selected')).toBeNull();
    expect(Reflect.get(view, 'returningFromBag')).toBe(false);
  });
});

describe('符文候选与三选一', () => {
  const roll = (view: InteractionView) => Reflect.apply(Reflect.get(view, 'rollRunes'), view, ['rune_rough']);
  const choose = (view: InteractionView, offerId: number, pick: number) =>
    Reflect.apply(Reflect.get(view, 'chooseRune'), view, [offerId, pick]);
  const candidates = [
    { kind: 'critRate', tier: 1 }, { kind: 'critDamage', tier: 1 }, { kind: 'lifesteal', tier: 1 },
  ] as const;

  it('连点只发一次，候选确认后才响；编号不符的保存不提交', () => {
    const { view, send, cue } = setup();
    roll(view); roll(view);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenLastCalledWith({ t: 'runeRoll', id: 'forge_test', recipe: 'rune_rough' });
    expect(cue).not.toHaveBeenCalled();
    view.runeOffer(7, 'rune_rough', candidates);
    expect(cue).toHaveBeenCalledTimes(1);
    choose(view, 6, 1);
    expect(send).toHaveBeenCalledTimes(1);
    choose(view, 7, 1);
    expect(send).toHaveBeenLastCalledWith({ t: 'runeChoose', offerId: 7, pick: 1 });
  });

  it('被拒绝后解除等待并说明原因；清空候选不响', () => {
    const { view, panel, send, cue } = setup();
    roll(view);
    view.runeError('materials');
    expect(panel.runeFeedback).toHaveBeenLastCalledWith('刻符文材料不足', false);
    roll(view);
    expect(send).toHaveBeenCalledTimes(2);
    view.runeOffer(7, 'rune_rough', candidates);
    view.runeOffer(0, '', []);
    expect(cue).toHaveBeenCalledTimes(1);
    expect(Reflect.get(view, 'offer')).toBeNull();
    view.runes({ critRate_1: 1 });
    expect(panel.runes).toHaveBeenLastCalledWith({ critRate_1: 1 }, null, false);
  });
});
