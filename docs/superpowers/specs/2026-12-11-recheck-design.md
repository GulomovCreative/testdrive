# testdrive recheck

## Why

After a run the user asks for fixes. Checking them means either a whole new run or taking it on trust. `recheck` closes the loop: only what was broken, with what was seen last time next to it.

## What

`/testdrive recheck [run]` takes the named run, or the latest finished one, and builds a new run `.testdrive/<date>-recheck-<slug>/` from its `fail` and `issue` steps. Skipped and unchecked steps are left out: recheck is about fixes, a plain `/testdrive` covers the rest.

The rest is a new run: the stand is brought up, a helper prepares data and writes `steps.json`, the page opens, Finish brings a summary back.

## Decisions

- **Data is prepared again.** The old run's `restore`, and its `cleanup` if the user agreed, were applied after its Finish, so its data may be gone. The helper reads the old `steps.json` (its `prepared`, `restore` and `cleanup`) and recreates what the kept steps need.
- **Steps keep their ids and text.** The helper rewrites a step only when the fix changed the flow it describes.
- **`previous` on each step:** `{ "status": "fail", "comment": "...", "media": ["s2-1-....png"] }`. `status` is one of the four statuses; `comment` is optional text; `media` holds names inside the new run's `files/`, copied there from the old `media/`, so the run stands on its own. `--check` validates the shape and that the files exist.
- **Page:** the step body shows a "Before" block with the old status, comment and thumbnails.
- **Summary** gives each rechecked step a verdict: fixed (now pass), better (fail → issue), not fixed, worse (issue → fail), not rechecked.

## Approaches considered

- Copy the old steps with a server flag, no helper: rejected, the data would be missing.
- Reference old media across runs: rejected, the server serves only inside its run folder.
