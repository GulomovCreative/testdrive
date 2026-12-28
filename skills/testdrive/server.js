#!/usr/bin/env node
// Serves a testdrive run: page.html, steps.json, results.json, media/ and prepared files/. Exits on finish;
// --check only validates steps.json and prints warnings about steps that are likely wrong or missing.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { pipeline } = require('node:stream/promises');

const SAFE_NAME = /^[\w-][\w.-]*$/; // no slashes, no leading dot: blocks traversal and hidden files
const fail = (msg) => {
  console.error('testdrive: ' + msg);
  process.exit(1);
};

if (!process.argv[2]) fail('usage: node server.js <run dir> [--no-open | --check]');
const runDir = path.resolve(process.argv[2]);
const runName = path.basename(runDir);
const project = path.basename(path.dirname(runDir)) === '.testdrive' ? path.basename(path.resolve(runDir, '../..')) : '';
const noOpen = process.argv.includes('--no-open');

let steps;
try {
  steps = JSON.parse(fs.readFileSync(path.join(runDir, 'steps.json'), 'utf8'));
} catch (e) {
  fail('cannot read steps.json: ' + e.message);
}
// steps.json is generated: reject what the page would render wrong, so it gets rewritten.
function invalid(data) {
  if (!data || typeof data !== 'object') return 'steps.json must be an object';
  if (!Array.isArray(data.scenarios) || !data.scenarios.length) return 'steps.json has no scenarios';
  const seen = new Set();
  const isHttp = (u) => u === undefined || /^https?:\/\//i.test(u); // a javascript: or file: link must never reach the page
  for (const [i, sc] of data.scenarios.entries()) {
    if (!sc || !Array.isArray(sc.steps) || !sc.steps.length) return `scenario ${i + 1} has no steps`;
    for (const st of sc.steps) {
      if (!st || typeof st.id !== 'string' || !/^[A-Za-z0-9-]+$/.test(st.id)) return `bad step id ${JSON.stringify(st?.id)}: use letters, digits and -`;
      if (seen.has(st.id)) return `duplicate step id ${st.id}`;
      seen.add(st.id);
      if (typeof st.do !== 'string' || typeof st.expect !== 'string') return `step ${st.id} needs "do" and "expect" text`;
      if (!isHttp(st.url)) return `step ${st.id} url must start with http:// or https://`;
      const l = st.login;
      // Unknown keys too: with a misspelled one the step would show no password.
      if (l !== undefined && (!l?.user || Object.entries(l).some(([k, v]) => !['as', 'user', 'password', 'signOut'].includes(k) || typeof v !== 'string' || !v))) return `step ${st.id} login needs "user" and may have "as", "password", "signOut", all non-empty text`;
      const bad = st.previous === undefined ? null : invalidPrevious(st.previous);
      if (bad) return `step ${st.id} previous: ${bad}`;
    }
  }
  if (data.prepared === undefined) return;
  if (!Array.isArray(data.prepared)) return 'prepared must be an array';
  for (const item of data.prepared) {
    if (!item || typeof item.label !== 'string') return 'every prepared item needs a label';
    if (!isHttp(item.url)) return `prepared "${item.label}": url must start with http:// or https://`;
    if (item.file === undefined) continue;
    const bad = invalidFile(item.file);
    if (bad) return `prepared ${bad}`;
  }
}
const invalidFile = (name) => typeof name !== 'string' || !SAFE_NAME.test(name) ? `file ${JSON.stringify(name)} must be a plain name inside files/`
  : !fs.existsSync(path.join(runDir, 'files', name)) ? `file ${name} is missing from files/` : null;
// What a recheck run carries over from the run it repeats.
function invalidPrevious(p) {
  if (!p || typeof p !== 'object') return 'must be an object';
  if (!['pass', 'issue', 'fail', 'skip'].includes(p.status)) return `bad status ${JSON.stringify(p.status)}`;
  if (p.comment !== undefined && typeof p.comment !== 'string') return 'comment must be text';
  if (p.media === undefined) return null;
  if (!Array.isArray(p.media)) return 'media must be an array of names inside files/';
  for (const name of p.media) { const bad = invalidFile(name); if (bad) return bad; }
  return null;
}
const problem = invalid(steps);
if (problem) fail(problem);
if (process.argv.includes('--check')) {
  // Lets whoever wrote steps.json verify it before a server starts.
  const count = steps.scenarios.reduce((n, sc) => n + sc.steps.length, 0);
  console.log(`testdrive: ok, ${steps.scenarios.length} scenarios, ${count} steps`);
  if (count > 25) console.log(`testdrive: warning: ${count} steps; a person tires after about 25, so merge or cut the least useful`);
  // A rough count of the things an expect asks the person to look at: clauses split by `;`, sentence ends and commas,
  // ignoring text in backticks, quotes and brackets and commas inside numbers. A `- ` list counts as one thing,
  // together with the line ending in `:` that introduces it. Five or more almost always means more than three.
  const things = (text) => {
    let n = 0; let list = false; let intro = false;
    for (const line of String(text).split('\n')) {
      if (/^\s*- /.test(line)) { if (!list && !intro) n++; list = true; intro = false; continue; }
      list = false;
      const bare = line.replace(/`[^`]*`/g, 'X').replace(/«[^»]*»/g, 'X').replace(/\([^)]*\)/g, '').replace(/(\d),(\d)/g, '$1$2');
      n += bare.split(/;|[.!?](?=\s)|,/).filter((p) => p.trim()).length;
      intro = /:\s*$/.test(line);
    }
    return n;
  };
  for (const sc of steps.scenarios) for (const st of sc.steps) {
    const n = things(st.expect);
    if (n >= 5) console.log(`testdrive: warning: step ${st.id}: expect looks like ${n} things to check; keep at most three (split the step or drop the least useful)`);
  }
  // inventory.md lines that point to steps: a quoted page text that no step mentions was most likely dropped.
  // Placeholders (N, M, X, …, ДД.ММ) and code (brackets, operators, file names) are skipped.
  const inventory = path.join(runDir, 'inventory.md');
  if (fs.existsSync(inventory)) {
    const all = JSON.stringify(steps.scenarios);
    const code = /[(){}[\]=<>$|\\]|\.(js|ts|css|html|json)\b|:\d|^[.#]|^\/|^[a-z]+[A-Z_]|^[a-z_]+$|^\w+(\.\w+)+$|^[a-z-]+: |\s[.#]\w/;
    const placeholder = /(^|[^\p{L}])(N|M|X|K|ДД|ММ|ГГГГ|ЧЧ|HH|MM|YYYY|DD)([^\p{L}]|$)|…|\.\.\./u;
    const seen = new Set();
    for (const line of fs.readFileSync(inventory, 'utf8').split('\n')) {
      const arrow = line.indexOf('→');
      if (arrow < 0 || !/\bs\d+-\d+/.test(line.slice(arrow))) continue;
      for (const m of line.slice(0, arrow).matchAll(/`([^`]+)`/g)) {
        const text = m[1].trim();
        if (!/\p{L}{2}/u.test(text) || code.test(text) || placeholder.test(text) || seen.has(text)) continue;
        seen.add(text);
        if (!all.includes(JSON.stringify(text).slice(1, -1))) console.log(`testdrive: warning: inventory.md quotes \`${text}\` and points to a step, but no step mentions it; add it to that step or point the line to the report`);
      }
    }
  }
  // facts.md (from facts.js) and quote grounding: warnings only, and a broken helper must not break --check.
  try {
    const facts = require('./facts.js');
    const read = (f) => { try { return fs.readFileSync(path.join(runDir, f), 'utf8'); } catch { return ''; } };
    const report = read('report.txt');
    const factsMd = read('facts.md');
    if (factsMd) {
      const missed = facts.uncoveredTexts(factsMd, [...facts.stringsOf(steps), read('inventory.md'), report]);
      for (const f of missed.slice(0, 15)) console.log(`testdrive: warning: facts.md: \`${f.text}\` (${f.file}:${f.line}) is in the change but no step, inventory line or report line mentions it`);
      if (missed.length > 15) console.log(`testdrive: warning: facts.md: ${missed.length - 15} more texts like these`);
    }
    // A quote in an expect must be a text the page can show: from the code, the stored data, or what the steps type in.
    let project = null;
    for (let d = path.dirname(runDir); d !== path.dirname(d); d = path.dirname(d)) {
      if (path.basename(d) !== '.testdrive' && fs.existsSync(path.join(d, '.testdrive'))) { project = d; break; }
    }
    if (project) {
      const extra = [report];
      for (const sc of steps.scenarios) for (const st of sc.steps) extra.push(st.do || '');
      for (const p of steps.prepared || []) extra.push(p.label || '', p.text || '');
      const corpus = facts.corpusOf([project, path.join(runDir, 'files')]);
      const bad = facts.ungroundedQuotes(steps, corpus, extra.join('\n'));
      for (const q of bad.slice(0, 15)) console.log(`testdrive: warning: step ${q.id}: quoted \`${q.text}\` is not in the code; copy page texts exactly`);
      if (bad.length > 15) console.log(`testdrive: warning: ${bad.length - 15} more quotes not in the code`);
    }
  } catch (e) {
    console.log(`testdrive: warning: facts check skipped (${e && e.message})`);
  }
  process.exit(0);
}

// Only inside .testdrive/: a run dir elsewhere must not hide its parent folder from git.
const gitignore = path.join(runDir, '..', '.gitignore');
if (path.basename(path.dirname(runDir)) === '.testdrive' && !fs.existsSync(gitignore)) fs.writeFileSync(gitignore, '*\n');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
};
let port, finished = false;
// The saved results, or null when there are none. Read anew each time: another server on this run may have written them.
// A damaged file throws, so it is never taken for an empty one and overwritten.
function savedResults() {
  try {
    return JSON.parse(fs.readFileSync(path.join(runDir, 'results.json'), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw new Error('cannot read results.json, fix or move it: ' + e.message);
  }
}
try { savedResults(); } catch (e) { fail(e.message); }

function send(res, code, body = '', type = 'text/plain; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

// The page's own policy: it loads nothing from other origins.
// Any extension page may frame the checklist (the side panel in extension/ needs it); a website still cannot.
const started = Date.now();
const PAGE_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors chrome-extension:; base-uri 'none'; form-action 'none'";
// Types the page shows as thumbnails; any other attached or prepared file is sent as a download.
const INLINE = /^image\/(png|jpeg|gif|webp)/;
function serveFile(res, file, { page = false, userFile = false } = {}) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'not found');
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (page) headers['Content-Security-Policy'] = PAGE_CSP;
    if (userFile) {
      // An uploaded .html must never run on this origin: it could call the API and rewrite the run's results.
      headers['Content-Security-Policy'] = "default-src 'none'; img-src 'self'; sandbox";
      if (!INLINE.test(type)) headers['Content-Disposition'] = 'attachment';
    }
    res.writeHead(200, headers);
    pipeline(fs.createReadStream(file), res).catch(() => res.destroy()); // an unreadable file must not take the server down
  });
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

// Attachments removed on the page keep their files until the end; then media/ keeps only what the results point to.
function dropRemovedMedia(data) {
  const lists = [data.noteMedia, ...Object.values(data.steps || {}).map((s) => s?.media)];
  const kept = new Set(lists.flatMap((m) => (Array.isArray(m) ? m : [])));
  const dir = path.join(runDir, 'media');
  try {
    for (const name of fs.readdirSync(dir)) if (!kept.has('media/' + name)) fs.rmSync(path.join(dir, name), { force: true });
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('testdrive: could not tidy media/: ' + e.message); // the results are saved; leftovers are harmless
  }
}

async function handle(req, res) {
  // A foreign Host means DNS rebinding: another site resolving its name to 127.0.0.1 to read the run.
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!hosts.includes(req.headers.host)) return send(res, 403, 'foreign host');
  let p;
  try {
    p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    return send(res, 400, 'bad path');
  }
  const media = p.startsWith('/media/') ? p.slice(7) : null;
  const prepared = p.startsWith('/files/') ? p.slice(7) : null; // prepared files and, in a recheck, last time's media; read-only
  if ((media ?? prepared) !== null && !SAFE_NAME.test(media ?? prepared)) return send(res, 400, 'bad name');

  if (req.method === 'GET') {
    if (p === '/') return serveFile(res, path.join(__dirname, 'page.html'), { page: true });
    // project and title name the run in the side panel's list; started tells a resumed run from the page of the server it replaced: same name, same port, another process.
    if (p === '/run') return send(res, 200, JSON.stringify({ name: runName, started, project, title: steps.title }), TYPES['.json']);
    if (p === '/steps.json') return serveFile(res, path.join(runDir, 'steps.json'));
    if (p === '/results.json') {
      const file = path.join(runDir, 'results.json');
      return fs.existsSync(file) ? serveFile(res, file) : send(res, 200, '{}', TYPES['.json']);
    }
    if (media) return serveFile(res, path.join(runDir, 'media', media), { userFile: true });
    if (prepared) return serveFile(res, path.join(runDir, 'files', prepared), { userFile: true });
    return send(res, 404, 'not found');
  }

  // Writes only from our own page: a foreign tab sends a different Origin, an old tab of another run a different run name.
  const origin = req.headers.origin;
  if (origin && !hosts.some((h) => origin === 'http://' + h)) return send(res, 403, 'foreign origin');
  if (req.headers['x-testdrive-run'] !== runName) return send(res, 409, 'another run');
  if (req.method !== 'PUT') return send(res, 404, 'not found');

  if (p === '/results.json') {
    if (finished) return send(res, 409, 'run finished'); // a save still in flight must not overwrite the finished results
    let data;
    try {
      data = JSON.parse(await readBody(req));
    } catch {
      return send(res, 400, 'bad json');
    }
    const file = path.join(runDir, 'results.json');
    const base = req.headers['x-testdrive-base'];
    const saved = savedResults();
    // A save based on another version is refused, or a stale copy of the page would undo it.
    if (saved?.updatedAt && base !== undefined && base !== saved.updatedAt) return send(res, 412, JSON.stringify(saved), TYPES['.json']);
    fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
    fs.renameSync(file + '.tmp', file);
    if (data.finished === true) {
      finished = true;
      res.on('finish', () => {
        dropRemovedMedia(data);
        console.log('testdrive: finished ' + file);
        process.exit(0);
      });
    }
    return send(res, 204);
  }

  if (media) {
    const file = path.join(runDir, 'media', media);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try {
      await pipeline(req, fs.createWriteStream(file));
    } catch {
      fs.rmSync(file, { force: true });
      return send(res, 500, 'upload failed');
    }
    return send(res, 204);
  }
  return send(res, 404, 'not found');
}

function launch(cmd, args) {
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {}); // no browser opener: the URL is already printed
    child.unref();
  } catch {}
}

// Hyprland focuses a window that asks for activation when focus_on_activate is on; turn it off around the open.
function hyprFocusOnActivate(on) {
  if (on === undefined) {
    const r = spawnSync('hyprctl', ['-j', 'getoption', 'misc:focus_on_activate'], { encoding: 'utf8' });
    try {
      const j = JSON.parse(r.stdout);
      return j.bool ?? Boolean(j.int);
    } catch {
      return false;
    }
  }
  // Lua config (0.55+) takes eval; older hyprlang config takes keyword.
  const r = spawnSync('hyprctl', ['eval', `hl.config({ misc = { focus_on_activate = ${on} } })`], { encoding: 'utf8' });
  if ((r.stdout || '').trim() === 'ok') return;
  const old = spawnSync('hyprctl', ['keyword', 'misc:focus_on_activate', on ? '1' : '0'], { encoding: 'utf8' });
  if (on && (old.stdout || '').trim() !== 'ok') console.error('testdrive: could not switch misc:focus_on_activate back on; run: hyprctl reload');
}

function openBrowser(url) {
  if (process.platform === 'darwin') return launch('open', ['-g', url]);
  if (process.platform === 'win32') return launch('cmd', ['/c', 'start', '', url]); // Windows has no reliable background open
  if (process.env.HYPRLAND_INSTANCE_SIGNATURE && hyprFocusOnActivate()) {
    let restored = false;
    const restore = () => restored || ((restored = true), hyprFocusOnActivate(true));
    process.on('exit', restore);
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(1)); // a signal alone skips 'exit'
    hyprFocusOnActivate(false); // after the handlers: a signal during this call is then handled too
    setTimeout(restore, 1500).unref();
  }
  launch('xdg-open', [url]);
}

// Same run, same port: the page's localStorage is per origin, so resume should land on the same address.
function preferredPort(name) {
  let h = 5381;
  for (const ch of name) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return 4747 + (h % 100);
}

const server = http.createServer((req, res) =>
  handle(req, res).catch((e) => {
    console.error('testdrive: request failed: ' + (e && e.message)); // e.g. a full disk: the session should see why saves fail
    send(res, 500, String(e && e.message));
  }),
);

// One 'listening' handler for all attempts: a callback per attempt would print (and open) every port tried.
server.once('listening', () => {
  port = server.address().port;
  // From here on an error is not about the port: say what it is instead of "cannot listen".
  server.removeAllListeners('error');
  server.on('error', (e) => fail('server error: ' + e.message));
  const url = `http://127.0.0.1:${port}/`;
  console.log('testdrive: ' + url);
  if (!noOpen) openBrowser(url);
});

function listen(p, triesLeft) {
  server.once('error', (e) => {
    if (e.code !== 'EADDRINUSE') fail('cannot listen: ' + e.message);
    if (triesLeft > 1) return listen(p + 1, triesLeft - 1);
    fail(`ports ${p - TRIES + 1}-${p} are all taken: stop old testdrive servers or whatever holds them`);
  });
  server.listen(p, '127.0.0.1');
}

const TRIES = 20;
listen(preferredPort(runName), TRIES);
