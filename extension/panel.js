'use strict';
const frame = document.getElementById('frame');
const hint = document.getElementById('hint');
const ru = (navigator.language || '').toLowerCase().startsWith('ru');
document.documentElement.lang = ru ? 'ru' : 'en';

// `code` in backticks
function say(title, text) {
  document.getElementById('hint-title').textContent = title;
  document.getElementById('hint-text').replaceChildren(...text.split('`').map((part, i) =>
    i % 2 ? Object.assign(document.createElement('code'), { textContent: part }) : part));
}
if (ru) say('Прогона пока нет', 'Запустите `/testdrive` в сессии. Когда прогон будет готов, чеклист появится здесь сам.');
else say('No run yet', 'Start `/testdrive` in your session. Once the run is ready, the checklist shows up here by itself.');

let calls = 0, applied = 0, shown;
const back = document.getElementById('back');
back.textContent = ru ? 'Вернуться к прогону' : 'Back to the run';
back.onclick = () => { frame.hidden = false; hint.hidden = true; };

// Shows the run a tab belongs to. The app under test lives on localhost too, so the title filters
// first (no stray requests to the app) and /run confirms it is a testdrive server.
// `mine` orders the calls: a tab that loaded later wins. The startup scan passes 0 and so loses to any tab load.
async function show(tab, mine = ++calls) {
  if (!tab.url || !/testdrive$/.test(tab.title || '')) return false;
  const { origin } = new URL(tab.url);
  let run, csp;
  try {
    const r = await fetch(origin + '/run', { cache: 'no-store' });
    run = r.ok && (await r.json());
    if (typeof run?.name !== 'string') return false;
    csp = (await fetch(origin + '/', { cache: 'no-store' })).headers.get('content-security-policy') || '';
  } catch {
    return false;
  }
  if (mine < applied) return false; // a tab that loaded after this one is already in the panel
  applied = mine;
  // Servers from before the side panel refuse to be framed: say so instead of showing the browser's blank refusal.
  if (!/frame-ancestors[^;]*chrome-extension:/.test(csp)) {
    // Also over a run already in the panel: leaving it there would look like the new run was never noticed.
    // That run stays loaded behind the hint (an upload goes on); the button or its tab loading again brings it back.
    if (ru) say('Нужна новая версия', 'Этот прогон запущен старой версией testdrive. Обновите плагин и запустите `/testdrive resume`.');
    else say('Update needed', 'This run was started by an older testdrive. Update the plugin and run `/testdrive resume`.');
    back.hidden = !shown;
    frame.hidden = true;
    hint.hidden = false;
    return false;
  }
  // The same server again (its tab was reloaded): leave the panel alone, a reload would cut an upload or a comment
  // being typed. A resumed run is a new server on the same address and does need the reload.
  const key = origin + ' ' + run.started;
  frame.hidden = false;
  hint.hidden = true;
  if (key === shown) return true;
  shown = key;
  frame.title = tab.title;
  frame.src = origin + '/';
  return true;
}

// No tab is needed: every run's server listens on one of these ports (preferredPort and TRIES in server.js),
// so the panel looks for it there, at once and then every few seconds while it has no live run to show.
const FIRST_PORT = 4747, PORTS = 120;
async function running(origin) {
  try {
    const r = await fetch(origin + '/run', { cache: 'no-store', signal: AbortSignal.timeout(1500) });
    const run = r.ok && (await r.json());
    return typeof run?.name === 'string' ? run : null;
  } catch {
    return null;
  }
}
let scanning = false;
async function scan() {
  if (scanning) return;
  scanning = true;
  try {
    // The run in the panel is still up (also behind the hint): nothing to look for, and other apps on these ports are left alone.
    if (shown && (await running(shown.split(' ')[0]))) return;
    const found = await Promise.all(Array.from({ length: PORTS }, async (_, i) => {
      const origin = 'http://127.0.0.1:' + (FIRST_PORT + i);
      const run = await running(origin);
      return run && { origin, started: run.started || 0 }; // no `started`: an older server, after the newer ones
    }));
    const newest = found.filter(Boolean).sort((a, b) => b.started - a.started)[0];
    if (newest) await show({ url: newest.origin + '/', title: 'testdrive' });
  } finally {
    scanning = false;
  }
}

chrome.tabs.query({ url: ['http://127.0.0.1/*', 'http://localhost/*'] }).then(async (tabs) => {
  tabs.sort((a, b) => b.active - a.active || b.id - a.id); // the tab in front, then the newest
  for (const tab of tabs) if (applied || (await show(tab, 0))) break; // applied: a tab that loaded meanwhile got there first
  await scan();
  setInterval(scan, 3000);
});
// A run's tab loading (a new run, a recheck, a resume) brings that run into the panel at once.
chrome.tabs.onUpdated.addListener((id, info, tab) => { if (info.status === 'complete') show(tab); });
