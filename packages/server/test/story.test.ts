import { describe, expect, it } from 'vitest';
import {
  defaultAppearance, emptyMap, FACTIONS, mentorPosition, readQuestState, STORY_CHAPTERS, TICK_MS,
  totalXpForLevel, villagePosition,
} from '@mmo/shared';
import type { Faction, Point, ServerMsg } from '@mmo/shared';
import { CharacterStore } from '../src/characters';
import type { CharacterState } from '../src/characters';
import { World } from '../src/world';

class Conn {
  readonly messages: ServerMsg[] = [];
  send(message: ServerMsg): void { this.messages.push(message); }
}

const profile = (faction: Faction = 'stonewatch', quests = readQuestState(undefined, 5)) => ({
  characterId: 77, faction, appearance: defaultAppearance('male'), xp: totalXpForLevel(5), quests,
});

class Sim {
  now = 0;
  constructor(readonly world: World) {}
  until(done: () => boolean, diagnostic?: () => unknown): void {
    const deadline = this.now + 60_000;
    do { this.now += TICK_MS; this.world.tick(this.now); } while (!done() && this.now < deadline);
    expect(done(), JSON.stringify(diagnostic?.())).toBe(true);
  }
  move(id: number, point: Point): void {
    this.world.setTarget(id, 0);
    this.world.moveTo(id, point.x, point.z, this.now);
    this.until(() => {
      const p = this.world.getPlayer(id)!;
      return !p.moving && Math.hypot(p.x - point.x, p.z - point.z) < .01;
    });
  }
}

describe('前两章服务器权威流程', () => {
  it.each(FACTIONS)('%s 接令、调查、真实讨伐、交付与重连后不会重复奖励', faction => {
    const map = emptyMap(256), saves: CharacterState[] = [];
    const world = new World(map, () => .9, {
      save(_id, state) { saves.push(state); }, transfer(_id, _state, _change, confirm) { confirm('test', 0); },
    });
    const sim = new Sim(world), conn = new Conn(), mentor = mentorPosition(map.size, faction);
    const id = world.join('调查员', conn, 0, mentor, undefined, { potion: 30 }, null,
      { ...profile(faction), equipment: { mainHand: 'blade_5', chest: 'plate_chest_2', legs: 'plate_legs_2' } });
    for (const chapter of [0, 1]) {
      const clue = world.storySites.find(s => s.faction === faction && s.clue === (chapter === 0 ? 'patrol' : 'water'))!;
      expect(world.claimStory(id, chapter)).toBe(false);
      expect(world.acceptStory(id, chapter)).toBe(true);
      expect(world.acceptStory(id, chapter)).toBe(false);
      sim.move(id, clue);
      expect(world.inspectStory(id, chapter, clue.id)).toBe(true);
      expect(world.inspectStory(id, chapter, clue.id)).toBe(false);
      expect(saves.at(-1)?.quests?.storyClues).toEqual([clue.clue]);
      sim.move(id, mentor);
      expect(world.claimStory(id, chapter)).toBe(false);
      const village = villagePosition(map.size, faction), field = { x: village.x - 26, z: village.z };
      sim.move(id, field);
      for (let i = 0; i < STORY_CHAPTERS[chapter].count; i++) {
        const monster = world.spawnMonster(field.x + 1.5, field.z, chapter === 0 ? 'wolf' : 'slime', 1);
        expect(world.setTarget(id, monster)).toBe(true);
        sim.until(() => world.getMonster(monster)!.dead, () => ({ chapter, i, player: world.getPlayer(id), monster: world.getMonster(monster) }));
        world.useItem(id, 'potion', sim.now);
      }
      expect(world.getPlayer(id)!.quests.storyCount).toBe(STORY_CHAPTERS[chapter].count);
      expect(world.claimStory(id, chapter)).toBe(false);
      sim.move(id, mentor);
      const before = world.getPlayer(id)!.xp;
      expect(world.claimStory(id, chapter)).toBe(true);
      expect(world.getPlayer(id)).toMatchObject({ xp: before + STORY_CHAPTERS[chapter].xp,
        quests: { storyChapter: chapter + 1, storyCount: 0, storyAccepted: false, storyClues: [] } });
      expect(world.claimStory(id, chapter)).toBe(false);
      expect(world.getPlayer(id)!.xp).toBe(before + STORY_CHAPTERS[chapter].xp);
    }
    const saved = saves.at(-1)!;
    world.leave(id);
    const restored = world.join('调查员', new Conn(), sim.now, mentor, undefined, saved.items, saved.weapon,
      { ...profile(faction, saved.quests), xp: saved.xp });
    expect(world.claimStory(restored, 1)).toBe(false);
    expect(world.getPlayer(restored)).toMatchObject({ xp: saved.xp, quests: { storyChapter: 2 } });
    expect(conn.messages.filter(m => m.t === 'quests').at(-1)).toMatchObject({ state: { storyChapter: 2 } });
  });

  it('拒绝未接令、错阵营、错章节、远程、移动中及重复的调查请求', () => {
    const map = emptyMap(256), world = new World(map), conn = new Conn(), sim = new Sim(world);
    const mentor = mentorPosition(map.size, 'stonewatch');
    const id = world.join('调查员', conn, 0, mentor, undefined, {}, null, profile());
    const patrol = world.storySites.find(s => s.id === 'story_stonewatch_patrol')!;
    expect(world.inspectStory(id, 0, patrol.id)).toBe(false);
    expect(world.acceptStory(id, 1)).toBe(false);
    expect(world.acceptStory(id, 0)).toBe(true);
    expect(world.inspectStory(id, 0, patrol.id)).toBe(false);
    expect(conn.messages.at(-1)).toMatchObject({ t: 'storyError', reason: 'outOfRange' });
    expect(world.inspectStory(id, 0, 'story_tidebound_patrol')).toBe(false);
    expect(world.inspectStory(id, 0, 'story_stonewatch_water')).toBe(false);
    world.moveTo(id, patrol.x, patrol.z, sim.now);
    expect(world.inspectStory(id, 0, patrol.id)).toBe(false);
    expect(conn.messages.at(-1)).toMatchObject({ t: 'storyError', reason: 'moving' });
    sim.until(() => !world.getPlayer(id)!.moving && Math.hypot(world.getPlayer(id)!.x - patrol.x, world.getPlayer(id)!.z - patrol.z) < .01);
    expect(world.inspectStory(id, 0, patrol.id)).toBe(true);
    expect(world.inspectStory(id, 0, patrol.id)).toBe(false);
    expect(world.getPlayer(id)!.quests.storyClues).toEqual(['patrol']);
  });

  it('隔墙不能接令，倒地不能交付，旧档待领取资格继续有效', () => {
    const map = emptyMap(256), mentor = mentorPosition(map.size, 'stonewatch');
    map.blocked[Math.floor(mentor.z) * map.size + Math.floor(mentor.x + 1)] = 1;
    const world = new World(map, () => .9), conn = new Conn();
    const id = world.join('隔墙', conn, 0, { x: mentor.x + 2, z: mentor.z }, undefined, {}, null, profile());
    expect(world.acceptStory(id, 0)).toBe(false);
    expect(conn.messages.at(-1)).toMatchObject({ reason: 'outOfRange' });
    const ready = readQuestState({ storyChapter: 0, storyCount: 8 }, 1);
    const old = world.join('老玩家', new Conn(), 0, mentor, undefined, {}, null, profile('stonewatch', ready));
    expect(world.claimStory(old, 0)).toBe(true);
    const dying = world.join('倒地者', new Conn(), 0, { x: 80, z: 80 }, 1, {}, null, profile('stonewatch', ready));
    world.spawnMonster(81, 80, 'demon', 20);
    new Sim(world).until(() => world.getPlayer(dying)!.dead);
    expect(world.claimStory(dying, 0)).toBe(false);
    expect(world.getPlayer(dying)!.quests.storyChapter).toBe(0);
  });

  it('小地图共用村址时，晨潮同盟也能完成本阵营调查', () => {
    const map = emptyMap(64), world = new World(map), sim = new Sim(world);
    const id = world.join('调查员', new Conn(), 0, mentorPosition(map.size, 'tidebound'), undefined, {}, null, profile('tidebound'));
    expect(world.acceptStory(id, 0)).toBe(true);
    const clue = world.storySites.find(site => site.id === 'story_tidebound_patrol')!;
    sim.move(id, clue);
    expect(world.inspectStory(id, 0, clue.id)).toBe(true);
    expect(world.getPlayer(id)!.quests.storyClues).toEqual(['patrol']);
  });

  it('完成章节和经验一起存档，写库失败重试与重新读取不会漏掉调查或重复领奖', async () => {
    let row: Record<string, unknown> = { x: 1, z: 1, hp: 100, items: {}, xp: 0, quests: {}, talent_spec: null, talent_investment: {}, talent_revision: 0 };
    let fail = true;
    const db = { async query(sql: string, params: unknown[]) {
      if (sql.startsWith('SELECT')) return { rows: [row] };
      if (fail) { fail = false; throw new Error('临时写入失败'); }
      row = { ...row, xp: (params[9] as number[])[0], quests: JSON.parse((params[10] as string[])[0]) };
      return { rows: [] };
    } };
    const store = new CharacterStore(db);
    const quests = readQuestState({ storyVersion: 1, storyChapter: 1, storyCount: 4, storyAccepted: true, storyClues: ['water'] }, 2);
    const state: CharacterState = { x: 1, z: 1, hp: 100, items: {}, weapon: null, xp: 600, quests };
    store.markDirty(77, state);
    quests.storyClues.length = 0;
    await expect(store.flush()).rejects.toThrow('临时写入失败');
    await store.flush();
    const loaded = await new CharacterStore(db).load(77);
    expect(loaded).toMatchObject({ xp: 600, quests: { storyChapter: 1, storyCount: 4, storyAccepted: true, storyClues: ['water'] } });
    store.markDirty(77, { ...state, xp: 1500, quests: readQuestState({ storyVersion: 1, storyChapter: 2 }, 3) });
    await store.flush();
    expect(await new CharacterStore(db).load(77)).toMatchObject({ xp: 1500, quests: { storyChapter: 2, storyClues: [] } });
  });
});
