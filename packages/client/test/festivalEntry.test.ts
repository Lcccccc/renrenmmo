import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NEWYEAR_END, NEWYEAR_START } from '@mmo/shared';
import type { Hud } from '../src/hud';
import { setupHud } from './hudFixture';

declare const HudUI: {
  FestivalPanel: typeof import('../src/festivalPanel').FestivalPanel;
  DailyPanel: typeof import('../src/dailyPanel').DailyPanel;
  dailyRewardReady: typeof import('../src/dailyPanel').dailyRewardReady;
  readQuestState: typeof import('@mmo/shared').readQuestState;
  questSnapshot: typeof import('@mmo/shared').questSnapshot;
};

const chromiumPath = process.env.MMO_AUTH_TEST_CHROMIUM;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe.skipIf(!chromiumPath)('岁启新元入口与开启倒计时', () => {
  let fixture: Awaited<ReturnType<typeof setupHud>>;
  beforeAll(async () => { fixture = await setupHud(chromiumPath!); }, 30_000);
  afterAll(async () => { await fixture?.browser.close(); });

  it('入口在活动前显示倒计时，零点自动开放，结束后隐藏并关闭面板', async () => {
    const { page, handle } = await fixture.open(1280, 800, false);
    try {
      const before = NEWYEAR_START - (2 * DAY + 3 * HOUR + 4 * MINUTE + 5 * SECOND);
      await handle.evaluate((hud: Hud, start: number) => {
        const state = HudUI.questSnapshot(HudUI.readQuestState(undefined, 15, start), 1, 15);
        const clock = { now: start };
        const panel = new HudUI.FestivalPanel(hud, () => true, () => state, () => 0, () => clock.now);
        panel.onBadge = ready => hud.setFestivalNotice(ready);
        panel.onPhase = phase => hud.setFestivalPhase(phase);
        panel.syncNow();
        hud.onFestival = () => panel.show();
        (window as unknown as { __festivalTest: unknown }).__festivalTest = { clock, panel };
      }, before);

      const entry = page.locator('#hud .hud-festival');
      expect(await entry.isVisible()).toBe(true);
      expect(await entry.getAttribute('data-phase')).toBe('before');
      expect(await entry.textContent()).toContain('岁启新元');
      expect(await page.locator('.hud-festival-icon').count()).toBe(0);

      await entry.click();
      await page.locator('.festival-panel[open]').waitFor({ state: 'visible' });
      expect(await page.locator('.festival-panel .festival-tabs').count()).toBe(0);
      expect(await page.locator('.festival-panel .festival-tab').count()).toBe(0);
      expect(await page.locator('.festival-panel').textContent()).not.toContain('晨钟');
      const values = async () => page.evaluate(() => Object.fromEntries(
        [...document.querySelectorAll<HTMLElement>('[data-countdown]')].map(el => [el.dataset.countdown!, el.textContent]),
      ));
      expect(await values()).toEqual({ days: '02', hours: '03', minutes: '04', seconds: '05' });
      expect(await page.locator('.festival-countdown-time').textContent()).toContain('2027 年 1 月 1 日 00:00');
      expect(await page.locator('.festival-sign').count()).toBe(0);

      await page.evaluate(() => { (window as unknown as { __festivalTest: { clock: { now: number } } }).__festivalTest.clock.now += 1100; });
      await page.waitForTimeout(350);
      expect((await values()).seconds).toBe('04');

      await page.evaluate((at: number) => { (window as unknown as { __festivalTest: { clock: { now: number } } }).__festivalTest.clock.now = at; }, NEWYEAR_START - 500);
      await page.waitForTimeout(350);
      expect(await values()).toEqual({ days: '00', hours: '00', minutes: '00', seconds: '01' });

      await page.evaluate((at: number) => { (window as unknown as { __festivalTest: { clock: { now: number } } }).__festivalTest.clock.now = at; }, NEWYEAR_START);
      await page.waitForTimeout(400);
      expect(await page.locator('.festival-countdown').count()).toBe(0);
      await page.locator('#festival-sign').waitFor({ state: 'visible' });
      expect(await page.locator('.festival-message').textContent()).toContain('新岁已启，活动现已开放');
      expect(await entry.isVisible()).toBe(true);
      expect(await entry.getAttribute('data-phase')).toBe('active');

      await page.evaluate((at: number) => { (window as unknown as { __festivalTest: { clock: { now: number } } }).__festivalTest.clock.now = at; }, NEWYEAR_END);
      await page.waitForTimeout(400);
      expect(await page.locator('.festival-panel[open]').count()).toBe(0);
      expect(await entry.isVisible()).toBe(false);
      expect(await entry.getAttribute('data-phase')).toBe('ended');
      await page.evaluate(() => {
        (window as unknown as { __festivalTest: { panel: import('../src/festivalPanel').FestivalPanel } }).__festivalTest.panel.dispose();
      });
    } finally { await page.close(); }
  }, 15_000);

  it('每日任务从 HUD 挂牌打开，包含每日任务、长期成就、每周悬赏，游戏菜单不再有该页签', async () => {
    const { page, handle } = await fixture.open(1280, 800, false);
    try {
      await handle.evaluate((hud: Hud) => {
        const state = HudUI.questSnapshot(HudUI.readQuestState(undefined, 15, Date.now()), 1, 15);
        const sent: unknown[] = [];
        const daily = new HudUI.DailyPanel(hud, msg => { sent.push(msg); return true; }, () => state);
        daily.onBadge = ready => hud.setDailyNotice(ready);
        hud.onDaily = () => daily.show();
        (window as unknown as { __dailyTest: unknown }).__dailyTest = { daily, sent, state };
      });

      const entry = page.locator('#hud .hud-daily');
      expect(await entry.isVisible()).toBe(true);
      expect(await entry.textContent()).toContain('每日任务');

      await entry.click();
      await page.locator('#daily-panel[open]').waitFor({ state: 'visible' });
      expect(await page.locator('#daily-panel .festival-tab').allTextContents()).toEqual(['每日任务', '长期成就', '每周悬赏']);
      expect(await page.locator('#daily-panel').textContent()).toContain('每日任务');
      expect(await page.locator('#daily-panel').textContent()).not.toContain('岁启新元');

      await page.locator('#daily-panel .festival-tab').filter({ hasText: '每周悬赏' }).click();
      expect(await page.locator('#daily-panel .festival-heading').textContent()).toBe('每周悬赏');
      await page.locator('#daily-panel .festival-tab').filter({ hasText: '长期成就' }).click();
      expect(await page.locator('#daily-panel .festival-heading').textContent()).toBe('长期成就');

      const notice = await handle.evaluate((_hud: Hud) => {
        const test = (window as unknown as { __dailyTest: { daily: import('../src/dailyPanel').DailyPanel; state: import('@mmo/shared').QuestSnapshot } }).__dailyTest;
        const ready = { ...test.state, meta: { ...test.state.meta, daily: { ...test.state.meta.daily, progress: test.state.meta.daily.progress.map(() => 999) } } };
        test.daily.setState(ready);
        return {
          ready: HudUI.dailyRewardReady(ready),
          dailyNotice: document.querySelector('.hud-daily')!.classList.contains('notice'),
          menuNotice: document.querySelector('.hud-menu')!.classList.contains('notice'),
          festivalNotice: document.querySelector('.hud-festival')!.classList.contains('notice'),
        };
      });
      expect(notice.ready).toBe(true);
      expect(notice.dailyNotice).toBe(true);
      expect(notice.menuNotice).toBe(false);
      expect(notice.festivalNotice).toBe(false);

      await page.locator('#daily-panel .panel-close').click();
      expect(await page.locator('#daily-panel[open]').count()).toBe(0);

      await page.locator('.hud-menu').click();
      await page.locator('#game-menu[open]').waitFor({ state: 'visible' });
      expect(await page.locator('#menu-daily-tab').count()).toBe(0);
      expect(await page.locator('#game-menu').textContent()).not.toContain('盼头');
      await page.locator('#game-menu .panel-close').click();

      await handle.evaluate(() => {
        const test = (window as unknown as { __dailyTest: { daily: import('../src/dailyPanel').DailyPanel } }).__dailyTest;
        test.daily.dispose();
      });
    } finally { await page.close(); }
  }, 15_000);

  it.each([[1280, 800, false], [390, 844, true], [320, 568, true], [844, 390, true], [568, 320, true]] as const)(
    '入口在 %i×%i 不压小地图、不超出视口，矮横屏贴合地图顶部', async (width, height, mobile) => {
      const { page, handle } = await fixture.open(width, height, mobile);
      try {
        const info = await handle.evaluate((hud: Hud) => {
          hud.setFestivalPhase('before');
          hud.setDailyNotice(false);
          const entry = document.querySelector<HTMLElement>('#hud .hud-festival')!;
          const daily = document.querySelector<HTMLElement>('#hud .hud-daily')!;
          const map = document.querySelector<HTMLElement>('.minimap')!;
          const e = entry.getBoundingClientRect(), d = daily.getBoundingClientRect(), m = map.getBoundingClientRect();
          const overlaps = (a: DOMRect, b: DOMRect) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
          const inViewport = (r: DOMRect) => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
          return {
            visible: !entry.hidden && e.width > 0 && e.height > 0,
            dailyVisible: !daily.hidden && d.width > 0 && d.height > 0,
            overlapsMap: overlaps(e, m),
            dailyOverlapsMap: overlaps(d, m),
            dailyOverlapsEntry: overlaps(d, e),
            inViewport: inViewport(e),
            dailyInViewport: inViewport(d),
            entryTop: Math.round(e.top), dailyTop: Math.round(d.top), mapTop: Math.round(m.top),
            borderRadius: getComputedStyle(entry).borderRadius,
            dailyBorderRadius: getComputedStyle(daily).borderRadius,
            children: [...entry.children].map(el => el.className),
            dailyChildren: [...daily.children].map(el => el.className),
            dailyText: daily.textContent,
          };
        });
        expect(info.visible).toBe(true);
        expect(info.dailyVisible).toBe(true);
        expect(info.dailyText).toContain('每日任务');
        expect(info.overlapsMap).toBe(false);
        expect(info.dailyOverlapsMap).toBe(false);
        expect(info.dailyOverlapsEntry).toBe(false);
        expect(info.inViewport).toBe(true);
        expect(info.dailyInViewport).toBe(true);
        expect(info.borderRadius).toBe('0px');
        expect(info.dailyBorderRadius).toBe('0px');
        expect(info.children).toEqual(['hud-hanging-rod', 'hud-hanging-plaque', 'hud-hanging-tassel']);
        expect(info.dailyChildren).toEqual(['hud-hanging-rod', 'hud-hanging-plaque', 'hud-hanging-tassel']);
        if (width > height && height <= 520) {
          expect(Math.abs(info.entryTop - info.mapTop)).toBeLessThanOrEqual(1);
          expect(Math.abs(info.dailyTop - info.mapTop - 42)).toBeLessThanOrEqual(1);
        }
      } finally { await page.close(); }
    }, 20_000);
});