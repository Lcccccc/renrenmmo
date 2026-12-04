import { afterEach, expect, it, vi } from 'vitest';
import { MONSTER_KINDS } from '@mmo/shared';
import type { MonsterKind } from '@mmo/shared';
import { loadMonsterPortrait, MONSTER_PORTRAITS } from '../src/monsterPortraits';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('静态图片映射覆盖全部怪物，解码成功后才交给头像队列', async () => {
  expect(Object.keys(MONSTER_PORTRAITS).sort()).toEqual([...MONSTER_KINDS].sort());
  let image!: { src: string; naturalWidth: number; naturalHeight: number };
  let finish!: () => void;
  vi.stubGlobal('Image', class {
    src = ''; naturalWidth = 256; naturalHeight = 256;
    constructor() { image = this; }
    decode() { return new Promise<void>(resolve => { finish = resolve; }); }
  });
  const success = vi.fn(), result = loadMonsterPortrait('wolf').then(success);
  expect(image.src).toBe(MONSTER_PORTRAITS.wolf);
  expect(success).not.toHaveBeenCalled();
  finish(); await result;
  expect(success).toHaveBeenCalledWith(MONSTER_PORTRAITS.wolf);
});

it('损坏和空图片以失败结束，不返回错误物种或失效图片', async () => {
  vi.stubGlobal('Image', class {
    src = ''; naturalWidth = 0; naturalHeight = 0;
    async decode() {}
  });
  await expect(loadMonsterPortrait('bull')).rejects.toThrow('为空');
  vi.stubGlobal('Image', class {
    src = '';
    async decode() { throw new Error('无法解码'); }
  });
  await expect(loadMonsterPortrait('wolf')).rejects.toThrow('暂不可用');
  await expect(loadMonsterPortrait('toString' as MonsterKind)).rejects.toThrow('未知');
});

it('网络一直不结束时超时释放队列，并取消图片请求', async () => {
  vi.useFakeTimers();
  let image!: { src: string };
  vi.stubGlobal('Image', class {
    src = '';
    constructor() { image = this; }
    decode() { return new Promise<void>(() => {}); }
  });
  const failed = expect(loadMonsterPortrait('demon')).rejects.toThrow('超时');
  await vi.advanceTimersByTimeAsync(8000);
  await failed;
  expect(image.src).toBe('');
  expect(vi.getTimerCount()).toBe(0);
});
