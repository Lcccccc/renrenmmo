import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';

const temporary: string[] = [];
afterEach(() => { for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true }); });

function installation() {
  const root = mkdtempSync(join(tmpdir(), 'mmo-deploy-'));
  temporary.push(root);
  const repo = join(root, 'repo'), bin = join(root, 'bin'), state = join(root, 'state');
  const app = join(root, 'opt/renrenmmo'), oldApp = join(root, 'opt/renrengame');
  const envDir = join(root, 'etc/renrenmmo'), oldEnvDir = join(root, 'etc/renrengame');
  const units = join(root, 'etc/systemd/system');
  for (const dir of [bin, state, units, oldEnvDir, join(repo, 'deploy'), join(repo, 'packages/server')]) mkdirSync(dir, { recursive: true });
  const source = fileURLToPath(new URL('../../../deploy/', import.meta.url));
  const script = readFileSync(join(source, 'deploy.sh'), 'utf8')
    .replaceAll('/opt/renrenmmo', app).replaceAll('/opt/renrengame', oldApp)
    .replaceAll('/etc/renrenmmo', envDir).replaceAll('/etc/renrengame', oldEnvDir)
    .replaceAll('/etc/systemd/system', units);
  writeFileSync(join(repo, 'deploy/deploy.sh'), script);
  writeFileSync(join(repo, 'deploy/retain-client-assets.sh'), readFileSync(join(source, 'retain-client-assets.sh')));
  writeFileSync(join(repo, 'packages/server/.env'), 'DATABASE_URL=development\nREDIS_URL=development\n');
  writeFileSync(join(repo, '.gitignore'), '.env\n');
  const config = 'DATABASE_URL=production\nREDIS_URL=production\nHOST=::1\nPORT=5173\nMAP_SEED=20261127\n';
  writeFileSync(join(oldEnvDir, 'env'), config, { mode: 0o600 });
  const oldRelease = join(oldApp, 'releases/02');
  for (const name of ['01', '02']) {
    const assets = join(oldApp, 'releases', name, 'packages/client/dist/assets');
    mkdirSync(assets, { recursive: true });
    writeFileSync(join(assets, `game-${name}.js`), name);
  }
  symlinkSync(oldRelease, join(oldApp, 'current'));
  writeFileSync(join(state, 'active-renrengame'), '');
  writeFileSync(join(state, 'enabled-renrengame'), '');

  function command(name: string, body: string) {
    writeFileSync(join(bin, name), '#!/usr/bin/env bash\nset -eu\n' + body, { mode: 0o755 });
  }
  command('id', 'echo 0\n');
  command('sleep', ':\n');
  command('date', `n=$(cat "$DEPLOY_TEST_STATE/date" 2>/dev/null || echo 0)
n=$((n + 1)); echo "$n" > "$DEPLOY_TEST_STATE/date"
printf '20261203-0000%02d\\n' "$n"
`);
  command('ss', 'if [ -f "$DEPLOY_TEST_STATE/active-renrengame" ] || [ -f "$DEPLOY_TEST_STATE/active-renrenmmo" ]; then echo LISTEN; fi\n');
  command('journalctl', 'echo 模拟服务日志\n');
  command('systemctl', `action=$1; shift
if [ "\${1:-}" = '--quiet' ]; then shift; fi
service=\${1:-}
echo "$action $service" >> "$DEPLOY_TEST_STATE/events"
case "$action" in
  is-active) test -f "$DEPLOY_TEST_STATE/active-$service" ;;
  is-enabled) test -f "$DEPLOY_TEST_STATE/enabled-$service" ;;
  enable) touch "$DEPLOY_TEST_STATE/enabled-$service" ;;
  disable) rm -f "$DEPLOY_TEST_STATE/enabled-$service" ;;
  stop) rm -f "$DEPLOY_TEST_STATE/active-$service" ;;
  start|restart)
    if [ "$service" = renrenmmo ]; then
      test ! -f "$DEPLOY_TEST_STATE/active-renrengame"
      if [ "\${FAIL_START_ONCE:-0}" = 1 ] && [ ! -f "$DEPLOY_TEST_STATE/start-failed" ]; then
        touch "$DEPLOY_TEST_STATE/start-failed"; exit 1
      fi
    else
      test ! -f "$DEPLOY_TEST_STATE/active-renrenmmo"
    fi
    touch "$DEPLOY_TEST_STATE/active-$service" ;;
  daemon-reload) : ;;
  *) exit 2 ;;
esac
`);
  command('curl', `if [ "\${FAIL_HEALTH:-0}" = 1 ] && [ -f "$DEPLOY_TEST_STATE/active-renrenmmo" ]; then exit 1; fi
test -f "$DEPLOY_TEST_STATE/active-renrengame" || test -f "$DEPLOY_TEST_STATE/active-renrenmmo"
echo '{"players":0}'
`);
  command('pnpm', `echo "pnpm $1" >> "$DEPLOY_TEST_STATE/events"
test -z "\${DATABASE_URL:-}"; test -z "\${REDIS_URL:-}"
if [ "$1" = build ]; then
  test "\${FAIL_BUILD:-0}" != 1
  mkdir -p packages/client/dist/assets
  echo 新版 > packages/client/dist/index.html
  echo 新版 > packages/client/dist/assets/game-new.js
fi
`);

  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=部署测试', '-c', 'user.email=deployment@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, stdio: 'pipe' });
  git('init', '-q'); git('add', '.'); git('commit', '-qm', '部署测试夹具');
  const run = (extra: Record<string, string> = {}) => spawnSync('bash', [join(repo, 'deploy/deploy.sh')], {
    cwd: repo, encoding: 'utf8', timeout: 10_000,
    env: { ...process.env, PATH: bin + ':' + process.env.PATH, DEPLOY_TEST_STATE: state, ...extra },
  });
  const active = (service: string) => existsSync(join(state, 'active-' + service));
  const enabled = (service: string) => existsSync(join(state, 'enabled-' + service));
  const events = () => readFileSync(join(state, 'events'), 'utf8');
  return { run, active, enabled, events, app, oldApp, envDir, oldEnvDir, units, config, oldRelease };
}

it('更名复用线上配置，验证构建后交接端口，并保留跨目录的旧资源', () => {
  const f = installation(), result = f.run();
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(f.active('renrenmmo')).toBe(true);
  expect(f.enabled('renrenmmo')).toBe(true);
  expect(f.active('renrengame')).toBe(false);
  expect(f.enabled('renrengame')).toBe(false);
  expect(readFileSync(join(f.envDir, 'env'), 'utf8')).toBe(f.config);
  expect(statSync(join(f.envDir, 'env')).mode & 0o777).toBe(0o600);
  expect(realpathSync(join(f.oldApp, 'current'))).toBe(f.oldRelease);
  const unit = readFileSync(join(f.units, 'renrenmmo.service'), 'utf8');
  expect(unit).toContain('WorkingDirectory=' + f.app + '/current/packages/server');
  expect(unit).toContain('EnvironmentFile=' + f.envDir + '/env');
  for (const name of ['game-01.js', 'game-02.js', 'game-new.js']) expect(existsSync(join(f.app, 'current/packages/client/dist/assets', name))).toBe(true);
  const events = f.events();
  expect(events.indexOf('pnpm build')).toBeLessThan(events.indexOf('stop renrengame'));
  expect(events.indexOf('stop renrengame')).toBeLessThan(events.indexOf('restart renrenmmo'));
  expect(events.indexOf('restart renrenmmo')).toBeLessThan(events.indexOf('disable renrengame'));
});

it('准备失败保持旧服务在线，不读取开发配置或切换链接', () => {
  const f = installation(), result = f.run({ FAIL_BUILD: '1' });
  expect(result.status).not.toBe(0);
  expect(f.active('renrengame')).toBe(true);
  expect(f.enabled('renrengame')).toBe(true);
  expect(f.events()).not.toContain('stop renrengame');
  expect(existsSync(join(f.app, 'current'))).toBe(false);
});

it.each(['FAIL_START_ONCE', 'FAIL_HEALTH'])('%s 时停止新服务并恢复旧服务及开机启动', failure => {
  const f = installation(), result = f.run({ [failure]: '1' });
  expect(result.status).not.toBe(0);
  expect(f.active('renrengame')).toBe(true);
  expect(f.enabled('renrengame')).toBe(true);
  expect(f.active('renrenmmo')).toBe(false);
  expect(f.enabled('renrenmmo')).toBe(false);
  expect(existsSync(join(f.app, 'current'))).toBe(false);
  expect(readFileSync(join(f.oldEnvDir, 'env'), 'utf8')).toBe(f.config);
  expect(result.stdout).toContain('旧服务已恢复');
});

it('新旧配置冲突时不覆盖配置，也不停止线上服务', () => {
  const f = installation();
  mkdirSync(f.envDir, { recursive: true });
  writeFileSync(join(f.envDir, 'env'), '不同的配置');
  const result = f.run();
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('新旧线上配置不一致');
  expect(readFileSync(join(f.envDir, 'env'), 'utf8')).toBe('不同的配置');
  expect(f.active('renrengame')).toBe(true);
  expect(f.events()).not.toContain('stop renrengame');
});

it('旧线上配置缺失时拒绝以开发配置代替', () => {
  const f = installation();
  rmSync(join(f.oldEnvDir, 'env'));
  const result = f.run();
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('不能使用开发配置代替');
  expect(existsSync(join(f.envDir, 'env'))).toBe(false);
  expect(f.active('renrengame')).toBe(true);
  expect(f.events()).not.toContain('stop renrengame');
});

it('完成更名后的普通部署启动失败仍回到上一个新名称版本', () => {
  const f = installation();
  expect(f.run().status).toBe(0);
  const previous = realpathSync(join(f.app, 'current'));
  const result = f.run({ FAIL_START_ONCE: '1' });
  expect(result.status).not.toBe(0);
  expect(realpathSync(join(f.app, 'current'))).toBe(previous);
  expect(f.active('renrenmmo')).toBe(true);
  expect(f.active('renrengame')).toBe(false);
  expect(result.stdout).toContain('上一个版本已经恢复运行');
});
