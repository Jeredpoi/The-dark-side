// Живёт в мире страницы (MAIN): следит за стилями и держит тёмные копии в adoptedStyleSheets.
// Разметку, инлайн-стили и таблицы стилей сайта не меняет.
(() => {
  const T = globalThis.__tds;
  delete globalThis.__tds;
  if (window.__tdsRunning) return;
  Object.defineProperty(window, '__tdsRunning', { value: true });

  const { PREFIX } = T;
  const TOP = window === window.top;
  const HOST = location.hostname;
  const SEND = 'tds:page', RECV = 'tds:ext';
  const Sheet = window.CSSStyleSheet;
  const raf = window.requestAnimationFrame.bind(window);
  const later = window.setTimeout.bind(window);
  const send = (msg) => document.dispatchEvent(new CustomEvent(SEND, { detail: JSON.stringify(msg) }));

  // Имена цветов нормализует сам браузер.
  let probeCtx;
  T.setNameResolver((name) => {
    if (!CSS.supports('color', name)) return null;
    probeCtx ||= document.createElement('canvas').getContext('2d');
    if (!probeCtx) return null;
    probeCtx.fillStyle = '#010203';
    probeCtx.fillStyle = name;
    return probeCtx.fillStyle;
  });

  let cfg = null;       // пока настройки не пришли — считаем, что включено
  let active = true;    // рисуем ли тему сейчас
  let siteDark = false; // у сайта уже своя тёмная тема
  let layer = 'tds', bodyHasBg = false;

  const screen = () => new Sheet({ media: 'screen' });
  const base = screen(), attrs = screen(), inline = screen(), still = new Sheet();
  still.replaceSync('*,*::before,*::after{transition:none!important}');
  const ours = new WeakSet([base, attrs, inline, still]);
  const BG = T.mapColor('#ffffff', 'b');

  function renderBase() {
    const html = TOP && !bodyHasBg ? `:where(html){background-color:${BG}}` : '';
    base.replaceSync(`@layer ${layer}{
      :where(:root){color-scheme:dark;${PREFIX}fg:light-dark(#000,#e8e8e8);color:var(${PREFIX}fg);fill:light-dark(#000,#e8e8e8)}
      ${html}
      @supports (-moz-appearance:none){:where(:root){scrollbar-color:#606060 #202020}}
      :where(:any-link){${PREFIX}fg:LinkText}
      :where(button){${PREFIX}fg:ButtonText}
      :where(input,select,textarea){${PREFIX}fg:FieldText}
      :where(mark){color-scheme:light;${PREFIX}fg:MarkText}
    }
    iframe{color-scheme:dark!important}
    [data-tds~="orig"]{color-scheme:light!important}
    [data-tds~="inv"]{filter:invert(1) hue-rotate(180deg)!important}
    ${HOST === 'docs.google.com' ? '.docs-icon-img:not(.docs-icon-img [class*="color"]){filter:invert(1) hue-rotate(180deg)}' : ''}`);
  }

  // ---- корни (документ + shadow DOM) ----
  const docDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'adoptedStyleSheets');
  const shDesc = Object.getOwnPropertyDescriptor(ShadowRoot.prototype, 'adoptedStyleSheets') || docDesc;
  const desc = (root) => (root === document ? docDesc : shDesc);
  const getAdopted = (root) => [...desc(root).get.call(root)];
  const setAdopted = (root, list) => desc(root).set.call(root, list);

  const roots = new Set([document]);
  const cache = new WeakMap(); // исходная таблица → {ov, missing, waits}
  const dirtyRoots = new Set();
  let queued = false;

  const fetched = new Map(); // url → {sheet, imports} | null (ждём) | false (не вышло)
  function requestCss(url) {
    if (fetched.has(url)) return;
    fetched.set(url, null);
    send({ type: 'css', url });
  }
  function gotCss(url, text) {
    let entry = false;
    if (text) {
      let raw;
      const imports = [];
      const re = /@import\s+(?:url\(\s*)?(["']?)([^"')\s;]+)\1\s*\)?\s*([^;]*);/gi;
      const clean = text.replace(/\/\*[\s\S]*?\*\//g, '');
      const head = clean.replace(re, (_, q, href, tail) => {
        const lay = /^layer(?:\(([^)]*)\))?/i.exec(tail);
        if (lay) tail = tail.slice(lay[0].length).trim();
        imports.push({ url: new URL(href, url).href, media: tail, layer: lay ? lay[1] || '' : null });
        return '';
      });
      const sheet = new Sheet();
      try { sheet.replaceSync(head); entry = { sheet, imports, raw: (...a) => (raw ||= T.rawIndex(text))(...a) }; } catch { /* пропускаем */ }
    }
    fetched.set(url, entry);
    for (const root of roots) for (const s of sourceSheets(root)) { const c = cache.get(s); if (c?.waits.has(url)) c.dirty = true; }
    applyAll();
  }
  function convertFetched(url, ctx, depth = 0) {
    const e = fetched.get(url);
    if (e == null) { ctx.waits.add(url); requestCss(url); return ''; }
    if (!e || depth > 5) return '';
    return e.imports.map((i) => {
      const css = convertFetched(i.url, ctx, depth + 1);
      return css && T.wrapImport(css, i.media, i.layer);
    }).join('') + T.convertRules(e.sheet.cssRules, { ...ctx, base: url, raw: e.raw });
  }
  function convertAny(sheet, href, ctx) {
    let rules = null;
    try { rules = sheet?.cssRules; } catch { /* чужой домен */ }
    const url = sheet?.href || (href && new URL(href, ctx.base).href);
    if (rules) {
      let own;
      const raw = (sel, prop) => {
        const text = !own && sheet.ownerNode?.localName === 'style' && sheet.ownerNode.textContent;
        if (text) own = T.rawIndex(text);
        if (own) return own(sel, prop);
        if (!url || !/^https?:/.test(url)) return null;
        const e = fetched.get(url);
        if (e == null) { ctx.waits.add(url); requestCss(url); }
        return e ? e.raw(sel, prop) : null;
      };
      return T.convertRules(rules, { ...ctx, raw, base: url || ctx.base });
    }
    return url && /^https?:/.test(url) ? convertFetched(url, ctx) : '';
  }

  function sourceSheets(root) {
    const list = [];
    for (const s of root.styleSheets) if (!s.disabled) list.push(s);
    for (const s of getAdopted(root)) if (!ours.has(s) && !s.disabled) list.push(s);
    return list;
  }
  const fresh = new Set();
  function build(sheet) {
    let c = cache.get(sheet);
    if (c && !c.dirty) return c;
    const ov = c?.ov || screen(), old = c?.css ?? '';
    ours.add(ov);
    c = { ov, missing: new Set(), waits: new Set(), dirty: false };
    const ctx = {
      base: sheet.href || document.baseURI, missing: c.missing, waits: c.waits, fresh,
      layer(name) { if (name) c.layer ||= name.split('.')[0]; },
      importSheet: convertAny,
    };
    let css = convertAny(sheet, null, ctx);
    const media = sheet.media?.mediaText;
    if (css && media) css = `@media ${media}{${css}}`;
    if (old !== css) ov.replaceSync(css);
    c.css = css;
    cache.set(sheet, c);
    return c;
  }
  function apply(root) {
    if (!active) return;
    const src = sourceSheets(root);
    let built = src.map(build);
    if (fresh.size) { // появились переменные, тип которых раньше не знали
      const names = [...fresh];
      fresh.clear();
      for (const r of roots) for (const s of sourceSheets(r)) {
        const c = cache.get(s);
        if (c && names.some((n) => c.missing.has(n))) { c.dirty = true; if (r !== root) dirtyRoots.add(r); }
      }
      built = src.map(build);
      if (dirtyRoots.size) schedule();
    }
    if (root === document) { // наша база должна лежать ниже всех слоёв сайта
      const first = built.find((c) => c.layer)?.layer || 'tds';
      if (first !== layer) { layer = first; renderBase(); renderAttrs(); }
    }
    const now = getAdopted(root);
    const want = [...now.filter((s) => !ours.has(s)), base, attrs, inline, ...built.map((c) => c.ov)];
    if (now.length !== want.length || now.some((s, i) => s !== want[i])) setAdopted(root, want);
  }
  function applyAll() { for (const r of roots) apply(r); }
  function flush() {
    queued = false;
    const list = [...dirtyRoots];
    dirtyRoots.clear();
    for (const r of list) {
      apply(r);
    }
  }
  function schedule(root) {
    if (root) dirtyRoots.add(root);
    if (!queued && active) { queued = true; raf(flush); if (document.hidden) later(() => queued && flush(), 200); }
  }
  function dropAll() {
    for (const r of roots) setAdopted(r, getAdopted(r).filter((s) => !ours.has(s)));
  }

  // ---- инлайн-стили и атрибуты: правила по подстроке атрибута, сами элементы не трогаем ----
  const scratch = new Sheet();
  const seenInline = new Set(), seenAttrs = new Map(), seenStyles = new Set();
  const COLORISH = /#|rgb|hsl|okl|var\(|color|background|border|fill|stroke|shadow|outline|^\s*--/i;
  const q = (s) => `"${s.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\a ').replace(/\r/g, '\\d ')}"`;
  function inlineStyle(text) {
    if (!text || text.length > 6000 || seenStyles.has(text) || !COLORISH.test(text)) return;
    if (seenStyles.size > 5000) seenStyles.clear();
    seenStyles.add(text);
    const parts = T.splitTop(text, ';');
    let pos = 0;
    for (const part of parts) {
      const at = text.indexOf(part, pos), raw = part.trim();
      pos = at + part.length;
      if (!raw || !COLORISH.test(raw)) continue;
      const start = at + part.indexOf(raw), end = start + raw.length;
      const pre = start ? text[start - 1] : '', post = end < text.length ? text[end] : '';
      const needle = pre + raw + post;
      if (seenInline.has(needle)) continue;
      if (seenInline.size > 1500) { seenInline.clear(); seenStyles.clear(); inline.replaceSync(''); later(rescan, 0); }
      seenInline.add(needle);
      try {
        scratch.replaceSync(`a{${raw}}`);
        const css = T.convertStyle(scratch.cssRules[0].style, { base: document.baseURI, missing: new Set(), fresh, waits: new Set() });
        if (!css) continue;
        const op = !pre && !post ? '=' : !pre ? '^=' : !post ? '$=' : '*=';
        const forced = T.splitTop(css, ';').filter((d) => d.trim()).map((d) => (/!important$/.test(d) ? d : d + ' !important')).join(';');
        inline.insertRule(`[style${op}${q(needle)}]{${forced}}`, inline.cssRules.length);
      } catch { /* невалидная декларация */ }
    }
    if (fresh.size) schedule(document);
  }
  let attrsQueued = false;
  function renderAttrs() { attrsQueued = false; attrs.replaceSync(`@layer ${layer}{${[...seenAttrs.values()].join('\n')}}`); }
  function attr(el, name, prop, role) {
    const v = el.getAttribute(name);
    if (!v) return;
    const tag = role === 'b' && name === 'fill' ? 'rect' : name === 'color' ? 'font' : '';
    const key = `${tag}[${name}=${q(v)}]`;
    if (seenAttrs.has(key) || seenAttrs.size > 1500) return;
    const val = /^[\da-f]{6}$/i.test(v) ? '#' + v : v; // bgcolor="ffffff"
    let css = '';
    try {
      scratch.replaceSync(`a{${prop}:${val}}`);
      const st = scratch.cssRules[0]?.style;
      css = st?.length ? (role === 'b' && name === 'fill' ? `fill:${T.mapValue(val, 'b')}` : T.convertStyle(st, { base: '', missing: new Set(), fresh, waits: new Set() })) : '';
    } catch { /* пропускаем */ }
    seenAttrs.set(key, css && !css.includes(`:${val};`) || prop !== 'fill' ? `:where(${key}){${css}}` : '');
    if (!attrsQueued) { attrsQueued = true; queueMicrotask(renderAttrs); }
  }

  const mark = (el, val) => { if (el.getAttribute('data-tds') !== val) el.setAttribute('data-tds', val); };
  // Большая картинка из чёрного и белого — иллюстрация: оставляем оригинал.
  function checkSvg(svg) {
    if (svg.hasAttribute('data-tds') || svg.ownerSVGElement) return;
    const vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
    if ((parseFloat(svg.getAttribute('width')) || vb[2] || 0) <= 64) return;
    let light = 0, dark = 0, n = 0;
    for (const e of svg.querySelectorAll('[fill]')) {
      if (++n > 300) break;
      if (e.localName === 'rect' || e.localName === 'text') return; // графики перекрашиваем
      const col = T.parseColor(e.getAttribute('fill'));
      if (!col || !col.a) continue;
      const [L, C] = T.rgbToLch(col.rgb);
      if (C < 0.08 && L > 0.85) light++; else if (C < 0.08 && L < 0.45) dark++;
    }
    if (light && dark) mark(svg, 'orig');
  }
  // Чёрный логотип на прозрачном фоне → светлый. Фото и цветные картинки не трогаем.
  const imgCanvas = document.createElement('canvas');
  imgCanvas.width = imgCanvas.height = 32;
  let imgCtx;
  function checkImg(img) {
    if (!active || !img.complete || !img.naturalWidth || img.hasAttribute('data-tds')) return;
    if (img.naturalWidth > 1200 || img.naturalHeight > 600 || /\.jpe?g($|\?)|^data:image\/jpe?g/i.test(img.currentSrc)) return;
    let d;
    try {
      const u = new URL(img.currentSrc);
      if (u.protocol !== 'data:' && u.origin !== location.origin && !img.crossOrigin) return;
      imgCtx ||= imgCanvas.getContext('2d', { willReadFrequently: true });
      imgCtx.clearRect(0, 0, 32, 32);
      imgCtx.drawImage(img, 0, 0, 32, 32);
      d = imgCtx.getImageData(0, 0, 32, 32).data;
    } catch { return; }
    let solid = 0, dark = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 60) continue;
      solid++;
      const max = Math.max(d[i], d[i + 1], d[i + 2]), min = Math.min(d[i], d[i + 1], d[i + 2]);
      if (max < 110 && max - min < 40) dark++;
    }
    if (solid > 8 && solid < 820 && dark / solid > 0.9) mark(img, 'inv');
  }

  const SCAN = '[style],[fill],[stroke],[bgcolor],font[color],svg,img';
  function look(el) {
    const s = el.getAttribute('style');
    if (s) inlineStyle(s);
    if (el.hasAttribute('fill')) attr(el, 'fill', 'fill', el.localName === 'rect' ? 'b' : 't');
    if (el.hasAttribute('stroke')) attr(el, 'stroke', 'stroke', 't');
    if (el.hasAttribute('bgcolor')) attr(el, 'bgcolor', 'background-color', 'b');
    if (el.localName === 'font') attr(el, 'color', 'color', 't');
    if (el.localName === 'svg') checkSvg(el);
    else if (el.localName === 'img') checkImg(el);
  }
  function scan(el) {
    if (el.matches?.(SCAN)) look(el);
    for (const e of el.querySelectorAll(SCAN)) look(e);
  }
  function rescan() { for (const r of roots) scan(r); }

  // ---- наблюдение ----
  const isSheetNode = (n) => n.localName === 'style' || n.localName === 'link';
  const observer = new MutationObserver((list) => {
    if (!active) return;
    let sheets = null;
    const touch = (n) => (sheets ||= new Set()).add(n.getRootNode());
    for (const m of list) {
      if (m.type === 'attributes') {
        if (m.target.localName === 'link' || m.target.localName === 'style') touch(m.target); else look(m.target);
        continue;
      }
      if (isSheetNode(m.target)) { touch(m.target); continue; }
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (isSheetNode(n)) { touch(n); continue; }
        scan(n);
        if (n.firstElementChild && n.querySelector('style,link')) touch(n);
      }
      for (const n of m.removedNodes) if (n.nodeType === 1 && isSheetNode(n)) (sheets ||= new Set()).add(m.target.getRootNode());
    }
    if (sheets) for (const r of sheets) if (roots.has(r)) apply(r); // сразу, до отрисовки
  });
  function watch(root) {
    observer.observe(root, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ['style', 'fill', 'stroke', 'bgcolor', 'color', 'href', 'media', 'disabled', 'rel'],
    });
    root.addEventListener('load', (e) => {
      if (e.target.localName === 'link') apply(root);
      else if (e.target.localName === 'img') { if (e.target.getAttribute('data-tds') === 'inv') e.target.removeAttribute('data-tds'); checkImg(e.target); }
    }, true);
  }
  function addRoot(root) {
    if (roots.has(root)) return;
    roots.add(root);
    watch(root);
    if (active) { scan(root); schedule(root); }
  }

  // ---- перехваты: программные изменения стилей ----
  const hook = (proto, name, after) => {
    const f = proto[name];
    if (f) proto[name] = new Proxy(f, { apply(t, self, args) { const r = Reflect.apply(t, self, args); try { after(self, r); } catch { /* не мешаем сайту */ } return r; } });
  };
  const touchSheet = (sheet) => {
    if (ours.has(sheet)) return;
    let top = sheet;
    while (top.parentStyleSheet) top = top.parentStyleSheet;
    const c = cache.get(top);
    if (!c) return;
    c.dirty = true;
    const node = top.ownerNode;
    if (node) schedule(node.getRootNode());
    else for (const r of roots) if (getAdopted(r).includes(top)) { schedule(r); break; } // копия общая для всех корней
  };
  for (const m of ['insertRule', 'deleteRule', 'addRule', 'removeRule', 'replaceSync']) hook(Sheet.prototype, m, (s) => { if (s !== scratch) touchSheet(s); });
  hook(Sheet.prototype, 'replace', (s, p) => p.then(() => touchSheet(s), () => {}));
  if (window.CSSGroupingRule) for (const m of ['insertRule', 'deleteRule']) hook(CSSGroupingRule.prototype, m, (r) => r.parentStyleSheet && touchSheet(r.parentStyleSheet));
  hook(Element.prototype, 'attachShadow', (el, root) => addRoot(root));
  const onSet = (proto, name, after, get) => {
    const d = Object.getOwnPropertyDescriptor(proto, name);
    if (!d?.set) return;
    const patched = { ...d, set: new Proxy(d.set, { apply(t, self, args) { Reflect.apply(t, self, args); after(self); } }) };
    if (get) patched.get = new Proxy(d.get, { apply(t, self, args) { after(self); return Reflect.apply(t, self, args); } });
    Object.defineProperty(proto, name, patched);
  };
  const adoptedTouched = (root) => { if (roots.has(root)) schedule(root); };
  onSet(Document.prototype, 'adoptedStyleSheets', adoptedTouched, true); // get — ради .push()
  onSet(ShadowRoot.prototype, 'adoptedStyleSheets', adoptedTouched, true);
  onSet(StyleSheet.prototype, 'disabled', (s) => { if (!ours.has(s)) schedule(s.ownerNode?.getRootNode() || document); });

  // ---- своя тёмная тема у сайта ----
  function pageIsDark() {
    const opaque = (el) => {
      for (; el; el = el.parentElement || el.getRootNode()?.host) {
        const col = T.parseColor(getComputedStyle(el).backgroundColor);
        if (col && col.a > 0.6) return T.rgbToLch(col.rgb)[0];
      }
      return null;
    };
    if (!document.body) return false;
    const root = opaque(document.body);
    if (root !== null) return root < 0.42;
    const scheme = getComputedStyle(document.documentElement).colorScheme;
    const canvasDark = /dark/.test(scheme) && (!/light/.test(scheme) || matchMedia('(prefers-color-scheme: dark)').matches);
    let dark = 0;
    const pts = [[0.5, 0.1], [0.1, 0.5], [0.5, 0.5], [0.9, 0.5], [0.5, 0.9]];
    for (const [x, y] of pts) {
      const L = opaque(document.elementFromPoint(innerWidth * x, innerHeight * y));
      if (L === null ? canvasDark : L < 0.42) dark++;
    }
    return dark >= 4;
  }
  function probe() {
    if (!document.body) return;
    const want = mode();
    let dark = false;
    if (TOP && want === 'auto') {
      const before = getAdopted(document);
      // Глушим transition на время замера, иначе страница «моргнёт» анимациями.
      setAdopted(document, [...before.filter((s) => !ours.has(s)), still]);
      dark = pageIsDark();
      setAdopted(document, [...before, still]);
      void getComputedStyle(document.body).color;
      setAdopted(document, before);
    }
    siteDark = dark;
    update();
    if (active) {
      const cs = getComputedStyle(document.body), col = T.parseColor(cs.backgroundColor);
      const has = cs.backgroundImage !== 'none' || !!(col && col.a > 0);
      if (has !== bodyHasBg) { bodyHasBg = has; renderBase(); }
    }
  }
  const mode = () => (!cfg ? 'auto' : !cfg.on ? 'off' : cfg.site || 'auto');
  function update() {
    const m = mode();
    const next = m === 'on' || (m === 'auto' && !siteDark);
    T.canvas.set(next && (HOST === 'docs.google.com' || !!cfg?.canvas));
    if (next !== active) {
      active = next;
      if (active) { applyAll(); rescan(); }
      else {
        dropAll();
        for (const r of roots) for (const e of r.querySelectorAll('[data-tds]')) e.removeAttribute('data-tds');
      }
    }
    if (TOP) send({ type: 'state', active, siteDark });
  }

  document.addEventListener(RECV, (e) => {
    let msg;
    try { msg = JSON.parse(e.detail); } catch { return; }
    if (msg.type === 'css') gotCss(msg.url, msg.text);
    if (msg.type === 'cfg') {
      const exact = !!cfg?.exact, first = !cfg;
      cfg = msg.cfg;
      if (exact !== !!cfg.exact) {
        T.setExact(!!cfg.exact);
        for (const r of roots) for (const s of sourceSheets(r)) { const c = cache.get(s); if (c) c.dirty = true; }
        seenInline.clear(); seenStyles.clear(); seenAttrs.clear(); inline.replaceSync(''); renderAttrs();
        if (active) { applyAll(); rescan(); }
      }
      if (first && document.readyState === 'loading') update(); else probe();
    }
  });

  // ---- старт ----
  renderBase();
  watch(document);
  apply(document);
  if (HOST === 'docs.google.com') T.canvas.set(true);
  if (document.documentElement) scan(document.documentElement);
  send({ type: 'hello' });

  const THEME = /dark|light|night|theme|scheme|mode/i;
  let probeTimer = 0;
  const themeWatch = new MutationObserver((list) => {
    if (!list.some((m) => m.attributeName !== 'data-tds' && THEME.test(`${m.attributeName} ${m.oldValue} ${m.target.getAttribute(m.attributeName)}`))) return;
    clearTimeout(probeTimer);
    probeTimer = later(probe, 250);
  });
  const ready = () => {
    for (const el of document.querySelectorAll('*')) if (el.shadowRoot) addRoot(el.shadowRoot); // декларативный shadow DOM
    apply(document);
    rescan();
    probe();
    for (const el of [document.documentElement, document.body]) if (el) themeWatch.observe(el, { attributes: true, attributeOldValue: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
  window.addEventListener('load', () => { probe(); later(probe, 1500); });
})();
