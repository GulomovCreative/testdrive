---
name: testdrive
description: Manual end-to-end check of the feature built in this session. Prepares the stand and test data, writes test steps grouped by scenario (edge cases included), opens a local page where the user marks each step as working, working with issues or broken, comments and attaches screenshots and videos, then brings the results back into this session. Use when the user wants to test, try out or verify a feature by hand.
argument-hint: "[focus] | resume [run] | collect [run]"
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/server.js":*), Bash(node --version)
---

# testdrive

Arguments: `$ARGUMENTS`

The first word picks the mode: `resume` → [Resume](#resume), `collect` → [Collect](#collect), anything else → [New run](#new-run), where the whole text (if any) narrows what to test.

Runs live in `.testdrive/` at the project root (the git root, or the session's working directory outside git). The server writes `.testdrive/.gitignore` when it starts (not with `--check`), so runs never reach git.

Before starting a server, run `node --version`. If Node is missing, tell the user that testdrive needs Node.js (any LTS) and stop.

The person only checks. Everything a machine can do before the check — starting the stand, login details, test data, files to upload, putting settings back afterwards — is your job, not a step.

## New run

1. **Gather context, briefly.** What was built in this conversation, `git status --short` and `git diff HEAD --stat` (no commits yet: `git diff --stat` and `git diff --cached --stat`), and commits made during this session. Outside git, use the conversation only. If the user gave a focus, cover only that. Do not print the full diff here: the helper in step 3 reads it.

2. **Bring up what the steps need.** Do this yourself, in this session: processes started by a helper die with it.
   - Find how the project runs: `CLAUDE.md`, `README`, `Makefile`, `package.json` scripts, compose files, `scripts/`. Prefer the project's own stand or dev command.
   - For each address the steps need (web, API, a second app): if it already answers (`curl -s -o /dev/null -w '%{http_code}' <url>`), reuse it. Otherwise start it with the Bash tool and `run_in_background: true`, then wait for it in one Bash call with `timeout: 180000`:
     `for i in $(seq 60); do curl -s -m 2 -o /dev/null <url> && break; node -e "setTimeout(()=>{},2000)"; done; curl -s -m 5 -o /dev/null -w '%{http_code}' <url>`
     The last number is what counts: `000` means it never answered. Then show the last lines of its output, tell the user what failed and stop: never write steps against an address that does not answer.
   - Remember each address and login: they go into `prepared`.
   - Only what you cannot start (a physical device, secrets you do not have, a paid outside service) becomes a step, and the step says why.

3. **Have a helper write the steps**, so drafts, data commands and the steps file stay out of this session. Use the Agent tool (general-purpose, foreground) with a prompt that contains:
   - the absolute run folder: `.testdrive/<YYYY-MM-DD-HHMM>-<slug>/` (local time; slug: a few lowercase latin words for the feature, joined by `-`);
   - 3–8 lines on what was built and why, the user's focus, and the language of this conversation (steps are written in it);
   - what is running: addresses, logins, how the data is reached (database, API, console command);
   - "Read `${CLAUDE_SKILL_DIR}/steps-guide.md` first and follow it."

   The helper prepares the data and files, writes `steps.json`, checks it and returns a short report. Without an Agent tool, follow `${CLAUDE_SKILL_DIR}/steps-guide.md` yourself.

   When it returns, check the result yourself: `node "${CLAUDE_SKILL_DIR}/server.js" "<absolute run dir>" --check`. If that fails or the report starts with `testdrive: failed`, give the helper the error once more; if it still fails, show the error and stop.

4. **Start the testdrive server** with the Bash tool and `run_in_background: true`:
   `node "${CLAUDE_SKILL_DIR}/server.js" "<absolute run dir>"` (keep both quotes: either path may contain spaces)
   It prints `testdrive: http://127.0.0.1:<port>/` and opens the page in the browser in the background. Read the task output until that line appears, then stop reading it.

5. **Tell the user in one or two lines:** the URL, how many scenarios and steps, what you prepared (stand address, data), and that results will come back here by themselves when they press Finish. Then end your turn. Do not poll, sleep or read the output again.

6. **When a background command ends:**
   - the testdrive server, exit code 0 and `testdrive: finished <path>`: put back what `restore` in `steps.json` lists, then create an empty `restored` file in the run folder, then write the [Summary](#summary). Leave the stand running so fixes can be checked on it, and say how to stop it;
   - a stand or app process you started: the run is not over. Tell the user it stopped and show the last lines of its output. Start it again once and keep waiting; if it stops a second time, say the run goes on without it and do not restart it again;
   - the testdrive server before it printed its URL: it did not start. Show its output, fix the cause (a bad `steps.json`, no free port) and start it again;
   - the testdrive server with any other exit: show its output and suggest `/testdrive resume`. Nothing from `restore` has been put back yet.

## Formats

The helper writes `steps.json` as described in `steps-guide.md`. The page writes `results.json`:

```json
{
  "finished": true,
  "updatedAt": "2026-12-11T14:52:03.120Z",
  "note": "Overall fine, but the list is slow with many items",
  "steps": {
    "s1-1": { "status": "pass" },
    "s1-2": { "status": "issue", "comment": "Button flickers on hover", "media": ["media/s1-2-1765464723120-a1b2.png"] },
    "s2-1": { "status": "fail", "comment": "500 in the console", "media": ["media/s2-1-1765464800000-c3d4.webm"] },
    "s2-2": { "status": "skip", "comment": "No test account" }
  }
}
```

Statuses: `pass` works, `issue` works with issues, `fail` broken, `skip` skipped. A step missing from `steps` or without `status` was not checked. Media paths are relative to the run folder. `note` is the general notes field at the end of the page, about the run as a whole; missing or blank means there are none.

## Summary

Read `steps.json` and `results.json` of the run. Open every image attached to `fail` and `issue` steps with the Read tool; for videos, give the path and do not open them. Then reply with:

1. One line of totals: works, with issues, broken, skipped, not checked. If there are general notes (`note`), quote them on the next lines as written.
2. Each broken step, then each step with issues: its number (scenario.step, as on the page) and action, the user's comment, what the screenshots show, and the likely cause in the code (`file:line`) when you can find it.
3. Skipped and unchecked steps in one short list, with the user's reasons.
4. A proposed order of fixes, including problems the general notes describe; list ideas and further checks from the notes separately, not as fixes. Then ask which ones to fix. Do not change code until the user agrees.

If `results.json` is missing, nothing has been marked yet: say so. If `finished` is not `true`, say the run was not finished and the summary covers what has been marked so far.

If `steps.json` has `restore` items and the run folder has no `restored` file, end with those items and ask whether to put them back now (then create `restored`).

## Resume

Run folder: the one named in the arguments, otherwise the latest folder in `.testdrive/` (by name) that has `steps.json` and whose `results.json` is missing or has `finished` other than `true`. None: say so and suggest a new run. Check that the addresses in its `prepared` still answer and bring up whatever is down, as in New run step 2. Then start the server on it as in step 4 and continue from step 5. The page restores everything marked so far.

## Collect

Run folder: the one named in the arguments, otherwise the latest folder in `.testdrive/` by name. Write the [Summary](#summary) without starting a server.
