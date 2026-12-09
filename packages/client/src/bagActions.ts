import { canEquipClass, bagRoom, bagTotals, ITEMS, prepareEquipFromBag, sellProblem } from '@mmo/shared';
import type { CharacterClass, AffixMap, Bag, Equipment, EquipSlot, ItemId } from '@mmo/shared';

export type BagActionId = 'detail' | 'equip' | 'use' | 'sell' | 'move' | 'unequip' | 'discard' | 'shortcut';
export interface BagAction {
  id: BagActionId;
  label: string;
  enabled: boolean;
  reason?: string;
}

function action(id: BagActionId, label: string, enabled = true, reason?: string): BagAction {
  return { id, label, enabled, ...(!enabled && reason ? { reason } : {}) };
}

export function itemContextActions(options: {
  classId?: CharacterClass;
  bag: Bag;
  gear: Equipment;
  item: ItemId;
  alive: boolean;
  canUse: boolean;
  canUseReason?: string;
  trading: boolean;
  moveMode?: boolean;
  affixes?: AffixMap;
}): BagAction[] {
  const { bag, gear, item, alive, canUse, canUseReason, trading, moveMode = false, affixes = {} } = options;
  const def = ITEMS[item];
  const actions: BagAction[] = [];
  if (def.slot) {
    const allowed = canEquipClass(options.classId ?? 'adventurer', item);
    const same = gear[def.slot] === item;
    const room = !!prepareEquipFromBag(bag, gear, affixes, item);
    actions.push(action('equip', '穿戴', alive && allowed && !same && room,
      !allowed ? '当前职业不可穿戴' : !alive ? '倒地时不能换装' : same ? '已装备同款' : '背包空间不足，无法收回互斥装备'));
  } else if (def.usable) {
    actions.push(action('use', '使用', alive && canUse, !alive ? '倒地时不能使用' : canUseReason ?? '当前无法使用'));
  }
  if (def.usable) actions.push(action('shortcut', '放入快捷栏'));
  if (trading && def.sellPrice !== undefined) {
    const problem = sellProblem(bagTotals(bag), item, 1);
    const reason = !alive ? '倒地时不能出售' : problem === 'full' ? '金币已满' : problem ? '当前不能出售' : undefined;
    actions.push(action('sell', '出售 1 件', alive && problem === null, reason));
  }
  actions.push(action('detail', '查看详情'));
  actions.push(action('move', '调整位置', alive, '倒地时不能整理'));
  if (item !== 'gold' && def.discardable !== false) actions.push(action('discard', '丢弃…', alive && !moveMode,
    !alive ? '倒地时不能丢弃' : '请先完成位置调整'));
  return actions;
}

export function equipmentContextActions(options: {
  bag: Bag;
  gear: Equipment;
  slot: EquipSlot;
  alive: boolean;
}): BagAction[] {
  const item = options.gear[options.slot];
  if (!item) return [];
  const room = bagRoom(options.bag, item) > 0;
  return [
    action('unequip', '卸下', options.alive && room, !options.alive ? '倒地时不能换装' : '背包已满'),
    action('detail', '查看详情'),
  ];
}
