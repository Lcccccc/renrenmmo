import { ITEMS, isItemId, isSkillId } from '@mmo/shared';
import type { ItemId, SkillId } from '@mmo/shared';

export type ActionBinding = { kind: 'skill'; id: SkillId } | { kind: 'item'; id: ItemId };
export const ACTION_SLOT_COUNT = 10;
export const ACTION_DRAG_TYPE = 'application/x-renrenmmo-action';
export function defaultBindings(): (ActionBinding | null)[] {
  return [
    { kind: 'skill', id: 'chargedStrike' }, { kind: 'skill', id: 'guard' }, { kind: 'skill', id: 'battleFury' },
    { kind: 'item', id: 'potion' }, { kind: 'skill', id: 'dodge' }, { kind: 'skill', id: 'armorBreak' },
    { kind: 'skill', id: 'firstAid' }, { kind: 'skill', id: 'repel' }, null, null,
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
  return value.map(readBinding);
}
export function swapBindings(slots: (ActionBinding | null)[], from: number, to: number): void {
  if (![from, to].every(i => Number.isInteger(i) && i >= 0 && i < ACTION_SLOT_COUNT)) return;
  [slots[from], slots[to]] = [slots[to], slots[from]];
}
