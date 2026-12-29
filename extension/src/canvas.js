// Google Таблицы и Документы рисуют на <canvas>, CSS туда не достаёт.
// Подменяем цвет только на момент вызова рисования: сайт читает обратно свои значения.
(() => {
  const T = globalThis.__tds;
  let active = false, installed = false, pastel = false;
  const rects = new WeakMap(); // canvas → [{x0,y0,x1,y1,keep}] — где лежат сохранённые цвета

  const memo = new Map();
  function look(color, role) {
    const key = role + color;
    let r = memo.get(key);
    if (!r) {
      const col = T.parseColor(color);
      const [L, C] = col ? T.rgbToLch(col.rgb) : [0, 0];
      // «Пастель как есть» — только заливки ячеек, без голубой подсветки заголовков.
      if (pastel && role === 'b' && L > 0.5 && C > 0.02 && !/^#(d3e3fd|c2e7ff)$/i.test(color)) r = { css: color, zone: 'light' };
      else r = { css: col ? T.mapColor(color, role) : color, zone: col ? T.shift(col, 'b').zone : 'inherit' };
      if (memo.size > 2000) memo.clear();
      memo.set(key, r);
    }
    return r;
  }
  const box = (ctx, x, y, w, h) => {
    const m = ctx.getTransform();
    const xs = [x, x + w], ys = [y, y + h], px = [], py = [];
    for (const a of xs) for (const b of ys) { px.push(m.a * a + m.c * b + m.e); py.push(m.b * a + m.d * b + m.f); }
    return { x0: Math.min(...px), y0: Math.min(...py), x1: Math.max(...px), y1: Math.max(...py) };
  };
  const inside = (o, i) => o.x0 <= i.x0 + 1 && o.y0 <= i.y0 + 1 && o.x1 >= i.x1 - 1 && o.y1 >= i.y1 - 1;
  function note(ctx, b, keep) {
    let list = rects.get(ctx.canvas) || [];
    if (list.length && (b.x1 - b.x0) * (b.y1 - b.y0) > 40000) list = list.filter((r) => !inside(b, r));
    list.push({ ...b, keep });
    if (list.length > 1500) list.splice(0, 500);
    rects.set(ctx.canvas, list);
  }
  function kept(ctx, x, y) {
    const list = rects.get(ctx.canvas);
    if (!list) return false;
    const p = box(ctx, x, y, 0, 0);
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (p.x0 >= r.x0 - 1 && p.x0 <= r.x1 + 1 && p.y0 >= r.y0 - 1 && p.y0 <= r.y1 + 1) return r.keep;
    }
    return false;
  }

  function install() {
    if (installed) return;
    installed = true;
    const paths = new WeakMap(); // ctx → {rects:[], other}
    for (const C of [globalThis.CanvasRenderingContext2D, globalThis.OffscreenCanvasRenderingContext2D]) {
      if (!C) continue;
      const P = C.prototype;
      const wrap = (name, fn) => {
        if (P[name]) P[name] = new Proxy(P[name], { apply: (f, ctx, args) => (active && ctx instanceof C ? fn(f, ctx, args) : Reflect.apply(f, ctx, args)) });
      };
      const paint = (prop, role, f, ctx, args) => {
        const was = ctx[prop];
        if (typeof was !== 'string') return Reflect.apply(f, ctx, args);
        const { css } = look(was, role);
        if (css === was) return Reflect.apply(f, ctx, args);
        ctx[prop] = css;
        try { return Reflect.apply(f, ctx, args); } finally { ctx[prop] = was; }
      };
      const fillBox = (f, ctx, args, [x, y, w, h]) => {
        const b = box(ctx, x, y, w, h);
        if (b.x1 - b.x0 <= 4 || b.y1 - b.y0 <= 4) { // линии сетки, подчёркивания
          return kept(ctx, x + w / 2, y + h / 2) ? Reflect.apply(f, ctx, args) : paint('fillStyle', 'l', f, ctx, args);
        }
        if (typeof ctx.fillStyle === 'string') {
          const c = look(ctx.fillStyle, 'b');
          if (c.zone !== 'inherit') note(ctx, b, c.zone === 'light');
        }
        return paint('fillStyle', 'b', f, ctx, args);
      };
      wrap('fillRect', (f, ctx, args) => fillBox(f, ctx, args, args));
      wrap('strokeRect', (f, ctx, args) => paint('strokeStyle', 'l', f, ctx, args));
      wrap('stroke', (f, ctx, args) => paint('strokeStyle', 'l', f, ctx, args));
      const text = (prop) => (f, ctx, args) => (kept(ctx, args[1], args[2]) ? Reflect.apply(f, ctx, args) : paint(prop, 't', f, ctx, args));
      wrap('fillText', text('fillStyle'));
      wrap('strokeText', text('strokeStyle'));
      // Габариты пути: плашка со скруглениями — это фон, мелкая стрелка — иконка.
      wrap('beginPath', (f, ctx, args) => { paths.set(ctx, null); return Reflect.apply(f, ctx, args); });
      const track = (n, pts) => (f, self, args) => {
        if (active) {
          let b = paths.get(self);
          if (!b) paths.set(self, b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
          const p = pts(args);
          for (let i = 0; i < p.length; i += 2) {
            if (p[i] < b.x0) b.x0 = p[i]; if (p[i] > b.x1) b.x1 = p[i];
            if (p[i + 1] < b.y0) b.y0 = p[i + 1]; if (p[i + 1] > b.y1) b.y1 = p[i + 1];
          }
        }
        return Reflect.apply(f, self, args);
      };
      const quad = ([x, y, w, h]) => [x, y, x + w, y + h];
      const METHODS = {
        rect: quad, roundRect: quad, moveTo: (a) => a.slice(0, 2), lineTo: (a) => a.slice(0, 2),
        arc: ([x, y, r]) => [x - r, y - r, x + r, y + r], ellipse: ([x, y, a, b]) => [x - a, y - b, x + a, y + b],
        arcTo: (a) => a.slice(0, 4), bezierCurveTo: (a) => a.slice(4, 6), quadraticCurveTo: (a) => a.slice(2, 4),
      };
      for (const n in METHODS) {
        wrap(n, track(n, METHODS[n]));
        const PP = globalThis.Path2D?.prototype;
        if (PP?.[n] && !PP[n].tds) {
          const h = track(n, METHODS[n]);
          PP[n] = new Proxy(PP[n], { apply: h, get: (t, k) => (k === 'tds' ? true : Reflect.get(t, k)) });
        }
      }
      wrap('fill', (f, ctx, args) => {
        const p = paths.get(args[0] instanceof Path2D ? args[0] : ctx);
        if (!p) return paint('fillStyle', 't', f, ctx, args);
        const w = p.x1 - p.x0, h = p.y1 - p.y0;
        if (w >= 24 && h >= 10) return fillBox(f, ctx, args, [p.x0, p.y0, w, h]);
        return kept(ctx, p.x0 + w / 2, p.y0 + h / 2) ? Reflect.apply(f, ctx, args) : paint('fillStyle', 't', f, ctx, args);
      });
      wrap('clearRect', (f, ctx, args) => {
        const list = rects.get(ctx.canvas);
        if (list) { const b = box(ctx, ...args); rects.set(ctx.canvas, list.filter((r) => !inside(b, r))); }
        return Reflect.apply(f, ctx, args);
      });
      wrap('drawImage', (f, ctx, args) => { if (args[0] === ctx.canvas) rects.delete(ctx.canvas); return Reflect.apply(f, ctx, args); });
    }
  }
  T.canvas = { set(on, keepPastel) { if (on) install(); active = on; pastel = !!keepPastel; memo.clear(); } };
})();
