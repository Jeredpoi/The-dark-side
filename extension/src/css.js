// Превращает правила сайта в «тёмные копии» с теми же селекторами.
// Исходные стили не меняются — скрипты сайта видят свои значения.
(() => {
  const T = globalThis.__tds;
  const { PREFIX, mapValue, splitTop, parseTriple, mapTriple, shift } = T;
  const ROLE = {
    'background-color': 'b', 'background-image': 'b',
    '-webkit-text-fill-color': 't', fill: 't', stroke: 't', 'caret-color': 't',
    'text-decoration-color': 't', 'text-emphasis-color': 't', '-webkit-text-stroke-color': 't',
    'outline-color': 'l', 'column-rule-color': 'l', 'scrollbar-color': 'l', 'border-image-source': 'l',
    'box-shadow': 's', 'text-shadow': 's',
  };
  const SIDES = ['top', 'right', 'bottom', 'left'].map((s) => `border-${s}-color`);
  for (const p of [...SIDES, ...['block-start', 'block-end', 'inline-start', 'inline-end'].map((s) => `border-${s}-color`)]) ROLE[p] = 'l';
  // Если в шортхенде есть var(), браузер отдаёт пустые лонгхенды — читаем сам шортхенд.
  const SHORT = {
    outline: 'l', 'column-rule': 'l', 'text-decoration': 't', '-webkit-text-stroke': 't',
    border: 'l', 'border-top': 'l', 'border-right': 'l', 'border-bottom': 'l', 'border-left': 'l',
    'border-block': 'l', 'border-inline': 'l', 'border-block-start': 'l', 'border-block-end': 'l',
    'border-inline-start': 'l', 'border-inline-end': 'l',
    'border-color': 'l', 'border-block-color': 'l', 'border-inline-color': 'l',
  };
  const WIDE = /^(inherit|initial|unset|revert|revert-layer)$/i;
  const FN = /(rgba?|hsla?|hwb|oklch|oklab|lab|lch|color|color-mix)\($/i;

  const varValues = new Map();
  let missing = null;
  T.setLookup((name) => { if (!varValues.has(name)) missing?.add(name); return varValues.get(name); });
  function kindOf(name, ctx, depth = 0) {
    const v = varValues.get(name);
    if (v === undefined) { ctx?.missing.add(name); return undefined; }
    if (/gradient\(|url\(|image-set\(/i.test(v)) return 'image';
    const ref = /^var\(\s*(--[^,)\s]+)/.exec(v);
    if (ref && depth < 8 && splitTop(v, ' ').length === 1) return kindOf(ref[1], ctx, depth + 1);
    if (T.parseColor(v) || parseTriple(v) || /^(transparent|currentcolor)$/i.test(v)) return 'color';
    if (/^[\w-]+\(/.test(v) && FN.test(v.slice(0, v.indexOf('(') + 1)) && splitTop(v, ' ').length === 1) return 'color';
    return 'other';
  }
  const zoneOf = (info) => {
    const z = info.zones.filter((x) => x !== 'inherit');
    if (z.length) return z.includes('dark') ? 'dark' : 'light';
    if (info.vars.length) {
      const name = info.vars[0], spare = info.spare?.[name]?.zones && zoneOf(info.spare[name]);
      return `var(${PREFIX}z${name}${spare && spare !== 'inherit' ? `, ${spare}` : ''})`;
    }
    return info.zones.length ? 'inherit' : null;
  };

  function convertVar(name, value, ctx) {
    const v = value.trim();
    if (name.startsWith(PREFIX) || !v || v.length > 20000) return '';
    if (varValues.get(name) !== v) { if (!varValues.has(name)) ctx.fresh.add(name); varValues.set(name, v); }
    const all = (f) => ['b', 't', 'l', 's'].map((r) => `${PREFIX}${r}${name}:${f(r)}`).join(';') + ';';
    if (WIDE.test(v)) return all(() => v) + `${PREFIX}z${name}:${v};`;
    if (/^transparent$/i.test(v)) return all(() => v) + `${PREFIX}z${name}:initial;`;
    missing = ctx.missing;
    const tri = parseTriple(v) || (/^var\(.*[,\s]\s*(var|calc)\(/s.test(v) && parseTriple(T.resolved(v)));
    if (tri) return all((r) => mapTriple(tri, r) ?? v) + `${PREFIX}z${name}:${shift({ rgb: tri.rgb, a: 1 }, 'b').zone};`;
    const info = {};
    const b = mapValue(v, 'b', info, ctx.base);
    if (!info.zones.length && !(info.vars.length && !/calc\(/i.test(v))) return '';
    const zone = zoneOf(info);
    return all((r) => (r === 'b' ? b : mapValue(v, r, {}, ctx.base))) + `${PREFIX}z${name}:${zone === 'inherit' || !zone ? 'initial' : zone};`;
  }

  function backgroundFromShorthand(v, ctx) {
    const layers = splitTop(v, ',').map((l) => splitTop(l.trim(), ' '));
    if (layers.length === 1 && layers[0].length === 1) {
      const one = /^var\(\s*(--[^,)\s]+)/.exec(v);
      if (one && kindOf(one[1], ctx) === 'other') return { raw: v };
    }
    const images = [];
    let color = 'transparent';
    for (const tokens of layers) for (const t of tokens) {
      const ref = /^var\(\s*(--[^,)\s]+)/.exec(t);
      const kind = ref ? kindOf(ref[1], ctx) || 'color'
        : /gradient\(|url\(|image-set\(/i.test(t) ? 'image'
        : T.parseColor(t) || (/^[\w-]+\(/.test(t) && FN.test(t.slice(0, t.indexOf('(') + 1))) ? 'color' : 'other';
      if (kind === 'image') images.push(t);
      else if (kind === 'color') color = t;
    }
    return { color, image: images.join(', ') || 'none' };
  }

  /** Тело правила → CSS с перекрашенными декларациями (или ''). */
  function convertStyle(style, ctx, selector = '') {
    missing = ctx.missing;
    let out = '', holes = false;
    const add = (p, v, imp) => { out += `${p}:${v}${imp ? ' !important' : ''};`; };
    const get = (p) => style.getPropertyValue(p), prio = (p) => style.getPropertyPriority(p);
    const clipText = /text/.test(get('-webkit-background-clip') || get('background-clip') || '');
    let zc = null, zi = null, zimp = '';
    // Иконка-маска: background-color здесь — цвет самой иконки.
    const mask = [get('mask-image'), get('-webkit-mask-image')].some((m) => /url\(|var\(/.test(m)); // градиент-маска — это растушёвка, не иконка
    if (mask && ctx.docs && /docs-icon-img/.test(selector)) out += 'filter:none;';
    if (/multiply|darken|color-burn/.test(get('mix-blend-mode'))) add('mix-blend-mode', 'normal', prio('mix-blend-mode'));
    // Полоски «бургера», разделители и бегунки переключателей — это рисунок, а не фон.
    const px = (p) => { const m = /^([\d.]+)(px|rem|em)$/.exec(get(p)); return m ? m[1] * (m[2] === 'px' ? 1 : 16) : Infinity; };
    const thin = Math.min(px('height'), px('width')) <= 4 && Math.min(px('height'), px('width')) > 0;
    const knob = Math.max(px('height'), px('width')) <= 32 && /^(50%|100%|\d{2,}px)/.test(get('border-top-left-radius'));

    const bg = (p, v, imp) => {
      const info = {};
      if (/^(inherit|initial|unset|revert|revert-layer|none)$/i.test(v)) {
        add(p, v, imp);
        if (p === 'background-color' && !/^revert/i.test(v)) { zc = 'inherit'; zimp ||= imp; }
        return;
      }
      if (p === 'background-color' && mask) { add(p, mapValue(v, 't', info, ctx.base), imp); return; }
      if (p === 'background-color' && thin) { add(p, mapValue(v, 'l', info, ctx.base), imp); return; }
      if (p === 'background-color' && knob && T.parseColor(v) && T.rgbToLch(T.parseColor(v).rgb)[0] > 0.97) { add(p, v, imp); return; }
      add(p, mapValue(v, clipText ? 't' : 'b', info, ctx.base), imp);
      if (clipText) return;
      const z = info.url ? (/cover/.test(get('background-size')) ? 'light' : null) : zoneOf(info);
      if (p === 'background-color') zc = z; else if (z !== 'inherit') zi = z;
      if (z) zimp ||= imp;
    };

    const borders = SIDES.map(get);
    const sameBorder = borders[0] && borders.every((b) => b === borders[0]) && new Set(SIDES.map(prio)).size === 1;
    if (sameBorder) add('border-color', mapValue(borders[0], 'l', {}, ctx.base), prio(SIDES[0]));

    for (let i = 0; i < style.length; i++) {
      const p = style[i];
      if (p.startsWith('--')) {
        const css = convertVar(p, get(p), ctx);
        out += prio(p) ? css.replace(/;/g, ' !important;') : css;
        continue;
      }
      if (p === 'color') {
        const v = get(p), imp = prio(p);
        if (/^revert/i.test(v)) { add('color', v, imp); continue; }
        const m = /^(inherit|unset|currentcolor)$/i.test(v) ? 'inherit' : /^initial$/i.test(v) ? 'CanvasText' : mapValue(v, 't', {}, ctx.base);
        add(PREFIX + 'fg', m, imp);
        add('color', /:visited/.test(selector) && m !== 'inherit' ? m : `var(${PREFIX}fg)`, imp);
        continue;
      }
      if (p === 'color-scheme') { add(p, 'dark', prio(p)); continue; }
      const role = ROLE[p];
      if (!role) continue;
      const v = get(p);
      if (!v) { holes = true; continue; }
      if (role === 'b') bg(p, v, prio(p));
      else if (!(sameBorder && SIDES.includes(p))) {
        const r = p === 'fill' && /rect|background|(^|[-_.])bg\b/i.test(selector) ? 'b' : role;
        add(p, WIDE.test(v) ? v : mapValue(v, r, {}, ctx.base), prio(p));
      }
    }

    if (holes) {
      const lost = (p) => { for (let i = 0; i < style.length; i++) if (style[i] === p) return !get(p); return false; };
      const v = get('background') || (style.length && lost('background-color') && ctx.raw?.(selector, /^background$/));
      if (v && /var\(/.test(v)) {
        const r = backgroundFromShorthand(v, ctx), imp = prio('background');
        if (r.raw) {
          const info = {};
          add('background', mapValue(r.raw, 'b', info, ctx.base), imp);
          zc = zoneOf(info);
          zimp ||= imp;
        } else { bg('background-color', r.color, imp); bg('background-image', r.image, imp); }
      }
      for (const side of SIDES) {
        if (!lost(side) || get('border') || get('border-color') || get(side.slice(0, -6))) continue;
        const s = ctx.raw?.(selector, new RegExp(`^(border(-color)?|${side.slice(0, -6)}(-color)?)$`));
        const color = s && splitTop(s, ' ').filter((t) => !/^([\d.]+\w*|solid|dashed|dotted|double|none|inset|outset)$/.test(t)).pop();
        if (color) add(side, mapValue(color, 'l', {}, ctx.base), prio(side));
      }
      for (const p in SHORT) {
        const s = get(p);
        if (!s || !/var\(/.test(s)) continue;
        const tokens = splitTop(s, ' '), role = SHORT[p];
        if (tokens.length === 1 || p.endsWith('-color')) { add(p, mapValue(s, role, {}, ctx.base), prio(p)); continue; }
        let color = null;
        for (const t of tokens) {
          const ref = /^var\(\s*(--[^,)\s]+)/.exec(t);
          if (ref ? kindOf(ref[1], ctx) !== 'other' : T.parseColor(t) || (/^[\w-]+\(/.test(t) && !/^(calc|min|max|clamp)\(/i.test(t))) color = t;
        }
        if (color) add(`${p}-color`, mapValue(color, role, {}, ctx.base), prio(p));
      }
    }

    const zone = zi || zc;
    if (zone && !/::(selection|-moz-selection|highlight)/.test(selector)) {
      add('color-scheme', zone, zimp);
      // Пересчитать унаследованный цвет текста под новую зону.
      if (zone !== 'inherit' && !/:visited/.test(selector)) add('color', `var(${PREFIX}fg)`, zimp);
    }
    return out;
  }

  const plainKeyframe = (style, ctx) => {
    let out = '', hit = false;
    for (let i = 0; i < style.length; i++) {
      const p = style[i], role = p === 'color' ? 't' : ROLE[p];
      let v = style.getPropertyValue(p);
      if (role && v) { const m = mapValue(v, role, {}, ctx.base); hit ||= m !== v; v = m; }
      if (v) out += `${p}:${v};`;
    }
    return { out, hit };
  };

  function convertRules(rules, ctx) {
    let out = '';
    for (const r of rules) {
      try { out += convertRule(r, ctx); } catch { /* одно битое правило не должно ронять страницу */ }
    }
    return out;
  }
  function convertRule(r, ctx) {
    if (r.type === 1) {
      const body = convertStyle(r.style, ctx, r.selectorText);
      const inner = r.cssRules?.length ? convertRules(r.cssRules, ctx) : '';
      return body || inner ? `${r.selectorText}{${body}${inner}}\n` : '';
    }
    if (r.type === 7) {
      let hit = false, body = '';
      for (const k of r.cssRules) { const c = plainKeyframe(k.style, ctx); hit ||= c.hit; body += `${k.keyText}{${c.out}}`; }
      return hit ? `@keyframes ${CSS.escape(r.name)}{${body}}\n` : '';
    }
    if (r.type === 3) {
      const inner = ctx.importSheet(r.styleSheet, r.href, ctx);
      return inner && wrapImport(inner, r.media?.mediaText, r.layerName, r.supportsText);
    }
    if (r.nameList) { ctx.layer(r.nameList[0]); return ''; }
    if (r.type === 6 || r.type === 5) return '';
    if (r.style && !r.cssRules) return convertStyle(r.style, ctx); // CSSNestedDeclarations
    if (r.cssRules) {
      if (r.media && /^\s*print\s*$/i.test(r.media.mediaText)) return '';
      if (typeof CSSLayerBlockRule !== 'undefined' && r instanceof CSSLayerBlockRule && r.name) ctx.layer(r.name);
      const inner = convertRules(r.cssRules, ctx);
      return inner && `${r.cssText.slice(0, r.cssText.indexOf('{'))}{${inner}}\n`;
    }
    return '';
  }
  // Браузер теряет var() из шортхенда, если часть его перебита в том же правиле.
  // Тогда достаём декларацию из исходного текста CSS.
  const norm = (s) => s.replace(/\s+/g, '').replace(/'/g, '"').replace(/::/g, ':').toLowerCase();
  function rawIndex(text) {
    const map = new Map();
    for (const m of text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
      if (!/(background|border)[\w-]*\s*:[^;]*var\(/.test(m[2])) continue;
      const key = norm(m[1]);
      map.set(key, (map.has(key) ? map.get(key) + ';' : '') + m[2]);
    }
    return (selector, prop) => {
      let hit = null;
      for (const d of splitTop(map.get(norm(selector)) || '', ';')) {
        const at = d.indexOf(':');
        if (at > 0 && prop.test(d.slice(0, at).trim()) && /var\(/.test(d)) hit = d.slice(at + 1).replace(/!important/i, '').trim();
      }
      return hit;
    };
  }
  function wrapImport(css, media, layer, supports) {
    if (media) css = `@media ${media}{${css}}`;
    if (supports) css = `@supports ${/^\s*(\(|not|selector)/.test(supports) ? supports : `(${supports})`}{${css}}`;
    if (layer != null) css = `@layer ${layer}{${css}}`;
    return css + '\n';
  }

  Object.assign(T, { convertRules, convertStyle, wrapImport, rawIndex });
})();
