# Chrome Web Store listing

What to paste into the Developer Dashboard, field by field. Check it against the extension before each release.

## Package

```sh
cd extension && zip -r ../testdrive-extension.zip . -x '*.test.js'
```

Raise `version` in `extension/manifest.json` for every upload.

## Store listing

- Category: Developer Tools
- Language: English
- Screenshots: `screenshot-1.png`, `screenshot-2.png`
- Small promo tile: `tile.png`
- Homepage URL: https://gulomovcreative.github.io/testdrive/
- Support URL: https://github.com/GulomovCreative/testdrive/issues

Description:

```
Check the feature you just built without leaving its page. The testdrive checklist sits in the browser's side panel, next to your app.

This extension is a companion to testdrive, a free and open source plugin for Claude Code. It does nothing without the plugin. In your session, /testdrive writes the steps, prepares test data and starts a checklist on your own computer. The extension shows it in the side panel:

• The panel finds the run by itself, and a new run comes in on its own.
• Mark each step as working, with issues or broken, write a comment, attach a screenshot.
• Links of the steps open in one tab, in a tab group of the run. Finish closes the group and leaves the tabs outside it open.
• When several runs are going, pick one from the list at the top.
• Press Finish, and the results go back to your Claude Code session.

Everything stays on your computer: the extension talks only to 127.0.0.1 and localhost and sends no data to anyone.

Install the plugin first:
claude plugin marketplace add GulomovCreative/testdrive
claude plugin install testdrive@testdrive

Then open the side panel with the testdrive icon in the toolbar.

testdrive is an independent project, not made or endorsed by Anthropic.
```

## Privacy practices

- Single purpose: Show the checklist of a testdrive run, served from the user's own computer, in the side panel next to the app being checked.
- `sidePanel`: The checklist is shown in the side panel. That is the whole interface of the extension.
- `tabGroups`: Tabs opened for a run are kept in a tab group named after it. The permission is used only to give the group that name. Links reuse the group's tab, and Finish closes the tabs in the group.
- Host permission `http://127.0.0.1/*`, `http://localhost/*`: The checklist is served by a program on the user's computer. The extension finds it on these addresses, shows it, and finds the tab a run's page is in, to send it to the app being checked. No other sites are requested.
- Remote code: No. The checklist is a page of the user's own local server in an iframe. It has no access to extension APIs and can only ask for an http(s) link to be opened in the run's tab group, or for that group to be closed.
- Data usage: tick nothing. No user data leaves the computer.
- Privacy policy: https://gulomovcreative.github.io/testdrive/privacy.html

## Test instructions

```
No account is needed. Node.js and git are required to run a sample checklist.

1. git clone https://github.com/GulomovCreative/testdrive && cd testdrive
2. mkdir -p /tmp/td/.testdrive/demo && cp -r skills/testdrive/fixture/. /tmp/td/.testdrive/demo/
3. node skills/testdrive/server.js /tmp/td/.testdrive/demo --no-open
4. Press the testdrive icon in the toolbar. The side panel shows the sample checklist within a few seconds (its steps are in Russian, the interface follows the browser's language).
5. Press the Open button of the first step. A tab group named after the run appears with that address (nothing runs there, so Chrome shows an error page). Press Open next to the first item above the steps: the same tab is reused.
6. Mark a step, then press Finish twice. The tab group closes and the server stops.
```
