import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EQUIP_SLOTS, WOLF_GUARD, type Equipment } from '@mmo/shared';
import type { Hud } from '../src/hud';
import { setupHud } from './hudFixture';

declare const HudUI: typeof import('./hudBrowser');
const chromiumPath = process.env.MMO_AUTH_TEST_CHROMIUM;

describe.skipIf(!chromiumPath)('九格装备栏', () => {
  let fixture: Awaited<ReturnType<typeof setupHud>>;
  beforeAll(async () => { fixture = await setupHud(chromiumPath!); }, 30_000);
  afterAll(async () => { await fixture?.browser.close(); });

  it.each([[1280,800], [390,844], [844,390], [568,320], [600,320], [640,320]])(
    '%d×%d 的九格互不遮挡，试穿和卸下只选择点击的部位', async (width,height) => {
      const mobile = width < 1000;
      const { page, handle } = await fixture.open(width,height,mobile);
      page.setDefaultTimeout(3000);
      try {
        const sent = await handle.evaluateHandle((hud: Hud, gear: Equipment) => {
          hud.enterPlayer({ name:'铁匠学徒',classId:'adventurer',level:30 },'male');
          hud.setHp(100,100);
          const requests: string[][] = [];
          hud.onUnequip = (slot,item) => { requests.push([slot,item]); };
          hud.setInventory({gold:20,slots:[{item:'mail_shoulders_1',count:1},{item:'mail_belt_1',count:1}]},
            gear,undefined,{}, {},{ shoulders:3,belt:5 });
          hud.toggleBag();
          return requests;
        },WOLF_GUARD);
        await page.evaluate(() => document.fonts.ready);
        const slots = await page.locator('.gear-socket').evaluateAll((buttons: HTMLElement[]) => {
          const all = [...buttons,...document.querySelectorAll('.paperdoll .avatar-rotate,.paperdoll .avatar-focus,.armory-summary')];
          const stats = document.querySelector('.armory-summary')!;
          const summary = stats.getBoundingClientRect();
          if (!stats.contains(document.elementFromPoint(summary.x+summary.width/2,summary.y+summary.height/2)))
            throw Error('打开时看不到基础属性');
          for (const el of buttons) {
            const r = el.getBoundingClientRect();
            if (r.width<36 || r.height<36) throw Error('装备格过小 '+el.dataset.slot);
            if (!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))
              throw Error('打开时不能直接点击 '+el.dataset.slot);
            for (const other of all) {
              if (el===other) continue;
              const b=other.getBoundingClientRect();
              if (b.top<r.bottom && b.bottom>r.top && b.left<r.right && b.right>r.left)
                throw Error('装备格被遮住 '+el.dataset.slot);
            }
          }
          return buttons.map(b=>b.dataset.slot);
        });
        expect(slots).toEqual(EQUIP_SLOTS);
        const activate = (selector:string) => mobile ? page.locator(selector).tap() : page.locator(selector).click();
        const focus = '.paperdoll .avatar-focus';
        await activate(focus);
        expect(await page.locator(focus).getAttribute('aria-label')).toBe('查看全身');
        await activate(focus);
        expect(await page.locator(focus).getAttribute('aria-label')).toBe('近看头部');
        expect(await sent.jsonValue()).toEqual([]);
        for (const [slot,index] of [['shoulders',0],['belt',1]] as const) {
          const selector = '.gear-socket[data-slot="'+slot+'"]';
          await activate(selector);
          expect(await page.locator('.armory .pack-cell:not(.empty)').count()).toBe(1);
          await activate('.armory .pack-cell[data-index="'+index+'"]');
          expect(await page.locator('.gear-socket.trying').getAttribute('data-slot')).toBe(slot);
          expect(await page.locator('.gear-socket[data-slot="chest"] .wolf_guard_chest').count()).toBe(1);
          expect(await page.locator('.gear-socket[data-slot="legs"] .wolf_guard_legs').count()).toBe(1);
          await activate('.armory-actions button:text-is("取消")');
          await activate('.armory-actions button:text-is("卸下")');
          if (await page.locator('.armory-tab[data-tab="character"]').isVisible())
            await activate('.armory-tab[data-tab="character"]');
        }
        expect(await sent.jsonValue()).toEqual([['shoulders','wolf_guard_shoulders'],['belt','wolf_guard_belt']]);
      } finally { await page.close(); }
    },20_000);

  it('铁匠工坊可按肩部或腰带筛选已穿戴和行囊中的物品', async () => {
    const { page,handle } = await fixture.open(1280,800,false);
    try {
      await handle.evaluate((hud: Hud,gear: Equipment) => {
        const forge = new HudUI.EnhancePanel(hud.itemTooltip);
        document.querySelector('#hud')!.append(forge.element);
        forge.inventory({gold:100,slots:[{item:'mail_shoulders_1',count:1},{item:'mail_belt_1',count:1}]},gear);
        forge.show('adventurer');
      },WOLF_GUARD);
      for (const [name,slot] of [['肩部','shoulders'],['腰带','belt']]) {
        await page.locator('.forge-search').fill(name);
        expect(await page.locator('.forge-recipe').count()).toBe(2);
        for (const kind of ['equipped','bag'])
          expect(await page.locator('.forge-recipe[data-kind="'+kind+'"]').getAttribute('data-slot')).toBe(slot);
      }
    } finally { await page.close(); }
  });
});
