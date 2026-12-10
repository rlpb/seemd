# Contributing to SeeMD

Thanks for taking a look. Bug reports with a sample document attached are the most useful thing you can send.

## Getting set up

SeeMD builds with what ships with Windows 10 and 11, plus Node.js for the build scripts. No Visual Studio, no SDK.

```powershell
git clone https://github.com/rlpb/seemd
cd seemd
.\build\fetch-deps.ps1   # npm packages as locked + the WebView2 SDK, checked against its SHA-256
.\build.ps1              # -> dist\SeeMD.exe
.\tests\smoke.ps1        # starts the program and checks it, exits 1 on any failure
```

`fetch-deps.ps1` is needed once. After it, the build works offline.

## How it is built

- **Native host:** `src\SeeMD.cs`, WinForms and WebView2, compiled by the C# 5 compiler of .NET Framework 4.x
  (`%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe`). C# 5 syntax only: no `?.`, no `=>` members, no string
  interpolation, no `out var`.
- **Page:** `web\index.html`, `web\app.js`, `web\app.css`. The libraries come from `build\deps` and are copied into
  `web\vendor` at build time. `build\inline-page.js` writes the shipped `index.html` with its styles and start-up
  scripts inline (allowed by hash in the CSP), so the first paint needs one response.
- **Version:** the first line of `VERSION` is the only place it lives. The build turns it into assembly attributes
  and the `…` menu shows it. A release tag has to match it.
- **Packages:** `.\package.ps1` writes the portable zip, the installer and `SHA256SUMS.txt` into `release\`.
  `-PortableOnly` skips the installer, which is what releases use until the installer has been tested.
- **Licences:** `build\notices.js` collects the licence of every shipped component into `THIRD-PARTY-NOTICES.txt`.

## Running the tests

- `tests\smoke.ps1` is the one with a verdict. It starts the real program, lays out the samples, checks KaTeX and
  Mermaid, opens a hostile document and checks that nothing in it runs, and exits 1 if any check fails. CI runs it
  on every push and before every release.
- The other scripts drive the real program and print what they observe, for a person to read:
  `.\tests\run.ps1`, `-Keys` for the two that type keys (do not touch the PC meanwhile), `-Only <name>` for one,
  `-Gallery` for pictures of every state and animation.
- Every test sets `SEEMD_DATA` to a throw-away profile and closes only the instances it started with
  `--snapshot-dir`. Never start the program in a test without `SEEMD_DATA`: it would overwrite your real settings.
- `SeeMD.exe --snapshot-dir=<dir>` runs any script dropped there as `cmd-0.js` inside the page and writes the result
  to `cmd-0.out`. `window.seemdMock` exposes internals. `seemdMock.send({t:'dbg', burst:'name', n:'14'})` saves
  consecutive pictures of the page, because animations are judged frame by frame, not from their end state.
  `PrintWindow` cannot capture WebView2.

Known traps: Windows PowerShell 5.1 reads a script without a byte order mark as ANSI, so scripts with accented text
must be UTF-8 with BOM. `ConvertFrom-Json` fails on the language files (keys that differ only by case): use Node.
SendKeys fails with "Access denied" when another window takes the foreground: run the test again before blaming the
program. Start-up times double on battery: compare variants in the same session.

## Languages

Italian is the source language of the interface, in the code: `T('…')` in `web\app.js`, `L.T("…")` in the host,
plain markup through `localize()`. `web\i18n\<code>.json` maps each Italian text to its translation, for 15 more
languages. After adding or changing a text, run `node build\i18n.js` and translate the new keys in every file.
`--strict` fails on an incomplete language, and CI runs it.

The translations were produced with language models and checked only mechanically. Corrections from native
speakers are very welcome.

## House rules

**Security rules stay.** A document is content, never code. The sanitizer drops `data-*` attributes (the app finds its
own buttons by them), `name`, and ids equal to an app element's id (renamed `doc-…`). `\\server\share` resources and
links are refused unless the document was opened from that server, because they would leak the Windows sign-in. A
link opens another program only for an allowlist of extensions. Navigation away from `index.html` is cancelled. A
change to any of these needs a test in `tests\smoke.ps1` or `tests\security.ps1`.

**Nothing runs in the background, and there is never a console window.** Resident mode exists only when the user
switches on "Instant opening".

**Things that were hard to get right, do not undo them:**

- *The top of the window.* The fade under the toolbar is a plain gradient. A blurred, masked full-width layer there
  showed, rarely and on a weak graphics driver, a triangle like a folded page corner. The window also blocks the
  classic caption repaint (`WM_SETTEXT`, `WM_SETICON`, `WM_NCUAHDRAW*`), a known source of artefacts in frameless
  windows.
- *View Transitions.* A permanent `view-transition-name` switches off `backdrop-filter` in the element's glass
  children, so names are applied only under `html.vt-layout` / `html.vt-swap`. Every floating element is a layer with
  `view-transition-class: ui` and `z-index: 1`, and glass becomes flat (`--glass-flat`) while a transition runs. A
  document that arrives or leaves does not fade, because two texts would show through each other.
- *Theme change* is a clip-path reveal of one flat picture with CSS transitions off. Never crossfade light and dark:
  text and background meet at the same grey.
- *Zoom* is CSS `zoom` applied on every frame of the gesture, with the block under the pointer pinned and far blocks
  frozen with `content-visibility`. Touchpad pinch needs `IsPinchZoomEnabled = true`.
- *Rendering is incremental* per top-level block. Raw HTML that opens an element in one block and closes it in
  another is kept as one unit (`htmlBalance`). Re-measure a 15,000-line document after touching `renderSync`.
- *App logic never waits on an animation or a frame*, because a hidden window produces none: every transition has a
  watchdog.
- *Start-up:* the floor is the WebView2 engine, about 1.1 to 1.3 s to text on mains power. The window is shown only
  when the text is laid out. Extra browser switches were measured and made it worse.
- *Recovery:* if the browser engine dies (seen after a graphics-driver reset), `App.RestartBrowser` recreates it and
  reopens the documents. A stray exception is logged, not fatal.

**The look is settled.** Fully rounded bars and buttons, full screen in the middle of the window buttons. Visual
changes are welcome when they fix something, not as a redesign.

**No new runtime dependency without a reason** in the pull request. Bumps of the pinned packages go through
`build\deps\package.json` and its lock file. The WebView2 version and SHA-256 are pinned in `build\fetch-deps.ps1`.

## Porting

The page is portable. The host is Windows-only. A port needs a native shell per system that speaks the message
protocol of `MainWindow.OnMessage` / `receive()` in `web\app.js`, serves `https://app.seemd/` (the page) and
`https://doc.seemd/<path>` (local files), and applies the same safety rules.

## Pull requests

Describe what changes and how you tested it, with the output of `tests\smoke.ps1`. Visual changes need pictures in
light and dark. By contributing you agree that your contribution is released under the Apache License 2.0.
