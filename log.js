// 給設定頁的「複製診斷資料」用（src/core/diag.gd）。瀏覽器裡的遊戲讀不到主控台，所以在引擎載入之前先接起來，留著最近的錯誤。
(() => {
  'use strict';
  const last = [], keep = (s) => { last.push(s); if (last.length > 80) last.shift(); };
  const say = (x) => { try { return x && x.stack ? String(x.stack) : String(x); } catch (e) { return '（印不出來的東西）'; } };
  for (const k of ['error', 'warn']) {
    const was = console[k].bind(console);
    console[k] = (...a) => {
      was(...a);
      const s = a.map(say).join(' ');      // 引擎自己會寫 ERROR、WARNING，下一行用 at: 寫發生在哪裡，這兩種照原樣留
      keep(/ERROR|WARNING|^\s*at: /.test(s) ? s : (k === 'warn' ? 'WARNING: ' : 'ERROR: ') + s);
    };
  }
  window.addEventListener('error', (e) => keep('Uncaught ' + e.message));
  window.addEventListener('unhandledrejection', (e) => keep('Uncaught ' + say(e.reason)));
  // 複製文字，回傳有沒有成功。放在別的網頁裡時，新的剪貼簿功能常常不准用，所以先用舊的方法，它當場就知道結果
  const copy = (s) => {
    const t = document.createElement('textarea'), was = document.activeElement;
    t.value = s; t.readOnly = true; t.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
    document.body.appendChild(t); t.select(); t.setSelectionRange(0, s.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    t.remove(); if (was && was.focus) was.focus();
    return ok;
  };
  window.LunLog = { take: () => last.join('\n'), agent: () => navigator.userAgent, copy };
})();
