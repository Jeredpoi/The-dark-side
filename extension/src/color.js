// Цветовая математика. Принцип: перекрашиваем только серое/белое/чёрное,
// насыщенные цвета возвращаем без изменений (той же строкой).
(() => {
  const PREFIX = '--tds-';
  // Что считать «настоящим» цветом. Очень светлые слепят, к ним строже.
  const isVivid = (L, C) => C >= (L > 0.88 ? 0.11 : 0.08);
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const toGam = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

  function rgbToOklab([r, g, b]) {
    r = toLin(r); g = toLin(g); b = toLin(b);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  }
  function oklabToRgb([L, A, B]) {
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ].map((c) => toGam(Math.max(0, c)));
  }
  const rgbToLch = (rgb) => {
    const [L, a, b] = rgbToOklab(rgb);
    return [L, Math.hypot(a, b), Math.atan2(b, a)];
  };
  // Оттенок держим всегда; если цвет не влезает в sRGB — снижаем только насыщенность.
  function lchToRgb([L, C, h]) {
    const at = (c) => oklabToRgb([L, c * Math.cos(h), c * Math.sin(h)]);
    const fits = (rgb) => rgb.every((v) => v <= 1.001);
    const back = (c) => Math.abs(rgbToLch(at(c).map((v) => clamp(v)))[1] - c) < 0.004;
    if (fits(at(C)) && back(C)) return at(C).map((v) => clamp(v));
    let lo = 0, hi = C;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (fits(at(mid)) && back(mid)) lo = mid; else hi = mid;
    }
    return at(lo).map((v) => clamp(v));
  }
  function hslToRgb(h, s, l) {
    const f = (n) => {
      const k = (((n + h / 30) % 12) + 12) % 12;
      return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return [f(0), f(8), f(4)];
  }
  function rgbToHsl([r, g, b]) {
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
    if (!d) return [0, 0, l];
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, d / (1 - Math.abs(2 * l - 1)), l];
  }

  // ---- роли ----
  const lerp = (a, b, t) => a + (b - a) * clamp(t);
  const ROLES = {
    // Фон: белое → почти чёрное, пастель → тёмный вариант того же оттенка.
    b(L, C, a) {
      if (isVivid(L, C)) return null;
      if (L <= 0.5) {
        if (a < 0.3) return C < 0.04 ? [0.95, C] : null; // ховеры rgba(0,0,0,.05)
        // Почти чёрная кнопка слилась бы с нашим фоном — чуть приподнимаем.
        return a === 1 && C < 0.04 && L > 0.12 && L < 0.33 ? [0.33, C] : null;
      }
      if (a < 0.3) return null; // белый блик и так виден на тёмном
      const tint = clamp((C - 0.015) / 0.025);
      const d = 1 - L; // у белого шаг круче: #fff и #f5f5f5 должны различаться
      return [0.21 + (d < 0.15 ? d : 0.15 + (d - 0.15) * 0.3) + 0.05 * tint, C * lerp(1, 1.7, tint)];
    },
    // Текст и иконки: поднимаем яркость ровно до читаемости, оттенок не трогаем.
    t(L, C) {
      const gray = L >= 0.68 ? L : 0.95 - L * 0.4;
      const vivid = L >= 0.63 ? L : 0.63 + Math.max(0, 0.5 - L) * 0.4;
      const out = lerp(gray, vivid, (C - 0.03) / 0.05);
      return Math.abs(out - L) < 0.004 ? null : [out, C];
    },
    // Рамки
    l(L, C, a) {
      if (isVivid(L, C)) return L < 0.5 ? [0.5, C] : null;
      if (L <= 0.5) return [a < 0.5 ? 0.95 : 0.6 - L * 0.2, C];
      return a < 0.5 ? null : [0.3 + (1 - L) * 0.4, C];
    },
    // Тени: тёмные не трогаем, белые/серые «рамки тенью» гасим.
    s(L, C) {
      return isVivid(L, C) || L <= 0.6 ? null : [0.3 + (1 - L) * 0.4, C];
    },
  };

  // ---- разбор ----
  let resolveName = () => null; // имя цвета → #hex, задаёт браузер
  const nameCache = new Map();
  const SYSTEM = /^(canvas|canvastext|linktext|visitedtext|activetext|buttonface|buttontext|buttonborder|field|fieldtext|highlight|highlighttext|selecteditem|selecteditemtext|mark|marktext|graytext|accentcolor|accentcolortext|currentcolor|transparent|inherit|initial|unset|revert|none|auto|window|windowtext|menu|menutext|background|scrollbar|infobackground|infotext|threed.*|activeborder|activecaption|appworkspace|buttonhighlight|buttonshadow|captiontext|inactive.*)$/i;
  function named(word) {
    const w = word.toLowerCase();
    if (!nameCache.has(w)) {
      nameCache.set(w, !/^[a-z]{3,20}$/.test(w) || SYSTEM.test(w) ? null : resolveName(w));
    }
    return nameCache.get(w);
  }
  function parseHex(h) {
    if (h.length < 6) h = [...h].map((c) => c + c).join('');
    const n = [0, 2, 4, 6].map((i) => (h.length > i ? parseInt(h.slice(i, i + 2), 16) / 255 : 1));
    return { rgb: n.slice(0, 3), a: n[3], alpha: h.length > 6 ? String(+n[3].toFixed(3)) : '' };
  }
  const num = (s, pct) => (s === 'none' ? 0 : s.endsWith('%') ? (parseFloat(s) / 100) * pct : parseFloat(s));
  const deg = (s) => {
    const v = parseFloat(s) || 0;
    return /turn$/.test(s) ? v * 360 : /grad$/.test(s) ? v * 0.9 : /rad$/.test(s) ? (v * 180) / Math.PI : v;
  };
  function channels(fn, p) {
    switch (fn) {
      case 'rgb': return p.map((x) => clamp(num(x, 255) / 255));
      case 'hsl': return hslToRgb(deg(p[0]), clamp(num(p[1], 100) / 100), clamp(num(p[2], 100) / 100));
      case 'hwb': {
        const w = num(p[1], 100) / 100, b = num(p[2], 100) / 100;
        if (w + b >= 1) return Array(3).fill(w / (w + b));
        return hslToRgb(deg(p[0]), 1, 0.5).map((c) => c * (1 - w - b) + w);
      }
      case 'oklch': return lchToRgb([num(p[0], 1), num(p[1], 0.4), (deg(p[2]) * Math.PI) / 180]);
      case 'oklab': return oklabToRgb([num(p[0], 1), num(p[1], 0.4), num(p[2], 0.4)]).map((c) => clamp(c));
    }
  }
  const NUM = /^(none|[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?(%|deg|turn|rad|grad)?)$/i;
  function parseFn(name, inner) {
    let fn = name.toLowerCase().replace(/^(rgb|hsl)a$/, '$1');
    let text = inner.trim();
    if (fn === 'color') {
      if (!/^srgb\s/i.test(text)) return null;
      text = text.slice(5);
      fn = 'srgb';
    } else if (!/^(rgb|hsl|hwb|oklch|oklab)$/.test(fn)) return null;
    let alpha = '', parts;
    const slash = splitTop(text, '/');
    if (slash.length === 2) { alpha = slash[1].trim(); text = slash[0]; }
    parts = splitTop(text, text.includes(',') ? ',' : ' ').map((s) => s.trim()).filter(Boolean);
    if (parts.length === 4 && !alpha) alpha = parts.pop();
    if (parts.length !== 3 || !parts.every((p) => NUM.test(p))) return null;
    const rgb = fn === 'srgb' ? parts.map((p) => clamp(num(p, 1))) : channels(fn, parts);
    const a = !alpha || !NUM.test(alpha) ? 1 : num(alpha, 1); // alpha может быть var()
    return { rgb, a, alpha };
  }
  function parseColor(text) {
    text = text.trim();
    if (text[0] === '#') return /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(text) ? parseHex(text.slice(1)) : null;
    const m = /^([a-z]+)\((.*)\)$/is.exec(text);
    if (m) return parseFn(m[1], m[2]);
    const hex = named(text);
    return hex ? parseColor(hex) : null;
  }
  // «0 0% 100%» или «255, 255, 255» в переменных (shadcn, bootstrap)
  function parseTriple(text) {
    const m = /^\s*([\d.]+(?:deg)?)(\s*,\s*|\s+)([\d.]+%?)(\s*,\s*|\s+)([\d.]+%?(?:deg)?)(\s*[,/]\s*[\d.]+%?)?\s*$/.exec(text);
    if (!m) return null;
    const p = [m[1], m[3], m[5]], sep = m[2].includes(',') ? ', ' : ' ', tail = m[6] || '';
    if (p[1].endsWith('%') && p[2].endsWith('%')) return { fn: 'hsl', sep, tail, rgb: channels('hsl', p) };
    if (p.every((x) => /^\d{1,3}$/.test(x) && +x <= 255)) return { fn: 'rgb', sep, tail, rgb: channels('rgb', p) };
    if (/^[01]?\.\d+$/.test(p[0]) && +p[1] <= 0.5) return { fn: 'oklch', sep, tail, rgb: channels('oklch', p) };
    return null;
  }

  function splitTop(s, sep) {
    const out = [];
    let depth = 0, q = '', cur = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '\\') { cur += c + (s[++i] ?? ''); continue; }
      if (q) { if (c === q) q = ''; }
      else if (c === '"' || c === "'") q = c;
      else if (c === '(') depth++;
      else if (c === ')') depth--;
      else if (!depth && (c === sep || (sep === ' ' && /\s/.test(c)))) { if (cur || sep !== ' ') out.push(cur); cur = ''; continue; }
      cur += c;
    }
    if (cur || sep !== ' ') out.push(cur);
    return out;
  }

  // Подставляет известные значения переменных: цвет могут собирать из --h, --s, --l.
  let lookup = () => undefined;
  function flatten(s, depth = 0) {
    if (depth > 6 || !s.includes('var(')) return s;
    let ok = true;
    const out = s.replace(/var\(\s*(--[^,()\s]+)\s*(?:,\s*([^()]*))?\)/g, (all, name, fb) => {
      const v = lookup(name) ?? fb;
      if (v === undefined) ok = false;
      return v ?? all;
    });
    return ok ? flatten(out, depth + 1) : s;
  }
  const calc = (s) => {
    for (let i = 0; i < 4 && /calc\(/.test(s); i++) {
      s = s.replace(/calc\(\s*(-?[\d.]+)(%?)\s*([-+*/])\s*(-?[\d.]+)(%?)\s*\)/g, (_, a, u, op, b, w) =>
        +(op === '+' ? +a + +b : op === '-' ? a - b : op === '*' ? a * b : a / b).toFixed(3) + (u || w));
    }
    return s;
  };
  const resolved = (s) => calc(flatten(s));

  // ---- перекраска ----
  const cache = new Map();
  /** → { rgb|null, zone } ; rgb=null — цвет остаётся как был */
  function shift(col, role) {
    const key = role + col.rgb.map((c) => Math.round(c * 255)).join() + '/' + (col.a < 0.3 ? 0 : col.a < 0.5 ? 1 : 2);
    let r = cache.get(key);
    if (!r) {
      const [L, C, h] = rgbToLch(col.rgb);
      const to = ROLES[role](L, C, col.a);
      r = {
        rgb: to ? lchToRgb([to[0], to[1], h]) : null,
        zone: col.a < 0.35 ? 'inherit' : to && L > 0.5 ? 'dark' : 'light',
        L, C,
      };
      if (cache.size > 5000) cache.clear();
      cache.set(key, r);
    }
    return r;
  }
  const hex = (rgb) => '#' + rgb.map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('');
  const format = (rgb, alpha) => (alpha ? `rgb(${rgb.map((c) => Math.round(c * 255)).join(' ')} / ${alpha})` : hex(rgb));
  function mapColor(text, role) {
    const col = parseColor(text);
    const r = col && col.a !== 0 && shift(col, role);
    return r && r.rgb ? format(r.rgb, col.alpha) : text;
  }
  /** Приглушить яркий цвет для больших площадей: оттенок тот же, света меньше. */
  function dim(text) {
    const col = parseColor(text);
    if (!col) return text;
    const [L, C, h] = rgbToLch(col.rgb);
    return L <= 0.72 ? text : format(lchToRgb([0.42, C * 0.8, h]), col.alpha);
  }
  function mapTriple(t, role) {
    const r = shift({ rgb: t.rgb, a: 1 }, role);
    if (!r.rgb) return null;
    const f = (x, n = 1) => +x.toFixed(n);
    if (t.fn === 'rgb') return r.rgb.map((c) => Math.round(c * 255)).join(t.sep) + t.tail;
    if (t.fn === 'hsl') { const [h, s, l] = rgbToHsl(r.rgb); return [f(h), f(s * 100) + '%', f(l * 100) + '%'].join(t.sep) + t.tail; }
    const [L, C, h] = rgbToLch(r.rgb);
    return [f(L, 4), f(C, 4), f((h * 180) / Math.PI)].join(t.sep) + t.tail;
  }

  /**
   * Переписывает все цвета внутри CSS-значения.
   * Для текста/рамок/теней цвет превращается в light-dark(исходный, новый):
   * внутри сохранённого цветного фона стоит color-scheme: light → берётся исходный.
   * info собирает: colors (зоны), vars (имена), urls.
   */
  function mapValue(s, role, info = {}, base) {
    info.zones ||= []; info.vars ||= [];
    const emit = (text, col) => {
      if (col.a === 0) { info.zones.push('inherit'); return text; }
      const r = shift(col, role);
      info.zones.push(r.zone);
      if (!r.rgb) return text;
      const out = format(r.rgb, col.alpha);
      return role === 'b' ? out : `light-dark(${text}, ${out})`;
    };
    let out = '', i = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === '"' || c === "'") {
        let j = i + 1;
        while (j < s.length && s[j] !== c) j += s[j] === '\\' ? 2 : 1;
        out += s.slice(i, j + 1); i = j + 1; continue;
      }
      const m = /^(#[\da-f]+|[-\w.%\\]+)/i.exec(s.slice(i, i + 200));
      if (!m) { out += c; i++; continue; }
      const word = m[0];
      i += word.length;
      if (s[i] !== '(') {
        const col = word[0] === '#' || /^[a-z]/i.test(word) ? parseColor(word) : null;
        if (/^transparent$/i.test(word)) info.zones.push('inherit');
        out += col ? emit(word, col) : word;
        continue;
      }
      let depth = 0, j = i, q = '';
      for (; j < s.length; j++) {
        const ch = s[j];
        if (ch === '\\') j++;
        else if (q) { if (ch === q) q = ''; }
        else if (ch === '"' || ch === "'") q = ch;
        else if (ch === '(') depth++;
        else if (ch === ')' && !--depth) break;
      }
      const inner = s.slice(i + 1, j), whole = word + s.slice(i, j + 1), fn = word.toLowerCase();
      i = j + 1;
      if (fn === 'url') { info.url = true; out += absUrl(inner, base, role); continue; }
      if (fn === 'light-dark') { info.zones.push('dark'); out += whole; continue; }
      if (fn === 'var') {
        const parts = splitTop(inner, ','), name = parts.shift().trim();
        info.vars.push(name);
        const raw = parts.join(','), tri = parts.length && parseTriple(raw), sub = {};
        const fb = !parts.length ? '' : ',' + (tri ? mapTriple(tri, role) ?? raw : mapValue(raw, role, sub, base));
        // Зона запасного значения: переменная может быть вообще не объявлена.
        (info.spare ||= {})[name] = tri ? { zones: [shift({ rgb: tri.rgb, a: 1 }, 'b').zone], vars: [] } : sub;
        out += name.startsWith(PREFIX) ? whole : `var(${PREFIX}${role}${name}, var(${name}${fb}))`;
        continue;
      }
      let col = parseFn(fn, inner);
      if (!col && inner.includes('var(') && /^(rgb|hsl|hwb|oklch|oklab)/.test(fn) && splitTop(inner, inner.includes(',') ? ',' : ' ').length >= 3) col = parseFn(fn, resolved(inner));
      if (col) { out += emit(whole, col); continue; }
      // Полупрозрачная заливка зону не меняет: под ней виден родительский фон.
      const faint = /^(rgb|hsl|hwb|ok|lab|lch)/.test(fn) ? parseFloat((/[,/]\s*([\d.]+%?)\s*$/.exec(inner)?.[1] || '1').replace(/^([\d.]+)%$/, (_, n) => n / 100)) < 0.35
        : fn === 'color-mix' && /transparent/i.test(inner) && parseFloat(/([\d.]+)%/.exec(inner)?.[1] ?? 50) < 35;
      const mapped = `${word}(${mapValue(inner, role, faint ? {} : info, base)})`;
      if (faint) info.zones.push('inherit');
      const channelVars = /^(rgba?|hsla?|hwb|oklch|oklab|lab|lch)$/.test(fn) && !/^\s*from\s/i.test(inner);
      out += channelVars && role !== 'b' && mapped !== whole ? `light-dark(${whole}, ${mapped})` : mapped;
    }
    return out;
  }

  function absUrl(inner, base, role) {
    let u = inner.trim().replace(/^(['"])(.*)\1$/s, '$2');
    if (/^data:image\/svg\+xml/i.test(u)) u = relightSvg(u, role);
    else if (base && !/^(data:|blob:|#|[a-z-]+:)/i.test(u)) { try { u = new URL(u, base).href; } catch { /* оставляем как есть */ } }
    return `url("${u.replace(/(?<!\\)"/g, '\\"').replace(/\n/g, '\\a ')}")`;
  }
  // Тёмная одноцветная иконка в data:svg → светлая. Цветные не трогаем.
  function relightSvg(u) {
    if (/;base64/i.test(u)) return u;
    try {
      const at = u.indexOf(',') + 1;
      const svg = decodeURIComponent(u.slice(at).replace(/\\(["'])/g, '$1'));
      const re = /((?:fill|stroke)\s*[=:]\s*["']?\s*)(#[\da-f]{3,8}|rgba?\([^)]*\)|[a-z]+)/gi;
      let ok = true, hit = false;
      const res = svg.replace(re, (all, pre, val) => {
        const col = /^(none|currentcolor)$/i.test(val) ? null : parseColor(val);
        if (!col) return all;
        const { L, C } = shift(col, 't');
        if (C >= 0.05 || L > 0.6) { ok = false; return all; }
        hit = true;
        return pre + mapColor(val, 't');
      });
      return ok && hit ? u.slice(0, at) + encodeURIComponent(res) : u;
    } catch { return u; }
  }

  const api = {
    PREFIX, isVivid, parseColor, parseTriple, mapColor, dim, mapTriple, mapValue, splitTop, shift, rgbToLch,
    resolved, setLookup(f) { lookup = f; },
    setNameResolver(f) { resolveName = f; nameCache.clear(); },
  };
  globalThis.__tds = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
