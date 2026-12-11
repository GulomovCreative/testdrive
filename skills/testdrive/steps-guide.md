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
- Note every change the steps make that should be undone afterwards (a setting switched off, a store type changed): it goes into `restore` in `steps.json`, each item saying what to put back and how.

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

- `prepared` is shown above the steps: every address, login, record and file you prepared, one line each. `url` adds an Open button, `file` (a name inside `files/`) a Download button; if both are set, only Open is shown. Text in `backticks` is shown as code and copied on click.
- `restore` is not shown on the page; whoever started the run puts these back after Finish.
- Every step needs `do` and `expect` text, every `prepared` item a `label`. Ids: unique, letters, digits and `-` only. `url` only for `http` and `https` addresses.

Rules for steps:

- A scenario is one user journey from start to result. Edge cases (empty fields, wrong input, network errors, double clicks, permissions, long text, empty lists, narrow screens) go in as their own scenarios or steps wherever the feature touches them.
- A step is one action and one checkable result. Several things to look at in one place are fine in one `expect`; several places (three different forms) are several steps.
- Never a step for starting, installing, finding login details, creating data, or putting things back: that is done and listed in `prepared`, or goes into `restore`.
- Name the prepared data in the step ("add `Ibuprofen 200 mg` to the cart"), so the person never has to invent or look for it.
- Steps about appearance ("nothing overlaps on a narrow screen") are welcome when the feature changes the interface.
- Add `url` when a step starts on a specific page.
- About 25 steps or fewer: fewer, but meaningful.

## 4. Check and report

Run `node "<testdrive server.js>" "<run folder>" --check` (the path to `server.js` is next to this guide). It also checks that every `prepared` file exists in `files/`. Fix `steps.json` until it prints `testdrive: ok`, at most three attempts; if it still fails, start your reply with `testdrive: failed: <the error>`.

Then reply with no more than 10 lines:

- `testdrive: ok, N scenarios, M steps`;
- prepared: what you created, one line;
- restore: the items you put into `restore`, or "nothing";
- anything you could not prepare, and the step that covers it.
