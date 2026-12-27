const api = globalThis.browser ?? globalThis.chrome;

const isLocal = (h) => /^(localhost|.*\.(local|localhost|internal|lan|home|arpa)|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|0\..*|\[.*\])$/i.test(h) || !h.includes('.');

// Страница может попросить любой URL, поэтому: без куки, только text/css, без локальной сети.
async function fetchCss(url, sender) {
  try {
    const u = new URL(url), from = new URL(sender.url || 'about:blank');
    if (!/^https?:$/.test(u.protocol)) return null;
    if (isLocal(u.hostname) && u.hostname !== from.hostname) return null;
    const res = await fetch(u.href, { credentials: 'omit', cache: 'force-cache', signal: AbortSignal.timeout(15000) });
    if (!res.ok || !/^text\/css/i.test(res.headers.get('content-type') || '')) return null;
    if (isLocal(new URL(res.url).hostname) && new URL(res.url).hostname !== from.hostname) return null;
    const text = await res.text();
    return text.length < 8e6 ? text : null;
  } catch { return null; }
}

api.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'css') { fetchCss(msg.url, sender).then(reply); return true; }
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
