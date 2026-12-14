<div align="center">

<img src=".claude-plugin/icon.png" width="88" alt="">

# testdrive

**Hand-test what you just built. The results land back in the session.**

A Claude Code plugin that turns the feature from your session into a checklist page, lets you click through it, and hands what you found straight back to Claude.

[![Tests](https://github.com/GulomovCreative/testdrive/actions/workflows/test.yml/badge.svg)](https://github.com/GulomovCreative/testdrive/actions/workflows/test.yml)
[![Version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FGulomovCreative%2Ftestdrive%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version&color=0b7285)](https://github.com/GulomovCreative/testdrive/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-d97757)](https://code.claude.com/docs/en/plugins)
![Dependencies: none](https://img.shields.io/badge/dependencies-none-2f9e44)

**[Website](https://gulomovcreative.github.io/testdrive/) · [Try the live demo](https://gulomovcreative.github.io/testdrive/demo/)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
  <img src="docs/images/hero-light.png" alt="A testdrive run: a step marked With issues, with a comment and an attached screenshot">
</picture>

</div>

## Why

Some bugs only show up when a person clicks through the feature, after the tests have passed and the diff looks fine. Finding them by hand means writing steps, setting up test data and then describing to the agent what went wrong. testdrive writes the steps, prepares the data and hands your findings to Claude, so you only do the clicking.

## How it works

1. Run `/testdrive` in the session where you built the feature.
2. Claude reads the session and the diff, brings up the stand, creates test users and files, and writes steps grouped by scenario, edge cases included.
3. A page opens in your browser. You go through the steps and mark each one as Works, With issues or Broken, adding comments, screenshots and videos where they help.
4. You press Finish, and the results come back into the same session. Claude looks at your screenshots, sums up what failed and proposes fixes.
5. After the fixes, `/testdrive recheck` repeats only the steps that failed, with what you saw last time next to each.

Drafts and data commands run in a helper agent, so your session stays readable.

## Install

```sh
claude plugin marketplace add GulomovCreative/testdrive
claude plugin install testdrive@testdrive
```

### Requirements

- Claude Code
- Node.js, any LTS. Nothing is installed from npm.
- A browser. The page is plain HTML served locally.
- Linux, macOS or Windows. On Windows and on Linux desktops other than Hyprland, the browser may jump to the front when the page opens.

## Usage

| Command | What it does |
|---|---|
| `/testdrive` | New run for what was built in this session |
| `/testdrive only the checkout form` | New run limited to a part of it |
| `/testdrive recheck` | After fixes, repeat the steps that were broken or had issues in the latest finished run, with what you saw last time next to each |
| `/testdrive resume` | Reopen the latest unfinished run (also from a new session) |
| `/testdrive collect` | Summarize the latest run from disk, finished or not |

The command's full name is `/testdrive:testdrive`; typing `/testdrive` finds it.

## The page

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/top-dark.png">
  <img src="docs/images/top-light.png" alt="The top of a run: title, status counts, prepared logins and files, and the first scenarios">
</picture>

- The Prepared block lists what Claude set up: addresses, logins and files to download. The steps themselves are only about checking.
- `j`/`k` or `↑`/`↓` move between steps. `1` marks works, `2` with issues, `3` broken and `s` skip. `c` opens the comment, `o` opens the step's link, `Esc` leaves a text field and `Ctrl+Enter` in a comment goes to the next step. Pressing the current status again clears it. The keys also work on non-Latin layouts.
- To attach a file, use the button, drop it on a step or paste it from the clipboard. The general notes at the end take files the same way; a paste goes to them when you used them last. Click a screenshot or video to open it full screen. `←`/`→` page through every attachment, last time's included, and `Esc` closes the viewer.
- Everything is saved to the run folder as you go and to the browser's storage, so a reload loses nothing except a file still uploading. If the session was closed, run `/testdrive resume` and keep going. Finish waits for uploads to complete.
- **Ask Claude** under every step: «Why?», «Is it a bug?», «Fix it», «Better way?» or your own question. It reaches the same session right away (no API key: a background `server.js --wait` ends when a question arrives, and Claude Code wakes the session), and the answer shows up under the step. «Copy prompt» puts the whole step into a prompt for another chat.
- Light and dark themes follow the system. The interface follows the browser's language (English or Russian). Both can be switched in the bottom bar and are remembered.

## Where runs live

Runs are stored in the project under test and are kept out of git:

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

## Privacy

Everything stays on your machine. The page is served by a small Node server (`skills/testdrive/server.js`, built-in modules only) bound to `127.0.0.1`, and the plugin sends nothing anywhere. Your results reach Claude the same way the rest of your session does.

## How results get back

Claude starts the server as a background command. Finish writes `results.json` and stops the server, and Claude Code wakes the session when a background command ends.

The browser opens without taking focus where the system allows it: `open -g` on macOS; on Hyprland, `misc:focus_on_activate` is switched off for a moment around the open.

## Development

```sh
node --test skills/testdrive/
```

`skills/testdrive/fixture/` is a sample run for trying the page by hand:

```sh
mkdir -p /tmp/td/.testdrive/demo && cp -r skills/testdrive/fixture/. /tmp/td/.testdrive/demo/
node skills/testdrive/server.js /tmp/td/.testdrive/demo
```

Issues and pull requests are welcome.

## License

[MIT](LICENSE)
