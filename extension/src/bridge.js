// Мост между страницей и расширением: настройки и CSS с чужих доменов.
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const DEFAULTS = { on: true, cells: false, seen: {}, sites: {}, canvas: {} };
  const TOP = window === window.top;
  let host = null, state = null, ready = false;

  const send = (msg) => document.dispatchEvent(new CustomEvent('tds:ext', { detail: JSON.stringify(msg) }));
  const topHost = async () => {
    try { return window.top.location.hostname; } catch { return (await api.runtime.sendMessage({ type: 'topHost' })) || location.hostname; }
  };
  async function push() {
    host ??= await topHost();
    const s = { ...DEFAULTS, ...(await api.storage.local.get(DEFAULTS)) };
    send({ type: 'cfg', cfg: { on: s.on, cells: s.cells, site: s.sites[host], canvas: !!s.canvas[host], dark: !!s.seen[host] } });
    ready = true;
  }
  // Запоминаем вывод «у сайта своя тёмная тема», чтобы не мигать при следующем заходе.
  async function remember(dark) {
    if (!TOP || !host || api.extension?.inIncognitoContext) return;
    const { seen } = await api.storage.local.get({ seen: {} });
    if (!!seen[host] === dark) return;
    if (dark) seen[host] = 1; else delete seen[host];
    for (const old of Object.keys(seen).slice(0, -300)) delete seen[old];
    await api.storage.local.set({ seen });
  }
  document.addEventListener('tds:page', async (e) => {
    let msg;
    try { msg = JSON.parse(e.detail); } catch { return; }
    if (msg.type === 'hello' && ready) push();
    if (msg.type === 'state') {
      state = { active: !!msg.active, siteDark: !!msg.siteDark, glare: +msg.glare || 0, text: +msg.text || 0, big: +msg.big || 0 };
      if (ready && document.readyState === 'complete' && (state.active || state.siteDark)) remember(state.siteDark);
    }
    if (msg.type === 'img' && typeof msg.url === 'string') {
      const dark = await api.runtime.sendMessage({ type: 'img', url: msg.url }).catch(() => false);
      send({ type: 'img', url: msg.url, dark });
    }
    if (msg.type === 'css' && typeof msg.url === 'string') {
      const text = await api.runtime.sendMessage({ type: 'css', url: msg.url }).catch(() => null);
      send({ type: 'css', url: msg.url, text });
    }
  });
  api.storage.onChanged.addListener((ch) => { if (Object.keys(ch).some((k) => k !== 'seen')) push(); });
  if (TOP) api.runtime.onMessage.addListener((m, _s, reply) => { if (m.type === 'getState') reply(state); });
  push();
})();
