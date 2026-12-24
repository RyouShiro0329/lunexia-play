// 多人連線的瀏覽器端：把 claude.ai 的「房間」功能包成幾個簡單函式給 Godot 用。
// 每個人只發布自己的狀態（presence），房主另外附上敵人與任務；事件放在狀態裡的短清單，靠編號去重複。
window.LunNet = (() => {
  'use strict';
  let room = null, state = 'off', why = '', mine = {}, seen = new Map(), out = [], gen = 0, offs = [];
  const fail = (e) => { state = 'fail'; why = (e && e.code) || String(e || ''); };
  async function open(code) {
    close(); const g = ++gen; state = 'joining'; why = '';
    try {
      const api = window.claude && window.claude.use ? await window.claude.use('room') : null;
      if (g !== gen) return;
      if (!api) return fail({ code: 'unavailable' });
      const r = await api.join('lun-' + code);
      if (g !== gen) { r.leave(); return; }
      room = r; state = 'on';
      offs = [r.onPeers((c) => {
        for (const p of c.left) { if (!p.sameTab) { seen.delete(p.peer); out.push([p.peer, null]); } }
        for (const p of c.peers) {
          if (p.sameTab || p.kind !== 'viewer' || !p.presence || typeof p.presence.s !== 'string') continue;
          if (seen.get(p.peer) !== p.presence.s) { seen.set(p.peer, p.presence.s); out.push([p.peer, p.presence.s]); }
        }
        if (out.length > 60) out = out.slice(-60);
      }, (e) => { if (g === gen) fail(e); })];
      if (mine.s) r.presence(mine).catch(() => {});
    } catch (e) { if (g === gen) fail(e); }
  }
  function close() { gen++; for (const f of offs) f(); offs = []; if (room) { try { room.leave(); } catch (e) { /* 已經離開 */ } } room = null; state = 'off'; seen.clear(); out = []; mine = {}; }
  // s：一份狀態的 JSON 字串（4 KiB 以內）
  function send(s) { mine = { s }; if (room) room.presence(mine).catch((e) => { if (e && e.code === 'invalid_argument') console.warn('連線狀態太大', s.length); }); }
  // 取走累積的變化：[[peer, 字串或 null（離開）], …]
  function read() { if (!out.length) return ''; const o = JSON.stringify(out); out = []; return o; }
  // 分享按鈕由平台提供：同伴要先受邀才能連進房間
  let sh = null, shs = null;
  (async () => { try { const ui = window.claude && window.claude.use ? await window.claude.use('ui') : null; if (ui) sh = await ui.share({ at: document.getElementById('share'), change: (s) => { shs = s; } }); } catch (e) { sh = null; } })();
  const canShare = () => !!(sh && shs && !shs.disabled && shs.action !== 'copy');
  const share = () => { if (sh) sh.set({ open: true }); };
  const usable = () => !!(window.claude && window.claude.use);      // 房間功能只有 claude.ai 的頁面有
  return { usable, canShare, share, open, close, send, read, me: () => { const p = room && room.peers().find((q) => q.sameTab); return p ? p.peer : ''; }, status: () => state, reason: () => why, now: () => Date.now() };
})();
