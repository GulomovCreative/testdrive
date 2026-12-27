---
name: testdrive
description: Manual check of the feature built in this session. Prepares the stand and test data, writes steps (by default a tour of what is new in the interface; with `full`, test scenarios with edge cases), opens a local page where the user marks each step as working, working with issues or broken, comments and attaches screenshots, then brings the results back into this session. Use when the user wants to see, test, try out or verify a feature by hand.
argument-hint: "[focus] | full [focus] | recheck [run] | resume [run] | collect [run]"
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/server.js":*), Bash(node "${CLAUDE_SKILL_DIR}/facts.js":*), Bash(node --version)
---

# testdrive

Arguments: `$ARGUMENTS`

The first word picks the mode: `recheck` → [Recheck](#recheck), `resume` → [Resume](#resume), `collect` → [Collect](#collect), anything else → [New run](#new-run). A new run is one of two kinds:

- **tour** (the default): steps that lead the person to everything new or changed in the interface, to look at it. The whole text of the arguments (if any) narrows what to show.
- **full check** (first word `full`): test scenarios with edge cases. The rest of the text (if any) narrows what to test.

Runs live in `.testdrive/` at the project root (the git root, or the session's working directory outside git). The server writes `.testdrive/.gitignore` when it starts (not with `--check`), so runs never reach git.

Before starting a server, run `node --version`. If Node is missing, tell the user that testdrive needs Node.js (any LTS) and stop.

The person only checks. Everything a machine can do before the check — starting the stand, login details, test data, files to upload, putting settings back afterwards — is your job, not a step.

## New run

1. **Gather context, briefly.** What was built in this conversation, `git status --short` and `git diff HEAD --stat` (no commits yet: `git diff --stat` and `git diff --cached --stat`), and commits made during this session. Outside git, use the conversation only. If the user gave a focus, cover only that. Do not print the full diff here: the helper in step 3 reads it.

   In a tour, stop here when the change clearly has nothing a person can see (only server code, tests, configs or docs, and nothing in the conversation about the interface): tell the user there is nothing to look at, in one line say what the change does instead, mention that `/testdrive full` checks behaviour, and end. Do not start anything. When unsure, go on: the helper reads the diff and can say the same.

2. **Bring up what the steps need.** Do this yourself, in this session: processes started by a helper die with it.
   - Find how the project runs: `CLAUDE.md`, `README`, `Makefile`, `package.json` scripts, compose files, `scripts/`. Prefer the project's own stand or dev command.
   - For each address the steps need (web, API, a second app): if it already answers an HTTP request with any status, reuse it. Otherwise start it with the Bash tool and `run_in_background: true`, then wait for it in one Bash call with `timeout: 180000`: a loop that requests the address every 2 seconds, up to 60 times, and stops at the first answer (foreground `sleep` is blocked, so pause with `node -e "setTimeout(()=>{},2000)"`). Request it once more after the loop and print the status code.
     That last status is what counts: no answer means the address never came up. Then show the last lines of its output, tell the user what failed and stop: never write steps against an address that does not answer.
   - Remember each address and login: they go into `prepared`.
   - Only what you cannot start (a physical device, secrets you do not have, a paid outside service) becomes a step, and the step says why.

3. **Have a helper write the steps**, so drafts, data commands and the steps file stay out of this session. Use the Agent tool (general-purpose, foreground) with a prompt that contains:
   - the absolute run folder: `.testdrive/<YYYY-MM-DD-HHMM>-<slug>/` (local time; slug: a few lowercase latin words for the feature, joined by `-`);
   - 3–8 lines on what was built and why, the user's focus, and the language of this conversation (steps are written in it);
   - if part of the work is already committed: the base commit, the one before the first commit of this work, or the empty tree `4b825dc642cb6eb9a060e54bf8d69288fbee4904` when that is the repository's first commit (the helper reads `git diff <base>` and gives it to `facts.js`; without it a committed change looks empty);
   - what is running: addresses, logins, how the data is reached (database, API, console command);
   - "Read `${CLAUDE_SKILL_DIR}/steps-guide.md` first and follow it." In a tour, `tour-guide.md` in place of `steps-guide.md`.

   The helper takes stock of the change (`facts.md` and `inventory.md` in the run folder), prepares the data and files, writes `steps.json`, checks it and returns a short report (also saved as `report.txt`). A tour has no `inventory.md`. Without an Agent tool, follow the guide yourself.

   A tour helper may reply `testdrive: nothing to see: …` and write no `steps.json`: pass that on to the user as in step 1, say what you left running and how to stop it, and end.

   When it returns, make sure the run folder has `facts.md` (texts, limits, branches and routes of the diff, with `file:line`; the helper's guide makes it). If it is missing, make it: `node "${CLAUDE_SKILL_DIR}/facts.js" "<project root>" "<absolute run dir>"`, with the base commit as a third argument if you gave the helper one. Then check the result yourself: `node "${CLAUDE_SKILL_DIR}/server.js" "<absolute run dir>" --check`. If that fails or the report starts with `testdrive: failed`, give the helper the error once more; if it still fails, show the error and stop. A `warning` line about the step count: ask the helper once to trim (not in a recheck, whose steps are all needed); if it still warns, go on.

   **Then have a second helper review the steps**, in a fresh context, so it does not share the first helper's blind spots. Use the Agent tool (general-purpose, foreground) with the same run folder, the same lines on what was built, the base commit if there is one, the language and what is running, and "Read `${CLAUDE_SKILL_DIR}/review-guide.md` first and follow it." It writes down what a complete check must show from the code and `facts.md` before it reads the steps, tests every claim against the code, fixes `steps.json` in place and returns `testdrive review: N fixes`. Skip it in a recheck and in a tour. Run `--check` again after it; if the review broke the file, give the reviewer the error once, and if it still fails, go on with the first helper's file (the reviewer keeps it as `steps.before-review.json` in the run folder: copy it back to `steps.json`).

   Then make sure what `prepared` promises still works, since preparing data can restart or reconfigure things: every address answers, and every login signs in the way the browser does it, with the same request its sign-in form sends and an `Origin: <app address>` header, for each app address that uses it (a request without `Origin` passes even when the browser would be refused).
   - Broken in the stand's setup (a config, a restarted service): fix it once, add the fix to `restore` if it changed a file or setting, tell the user what you changed, and check again.
   - Broken in what was built, or still broken after one fix: do not work around it. Tell the user which login fails from which address and stop: steps behind a failing login would all be wasted.

4. **Start the testdrive server** with the Bash tool and `run_in_background: true`:
   `node "${CLAUDE_SKILL_DIR}/server.js" "<absolute run dir>"` (keep both quotes: either path may contain spaces)
   It prints `testdrive: http://127.0.0.1:<port>/` and opens the page in the browser in the background. Read the task output until that line appears, then stop reading it.

5. **Tell the user in one or two lines:** the URL, in a tour that it shows what is new and `/testdrive full` checks behaviour, how many scenarios and steps, what you prepared (stand address, data), likely bugs the helpers found in the code (from `report.txt`) and any question they could not settle from it, and that results will come back here by themselves when they press Finish. Then end your turn. Do not poll, sleep or read the output again.

6. **When a background command ends:**
   - the testdrive server, exit code 0 and `testdrive: finished <path>`: put back what `restore` in `steps.json` lists, then create an empty `restored` file in the run folder, then write the [Summary](#summary). Leave the stand running so fixes can be checked on it, and say how to stop it;
   - a stand or app process you started: the run is not over. Tell the user it stopped and show the last lines of its output. Start it again once and keep waiting; if it stops a second time, say the run goes on without it and do not restart it again;
   - the testdrive server before it printed its URL: it did not start. Show its output, fix the cause (a bad `steps.json`, no free port) and start it again;
   - the testdrive server with any other exit: show its output and suggest `/testdrive resume`. Nothing from `restore` has been put back yet.

## Formats

The helper writes `steps.json` as described in `steps-guide.md` (a tour: `tour-guide.md`, with `"tour": true` at the top). The page writes `results.json`:

```json
{
  "finished": true,
  "updatedAt": "2026-12-11T14:52:03.120Z",
  "note": "Overall fine, but the list is slow with many items",
  "noteMedia": ["media/note-1765464900000-e5f6.png"],
  "steps": {
    "s1-1": { "status": "pass" },
    "s1-2": { "status": "issue", "comment": "Button flickers on hover", "media": ["media/s1-2-1765464723120-a1b2.png"] },
    "s2-1": { "status": "fail", "comment": "500 in the console", "media": ["media/s2-1-1765464800000-c3d4.png"] },
    "s2-2": { "status": "skip", "comment": "No test account" }
  }
}
```

Statuses: `pass` works, `issue` works with issues, `fail` broken, `skip` skipped. A step missing from `steps` or without `status` was not checked. Media paths are relative to the run folder. `note` is the general notes field at the end of the page, about the run as a whole, and `noteMedia` lists the files attached to it; there are no general notes only when `note` is missing or blank and `noteMedia` is missing or empty.

## Summary

Read `steps.json` and `results.json` of the run. Open every image attached to `fail` and `issue` steps and to the general notes (`noteMedia`) with the Read tool; for an attached file that is not an image, give its path and do not open it. Then reply with:

1. One line of totals: works, with issues, broken, skipped, not checked. If there are general notes (`note` or `noteMedia`), quote the text on the next lines as written and say what their screenshots show, also when there is no text.
2. In a recheck run, first every step that has `previous`, each with a verdict from its old and new status: fixed (now `pass`), better (`fail` → `issue`), not fixed (same status), worse (`issue` → `fail`), not rechecked (`skip` or no status). The items below then cover the steps that are not fixed, as usual.
3. Each broken step, then each step with issues: its number (scenario.step, as on the page) and action, the user's comment, what the screenshots show, and the likely cause in the code (`file:line`) when you can find it.
4. Skipped and unchecked steps in one short list, with the user's reasons.
5. A proposed order of fixes, including problems the general notes describe; list ideas and further checks from the notes separately, not as fixes. Then ask which ones to fix. Do not change code until the user agrees.
6. If `steps.json` has `"tour": true`: one closing line that this was a tour of what is new, behaviour was not tested, and `/testdrive full` does that.

If `results.json` is missing, nothing has been marked yet: say so. If `finished` is not `true`, say the run was not finished and the summary covers what has been marked so far.

If `steps.json` has `restore` items and the run folder has no `restored` file, end with those items and ask whether to put them back now (then create `restored`). If it has `cleanup` items (test records made only for the check) and the run folder has no `cleaned` file, list them and ask whether to remove them now or keep them for a recheck; once removed, create `cleaned`.

## Recheck

Repeats the broken steps and the steps with issues of a finished run, tour or full check, after fixes.

Source run: the one named in the arguments, otherwise the latest folder in `.testdrive/` by name whose `results.json` has `finished: true`. Say which run you took, and if a newer run is unfinished, mention it and that `/testdrive resume` continues it. Then:

- no such run, or its `results.json` is missing or cannot be read: say so and suggest a new run; never report that as nothing to recheck;
- a named run that is not finished: say so and suggest `/testdrive resume`;
- no steps with status `fail` or `issue`: say there is nothing to recheck and stop.

Otherwise take those steps.

Then follow [New run](#new-run) from step 2, with these differences:

- step 2: bring up what the source's `prepared` addresses need;
- step 3: the run folder is `.testdrive/<YYYY-MM-DD-HHMM>-recheck-<slug>/` (slug: the source folder name without its date and without a leading `recheck-`). Instead of a feature description, the helper prompt gives the absolute source folder, the ids of the steps to recheck, and what was fixed since the source run (from this conversation and `git log`), plus the language and what is running. It ends with "Read `${CLAUDE_SKILL_DIR}/steps-guide.md` first and follow it, including Recheck."

## Resume

Run folder: the one named in the arguments, otherwise the latest folder in `.testdrive/` (by name) that has `steps.json` and whose `results.json` is missing or has `finished` other than `true`. None: say so and suggest a new run. Check that the addresses in its `prepared` still answer and bring up whatever is down, as in New run step 2. Then start the server on it as in step 4 and continue from step 5. The page restores everything marked so far.

## Collect

Run folder: the one named in the arguments, otherwise the latest folder in `.testdrive/` by name. Write the [Summary](#summary) without starting a server.
