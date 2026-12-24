// 繪圖加速：引擎每畫一個物件都會重複設定一大堆相同的繪圖狀態，手機瀏覽器要把每個呼叫送到另一個行程，很慢。
// 這裡先把引擎要的狀態記下來，真正要畫的那一刻才和目前狀態比對，只送出不一樣的部分。
// 另外每格兩次「問 GPU 目前狀態」的同步等待改成直接回答。網址加上 ?rawgl 可以關掉，方便比對。
(() => {
  'use strict';
  if (/[?&]rawgl/.test(location.search)) return;
  const get0 = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, attr) {
    const gl = get0.call(this, type, attr);
    if (gl && type === 'webgl2' && !gl.__fast) { gl.__fast = true; install(gl); }
    return gl;
  };
  const ARRAY = 34962, ELEMENT = 34963, UNIFORM = 35345;

  function install(gl) {
    const P = WebGL2RenderingContext.prototype, raw = (n) => P[n];

    // ---- 頂點陣列：w 開頭的是引擎要的，沒有 w 的是 GPU 現在的 ----
    const N = 32;
    const rec = () => ({ en: 0, wen: 0, div: new Int32Array(N), wdiv: new Int32Array(N), p: new Int32Array(N * 6), wp: new Int32Array(N * 6), b: new Array(N).fill(null), wb: new Array(N).fill(null), eb: null, web: null, dirty: 0 });
    const base = rec();
    let vao = base, wantV = null, haveV = null, haveR = base;
    let wantA = null, haveA = null, wantU = null, haveU = null;
    const idx = [];                         // uniform buffer 的各個編號位置
    const bindVertexArray = raw('bindVertexArray'), deleteVertexArray = raw('deleteVertexArray'), enA = raw('enableVertexAttribArray'), diA = raw('disableVertexAttribArray'), divisor = raw('vertexAttribDivisor'), ptr = raw('vertexAttribPointer'), iptr = raw('vertexAttribIPointer');
    const bindBuffer = raw('bindBuffer'), bindBufferBase = raw('bindBufferBase'), bindBufferRange = raw('bindBufferRange'), deleteBuffer = raw('deleteBuffer');
    const useA = (b) => { if (haveA !== b) { haveA = b; bindBuffer.call(gl, ARRAY, b); } };
    const useV = () => { if (haveV !== wantV) { haveV = wantV; haveR = vao; bindVertexArray.call(gl, wantV); } };
    const useE = () => { useV(); if (vao.eb !== vao.web) { vao.eb = vao.web; bindBuffer.call(gl, ELEMENT, vao.web); } };
    const need = (t) => { if (t === ARRAY) useA(wantA); else if (t === ELEMENT) useE(); else if (t === UNIFORM && haveU !== wantU) { haveU = wantU; bindBuffer.call(gl, UNIFORM, wantU); } };

    const sync = () => {                    // 真正要畫之前把差異送出去
      useE();
      const v = vao;
      let d = v.dirty & v.wen;
      if (d) {
        v.dirty &= ~d;
        const p = v.p, w = v.wp;
        do {
          const i = 31 - Math.clz32(d & -d); d &= d - 1;
          const j = i * 6, b = v.wb[i];
          if (v.b[i] !== b || p[j] !== w[j] || p[j + 1] !== w[j + 1] || p[j + 2] !== w[j + 2] || p[j + 3] !== w[j + 3] || p[j + 4] !== w[j + 4] || p[j + 5] !== w[j + 5]) {
            if (b === null || !b.__dead) {
              useA(b);
              if (w[j] === 1) iptr.call(gl, i, w[j + 1], w[j + 2], w[j + 4], w[j + 5]); else if (w[j + 1] !== 0) ptr.call(gl, i, w[j + 1], w[j + 2], w[j + 3] === 1, w[j + 4], w[j + 5]);
              v.b[i] = b; for (let k = j; k < j + 6; k++) p[k] = w[k];
            }
          }
          if (v.div[i] !== v.wdiv[i]) { v.div[i] = v.wdiv[i]; divisor.call(gl, i, v.wdiv[i]); }
        } while (d);
      }
      let e = v.en ^ v.wen;
      while (e) { const i = 31 - Math.clz32(e & -e); e &= e - 1; if (v.wen >>> i & 1) enA.call(gl, i); else diA.call(gl, i); }
      v.en = v.wen;
    };
    gl.bindVertexArray = (v) => { if (v === wantV) return; wantV = v; vao = v === null ? base : (v.__r || (v.__r = rec())); };
    gl.deleteVertexArray = (v) => {
      if (v === null) return;
      if (v === wantV) { wantV = null; vao = base; }
      if (v === haveV) { haveV = null; haveR = base; }
      deleteVertexArray.call(gl, v);
    };
    gl.enableVertexAttribArray = (i) => { vao.wen |= 1 << i; };
    gl.disableVertexAttribArray = (i) => { vao.wen &= ~(1 << i); };
    gl.vertexAttribDivisor = (i, d) => { vao.wdiv[i] = d; vao.dirty |= 1 << i; };
    gl.vertexAttribPointer = (i, s, t, n, st, of) => { const v = vao, w = v.wp, j = i * 6; w[j] = 0; w[j + 1] = s; w[j + 2] = t; w[j + 3] = n ? 1 : 0; w[j + 4] = st; w[j + 5] = of; v.wb[i] = wantA; v.dirty |= 1 << i; };
    gl.vertexAttribIPointer = (i, s, t, st, of) => { const v = vao, w = v.wp, j = i * 6; w[j] = 1; w[j + 1] = s; w[j + 2] = t; w[j + 3] = 0; w[j + 4] = st; w[j + 5] = of; v.wb[i] = wantA; v.dirty |= 1 << i; };
    for (const n of ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced', 'drawRangeElements']) {
      const f = raw(n); gl[n] = (a, b, c, d, e, g) => { sync(); f.call(gl, a, b, c, d, e, g); };
    }
    // 沒有用到的屬性吃固定值，重複設定同一個值就略過
    const va = new Float64Array(N * 4).fill(NaN), va4 = raw('vertexAttrib4f');
    gl.vertexAttrib4f = (i, x, y, z, w) => { const j = i * 4; if (va[j] === x && va[j + 1] === y && va[j + 2] === z && va[j + 3] === w) return; va[j] = x; va[j + 1] = y; va[j + 2] = z; va[j + 3] = w; va4.call(gl, i, x, y, z, w); };

    // ---- 緩衝區 ----
    gl.bindBuffer = (t, b) => { if (t === ARRAY) wantA = b; else if (t === ELEMENT) vao.web = b; else if (t === UNIFORM) wantU = b; else bindBuffer.call(gl, t, b); };
    gl.bindBufferBase = (t, i, b) => {
      if (t === UNIFORM) { wantU = b; if (idx[i] === b) return; idx[i] = b; haveU = b; }
      bindBufferBase.call(gl, t, i, b);
    };
    gl.bindBufferRange = (t, i, b, o, s) => { if (t === UNIFORM) { idx[i] = undefined; wantU = haveU = b; } bindBufferRange.call(gl, t, i, b, o, s); };
    gl.deleteBuffer = (b) => {
      if (!b) return;
      b.__dead = true;
      if (wantA === b) wantA = null; if (haveA === b) haveA = null;
      if (wantU === b) wantU = null; if (haveU === b) haveU = null;
      for (let i = 0; i < idx.length; i++) if (idx[i] === b) idx[i] = undefined;
      if (vao.web === b) vao.web = null; if (haveR.eb === b) haveR.eb = null;
      for (let i = 0; i < N; i++) { if (vao.wb[i] === b) vao.wb[i] = null; if (haveR.b[i] === b) { haveR.b[i] = null; haveR.p[i * 6 + 1] = -1; haveR.dirty |= 1 << i; } }
      deleteBuffer.call(gl, b);
    };
    for (const n of ['bufferData', 'bufferSubData', 'getBufferSubData', 'getBufferParameter']) { const f = raw(n); gl[n] = function (t) { need(t); return f.apply(gl, arguments); }; }
    const copyBuf = raw('copyBufferSubData'); gl.copyBufferSubData = (r, w, a, b, c) => { need(r); need(w); copyBuf.call(gl, r, w, a, b, c); };

    // ---- 貼圖 ----
    let wantT = 33984, haveT = 33984; const units = [], slot = (u) => units[u - 33984] || (units[u - 33984] = new Map());
    const activeTexture = raw('activeTexture'), bindTexture = raw('bindTexture'), deleteTexture = raw('deleteTexture');
    const useT = () => { if (haveT !== wantT) { haveT = wantT; activeTexture.call(gl, wantT); } };
    gl.activeTexture = (u) => { wantT = u; };
    gl.bindTexture = (t, x) => { const m = slot(wantT); if (m.get(t) === x) return; m.set(t, x); useT(); bindTexture.call(gl, t, x); };
    gl.deleteTexture = (x) => { if (!x) return; for (const m of units) if (m) for (const [t, y] of m) if (y === x) m.set(t, null); deleteTexture.call(gl, x); };
    for (const n of ['texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'compressedTexImage2D', 'compressedTexImage3D', 'compressedTexSubImage2D', 'compressedTexSubImage3D', 'copyTexImage2D', 'copyTexSubImage2D', 'copyTexSubImage3D', 'generateMipmap', 'getTexParameter']) { const f = raw(n); gl[n] = function () { useT(); return f.apply(gl, arguments); }; }
    for (const n of ['texParameteri', 'texParameterf']) {
      const f = raw(n); gl[n] = (t, p, v) => { const x = slot(wantT).get(t); if (x) { const q = x.__p || (x.__p = new Map()); if (q.get(p) === v) return; q.set(p, v); } useT(); f.call(gl, t, p, v); };
    }

    // ---- 著色器、畫布、開關 ----
    let prog = null, fr = null, fd = null; const caps = new Map();
    const useProgram = raw('useProgram'), bindFramebuffer = raw('bindFramebuffer'), deleteFramebuffer = raw('deleteFramebuffer'), enable = raw('enable'), disable = raw('disable'), isEnabled = raw('isEnabled');
    gl.useProgram = (p) => { if (p === prog) return; prog = p; useProgram.call(gl, p); };
    gl.bindFramebuffer = (t, f) => { if (t === 36160) { if (fr === f && fd === f) return; fr = fd = f; } else if (t === 36008) { if (fr === f) return; fr = f; } else { if (fd === f) return; fd = f; } bindFramebuffer.call(gl, t, f); };
    gl.deleteFramebuffer = (f) => { if (!f) return; if (fr === f) fr = null; if (fd === f) fd = null; deleteFramebuffer.call(gl, f); };
    gl.enable = (c) => { if (caps.get(c) === true) return; caps.set(c, true); enable.call(gl, c); };
    gl.disable = (c) => { if (caps.get(c) === false) return; caps.set(c, false); disable.call(gl, c); };
    gl.isEnabled = (c) => caps.has(c) ? caps.get(c) : isEnabled.call(gl, c);
    for (const n of ['cullFace', 'frontFace', 'depthMask', 'depthFunc']) { const f = raw(n); let last; gl[n] = (v) => { if (v === last) return; last = v; f.call(gl, v); }; }

    // ---- 參數：同一個位置連續送同樣的值就略過（位置物件每個著色器各自獨立） ----
    for (const n of ['uniform1ui', 'uniform1i', 'uniform1f']) { const f = raw(n); gl[n] = (l, v) => { if (!l || l.__v === v) return; l.__v = v; f.call(gl, l, v); }; }
    const same = (l, d, o, c) => {
      if (o === undefined || c > 16) { l.__a = null; return false; }
      let a = l.__a; if (!a || a.length !== c) { a = l.__a = new Float32Array(c); for (let i = 0; i < c; i++) a[i] = d[o + i]; return false; }
      let e = true; for (let i = 0; i < c; i++) if (a[i] !== d[o + i]) { a[i] = d[o + i]; e = false; } return e;
    };
    for (const n of ['uniform1fv', 'uniform2fv', 'uniform3fv', 'uniform4fv']) { const f = raw(n); gl[n] = (l, d, o, c) => { if (!l || same(l, d, o, c)) return; if (o === undefined) f.call(gl, l, d); else f.call(gl, l, d, o, c); }; }
    for (const n of ['uniformMatrix2fv', 'uniformMatrix3fv', 'uniformMatrix4fv']) { const f = raw(n); gl[n] = (l, tr, d, o, c) => { if (!l || same(l, d, o, c)) return; if (o === undefined) f.call(gl, l, tr, d); else f.call(gl, l, tr, d, o, c); }; }

    // ---- 不必問 GPU 就知道的答案（畫面每格交出去時引擎會問） ----
    const getParameter = raw('getParameter');
    gl.getParameter = (p) => {
      switch (p) {
        case 3089: return caps.get(3089) === true;
        case 36006: return fd;
        case 36010: return fr;
        case 35725: return prog;
        case 34229: return wantV;
        case 34964: return wantA;
        case 34965: return vao.web;
        case 35368: return wantU;
        case 34016: return wantT;
        case 32873: return slot(wantT).get(3553) || null;
      }
      return getParameter.call(gl, p);
    };
  }
})();
