// 露涅希亞的聲音。戰鬥、腳步、野獸、弓槍用真實錄音混成（CC0，見 tools/sfx/CREDITS.md），介面、魔法、環境音、配樂即時合成。
// 錄音載入失敗時，會退回合成版本。
// 遊戲端（src/core/sfx.gd）只呼叫 play / mood / near / volume。
window.LunAudio = (() => {
  'use strict';
  const SR = 32000, TAU = Math.PI * 2;
  // ---------- 離線合成小工具 ----------
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const nz = () => rnd() * 2 - 1;
  const mk = (sec) => new Float32Array(Math.ceil(sec * SR));
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  const lerp = (a, b, t) => a + (b - a) * t;
  const exl = (a, b, t) => a * Math.pow(b / a, t);
  // 分段包絡：[[時間, 值], …]
  const env = (pts) => (t) => {
    for (let i = 1; i < pts.length; i++) if (t < pts[i][0]) { const a = pts[i - 1], b = pts[i]; return lerp(a[1], b[1], (t - a[0]) / (b[0] - a[0])); }
    return pts[pts.length - 1][1];
  };
  // 狀態變數濾波器：f 可以是函式；回傳 {lp, bp, hp}
  const svf = (q) => {
    let c1 = 0, c2 = 0, lf = -1, a1 = 0, a2 = 0, a3 = 0; const k = 1 / q, r = { lp: 0, bp: 0, hp: 0 };
    return (x, f) => {
      if (Math.abs(f - lf) > lf * .004) { lf = f; const g = Math.tan(Math.PI * clamp(f, 10, SR * .46) / SR); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; }
      const v3 = x - c2, v1 = a1 * c1 + a2 * v3, v2 = c2 + a2 * c1 + a3 * v3; c1 = 2 * v1 - c1; c2 = 2 * v2 - c2;
      r.lp = v2; r.bp = v1 * k; r.hp = x - k * v1 - v2; return r;
    };
  };
  // 雜訊穿過移動的帶通
  const whoosh = (o, amp, fr, e, q = 1.6, at = 0) => { const s = svf(q), n0 = at * SR | 0; for (let i = n0; i < o.length; i++) { const t = (i - n0) / SR; o[i] += s(nz(), fr(t)).bp * e(t) * amp; } return o; };
  const low = (o, amp, fc, e, at = 0) => { const s = svf(0.7), n0 = at * SR | 0; for (let i = n0; i < o.length; i++) { const t = (i - n0) / SR; o[i] += s(nz(), typeof fc === 'function' ? fc(t) : fc).lp * e(t) * amp; } return o; };
  const sine = (o, amp, fr, e, at = 0) => { let p = 0; for (let i = at * SR | 0; i < o.length; i++) { const t = i / SR - at; p += fr(t) / SR; o[i] += Math.sin(p * TAU) * e(t) * amp; } return o; };
  // 模態合成：敲擊金屬、木頭、結晶
  const modal = (o, list, at = 0, amp = 1) => { const n0 = at * SR | 0; for (const [f, d, a, ph] of list) { const w = TAU * f / SR, k = Math.exp(-1 / (d * SR)); let g = a * amp, p = ph || 0; for (let i = n0; i < o.length; i++) { o[i] += Math.sin(p) * g * Math.min(1, (i - n0) / 24); p += w; g *= k; if (g < 1e-5) break; } } return o; };
  // 帶喉音的叫聲：鋸齒聲源經過共振峰
  const voice = (o, amp, f0, forms, e, rough = 0, breath = 0.15, rate = 32) => {
    let p = 0; const fs = forms.map((f) => svf(f[1]));
    for (let i = 0; i < o.length; i++) {
      const t = i / SR; p += f0(t) / SR; const am = 1 - rough * (0.5 + 0.5 * Math.sin(t * TAU * rate + 3 * Math.sin(t * 17)));
      const s = ((p % 1) * 2 - 1) * 0.7 + nz() * breath; let y = 0;
      forms.forEach((f, j) => { y += fs[j](s, typeof f[0] === 'function' ? f[0](t) : f[0]).bp * f[2]; });
      o[i] += Math.tanh(y * am * 1.6) * e(t) * amp;
    }
    return o;
  };
  const dec = (d) => (t) => t < 0 ? 0 : Math.exp(-t / d);
  const bell = (a, b) => (t) => t < 0 ? 0 : t < a ? Math.pow(t / a, 1.4) : Math.max(0, 1 - (t - a) / b) ** 1.6;
  const grains = (o, n, span, f0, f1, d, amp) => { for (let k = 0; k < n; k++) { const at = rnd() * span, f = exl(f0, f1, rnd()), a = amp * (0.3 + 0.7 * rnd()); whoosh(o, a, () => f, dec(d * (0.5 + rnd())), 2.2, at); } return o; };

  const sat = (o, k) => { for (let i = 0; i < o.length; i++) o[i] = Math.tanh(o[i] * k); return o; };      // 飽和：補上手機喇叭播得出來的泛音

  // 立體聲：主陣列是左聲道，.R 是右聲道
  const mk2 = (sec) => { const o = mk(sec); o.R = mk(sec); return o; };
  const put = (o, s, at = 0, pan = 0, amp = 1) => { const n0 = at * SR | 0, a = (pan + 1) * Math.PI / 4, l = Math.cos(a) * amp * 1.2, r = Math.sin(a) * amp * 1.2; for (let i = 0; i < s.length && i + n0 < o.length; i++) { o[i + n0] += s[i] * l; o.R[i + n0] += s[i] * r; } return o; };
  // 一道斬擊：刃口撕開空氣（起音極短、頻率先衝高再落下），後面拖一小段略為下沉的金屬鳴
  const blade = (f, d, ring, sec = .5) => {
    const o = mk(sec); whoosh(o, 2.4, () => 9500, dec(.0016), .8);
    whoosh(o, 1.9, (t) => t < d * .22 ? exl(f * .55, f * 1.7, t / (d * .22)) : exl(f * 1.7, f * .32, clamp((t - d * .22) / d, 0, 1)), env([[0, 0], [.004, 1], [d * .5, .62], [d * 1.3, .10], [d * 2, 0]]), 1.25);
    sat(o, 1.5);
    for (const [m, a, k] of [[1, .20, 1], [1.513, .15, .75], [2.237, .10, .5], [2.92, .06, .35]]) if (f * m < 14500) sine(o, a * ring, (t) => f * m * (1 - .035 * clamp(t / .16, 0, 1)), (t) => Math.min(1, t / .002) * Math.exp(-t / (.15 * k)));
    return o;
  };
  // 次元斬：彎月斬光出現的時刻（和 src/combat/rift.gd 的 LINES、at 公式一致，一刀配一聲）
  const ARC_T = []; for (let i = 2; i < 64; i += 5) ARC_T.push(.10 + .86 * Math.pow(i / 64, .75));

  const DEF = {
    swing: () => whoosh(mk(.26), 1.5, (t) => 420 + 1700 * Math.sin(Math.PI * clamp(t / .22, 0, 1)), bell(.08, .15), 1.3),
    cut: () => { const o = mk(.3); whoosh(o, 1.3, (t) => exl(4200, 700, clamp(t / .1, 0, 1)), dec(.035), 1.0); sine(o, .8, (t) => exl(170, 62, clamp(t / .1, 0, 1)), dec(.06)); low(o, 1.1, 900, dec(.05), .012); return o; },
    cut2: () => { const o = mk(.5); whoosh(o, 1.5, (t) => exl(5200, 500, clamp(t / .16, 0, 1)), dec(.06), .9); sine(o, 1.1, (t) => exl(140, 42, clamp(t / .16, 0, 1)), dec(.12)); low(o, 1.4, 700, dec(.09), .01); modal(o, [[2300, .09, .12], [3650, .07, .08]]); return o; },
    thud: () => { const o = mk(.4); sine(o, .9, (t) => exl(150, 58, clamp(t / .1, 0, 1)), dec(.1)); low(o, 1.5, 720, dec(.05)); modal(o, [[214, .05, .5], [347, .04, .35], [560, .025, .2]]); return sat(o, 1.6); },
    stomp: () => { const o = mk(.55); sine(o, 1.0, (t) => exl(120, 42, clamp(t / .14, 0, 1)), dec(.14)); low(o, 1.7, 560, dec(.09)); modal(o, [[176, .07, .5], [290, .05, .3]]); grains(o, 8, .2, 900, 2400, .012, .35); return sat(o, 1.8); },
    crash: () => { const o = mk(1.1); sine(o, 1.1, (t) => exl(130, 36, clamp(t / .3, 0, 1)), dec(.24)); modal(o, [[196, .12, .5], [318, .09, .4], [505, .06, .3]]); low(o, 2.0, (t) => exl(1600, 160, clamp(t / .5, 0, 1)), dec(.22)); grains(o, 34, .7, 600, 3200, .02, .5); return o; },
    step_grass: () => { const o = mk(.2); whoosh(o, .8, () => 3400, bell(.03, .1), .8); whoosh(o, .5, () => 2300, bell(.02, .06), .9, .06); low(o, .5, 260, dec(.03)); return o; },
    step_dirt: () => { const o = mk(.18); low(o, 1.3, 520, dec(.035)); whoosh(o, .4, () => 1700, dec(.03), .9, .01); return o; },
    step_stone: () => { const o = mk(.2); modal(o, [[820, .018, .5], [1730, .012, .35], [2900, .008, .2]]); low(o, .9, 900, dec(.02)); return o; },
    step_wood: () => { const o = mk(.26); modal(o, [[168, .05, .7], [392, .035, .4], [735, .02, .22]]); low(o, .7, 600, dec(.02)); return o; },
    step_water: () => { const o = mk(.34); whoosh(o, 1.1, (t) => exl(900, 2600, clamp(t / .2, 0, 1)), bell(.04, .24), .9); for (let k = 0; k < 4; k++) sine(o, .22, (t) => 420 + 260 * k + t * 2600, dec(.03), .03 + k * .045); return o; },
    roll: () => { const o = mk(.42); whoosh(o, .9, (t) => 500 + 900 * Math.sin(t * 15) ** 2, bell(.12, .28), .9); low(o, 1.0, 300, dec(.05), .2); return o; },
    jump: () => whoosh(mk(.2), .9, (t) => 700 + 3200 * t, bell(.05, .13), 1.0),
    hurt: () => { const o = mk(.36); sine(o, .9, (t) => exl(150, 58, clamp(t / .12, 0, 1)), dec(.08)); low(o, 1.4, 1100, dec(.06)); voice(o, .45, (t) => 190 - t * 260, [[620, 5, 1], [1150, 6, .6]], bell(.03, .2), .1, .3); return o; },
    paw: () => { const o = mk(.22); whoosh(o, 1.0, () => 1300, bell(.05, .12), 1.0); low(o, .9, 280, dec(.05)); return o; },
    leaf: () => grains(mk(.34), 16, .22, 2600, 7000, .018, .5),
    grab: () => { const o = mk(.24); low(o, 1.4, 420, dec(.04)); whoosh(o, .5, () => 2200, bell(.03, .1), .9); return o; },
    block: () => { const o = mk(.5); modal(o, [[540, .07, .5], [1210, .10, .42], [1985, .09, .30], [2870, .07, .20], [4130, .04, .14]]); low(o, 1.3, 1500, dec(.03)); sine(o, .6, (t) => exl(160, 70, clamp(t / .08, 0, 1)), dec(.05)); return o; },
    parry: () => { const o = mk(1.3); modal(o, [[1475, .42, .34], [2236, .36, .30], [3322, .30, .24], [4713, .22, .18], [6240, .15, .12], [7790, .1, .07]]); whoosh(o, 1.0, (t) => exl(6500, 3000, clamp(t / .1, 0, 1)), dec(.03), 1.2); sine(o, .5, (t) => exl(240, 90, clamp(t / .1, 0, 1)), dec(.07)); return o; },
    draw: () => { const o = mk(.6); whoosh(o, .9, (t) => exl(2600, 6400, clamp(t / .2, 0, 1)), env([[0, 0], [.03, .4], [.17, 1], [.24, 0], [.6, 0]]), 2.4); modal(o, [[3410, .16, .16], [5120, .12, .1]], .17); return o; },
    sheath: () => { const o = mk(.5); whoosh(o, .7, (t) => exl(5600, 2400, clamp(t / .26, 0, 1)), env([[0, 0], [.04, .7], [.24, .5], [.28, 0], [.5, 0]]), 2.4); modal(o, [[620, .02, .7], [1480, .015, .4]], .28); return o; },
    bow: () => { const o = mk(.4); modal(o, [[128, .09, .8], [257, .06, .4], [388, .04, .2]]); whoosh(o, 1.0, (t) => exl(2600, 600, clamp(t / .2, 0, 1)), bell(.02, .2), 1.2); return o; },
    xbow: () => { const o = mk(.32); modal(o, [[310, .03, .8], [720, .02, .5], [1650, .012, .35]]); whoosh(o, 1.0, (t) => exl(3200, 500, clamp(t / .15, 0, 1)), dec(.05), 1.1); return o; },
    gun: () => { const o = mk(1.5); low(o, 3.0, (t) => exl(7000, 220, clamp(t / .35, 0, 1)), dec(.10)); sine(o, 1.4, (t) => exl(120, 30, clamp(t / .25, 0, 1)), dec(.2)); low(o, .9, 420, dec(.45), .03); return o; },
    reload: () => { const o = mk(.3); modal(o, [[1650, .012, .6], [2900, .01, .4]]); modal(o, [[980, .02, .7], [2300, .012, .4]], .12); low(o, .6, 1800, dec(.01), .12); return o; },
    tick: () => { const o = mk(.3); modal(o, [[1650, .012, .6], [2900, .01, .4]]); modal(o, [[980, .02, .7], [2300, .012, .4]], .12); low(o, .6, 1800, dec(.01), .12); return o; },
    heal: () => { const o = mk(1.1); [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => modal(o, [[f, .34, .26], [f * 2.01, .2, .08]], i * .085)); return o; },
    level: () => { const o = mk(1.8); [293.66, 440, 587.33, 698.46, 880].forEach((f, i) => modal(o, [[f, .6, .24], [f * 2, .4, .12], [f * 3.01, .2, .05]], i * .11)); return o; },
    quest: () => { const o = mk(2.2); [[146.83, 0], [220, .02], [293.66, .16], [440, .32]].forEach(([f, at]) => modal(o, [[f, .9, .3], [f * 2.76, .3, .06], [f * 2, .5, .1]], at)); return o; },
    ui: () => modal(mk(.09), [[880, .018, .5], [1760, .01, .2]]),
    chest: () => { const o = mk(1.4); voice(o, .35, (t) => 70 + 40 * Math.sin(t * 9) + 60 * t, [[480, 9, 1], [1240, 10, .5]], env([[0, 0], [.05, .8], [.42, .5], [.5, 0], [1.4, 0]]), .7, .1, 19); modal(o, [[430, .03, .5], [1100, .02, .3]], 0); [880, 1174.7, 1396.9, 1760].forEach((f, i) => modal(o, [[f, .3, .14]], .45 + i * .07)); return o; },
    door: () => { const o = mk(1.1); low(o, 2.2, (t) => 120 + 340 * Math.sin(Math.PI * clamp(t / 1, 0, 1)), bell(.45, .6)); return o; },
    dodge: () => { const o = mk(.9); sine(o, .35, (t) => exl(1500, 520, clamp(t / .5, 0, 1)), bell(.04, .5)); whoosh(o, .8, (t) => exl(5200, 500, clamp(t / .5, 0, 1)), bell(.03, .5), 1.6); modal(o, [[1174.7, .4, .16], [1760, .3, .1]], .02); return o; },
    eye: () => { const o = mk(1.4); sine(o, .8, (t) => exl(96, 38, clamp(t / .5, 0, 1)), bell(.05, .9)); [622.25, 739.99, 1108.7].forEach((f, i) => sine(o, .1, (t) => f * (1 + .004 * Math.sin(t * 33 + i)), bell(.25, .9))); whoosh(o, .5, (t) => exl(900, 5200, clamp(t / .4, 0, 1)), bell(.35, .2), 3); return o; },
    eyeoff: () => { const o = mk(.7); sine(o, .5, (t) => exl(420, 90, clamp(t / .4, 0, 1)), bell(.03, .5)); whoosh(o, .4, (t) => exl(4200, 500, clamp(t / .4, 0, 1)), bell(.03, .4), 2); return o; },
    // 次元斬。整段的骨架：吸進去 → 一瞬 → 密集斬擊 → 靜止 → 喀 → 空白 → 全部爆開
    iai_charge: () => {
      const o = mk2(3.4), c = mk(3.4);
      low(c, 1.0, 420, dec(.05)); sine(c, .8, (t) => exl(150, 52, clamp(t / .16, 0, 1)), dec(.11));                       // 沉腰
      whoosh(c, 1.5, (t) => exl(420, 6200, clamp(t / 1.15, 0, 1) ** 1.6), (t) => t < 1.15 ? Math.exp(3.6 * (t / 1.15 - 1)) : .16 * Math.exp(-(t - 1.15) / .9), 1.7);      // 四周被吸過來
      let ph = 0; const trem = (t) => { ph = TAU * (5 * t + 5.5 * Math.min(t, 1.15) ** 2); return .62 + .38 * Math.sin(ph); };
      [[146.83, .20], [220.4, .17], [293.1, .13], [440.9, .07], [587.6, .05]].forEach(([f, a]) => sine(c, a, (t) => f * (1 + .06 * clamp(t / 1.15, 0, 1) ** 2), (t) => trem(t) * env([[0, 0], [.35, .4], [1.15, 1], [1.5, .55], [3.4, 0]])(t)));
      put(o, sat(c, 1.25), 0, 0, .9);
      [[.16, 1.0, -.55], [.38, .89, .5], [.66, .78, -.4], [1.0, .66, .35]].forEach(([at, p, pan], i) => { const k = mk(.3); modal(k, [[2350 * p, .016, .9], [3720 * p, .011, .6], [1180 * p, .024, .5]]); put(o, k, at, pan, .34 - i * .03); });      // 時間愈走愈慢
      const g = mk(1.6); modal(g, [[900, .012, .8], [2050, .010, .7], [4300, .02, .35]]); modal(g, [[2637, .55, .20], [3960, .42, .16], [5290, .30, .11], [7930, .18, .06]], .10); put(o, g, 1.04, .15, .8);      // 拇指推開刀鐔、刃口一閃
      return o;
    },
    iai_ready: () => { const o = mk(1.2); modal(o, [[1174.7, .4, .3], [1760, .34, .25], [2349.3, .3, .2], [3520, .2, .12]]); modal(o, [[2349.3, .3, .2]], .12); return o; },
    iai_go: () => {
      const o = mk2(1.5), d = mk(1.5), s = mk(1.5);
      whoosh(d, 1.6, (t) => exl(2600, 10500, clamp(t / .045, 0, 1)), env([[0, 0], [.006, .9], [.045, 1], [.075, 0], [1.5, 0]]), 1.6);
      modal(d, [[2793, .42, .34], [4211, .34, .30], [5630, .25, .22], [7410, .17, .15], [9850, .10, .09]], .035); put(o, d, 0, -.35, .9);      // 出鞘
      sine(s, 1.5, (t) => exl(210, 33, clamp(t / .34, 0, 1)), dec(.20)); sine(s, .5, (t) => exl(520, 70, clamp(t / .2, 0, 1)), dec(.08)); low(s, 1.2, 1600, dec(.02)); put(o, sat(s, 1.7), 0, 0, 1.0);      // 蹬地
      const l = whoosh(mk(.5), 1.7, (t) => exl(7600, 420, clamp(t / .26, 0, 1)), bell(.02, .26), 1.1), n = l.length;      // 人從左邊掠到右邊
      for (let i = 0; i < n; i++) { const p = clamp(i / SR / .2, 0, 1) * Math.PI / 2; o[i] += l[i] * Math.cos(p); o.R[i] += l[i] * Math.sin(p); }
      return o;
    },
    iai_cuts: () => {
      const o = mk2(2.3), N = ARC_T.length;
      ARC_T.forEach((at, k) => {
        const last = k === N - 1, hard = last || k < 2 || k % 3 === 0, up = Math.pow(2, k / N * .42);
        const f = (hard ? 2350 : 3500) * up * (.92 + .16 * rnd());
        put(o, blade(last ? 1900 : f, last ? .15 : hard ? .085 : .055, hard ? 1.1 : .75, last ? .9 : .32), at, last ? 0 : (k % 2 ? 1 : -1) * (.35 + .5 * rnd()), last ? 1.25 : hard ? .95 : .55);
        if (hard) put(o, sat(sine(mk(.16), 1.2, (t) => exl(260, 85, clamp(t / .06, 0, 1)), dec(.035)), 1.5), at, 0, last ? .8 : .42);
      });
      for (let i = 4; i < 64; i += 9) put(o, modal(mk(.5), [[5200 + 420 * i / 9, .10, .5], [7700 + 380 * i / 9, .07, .35]]), .10 + .86 * Math.pow(i / 64, .75), rnd() * 1.6 - .8, .28);      // 橫貫全場的直線
      const z = mk(1.3); modal(z, [[2217, .55, .16], [3322, .48, .14], [4978, .36, .09], [6640, .24, .05]]); put(o, z, ARC_T[N - 1], 0, .8);      // 最後一刀的餘音留在空中
      return o;
    },
    iai_slide: () => {
      const o = mk2(1.25), h = mk(1.25), e = env([[0, .55], [.25, 1], [.95, .8], [1.05, 0], [1.25, 0]]);
      [[1760, .050], [1764.6, .050], [2637, .034], [2643, .034], [3951, .018], [293.66, .05], [295.1, .05]].forEach(([f, a], i) => { const s = sine(mk(1.25), a, () => f, e); put(o, s, 0, i % 2 ? .7 : -.7, 1); });      // 凍住的斬光在微微共鳴
      whoosh(h, .55, (t) => 1500 + 2600 * Math.sin(Math.PI * clamp((t - .10) / .16, 0, 1)), env([[0, 0], [.10, 0], [.17, 1], [.27, 0], [1.25, 0]]), 1.3);      // 血振
      let g = 0; whoosh(h, .62, (t) => exl(6400, 3000, clamp((t - .44) / .6, 0, 1)), (t) => { if (rnd() < .012) g = .55 + .45 * rnd(); return g * env([[0, 0], [.44, 0], [.50, .45], [.98, 1], [1.04, 0], [1.25, 0]])(t); }, 3.2);      // 刀背沿著鞘口慢慢滑進去
      put(o, h, 0, .12, 1); return o;
    },
    iai_click: () => {
      const o = mk(1.1); modal(o, [[415, .030, 1], [980, .022, .85], [2120, .014, .6]]); low(o, 1.4, 2600, dec(.004));
      modal(o, [[3136, .11, .34], [4710, .08, .26], [6810, .05, .14], [9020, .03, .07]], .003); return o;
    },
    iai_break: () => {
      const o = mk2(3.2), b = mk(3.2);
      for (let k = 0; k < 9; k++) put(o, blade(1700 + rnd() * 2600, .10 + rnd() * .08, .8, .36), k * .013, k % 2 ? .3 + rnd() * .65 : -.3 - rnd() * .65, k ? .55 : 1.0);      // 每一刀同時到
      whoosh(b, 3.0, () => 4200, dec(.014), .5); sine(b, 1.0, (t) => exl(170, 44, clamp(t / .4, 0, 1)), dec(.30)); sine(b, 1.6, (t) => exl(760, 95, clamp(t / .3, 0, 1)), dec(.16)); low(b, 1.6, (t) => exl(7000, 300, clamp(t / .8, 0, 1)), dec(.22));
      put(o, sat(b, 2.2), 0, 0, .8);
      for (const p of [-.8, .8]) put(o, sat(whoosh(mk(1.0), 3.2, (t) => exl(3600, 620, clamp(t / .5, 0, 1)), dec(.17), .55), 1.8), 0, p, .75);      // 中頻的炸裂聲：手機喇叭主要靠這層
      for (let k = 0; k < 64; k++) { const at = .015 + rnd() * rnd() * 1.25, f = exl(1900, 9800, rnd()); put(o, modal(mk(.36), [[f, .03 + rnd() * .10, .5], [f * 1.47, .02 + rnd() * .05, .25]]), at, rnd() * 1.9 - .95, (.12 + .34 * rnd()) * Math.exp(-at * 1.1)); }      // 空間的碎片
      whoosh(b.fill(0), .8, (t) => exl(300, 2600, clamp((t - .34) / .42, 0, 1)), env([[0, 0], [.34, 0], [.72, .55], [.80, .08], [1.6, 0], [3.2, 0]]), 1.4);      // 時間重新流動
      [[146.83, 1.1, .16], [220, 1.0, .15], [293.66, .9, .12], [440, .6, .06]].forEach((m) => modal(b, [m])); put(o, b, 0, 0, 1);
      let m = 0; for (let i = 0; i < o.length; i++) m = Math.max(m, Math.abs(o[i]), Math.abs(o.R[i])); sat(o, 2.6 / m); sat(o.R, 2.6 / m);      // 收掉瞬間尖峰，整體才夠重
      return o;
    },
    shatter: () => { const o = mk(.9); for (let k = 0; k < 22; k++) modal(o, [[1900 + rnd() * 5600, .03 + rnd() * .14, .16 * (.3 + rnd())]], rnd() * rnd() * .4); whoosh(o, 1.1, () => 5200, dec(.05), .8); return o; },
    squeal: () => voice(mk(.55), .85, (t) => (640 + 260 * Math.sin(Math.PI * clamp(t / .4, 0, 1))) * (1 + .05 * Math.sin(t * 90)), [[1250, 4, 1], [2700, 5, .7]], bell(.05, .42), .25, .25, 44),
    grunt: () => voice(mk(.42), 1.0, (t) => 112 - 50 * t, [[360, 4, 1], [920, 5, .6]], bell(.05, .32), .5, .3, 33),
    growl: () => voice(mk(.95), .8, (t) => 74 + 18 * Math.sin(t * 5), [[430, 4, 1], [1080, 5, .6], [2300, 6, .2]], bell(.25, .65), .65, .16, 27),
    howl: () => voice(mk(2.0), .7, (t) => (t < .35 ? lerp(300, 560, t / .35) : t < 1.3 ? 560 + 12 * Math.sin(t * 32) : lerp(560, 400, (t - 1.3) / .7)), [[620, 5, 1], [1180, 6, .35]], env([[0, 0], [.2, .7], [.6, 1], [1.4, .8], [1.95, 0], [2, 0]]), .02, .05),
    bark: () => voice(mk(.26), 1.1, (t) => exl(330, 150, clamp(t / .16, 0, 1)), [[720, 3.5, 1], [1500, 4, .7]], bell(.02, .18), .3, .45, 60),
    yelp: () => voice(mk(.32), .8, (t) => exl(980, 480, clamp(t / .22, 0, 1)), [[1300, 4, 1], [2500, 5, .5]], bell(.02, .24), .05, .1),
    squeak: () => { const o = mk(.24); sine(o, .4, (t) => 5200 + 1800 * Math.sin(t * 60), bell(.02, .07)); sine(o, .35, (t) => 6100 - 9000 * t, bell(.02, .08), .11); return o; },
    screech: () => { const o = mk(.7); let p = 0; const e = bell(.1, .5); for (let i = 0; i < o.length; i++) { const t = i / SR; p += (3100 - 900 * t + 420 * Math.sin(t * 210) + 260 * nz()) / SR; o[i] += Math.sin(p * TAU) * e(t) * .5; } return o; },
    roar: () => { const o = mk(2.0), e = env([[0, 0], [.16, 1], [.9, .95], [1.5, .5], [2, 0]]); voice(o, 1.1, (t) => 66 + 26 * Math.sin(Math.PI * clamp(t / 1.4, 0, 1)) + 5 * Math.sin(t * 40), [[(t) => 330 + 260 * Math.sin(Math.PI * clamp(t / 1.5, 0, 1)), 3, 1.1], [820, 4, .8], [1700, 5, .25]], e, .55, .22, 29); low(o, .9, 260, e); return sat(o, 1.5); },
  };
  // 錄音載入失敗時的替代聲
  DEF.bow_draw = DEF.xbow_lock = DEF.xbow_load = DEF.tick; DEF.arrow_hit = DEF.thud;

  // ---------- 播放 ----------
  let ctx = null, top, out, sfx, mus, amb, send, sfxS, musS, ambS, dryLP, noiseBuf, ready = false, rec = null;
  const buf = {}, raw = {};
  // 音效分批合成，不佔住載入畫面；真的來不及就在第一次出聲前補完
  const REC = typeof window !== 'undefined' && window.LunSfx || {}, recorded = new Set(Object.values(REC).flatMap((b) => Object.keys(b)));
  const todo = Object.keys(DEF).filter((k) => !recorded.has(k));
  const files = {};
  for (const b in REC) files[b] = fetch('sfx/' + b + '.mp3').then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); });
  for (const b in files) files[b].catch(() => {});
  if (typeof window !== 'undefined') window.LunSfxReady = Promise.allSettled(Object.values(files));      // 載入畫面等錄音都下載完才收起來
  // 解碼後切成一段一段。mp3 開頭會被塞進長度不定的空白，靠檔頭的脈衝找到真正的起點
  async function loadRec(c) {
    for (const b in REC) {
      try {
        const a = await c.decodeAudioData((await files[b]).slice(0)), r = a.sampleRate, d = a.getChannelData(0); let k = 0, m = 0;
        for (let i = 0; i < r * .16; i++) if (Math.abs(d[i]) > m) m = Math.abs(d[i]);
        while (Math.abs(d[k]) < m * .5) k++;
        for (const name in REC[b]) buf[name] = REC[b][name].map(([t, len]) => {
          const i0 = k + Math.round(t * r), n = Math.min(Math.round(len * r), a.length - i0), o = c.createBuffer(a.numberOfChannels, n, r);
          for (let ch = 0; ch < a.numberOfChannels; ch++) o.getChannelData(ch).set(a.getChannelData(ch).subarray(i0, i0 + n));
          return o;
        });
      } catch (e) { for (const name in REC[b]) if (DEF[name]) todo.push(name); bake(1e9); for (const name in REC[b]) if (raw[name]) toBuf(c, name); }
    }
  }
  function toBuf(c, k) { const o = raw[k], b = c.createBuffer(o.R ? 2 : 1, o.length, SR); b.getChannelData(0).set(o); if (o.R) b.getChannelData(1).set(o.R); buf[k] = b; }
  function bake(ms) {
    const t0 = Date.now();
    while (todo.length && Date.now() - t0 < ms) {
      const k = todo.shift(), o = DEF[k](); let m = 0; const n = o.length, f = Math.min(400, n >> 2);
      const C = o.R ? [o, o.R] : [o];
      for (const c of C) for (let i = 0; i < n; i++) { if (i > n - f) c[i] *= (n - i) / f; m = Math.max(m, Math.abs(c[i])); }
      const g = 0.85 / Math.max(m, 1e-4); for (const c of C) for (let i = 0; i < n; i++) c[i] *= g; raw[k] = o;
    }
    if (todo.length) setTimeout(bake, 30, 8);
  }
  bake(1);
  const LEVEL = { step_grass: .5, step_dirt: .55, step_stone: .55, step_wood: .7, step_water: .6, ui: .5, leaf: .5, swing: .55, squeak: .35, screech: .5, howl: .55, roar: 1.0, gun: 1.0, crash: .95, parry: .8, heal: .5, level: .6, quest: .7, draw: .6, sheath: .55, jump: .5, eye: .8, dodge: .7, iai_charge: .8, iai_ready: .5, iai_go: .95, iai_cuts: .80, iai_slide: .27, iai_click: 1.0, iai_break: 1.15 };
  const REC_LV = { step_grass: 0.75, step_dirt: 0.64, step_stone: 0.78, step_wood: 0.72, step_water: 1.24, grunt: 0.72, squeal: [1.33, .90, 1.33, .87], growl: 0.62, howl: 0.58, bark: 0.49, yelp: 0.77, squeak: 0.47, screech: 0.51, roar: 1.05, gun: 0.83, reload: 0.96, bow: 0.8, xbow: 0.8, bow_draw: 0.58, xbow_load: 0.5, xbow_lock: 0.42, arrow_hit: 1.2, thud: 0.85, stomp: 0.66, crash: 0.66, roll: 1.0, jump: 0.87, hurt: 0.6, paw: 1.18, leaf: 0.83, grab: 1.0, shatter: 0.76, chest: 1.66,
    swing: .62, cut: .46, cut2: .75, draw: .62, sheath: .68, parry: .8, block: .75, iai_charge: .55, iai_go: .75, iai_cuts: .82, iai_slide: .26, iai_click: .85, iai_break: 1.55,
    swing_great: 0.8, swing_sword: 0.59, swing_pole: 0.93, swing_fast: 0.7, swing_fist: 0.58, thrust: 0.88, throw: 0.64, cleave: 0.73, spin: 0.67, punch: 1.03, punch_heavy: 0.88, slam: 1.11, bone: 1.54, stab_hit: 0.65, shield_hit: 0.6, trap: 0.63,
    chain: 0.51, rope: 0.41, smoke: 0.78, sand: 0.65, horn: 0.59, warcry: 0.71, charge_might: 0.45, buff: 0.43, steel_up: 0.56, burst_steel: 1.11, fire_cast: 0.6, fire_shot: 0.79, fire_burst: 1.18, fire_burn: 0.86, zap: 0.8, bolt_cast: 1,
    thunder: 1.51, water_cast: 0.56, water_shot: 1.02, water_burst: 1.07, water_wave: 0.88, bubble: 0.5, ice_form: 1.25, ice_break: 0.78, gust: 0.53, gale: 0.33, wind_cut: 0.75, burst_wind: 0.93, earth_cast: 0.55, rock_rise: 0.95, rock_fall: 0.89, quake: 0.83,
    dark_cast: 0.45, dark: 0.55, grav: 0.7, burst_dark: 1.01, gold_cast: 0.41, rune: 0.31, ward: 0.4, burst_gold: 1.26, beam: 1, moon_cast: 0.34, moon_cut: 0.67, burst_moon: 0.98, meteor: 0.76, die_wolf: 0.54, die_boar: 0.76, die_bat: 0.53,
    die_bear: 1.12 };      // 錄音版的音量。寫成一串的是每個版本各自的音量
  const WET = { iai_charge: .22, iai_go: .30, iai_cuts: .16, iai_slide: .30, iai_click: .22, iai_break: .45 };      // 這些聲音要有空間感，不分場地
  function impulse(sec, bright, pre) {
    const r = ctx.sampleRate, n = sec * r | 0, b = ctx.createBuffer(2, n, r);      // 殘響的取樣率必須和音訊系統相同
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c), s = svf(.7); for (let i = 0; i < n; i++) { const t = i / n; d[i] = t < pre ? 0 : s(nz(), (bright * Math.pow(1 - t, 1.5) + 300) * SR / r).lp * Math.pow(1 - t, 3.2); } }
    return b;
  }
  const gain = (v, to, c = ctx) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  function init(c) {
    ctx = c; noiseBuf = null; bake(1e9);
    for (const k in raw) toBuf(ctx, k);
    rec = loadRec(ctx);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = .004; comp.release.value = .18;
    top = gain(1, ctx.destination); out = gain(1, comp); comp.connect(top);
    sfx = gain(.8, out); mus = gain(0, out); amb = gain(.6, out);
    const cv = ctx.createConvolver(); cv.buffer = impulse(2.4, 3200, .008); cv.connect(gain(.9, out)); send = gain(1, cv); sfxS = gain(1, send); musS = gain(1, send); ambS = gain(1, send);      // 各類聲音送進殘響的量，跟著各自的音量
    const nb = ctx.createBuffer(2, SR * 4, SR); for (let ch = 0; ch < 2; ch++) { const d = nb.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = nz(); } noiseBuf = nb;
    makeInstruments(); makeAmbience(); ready = true;
  }
  const on = new Set(), live = {}, turn = {};      // on：正在響的，v 是音量
  function play(name, pitch, vol, pan, cave) {
    if (!ready || ctx.state !== 'running') return;
    if (!buf[name] && recorded.has(name)) return;      // 錄音還在解碼
    const foot = name.startsWith('step');
    if (foot && (vol < .05 || [...on].filter((q) => q.foot).length > 4)) return;      // 遠處的、太多隻一起跑的腳步不必每一下都播
    let b = buf[name] || buf.step_dirt, lv = (Array.isArray(b) ? REC_LV : LEVEL)[name] || .75;
    if (Array.isArray(b)) { let i = Math.random() * b.length | 0; if (b.length > 1 && i === turn[name]) i = (i + 1) % b.length; turn[name] = i; b = b[i]; if (Array.isArray(lv)) lv = lv[i]; }      // 同一種聲音輪流用不同的錄音
    const v = clamp(vol, 0, 2) * lv;
    if (on.size > 22) {      // 位置滿了：換掉最小聲的，新的更小聲就不播
      let q = null; for (const x of on) if (!q || x.v < q.v) q = x;
      if (q.v >= v) return;
      on.delete(q); q.s.stop();
    }
    const s = ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = clamp(pitch, .3, 3);
    const g = gain(v), p = ctx.createStereoPanner(); p.pan.value = clamp(pan || 0, -1, 1);
    s.connect(g); g.connect(p); p.connect(sfx); const w = gain(Math.max(cave ? .30 : .05, (WET[name] || 0) * (Array.isArray(buf[name]) ? .35 : 1)), sfxS); p.connect(w);
    live[name] = { s, g };
    const e = { s, v, foot }; on.add(e); s.onended = () => { on.delete(e); p.disconnect(); w.disconnect(); }; s.start();
  }

  // 中途收掉一個聲音（蓄力放開、被打斷時用）
  function stop(name, sec) { const l = live[name]; if (!l || !ctx) return; delete live[name]; l.g.gain.setTargetAtTime(0, ctx.currentTime, sec / 3); try { l.s.stop(ctx.currentTime + sec * 2); } catch (e) { /* 已經播完 */ } }

  // ---------- 環境音 ----------
  const lp = {};
  function loop(type, f, q, to) { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = gain(0, to); s.connect(b); b.connect(g); s.start(0, Math.random() * 3); return { g: g.gain, f: b.frequency }; }
  function makeAmbience() {
    lp.wind = loop('lowpass', 420, .3, amb); lp.leaves = loop('bandpass', 2600, .5, amb); lp.water = loop('bandpass', 900, .35, amb); lp.wash = loop('highpass', 2600, .3, amb); lp.fire = loop('lowpass', 520, .4, amb); lp.drone = loop('bandpass', 92, 3.5, amb);
  }
  let zone = '', near = [0, 0], birdT = 0, dripT = 0, crackT = 0;
  const set = (p, v, tc) => p.setTargetAtTime(v, ctx.currentTime, tc);
  function tickAmb() {
    const t = ctx.currentTime, cave = zone === 'cave', w = .5 + .5 * Math.sin(t * .23) * Math.sin(t * .11 + 2);
    set(lp.wind.g, cave ? .10 : .16 + .14 * w, 1); set(lp.wind.f, cave ? 170 : 300 + 260 * w, 1); set(lp.leaves.g, cave ? 0 : .010 + .028 * w, 1); set(lp.drone.g, cave ? .55 : 0, 2);
    set(lp.water.g, near[0] * .34, .4); set(lp.wash.g, near[0] * .05, .4); set(lp.fire.g, near[1] * .22, .3);
    if (near[1] > .05 && t > crackT) { crackT = t + .04 + Math.random() * .35; const s = ctx.createBufferSource(); s.buffer = buf.tick; s.playbackRate.value = 1.4 + Math.random() * 1.8; s.connect(gain(near[1] * (.04 + .1 * Math.random()), amb)); s.start(); }
    if (cave) { if (t > dripT) { dripT = t + 1.2 + Math.random() * 4; const o = ctx.createOscillator(), g = gain(0, null); const f = 900 + Math.random() * 1300; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.7, t + .05); g.gain.setValueAtTime(.05 + Math.random() * .05, t); g.gain.exponentialRampToValueAtTime(.0005, t + .09); const p = ctx.createStereoPanner(); p.pan.value = Math.random() * 1.6 - .8; o.connect(g); g.connect(p); p.connect(ambS); p.connect(amb); o.start(t); o.stop(t + .1); } }
    else if (t > birdT && zone) { birdT = t + 2.5 + Math.random() * 7; bird(t); }
  }
  function bird(t) {
    const p = ctx.createStereoPanner(); p.pan.value = Math.random() * 1.8 - .9; const v = .012 + Math.random() * .02; p.connect(amb); p.connect(gain(.5, ambS));
    const base = 2300 + Math.random() * 2200, n = 2 + (Math.random() * 5 | 0), kind = Math.random();
    for (let i = 0; i < n; i++) { const o = ctx.createOscillator(), g = gain(0, p), a = t + i * (.09 + .07 * kind), d = .05 + .05 * kind; o.type = 'sine'; o.frequency.setValueAtTime(base * (1 + .12 * Math.sin(i * 2.1)), a); o.frequency.exponentialRampToValueAtTime(base * (kind > .5 ? 1.35 : .78), a + d); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(v * 2, a + .012); g.gain.linearRampToValueAtTime(0, a + d); o.connect(g); o.start(a); o.stop(a + d + .02); }
  }

  // ---------- 樂器 ----------
  const inst = {};
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function ks(m, sec, damp, bright) {      // 撥弦（箏、豎琴）
    const f = hz(m), n = Math.round(SR / f), o = mk(sec), d = new Float32Array(n); let l = 0;
    for (let i = 0; i < n; i++) { l += (nz() - l) * bright; d[i] = l; }
    for (let i = 0, p = 0, y = 0; i < o.length; i++) { const a = d[p], b = d[(p + 1) % n]; y = (a * .5 + b * .5) * damp; d[p] = y; o[i] = a; p = (p + 1) % n; }
    let mx = 0; for (const v of o) mx = Math.max(mx, Math.abs(v)); for (let i = 0; i < o.length; i++) o[i] *= .8 / mx * Math.min(1, (o.length - i) / 900);
    return { b: o, f: SR / (n + .5) };      // 平均濾波多出半格延遲，要算進音高
  }
  function strings(m, sec) {      // 弓弦短音：三把略為走音的鋸齒波
    const o = mk(sec), f = hz(m), s = svf(.8), e = env([[0, 0], [.018, 1], [.07, .75], [sec - .05, .35], [sec, 0]]); const ph = [0, .3, .7], dt = [-.004, 0, .005];
    for (let i = 0; i < o.length; i++) { let x = 0; for (let k = 0; k < 3; k++) { ph[k] += f * (1 + dt[k]) / SR; x += (ph[k] % 1) * 2 - 1; } const t = i / SR; o[i] = s(x * .3 + nz() * .02, 700 + 2600 * Math.exp(-t * 14)).lp * e(t); }
    return { b: o, f };
  }
  function add(name, r) { const b = ctx.createBuffer(1, r.b.length, SR); b.getChannelData(0).set(r.b); (inst[name] = inst[name] || []).push({ b, f: r.f }); }
  function makeInstruments() {
    for (const m of [38, 50, 57, 62, 69, 74, 81]) add('koto', ks(m, m < 55 ? 2.6 : 2.0, .9965 - (m > 70 ? .0015 : 0), .55));
    for (const m of [38, 50, 62]) add('str', strings(m, .26));
    const hit = (f) => ({ b: f, f: 1 });
    let o = mk(.9); sine(o, 1.0, (t) => exl(220, 73.4, clamp(t / .07, 0, 1)), dec(.13)); modal(o, [[146.8, .12, .5], [220, .09, .34], [293.7, .06, .2], [440, .04, .12]]); low(o, 1.4, 1400, dec(.018)); add('taiko', hit(norm(sat(o, 1.5))));
    o = mk(.4); sine(o, .9, (t) => exl(290, 146.8, clamp(t / .05, 0, 1)), dec(.07)); modal(o, [[220, .05, .3], [440, .03, .15]]); low(o, 1.0, 2200, dec(.018)); add('tom', hit(norm(o)));
    o = mk(.16); modal(o, [[1240, .018, .6], [2510, .012, .4]]); add('clap', hit(norm(o)));
    o = mk(.12); whoosh(o, 1, () => 7000, dec(.025), .9); add('shake', hit(norm(o)));
    o = mk(2.6); modal(o, [[587.33, .8, .4], [1622, .5, .14], [2371, .3, .08], [1174.7, .6, .12]]); add('bell', { b: norm(o), f: 587.33 });
    o = mk(2.4); low(o, 1.4, (t) => 300 + 1800 * t, (t) => Math.pow(clamp(t / 2.2, 0, 1), 3)); add('rise', hit(norm(o)));
  }
  const norm = (o) => { let m = 0; for (const v of o) m = Math.max(m, Math.abs(v)); for (let i = 0; i < o.length; i++) o[i] *= .85 / m * Math.min(1, (o.length - i) / 300); return o; };
  function hitN(name, t, v, to, midi, pan) {
    const l = inst[name]; let e = l[0], r = 1;
    if (midi !== undefined) { const f = hz(midi); for (const c of l) if (Math.abs(Math.log2(f / c.f)) < Math.abs(Math.log2(f / e.f))) e = c; r = f / e.f; }
    const s = ctx.createBufferSource(); s.buffer = e.b; s.playbackRate.value = r; const g = gain(v); s.connect(g);
    if (pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(to); } else g.connect(to);
    s.start(t);
  }
  // 弦樂鋪底：每個音兩把走音的鋸齒波，共用一個慢慢打開的低通
  function pad(t, dur, notes, v, to, cut = 900, att = 1.2, type = 'sawtooth') {
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = .5; f.frequency.setValueAtTime(cut * .55, t); f.frequency.linearRampToValueAtTime(cut, t + dur * .5); f.frequency.linearRampToValueAtTime(cut * .6, t + dur + .6);
    const g = gain(0, to); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + att); g.gain.setValueAtTime(v, t + Math.max(att, dur - .3)); g.gain.linearRampToValueAtTime(0, t + dur + .7); f.connect(g);
    for (const m of notes) for (const d of [-5, 6]) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = hz(m); o.detune.value = d; o.connect(f); o.start(t); o.stop(t + dur + .75); }
  }
  // 笛子：正弦加泛音，帶氣音與後起的顫音
  function flute(t, dur, m, v, to) {
    const f = hz(m), g = gain(0, to), o = ctx.createOscillator(), o2 = ctx.createOscillator(), g2 = gain(.16, g), vib = ctx.createOscillator(), vg = gain(0);
    o.type = 'triangle'; o.frequency.setValueAtTime(f * .985, t); o.frequency.linearRampToValueAtTime(f, t + .07); o2.frequency.value = f * 2.002;
    vib.frequency.value = 5.1; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(f * .007, t + Math.min(dur, .55)); vib.connect(vg); vg.connect(o.frequency);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .06); g.gain.linearRampToValueAtTime(v * .75, t + dur * .7); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g); o2.connect(g2); const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true; const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = f * 2; nf.Q.value = 3; const ng = gain(.10, g); n.connect(nf); nf.connect(ng);
    for (const x of [o, o2, vib]) { x.start(t); x.stop(t + dur + .02); } n.start(t, Math.random() * 2); n.stop(t + dur + .02);
  }

  // ---------- 曲子（D 小調；每一步是十六分音符） ----------
  // 和弦以 MIDI 音高記：低音、和聲
  const Dm = [38, [50, 57, 62, 65]], Bb = [34, [50, 58, 62, 65]], F = [41, [53, 57, 60, 65]], C = [36, [52, 55, 60, 64]], Gm = [43, [50, 55, 58, 62]], Am = [45, [52, 57, 60, 64]], A7 = [33, [49, 55, 57, 64]], Eb = [39, [51, 55, 58, 63]], Dmaj = [38, [50, 57, 62, 66]], G = [43, [50, 55, 59, 62]], Dsus = [38, [50, 57, 62, 64]];
  const TUNE = [[0, 6, 69], [6, 2, 67], [8, 6, 65], [14, 2, 64], [16, 12, 62], [32, 6, 65], [38, 2, 67], [40, 6, 69], [46, 2, 72], [48, 12, 69], [64, 6, 74], [70, 2, 72], [72, 6, 70], [78, 2, 69], [80, 6, 67], [86, 2, 65], [88, 6, 64], [96, 8, 65], [104, 4, 64], [108, 4, 60], [112, 14, 62]];
  const SONG = {
    title: { bpm: 66, len: 128, vol: 1.0, step(n, t, s, to) {
      const ch = [Dm, Bb, F, C, Gm, Dm, Bb, A7][(n / 16 | 0) % 8];
      if (n % 16 === 0) { pad(t, s * 16, ch[1], .040, to, 1000, 1.4); pad(t, s * 16, [ch[0]], .035, to, 480, .8); pad(t, s * 16, [ch[0] + 12], .022, to, 700, .8); }
      const ar = [0, 2, 1, 3, 2, 1, 3, 2]; if (n % 2 === 0) hitN('koto', t, .16 + (n % 16 === 0 ? .08 : 0), to, ch[1][ar[(n / 2) % 8]] + (n % 16 > 7 ? 12 : 0), n % 4 ? .3 : -.3);
      for (const [a, d, m] of TUNE) if (a === n) flute(t, d * s * .98, m, .085, to);
    } },
    forest: { bpm: 70, len: 256, vol: 1.15, step(n, t, s, to) {
      const ch = [Dm, Dm, Bb, Bb, Gm, Gm, Am, Am, Dm, Dm, F, F, Bb, C, Dm, Dsus][(n / 16 | 0) % 16];
      if (n % 32 === 0) pad(t, s * 32, ch[1].slice(0, 3), .030, to, 720, 2.2);
      const mot = { 0: [62, .2], 3: [65, .15], 6: [69, .18], 12: [67, .13], 64: [70, .2], 67: [69, .14], 70: [65, .16], 78: [62, .12], 96: [57, .16], 100: [60, .14], 104: [64, .16], 128: [62, .2], 131: [65, .15], 134: [69, .16], 136: [74, .18], 160: [72, .18], 166: [69, .15], 172: [65, .13], 192: [70, .17], 200: [67, .15], 208: [64, .16], 224: [62, .2], 230: [57, .14] }[n];
      if (mot) hitN('koto', t, mot[1], to, mot[0], (n % 5 - 2) * .2);
      if (n % 32 === 0) hitN('koto', t, .16, to, ch[0] + 12, 0);
      const fl = { 144: [10, 74], 154: [4, 72], 158: [12, 69], 176: [8, 65], 184: [6, 67], 190: [16, 69] }[n]; if (fl) flute(t, fl[0] * s, fl[1], .05, to);
    } },
    cave: { bpm: 56, len: 192, vol: .8, step(n, t, s, to) {
      if (n % 64 === 0) { pad(t, s * 64, [38], .045, to, 260, 3); pad(t, s * 64, [50], .02, to, 420, 3); pad(t, s * 64, [[50, 57], [51, 58], [50, 53]][(n / 64) % 3], .022, to, 520, 4); }
      const b = { 8: 74, 14: 69, 40: 75, 46: 70, 72: 77, 80: 74, 104: 63, 110: 62, 136: 69, 150: 70, 154: 69, 176: 62 }[n]; if (b) hitN('bell', t, .10, to, b, Math.sin(n) * .6);
      if (n % 48 === 32) hitN('taiko', t, .22, to);
      if (n === 120 || n === 24) flute(t, s * 14, n === 24 ? 57 : 58, .035, to);
    } },
    battle: { bpm: 134, len: 128, vol: .72, step(n, t, s, to) {
      const ch = [Dm, Dm, Bb, C, Dm, Dm, Gm, A7][(n / 16 | 0) % 8], b = n % 16;
      const os = [0, 0, 12, 0, 7, 0, 12, 3, 0, 0, 12, 0, 7, 10, 12, 15][b]; hitN('str', t, (b % 4 === 0 ? .30 : .18), to, ch[0] + 12 + (ch === Dm || ch === Gm ? os : [0, 0, 12, 0, 7, 0, 12, 4, 0, 0, 12, 0, 7, 4, 12, 7][b]), b % 2 ? .25 : -.25);
      if ([0, 6, 10].includes(b)) hitN('taiko', t, b ? .40 : .58, to);
      if ([4, 12].includes(b)) hitN('tom', t, .34, to, undefined); if (b === 14 || b === 15) hitN('tom', t, .22, to);
      if (n % 2 === 0) hitN('shake', t, b % 4 === 2 ? .11 : .05, to);
      if (n % 32 === 0) pad(t, s * 32, ch[1], .034, to, 1500, .25);
      const l = { 32: [6, 65], 38: [2, 67], 40: [8, 69], 48: [6, 67], 54: [2, 64], 56: [8, 60], 96: [6, 70], 102: [2, 69], 104: [8, 67], 112: [6, 64], 118: [2, 65], 120: [7, 61] }[n]; if (l) { flute(t, l[0] * s, l[1] + 12, .055, to); pad(t, l[0] * s * .9, [l[1]], .05, to, 1900, .04); }
    } },
    boss: { bpm: 146, len: 256, vol: .66, step(n, t, s, to) {
      const ch = [Dm, Dm, Eb, Eb, Dm, Dm, Bb, A7, Gm, Gm, Eb, Eb, Bb, C, Dm, A7][(n / 16 | 0) % 16], b = n % 16;
      const g = [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1][b]; if (g) hitN('str', t, b % 8 === 0 ? .36 : .24, to, ch[0] + (b % 8 === 0 ? 0 : 12) + (b === 13 ? 1 : 0), b % 2 ? .3 : -.3);
      if ([0, 3, 6, 8, 11, 14].includes(b)) hitN('taiko', t, [0, 8].includes(b) ? .62 : .42, to);
      if (b === 4 || b === 12) { hitN('tom', t, .5, to); hitN('clap', t, .16, to); } if (n % 64 > 59) hitN('tom', t, .3 + (n % 4) * .08, to);
      if (n % 2 === 0) hitN('shake', t, .07, to);
      if (n % 16 === 0) { pad(t, s * 16, ch[1].map((m) => m + (n >= 128 ? 12 : 0)), .038, to, 1700, .12); pad(t, s * 15, [ch[0] + 12], .06, to, 620, .05); }
      const l = { 0: [12, 62], 12: [4, 65], 16: [16, 69], 32: [12, 70], 44: [4, 67], 48: [16, 63], 64: [12, 62], 76: [4, 69], 80: [16, 74], 96: [8, 70], 104: [8, 65], 112: [16, 61], 128: [8, 67], 136: [8, 70], 144: [16, 74], 160: [8, 75], 168: [8, 70], 176: [16, 67], 192: [16, 65], 208: [16, 64], 224: [16, 62], 240: [14, 61] }[n]; if (l) pad(t, l[0] * s * .95, [l[1], l[1] + 12], .060, to, 2300, .05);
      if (n === 226) hitN('rise', t, .3, to);
    } },
    win: { bpm: 76, len: 128, vol: 1.0, step(n, t, s, to) {
      const ch = [Bb, C, Dmaj, Dmaj, G, C, Dmaj, Dmaj][(n / 16 | 0) % 8]; if (n % 16 === 0) { pad(t, s * 16, ch[1], .042, to, 1300, .7); pad(t, s * 16, [ch[0]], .035, to, 480, .5); pad(t, s * 16, [ch[0] + 12], .024, to, 700, .5); }
      if (n % 2 === 0) hitN('koto', t, .16, to, ch[1][[0, 1, 2, 3, 2, 1, 2, 3][(n / 2) % 8]] + (n % 16 > 7 ? 12 : 0), n % 4 ? .3 : -.3);
      const l = { 0: [6, 70], 6: [2, 72], 8: [8, 74], 16: [6, 76], 22: [2, 74], 24: [8, 72], 32: [24, 74], 64: [6, 71], 70: [2, 74], 72: [8, 79], 80: [8, 76], 88: [8, 72], 96: [28, 74] }[n]; if (l) flute(t, l[0] * s, l[1], .08, to);
    } },
  };
  let cur = null, timer = 0;
  function mood(m) {
    if (!ready) { pend = m; return; }
    zone = m === 'cave' || (m === 'boss' || m === 'battle') && zone === 'cave' ? 'cave' : (m === 'battle' && zone ? zone : 'forest'); if (m === 'boss') zone = 'cave';
    if (cur && cur.name === m) return;
    const now = ctx.currentTime, hot = m === 'battle' || m === 'boss';
    if (cur) { const o = cur; o.g.gain.cancelScheduledValues(now); o.g.gain.setTargetAtTime(0, now, hot ? .18 : .9); o.dead = now + (hot ? 1 : 4); setTimeout(() => o.g.disconnect(), hot ? 2500 : 6500); }
    const S = SONG[m] || SONG.forest, g = gain(0, mus); g.gain.setTargetAtTime(S.vol, now, hot ? .05 : 1.0); g.connect(gain(hot ? .10 : .30, musS));
    cur = { name: m, S, g, n: 0, t: now + (hot ? .05 : .3) };
  }
  function tick() {
    if (!ready || ctx.state !== 'running') return;
    const now = ctx.currentTime; if (cur && musicOn) { const s = 60 / cur.S.bpm / 4; if (cur.t < now - .4) cur.t = now + .05; while (cur.t < now + .28) { cur.S.step(cur.n % cur.S.len, cur.t, s, cur.g); cur.n++; cur.t += s; } }
    tickAmb();
  }
  let pend = 'title', musicOn = true, vols = [1, 1, 1, 1], dk = 1;
  // 大招時壓低配樂與環境音
  function duck(v) { dk = v; if (!ready) return; level(v < .05 ? .03 : v < 1 ? .15 : .5); }
  function level(q) { set(mus.gain, vols[1] * dk, q); set(amb.gain, .6 * vols[3] * Math.max(dk, .05), q); }
  // 設定裡的音量：全部、配樂、音效、環境音
  function volume(v, m, s, a) {
    vols = [v, m, s, a]; musicOn = m > 0; if (!ready) return;
    set(top.gain, v, .05); set(sfx.gain, .8 * s, .05); set(sfxS.gain, s, .05); set(musS.gain, m, .05); set(ambS.gain, a, .05); level(.05);
  }
  function wake() {
    if (!ctx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; init(new A({ latencyHint: 'interactive' })); volume(...vols); timer = setInterval(tick, 70); const p = pend; pend = null; mood(p); }
    if (ctx.state === 'suspended' && !document.hidden) ctx.resume();
  }
  if (typeof document !== 'undefined') {
    for (const e of ['pointerup', 'touchend', 'mousedown', 'keydown']) window.addEventListener(e, wake, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else ctx.resume(); });
  }
  return { play, stop, mood, volume, duck, near: (w, f) => { near = [w, f]; }, _raw: raw, _rec: () => rec, _tick: tick, _init: init, _song: SONG, _bus: () => ({ mus, out, amb, send }), _dump: () => ({ buf, lp, noise: LEVEL, rec: REC_LV }), _state: () => ({ state: ctx && ctx.state, mood: cur && cur.name, voices: on.size }) };
})();
