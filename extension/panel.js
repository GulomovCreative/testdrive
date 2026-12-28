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

let calls = 0, applied = 0, shown, current; // shown: origin and start time of the run in the panel; current: what /run said about it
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
  current = run;
  frame.title = tab.title;
  frame.src = origin + '/';
  return true;
}

// A run's tabs live in a tab group of their own, named after the run: links change the page there instead of opening a tab each,
// and Finish closes the group with everything in it. Of the tabs outside it only the run's own is moved or closed (toApp).
const labelOf = (r) => [r.project, r.title || r.name].filter(Boolean).join(' · ');
const isWeb = (url) => /^https?:\/\//i.test(url); // whatever answers on a run's port must not send a tab to file: or chrome:
const stored = (name) => JSON.parse(localStorage.getItem(name) || '[]');
const remember = (name, item) => localStorage.setItem(name, JSON.stringify([...stored(name), item].slice(-50)));
// The run's groups are known by their ids, since two runs may have one title and a person may rename a group.
// `id` stays the same when the run is resumed.
const runNow = () => ({ id: shown.split(' ')[0] + ' ' + current.name, title: labelOf(current) });
const tabsOf = async (run, where) => (await Promise.all(stored('groups').filter(([id]) => id === run.id)
  .map(([, groupId]) => chrome.tabs.query({ ...where, groupId })))).flat();
const here = async () => ({ windowId: (await chrome.windows.getCurrent()).id });
let turn = Promise.resolve();
const inTurn = (fn) => (turn = turn.then(fn).catch(console.error)); // two quick clicks must not make two groups
async function startGroup(run, tab, { windowId }) {
  const groupId = await chrome.tabs.group({ tabIds: [tab.id], createProperties: { windowId } });
  remember('groups', [run.id, groupId]);
  await chrome.tabGroups?.update(groupId, { title: run.title }); // absent until an unpacked extension is reloaded after an update: no name then
}
const openLink = (url, run = runNow()) => inTurn(async () => {
  if (!isWeb(url)) return;
  const where = await here(), tabs = await tabsOf(run, where);
  const known = tabs.find((t) => t.active) || tabs[0];
  if (known) await chrome.tabs.update(known.id, { url, active: true });
  else await startGroup(run, await chrome.tabs.create({ ...where, url }), where);
});
const closeGroup = (run) => inTurn(async () => {
  const tabs = await tabsOf(run);
  for (const windowId of new Set(tabs.map((t) => t.windowId))) { // the last tab would take the window along
    if ((await chrome.tabs.query({ windowId })).length === tabs.filter((t) => t.windowId === windowId).length) await chrome.tabs.create({ windowId });
  }
  chrome.tabs.remove(tabs.map((t) => t.id)).catch(console.error); // not awaited: Cancel in "Leave site?" never settles it
});
// The run's own tab only repeats what the panel shows: it goes to the app, at the first step's address, and starts the group.
// If the group is there already (the run was resumed), its page stays as it is and the run's tab closes.
// Once per run, so a run page opened on purpose later stays.
async function toApp(tab) {
  const key = shown, run = runNow(), [origin] = key.split(' ');
  const sent = () => stored('sentRuns').includes(key);
  if (new URL(tab.url).origin !== origin || sent()) return;
  const where = await here();
  if (tab.windowId !== where.windowId) return; // the panel is in another window
  let steps;
  try {
    steps = await (await fetch(origin + '/steps.json', { cache: 'no-store' })).json();
  } catch {
    return;
  }
  const url = [...steps.scenarios.flatMap((s) => s.steps), ...(steps.prepared || [])].map((x) => x.url).find(isWeb);
  if (!url || sent()) return;
  remember('sentRuns', key);
  await inTurn(async () => {
    const tabs = (await tabsOf(run, where)).filter((t) => t.id !== tab.id);
    if (!tabs.length) return startGroup(run, await chrome.tabs.update(tab.id, { url, active: true }), where);
    await chrome.tabs.update((tabs.find((t) => t.active) || tabs[0]).id, { active: true });
    await chrome.tabs.remove(tab.id);
  });
}
addEventListener('message', (e) => {
  // The origin too: a late message of the run shown before must not act on this one.
  if (e.source !== frame.contentWindow || e.origin !== shown?.split(' ')[0]) return;
  if (e.data?.testdriveDone) closeGroup(runNow());
  else openLink(e.data?.testdriveOpen);
});

// No tab is needed: every run's server listens on one of these ports (preferredPort and TRIES in server.js),
// so the panel looks for runs there.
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
// The live runs, when there is a choice. A finished run stays in the list while it is in the panel.
const select = document.getElementById('runs');
select.ariaLabel = ru ? 'Прогон' : 'Run';
let runs = [], listed = '';
const keyOf = (r) => r.origin + ' ' + r.started;
function list() {
  const all = !shown || runs.some((r) => keyOf(r) === shown) ? runs : [{ ...current, origin: shown.split(' ')[0] }, ...runs];
  const options = all.map((r) => [keyOf(r), labelOf(r)]);
  select.hidden = all.length < 2;
  if (JSON.stringify(options) !== listed) { // an unchanged list may be open right now
    listed = JSON.stringify(options);
    select.replaceChildren(...options.map(([value, textContent]) => Object.assign(document.createElement('option'), { value, textContent })));
  }
  if (select.value !== (shown || '')) select.value = shown || '';
}
const showRun = (key) => show({ url: key.split(' ')[0] + '/', title: 'testdrive' });
select.onchange = async () => {
  const [origin] = select.value.split(' ');
  await showRun(select.value);
  list();
  const tab = (await chrome.tabs.query(await here())).find((t) => t.url === origin + '/' && /testdrive$/.test(t.title || ''));
  if (tab && shown?.split(' ')[0] === origin) await toApp(tab);
};

// `all`: look for other runs also while the one in the panel is live.
let scanning = false;
async function scan(all) {
  if (scanning) return;
  scanning = true;
  try {
    const live = shown && (await running(shown.split(' ')[0]));
    if (live && !all) return;
    const found = await Promise.all(Array.from({ length: PORTS }, async (_, i) => {
      const origin = 'http://127.0.0.1:' + (FIRST_PORT + i);
      const run = await running(origin);
      return run && { ...run, origin, started: run.started || 0 }; // no `started`: an older server, after the newer ones
    }));
    runs = found.filter(Boolean).sort((a, b) => b.started - a.started);
    // The panel moves on by itself only to a later run of the same project: another session's run is for the person to pick.
    const next = !live && runs.find((r) => !current || (r.project === current.project && r.started > current.started));
    if (next) await showRun(next.origin);
    list();
    if (shown) localStorage.setItem('shown', shown); // the panel opened again comes back to this run
  } finally {
    scanning = false;
  }
}

// A run's tab loaded: it comes into the panel, unless a live run is there; then it only joins the list.
async function loaded(tab) {
  if (!tab.url || !/testdrive$/.test(tab.title || '')) return;
  const origin = shown?.split(' ')[0];
  if (shown && new URL(tab.url).origin !== origin && (await running(origin))) return scan(true);
  if (!(await show(tab))) return;
  list();
  await toApp(tab);
}

chrome.tabs.query({ url: ['http://127.0.0.1/*', 'http://localhost/*'] }).then(async (tabs) => {
  // The tab in front, then the run that was here last, then the newest tab.
  tabs.sort((a, b) => b.active - a.active || b.id - a.id);
  const front = tabs.filter((t) => t.active), last = localStorage.getItem('shown');
  for (const tab of front) {
    if (applied) break; // a tab that loaded meanwhile got there first
    if (!(await show(tab, 0))) continue;
    await toApp(tab);
    break;
  }
  if (!shown && last && (await running(last.split(' ')[0]))?.started === Number(last.split(' ')[1])) await showRun(last);
  for (const tab of tabs) if (shown || applied || (await show(tab, 0))) break;
  await scan(true);
  let tick = 0;
  setInterval(() => scan(++tick % 5 === 0), 3000); // with a live run in the panel the other ports are asked every 15 seconds
});
chrome.tabs.onUpdated.addListener((id, info, tab) => { if (info.status === 'complete') loaded(tab); });
