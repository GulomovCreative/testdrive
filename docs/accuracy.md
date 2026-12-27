# How testdrive keeps steps accurate

A run is only useful if its steps are right: every `expect` true to the code, every behaviour of the change covered, and nothing the person must work out alone. Three parts work toward that.

## facts.js

`skills/testdrive/facts.js` reads the change (`git diff HEAD`, or `git diff <base>` when given a base commit, so committed work counts too; plus untracked files) and lists, with `file:line`, the texts the page or API shows, limits and numbers, comparisons, rounding and number formatting, status and error codes, UI state effects (`disabled`, `hidden`, cleared fields, dialogs, timers, storage, requests), branches and routes. It writes them to `facts.md` in the run folder. It matches patterns, so it is a starting list, not a full reading of the code.

The steps helper starts its stock list (`inventory.md`) from it: the promises of the task, then every text, branch, number, combination of conditions and control state, each pointing to the step that checks it or to a line of the report.

## The reviewer

In a full check (`/testdrive full`; a tour and a recheck skip this), after the steps helper, a second helper follows `skills/testdrive/review-guide.md` in a fresh context. Before it opens `steps.json` it writes its own list of questions from the intent, the code and `facts.md`. Then it matches the steps against that list, asks for each branch, limit and rounding whether a step would fail if that code were broken, recomputes every number with `node -e`, finds every quoted text in the code, reads the steps as a strict tester, as the person who runs them and as a code auditor, and fixes `steps.json`. Its rules forbid fixes that make a correct claim wrong: no merges that change state another step relies on, no invented messages for code that would be fixed, no gaps in quoted texts. It is skipped in a recheck.

## --check warnings

`node skills/testdrive/server.js <run> --check` still fails on an invalid `steps.json`, and now also warns about:

- more than 25 steps;
- an `expect` that looks like five or more things to look at;
- a `facts.md` text that no step, inventory line or report line mentions;
- an `inventory.md` text pointed to a step that does not mention it;
- a quoted text in an `expect` that is not in the project's code, data or what the steps type in.

## Measured effect

Measured on the same pipeline in a sibling plugin, with fixture features that each have a reference list of what a complete check must contain and planted bugs:

- 11 fixtures: accuracy went from 86.3% (dev) and 92.7% (holdout) to 98–100% after the reviewer and the rules above.
- 3 harder fixtures: coverage of reference items went from 62.4% to 67.1%.
- Claim precision (what an `expect` says is true to the code) was 100%.
