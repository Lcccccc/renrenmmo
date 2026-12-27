import { describe, expect, it } from 'vitest';
import { attributeStats, EMPTY_ALLOCATION, equipmentAttributes, ITEMS, type AttributeState, type Equipment } from '@mmo/shared';
import type { Hud } from '../src/hud';
import { setupHud } from './hudFixture';

const chromiumPath = process.env.MMO_AUTH_TEST_CHROMIUM;

function attributes(gear: Equipment, level = 15): AttributeState {
  const allocation = { ...EMPTY_ALLOCATION };
  return {
    t: 'attributeState', classId: 'mage', level, allocation,
    ...attributeStats('mage', level, allocation, equipmentAttributes('mage', allocation, gear)),
  };
}

describe.skipIf(!chromiumPath)('换装备属性对比弹窗', () => {
  it('空部位为两列、替换为三列，悬停与弹窗一致且不再内联在详情下', async () => {
    const fixture = await setupHud(chromiumPath!);
    try {
      for (const [width, height] of [[1366, 768], [390, 844], [844, 390]] as const) {
        const mobile = width < 1000;
        const { page, handle } = await fixture.open(width, height, mobile);
        const gear: Equipment = { head: 'cloth_head_1' };
        await handle.evaluate((hud: Hud, msg: AttributeState) => {
          hud.enterPlayer({ name: '测试', level: msg.level, classId: msg.classId }, 'female');
          hud.setInventory({ gold: 0, slots: [{ item: 'cloth_head_1', count: 1 }] }, {});
          hud.setAttributes(msg);
          hud.toggleBag();
        }, attributes({}));
        if (width < height) await page.locator('.armory-tab[data-tab="pack"]').tap();
        const cell = page.locator('.armory-pack .pack-cell[data-index="0"]');
        await cell[mobile ? 'tap' : 'click']();
        const dialog = page.locator('dialog.equip-compare-dialog');
        await dialog.waitFor({ state: 'visible' });
        // 点选装备后操作详情直接弹出，对比表也放在同一个弹窗里，不再保留内联操作框。
        expect(await dialog.locator('.armory-detail .item-tooltip-comparison').count()).toBe(1);
        expect(await dialog.getByRole('button', { name: '确认装备' }).isVisible()).toBe(true);
        expect(await dialog.getByRole('button', { name: '取消' }).isVisible()).toBe(true);
        expect(await dialog.getByRole('button', { name: '丢弃…' }).isVisible()).toBe(true);
        expect(await page.locator('#bag-panel > .armory-detail').isVisible()).toBe(false);
        expect(await dialog.locator('thead th').allTextContents()).toEqual(['要装备的物品', '提升属性']);
        const row = dialog.locator('tbody tr');
        expect(await row.locator('td').count()).toBe(2);
        expect(await row.locator('td').nth(0).textContent()).toContain(ITEMS.cloth_head_1.name);
        expect(await row.locator('td').nth(1).textContent()).toMatch(/[+-]\d/);
        const box = await dialog.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
        expect(box!.y + box!.height).toBeLessThanOrEqual(height + 1);
        expect(await dialog.evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        const close = dialog.locator('.equip-compare-close');
        const closeBox = await close.boundingBox();
        if (mobile) {
          expect(closeBox!.height).toBeGreaterThanOrEqual(44);
          expect(closeBox!.width).toBeGreaterThanOrEqual(44);
        }
        await page.screenshot({ path: `test/equip-compare-empty-${width}x${height}.png` });
        await close[mobile ? 'tap' : 'click']();
        expect(await dialog.evaluate((el: HTMLDialogElement) => el.open)).toBe(false);
        if (!mobile) {
          await cell.hover();
          const hover = page.locator('#item-tooltip');
          await hover.waitFor({ state: 'visible' });
          expect(await hover.locator('.equip-compare-table[data-columns="2"] thead th').allTextContents())
            .toEqual(['要装备的物品', '提升属性']);
          await page.mouse.move(2, 2);
        }

        await handle.evaluate((hud: Hud, msg: AttributeState) => {
          hud.setInventory({ gold: 0, slots: [{ item: 'cloth_head_2', count: 1 }] }, { head: 'cloth_head_1' },
            undefined, {}, {}, { head: 3 });
          hud.setAttributes(msg);
        }, attributes(gear));
        if (width < height) await page.locator('.armory-tab[data-tab="pack"]').tap();
        await cell[mobile ? 'tap' : 'click']();
        await dialog.waitFor({ state: 'visible' });
        expect(await dialog.locator('thead th').allTextContents()).toEqual(['原装备', '要替换的装备', '提升属性']);
        expect(await row.locator('td').count()).toBe(3);
        expect(await row.locator('td').nth(0).textContent()).toContain(ITEMS.cloth_head_1.name);
        expect(await row.locator('td').nth(0).textContent()).toContain('+3');
        expect(await row.locator('td').nth(1).textContent()).toContain(ITEMS.cloth_head_2.name);
        expect(await row.locator('td').nth(2).locator('li').count()).toBeGreaterThan(0);
        expect(await dialog.evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        await page.screenshot({ path: `test/equip-compare-replace-${width}x${height}.png` });
        await page.keyboard.press('Escape');
        expect(await dialog.evaluate((el: HTMLDialogElement) => el.open)).toBe(false);
        await page.close();
      }
    } finally {
      await fixture.browser.close();
    }
  }, 60_000);
});