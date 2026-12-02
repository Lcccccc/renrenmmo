import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GAME_VERSION } from '@mmo/shared';
import { expect, it } from 'vitest';

it('README 展示的游戏版本与共享常量一致', () => {
  const readme = readFileSync(fileURLToPath(new URL('../../../README.md', import.meta.url)), 'utf8');
  const documented = readme.match(/当前游戏版本为 \*\*v([^*]+)\*\*/)?.[1];
  expect(documented).toBe(GAME_VERSION);
});
