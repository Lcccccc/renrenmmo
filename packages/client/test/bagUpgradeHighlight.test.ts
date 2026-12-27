import { describe, expect, it } from 'vitest';
import { attributeStats, EMPTY_ALLOCATION, equipmentAttributes, type AttributeState, type Equipment } from '@mmo/shared';
import type { Hud } from '../src/hud';
import { setupHud } from './hudFixture';

const chromiumPath = process.env.MMO_AUTH_TEST_CHROMIUM;

function archerAttributes(level: number, gear: Equipment): AttributeState {
  const allocation = { ...EMPTY_ALLOCATION };
  return {
    t: 'attributeState', classId: 'archer', level, allocation,
    ...attributeStats('archer', level, allocation, equipmentAttributes('archer', allocation, gear)),
  };
}

describe.skipIf(!chromiumPath)('背包装备提升提示', () => {
  it('满足穿戴门槛且试穿纯提升时高亮并显示可提升，升级后即时重算', async () => {
    const fixture = await setupHud(chromiumPath!);
    try {
      for (const [width, height] of [[1366, 768], [390, 844]] as const) {
        const mobile = width < 1000;
        const { page, handle } = await fixture.open(width, height, mobile);
        const gear: Equipment = { chest: 'woodland_chest', shoulders: 'woodland_shoulders', mainHand: 'bow_1' };
        await handle.evaluate((hud: Hud, state: AttributeState) => {
          hud.enterPlayer({ name: '游侠', level: 4, classId: 'archer' }, 'female');
          hud.setInventory({ gold: 0, slots: [
            { item: 'scout_chest', count: 1 },
            { item: 'gale_chest', count: 1 },
            { item: 'woodland_chest', count: 1 },
            { item: 'plate_chest_1', count: 1 },
            { item: 'scout_shoulders', count: 1 },
          ] }, { chest: 'woodland_chest', shoulders: 'woodland_shoulders', mainHand: 'bow_1' });
          hud.setAttributes(state);
          hud.toggleBag();
        }, archerAttributes(4, gear));
        if (width < height) await page.locator('.armory-tab[data-tab="pack"]').tap();
        const cell = (index: number) => page.locator(`.armory-pack .pack-cell[data-index="${index}"]`);
        // 4 级时 5 级装备仍锁定，不显示提升提示。
        expect(await cell(0).locator('.level-lock').textContent()).toBe('5级');
        expect(await cell(0).evaluate((el: HTMLElement) => el.classList.contains('upgrade'))).toBe(false);

        await handle.evaluate((hud: Hud, state: AttributeState) => {
          hud.setAttributes(state);
          hud.setProgression(5, 3528);
        }, archerAttributes(5, gear));
        expect(await cell(0).evaluate((el: HTMLElement) => el.classList.contains('upgrade'))).toBe(true);
        expect(await cell(0).getAttribute('data-upgrade')).toBe('true');
        expect(await cell(0).locator('.level-lock').count()).toBe(0);
        expect(await cell(0).locator('.upgrade-badge').textContent()).toBe('可提升');
        expect(await cell(0).getAttribute('aria-label')).toContain('可穿戴并提升属性');
        expect(await cell(1).locator('.level-lock').textContent()).toBe('10级');
        expect(await cell(1).evaluate((el: HTMLElement) => el.classList.contains('upgrade'))).toBe(false);
        expect(await cell(2).evaluate((el: HTMLElement) => el.classList.contains('upgrade'))).toBe(false);
        expect(await cell(3).evaluate((el: HTMLElement) => el.classList.contains('upgrade'))).toBe(false);
        expect(await cell(4).evaluate((el: HTMLElement) => el.classList.contains('upgrade'))).toBe(true);

        const box = await cell(0).boundingBox();
        const badge = await cell(0).locator('.upgrade-badge').boundingBox();
        expect(badge!.x).toBeGreaterThanOrEqual(box!.x);
        expect(badge!.y).toBeGreaterThanOrEqual(box!.y);
        expect(badge!.x + badge!.width).toBeLessThanOrEqual(box!.x + box!.width + 1);
        expect(badge!.y + badge!.height).toBeLessThanOrEqual(box!.y + box!.height + 1);
        const highlightShadow = await cell(0).evaluate((el: HTMLElement) => getComputedStyle(el).boxShadow);
        const plainShadow = await cell(2).evaluate((el: HTMLElement) => getComputedStyle(el).boxShadow);
        expect(highlightShadow).not.toBe(plainShadow);
        await page.screenshot({ path: `test/bag-upgrade-${width}x${height}.png` });

        await handle.evaluate((hud: Hud, state: AttributeState) => {
          hud.setAttributes(state);
          hud.setProgression(10, 4500);
        }, archerAttributes(10, gear));
        expect(await cell(1).evaluate((el: HTMLElement) => el.classList.contains('upgrade'))).toBe(true);
        expect(await cell(1).locator('.upgrade-badge').textContent()).toBe('可提升');
        await page.close();
      }
    } finally {
      await fixture.browser.close();
    }
  }, 60_000);
});