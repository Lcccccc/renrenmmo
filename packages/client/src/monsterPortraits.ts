import type { MonsterKind } from '@mmo/shared';
import { creaturePortraitId } from './creatureLooks';
import wolf from './assets/monster-portraits/wolf.webp?url&no-inline';
import slime from './assets/monster-portraits/slime.webp?url&no-inline';
import mushroom from './assets/monster-portraits/mushroom.webp?url&no-inline';
import bull from './assets/monster-portraits/bull.webp?url&no-inline';
import ghost from './assets/monster-portraits/ghost.webp?url&no-inline';
import skullGhost from './assets/monster-portraits/skullGhost.webp?url&no-inline';
import demon from './assets/monster-portraits/demon.webp?url&no-inline';
import ancientDragon from './assets/monster-portraits/ancientDragon.webp?url&no-inline';

/** 只引用本种怪物的照片；文件名由 Vite 加内容哈希，发版后不会命中旧图。 */
export const MONSTER_PORTRAITS: Readonly<Record<MonsterKind, string>> = {
  wolf, slime, mushroom, bull, ghost, skullGhost, demon, ancientDragon,
};

const variants = import.meta.glob<string>('./assets/monster-portraits/*-*.webp', { eager: true, import: 'default', query: '?url&no-inline' });

export async function loadMonsterPortrait(kind: MonsterKind, level?: number): Promise<string> {
  if (!Object.hasOwn(MONSTER_PORTRAITS, kind)) throw new Error('未知怪物头像');
  const id = creaturePortraitId(kind, level);
  const url = id === kind ? MONSTER_PORTRAITS[kind] : variants[`./assets/monster-portraits/${id}.webp`];
  if (!url) throw new Error('未知怪物头像');
  const image = new Image();
  // 卡住的网络请求也必须释放头像队列，不能阻塞后续玩家或怪物头像。
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { image.src = ''; reject(new Error('怪物头像加载超时')); }, 8000);
    image.src = url;
    void image.decode().then(() => {
      clearTimeout(timer);
      if (!image.naturalWidth || !image.naturalHeight) reject(new Error('怪物头像为空'));
      else resolve();
    }, () => { clearTimeout(timer); reject(new Error('怪物头像暂不可用')); });
  });
  return url;
}
