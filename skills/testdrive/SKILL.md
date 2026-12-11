---
name: testdrive
description: Manual end-to-end check of the feature built in this session. Writes test steps grouped by scenario (edge cases included), opens a local page where the user marks each step as working, working with issues or broken, comments and attaches screenshots and videos, then brings the results back into this session. Use when the user wants to test, try out or verify a feature by hand.
argument-hint: "[focus] | resume [run] | collect [run]"
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/server.js":*), Bash(node --version)
---

# testdrive

Arguments: `$ARGUMENTS`

The first word picks the mode: `resume` → [Resume](#resume), `collect` → [Collect](#collect), anything else → [New run](#new-run), where the whole text (if any) narrows what to test.

Runs live in `.testdrive/` at the project root (the git root, or the session's working directory outside git). The server writes `.testdrive/.gitignore` itself, so runs never reach git.

Before starting a server, run `node --version`. If Node is missing, tell the user that testdrive needs Node.js (any LTS) and stop.

## New run

1. **Gather context.** What was built in this conversation, plus `git status --short` and `git diff HEAD` (no commits yet: `git diff` and `git diff --cached`), new untracked files that belong to the feature, and commits made during this session. Outside git, use the conversation only. If the user gave a focus, cover only that.
2. **Write the steps** following [Steps](#steps), in the language of this conversation.
3. **Save** them as `.testdrive/<YYYY-MM-DD-HHMM>-<slug>/steps.json` (local time; slug: a few lowercase latin words for the feature, joined by `-`).
4. **Start the server** with the Bash tool and `run_in_background: true`:
   `node "${CLAUDE_SKILL_DIR}/server.js" "<absolute run dir>"` (keep both quotes: either path may contain spaces)
   It prints `testdrive: http://127.0.0.1:<port>/` and opens the page in the browser in the background. Read the task output once to get that line.
5. **Tell the user in one line:** the URL, how many scenarios and steps, and that results will come back here by themselves when they press Finish. Then end your turn. Do not poll, sleep or read the output again.
6. **When the background command ends:**
   - exit code 0 and `testdrive: finished <path>`: write the [Summary](#summary);
   - anything else: show its output and suggest `/testdrive resume`.

## Steps

- A scenario is one user journey from start to result. Edge cases (empty fields, wrong input, network errors, double clicks, permissions, long text, empty lists, narrow screens) go in as their own scenarios or steps wherever the feature touches them.
- A step is one action and one checkable result. Put values to type, commands and paths in `backticks`: the page shows them as code and copies them on click.
- Steps about appearance ("nothing overlaps on a narrow screen") are welcome when the feature changes the interface.
- The user starts the app under test. If it must be running, the first step of the first scenario says how (the command in backticks).
- Add `url` when a step starts on a specific page.
- Keep it to about 25 steps or fewer: fewer, but meaningful.

## Formats

`steps.json` (you write it; ids are unique, letters, digits and `-` only):

```json
{
  "title": "Email sign-in",
  "summary": "Added email and password sign-in, validation errors and Remember me.",
  "scenarios": [
    {
      "id": "s1",
      "title": "Successful sign-in",
      "steps": [
        {
          "id": "s1-1",
          "do": "Open the sign-in page, enter `test@example.com` and `secret`, press Sign in",
          "expect": "Dashboard opens, the user's name is in the header",
          "url": "http://localhost:3000/login"
        }
      ]
    }
  ]
}
```

`results.json` (the page writes it):

```json
{
  "finished": true,
  "updatedAt": "2026-12-11T14:52:03.120Z",
  "steps": {
    "s1-1": { "status": "pass" },
    "s1-2": { "status": "issue", "comment": "Button flickers on hover", "media": ["media/s1-2-1765464723120-a1b2.png"] },
    "s2-1": { "status": "fail", "comment": "500 in the console", "media": ["media/s2-1-1765464800000-c3d4.webm"] },
    "s2-2": { "status": "skip", "comment": "No test account" }
  }
}
```

Statuses: `pass` works, `issue` works with issues, `fail` broken, `skip` skipped. A step missing from `steps` or without `status` was not checked. Media paths are relative to the run folder.

## Summary

Read `steps.json` and `results.json` of the run. Open every image attached to `fail` and `issue` steps with the Read tool; for videos, give the path and do not open them. Then reply with:

1. One line of totals: works, with issues, broken, skipped, not checked.
2. Each broken step, then each step with issues: its number (scenario.step, as on the page) and action, the user's comment, what the screenshots show, and the likely cause in the code (`file:line`) when you can find it.
3. Skipped and unchecked steps in one short list, with the user's reasons.
4. A proposed order of fixes, then ask which ones to fix. Do not change code until the user agrees.

If `finished` is not `true`, say the run was not finished and the summary covers what has been marked so far.

## Resume

Run folder: the one named in the arguments, otherwise the latest folder in `.testdrive/` (by name) whose `results.json` is missing or has `finished` other than `true`. None: say so and suggest a new run. Start the server on it as in New run step 4 and continue from step 5. The page restores everything marked so far.

## Collect

Run folder: the one named in the arguments, otherwise the latest folder in `.testdrive/` by name. Write the [Summary](#summary) without starting a server.
