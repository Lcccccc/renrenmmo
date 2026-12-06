import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MonsterKind } from '@mmo/shared';
import { CharacterAssets, EntityView } from '../src/entities';
import { loadModelSource } from '../src/modelSources';

vi.mock('../src/modelSources', () => ({ loadModelSource: vi.fn() }));
const load = vi.mocked(loadModelSource, { partial: true });
const wolf = 'monster_wolf.glb', slime = 'monster_slime.glb', thorn = 'monster_slimeThorn.glb', rose = 'monster_slimeRose.glb';
const views: EntityView[] = [];

class LabelElement {
  style = {}; classList = { toggle() {} }; parentNode = null;
  ownerDocument = { defaultView: { Element: LabelElement } };
  setAttribute() {} append() {} appendChild() {} remove() {}
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { createElement: () => new LabelElement(), createTextNode: (data: string) => ({ data }) });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  load.mockReset();
});
afterEach(() => {
  for (const view of views.splice(0)) view.dispose();
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

function source(file: string) {
  const scene = new Group(), mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  mesh.name = file;
  scene.add(mesh);
  return { scene, animations: [] };
}

function spawn(assets: CharacterAssets, monsterKind: MonsterKind, level: number) {
  const view = new EntityView({ id: views.length + 1, kind: 'monster', monsterKind, level,
    name: monsterKind, hp: 50, maxHp: 50 }, false, assets, {});
  views.push(view);
  return view;
}

it('灰脊狼首次加载失败，同一视野内的新旧实体共享下一次请求并一起恢复', async () => {
  load.mockRejectedValueOnce(new Error('503')).mockResolvedValue(source(wolf));
  const assets = new CharacterAssets(), first = spawn(assets, 'wolf', 2);
  await vi.advanceTimersByTimeAsync(0);
  expect(first.root.getObjectByName(wolf)).toBeUndefined();
  const second = spawn(assets, 'wolf', 3);
  await vi.advanceTimersByTimeAsync(999);
  expect(load).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  for (const view of [first, second]) expect(view.root.getObjectByName(wolf)).toBeDefined();
  expect(load.mock.calls.map(([, file]) => file)).toEqual([wolf, wolf]);
  expect(vi.getTimerCount()).toBe(0);
});

it('尖刺软泥先显示同种基础模型，网络恢复后原地替换成六级造型', async () => {
  load.mockRejectedValueOnce(new Error('503')).mockImplementation(async (_, file) => source(file));
  const assets = new CharacterAssets(), first = spawn(assets, 'slime', 6);
  await vi.advanceTimersByTimeAsync(0);
  const later = spawn(assets, 'slime', 6);
  for (const view of [first, later]) {
    expect(view.root.getObjectByName(slime)).toBeDefined();
    expect(view.root.getObjectByName(thorn)).toBeUndefined();
  }
  await vi.advanceTimersByTimeAsync(1000);
  for (const view of [first, later]) {
    expect(view.root.getObjectByName(thorn)).toBeDefined();
    expect(view.root.getObjectByName(slime)).toBeUndefined();
  }
  expect(load.mock.calls.map(([, file]) => file)).toEqual([thorn, slime, thorn]);
});

it('低阶模型迟于六级模型到达时，只交付给仍然需要它的四级软泥', async () => {
  let finishBase!: (model: ReturnType<typeof source>) => void;
  const slowBase = new Promise<ReturnType<typeof source>>(resolve => { finishBase = resolve; });
  load.mockRejectedValueOnce(new Error('503')).mockImplementation(async (_, file) => file === slime ? slowBase : source(file));
  const assets = new CharacterAssets(), higher = spawn(assets, 'slime', 6);
  await vi.advanceTimersByTimeAsync(0);
  const lower = spawn(assets, 'slime', 4);
  await vi.advanceTimersByTimeAsync(1000);
  expect(higher.root.getObjectByName(thorn)).toBeDefined();
  finishBase(source(slime));
  await vi.advanceTimersByTimeAsync(0);
  expect(higher.root.getObjectByName(slime)).toBeUndefined();
  expect(lower.root.getObjectByName(slime)).toBeDefined();
  expect(load.mock.calls.map(([, file]) => file)).toEqual([thorn, slime, thorn]);
});

it('换级或离开视野后，旧模型请求完成时不会挂回实体', async () => {
  let finish!: (model: ReturnType<typeof source>) => void;
  const slow = new Promise<ReturnType<typeof source>>(resolve => { finish = resolve; });
  load.mockImplementation(async (_, file) => file === thorn ? slow : source(file));
  const assets = new CharacterAssets(), changed = spawn(assets, 'slime', 6), left = spawn(assets, 'slime', 6);
  changed.setLevel(5);
  left.dispose();
  const returned = spawn(assets, 'slime', 6);
  finish(source(thorn));
  await vi.advanceTimersByTimeAsync(0);
  expect(changed.root.getObjectByName(rose)).toBeDefined();
  expect(changed.root.getObjectByName(thorn)).toBeUndefined();
  expect(left.root.getObjectByName(thorn)).toBeUndefined();
  expect(returned.root.getObjectByName(thorn)).toBeDefined();
  expect(load.mock.calls.map(([, file]) => file)).toEqual([thorn, rose]);
  expect(vi.getTimerCount()).toBe(0);
});

it('持续失败时同一文件逐步延长重试间隔，最后一个实体离场即停止重试', async () => {
  load.mockRejectedValue(new Error('503'));
  const assets = new CharacterAssets(), first = spawn(assets, 'wolf', 1), second = spawn(assets, 'wolf', 2);
  await vi.advanceTimersByTimeAsync(1000);
  first.dispose();
  await vi.advanceTimersByTimeAsync(1999);
  expect(load).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(load).toHaveBeenCalledTimes(3);
  second.dispose();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(load).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
});
