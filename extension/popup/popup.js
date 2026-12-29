const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
const DEFAULTS = { on: true, cells: false, sites: {}, canvas: {} };
const NATIVE = { permissions: ['browserSettings'] };
let host = '', tab;

const load = () => api.storage.local.get(DEFAULTS);

async function status() {
  const st = tab && (await api.tabs.sendMessage(tab.id, { type: 'getState' }, { frameId: 0 }).catch(() => null));
  $('status').textContent = !st ? 'Обнови вкладку, чтобы расширение подключилось'
    : st.active ? ['Тёмная тема работает', st.glare && `засветов убрано: ${st.glare}`, st.big && `больших ярких блоков приглушено: ${st.big}`, st.text && `текста исправлено: ${st.text}`].filter(Boolean).join(', ')
    : st.siteDark ? 'У сайта своя тёмная тема, не вмешиваемся' : 'Сайт в оригинальном виде';
}
async function render() {
  const s = await load();
  $('on').checked = s.on;
  $('cells').checked = s.cells;
  $('canvas').checked = !!s.canvas[host];
  document.querySelector(`[name=site][value=${s.sites[host] || 'auto'}]`).checked = true;
  $('siteBox').classList.toggle('off', !s.on);
}
async function setFor(key, value) {
  const map = (await load())[key];
  if (value) map[host] = value; else delete map[host];
  await api.storage.local.set({ [key]: map });
}
const refresh = () => setTimeout(status, 150);

$('on').onchange = async (e) => { await api.storage.local.set({ on: e.target.checked }); render(); refresh(); };
$('cells').onchange = async (e) => { await api.storage.local.set({ cells: e.target.checked }); if (tab) api.tabs.reload(tab.id); };
$('canvas').onchange = async (e) => { await setFor('canvas', e.target.checked); if (tab) api.tabs.reload(tab.id); };
for (const r of document.querySelectorAll('[name=site]')) {
  r.onchange = async () => { await setFor('sites', r.value === 'auto' ? null : r.value); refresh(); };
}
$('native').onchange = async (e) => {
  const on = e.target.checked;
  if (!(await api.permissions.request(NATIVE))) { e.target.checked = !on; return; } // запрос строго по клику
  const pref = api.browserSettings?.overrideContentColorScheme;
  if (on) await pref?.set({ value: 'dark' }); else await pref?.clear({});
  refresh();
};

(async () => {
  [tab] = await api.tabs.query({ active: true, currentWindow: true });
  try { const u = new URL(tab.url); if (/^(https?|file):$/.test(u.protocol)) host = u.hostname; } catch { /* служебная вкладка */ }
  $('host').textContent = host || 'На этой странице расширения не работают';
  for (const el of document.querySelectorAll('[name=site], #canvas')) el.disabled = !host;
  $('cellsRow').hidden = host !== 'docs.google.com';
  $('canvasRow').hidden = host === 'docs.google.com';
  await render();
  if (host) status();
  if (api.runtime.getBrowserInfo) {
    $('nativeRow').hidden = false;
    if (await api.permissions.contains(NATIVE)) {
      $('native').checked = (await api.browserSettings.overrideContentColorScheme.get({})).value === 'dark';
    }
  }
})();
