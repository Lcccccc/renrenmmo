import { describe, it, expect } from 'vitest';
import { defaultAppearance, emptyMap, levelDamage, MAX_TOTAL_XP, PIERCING_RANGE, SKILLS, VOLLEY_RANGE } from '@mmo/shared';
import type { GameMap, ServerMsg } from '@mmo/shared';
import { World } from '../src/world';

type Position = { x: number; z: number };

function joinArcher(world: World, messages: ServerMsg[], weapon: 'bow_7' | 'mage_pistol_7' = 'bow_7', start: Position = { x: 80.5, z: 80.5 }) {
  const id = world.join('猎手', { send: m => messages.push(m) }, 0, start, undefined, {}, weapon, {
    characterId: 1201, classId: 'archer', faction: 'stonewatch', appearance: defaultAppearance('male'), xp: MAX_TOTAL_XP,
  });
  const p = world['players'].get(id)!;
  return { id, p };
}

function spawn(world: World, at: Position) {
  const id = world.spawnMonster(at.x, at.z, 'demon', 30);
  const monster = world['monstersById'].get(id)!;
  monster.maxHp = monster.hp = 100000;
  return { id, monster };
}

function setup(weapon: 'bow_7' | 'mage_pistol_7' = 'bow_7', map: GameMap = emptyMap(256)) {
  const world = new World(map, () => .99, undefined, undefined, () => .99, () => .99, () => .99);
  const messages: ServerMsg[] = [];
  const { id, p } = joinArcher(world, messages, weapon);
  const hits = (skill: string) => messages.filter(m => m.t === 'hit' && m.skillFx?.technique === skill);
  const base = (power: number) => levelDamage(p.stats.damage, p.level) * power;
  return { world, id, p, messages, hits, base };
}

describe('游侠范围技能', () => {
  it('箭雨齐射在扇形内命中最多 6 名敌人，不命中侧面和超距目标', () => {
    const s = setup();
    const target = spawn(s.world, { x: 80.5, z: 84.5 });
    const side = spawn(s.world, { x: 84.5, z: 82.5 });
    const far = spawn(s.world, { x: 80.5, z: 89.5 });
    const behind = spawn(s.world, { x: 80.5, z: 79.5 });

    expect(s.world.useSkill(s.id, 'volleyShot', 0, { x: 0, z: 1 })).toBe(true);
    const hits = s.hits('volleyShot');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ from: s.id, to: target.id, damage: Math.round(s.base(.9)) });
    expect(hits.map(hit => hit.t === 'hit' ? hit.to : 0)).not.toContain(side.id);
    expect(hits.map(hit => hit.t === 'hit' ? hit.to : 0)).not.toContain(far.id);
    expect(hits.map(hit => hit.t === 'hit' ? hit.to : 0)).not.toContain(behind.id);
    expect(s.p.focus).toBe(100 - SKILLS.volleyShot.focusCost!);
    expect(s.p.skillCooldowns.volleyShot).toBe(SKILLS.volleyShot.cooldownMs);
    expect(s.messages).toContainEqual(expect.objectContaining({
      t: 'technique', id: s.id, skill: 'volleyShot', weapon: 'bow',
      center: { x: 80.5, z: 80.5 + VOLLEY_RANGE },
    }));
  });

  it('箭雨齐射超过 6 个目标时按距离取最近的 6 个', () => {
    const s = setup();
    const targets = Array.from({ length: 7 }, (_, index) => spawn(s.world, { x: 80.5, z: 82.5 + index }));
    expect(s.world.useSkill(s.id, 'volleyShot', 0, { x: 0, z: 1 })).toBe(true);
    const hitIds = s.hits('volleyShot').map(hit => hit.t === 'hit' ? hit.to : 0);
    expect(hitIds).toHaveLength(6);
    expect(hitIds).toEqual(targets.slice(0, 6).map(target => target.id));
  });

  it('破空射击命中直线上的多个目标并按距离依次结算', () => {
    const s = setup();
    const first = spawn(s.world, { x: 80.5, z: 83.5 });
    const middle = spawn(s.world, { x: 81.1, z: 85.5 });
    const last = spawn(s.world, { x: 80.5, z: 91.0 });
    const side = spawn(s.world, { x: 83.0, z: 84.5 });
    const beyond = spawn(s.world, { x: 80.5, z: 94.0 });
    const behind = spawn(s.world, { x: 80.5, z: 79.5 });

    expect(s.world.useSkill(s.id, 'piercingShot', 0, { x: 0, z: 1 })).toBe(true);
    const hits = s.hits('piercingShot');
    expect(hits).toHaveLength(3);
    expect(hits.map(hit => hit.t === 'hit' ? hit.to : 0)).toEqual([first.id, middle.id, last.id]);
    for (const hit of hits) expect(hit).toMatchObject({ damage: Math.round(s.base(1.5)) });
    const ids = hits.map(hit => hit.t === 'hit' ? hit.to : 0);
    expect(ids).not.toContain(side.id);
    expect(ids).not.toContain(beyond.id);
    expect(ids).not.toContain(behind.id);
    expect(s.p.focus).toBe(100 - SKILLS.piercingShot.focusCost!);
    expect(s.p.skillCooldowns.piercingShot).toBe(SKILLS.piercingShot.cooldownMs);
    expect(s.messages).toContainEqual(expect.objectContaining({
      t: 'technique', id: s.id, skill: 'piercingShot',
      center: { x: 80.5, z: 80.5 + PIERCING_RANGE },
    }));
  });

  it('破空射击持枪时只消耗 1 发弹药，并把瞄准方向传给服务端', () => {
    const s = setup('mage_pistol_7');
    spawn(s.world, { x: 80.5, z: 84.5 });
    s.p.firearm.rounds = 8;
    s.p.firearm.reloadUntil = null;
    const rounds = s.p.firearm.rounds;
    expect(s.world.useSkill(s.id, 'piercingShot', 0, { x: 0, z: 1 })).toBe(true);
    expect(s.p.firearm.rounds).toBe(rounds - 1);
    expect(s.hits('piercingShot')).toHaveLength(1);
    expect(s.messages).toContainEqual(expect.objectContaining({
      t: 'technique', id: s.id, skill: 'piercingShot', weapon: 'pistol',
    }));
    expect(s.p.focus).toBe(100 - SKILLS.piercingShot.focusCost!);
  });

  it('瞄准方向没有目标、超出范围或被墙体挡住时不扣专注、不进冷却', () => {
    const s = setup();
    expect(s.world.useSkill(s.id, 'volleyShot', 0, { x: 0, z: 1 })).toBe(false);
    expect(s.p.focus).toBe(100);
    expect(s.p.skillCooldowns.volleyShot).toBeUndefined();
    expect(s.messages).toContainEqual({ t: 'skillError', skill: 'volleyShot', reason: 'target' });

    const map = emptyMap(256);
    for (let z = 78; z <= 83; z++) map.blocked[z * 256 + 82] = 1;
    const walled = setup('bow_7', map);
    spawn(walled.world, { x: 85.5, z: 80.5 });
    expect(walled.world.useSkill(walled.id, 'piercingShot', 0, { x: 1, z: 0 })).toBe(false);
    expect(walled.p.focus).toBe(100);
    expect(walled.p.skillCooldowns.piercingShot).toBeUndefined();
    expect(walled.messages).toContainEqual({ t: 'skillError', skill: 'piercingShot', reason: 'target' });
  });

  it('未携带瞄准方向的旧请求仍按当前选中目标方向释放，没有目标时拒绝', () => {
    const s = setup();
    const target = spawn(s.world, { x: 80.5, z: 84.5 });
    s.world.setTarget(s.id, target.id, 1, false, true);
    expect(s.world.useSkill(s.id, 'volleyShot', 0)).toBe(true);
    expect(s.hits('volleyShot').map(hit => hit.t === 'hit' ? hit.to : 0)).toEqual([target.id]);
  });
});