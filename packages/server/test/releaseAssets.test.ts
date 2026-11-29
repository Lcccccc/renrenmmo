import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('发版后旧标签页仍可加载场景和选角脚本，只保留最近版本的哈希资源', () => {
  const root = mkdtempSync(join(tmpdir(), 'mmo-release-assets-'));
  const script = fileURLToPath(new URL('../../../deploy/retain-client-assets.sh', import.meta.url));
  const assetDir = (release: string) => join(release, 'packages/client/dist/assets');
  function release(id: string) {
    const dir = join(root, id);
    mkdirSync(assetDir(dir), { recursive: true });
    writeFileSync(join(assetDir(dir), 'game-' + id + '.js'), id);
    writeFileSync(join(assetDir(dir), 'editor-' + id + '.js'), id);
    writeFileSync(join(assetDir(dir), 'shared.css'), '相同内容');
    writeFileSync(join(assetDir(dir), '../index.html'), id);
    return dir;
  }
  try {
    // 前两版来自采用此流程之前的部署。第三版开始有原始资源目录。
    const first = release('01'), second = release('02'), third = release('03');
    execFileSync('bash', [script, third, '3', second]);
    expect(readFileSync(join(assetDir(third), 'game-01.js'), 'utf8')).toBe('01');
    expect(readFileSync(join(assetDir(third), 'editor-02.js'), 'utf8')).toBe('02');
    expect(readFileSync(join(assetDir(third), '../index.html'), 'utf8')).toBe('03');
    expect(readdirSync(join(third, 'built-assets')).sort()).toEqual(['editor-03.js', 'game-03.js', 'shared.css']);
    rmSync(first, { recursive: true });
    const fourth = release('04');
    execFileSync('bash', [script, fourth, '3', third]);
    expect(readdirSync(assetDir(fourth)).sort()).toEqual([
      'editor-02.js', 'editor-03.js', 'editor-04.js', 'game-02.js', 'game-03.js', 'game-04.js', 'shared.css',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
