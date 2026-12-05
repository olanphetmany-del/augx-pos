// WhatsApp Business on Android: the first WhatsApp button asks which app, remembers it,
// and then opens WhatsApp Business straight to the customer chat.
import { test, expect, seedData } from './fixtures.js';

function db() {
    const d = seedData();
    d.preorders = {
        p2: {
            no: 'PO-T2', status: 'arrived', name: 'Smoke Dunk', variant: '43', qty: 1, customerName: 'Kham', customerPhone: '+8562077778888',
            total: 1000000, paid: 1000000, cur: 'LAK', store: 'shop', createdAt: Date.now() - 86400000, etaFrom: Date.now(), etaTo: Date.now(),
            orderedAt: 1, shippedAt: 2, arrivedAt: 3, pickupBy: 4, payments: { y1: { kind: 'full', amt: 1000000, method: 'cash', at: 1, lak: 1000000 } },
        },
    };
    return d;
}
test.use({ db: db(), userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-A556E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' });

test('first WhatsApp press asks once, then opens WhatsApp Business to the chat', async ({ page, errors }) => {
    await page.goto('shop.html');
    await expect(page.locator('#login-overlay')).toBeHidden();
    // record where the page tries to go instead of leaving it
    await page.evaluate(() => {
        window.__went = [];
        window.confirm = () => true;
        window.open = (u) => { window.__went.push(u); return null; };
        window.waNavigate = (u) => { window.__went.push(u); };
    });
    await page.evaluate(() => window.AXPO.open());
    await page.locator('[data-open="p2"]').click();
    await page.locator('[data-a="wa-arrived"]').click();
    await expect(page.locator('.sx-box', { hasText: 'WhatsApp Business' })).toBeVisible();
    await page.locator('[data-w="biz"]').click();
    const went = await page.evaluate(() => window.__went);
    expect(went).toHaveLength(1);
    expect(went[0]).toMatch(/^intent:\/\/send\?phone=8562077778888&text=.+#Intent;scheme=whatsapp;package=com\.whatsapp\.w4b;/);
    // second press: no question, straight to WhatsApp Business
    await page.locator('[data-a="wa-arrived"]').click();
    await expect(page.locator('.sx-box')).toHaveCount(0);
    expect(await page.evaluate(() => window.__went.length)).toBe(2);
    expect(errors).toEqual([]);
});
