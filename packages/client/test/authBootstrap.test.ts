import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const form = html.match(/<form\b[^>]*\bid="auth-form"[^>]*>[\s\S]*?<\/form>/)![0];

it('账号表单的原生提交不能把密码放进网址参数', () => {
  expect(form.slice(0, form.indexOf('>') + 1)).toMatch(/\bmethod="post"/i);
});

it('静态账号输入和操作默认禁用，脚本未启动时不会收集凭据', () => {
  const controls = [...form.matchAll(/<(?:input|button)\b[^>]*>/g)].map(match => match[0]);
  expect(controls.length).toBeGreaterThan(0);
  for (const control of controls) expect(control).toMatch(/\sdisabled(?:\s|=|\/?>)/);
  expect(form).toMatch(/<noscript>[\s\S]*JavaScript[\s\S]*<\/noscript>/);
});

// 浏览器验收复用素材工具的 Playwright，普通 pnpm test 不要求安装浏览器。
// MMO_AUTH_TEST_CHROMIUM=/path/to/chromium pnpm exec vitest run packages/client/test/authBootstrap.test.ts
const chromiumPath = process.env.MMO_AUTH_TEST_CHROMIUM;
interface RequestInfo {
  url(): string;
  method(): string;
  isNavigationRequest(): boolean;
  postData(): string | null;
}
interface RouteInfo {
  request(): RequestInfo;
  fulfill(response: { status: number; contentType: string; body: string }): Promise<void>;
  abort(error: string): Promise<void>;
}

for (const scenario of ['禁用 JavaScript', '入口脚本加载失败']) {
  it.skipIf(!chromiumPath)(`${scenario}时点击与回车不能提交，原生提交也不携带凭据`, async () => {
    const { chromium } = createRequire(new URL('../../../tools/models/package.json', import.meta.url))('playwright-core');
    const browser = await chromium.launch({ executablePath: chromiumPath, headless: true, args: ['--no-sandbox'] });
    try {
      const context = await browser.newContext({ javaScriptEnabled: scenario !== '禁用 JavaScript' });
      const page = await context.newPage();
      const navigations: RequestInfo[] = [];
      let entryFailed = false;
      await page.route('**/*', (route: RouteInfo) => {
        const request = route.request();
        if (request.isNavigationRequest()) {
          navigations.push(request);
          return route.fulfill({ status: 200, contentType: 'text/html', body: request.method() === 'GET' ? html : '测试结束' });
        }
        if (new URL(request.url()).pathname === '/src/main.ts') entryFailed = true;
        return route.abort('failed');
      });
      await page.goto('http://auth.test/', { waitUntil: 'load' });
      expect(entryFailed).toBe(scenario === '入口脚本加载失败');
      for (const id of ['username-input', 'password-input', 'confirm-password-input', 'primary-button']) {
        expect(await page.locator('#' + id).isDisabled()).toBe(true);
      }
      if (scenario === '禁用 JavaScript') expect(await page.locator('noscript').innerText()).toContain('启用 JavaScript');
      const button = page.locator('#primary-button');
      await button.scrollIntoViewIfNeeded();
      const rect = await button.boundingBox();
      await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(50);
      expect(navigations).toHaveLength(1);

      // 绕过按钮直接触发原生提交，验证禁用字段不会被浏览器序列化。
      const submitted = page.waitForRequest((request: RequestInfo) => request.isNavigationRequest() && request.method() === 'POST');
      await page.evaluate(() => {
        const root = document.querySelector<HTMLFormElement>('#auth-form')!;
        for (const input of root.querySelectorAll('input')) input.value = '仅供回归测试';
        root.requestSubmit();
      });
      const request = await submitted;
      expect(request.postData() ?? '').toBe('');
      for (const navigation of navigations) expect(new URL(navigation.url()).search).toBe('');
    } finally {
      await browser.close();
    }
  }, 15_000);
}
