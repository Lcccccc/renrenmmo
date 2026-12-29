import { describe, expect, it } from 'vitest';
import {
  APPEARANCE_CHANGE_COOLDOWN_MS,
  defaultAppearance,
  emptyMap,
  villagePosition,
} from '@mmo/shared';
import type { Appearance, ServerMsg } from '@mmo/shared';
import { CharacterStore } from '../src/characters';
import { World } from '../src/world';

function recorder() {
  const messages: ServerMsg[] = [];
  return { messages, conn: { send: (message: ServerMsg) => messages.push(message) } };
}

describe('游戏内修改人物造型', () => {
  it('只改肤色也广播、保存和冷却，旧客户端修改模型不覆盖已存肤色', () => {
    const saved: Appearance[] = [];
    const world = new World(emptyMap(256), () => 0.5, {
      save() {}, transfer() {}, appearance(_id, appearance) { saved.push({ ...appearance }); },
    });
    const home = villagePosition(world.map.size, 'stonewatch');
    const self = recorder(), observer = recorder();
    const appearance = defaultAppearance('male');
    const id = world.join('肤色', self.conn, 0, home, undefined, {}, null,
      { characterId: 31, faction: 'stonewatch', appearance });
    world.join('旁观', observer.conn, 0, home, undefined, {}, null,
      { characterId: 32, faction: 'stonewatch', appearance });
    const next = { ...appearance, skinTone: 'skin-8' } as const;
    expect(world.changeAppearance(id, next, 100)).toBe(true);
    expect(observer.messages).toContainEqual({ t: 'appearance', id, appearance: next });
    expect(saved).toEqual([next]);
    expect(world.changeAppearance(id, { ...next, skinTone: 'skin-1' }, 101)).toBe(false);
    expect(self.messages.at(-1)).toMatchObject({ t: 'appearanceError', reason: 'cooldown' });
    // 相同造型的旧请求仍可幂等确认，但不能重置皮肤。
    expect(world.changeAppearance(id, appearance, 102)).toBe(true);
    expect(self.messages.at(-1)).toEqual({ t: 'appearance', id, appearance: next });
    const female = defaultAppearance('female');
    expect(world.changeAppearance(id, female, 100 + APPEARANCE_CHANGE_COOLDOWN_MS)).toBe(true);
    expect(saved.at(-1)).toEqual({ ...female, skinTone: 'skin-8' });
    expect(female.skinTone).toBeUndefined();
    const newcomer = recorder();
    world.join('后来者', newcomer.conn, 20000, home);
    expect(newcomer.messages.some(msg => msg.t === 'enter' && msg.entities.some(entity =>
      entity.id === id && entity.kind === 'player' && entity.appearance?.skinTone === 'skin-8'))).toBe(true);
  });
  it('只在己方村庄站定时生效，可靠广播、持久化并限制频率', () => {
    const saved: Array<{ id: number; appearance: Appearance }> = [];
    const world = new World(emptyMap(256), () => 0.5, {
      save() {},
      appearance(id, appearance) { saved.push({ id, appearance: { ...appearance } }); },
      transfer() {},
    });
    const home = villagePosition(world.map.size, 'stonewatch');
    const self = recorder();
    const observer = recorder();
    const profile = { characterId: 11, faction: 'stonewatch' as const, appearance: defaultAppearance('male') };
    const id = world.join('换装者', self.conn, 0, home, undefined, {}, null, profile);
    world.join('旁观者', observer.conn, 0, { x: home.x + 1, z: home.z }, undefined, {}, null,
      { ...profile, characterId: 12 });
    self.messages.length = observer.messages.length = 0;

    const next = defaultAppearance('female', 'regular');
    expect(world.changeAppearance(id, next, 100)).toBe(true);
    expect(self.messages).toContainEqual({ t: 'appearance', id, appearance: next });
    expect(observer.messages).toContainEqual({ t: 'appearance', id, appearance: next });
    expect(saved).toEqual([{ id: 11, appearance: next }]);

    self.messages.length = observer.messages.length = 0;
    expect(world.changeAppearance(id, next, 101)).toBe(true);
    expect(self.messages).toEqual([{ t: 'appearance', id, appearance: next }]);
    expect(observer.messages).toEqual([]);
    expect(saved).toHaveLength(1);

    const later = { model: 'female', body: 'regular', hair: 'buns' } as const;
    expect(world.changeAppearance(id, later, 102)).toBe(false);
    expect(self.messages.at(-1)).toEqual({
      t: 'appearanceError', reason: 'cooldown', retryMs: APPEARANCE_CHANGE_COOLDOWN_MS - 2,
    });
    expect(world.changeAppearance(id, later, 100 + APPEARANCE_CHANGE_COOLDOWN_MS)).toBe(true);

    expect(world.moveTo(id, home.x + 2, home.z)).toBe(true);
    expect(world.changeAppearance(id, next, 200 + APPEARANCE_CHANGE_COOLDOWN_MS)).toBe(false);
    expect(self.messages.at(-1)).toEqual({ t: 'appearanceError', reason: 'unavailable' });
  });

  it('在敌方村庄和不兼容发型都不能修改', () => {
    const world = new World(emptyMap(256));
    const conn = recorder();
    const away = villagePosition(world.map.size, 'tidebound');
    const id = world.join('访客', conn.conn, 0, away, undefined, {}, null, {
      characterId: 21,
      faction: 'stonewatch',
      appearance: defaultAppearance('male'),
    });
    conn.messages.length = 0;
    expect(world.changeAppearance(id, defaultAppearance('female'), 1)).toBe(false);
    expect(world.changeAppearance(id, { model: 'male', body: 'teen', hair: 'beard' }, 2)).toBe(false);
    expect(conn.messages).toEqual([
      { t: 'appearanceError', reason: 'unavailable' },
      { t: 'appearanceError', reason: 'unavailable' },
    ]);
  });
});

describe('人物造型延迟写回', () => {
  it('读取时覆盖数据库旧值，失败后重试且保留期间到达的最新造型', async () => {
    let stored = defaultAppearance('male');
    let fail = true;
    const writes: Appearance[][] = [];
    const store = new CharacterStore({
      async query(sql, params) {
        if (sql.startsWith('SELECT')) return { rows: [{
          x: 10, z: 10, hp: 100, items: {}, weapon: null, talent_spec: null, talent_investment: {}, talent_revision: 0,
          faction: 'stonewatch', appearance: stored,
        }] };
        const appearances = (params[1] as string[]).map((value) => JSON.parse(value) as Appearance);
        writes.push(appearances);
        if (fail) {
          fail = false;
          throw new Error('数据库暂时不可用');
        }
        stored = appearances[0];
        return { rows: [] };
      },
    });
    const first = defaultAppearance('female', 'regular');
    const latest = { model: 'female', body: 'regular', hair: 'buns', skinTone: 'skin-8' } as const;
    store.markAppearance(7, first);
    expect(await store.load(7)).toMatchObject({ profile: { faction: 'stonewatch', appearance: first } });
    await expect(store.flush()).rejects.toThrow('数据库暂时不可用');
    store.markAppearance(7, latest);
    await store.flush();
    expect(writes).toEqual([[first], [latest]]);
    expect(store.pendingCount).toBe(0);
    expect(await store.load(7)).toMatchObject({ profile: { faction: 'stonewatch', appearance: latest } });
  });
});
