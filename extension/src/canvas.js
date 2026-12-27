// Google Таблицы и Документы рисуют на <canvas>, CSS туда не достаёт.
// Подменяем цвет только на момент вызова рисования: сайт читает обратно свои значения.
(() => {
  const T = globalThis.__tds;
  let active = false, installed = false;
  const rects = new WeakMap(); // canvas → [{x0,y0,x1,y1,keep}] — где лежат сохранённые цвета

  const memo = new Map();
  function look(color, role) {
    const key = role + color;
    let r = memo.get(key);
    if (!r) {
      const col = T.parseColor(color);
      r = { css: col ? T.mapColor(color, role) : color, zone: col ? T.shift(col, 'b').zone : 'inherit', a: col ? col.a : 1 };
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
      wrap('beginPath', (f, ctx, args) => { paths.set(ctx, { rects: [], other: false }); return Reflect.apply(f, ctx, args); });
      wrap('rect', (f, ctx, args) => { paths.get(ctx)?.rects.push(args); return Reflect.apply(f, ctx, args); });
      for (const n of ['moveTo', 'arc', 'ellipse', 'roundRect']) {
        wrap(n, (f, ctx, args) => { const p = paths.get(ctx); if (p) p.other = true; return Reflect.apply(f, ctx, args); });
      }
      wrap('fill', (f, ctx, args) => {
        const p = paths.get(ctx);
        if (!(args[0] instanceof Path2D) && p && !p.other && p.rects.length === 1) return fillBox(f, ctx, args, p.rects[0]);
        return paint('fillStyle', p && !p.other && p.rects.length ? 'b' : 't', f, ctx, args);
      });
      wrap('clearRect', (f, ctx, args) => {
        const list = rects.get(ctx.canvas);
        if (list) { const b = box(ctx, ...args); rects.set(ctx.canvas, list.filter((r) => !inside(b, r))); }
        return Reflect.apply(f, ctx, args);
      });
      wrap('drawImage', (f, ctx, args) => { if (args[0] === ctx.canvas) rects.delete(ctx.canvas); return Reflect.apply(f, ctx, args); });
    }
  }
  T.canvas = { set(on) { if (on) install(); active = on; memo.clear(); } };
})();
