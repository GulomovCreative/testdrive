# testdrive Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Claude Code plugin `testdrive`: Claude writes manual e2e steps for the feature built in the session, a local page collects statuses, comments and media, and results return to the session automatically.

**Architecture:** One skill (`skills/testdrive/SKILL.md`) with modes new / `resume` / `collect`. It writes `steps.json` into `.testdrive/<run>/` and starts `server.js` as a background Bash command; the server serves `page.html`, stores the draft `results.json` and media, and exits on finish, which wakes the session.

**Tech Stack:** Node (built-ins only: `node:http`, `node:fs`, `node:path`, `node:child_process`, `node:test`), plain HTML/CSS/JS in one file.

**Spec:** `docs/superpowers/specs/2026-12-11-testdrive-design.md` (Russian). Read it before any task.

## Global Constraints

- No npm dependencies, no CDN, no build step. Node built-ins only.
- Server binds `127.0.0.1` only.
- Status values exactly: `pass`, `issue`, `fail`, `skip`.
- Stdout lines exactly: `testdrive: http://127.0.0.1:<port>/` on start, `testdrive: finished <absolute path to results.json>` on finish.
- Page UI language: Russian if `navigator.language` starts with `ru`, else English. README and SKILL.md in English.
- No mention of AI/assistant in code, comments, README, commit messages.
- Folder is not a git repo; do not commit unless the user asks.

## Review Focus

1. Missing or invalid `steps.json` at start: server exits with code 1 and a one-line error, not a page that renders nothing. Test in Task 1.
2. Path traversal through GET as well as PUT (`/media/..%2Fsteps.json`, `/media/%2e%2e/...`): never served or written outside the run folder. Test in Task 1.
3. Large video upload (tens of MB): streamed to disk, not buffered in memory; file size on disk equals bytes sent. Test in Task 1 with 8 MB.
4. Text from `steps.json` or comments containing HTML (`<img onerror>`): shown literally, never interpreted. Check in Task 3.
5. Run folder path with spaces: SKILL.md quotes it in the Bash command. Check in Task 4.

---

### Task 1: Server

**Files:**
- Create: `skills/testdrive/server.js`
- Create: `skills/testdrive/server.test.js`
- Create: `skills/testdrive/page.html` (placeholder `<!DOCTYPE html><title>testdrive</title>` until Task 3)

**Interfaces:**
- Produces (CLI): `node server.js <runDir> [--no-open]`. Prints the start line, exits 0 after a finished PUT, exits 1 with `testdrive: <error>` on bad input.
- Produces (HTTP), all relative to the run folder:
  - `GET /` → `page.html` from the script's own directory.
  - `GET /run` → `{"name": "<basename of runDir>"}`.
  - `GET /steps.json`, `GET /results.json` (`{}` if absent), `GET /media/<name>` → file with a content type by extension (png, jpg, jpeg, gif, webp, mp4, webm, mov, json, html); unknown → `application/octet-stream`.
  - `PUT /results.json` → body JSON; written atomically (temp file + rename); `204`. If `finished === true`: respond, print the finish line, exit 0.
  - `PUT /media/<name>` → body streamed to `media/<name>` (create `media/` if needed); `204`.
  - Every non-GET: `403` if an `Origin` header is present and differs from `http://127.0.0.1:<port>`; `409` if `X-Testdrive-Run` differs from the run name; `400` for invalid JSON or a name not matching `/^[\w-][\w.-]*$/`; `404` otherwise.
- Port: `4747 + hash(runName) % 100` (any deterministic string hash, e.g. djb2), then the next port up on `EADDRINUSE`, up to 20 tries.
- Side effect on start: create `<runDir>/../.gitignore` containing `*\n` if absent.

- [ ] **Step 1: Write failing tests** in `server.test.js` with `node:test`. Helper `startServer(dir)` spawns `node server.js <dir> --no-open`, resolves with `{url, child}` after reading the start line. Each test builds a temp run dir `<tmp>/.testdrive/2026-12-11-1200-demo/` with a minimal valid `steps.json`. Tests:
  - `serves page, steps and run name`: `GET /` 200 with `text/html`; `GET /steps.json` deep-equals the file; `GET /run` equals `{name: "2026-12-11-1200-demo"}`; `GET /results.json` equals `{}`.
  - `creates .testdrive/.gitignore`: file exists with content `*\n`.
  - `saves draft atomically`: PUT `{finished:false, steps:{"s1-1":{status:"pass"}}}` with correct headers → 204; file on disk deep-equals body.
  - `rejects foreign origin`: `Origin: http://evil.test` → 403, file unchanged.
  - `rejects other run`: `X-Testdrive-Run: other` → 409.
  - `rejects bad json`: body `{` → 400.
  - `uploads media streamed`: PUT 8 MB buffer to `/media/s1-1-1.webm` → 204; size on disk 8 MB; `GET /media/s1-1-1.webm` returns same bytes.
  - `blocks traversal`: PUT `/media/..%2Fx.png` → 400; GET `/media/..%2Fsteps.json` and `/media/%2e%2e%2fsteps.json` → 400 or 404, never 200.
  - `finish exits`: PUT `{finished:true, steps:{}}` → 204; child exits with code 0; stdout contains `testdrive: finished ` + absolute path of `results.json`.
  - `fails on missing steps.json`: child exits 1 with stderr or stdout containing `testdrive:`.
  - `same port for same run`: start, kill, start again on same dir → same port.

- [ ] **Step 2: Run, expect failures:** `node --test skills/testdrive` → FAIL (server.js missing).

- [ ] **Step 3: Implement `server.js`** per Interfaces. Browser opening is a stub `openBrowser(url) {}` skipped with `--no-open`; Task 2 fills it. Validate `steps.json` at start: parses, has non-empty `scenarios` array.

- [ ] **Step 4: Run, expect pass:** `node --test skills/testdrive` → all pass.

### Task 2: Open browser without focus

**Files:**
- Modify: `skills/testdrive/server.js` (`openBrowser(url)`)

**Interfaces:**
- Consumes: start sequence from Task 1; called after listen unless `--no-open`.
- Produces: `openBrowser(url: string): void`, never throws, never blocks exit (`detached`, `stdio: 'ignore'`, `unref()`).

- [ ] **Step 1: Implement per platform:**
  - `darwin`: `open -g <url>`.
  - `win32`: `cmd /c start "" <url>`.
  - other: if `HYPRLAND_INSTANCE_SIGNATURE` is set, read `hyprctl -j getoption misc:focus_on_activate` (`.int`), run `hyprctl keyword misc:focus_on_activate false`, `xdg-open <url>`, after 1500 ms restore the old value (timer must not keep the process alive past finish: `unref()`); otherwise plain `xdg-open <url>`.
  - Any spawn error: ignore (the URL is already printed).

- [ ] **Step 2: Verify on this machine (Hyprland):** with a browser window open on another workspace, run `node skills/testdrive/server.js <tmp run dir>` from a terminal. Expected: a tab opens, focus stays in the terminal, `hyprctl getoption misc:focus_on_activate` shows the original value after 2 s. Then `node --test skills/testdrive` still passes.

### Task 3: Page

**Files:**
- Modify: `skills/testdrive/page.html` (full page; CSS and JS inline)
- Create: `skills/testdrive/fixture/steps.json` (3 scenarios, ~8 steps, one with `url`, one with `<img src=x onerror=alert(1)>` in `do`, backticked values) — dev fixture, kept for manual checks.

**Interfaces:**
- Consumes: HTTP API from Task 1; formats from the spec (section «Форматы»).
- Produces: `results.json` bodies `{finished, updatedAt, steps: {[id]: {status?, comment?, media?: string[]}}}`; media names `<stepId>-<Date.now()>.<ext>` (ext from file name, else from MIME, else `bin`); every write sends `X-Testdrive-Run`.

Behavior is fixed by the spec section «Страница» (layout sketch, keys, media, saving, finish). Decisions not in the spec:
- localStorage keys: `testdrive:<runName>` for the draft, `testdrive:theme` for the theme override.
- Server save debounce 300 ms; when offline, retry every 3 s and show the banner; media input disabled with the same banner text.
- Strings: two dictionaries `ru` / `en`; status labels ru «Работает», «Работает, но с замечаниями», «Не работает», «Пропустить»; en "Works", "Works with issues", "Broken", "Skip".
- All text inserted with `textContent`; backtick segments become `<code>` elements built via DOM, click copies via `navigator.clipboard.writeText`.
- `409` → banner "This tab belongs to another run" and stop saving.

- [ ] **Step 1: Build the page.**

- [ ] **Step 2: Verify in a browser** (chrome-devtools MCP, background page): copy the fixture into a temp run dir, start the server with `--no-open`, open the URL. Check:
  - header shows title, summary, progress `0/8`, counts;
  - `1` marks pass and moves to the next step; `3` marks fail and focuses the comment; `Esc`, `j`/`k`, `s`, `o`, `Ctrl+Enter` behave per spec; pressing the current status again clears it;
  - the `<img onerror>` step text is shown literally, no alert;
  - paste an image (evaluate a synthetic `paste` with a `File`) and upload a file via the input → thumbnail shown, file in `media/`, path in `results.json`;
  - reload → state intact; kill the server → banner appears, a status change still survives reload (localStorage); restart server → banner gone, draft on disk updated;
  - dark and light theme both readable (emulate `prefers-color-scheme`), toggle persists;
  - «Завершить» with unchecked steps asks for a second press, then shows the done screen; server exited 0; `results.json` has `finished: true`.

### Task 4: Skill, manifests, README

**Files:**
- Create: `.claude-plugin/plugin.json` — `{"name":"testdrive","description":"Manual e2e test runs for the feature you just built: steps page, statuses, screenshots, results back in the session.","version":"0.1.0"}`
- Create: `.claude-plugin/marketplace.json` — `name: "testdrive"`, `owner: {name: "GulomovCreative"}`, one plugin `{name: "testdrive", source: "./", description}`.
- Create: `skills/testdrive/SKILL.md`
- Create: `README.md`

**Interfaces:**
- Consumes: CLI and stdout lines from Task 1; formats from the spec.
- Produces: `/testdrive:testdrive [focus | resume [run] | collect [run]]`.

- [ ] **Step 1: Write SKILL.md.** Frontmatter: `name: testdrive`, `description` (when to use: after building a feature, to run a manual check), `argument-hint: "[focus] | resume [run] | collect [run]"`, `allowed-tools: Bash(node ${CLAUDE_SKILL_DIR}/server.js:*)`. Body follows the spec sections «Новый прогон», step rules, «Форматы» (both JSON examples), «Продолжение и сбор». Must say:
  - check `node --version` first; if missing, tell the user to install Node and stop;
  - run folder `.testdrive/<YYYY-MM-DD-HHMM>-<slug>` in the project root;
  - start with Bash `run_in_background: true`: `node "${CLAUDE_SKILL_DIR}/server.js" "<run dir>"` (both quoted);
  - after start, one line to the user: URL, scenario and step counts, results will arrive by themselves; then end the turn and do not poll;
  - on background exit 0: summary per spec step 5; non-zero: show output, suggest `/testdrive resume`;
  - write steps in the session's language; the app under test is started by the user (first step says how, if needed).

- [ ] **Step 2: Write README.md:** what it does, requirements (Node), install (`claude --plugin-dir <path>`; `claude plugin marketplace add <path>` + `claude plugin install testdrive@testdrive`), usage of three modes, where runs live, keyboard shortcuts.

- [ ] **Step 3: Validate:** `claude plugin validate .` → no errors.

- [ ] **Step 4: End-to-end check** in a separate session: `claude --plugin-dir <path>` in a small project with a fresh change, run `/testdrive`, mark a few steps (one fail with a screenshot), finish. Expected: the session wakes by itself, reads the screenshot, summarizes, proposes fixes without applying them. Then `/testdrive collect` reproduces the summary, and `resume` after killing the server mid-run reopens the same URL with state intact. Run folder created with a space in the project path at least once (Review Focus 5).
