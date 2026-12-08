import { ITEMS, isItemId, isSkillId } from '@mmo/shared';
import type { ItemId, SkillId } from '@mmo/shared';

export type ActionBinding = { kind: 'skill'; id: SkillId } | { kind: 'item'; id: ItemId };
export const ACTION_SLOT_COUNT = 10;
export const ACTION_DRAG_TYPE = 'application/x-renrenmmo-action';
export function defaultBindings(): (ActionBinding | null)[] {
  return [
    { kind: 'skill', id: 'chargedStrike' }, { kind: 'skill', id: 'guard' }, { kind: 'skill', id: 'battleFury' },
    { kind: 'item', id: 'potion' }, { kind: 'skill', id: 'dodge' }, { kind: 'skill', id: 'armorBreak' },
    null, { kind: 'skill', id: 'repel' }, { kind: 'skill', id: 'jump' }, null,
  ];
}
export function readBinding(value: unknown): ActionBinding | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (v.kind === 'skill' && isSkillId(v.id)) return { kind: 'skill', id: v.id };
  if (v.kind === 'item' && isItemId(v.id) && ITEMS[v.id].usable) return { kind: 'item', id: v.id };
  return null;
}
export function readBindings(value: unknown): (ActionBinding | null)[] {
  if (!Array.isArray(value) || value.length !== ACTION_SLOT_COUNT) return defaultBindings();
  const bindings = value.map(readBinding);
  // 已删除的急救会被 readBinding 转为空格；旧布局迁移仍须区分玩家主动清空的第 7 格。
  const previousDefaults = ['chargedStrike', 'guard', 'battleFury', 'potion', 'dodge', 'armorBreak', 'firstAid', 'repel'];
  if (previousDefaults.every((id, index) => index === 6
    ? value[index]?.kind === 'skill' && value[index].id === id
    : bindings[index]?.id === id) &&
    bindings[8] === null && bindings[9] === null) bindings[8] = { kind: 'skill', id: 'jump' };
  return bindings;
}
export function swapBindings(slots: (ActionBinding | null)[], from: number, to: number): void {
  if (![from, to].every(i => Number.isInteger(i) && i >= 0 && i < ACTION_SLOT_COUNT)) return;
  [slots[from], slots[to]] = [slots[to], slots[from]];
}
