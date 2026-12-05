// AUGX Hub: one installable owner app that opens every page, with a tab back to the hub.
import { test, expect } from './fixtures.js';

test.describe('AUGX Hub', () => {
    test('lists every page and is its own app covering the whole site', async ({ page, errors }) => {
        await page.goto('hub.html');
        const hrefs = await page.locator('a.tile').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
        expect(hrefs).toEqual(['cashier.html', 'kitchen.html', 'shop.html', 'admin.html', 'https://augustx-stock.firebaseapp.com/?hub=1', 'hiw-admin.html', 'order.html', 'hiw.html']);
        for (const h of hrefs.filter((x) => !/^https:/.test(x))) expect((await page.request.get(h)).ok()).toBe(true);

        const m = await (await page.request.get('hub.webmanifest')).json();
        expect(m.id).toBe('./hub.html');
        expect(m.start_url).toBe('./hub.html');
        expect(m.scope).toBe('./');
        expect(m.shortcuts.map((s) => s.url)).toEqual(['./cashier.html?hub=1', './kitchen.html?hub=1', './shop.html?hub=1', './admin.html?hub=1']);
        for (const icon of m.icons) expect((await page.request.get(icon.src)).ok()).toBe(true);
        expect(errors).toEqual([]);
    });

    test('a page opened from the hub gets a tab back to the hub', async ({ page, errors }) => {
        await page.goto('hub.html');
        await page.locator('a.tile[href="kitchen.html"]').click();
        await expect(page).toHaveURL(/kitchen\.html$/);
        const tab = page.locator('#augx-hub-btn');
        await expect(tab).toBeVisible();
        await tab.click();
        await expect(page).toHaveURL(/hub\.html$/);
        expect(errors).toEqual([]);
    });

    test('a page opened on its own has no hub tab', async ({ page, errors }) => {
        await page.goto('kitchen.html');
        await expect(page.locator('.kitchen-header, header').first()).toBeVisible();
        await expect(page.locator('#augx-hub-btn')).toHaveCount(0);
        expect(errors).toEqual([]);
    });

    test('a long-press shortcut (?hub=1) shows the tab and cleans the address', async ({ page, errors }) => {
        await page.goto('kitchen.html?hub=1');
        await expect(page.locator('#augx-hub-btn')).toBeVisible();
        await expect(page).toHaveURL(/kitchen\.html$/);
        expect(errors).toEqual([]);
    });
});
