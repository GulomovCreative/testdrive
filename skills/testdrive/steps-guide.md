# Writing a testdrive run

You prepare a manual end-to-end check of a feature: test data, files, and the steps a person will go through on a page. The person only checks; everything a machine can do is yours.

Your prompt gives you the run folder, what was built and why, the focus, the language for the steps, and what is already running (addresses, logins, how to reach the data).

## 1. Read the change and take stock of it

`git diff HEAD` (no commits yet: `git diff` and `git diff --cached`; if your prompt names a base commit: `git diff <base>`, which includes what is not committed yet), new untracked files of the feature (`git status --short`), and the code they touch: the handlers the new pages call, the shared code that answers (layout, sign-in, errors). Understand what a user of this feature can now do, and what can go wrong.

Start with the facts a program can find: `node "<facts.js>" "<project root>" "<run folder>"` (`facts.js` is next to this guide; if your prompt names a base commit, add it as a third argument, or the committed part of the change is left out). It writes `<run folder>/facts.md`: every user-facing text, limit, comparison, rounding call, status or error code, UI state effect (`disabled`, `hidden`, `value = ''`, `confirm`, `beforeunload`), branch and route in the diff, with `file:line`. It matches patterns, so it is where your stock list starts, not all of it: read the code around each line and add what it missed. If it fails, say so in your report and take stock by hand.

Before writing any step, write down from the code a stock list of what the change does. It is your map; it does not go into `steps.json`. Open it with 2–4 lines under `Promises`: what the task promises, in your own words, one promise per line (`P1 …`); each is a requirement and ends, like every entry, with the steps that check it. Then:

- **Every text the person can see** that the change adds or uses: messages, hints, toasts, labels, button texts while busy, empty states, counters. Copy them exactly, character for character.
- **Every branch**: each validation and its message, each status code and error body of an endpoint, each `if` that shows, hides, disables or redirects. Note the order of checks when one input can fail several.
- **Every number**: limits (lengths, sizes, rows, items), page sizes, timeouts and delays, defaults. Note where each is enforced: in the browser (`maxlength`, `accept`, a disabled button), on the server, or both. A limit the browser enforces cannot be crossed by typing; a step says what the browser lets the person do, not the server's message. For each comparison (`<`, `<=`, `length >`), the value on the boundary that is still allowed and the first one outside; for each rounding (`Math.round`, `floor`, `ceil`, `toFixed`), an input whose exact result has a fraction.
- **Every combination**: where two or more conditions decide one result together (role × state of the record, discount × delivery threshold, filter × search), a small table of the combinations; each pair of values that changes the outcome gets at least one step.
- **Every state of a control**: each button, field or link whose `disabled`/`hidden` state or value the code changes: what it is initially, after the change that toggles it, after a successful send and after a failed one.
- **What is not there**: behaviour the intent makes you expect that the code does not have (no confirmation dialog, no trimming, no client-side check, no error handling for a failed request, no wrapping of long words in the CSS). Never write an `expect` for something that is not there. Ask the code each time: does every `fetch` have a `catch`? does the server check what the page checks? does every route of the feature check the role, or only some? is a comparison exact (`===`) where the intent implies case does not matter (emails, codes, search)? A gap the intent rules out (a unique email, an admin-only action) or one that crashes or loses data is a likely bug: a step expecting the task's behaviour and a line under "Likely bugs"; any other gap goes under "Not handled in code" (section 4).
- **Intent against code**: each sentence of what was built (your prompt) next to what the code does. Where they differ (a number, a case-insensitive check, an update that never happens), that is a likely bug.

Save the list as `<run folder>/inventory.md` (the page does not show it): one line per entry, ending with the step id that covers it (`→ s2-3`) or where it went in your report (`→ report: Not handled`). Every entry ends up in a step, or in your report with the reason it has no step. A behaviour the code has and no step covers is the most common miss.

- Every line of `facts.md` is traced: an entry with its step or report line, or listed in a last section `Not user-visible` with a few words why (a log text, an internal constant).
- Four checks that are missed most often, each a stock-list line when the code has it: a request without signing in (the status and text the code returns, for an API usually `401`); someone else's or a missing id (another team's or user's record, an id that does not exist: the code's `404` or `403`); the same value sent again (the same email, code or name a second time, exactly as before, not only with other case); the defaults a new form or list starts with (preselected options, empty fields, default page and page size, today's date).
- A behaviour the code settles while the intent says nothing about it (which fields a search looks in, whether accented letters match plain ones, a byte-order mark stripped from a file, what a counter counts) still gets a step that states what the code does. If it looks unintended, also name it in the report under "Not settled".
- Each branch gets its own input: one prepared file, record or value per check in the code (a file without the header row is a different branch from a file with the wrong separator, even when the message is the same), and one for each special case the code handles (BOM, a quoted field, an empty line).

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
- `login` goes on every step that starts under another account than the step before it, and on the first step that needs an account: `{ "as": "Manager", "user": "ann@example.com", "password": "secret", "signOut": "http://localhost:3000/logout" }`. The page shows it in the step, each value copied on click, so `do` names the account ("as the manager, open …") without repeating the login and password. `as` is the role in the steps' language. `url` of such a step is the sign-in page, unless the app returns to the page asked for after signing in. A step whose subject is typing on the sign-in form keeps its values in `do` and has no `login`. Neither has a step in a session that is already open (a second browser or private window, see the rule on rights and roles below): its `do` names that window. `user` is required, the rest is optional; `user` and `password` are plain values without backticks, the same as in `prepared`.
  `signOut` helps to leave the previous account; leave it out when nobody is signed in. Look in the project's code: an address, only when opening it with a plain `GET` signs out (a `POST`-only sign-out answers an error there), in the app the step uses, written in full with `http://` or `https://`; otherwise words for where the button is, with its text from the code: "avatar in the header → `Sign out`". Never add a sign-out route to the project for this.
- Every step needs `do` and `expect` text, every `prepared` item a `label`. Ids: unique, letters, digits and `-` only. `url` only for `http` and `https` addresses.

Rules for steps:

- A scenario is one user journey from start to result. Edge cases (empty fields, wrong input, network errors, double clicks, permissions, long text, empty lists, narrow screens) go in as their own scenarios or steps wherever the feature touches them. A short check on a page, account or filter that another scenario already covers is a step of that scenario, not a scenario of its own that leads back there.
- The run is one walk through the app, and the shortest one: order scenarios and steps the way the person moves through the app, not by the parts of the feature. Do everything one account sees before signing in as another, and everything on one page with one set of filters, dates and language before changing them or leaving; never send the person back to what they already left to check one more thing there. A journey that needs two accounts (one approves, the other sees the result) stays one scenario, placed where the walk switches between them.
- A step that changes what later steps see (window width, language, a setting) comes after the steps that need the old state. If some still do, the next step's `do` starts by changing it back ("switch back to English, then …"): part of that step, not a step of its own.
- A step is one action and one checkable result. `expect` names at most three things to look at, all in one place (each message, value, state or count is one thing; a `- ` list of values of one kind is one thing). Count them before you write the step; with a fourth, split the step in two or turn values of one kind into a `- ` list; more things or several places (three different forms) are several steps. A person must be able to tell at a glance whether it matches.
- Several values to compare in one place (fields, rows, labels) go in `expect` as a list, one per line starting with `- `, after a short lead-in line: `` "Rows in file order:\n- `Name: Ann`\n- `Total: 1234.50`" ``. Such a list counts as one thing to look at. Never run the values together with commas. Lines are separated by `\n` in the JSON string; only `expect` shows lines and lists, `do` and `prepared` are one line each.
- `expect` states the result to compare against; it never leaves the person to work out what the right result is ("see whether X contradicts Y", "an understandable message", "either A or B"). If the code does not settle what should happen, leave it out of `expect` and name it in your report.
- Every `expect` follows from code you read. The change is described by its intent; behaviour around it (defaults, what is preselected, existing labels) you check in the code before stating it, or leave out.
- Never a step for starting, installing, finding login details, creating data, or putting things back: that is done and listed in `prepared`, or goes into `restore` or `cleanup`.
- Texts in `expect` are copied from the code, in backticks, character for character (`Check the email format`, not "an invalid email message"). Never invent a message, a status code or an error body; if the code shows none, the step says so ("no message appears") or there is no step.
- Numbers in `expect` (counts, totals, page numbers) that depend on earlier steps: count them again from the prepared data and every earlier step that adds, deletes or restores something. Compute every expected number (sums, totals, percentages, counts after several steps, dates) with a short `node -e` that uses the code's own formula, or ask the running app or API; never in your head. When a count is easy to get wrong, give the change instead ("one more than before") or the visible rows.
- A step that tests robustness (double click, Enter instead of the button, Back) says exactly what the person sees: the button's state and text while busy (from the code), how many records appear, where the page ends up.
- A cancel (Esc, Cancel, closing a dialog): after a real change, expecting the old value back; a cancel on unchanged text passes even when it is broken. In general, a step must fail if its branch were broken (the filter ignored, the limit off by one): if it would still pass, change the input.
- A comparison or limit: one step with the value on the boundary that is still allowed and one with the first value outside it (`<= 20`: 20 and 21; free delivery `>= 3000`: 3000 and 2999), unless the browser makes the outside value impossible to enter (then that is the `expect`). A percentage or rounding: input data whose exact result has a fraction, so the direction the code rounds in shows, and the exact rounded number in `expect`.
- Each pair of conditions that changes the outcome (from the combinations in your stock list) is reached at least once; a value checked only together with one other value does not show its own effect.
- After an import or upload: the imported content read back where it is shown (a name with accented letters exactly as in the file), not only the count.
- A control whose state changes: its state in each step where it changes (initially, after the change, after success, after a failure), not only once.
- Each example the intent gives (a name, initials, a total) is reached from the prepared data in the plain state the intent describes, not only after other changes that alter the value.
- A list or table the feature shows: say which columns it has (name, email, role) and what its rows hold (each user with the email and role shown) in the step that first shows it to each role that sees it; headers alone are not enough. A text that changes with the role: one `expect` per role the code tells apart.
- State that should survive a reload (page number in the address, a ticked box, a filter): the step's `do` reloads, and the `expect` says what is still there.
- After an action that changes stored state (cancel, delete, save, change a role), a step reads the same object back (a reload of that page, a `GET` of that id) and the `expect` says the new state; a read of another object does not count.
- A change to someone's rights or role: check it in a session that person already has open (a second browser or private window signed in before the change), with no new sign-in, and say what that open session now can or cannot do.
- A message that disappears by itself: say after how long (from the code's timeout). An empty state: say everything the code hides or shows with it (counter, pager, buttons).
- Edge cases (narrow screen, long text, double click, network down, console errors, Back after sign-out) get a step only when the code handles that case, and the `expect` says what that code does. When the code has no handling for it (no `catch` around a request, no `overflow-wrap` in the CSS, a button that is never disabled), do not write a step that expects good behaviour: put it in your report under "Not handled in code" with the place in the code. The exception is a case the intent asks for: then it is a likely bug (next rule).
- Where the code contradicts the intent from your prompt, or breaks on an input the feature accepts (a 500 or an uncaught error, data lost), write the step with the intended behaviour as `expect`, and list it in your report under "Likely bugs" with `file:line`. Only these steps may expect something the code does not do. A missing check that does not crash or lose data (a wrong type accepted, no length check on the server) goes under "Not handled in code", without a step that expects a refusal.
- A time window in the code (edit for 15 minutes, a link valid for an hour, a lock for 5 minutes): never skip it as "needs waiting". Prepare a record just inside the edge (created 14 minutes ago, written straight into the data with its time) so the person waits at most a minute or two, and say in the step how long to wait and what changes after it.
- Never a step that waits for a time of day on the real clock ("wait until 08:37"): if the project can pin its clock (a seed, an env variable, a time in the data), pin it in the preparation; otherwise place the data relative to now.
- A state that takes many repeated actions to reach (an empty list after deleting eight rows, page 3 of a long list): prepare it and list it in `prepared`; the person does the action once.
- Name the prepared data in the step ("add `Ibuprofen 200 mg` to the cart"), so the person never has to invent or look for it.
- Steps about appearance ("nothing overlaps on a narrow screen") only when the CSS settles the result (a media query, `flex-wrap`, `overflow-x: auto`, `overflow-wrap`); name that rule to yourself before writing the step. With no such rule, "no horizontal scrolling" or "all buttons visible" is a guess: leave it out or put it under "Not settled".
- Add `url` when a step starts on a specific page.
- About 25 steps or fewer: fewer, but meaningful. `--check` warns above 25; then merge steps on the same page or cut the ones that catch the same thing, never entries of your stock list without a report line (not in a recheck: keep every listed step). A short extra check fits into a neighbouring step's `do` ("…, then reload the page") as long as its `expect` stays within three things.

## Recheck

If your prompt names a source run, you are repeating some of its steps after fixes. Sections 2–4 still apply, with these differences:

- Instead of section 1, read the source `steps.json` and `results.json`, and the commits or changes made since then for the fixes.
- Keep only the steps your prompt lists, with their scenario, `id`, `do`, `expect`, `url` and `login`. Then set `login` again for the steps in their final order, by the rule in section 3: a kept step that now starts under another account gets the `login` of the source step that switched to it (an older run has none: take it from `prepared`), one that no longer does loses it, and the first has no `signOut`. Rewrite a step only where the fix changed the flow it describes. Keep the source order unless it sends the person back and forth; then reorder scenarios, and steps within a scenario, by the walk rules in section 3; a step never moves to another scenario. If a kept step changes something later kept steps depend on and the step that changed it back was not kept, the next kept step's `do` starts by changing it back. Drop scenarios left with no steps. Copy the source's `"tour": true` if it has it. `title` is the source title marked as a recheck, in the steps' language; `summary` says what was fixed since the source run.
- Prepare the data again: the source's `restore`, and its `cleanup` if the user agreed, were applied after it finished, so settings may be back and records gone. Reuse what is still there; copy the source `files/` your steps still need.
- For each kept step, copy its media from `<source>/media/` into `<run folder>/files/` and add what was seen before:

  ```json
  "previous": { "status": "fail", "comment": "500 in the console", "media": ["s2-1-1765464800000-c3d4.png"] }
  ```

  `status` and `comment` come from the source `results.json`; `media` lists the same files by bare name inside `files/` (drop the `media/` prefix). A source file that is missing: leave it out and say so in your report. The page shows this block above the status buttons.

## 4. Check and report

Run `node "<testdrive server.js>" "<run folder>" --check` (the path to `server.js` is next to this guide). It also checks that every `prepared` and `previous` file exists in `files/`. Fix `steps.json` until it prints `testdrive: ok`, at most three attempts; if it still fails, start your reply with `testdrive: failed: <the error>`. Then deal with each `warning` line:

- `step …: expect looks like N things`: that `expect` almost surely holds more than three things. Split the step or drop the least useful check (the count is rough, so one leftover warning on a step you recounted by hand is fine).
- `inventory.md quotes …`: your stock list points a page text to a step that does not mention it. Add it to the step, or point the line to the report if it really has no step.
- `facts.md: … is in the change but no step, inventory line or report line mentions it`: trace it, or list it under `Not user-visible`.
- `step …: quoted … is not in the code`: copy the text again from the code, character for character.

Before that, go through `inventory.md` once more: every entry points to a step that really says it, or to a line in the report. Then read every `expect` once more and count what it asks the person to look at; rewrite any with four or more things. Count strictly: "5 rows, the first …, the last …, total …" is four things, and "no dialog appears" or "the field keeps its value" is a thing too.

Write your report to `<run folder>/report.txt` (`--check` and the reviewer read it), then reply with the same text, no more than 15 lines, in this order (leave out a heading with nothing under it):

- `testdrive: ok, N scenarios, M steps`;
- prepared: what you created, one line;
- restore and cleanup: the items you put into each, or "nothing";
- Likely bugs: where the code contradicts the intent or breaks, with `file:line` and the step that will show it;
- Not handled in code: edge cases the code has no handling for, with `file:line`, and no step;
- Not settled: what neither the code nor the intent decides, and the step it concerns, if any;
- anything you could not prepare, and the step that covers it.

## Before you finish

Before the final `--check` and your reply, go through these once more; they are the rules broken most often:

- Every `expect`: at most three things, counted strictly; a fourth is another step.
- Every text in `expect` is copied from the code, in backticks, character for character, with no `…` inside.
- Every `facts.md` line and every `Promises` line is traced in `inventory.md`.
- Every comparison and limit: the allowed boundary value and the first one outside; every rounding on a fractional result.
- Every number recomputed with `node -e` in the order of the steps.
- Sign-in missing, someone else's or a missing id, the same value again, the defaults: each has a step where the code handles it.
- No step makes the person wait for a time of day on the real clock; set the clock or the data's times in the preparation instead.
- No two steps check the same branch, and the person is never sent away from a page and back to check one more thing.
