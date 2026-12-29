// Мост между страницей и расширением: настройки и CSS с чужих доменов.
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const DEFAULTS = { on: true, cells: false, sites: {}, canvas: {} };
  const TOP = window === window.top;
  let host = null, state = null, ready = false;

  const send = (msg) => document.dispatchEvent(new CustomEvent('tds:ext', { detail: JSON.stringify(msg) }));
  const topHost = async () => {
    try { return window.top.location.hostname; } catch { return (await api.runtime.sendMessage({ type: 'topHost' })) || location.hostname; }
  };
  async function push() {
    host ??= await topHost();
    const s = { ...DEFAULTS, ...(await api.storage.local.get(DEFAULTS)) };
    send({ type: 'cfg', cfg: { on: s.on, cells: s.cells, site: s.sites[host], canvas: !!s.canvas[host] } });
    ready = true;
  }
  document.addEventListener('tds:page', async (e) => {
    let msg;
    try { msg = JSON.parse(e.detail); } catch { return; }
    if (msg.type === 'hello' && ready) push();
    if (msg.type === 'state') state = { active: !!msg.active, siteDark: !!msg.siteDark };
    if (msg.type === 'img' && typeof msg.url === 'string') {
      const dark = await api.runtime.sendMessage({ type: 'img', url: msg.url }).catch(() => false);
      send({ type: 'img', url: msg.url, dark });
    }
    if (msg.type === 'css' && typeof msg.url === 'string') {
      const text = await api.runtime.sendMessage({ type: 'css', url: msg.url }).catch(() => null);
      send({ type: 'css', url: msg.url, text });
    }
  });
  api.storage.onChanged.addListener(push);
  if (TOP) api.runtime.onMessage.addListener((m, _s, reply) => { if (m.type === 'getState') reply(state); });
  push();
})();
