const api = globalThis.browser ?? globalThis.chrome;

const isLocal = (h) => /^(localhost|.*\.(local|localhost|internal|lan|home|arpa)|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|0\..*|\[.*\])$/i.test(h) || !h.includes('.');

// Страница может попросить любой URL, поэтому: без куки, только нужный тип, без локальной сети.
async function grab(url, sender, type) {
  const u = new URL(url), from = new URL(sender.url || 'about:blank');
  if (!/^https?:$/.test(u.protocol)) return null;
  if (isLocal(u.hostname) && u.hostname !== from.hostname) return null;
  const res = await fetch(u.href, { credentials: 'omit', cache: 'force-cache', signal: AbortSignal.timeout(15000) });
  if (!res.ok || !type.test(res.headers.get('content-type') || '')) return null;
  if (isLocal(new URL(res.url).hostname) && new URL(res.url).hostname !== from.hostname) return null;
  return res;
}
async function fetchCss(url, sender) {
  try {
    const text = await (await grab(url, sender, /^text\/css/i)).text();
    return text.length < 8e6 ? text : null;
  } catch { return null; }
}

// Тёмный одноцветный логотип на прозрачном фоне? Отвечаем странице только да/нет.
async function isDarkLogo(url, sender) {
  try {
    const blob = await (await grab(url, sender, /^image\/(png|svg|webp|gif)/i)).blob();
    if (blob.size > 400000) return false;
    let img;
    if (globalThis.document) { // Firefox: есть DOM, умеем и SVG
      img = new Image();
      img.src = URL.createObjectURL(blob);
      await img.decode();
      URL.revokeObjectURL(img.src);
    } else img = await createImageBitmap(blob);
    const ctx = new OffscreenCanvas(32, 32).getContext('2d');
    ctx.drawImage(img, 0, 0, 32, 32);
    const d = ctx.getImageData(0, 0, 32, 32).data;
    let solid = 0, dark = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 60) continue;
      solid++;
      const max = Math.max(d[i], d[i + 1], d[i + 2]), min = Math.min(d[i], d[i + 1], d[i + 2]);
      if (max < 110 && max - min < 40) dark++;
    }
    return solid > 8 && solid < 820 && dark / solid > 0.9;
  } catch { return false; }
}

api.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'css') { fetchCss(msg.url, sender).then(reply); return true; }
  if (msg.type === 'img') { isDarkLogo(msg.url, sender).then(reply); return true; }
  if (msg.type === 'topHost') {
    try { reply(new URL(sender.tab.url).hostname); } catch { reply(null); }
  }
});

api.commands?.onCommand.addListener(async (cmd) => {
  if (cmd !== 'toggle') return;
  const { on } = await api.storage.local.get({ on: true });
  await api.storage.local.set({ on: !on });
});

async function badge() {
  const { on } = await api.storage.local.get({ on: true });
  await api.action.setBadgeText({ text: on ? '' : 'off' });
  await api.action.setBadgeBackgroundColor({ color: '#5a5a5a' });
}
api.storage.onChanged.addListener(badge);
badge();
