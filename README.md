# testdrive

A Claude Code plugin for manual end-to-end checks of the feature you just built.

Run `/testdrive` in the session where you built the feature. Claude reads the session and the diff, brings up the stand, prepares the test data and files the steps need, writes test steps grouped by scenario (edge cases included) and opens a local page in your browser. The page lists what was prepared (addresses, logins, downloadable files), so the steps are only about checking. Drafts and data commands run in a helper agent, so the session stays readable. You go through the steps, mark each one as **Works**, **Works with issues** or **Broken** (or skip it), add comments, screenshots and videos, and leave general notes at the end. Press **Finish**, and the results come back into the same session: Claude looks at the screenshots, sums up what failed and proposes fixes.

## Requirements

- Claude Code
- Node.js (any LTS). No npm packages are installed.

## Install

Try it for one session:

```sh
claude --plugin-dir /path/to/testdrive
```

Install it for good (the repository is its own marketplace):

```sh
claude plugin marketplace add /path/to/testdrive
claude plugin install testdrive@testdrive
```

## Usage

| Command | What it does |
|---|---|
| `/testdrive` | New run for what was built in this session |
| `/testdrive only the checkout form` | New run limited to a part of it |
| `/testdrive recheck` | After fixes, repeat the steps that were broken or had issues in the latest finished run, with what you saw last time next to each |
| `/testdrive resume` | Reopen the latest unfinished run (also from a new session) |
| `/testdrive collect` | Summarize the latest run from disk, finished or not |

The command's full name is `/testdrive:testdrive`; typing `/testdrive` finds it.

Runs are stored in the project under test:

```
.testdrive/
  .gitignore              keeps runs out of git
  2026-12-11-1430-email-sign-in/
    steps.json            the steps and what was prepared for them
    files/                files the steps upload, offered for download on the page (in a recheck, also last time's screenshots and videos)
    results.json          your statuses, comments and general notes (saved as you go)
    media/                screenshots and videos
    asks/                 questions from Ask Claude and their answers
```

## The page

- Keys: `j`/`k` or arrows move between steps, `1` works, `2` works with issues, `3` broken, `s` skip, `c` comment, `o` open the step's link, `Esc` leaves a text field, `Ctrl+Enter` in a comment goes to the next step. Pressing the current status again clears it.
- Attach files with the button, by dropping them on a step, or by pasting from the clipboard.
- Everything is saved to the run folder as you go and to the browser's storage, so a reload loses nothing except a file that is still uploading. If the session was closed, run `/testdrive resume` and keep going.
- Light and dark themes follow the system, and the interface follows the browser's language (Russian or English); both can be switched in the bottom bar and are remembered.
- Finish refuses while files are still uploading, so an upload is never cut off.
- **Ask Claude** under every step: «Why?», «Is it a bug?», «Fix it», «Better way?» or your own question. It reaches the same session right away (no API key: a background `server.js --wait` ends when a question arrives, and Claude Code wakes the session), and the answer shows up under the step. «Copy prompt» puts the whole step into a prompt for another chat.

## How results get back

The page is served by a small Node server (`skills/testdrive/server.js`, built-in modules only) bound to `127.0.0.1`. Claude starts it as a background command. Finish writes `results.json` and stops the server, and Claude Code wakes the session when a background command ends.

The browser opens without taking focus where the system allows it: `open -g` on macOS; on Hyprland, `misc:focus_on_activate` is switched off for a moment around the open. Other Linux desktops and Windows may bring the browser to the front.

## Development

```sh
node --test skills/testdrive/
```

`skills/testdrive/fixture/` is a sample run for trying the page by hand:

```sh
mkdir -p /tmp/td/.testdrive/demo && cp -r skills/testdrive/fixture/. /tmp/td/.testdrive/demo/
node skills/testdrive/server.js /tmp/td/.testdrive/demo
```
