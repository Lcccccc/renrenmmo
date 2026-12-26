import { describe, expect, it } from 'vitest';
import {
  chestWorldKey, CHEST_LAYOUT_VERSION, decodeClientMsg, emptyMap, FACTIONS, generateMap, habitatCenter, isWalkable,
  MAP_LAYOUT_VERSION, Pathfinder, placeStorySites, questSnapshot, readQuestState, SAFE_ZONE_RADIUS,
  STORY_CHAPTERS, STORY_CONTENT, storyClue, storyReady, Terrain, villagePosition,
} from '../src/index';

describe('裂隙余烬任务数据与旧存档', () => {
  it('八章文本对应原有目标，只有前两章增加调查条件', () => {
    expect(STORY_CONTENT).toHaveLength(STORY_CHAPTERS.length);
    expect(STORY_CONTENT.map(c => c.title)).toEqual(['林边警报', '浑浊之水', '孢子的蔓延', '断粮的商路', '哨站余音', '未归的守军', '裂隙彼端', '余烬之夜']);
    expect(STORY_CONTENT.filter(c => c.clue).map(c => c.clue?.id)).toEqual(['patrol', 'water']);
    for (const content of STORY_CONTENT) for (const faction of FACTIONS) {
      expect(content.briefing[faction].length).toBeGreaterThan(0);
      expect(content.debrief[faction].length).toBeGreaterThan(0);
    }
  });

  it('第五章从归桥城出发指向城郊幽魂刷新区，并保留两脉不同的路线提示', () => {
    const map = generateMap(20261127), chapter = STORY_CONTENT[4];
    expect(STORY_CHAPTERS[4]).toMatchObject({ target: 'ghost', count: 16, xp: 1300 });
    for (const faction of FACTIONS) {
      const home = villagePosition(map.size, faction);
      expect(home.name).toBe('归桥城');
      const center = habitatCenter(home, 'ghost', 14);
      expect(Math.hypot(center.x - home.x, center.z - home.z)).toBeGreaterThan(120);
      const briefing = chapter.briefing[faction].join('');
      expect(briefing).toContain('归桥城');
      expect(briefing).toContain('游荡幽魂');
    }
    expect(chapter.briefing.stonewatch.join('')).toContain('西岸旧路');
    expect(chapter.briefing.tidebound.join('')).toContain('东岸旧路');
  });

  it('新角色必须接令和调查；击杀可以先累计，快照不能修改原线索', () => {
    const state = readQuestState(undefined, 1);
    state.storyCount = 8;
    expect(storyReady(state)).toBe(false);
    state.storyAccepted = true;
    expect(storyReady(state)).toBe(false);
    state.storyClues = ['patrol'];
    expect(storyReady(state)).toBe(true);
    const snapshot = questSnapshot(state, 7); snapshot.storyClues.length = 0;
    expect(state.storyClues).toEqual(['patrol']);
  });

  it.each([0, 1])('第 %i 章旧档保留击杀与原有待领奖资格，兼容转换只做一次', chapter => {
    const count = STORY_CHAPTERS[chapter].count;
    const partial = readQuestState({ storyChapter: chapter, storyCount: count - 1 }, 3);
    expect(partial).toMatchObject({ storyChapter: chapter, storyCount: count - 1, storyAccepted: true, storyClues: [] });
    expect(storyReady(partial)).toBe(false);
    const ready = readQuestState({ storyChapter: chapter, storyCount: count }, 3);
    expect(storyReady(ready)).toBe(true);
    expect(ready.storyClues).toEqual([storyClue(chapter)!.id]);
    expect(readQuestState(ready, 3)).toEqual(ready);
    partial.storyCount = count;
    expect(readQuestState(partial, 3).storyClues).toEqual([]);
  });

  it('完成和后续章节不倒退，污染字段和其他章节的线索不进入本章', () => {
    for (let chapter = 2; chapter <= 8; chapter++) {
      const state = readQuestState({ storyChapter: chapter, storyCount: 5, storyAccepted: true, storyClues: ['patrol', 'water'] }, 8);
      expect(state.storyChapter).toBe(chapter); expect(state.storyClues).toEqual([]);
    }
    const state = readQuestState({ storyVersion: 1, storyChapter: 0, storyAccepted: true, storyClues: ['water', 'patrol', 'patrol', 'fake'] }, 1);
    expect(state.storyClues).toEqual(['patrol']);
    expect(storyReady(readQuestState({ storyChapter: 8 }, 20))).toBe(false);
  });
});

describe('剧情协议', () => {
  it('只接受合法章节与调查点，奖励和客户端完成状态不进入意图', () => {
    expect(decodeClientMsg(JSON.stringify({ t: 'storyAccept', chapter: 0, xp: 999, complete: true }))).toEqual({ t: 'storyAccept', chapter: 0 });
    expect(decodeClientMsg(JSON.stringify({ t: 'storyInspect', chapter: 1, id: 'story_stonewatch_water', x: 0 })))
      .toEqual({ t: 'storyInspect', chapter: 1, id: 'story_stonewatch_water' });
    for (const chapter of [undefined, null, -1, 8, 1.5, '1']) for (const t of ['storyClaim', 'storyAccept', 'storyInspect'])
      expect(decodeClientMsg(JSON.stringify({ t, chapter, id: 'story_stonewatch_water' }))).toBeNull();
    expect(decodeClientMsg('{"t":"storyAccept","chapter":2}')).toBeNull();
    expect(decodeClientMsg('{"t":"storyInspect","chapter":0,"id":"chest_north"}')).toBeNull();
    expect(decodeClientMsg('{"t":"storyClaim","chapter":7}')).toEqual({ t: 'storyClaim', chapter: 7 });
  });
});

describe('剧情调查布局与宝箱兼容', () => {
  it.each([1, 99, 12345, 20261127, 20261204])('种子 %i 的调查点在本村警戒线内可达且不改变布局', seed => {
    const map = generateMap(seed), before = [...map.blocked], terrain = [...map.terrain];
    const sites = placeStorySites(map), pathfinder = new Pathfinder(map);
    expect(sites).toEqual(map.sites?.story); expect(sites).toHaveLength(4);
    expect(new Set(sites.map(s => s.id)).size).toBe(4);
    for (const site of sites) {
      const village = villagePosition(map.size, site.faction);
      expect(isWalkable(map, site.x, site.z)).toBe(true);
      expect(Math.hypot(site.x - village.x, site.z - village.z)).toBeLessThan(SAFE_ZONE_RADIUS - .5);
      const route = pathfinder.findPath(village.x, village.z, site.x, site.z);
      expect(route).not.toBeNull();
      for (const point of route ?? []) expect(map.terrain[Math.floor(point.z) * map.size + Math.floor(point.x)]).not.toBe(Terrain.Bridge);
    }
    expect([...map.blocked]).toEqual(before); expect([...map.terrain]).toEqual(terrain);
  });

  it.each([32, 64, 128])('小地图 %i 的两个阵营都能使用本村的两处线索', size => {
    const map = emptyMap(size);
    const sites = placeStorySites(map);
    for (const faction of FACTIONS) expect(sites.filter(site => site.faction === faction)).toHaveLength(2);
    expect(new Set(sites.map(site => `${site.x}:${site.z}`)).size).toBe(2);
    expect(sites.every(site => isWalkable(map, site.x, site.z))).toBe(true);
  });

  it('新增剧情点后宝箱继续读写原有键，不重置轮次与冷却', () => {
    expect(MAP_LAYOUT_VERSION).toBe(21); expect(CHEST_LAYOUT_VERSION).toBe(8);
    expect(chestWorldKey(20261127)).toBe('20261127:8');
  });
});
