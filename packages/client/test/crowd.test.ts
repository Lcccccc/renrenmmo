import { expect, it } from 'vitest';
import { foregroundPlayers, installPlayerModels } from '../src/crowd';

it('拥挤时优先为选中者和攻击者逐帧播放动作，低画质有独立名额', () => {
  const people = Array.from({ length: 96 }, (_, id) => ({ id, distance2: id * id, pinned: id >= 94, foreground: id === 23 }));
  for (const low of [true, false]) {
    const ids = foregroundPlayers(people, low);
    expect(ids.size).toBe(low ? 12 : 24);
    expect([...ids]).toEqual(expect.arrayContaining([0, 94, 95]));
    expect(ids.has(50)).toBe(false);
  }
});

it('头顶信息与逐帧动画按角色间距和当前画质分配', () => {
  const people = [24, 30, 36, 40].map(id => ({ id, distance2: id ** 2, pinned: false, foreground: false }));
  expect([...foregroundPlayers(people, false)]).toEqual([24, 30, 36]);
  expect([...foregroundPlayers(people, true)]).toEqual([24]);
});

it.each([[false, 4], [true, 2]] as const)('96 人等到同一服装包时，高低画质分别限制每帧绑定件数（低画质 %s）', (low, limit) => {
  const bodies = new Set<number>(), slots = new Map<number, number>();
  let clothesReady = false;
  const remotes = new Map(Array.from({ length: 96 }, (_, id) => [id, {
    kind: 'player' as const,
    view: {
      installPendingOutfit() {
        if (bodies.has(id)) return false;
        bodies.add(id); return true;
      },
      installPendingEquipment(budget: number) {
        if (!clothesReady || !bodies.has(id)) return 0;
        const before = slots.get(id) ?? 0, count = Math.min(5 - before, budget);
        if (count) slots.set(id, before + count);
        return count;
      },
    },
  }] as const));
  const foreground = new Set([95, 94]);
  for (let i = 1; i <= 48; i++) {
    installPlayerModels(remotes, foreground, low);
    expect(bodies.size).toBe(i * 2);
  }
  expect([...bodies].slice(0, 2)).toEqual([95, 94]);
  clothesReady = true;
  for (let total = limit; total <= 480; total += limit) {
    installPlayerModels(remotes, foreground, low);
    expect([...slots.values()].reduce((a, b) => a + b, 0)).toBe(total);
  }
  expect([...slots.keys()].slice(0, 2)).toEqual([95, 94]);
  expect(slots.size).toBe(96);
});
