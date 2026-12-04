// รับหิ้ว (pre-order from Korea): customer storefront hiw.html + owner back office hiw-admin.html.
// Full loop against the fake Firebase: customer orders with a slip → owner confirms the slip →
// marks an item out of stock → customer picks a refund → owner sees it in the refund list.
import { test, expect, OWNER, STAFF } from './fixtures.js';

const fakeDb = (page, path) => page.evaluate((p) => window.__fakeDb.get(p), path);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function hiwData(now = Date.now()) {
    const iso = (t) => new Date(t).toISOString().slice(0, 10);
    return {
        hiw: {
            pub: {
                settings: { shop: 'Smoke Hiw', tag: 'tag', wa: '02055550000', bank: 'BCEL One', accNo: '0302 1000', accName: 'SMOKE', round: { name: 'R1', close: iso(now + 5 * 864e5), fly: iso(now + 9 * 864e5) } },
                products: {
                    p1: { name: 'Smoke Toner', cat: 'skin', sell: 471000, best: 1 },
                    p2: { name: 'Smoke Mask', cat: 'mask', sell: 189000 },
                    p3: { name: 'Hidden Thing', cat: 'other', sell: 1000, hidden: true },
                },
            },
            priv: { settings: { rate: 15.9, buffer: 3, fee: 15, step: 1000 }, pmeta: { p1: { store: 'Olive Young', won: 25000 }, p2: { store: 'Daiso', won: 10000 } } },
        },
    };
}

test.describe('hiw.html (customer)', () => {
    test.use({ db: hiwData(), user: null });

    test('order with a slip lands in hiw/orders and the customer can track it', async ({ page, errors }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('hiw.html');
        await expect(page.getByText('Smoke Toner').first()).toBeVisible();
        await expect(page.getByText('Hidden Thing')).toHaveCount(0);
        // add 2 toners + 1 mask, then remove the mask from the cart sheet
        await page.locator('.add').first().click();
        await page.locator('[data-a=cp][data-id=p1]').first().click();
        await page.locator('[data-a=cp][data-id=p2]').first().click();
        await page.click('[data-a=cart]');
        await page.click('.sheet [data-a=crm][data-id=p2]');
        await expect(page.locator('.sheet .tot')).toContainText('942,000');
        await page.click('[data-a=checkout]');
        await expect(page.locator('[data-a=deliv]')).toHaveCount(0); // no pick-up/delivery choice
        await page.fill('#f_n', 'Bibi');
        await page.fill('#f_p', '020 5738 8383');
        await page.click('[data-a=place]'); // no slip yet → refused
        expect(await fakeDb(page, 'hiw/orders')).toBeNull();
        await page.setInputFiles('input[data-f=slip]', { name: 'slip.png', mimeType: 'image/png', buffer: PNG });
        await expect(page.locator('.sheet .up img')).toBeVisible();
        await page.click('[data-a=place]');
        await expect(page.getByText('#1001')).toBeVisible();

        const orders = await fakeDb(page, 'hiw/orders');
        const o = Object.values(orders)[0];
        expect(o).toMatchObject({ no: 1001, name: 'Bibi', total: 942000, pay: 'pend', deliv: 'pick', addr: '' });
        expect(o.items).toEqual([{ pid: 'p1', n: 'Smoke Toner', q: 2, s: 471000, st: 'wait' }]);
        expect(o.slip).toMatch(/^data:image\//);
        const track = await fakeDb(page, 'hiw/track/' + o.tok);
        expect(track).toMatchObject({ no: 1001, pay: 'pend', total: 942000 });
        expect(JSON.stringify(track)).not.toContain('Bibi'); // no name/phone on the public tracking record
        expect(await fakeDb(page, 'hiw/throttle/02057388383')).toBeGreaterThan(0);

        await page.click('[data-a=gotrack]');
        await expect(page.locator('main')).toContainText('ຮ້ານກຳລັງກວດສະລິບ');
        expect(errors).toEqual([]);
    });

    test('brand chips filter the shop (brand guessed from the name)', async ({ page, errors }) => {
        await page.goto('hiw.html');
        await expect(page.locator('.chips.brands')).toContainText('Smoke');
        await page.click('[data-a=brand][data-v=smoke]');
        await expect(page.locator('.p .nm', { hasText: 'Smoke Toner' }).first()).toBeVisible();
        await page.click('[data-a=brand][data-v=all]');
        expect(errors).toEqual([]);
    });

    test('installable: manifest and icons load', async ({ page, errors }) => {
        await page.goto('hiw.html');
        const href = await page.getAttribute('link[rel=manifest]', 'href');
        const m = await page.evaluate(async (h) => (await fetch(h)).json(), href);
        expect(m).toMatchObject({ start_url: './hiw.html', display: 'standalone' });
        for (const i of m.icons) expect((await page.request.get(i.src)).ok()).toBe(true);
        expect(errors).toEqual([]);
    });

    test('ask-for-an-item request is saved', async ({ page, errors }) => {
        await page.goto('hiw.html');
        await page.click('[data-a=ct][data-v=req]');
        await page.fill('#r_w', 'Laneige Lip Mask');
        await page.fill('#r_p', '02099998888');
        await page.click('[data-a=reqsend]');
        await expect.poll(() => fakeDb(page, 'hiw/requests')).not.toBeNull();
        const r = Object.values(await fakeDb(page, 'hiw/requests'))[0];
        expect(r).toMatchObject({ what: 'Laneige Lip Mask', phone: '02099998888', qty: 1 });
        expect(errors).toEqual([]);
    });
});

test.describe('hiw-admin.html (owner)', () => {
    const now = Date.now();
    const data = hiwData(now);
    data.hiw.orders = {
        o1: { no: 1001, tok: 'TOKaaaaaaaaaaaa1', name: 'Bibi', phone: '02057388383', total: 942000, pay: 'pend', slip: 'data:image/png;base64,AAAA', deliv: 'pick', at: now - 6e5, items: [{ pid: 'p1', n: 'Smoke Toner', q: 2, s: 471000, st: 'wait' }] },
        o2: { no: 1002, tok: 'TOKbbbbbbbbbbbb2', name: 'Noy', phone: '02011112222', total: 189000, pay: 'pend', slip: 'data:image/png;base64,AAAA', deliv: 'send', addr: 'VTE', at: now - 3e5, items: [{ pid: 'p2', n: 'Smoke Mask', q: 1, s: 189000, st: 'wait' }] },
    };
    data.hiw.track = {
        TOKaaaaaaaaaaaa1: { no: 1001, pay: 'pend', total: 942000, items: [{ n: 'Smoke Toner', q: 2, s: 471000, st: 'wait' }] },
        TOKbbbbbbbbbbbb2: { no: 1002, pay: 'pend', total: 189000, items: [{ n: 'Smoke Mask', q: 1, s: 189000, st: 'wait' }] },
    };
    test.use({ db: data, user: OWNER });

    test('slip check → buy list by store → out of stock → customer refund', async ({ page, errors }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('hiw-admin.html');
        await expect(page.locator('.todo').first()).toContainText('ตรวจสลิป');
        await page.click('[data-a=go][data-v=orders]');
        await expect(page.locator('.warn').first()).toContainText('#100'); // same slip on both orders
        await page.locator('[data-a=okpay][data-id=o1]').click();
        await expect.poll(() => fakeDb(page, 'hiw/orders/o1/pay')).toBe('ok');
        expect(await fakeDb(page, 'hiw/track/TOKaaaaaaaaaaaa1/pay')).toBe('ok');
        expect(await fakeDb(page, 'hiw/orders/o1/slip')).toBe('data:image/png;base64,AAAA'); // untouched

        await page.click('[data-a=ot][data-v=buy]');
        await expect(page.locator('main')).toContainText('Olive Young');
        await expect(page.locator('main')).toContainText('Bibi ×2');
        await page.click('[data-a=oos][data-id=p1]');
        await expect.poll(() => fakeDb(page, 'hiw/track/TOKaaaaaaaaaaaa1/items/0/st')).toBe('ask');

        // the customer answers on the tracking page; the owner app applies it
        await page.evaluate(() => window.firebase.database().ref('hiw/track/TOKaaaaaaaaaaaa1/req/0').set('refund'));
        await expect.poll(() => fakeDb(page, 'hiw/orders/o1/items/0/st')).toBe('refund');
        expect(await fakeDb(page, 'hiw/track/TOKaaaaaaaaaaaa1/req')).toBeNull();
        await page.click('[data-a=ot][data-v=home]');
        await page.click('[data-a=go][data-v=refund]');
        await expect(page.locator('main')).toContainText('942,000');
        expect(errors).toEqual([]);
    });

});

// ค่าหิ้วเป็นบาทต่อชิ้น: ของปกติ 200 บาท · เมกอัพ/เล็บ 100 บาท · หน้าร้านโชว์ ₩ + ≈ กีบรวมค่าหิ้ว
function feeData() {
    const d = hiwData();
    d.hiw.pub.products = {
        p1: { name: 'Fee Toner', cat: 'skin', sell: 546000, won: 25000, fee: 136000, size: '50ml × 2' },
        p4: { name: 'Fee Tint', cat: 'makeup', sell: 232000, won: 10000, wonFull: 16000, fee: 68000 },
        p5: { name: 'Heavy Toner', cat: 'skin', sell: 1, won: 25000, fee: 0, size: '250ml', heavy: true },
    };
    d.hiw.priv = { settings: { rate: 15.9, buffer: 3, fee: 0, step: 1000, thb: 680, feeThb: 200, feeLite: 100, feeHeavy: 300, heavyMl: 200 }, pmeta: { p1: { store: 'Olive Young', won: 25000 }, p4: { store: 'Olive Young', won: 10000, wonFull: 16000 }, p5: { store: 'Olive Young', won: 25000 } } };
    return d;
}

test.describe('hiw baht service fee (customer)', () => {
    test.use({ db: feeData(), user: null });

    test('card shows won with kip incl. fee; cart splits item price and fee', async ({ page, errors }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('hiw.html');
        await expect(page.locator('.p', { hasText: 'Fee Toner' })).toContainText('₩25,000');
        await expect(page.locator('.p', { hasText: 'Fee Toner' }).locator('.psz')).toContainText('50ml × 2');
        await expect(page.locator('.p', { hasText: 'Fee Toner' }).locator('.prk')).toContainText('546,000');
        await expect(page.locator('.p', { hasText: 'Fee Tint' }).locator('.pfull')).toContainText('₩16,000');
        await expect(page.locator('.p', { hasText: 'Fee Tint' }).locator('.pfull')).toContainText('-38%');
        await expect(page.locator('.p', { hasText: 'Fee Toner' }).locator('.pfull')).toHaveCount(0);
        await expect(page.locator('.p', { hasText: 'Heavy Toner' }).locator('.pheavy')).toBeVisible();
        await expect(page.locator('.p', { hasText: 'Fee Toner' }).locator('.pheavy')).toHaveCount(0);
        await page.locator('[data-a=cp][data-id=p1]').first().click();
        await page.locator('[data-a=cp][data-id=p4]').first().click();
        await page.click('[data-a=cart]');
        const sheet = page.locator('.sheet');
        await expect(sheet.locator('.sub2').nth(0)).toContainText('574,000');
        await expect(sheet.locator('.sub2').nth(1)).toContainText('204,000');
        await expect(sheet.locator('.sub2').nth(1)).toContainText('2');
        await expect(sheet.locator('.tot')).toContainText('778,000');
        expect(errors).toEqual([]);
    });
});

test.describe('hiw baht service fee (owner)', () => {
    const d = feeData();
    d.hiw.pub.products.p1.sell = 1; d.hiw.pub.products.p4.sell = 1;
    test.use({ db: d, user: OWNER });

    test('reprice uses 200 baht per item and 100 baht for makeup', async ({ page, errors }) => {
        await page.goto('hiw-admin.html');
        await page.click('[data-a=ot][data-v=more]');
        await page.click('[data-a=sub][data-v=set]');
        await expect(page.locator('#s_feeThb')).toHaveValue('200');
        await page.click('[data-a=reprice]');
        await expect.poll(() => fakeDb(page, 'hiw/pub/products/p1/sell')).toBe(546000);
        expect(await fakeDb(page, 'hiw/pub/products/p1/fee')).toBe(136000);
        expect(await fakeDb(page, 'hiw/pub/products/p4/sell')).toBe(232000);
        expect(await fakeDb(page, 'hiw/pub/products/p4/fee')).toBe(68000);
        expect(await fakeDb(page, 'hiw/pub/products/p4/won')).toBe(10000);
        expect(await fakeDb(page, 'hiw/pub/products/p4/wonFull')).toBe(16000);
        expect(await fakeDb(page, 'hiw/pub/products/p5/sell')).toBe(614000); // 250ml ≥ 200ml → heavy 300 baht
        expect(await fakeDb(page, 'hiw/pub/products/p5/fee')).toBe(204000);
        expect(await fakeDb(page, 'hiw/pub/products/p5/heavy')).toBe(true);
        expect(await fakeDb(page, 'hiw/pub/products/p1/heavy')).toBe(false);
        // product list explains the price: ₩ → item + fee (baht) = sell
        await page.click('[data-a=sub][data-v=""]');
        await page.click('[data-a=sub][data-v=prod]');
        await expect(page.locator('.card', { hasText: 'Fee Tint' })).toContainText('₩10,000 → ของ 164,000 + หิ้ว 68,000 (100฿) = 232,000');
        await expect(page.locator('.card', { hasText: 'Fee Tint' })).not.toContainText('ยังไม่อัปเดต');
        expect(errors).toEqual([]);
    });
});

test.describe('hiw-admin.html (staff account)', () => {
    test.use({ db: hiwData(), user: STAFF });
    test('non-owner accounts are refused', async ({ page, errors }) => {
        await page.goto('hiw-admin.html');
        await expect(page.locator('#login-msg')).toContainText('ไม่มีสิทธิ์');
        expect(await page.locator('#app').isVisible()).toBe(false);
        expect(errors).toEqual([]);
    });
});

// 🏆 Today's Ranking: ອັນດັບ 1–10 ຈາກ Olive Young · ລູກສອນ ▲▼/NEW · ດາວ/ລີວິວ · ຈຸດເດັ່ນ · ຄົນລາວສັ່ງແລ້ວ (≥ 5 ຄົນ)
function rankData() {
    const d = hiwData();
    const P = {};
    for (let i = 1; i <= 7; i++) P['r' + i] = { name: 'Rank Item ' + i, brand: 'Brand' + i, cat: i === 7 ? 'sun' : 'skin', sell: 400000 + i * 1000, won: 20000, wonFull: 30000, rank: i, size: '50ml' };
    Object.assign(P.r1, { rankPrev: 3, rating: 4.8, reviews: 22880, hook: 'ຮູຂຸມຂົນ' });
    Object.assign(P.r2, { rankPrev: 0 });
    P.u1 = { name: 'Unranked Cream', cat: 'skin', sell: 300000 };
    d.hiw.pub.products = P;
    Object.assign(d.hiw.pub.settings, { rankAt: '8/11', ordered: { r1: 6, r2: 2 } });
    return d;
}

test.describe('hiw ranking (customer)', () => {
    test.use({ db: rankData(), user: null });

    test('ranking shows top 3 in order with movement, rating, hook and Lao order count', async ({ page, errors }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('hiw.html');
        const rank = page.locator('section.rank');
        await expect(rank).toContainText("Today's Ranking");
        await expect(rank).toContainText('ອັບເດດ 8/11');
        await expect(rank).toContainText('ສະກິນແຄທີ່ ພ.ສ ເກົາຫຼີກຳລັງນິຍົມ');
        const rows = rank.locator('.rrow');
        await expect(rows).toHaveCount(3);
        await expect(rows.nth(0)).toContainText('Rank Item 1');
        await expect(rows.nth(0).locator('.mv')).toHaveText('▲2');
        await expect(rows.nth(1).locator('.mv')).toHaveText('NEW');
        await expect(rows.nth(2).locator('.mv')).toHaveCount(0);
        await expect(rows.nth(0)).toContainText('★ 4.8 · 22,880');
        await expect(rows.nth(0)).toContainText('ຮູຂຸມຂົນ');
        await expect(rows.nth(0).locator('.bought')).toContainText('6');
        await expect(rows.nth(1).locator('.bought')).toHaveCount(0); // only 2 → hidden
        await expect(rank).not.toContainText('Unranked Cream');
        await rank.locator('[data-a=rkmore]').click();
        await expect(rows).toHaveCount(7);
        await rank.locator('[data-a=rk][data-v=sun]').click();
        await expect(rows).toHaveCount(1);
        await expect(rows.nth(0)).toContainText('Rank Item 7');
        await expect(rows.nth(0).locator('.rn')).toHaveText('1');
        await rows.nth(0).locator('[data-a=cp]').click();
        await expect(page.locator('.cbar')).toContainText('1');
        expect(errors).toEqual([]);
    });
});

test.describe('hiw ranking (owner)', () => {
    const d = rankData();
    d.hiw.orders = {
        o1: { no: 1001, phone: '020 1111 1111', items: [{ pid: 'r3', n: 'Rank Item 3', q: 1, s: 1, st: 'wait' }, { pid: 'r4', n: 'x', q: 1, s: 1, st: 'refund' }] },
        o2: { no: 1002, phone: '02011111111', items: [{ pid: 'r3', n: 'Rank Item 3', q: 2, s: 1, st: 'got' }] },
        o3: { no: 1003, phone: '02022222222', items: [{ pid: 'r3', n: 'Rank Item 3', q: 1, s: 1, st: 'wait' }] },
    };
    test.use({ db: d, user: OWNER });

    test('order counts sync to the storefront; editing the rank keeps the old rank for the arrow', async ({ page, errors }) => {
        await page.goto('hiw-admin.html');
        await expect.poll(() => fakeDb(page, 'hiw/pub/settings/ordered')).toEqual({ r3: 2 });
        await page.click('[data-a=ot][data-v=more]');
        await page.click('[data-a=sub][data-v=prod]');
        await page.locator('.card[data-a=pedit]', { hasText: 'Rank Item 4' }).click();
        await expect(page.locator('#e_rk')).toHaveValue('4');
        await page.fill('#e_rk', '2');
        await page.fill('#e_hk', 'ຜິວໃສ');
        await page.fill('#e_rt', '4.66');
        await page.fill('#e_rv', '1200');
        await page.click('[data-a=psave]');
        await expect.poll(() => fakeDb(page, 'hiw/pub/products/r4/rank')).toBe(2);
        expect(await fakeDb(page, 'hiw/pub/products/r4/rankPrev')).toBe(4);
        expect(await fakeDb(page, 'hiw/pub/products/r4/hook')).toBe('ຜິວໃສ');
        expect(await fakeDb(page, 'hiw/pub/products/r4/rating')).toBe(4.7);
        expect(await fakeDb(page, 'hiw/pub/products/r4/reviews')).toBe(1200);
        expect(await fakeDb(page, 'hiw/pub/settings/rankAt')).toMatch(/^\d{1,2}\/\d{1,2}$/);
        expect(errors).toEqual([]);
    });
});

// 🎨 ສີ / ເບີ: ສິນຄ້າທີ່ມີ opts ຕ້ອງເລືອກສີກ່ອນໃສ່ກະຕ່າ · ສີຕິດໄປກັບອໍເດີ
function shadeData() {
    const d = hiwData();
    d.hiw.pub.products.l1 = { name: 'Shade Tint', cat: 'makeup', sell: 250000, opts: ['01 Peach', '02 Rose'] };
    return d;
}

test.describe('hiw shades (customer)', () => {
    test.use({ db: shadeData(), user: null });

    test('a shade must be chosen; each shade is its own cart line and goes into the order', async ({ page, errors }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('hiw.html');
        const card = page.locator('.p', { hasText: 'Shade Tint' });
        await expect(card.locator('.nopt')).toContainText('2');
        await card.locator('button.add').click();
        await page.locator('.sheet [data-a=needopt]').click();
        await expect(page.locator('.toast')).toContainText('ເລືອກສີ');
        await page.locator('.sheet [data-a=opt][data-v="02 Rose"]').click();
        await page.locator('.sheet [data-a=cp]').click();
        await card.locator('button.add').click();
        await page.locator('.sheet [data-a=opt][data-v="01 Peach"]').click();
        await page.locator('.sheet [data-a=cp]').click();
        await expect(card.locator('button.add')).toContainText('2');
        await page.click('[data-a=cart]');
        await expect(page.locator('.sheet .li')).toHaveCount(2);
        await expect(page.locator('.sheet .lopt').nth(0)).toContainText('02 Rose');
        await page.click('[data-a=checkout]');
        await page.fill('#f_n', 'Nina');
        await page.fill('#f_p', '02055551234');
        await page.locator('input[data-f=slip]').setInputFiles({ name: 'slip.png', mimeType: 'image/png', buffer: PNG });
        await expect(page.locator('.sheet .up img')).toBeVisible();
        await page.click('[data-a=place]');
        await expect(page.locator('.sheet')).toContainText('ສັ່ງສຳເລັດ');
        const orders = await fakeDb(page, 'hiw/orders');
        const its = Object.values(orders)[0].items;
        expect(its.map((i) => i.n).sort()).toEqual(['Shade Tint — 01 Peach', 'Shade Tint — 02 Rose']);
        expect(its.every((i) => i.pid === 'l1' && i.o)).toBe(true);
        expect(errors).toEqual([]);
    });
});

test.describe('hiw shades (owner)', () => {
    test.use({ db: shadeData(), user: OWNER });

    test('shade list is edited one per line', async ({ page, errors }) => {
        await page.goto('hiw-admin.html');
        await page.click('[data-a=ot][data-v=more]');
        await page.click('[data-a=sub][data-v=prod]');
        await page.locator('.card[data-a=pedit]', { hasText: 'Shade Tint' }).click();
        await expect(page.locator('#e_op')).toHaveValue('01 Peach\n02 Rose');
        await page.fill('#e_op', '01 Peach\n03 Berry | Matte\n01 Peach\n');
        await page.click('[data-a=psave]');
        await expect.poll(() => fakeDb(page, 'hiw/pub/products/l1/opts')).toEqual(['01 Peach', '03 Berry / Matte']);
        expect(errors).toEqual([]);
    });
});

// 🗂️ ໜ້າໝວດ: ໝວດຍ່ອຍ · ແບນເນີ · ວົງມົນທີມ
function catData() {
    const d = hiwData();
    Object.assign(d.hiw.pub.products, {
        m1: { name: 'Cat Tint', cat: 'makeup', sub: 'lip', sell: 200000, opts: ['01', '02'] },
        m2: { name: 'Cat Cushion', cat: 'makeup', sub: 'base', sell: 500000 },
        m3: { name: 'Cat Palette', cat: 'makeup', sub: 'eye', sell: 400000 },
    });
    d.hiw.pub.settings.cpage = { makeup: { banners: [{ pid: 'm2', t1: 'Cushion Banner', t2: 'sub line' }, { pid: 'gone', t1: 'x' }], themes: [{ name: 'Lip Hits', ids: ['m1'] }, { name: 'Base Picks', ids: ['m2', 'm3'] }] } };
    return d;
}

test.describe('hiw category page (customer)', () => {
    test.use({ db: catData(), user: null });

    test('makeup page shows banners, theme circles and sub-category filters', async ({ page, errors }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('hiw.html');
        await page.click('[data-a=cat][data-v=makeup]');
        await expect(page.locator('.bn')).toHaveCount(1); // unknown product is skipped
        await expect(page.locator('.bn')).toContainText('Cushion Banner');
        await expect(page.locator('.thc')).toHaveCount(2);
        await expect(page.locator('main .grid .p')).toHaveCount(3);
        await page.click('[data-a=sub][data-v=lip]');
        await expect(page.locator('main .grid .p')).toHaveCount(1);
        await expect(page.locator('main .grid .p')).toContainText('Cat Tint');
        await expect(page.locator('.bn')).toHaveCount(0);
        await page.click('[data-a=th][data-v="1"]');
        await expect(page.locator('main .grid .p')).toHaveCount(2);
        await page.click('[data-a=th][data-v="-1"]');
        await page.locator('.bn').click();
        await expect(page.locator('.sheet')).toContainText('Cat Cushion');
        expect(errors).toEqual([]);
    });
});

test.describe('hiw category page (owner)', () => {
    test.use({ db: catData(), user: OWNER });

    test('owner edits banners and themes; product sub-category is saved', async ({ page, errors }) => {
        await page.goto('hiw-admin.html');
        await page.click('[data-a=ot][data-v=more]');
        await page.click('[data-a=sub][data-v=cpage]');
        await expect(page.locator('#cb_p0')).toHaveValue('m2');
        await page.selectOption('#cb_p1', 'm3');
        await page.fill('#cb_a1', 'Palette Week');
        await page.fill('#ct_n2', 'New');
        await page.selectOption('#ct_p2', ['m1', 'm3']);
        await page.click('[data-a=cpsave]');
        await expect.poll(() => fakeDb(page, 'hiw/pub/settings/cpage/makeup/banners/1/pid')).toBe('m3');
        const t2 = await fakeDb(page, 'hiw/pub/settings/cpage/makeup/themes/2');
        expect(t2.name).toBe('New');
        expect([...t2.ids].sort()).toEqual(['m1', 'm3']);
        await page.click('[data-a=sub][data-v=""]');
        await page.click('[data-a=sub][data-v=prod]');
        await page.locator('.card[data-a=pedit]', { hasText: 'Cat Palette' }).click();
        await expect(page.locator('#e_sb')).toHaveValue('eye');
        await page.selectOption('#e_sb', 'cheek');
        await page.click('[data-a=psave]');
        await expect.poll(() => fakeDb(page, 'hiw/pub/products/m3/sub')).toBe('cheek');
        expect(errors).toEqual([]);
    });
});

// 🔥 ເທຣນ TikTok: ຫ້ອງໜ້າທຳອິດ ຫຼັງ Ranking · ປຸ່ມເປີດໜ້າຄົ້ນຫາ TikTok
function trendData() {
    const d = rankData();
    Object.assign(d.hiw.pub.products.u1, { tt: true, ttLine: 'ຄຣີມທີ່ເຫັນໃນ TikTok', ttTags: '#cream #glow' });
    d.hiw.pub.products.u2 = { name: 'Plain Trend Serum 30ml', brand: 'Brandx', cat: 'skin', sell: 100000, tt: true };
    return d;
}

test.describe('hiw TikTok trend (customer)', () => {
    test.use({ db: trendData(), user: null });

    test('trend section comes after the ranking and links to TikTok hashtag pages', async ({ page, errors }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('hiw.html');
        const trend = page.locator('section.trend');
        await expect(trend.locator('.ttc')).toHaveCount(2);
        const order = await page.evaluate(() => { const r = document.querySelector('section.rank'), t = document.querySelector('section.trend'); return r.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING; });
        expect(order).toBeTruthy();
        const card = trend.locator('.ttc', { hasText: 'Unranked Cream' });
        await expect(card).toContainText('ຄຣີມທີ່ເຫັນໃນ TikTok');
        await expect(card.locator('.tg a')).toHaveText(['#cream', '#glow']);
        await expect(card.locator('.tg a').first()).toHaveAttribute('href', 'https://www.tiktok.com/tag/cream');
        await expect(card.locator('a.ttb')).toHaveAttribute('href', 'https://www.tiktok.com/tag/glow'); // 2nd tag = the product itself
        const plain = trend.locator('.ttc', { hasText: 'Plain Trend' });
        await expect(plain.locator('.tg a')).toHaveText(['#brandx', '#skincare']); // no tags → brand + category
        await expect(plain.locator('a.ttb')).toHaveAttribute('href', 'https://www.tiktok.com/tag/brandx');
        await card.locator('[data-a=cp]').click();
        await expect(page.locator('.cbar')).toContainText('1');
        expect(errors).toEqual([]);
    });
});

test.describe('hiw TikTok trend (owner)', () => {
    test.use({ db: trendData(), user: OWNER });

    test('owner ticks a product as a TikTok trend with a line and hashtags', async ({ page, errors }) => {
        await page.goto('hiw-admin.html');
        await page.click('[data-a=ot][data-v=more]');
        await page.click('[data-a=sub][data-v=prod]');
        await page.locator('.card[data-a=pedit]', { hasText: 'Rank Item 2' }).click();
        await page.check('#e_tt');
        await page.fill('#e_tl', 'ຕົວດັງ');
        await page.fill('#e_tg', '#brand2');
        await page.click('[data-a=psave]');
        await expect.poll(() => fakeDb(page, 'hiw/pub/products/r2/tt')).toBe(true);
        expect(await fakeDb(page, 'hiw/pub/products/r2/ttLine')).toBe('ຕົວດັງ');
        expect(await fakeDb(page, 'hiw/pub/products/r2/ttTags')).toBe('#brand2');
        expect(errors).toEqual([]);
    });
});

// 🧭 ໜ້າທຳອິດ: ໄອຄອນໝວດ · ຫ້ອງມີຫົວສີ · ແຖບໝວດຕິດກັບສິນຄ້າ ແລະ ຄ້າງເທິງຈໍ · ໂໝດມືດ
test.describe('hiw home layout (customer)', () => {
    test.use({ db: trendData(), user: null });

    test('category icons jump to a category; the category bar sits by the products and sticks', async ({ page, errors }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('hiw.html');
        await expect(page.locator('.cgrid .cg')).toHaveCount(2); // skincare + sun in this data
        await expect(page.locator('.sh.h-rank')).toBeVisible();
        await expect(page.locator('.sh.h-tt')).toBeVisible();
        const strip = page.locator('section.box', { has: page.locator('.sh.h-skin') });
        await expect(strip.locator('.hs .p')).toHaveCount(8);
        await expect(strip.locator('.hsm')).toBeVisible();
        // category bar comes right before the category strips and stays under the tabs when scrolled
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        const top = await page.locator('#catbar').evaluate((e) => Math.round(e.getBoundingClientRect().top));
        const tabs = await page.locator('.ctabs').evaluate((e) => Math.round(e.getBoundingClientRect().bottom));
        expect(Math.abs(top - tabs)).toBeLessThanOrEqual(2);
        await page.locator('.cgrid [data-a=cat][data-v=skin]').click();
        await expect(page.locator('.sh.h-skin.solo')).toContainText('8');
        await expect(page.locator('#catbar [data-a=cat][data-v=skin]')).toHaveClass(/on/);
        await page.locator('#catbar [data-a=cat][data-v=all]').click();
        await expect(page.locator('.cgrid')).toBeVisible();
        expect(errors).toEqual([]);
    });

    test('dark phones get our own dark colours (not the browser\'s forced dark)', async ({ page, errors }) => {
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.goto('hiw.html');
        await expect(page.locator('.box.rank')).toBeVisible();
        const bg = await page.locator('.box.rank').evaluate((e) => getComputedStyle(e).backgroundColor);
        expect(bg).toBe('rgb(28, 30, 34)');
        expect(await page.locator('meta[name=color-scheme]').getAttribute('content')).toBe('light dark');
        expect(errors).toEqual([]);
    });
});

test.describe('hiw product search (owner)', () => {
    test.use({ db: trendData(), user: OWNER });

    test('the product list can be searched by name or brand and keeps typing focus', async ({ page, errors }) => {
        await page.goto('hiw-admin.html');
        await page.click('[data-a=ot][data-v=more]');
        await page.click('[data-a=sub][data-v=prod]');
        await expect(page.locator('.card[data-a=pedit]')).toHaveCount(9);
        await page.locator('#pq').pressSequentially('brand3');
        await expect(page.locator('.card[data-a=pedit]')).toHaveCount(1);
        await expect(page.locator('.card[data-a=pedit]')).toContainText('Rank Item 3');
        await expect(page.locator('#pq')).toBeFocused();
        await page.fill('#pq', 'zzz');
        await expect(page.locator('.card[data-a=pedit]')).toHaveCount(0);
        await expect(page.locator('#app')).toContainText('ไม่พบสินค้า');
        expect(errors).toEqual([]);
    });
});

// 🧹 ລ້າງຂໍ້ມູນທົດສອບ: ດາວໂຫຼດໄຟລ໌ສຳຮອງກ່ອນ · ຕ້ອງພິມ "ล้าง" · ສິນຄ້າຍັງຢູ່
test.describe('hiw clear test data (owner)', () => {
    const d = hiwData();
    d.hiw.orders = { o1: { no: 1005, phone: '02011111111', name: 'Test', items: [{ pid: 'p1', n: 'x', q: 1, s: 1, st: 'wait' }], total: 1, pay: 'pend', at: 1 } };
    d.hiw.track = { tok1: { no: 1005, items: [] } };
    d.hiw.requests = { r1: { w: 'test', p: '020' } };
    d.hiw.seq = 1005;
    d.hiw.pub.settings.ordered = { p1: 6 };
    test.use({ db: d, user: OWNER });

    test('clears orders, tracking, requests and counts, restarts numbering, keeps products', async ({ page, errors }) => {
        await page.goto('hiw-admin.html');
        await page.click('[data-a=ot][data-v=more]');
        await page.click('[data-a=sub][data-v=sec]');
        await page.click('[data-a=resetask]');
        await expect(page.locator('.sheet')).toContainText('#1001');
        await page.click('[data-a=resetgo]'); // not confirmed yet
        expect(await fakeDb(page, 'hiw/orders/o1/no')).toBe(1005);
        await page.fill('#rs_ok', 'ล้าง');
        const dl = page.waitForEvent('download');
        await page.click('[data-a=resetgo]');
        expect((await dl).suggestedFilename()).toMatch(/^hiw-backup-.*\.json$/);
        await expect.poll(() => fakeDb(page, 'hiw/seq')).toBe(1000);
        expect(await fakeDb(page, 'hiw/orders')).toBeNull();
        expect(await fakeDb(page, 'hiw/track')).toBeNull();
        expect(await fakeDb(page, 'hiw/requests')).toBeNull();
        expect(await fakeDb(page, 'hiw/pub/products/p1/name')).toBe('Smoke Toner');
        await expect.poll(async () => JSON.stringify(await fakeDb(page, 'hiw/pub/settings/ordered') || {})).toBe('{}');
        expect(errors).toEqual([]);
    });
});

// ສິນຄ້າໃນອໍເດີ: ຮູບ + ປະລິມານ + ₩ ໃນໜ້າກວດສະລິບ · ແຕະເບິ່ງລາຍລະອຽດ · ລາຍການຊື້ແຍກສີ
test.describe('hiw order items show the product (owner)', () => {
    const d = shadeData();
    d.hiw.pub.products.p1.size = '150ml';
    d.hiw.priv.pmeta.l1 = { store: 'Olive Young', won: 12000, wonFull: 15000 };
    d.hiw.orders = {
        o1: { no: 1001, name: 'Nina', phone: '02055551234', pay: 'pend', total: 1, at: 1, slip: 'data:image/png;base64,iVBORw0KGgo=', items: [{ pid: 'p1', n: 'Smoke Toner', q: 1, s: 1, st: 'wait' }, { pid: 'l1', n: 'Shade Tint — 02 Rose', o: '02 Rose', q: 2, s: 1, st: 'wait' }] },
        o2: { no: 1002, name: 'Ana', phone: '02055550000', pay: 'ok', total: 1, at: 2, items: [{ pid: 'l1', n: 'Shade Tint — 01 Peach', o: '01 Peach', q: 1, s: 1, st: 'wait' }, { pid: 'l1', n: 'Shade Tint — 02 Rose', o: '02 Rose', q: 1, s: 1, st: 'wait' }] },
    };
    test.use({ db: d, user: OWNER });

    test('slip check lists items with size and won; tapping opens the product; buy list splits shades', async ({ page, errors }) => {
        await page.goto('hiw-admin.html');
        await page.click('[data-a=go][data-v=orders]');
        const rows = page.locator('.oil .oi');
        await expect(rows).toHaveCount(2);
        await expect(rows.nth(0)).toContainText('📦 150ml');
        await expect(rows.nth(0)).toContainText('₩25,000');
        await expect(rows.nth(1)).toContainText('🎨 02 Rose');
        await rows.nth(1).click();
        await expect(page.locator('.sheet')).toContainText('Shade Tint');
        await expect(page.locator('.sheet')).toContainText('02 Rose');
        await expect(page.locator('.sheet')).toContainText('Olive Young');
        await expect(page.locator('.sheet')).toContainText('₩12,000');
        await page.click('.sheet [data-a=close]');
        await page.click('[data-a=ot][data-v=buy]');
        await expect(page.locator('.card', { hasText: 'Shade Tint' })).toContainText('01 Peach ×1 · 02 Rose ×1');
        expect(errors).toEqual([]);
    });
});

// ໜ້າຕິດຕາມ: ຮູບ + ປະລິມານ + ສີ · ແຕະເປີດສິນຄ້າ
test.describe('hiw tracking shows product photos (customer)', () => {
    const d = shadeData();
    d.hiw.pub.products.p1.size = '150ml';
    d.hiw.track = { TrackTok12345: { no: 1002, at: 1, total: 2, pay: 'pend', items: [{ n: 'Smoke Toner', q: 1, s: 1, st: 'wait' }, { n: 'Shade Tint — 02 Rose', q: 1, s: 1, st: 'wait' }, { n: 'Gone Product', q: 1, s: 1, st: 'wait' }] } };
    test.use({ db: d, user: null });

    test('each tracked item shows its product, size and shade, and opens the product', async ({ page, errors }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('hiw.html#t=TrackTok12345');
        const rows = page.locator('main .card .li');
        await expect(rows).toHaveCount(3);
        await expect(rows.nth(0)).toContainText('📦 150ml');
        await expect(rows.nth(1).locator('.lopt')).toHaveText('🎨 02 Rose');
        await expect(rows.nth(1).locator('.nm')).toContainText('Shade Tint × 1');
        await expect(rows.nth(2).locator('.th')).toHaveText('🛍️');
        await rows.nth(0).locator('.nm').click();
        await expect(page.locator('.sheet')).toContainText('Smoke Toner');
        expect(errors).toEqual([]);
    });
});

// กล่อง "สินค้ารอเพิ่ม": Claude เตรียมสินค้าใน hiw-inbox.json (branch hiw-inbox) → เจ้าของกดเพิ่มทีละการ์ด
test.describe('hiw-admin inbox from Claude (owner)', () => {
    const d = hiwData();
    test.use({ db: d, user: OWNER });
    const inbox = {
        items: [
            { key: 'k1', at: '22/11 20:55', id: 'drg_sun', name: 'Dr.G PDRN Sun Serum 50ml + 10ml', brand: 'Dr.G', cat: 'sun', size: '50ml + 10ml', won: 23100, wonFull: 32000, hook: 'ກັນແດດ PDRN' },
            { key: 'k2', at: '22/11 20:56', id: 'p1', won: 26000, wonFull: 30000 },
            { key: 'k3', at: '22/11 20:57', id: 'p2', name: 'Smoke Mask', won: 10000 },
            { key: 'k4', at: '22/11 20:58', id: 'nope', name: 'Skip Me', cat: 'skin', won: 5000 },
        ],
    };
    const serve = (page) => page.route('https://api.github.com/**', (route) => route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ content: Buffer.from(JSON.stringify(inbox)).toString('base64') }),
    }));

    test('one card per product; add and update write the shop; done and skipped cards disappear', async ({ page, errors }) => {
        await serve(page);
        await page.goto('hiw-admin.html');
        await expect(page.locator('[data-a=go][data-v=inbox] .n')).toHaveText('3');
        await page.click('[data-a=go][data-v=inbox]');
        const cards = page.locator('main .card');
        await expect(cards).toHaveCount(3); // p2 already matches → hidden
        await expect(cards.nth(0)).toContainText('🆕 สินค้าใหม่');
        await expect(cards.nth(0)).toContainText('₩32,000');
        await expect(cards.nth(1)).toContainText('✏️ แก้ราคา');
        await expect(cards.nth(1)).toContainText('เดิม: ₩25,000');

        await cards.nth(0).locator('[data-a=inbadd]').click();
        await expect(cards).toHaveCount(2);
        const np = await fakeDb(page, 'hiw/pub/products/drg_sun');
        expect(np.hidden).toBe(true);
        expect(np.won).toBe(23100);
        expect(np.sell).toBeGreaterThan(0);
        expect((await fakeDb(page, 'hiw/priv/pmeta/drg_sun')).store).toBe('Olive Young');

        await cards.nth(0).locator('[data-a=inbadd]').click();
        await expect(cards).toHaveCount(1);
        const p1 = await fakeDb(page, 'hiw/pub/products/p1');
        expect(p1.name).toBe('Smoke Toner');
        expect(p1.won).toBe(26000);
        expect((await fakeDb(page, 'hiw/priv/pmeta/p1')).won).toBe(26000);

        await cards.nth(0).locator('[data-a=inbskip]').click();
        await expect(page.locator('main')).toContainText('ไม่มีสินค้ารอเพิ่ม');
        expect(await fakeDb(page, 'hiw/pub/products/nope')).toBeFalsy();
        expect(errors).toEqual([]);
    });
});

// ແຊຣ໌ສິນຄ້າ: ລິ້ງ #p=id ເປີດສິນຄ້ານັ້ນ · ປຸ່ມແຊຣ໌ສົ່ງຂໍ້ຄວາມລາວ + ລິ້ງ
const stubShare = (page) => page.addInitScript(() => {
    window.__shared = [];
    navigator.share = (d) => { window.__shared.push(d); return Promise.resolve(); };
});
test.describe('hiw product share (customer)', () => {
    const d = hiwData();
    d.hiw.pub.products.p1.hook = 'ໂທນເນີດີ';
    test.use({ db: d, user: null });

    test('a #p= link opens that product and the share button sends text + link', async ({ page, errors }) => {
        await stubShare(page);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('hiw.html#p=p1');
        await expect(page.locator('.sheet h2')).toHaveText('Smoke Toner');
        await page.click('.sheet [data-a=share]');
        const s = await page.evaluate(() => window.__shared[0]);
        expect(s.url).toMatch(/hiw\.html#p=p1$/);
        expect(s.text).toContain('471,000 ₭ · ໂທນເນີດີ');
        expect(errors).toEqual([]);
    });

    test('a link to a hidden product says it is gone', async ({ page, errors }) => {
        await page.goto('hiw.html#p=p3');
        await expect(page.locator('.toast')).toContainText('ສິນຄ້ານີ້ບໍ່ມີແລ້ວ');
        await expect(page.locator('.sheet')).toHaveCount(0);
        expect(errors).toEqual([]);
    });
});

test.describe('hiw-admin product share (owner)', () => {
    test.use({ db: hiwData(), user: OWNER });

    test('the product editor shares the storefront link', async ({ page, errors }) => {
        await stubShare(page);
        await page.goto('hiw-admin.html');
        await page.click('[data-a=ot][data-v=more]');
        await page.click('[data-a=sub][data-v=prod]');
        await page.click('.card[data-a=pedit][data-id=p1]');
        await page.click('.sheet [data-a=pshare]');
        const s = await page.evaluate(() => window.__shared[0]);
        expect(s.url).toMatch(/\/hiw\.html#p=p1$/);
        expect(s.text).toContain('Smoke Toner');
        expect(errors).toEqual([]);
    });
});

// ການ໌ດຮູບໃນກ່ອງ 📥: ໃສ່ຮູບໃຫ້ສິນຄ້າທີ່ຍັງບໍ່ມີຮູບ
test.describe('hiw-admin inbox photo cards (owner)', () => {
    const d = hiwData();
    d.hiw.pub.products.p2.hasImg = true;
    test.use({ db: d, user: OWNER });
    const img = 'data:image/png;base64,' + PNG.toString('base64');
    const inbox = { items: [
        { key: 'i1', at: '24/11 00:20', id: 'p1', img },
        { key: 'i2', at: '24/11 00:20', id: 'p2', img }, // already has a photo → hidden
        { key: 'i3', at: '24/11 00:20', id: 'gone', img }, // not in the shop → hidden
        { key: 'i4', at: '24/11 00:20', id: 'p3', img: 'javascript:alert(1)' }, // not an image → ignored
    ] };

    test('a photo card shows the photo and the product, and adding sets the product photo', async ({ page, errors }) => {
        await page.route('https://api.github.com/**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ content: Buffer.from(JSON.stringify(inbox)).toString('base64') }) }));
        await page.goto('hiw-admin.html');
        await page.click('[data-a=go][data-v=inbox]');
        const cards = page.locator('main .card');
        await expect(cards).toHaveCount(1);
        await expect(cards.first()).toContainText('📷 รูปใหม่');
        await expect(cards.first()).toContainText('Smoke Toner');
        await expect(cards.first().locator('img')).toHaveAttribute('src', img);
        await cards.first().locator('[data-a=inbadd]').click();
        await expect(page.locator('main')).toContainText('ไม่มีสินค้ารอเพิ่ม');
        expect(await fakeDb(page, 'hiw/pub/pimg/p1')).toBe(img);
        expect(await fakeDb(page, 'hiw/pub/products/p1/hasImg')).toBe(true);
        expect(await fakeDb(page, 'hiw/pub/products/p1/name')).toBe('Smoke Toner');
        expect(errors).toEqual([]);
    });
});

// ກ່ອງ 📥 ອ່ານຈາກ raw.githubusercontent ກ່ອນ (ບໍ່ຕິດໂຄຕາ API)
test.describe('hiw-admin inbox reads raw GitHub first (owner)', () => {
    test.use({ db: hiwData(), user: OWNER });
    test('cards come from raw.githubusercontent.com without the API', async ({ page, errors }) => {
        let api = 0;
        await page.route('https://api.github.com/**', (r) => { api++; return r.fulfill({ status: 403, body: 'rate limited' }); });
        await page.route('https://raw.githubusercontent.com/**', (r) => r.fulfill({ contentType: 'text/plain', body: JSON.stringify({ items: [{ key: 'r1', id: 'p1', img: 'data:image/png;base64,' + PNG.toString('base64') }] }) }));
        await page.goto('hiw-admin.html');
        await page.click('[data-a=go][data-v=inbox]');
        await expect(page.locator('main .card')).toHaveCount(1);
        await expect(page.locator('main .card')).toContainText('Smoke Toner');
        expect(api).toBe(0);
        expect(errors).toEqual([]);
    });
});

// ລິ້ງຕິດຕາມ: ຫຼັງຮ້ານສົ່ງລິ້ງ #t= ຂອງອໍເດີໃດກໍໄດ້ · ໜ້າຕິດຕາມແຊຣ໌ລິ້ງໄດ້
test.describe('hiw tracking link share', () => {
    const d = hiwData();
    d.hiw.orders = { o1: { no: 1003, tok: 'TrackTokAbc123', name: 'Nina', phone: '02055551234', pay: 'ok', total: 471000, at: 1, items: [{ pid: 'p1', n: 'Smoke Toner', q: 1, s: 471000, st: 'wait' }] } };
    d.hiw.track = { TrackTokAbc123: { no: 1003, at: 1, total: 471000, pay: 'ok', items: [{ n: 'Smoke Toner', q: 1, s: 471000, st: 'wait' }] } };

    test.describe('owner', () => {
        test.use({ db: d, user: OWNER });
        test('order detail sends the customer tracking link', async ({ page, errors }) => {
            await stubShare(page);
            await page.goto('hiw-admin.html');
            await page.click('[data-a=ot][data-v=orders]');
            await page.click('[data-a=of][data-v=all]');
            await page.locator('[data-a=odet][data-id=o1]').first().click();
            await page.click('.sheet [data-a=tshare]');
            const s = await page.evaluate(() => window.__shared[0]);
            expect(s.url).toMatch(/\/hiw\.html#t=TrackTokAbc123$/);
            expect(s.text).toContain('#1003');
            expect(errors).toEqual([]);
        });
    });

    test.describe('customer', () => {
        test.use({ db: d, user: null });
        test('tracking card shares its own link', async ({ page, errors }) => {
            await stubShare(page);
            await page.goto('hiw.html#t=TrackTokAbc123');
            await page.click('main [data-a=tshare]');
            const s = await page.evaluate(() => window.__shared[0]);
            expect(s.url).toMatch(/hiw\.html#t=TrackTokAbc123$/);
            expect(errors).toEqual([]);
        });
    });
});

// ຢືນຢັນເງິນຜິດ: ອໍເດີທີ່ ✅ ແລ້ວ ກັບເປັນ "ສະລິບບໍ່ຜ່ານ" ໄດ້
test.describe('hiw-admin undo a payment confirmed by mistake (owner)', () => {
    const d = hiwData();
    d.hiw.orders = { o1: { no: 1004, tok: 'TrackTokUndo99', name: 'Nina', phone: '02055551234', pay: 'ok', okAt: 5, total: 471000, at: 1, items: [{ pid: 'p1', n: 'Smoke Toner', q: 1, s: 471000, st: 'wait' }] } };
    d.hiw.track = { TrackTokUndo99: { no: 1004, at: 1, total: 471000, pay: 'ok', items: [{ n: 'Smoke Toner', q: 1, s: 471000, st: 'wait' }] } };
    test.use({ db: d, user: OWNER });

    test('a confirmed order goes back to "slip not accepted" with a reason the customer sees', async ({ page, errors }) => {
        await page.goto('hiw-admin.html');
        await page.click('[data-a=ot][data-v=orders]');
        await page.click('[data-a=of][data-v=all]');
        await page.locator('[data-a=odet][data-id=o1]').first().click();
        await page.click('.sheet [data-a=bad]');
        await page.click('.sheet [data-a=badgo][data-v="ບໍ່ພົບເງິນເຂົ້າບັນຊີ"]');
        await expect.poll(() => fakeDb(page, 'hiw/orders/o1/pay')).toBe('bad');
        expect(await fakeDb(page, 'hiw/orders/o1/okAt')).toBeFalsy();
        expect(await fakeDb(page, 'hiw/track/TrackTokUndo99/pay')).toBe('bad');
        expect(await fakeDb(page, 'hiw/track/TrackTokUndo99/badWhy')).toBe('ບໍ່ພົບເງິນເຂົ້າບັນຊີ');
        expect(errors).toEqual([]);
    });
});

// ຝາກຫາຂອງ: ທັກລູກຄ້າທາງ WhatsApp · ເບີ 8 ຕົວເຕີມ 20 · Android ເປີດ WhatsApp Business
test.describe('hiw-admin requests WhatsApp', () => {
    const d = hiwData();
    d.hiw.requests = {
        r1: { what: 'Lip balm Dinto 302', qty: 1, name: 'Nia', phone: '52354454', at: 2 },
        r2: { what: 'Dr.G sun', qty: 1, name: 'Jung', phone: '02091925256', at: 1, done: true },
    };
    const open = async (page) => {
        await page.goto('hiw-admin.html');
        await page.click('[data-a=ot][data-v=more]');
        await page.click('[data-a=sub][data-v=req]');
    };
    test.describe('desktop', () => {
        test.use({ db: d, user: OWNER });
        test('every request has a WhatsApp button with a full Lao number', async ({ page, errors }) => {
            await open(page);
            const wa = page.locator('main a.wa');
            await expect(wa).toHaveCount(2);
            await expect(wa.nth(0)).toHaveAttribute('href', /^https:\/\/wa\.me\/8562052354454\?text=/);
            await expect(wa.nth(1)).toHaveAttribute('href', 'https://wa.me/8562091925256');
            expect(errors).toEqual([]);
        });
    });
    test.describe('android', () => {
        test.use({ db: d, user: OWNER, userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
        test('opens WhatsApp Business, falling back to wa.me', async ({ page, errors }) => {
            await open(page);
            const href = await page.locator('main a.wa').first().getAttribute('href');
            expect(href).toMatch(/^intent:\/\/send\?phone=8562052354454&text=/);
            expect(href).toContain('package=com.whatsapp.w4b');
            expect(href).toContain('S.browser_fallback_url=' + encodeURIComponent('https://wa.me/8562052354454?text='));
            expect(errors).toEqual([]);
        });
    });
});

// ແຈ້ງລູກຄ້າ "ຮອດລາວແລ້ວ" ທາງ WhatsApp ມີລິ້ງຕິດຕາມ
test.describe('hiw-admin arrived message has the tracking link (owner)', () => {
    const d = hiwData();
    d.hiw.orders = { o1: { no: 1002, tok: 'TrackTokArr777', name: 'Khamphone', phone: '02055112233', pay: 'ok', total: 471000, at: 1, items: [{ pid: 'p1', n: 'Smoke Toner', q: 1, s: 471000, st: 'arrived' }] } };
    d.hiw.track = { TrackTokArr777: { no: 1002, at: 1, total: 471000, pay: 'ok', items: [{ n: 'Smoke Toner', q: 1, s: 471000, st: 'arrived' }] } };
    test.use({ db: d, user: OWNER });
    test('the WhatsApp text ends with the order tracking link', async ({ page, errors }) => {
        await page.goto('hiw-admin.html');
        await page.click('[data-a=ot][data-v=pack]');
        const href = await page.locator('main a.wa').first().getAttribute('href');
        const text = decodeURIComponent(href.split('?text=')[1]);
        expect(text).toContain('ອໍເດີ #1002 ຮອດລາວແລ້ວເດີ້');
        expect(text).toContain('ລູກຄ້າສາມາດມາຮັບເຄື່ອງໄດ້ທີ່ໜ້າຮ້ານເຮົາ\n📍 https://maps.app.goo.gl/QkmqVigpDKwrg7gBA');
        expect(text).toMatch(/📦 ເບິ່ງສະຖານະອໍເດີ: .*\/hiw\.html#t=TrackTokArr777$/);
        expect(errors).toEqual([]);
    });
});

// ປິດຮັບອໍເດີຊົ່ວຄາວ: ລູກຄ້າເບິ່ງ/ຕິດຕາມ/ຝາກຫາຂອງໄດ້ ແຕ່ສັ່ງບໍ່ໄດ້
test.describe('hiw shop paused', () => {
    test.describe('customer', () => {
        const d = hiwData();
        d.hiw.pub.settings.closed = true;
        test.use({ db: d, user: null });
        test('shows the thank-you message, products stay visible, ordering is blocked', async ({ page, errors }) => {
            await page.addInitScript(() => localStorage.setItem('hiw-cart', JSON.stringify({ p1: 1 })));
            await page.goto('hiw.html');
            await expect(page.locator('.info.shut')).toContainText('ຂອບໃຈທີ່ຮ່ວມທົດລອງການພຣີອໍເດີນຳພວກເຮົາ');
            await expect(page.locator('.info.shut')).toContainText('ພວກເຮົາຈະເປີດຮັບອໍເດີອີກໄວໆນີ້');
            await expect(page.getByText('Smoke Toner').first()).toBeVisible();
            await expect(page.locator('main [data-a=cp]')).toHaveCount(0);
            await expect(page.locator('.add.off').first()).toBeDisabled();
            await expect(page.locator('.cbar')).toHaveCount(0);
            await page.locator('.p .im').first().click();
            await expect(page.locator('.sheet [data-a=cp]')).toHaveCount(0);
            await expect(page.locator('.sheet')).toContainText('ປິດຮັບອໍເດີຊົ່ວຄາວ');
            await page.click('.sheet [data-a=close]');
            await page.click('[data-a=ct][data-v=req]');
            await expect(page.locator('main')).not.toContainText('ປິດຮັບອໍເດີຊົ່ວຄາວ');
            expect(errors).toEqual([]);
        });
    });
    test.describe('owner', () => {
        test.use({ db: hiwData(), user: OWNER });
        test('settings switch pauses and reopens orders with the message', async ({ page, errors }) => {
            await page.goto('hiw-admin.html');
            await page.click('[data-a=ot][data-v=more]');
            await page.click('[data-a=sub][data-v=set]');
            await expect(page.locator('#s_closedMsg')).toHaveValue(/ພວກເຮົາຈະເປີດຮັບອໍເດີອີກໄວໆນີ້/);
            await page.click('[data-a=shut]');
            await expect.poll(() => fakeDb(page, 'hiw/pub/settings/closed')).toBe(true);
            expect(await fakeDb(page, 'hiw/pub/settings/closedMsg')).toContain('ຂອບໃຈທີ່ຮ່ວມທົດລອງ');
            await expect(page.locator('[data-a=shut]')).toContainText('เปิดรับออเดอร์อีกครั้ง');
            await page.click('[data-a=shut]');
            await expect.poll(() => fakeDb(page, 'hiw/pub/settings/closed')).toBe(false);
            expect(errors).toEqual([]);
        });
    });
});
