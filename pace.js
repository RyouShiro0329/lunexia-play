// 影格率上限：螢幕每秒更新 90、120 次時不必每次都畫，手機才不會發燙。
// 引擎自己的上限是看時鐘，會和螢幕錯開、忽快忽慢；這裡改用瀏覽器給的影格時間，固定隔幾次畫一次。
// 遊戲用 LunPace.cap(每秒幾次) 設定，0 是不限。
(() => {
  'use strict';
  const raf = window.requestAnimationFrame.bind(window), near = (g) => Math.min(3, g * 0.15);      // 差這麼多毫秒以內當成同一次更新
  let gap = 1000 / 60, due = 0, last = -1;
  window.LunPace = { cap(n) { gap = n > 0 ? 1000 / n : 0; due = 0; } };
  window.requestAnimationFrame = (cb) => raf(function tick(t) {
    if (t !== last) {      // 同一次更新裡的其他人照樣放行
      if (gap && t < due - near(gap)) return void raf(tick);
      due = Math.abs(t - due) <= near(gap) || t - due > gap ? t + gap : due + gap;
      last = t;
    }
    cb(t);
  });
})();
