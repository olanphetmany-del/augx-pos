// menu-photos.html: download every menu picture as one ZIP (read-only REST, mocked here).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const DATA = {
    menu_items: {
        a: { name: 'AMERICANO', category: 'BASIC COFFEE', image: JPG },
        b: { name: 'LATTE / ICED', category: 'BASIC COFFEE', image: PNG },
        s: { name: "AIR FORCE 1 '07", category: 'NIKE', image: JPG, photoCount: 2, currency: 'THB' },
        x: { name: 'NO PHOTO', category: 'BASIC COFFEE', image: 'images/bg.jpg' },
    },
    categories: { c1: { name: 'BASIC COFFEE' }, c2: { name: 'NIKE', shoe: true } },
    'menu_photos/s': { p: [JPG, PNG] },
};

// list the file names stored in a zip (central directory)
function zipNames(buf) {
    const names = [];
    for (let i = 0; i < buf.length - 46; i++) {
        if (buf.readUInt32LE(i) === 0x02014b50) {
            const n = buf.readUInt16LE(i + 28);
            names.push(buf.subarray(i + 46, i + 46 + n).toString('utf8'));
        }
    }
    return names;
}

test('downloads the shown menu photos as one zip named by menu', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route(/firebasedatabase\.app\/.*\.json$/, (route) => {
        const path = new URL(route.request().url()).pathname.replace(/^\/|\.json$/g, '');
        route.fulfill({ contentType: 'application/json', body: JSON.stringify(path in DATA ? DATA[path] : null) });
    });
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    await page.goto('menu-photos.html');
    await expect(page.locator('#st')).toHaveText('3 เมนู');

    await page.locator('.chip[data-k="shop"]').click();
    await expect(page.locator('.it')).toHaveCount(1);
    await page.locator('.chip[data-k="all"]').click();

    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#go').click()]);
    expect(dl.suggestedFilename()).toBe('augx-menu-photos-all.zip');
    const buf = readFileSync(await dl.path());
    expect(zipNames(buf).sort()).toEqual(["AIR FORCE 1 '07 1.jpg", "AIR FORCE 1 '07 2.png", 'AMERICANO.jpg', 'LATTE ICED.png']);
    await expect(page.locator('#st')).toHaveText('ดาวน์โหลดแล้ว · 4 รูป');
    expect(errors).toEqual([]);
});
