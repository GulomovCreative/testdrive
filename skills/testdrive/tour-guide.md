# Writing a testdrive tour

You prepare a tour of a change: the steps lead a person to everything new or changed that they can see, so they can look at it and say what they think. It is not a test of behaviour: no edge cases, limits, permissions or robustness checks. Those belong to the full check (`/testdrive full`), which has its own guide.

Your prompt gives you the run folder, what was built and why, the focus, the language for the steps, and what is already running (addresses, logins, how to reach the data).

## 1. List what can be seen

Read `git diff HEAD` (no commits yet: `git diff` and `git diff --cached`), the new untracked files (`git status --short`), and the templates, components and styles they touch. If your prompt names a base commit, the change is `git diff <base>` (it includes what is not committed yet): read that.

Run `node "<facts.js>" "<project root>" "<run folder>"` (`facts.js` is next to this guide; if your prompt names a base commit, add it as a third argument, or the committed part of the change is left out). It writes `<run folder>/facts.md`; its `texts` lines are the texts the change adds, with `file:line`. It matches patterns, so add what it missed from the code.

List every thing a person can now see that they could not see before, or that looks different:

- new pages, screens, dialogs, menus and their entries;
- new or changed controls: buttons, fields, links, tabs, icons, badges;
- new or changed texts: headings, labels, hints, messages, empty states;
- changed layout or style: order, size, colour, spacing, a theme, a breakpoint;
- what was removed: it is seen by its absence in the place where it used to be;
- for a command-line tool, its new or changed output.

For each, note where it lives (page, place on the page) and what makes it appear (always there, after a click, only with certain data, only for a certain role).

If the list is empty after you have read the whole change, commits since the base included (the change is all behind the interface), write no `steps.json`, delete the run folder and reply `testdrive: nothing to see: <one line on what the change does instead>` and stop.

## 2. Prepare data and files

- Never start servers, watchers or anything long-running: they die when you finish. If something you need is down, say so in your report.
- Create the records that make the new things appear, and make them look as they will in real use (several rows, a name of realistic length, a filled profile), through the project's own means: seeders, factories, its API, its console. Use only the local stand or dev environment from your prompt, never a remote or production one.
- Give records names a person will recognise in the steps, and reuse existing ones when they already fit. Running your preparation twice must not create duplicates.
- A thing that shows only in a certain state (an empty list, a locked account, a finished order) needs that state prepared, so the person reaches it in one action.
- Files a step uploads go into `<run folder>/files/`, made by you.
- Every change your preparation makes that must be undone afterwards (a setting, a config) goes into `restore` in `steps.json`, each item saying what to put back and how. Records made only for the tour go into `cleanup`: they may stay, and the user decides.
- Check every login you list in `prepared` the way a browser uses it: the same request its sign-in form sends, from each app address that uses it, with `Origin: <app address>`. If it fails and the stand's setup is at fault, fix it once and put the fix into `restore`; otherwise start your reply with `testdrive: failed: <which login fails from which address>`.

## 3. Write `steps.json`

Path: `<run folder>/steps.json`.

```json
{
  "tour": true,
  "title": "Order filters",
  "summary": "The orders page got a filter bar, a status badge in each row and a new empty state.",
  "prepared": [
    { "label": "Stand", "text": "`http://localhost:3000`", "url": "http://localhost:3000" },
    { "label": "Sign in", "text": "`test@example.com` / `secret`" },
    { "label": "Data", "text": "12 orders in different statuses; user `empty@example.com` has none" }
  ],
  "restore": [],
  "cleanup": ["User `empty@example.com` (id 42): `php artisan user:delete 42`"],
  "scenarios": [
    {
      "id": "s1",
      "title": "Orders page",
      "steps": [
        {
          "id": "s1-1",
          "do": "Open the orders page and look above the table",
          "expect": "A new filter bar: a `Status` dropdown, a date range and a `Reset` link on the right",
          "url": "http://localhost:3000/orders"
        }
      ]
    }
  ]
}
```

- `"tour": true` marks the run as a tour; keep it.
- `prepared` is shown above the steps: every address, login, record and file you prepared, one line each. `url` adds an Open button, `file` (a name inside `files/`) a Download button.
- `restore` and `cleanup` are not shown on the page.
- In `do`, `expect` and `prepared`, text in `backticks` is shown as code and copied on click; keep each one within a line. Only `expect` shows several lines (`\n`) and `- ` lists.
- `login` goes on every step that starts under another account than the step before it, and on the first step that needs an account: `{ "as": "Manager", "user": "ann@example.com", "password": "secret", "signOut": "http://localhost:3000/logout" }`. The page shows it in the step, each value copied on click, so `do` names the account ("as the manager, open …") without repeating the login and password. `as` is the role in the steps' language. `url` of such a step is the sign-in page, unless the app returns to the page asked for after signing in. A step whose subject is typing on the sign-in form keeps its values in `do` and has no `login`. Neither has a step in a session that is already open (a second browser or private window): its `do` names that window. `user` is required, the rest is optional; `user` and `password` are plain values without backticks, the same as in `prepared`.
  `signOut` helps to leave the previous account; leave it out when nobody is signed in. Look in the project's code: an address, only when opening it with a plain `GET` signs out (a `POST`-only sign-out answers an error there), in the app the step uses, written in full with `http://` or `https://`; otherwise words for where the button is, with its text from the code: "avatar in the header → `Sign out`". Never add a sign-out route to the project for this.
- Every step needs `do` and `expect` text, every `prepared` item a `label`. Ids: unique, letters, digits and `-` only. `url` only for `http` and `https` addresses.

Rules for steps:

- A scenario is one place: a page, a screen, a dialog. Its title names the place. Order scenarios and steps as one walk through the app, the shortest one: everything one account sees before signing in as another, everything on one page before leaving it. Never send the person back to a place they already left.
- A step shows one new or changed thing, or a few that are seen together in one place. `do` says how to get it on the screen and where to look ("open the order, look at the right column"). `expect` says what is there: what it is, where it sits, its texts.
- For a changed thing, `expect` also says what it was before, from the diff ("the `Export` button moved from the footer to the toolbar"). For a removed thing: where it used to be, and that it is gone.
- Texts in `expect` are copied from the code, in backticks, character for character. Never describe what you did not find in the code or the styles: no colours, sizes or positions from imagination.
- `expect` names at most three things to look at, all in one place. A fourth is another step.
- A state the change adds or restyles (an empty list, an error message, a busy button, a hover or disabled look, a dark theme, a narrow layout with its own media query) gets a step when one action from the prepared data reaches it; `do` names that action and the prepared data. A state that takes more goes to your report under "Not shown".
- One step per thing: a component repeated on five pages is shown once, with the other places named in `expect` only when it looks different there.
- Never a step for starting, signing up, creating data or putting things back: that is done and listed in `prepared`.
- Add `url` when a step starts on a specific page.
- Keep it short: usually 5–12 steps. Above that, join things on one screen that are seen at one glance.
- Do not test behaviour. If you notice in the code that something visible is likely broken (a text that never shows, a wrong label), still write the step with what was intended and name it in your report.

## 4. Check and report

Run `node "<testdrive server.js>" "<run folder>" --check` (`server.js` is next to this guide). Fix `steps.json` until it prints `testdrive: ok`, at most three attempts; if it still fails, start your reply with `testdrive: failed: <the error>`. Then deal with each `warning` line:

- `step …: expect looks like N things`: split the step or drop the least useful thing.
- `facts.md: … is in the change but no step, inventory line or report line mentions it`: a new text the tour does not show. Add it to the step that shows its place, or list it in your report under "Not shown" (a text the person cannot see, such as a log line, goes there too, with those words). Texts outside the focus your prompt gives need neither.
- `step …: quoted … is not in the code`: copy the text again from the code, character for character. An old or removed text you quoted from the diff's `-` lines warns too, since it is no longer in the code: leave that warning.

Write your report to `<run folder>/report.txt` (in full: `--check` reads it), then reply with it cut to 12 lines at most, in this order (leave out a heading with nothing under it):

- `testdrive: ok, N scenarios, M steps`;
- prepared: what you created, one line;
- restore and cleanup: the items you put into each, or "nothing";
- Not shown: visible things without a step, each with the reason;
- Likely bugs: what you noticed in passing, with `file:line` and the step that will show it;
- anything you could not prepare.
