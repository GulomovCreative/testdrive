# Writing a testdrive run

You prepare a manual end-to-end check of a feature: test data, files, and the steps a person will go through on a page. The person only checks; everything a machine can do is yours.

Your prompt gives you the run folder, what was built and why, the focus, the language for the steps, and what is already running (addresses, logins, how to reach the data).

## 1. Read the change

`git diff HEAD` (no commits yet: `git diff` and `git diff --cached`), new untracked files of the feature, and the code they touch. Understand what a user of this feature can now do, and what can go wrong.

## 2. Prepare data and files

- Never start servers, watchers or anything long-running: they die when you finish. If something you need is down, say so in your report.
- Create the records the steps rely on (a product with a given name, a user who is locked, a setting turned on) through the project's own means: seeders, factories, its API, its console. Use only the local stand or dev environment from your prompt, never a remote or production one.
- Give records names a person will recognise in the steps, and reuse existing ones when they already fit. Running your preparation twice must not create duplicates.
- Files a step uploads (an Excel with a wrong row, an image that is too big) go into `<run folder>/files/`, made by you. The step says which file to take; the page offers it for download.
- Every change your preparation or the steps make that must be undone afterwards (a setting switched on or off, a store type changed, a config edited) goes into `restore` in `steps.json`, each item saying what to put back and how. Records made only for the check, by you or by the steps (a test product, a test company, an order the person places), go into `cleanup` instead: they may stay, and the user decides.
- Check every login you list in `prepared` the way a browser uses it: the same request its sign-in form sends, from each app address that uses it, with `Origin: <app address>`. A login that fails there fails for the person too. If the stand's setup is at fault, fix it once and put the fix into `restore`; if what was built is at fault, or it still fails, do not work around it: start your reply with `testdrive: failed: <which login fails from which address>`.

## 3. Write `steps.json`

Path: `<run folder>/steps.json`.

```json
{
  "title": "Email sign-in",
  "summary": "Added email and password sign-in, validation errors and Remember me.",
  "prepared": [
    { "label": "Stand", "text": "`http://localhost:3000`", "url": "http://localhost:3000" },
    { "label": "Sign in", "text": "`test@example.com` / `secret`" },
    { "label": "Data", "text": "User `locked@example.com` is locked" },
    { "label": "Wrong rows", "text": "Excel with two broken rows", "file": "bad-rows.xlsx" }
  ],
  "restore": ["Turn Remember me back on in Settings → Security (`settings.remember_me = true`)"],
  "cleanup": ["User `locked@example.com` (id 42): `php artisan user:delete 42`"],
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

- `prepared` is shown above the steps: every address, login, record and file you prepared, one line each. `url` adds an Open button, `file` (a name inside `files/`) a Download button; if both are set, only Open is shown.
- `restore` and `cleanup` are not shown on the page. After Finish, `restore` is put back; `cleanup` is offered to the user.
- In `do`, `expect` and `prepared`, text in `backticks` is shown as code and copied on click; keep each one within a line.
- Every step needs `do` and `expect` text, every `prepared` item a `label`. Ids: unique, letters, digits and `-` only. `url` only for `http` and `https` addresses.

Rules for steps:

- A scenario is one user journey from start to result. Edge cases (empty fields, wrong input, network errors, double clicks, permissions, long text, empty lists, narrow screens) go in as their own scenarios or steps wherever the feature touches them. A short check on a page, account or filter that another scenario already covers is a step of that scenario, not a scenario of its own that leads back there.
- The run is one walk through the app, and the shortest one: order scenarios and steps the way the person moves through the app, not by the parts of the feature. Do everything one account sees before signing in as another, and everything on one page with one set of filters, dates and language before changing them or leaving; never send the person back to what they already left to check one more thing there. A journey that needs two accounts (one approves, the other sees the result) stays one scenario, placed where the walk switches between them.
- A step that changes what later steps see (window width, language, a setting) comes after the steps that need the old state. If some still do, the next step's `do` starts by changing it back ("switch back to English, then …"): part of that step, not a step of its own.
- A step is one action and one checkable result. `expect` names at most three things to look at, all in one place; more things or several places (three different forms) are several steps. A person must be able to tell at a glance whether it matches.
- Several values to compare in one place (fields, rows, labels) go in `expect` as a list, one per line starting with `- `, after a short lead-in line: `` "Rows in file order:\n- `Name: Ann`\n- `Total: 1234.50`" ``. Such a list counts as one thing to look at. Never run the values together with commas. Lines are separated by `\n` in the JSON string; only `expect` shows lines and lists, `do` and `prepared` are one line each.
- `expect` states the result to compare against; it never leaves the person to work out what the right result is ("see whether X contradicts Y"). If the code does not settle what should happen, leave it out of `expect` and name it in your report.
- Every `expect` follows from code you read. The change is described by its intent; behaviour around it (defaults, what is preselected, existing labels) you check in the code before stating it, or leave out.
- Never a step for starting, installing, finding login details, creating data, or putting things back: that is done and listed in `prepared`, or goes into `restore` or `cleanup`.
- Name the prepared data in the step ("add `Ibuprofen 200 mg` to the cart"), so the person never has to invent or look for it.
- Steps about appearance ("nothing overlaps on a narrow screen") are welcome when the feature changes the interface.
- Add `url` when a step starts on a specific page.
- About 25 steps or fewer: fewer, but meaningful. `--check` warns above 25; then merge or cut the least useful (not in a recheck: keep every listed step).

## Recheck

If your prompt names a source run, you are repeating some of its steps after fixes. Sections 2–4 still apply, with these differences:

- Instead of section 1, read the source `steps.json` and `results.json`, and the commits or changes made since then for the fixes.
- Keep only the steps your prompt lists, with their scenario, `id`, `do`, `expect` and `url`. Rewrite a step only where the fix changed the flow it describes. Keep the source order unless it sends the person back and forth; then reorder scenarios, and steps within a scenario, by the walk rules in section 3; a step never moves to another scenario. If a kept step changes something later kept steps depend on and the step that changed it back was not kept, the next kept step's `do` starts by changing it back. Drop scenarios left with no steps. `title` is the source title marked as a recheck, in the steps' language; `summary` says what was fixed since the source run.
- Prepare the data again: the source's `restore`, and its `cleanup` if the user agreed, were applied after it finished, so settings may be back and records gone. Reuse what is still there; copy the source `files/` your steps still need.
- For each kept step, copy its media from `<source>/media/` into `<run folder>/files/` and add what was seen before:

  ```json
  "previous": { "status": "fail", "comment": "500 in the console", "media": ["s2-1-1765464800000-c3d4.webm"] }
  ```

  `status` and `comment` come from the source `results.json`; `media` lists the same files by bare name inside `files/` (drop the `media/` prefix). A source file that is missing: leave it out and say so in your report. The page shows this block above the status buttons.

## 4. Check and report

Run `node "<testdrive server.js>" "<run folder>" --check` (the path to `server.js` is next to this guide). It also checks that every `prepared` and `previous` file exists in `files/`. Fix `steps.json` until it prints `testdrive: ok`, at most three attempts; if it still fails, start your reply with `testdrive: failed: <the error>`.

Then reply with no more than 10 lines:

- `testdrive: ok, N scenarios, M steps`;
- prepared: what you created, one line;
- restore and cleanup: the items you put into each, or "nothing";
- anything you could not prepare, and the step that covers it;
- what the code did not settle, and the step it concerns.
