/* ปุ่มกลับหน้า AUGX Hub
   โชว์เฉพาะตอนที่หน้านี้ถูกเปิดจากแอป Hub (หน้า hub.html หรือเมนูลัด ?hub=1) ในหน้าต่างเดียวกัน
   แอปที่ติดตั้งแยก (Cashier / Kitchen / ...) จะไม่เห็นปุ่มนี้
   ปุ่มเป็นแถบเล็กชิดขอบซ้าย · ลากขึ้นลงได้ ถ้าบังปุ่มของหน้า · แตะแล้วกลับ Hub */
(function () {
    'use strict';
    var KEY = 'augx-hub', POS = 'augx-hub-btn-y';
    try {
        if (/(?:^|[?&])hub=1(?:&|$)/.test(location.search.slice(1))) {
            sessionStorage.setItem(KEY, '1');
            var q = location.search.slice(1).split('&').filter(function (p) { return p && p !== 'hub=1'; }).join('&');
            history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash);
        }
        if (sessionStorage.getItem(KEY) !== '1') return;
    } catch (e) { return; }

    function add() {
        if (document.getElementById('augx-hub-btn')) return;
        var st = document.createElement('style');
        st.textContent = '#augx-hub-btn{position:fixed;left:0;z-index:2500;width:34px;height:58px;display:flex;align-items:center;justify-content:center;' +
            'background:#1B6FD1;color:#fff;border-radius:0 14px 14px 0;box-shadow:0 4px 14px rgba(0,0,0,.25);opacity:.88;touch-action:none;' +
            'text-decoration:none;-webkit-tap-highlight-color:transparent;padding-left:env(safe-area-inset-left,0px);box-sizing:content-box}' +
            '#augx-hub-btn:focus-visible{outline:3px solid #1B74C8;outline-offset:2px}' +
            '#augx-hub-btn svg{width:20px;height:20px}';
        document.head.appendChild(st);
        var a = document.createElement('a');
        a.id = 'augx-hub-btn'; a.href = 'hub.html'; a.title = 'AUGX Hub';
        a.setAttribute('aria-label', 'AUGX Hub'); a.setAttribute('data-noi18n', '');
        a.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/></svg>';
        var y = 0.42;
        try { var s = parseFloat(localStorage.getItem(POS)); if (s > 0.05 && s < 0.95) y = s; } catch (e) { /* storage off */ }
        function place() { a.style.top = 'calc(' + (y * 100) + '% - 29px)'; }
        place();
        // ลากขึ้นลง · ขยับเกิน 6px = ลาก ไม่ใช่แตะ
        var startY = null, moved = false;
        a.addEventListener('pointerdown', function (e) { startY = e.clientY; moved = false; try { a.setPointerCapture(e.pointerId); } catch (x) { /* old browser */ } });
        a.addEventListener('pointermove', function (e) {
            if (startY === null) return;
            if (Math.abs(e.clientY - startY) > 6) moved = true;
            if (moved) { y = Math.min(0.92, Math.max(0.08, e.clientY / window.innerHeight)); place(); }
        });
        a.addEventListener('pointerup', function () {
            if (moved) { try { localStorage.setItem(POS, String(y)); } catch (e) { /* storage off */ } }
            startY = null;
        });
        a.addEventListener('click', function (e) { if (moved) { e.preventDefault(); moved = false; } });
        document.body.appendChild(a);
    }
    if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
})();
