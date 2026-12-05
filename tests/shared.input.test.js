// Money inputs with thousand separators, and the per-device WhatsApp app choice.
import { describe, test, expect } from 'vitest';
import { loadScripts } from './helpers/load-script.js';

describe('moneyText / moneyInput', () => {
    const { get } = loadScripts(['shared.js']);
    const { moneyText, moneyInput } = get(['moneyText', 'moneyInput']);

    test('adds commas and keeps decimals', () => {
        expect(moneyText('2375000')).toBe('2,375,000');
        expect(moneyText(2375000)).toBe('2,375,000');
        expect(moneyText('2,375,000')).toBe('2,375,000');
        expect(moneyText('650.5')).toBe('650.5');
        expect(moneyText('0012')).toBe('12');
        expect(moneyText('')).toBe('');
        expect(moneyText(null)).toBe('');
        expect(moneyText('1.2.3')).toBe('1.23');
    });

    test('formats the field and returns the plain number', () => {
        const el = { value: '2375000', selectionStart: 7, setSelectionRange(a) { this.caret = a; } };
        expect(moneyInput(el)).toBe('2375000');
        expect(el.value).toBe('2,375,000');
        expect(el.caret).toBe(9);
        const mid = { value: '1,0000', selectionStart: 3, setSelectionRange(a) { this.caret = a; } };
        expect(moneyInput(mid)).toBe('10000');
        expect(mid.value).toBe('10,000');
        expect(mid.caret).toBe(2);
    });
});

describe('poReceiptText (WhatsApp message for a pre-order)', () => {
    const { get } = loadScripts(['shared.js']);
    const { poReceiptText } = get(['poReceiptText']);
    test('paid / deposit: the short message with the tracking link', () => {
        const o = { customerName: 'Sin', po: { kind: 'full', no: 'PO1', track: 'https://augustxshop.com/order.html#t=abc', total: 3700, cur: 'THB' } };
        expect(poReceiptText(o)).toBe('ສະບາຍດີ ການສັ່ງຊື້ຂອງທ່ານໄດ້ສຳເລັດ\nກວດສອບສະຖານະ ອໍເດີ້ໄດ້ທີ່ເວບໄຊ\nhttps://augustxshop.com/order.html#t=abc\nຂໍຂອບໃຈ');
        o.po.kind = 'deposit'; delete o.po.track;
        expect(poReceiptText(o)).toBe('ສະບາຍດີ ການສັ່ງຊື້ຂອງທ່ານໄດ້ສຳເລັດ\nກວດສອບສະຖານະ ອໍເດີ້ໄດ້ທີ່ເວບໄຊ\nຂໍຂອບໃຈ');
    });
});

describe('waLink', () => {
    test('asks by default, opens WhatsApp Business directly on Android when chosen', () => {
        const saved = {};
        const nav = { userAgent: 'node' };
        const ls = { getItem: (k) => (k in saved ? saved[k] : null), setItem: (k, v) => { saved[k] = String(v); } };
        const { get } = loadScripts(['shared.js'], { globals: { localStorage: ls, navigator: nav } });
        const { waLink, setWaApp } = get(['waLink', 'setWaApp']);
        expect(waLink('8562055555555', 'hi there')).toBe('https://wa.me/8562055555555?text=hi%20there');
        setWaApp('biz');
        nav.userAgent = 'Mozilla/5.0 (Linux; Android 14)';
        const u = waLink('8562055555555', 'hi');
        expect(u.startsWith('intent://send?phone=8562055555555&text=hi#Intent;scheme=whatsapp;package=com.whatsapp.w4b;')).toBe(true);
        expect(u).toContain('S.browser_fallback_url=' + encodeURIComponent('https://wa.me/8562055555555?text=hi'));
        setWaApp('wa');
        expect(waLink('85620', '')).toContain('package=com.whatsapp;');
        nav.userAgent = 'Mozilla/5.0 (iPhone)';
        expect(waLink('85620', '')).toBe('https://wa.me/85620');
    });
});
