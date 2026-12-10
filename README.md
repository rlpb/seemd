<div align="center">

<img src="docs/hero.jpg" alt="SeeMD: a lone # turning, step by step, into a formatted page" width="820">

# SeeMD

**A small, fast Markdown reader and editor.**
Formulas, diagrams and code drawn properly, in a quiet window that gets out of the way.

[![CI](https://github.com/rlpb/seemd/actions/workflows/ci.yml/badge.svg)](https://github.com/rlpb/seemd/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/rlpb/seemd?display_name=tag&sort=semver)](https://github.com/rlpb/seemd/releases/latest)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-black.svg)](LICENSE)
[![Windows 10 and 11](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-lightgrey.svg)](#download)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-support-FF5E5B?logo=kofi&logoColor=white)](https://ko-fi.com/rlpb_)

[See it](#see-it) · [Download](#download) · [Features](#features) · [Safety](#safety) · [FAQ](#faq) · [Italiano](README.it.md)

</div>

<p align="center">
  <img src="docs/reading.png" alt="SeeMD showing a document with an outline sidebar, a formula and a flowchart" width="900">
</p>

---

## The problem

On Windows a `.md` file opens in Notepad, or in a code editor that shows the source. Rendering it properly usually
means a browser extension, a full note-taking app that wants to own your folders, or an Electron program that weighs
a few hundred megabytes and still draws LaTeX and Mermaid as plain text.

SeeMD is a reader first. Double-click a Markdown file and it opens in about a second, with formulas, diagrams and
syntax highlighting drawn, in a borderless window whose toolbar appears only when the mouse moves. When you need to
change something, the editor is one shortcut away, with a live preview next to it. The whole program is about 8 MB.

## See it

**Read.** Formulas, diagrams, highlighted code, tables and task lists are drawn the moment the file opens. The
toolbars fade out while you read and come back when the mouse moves.

<p align="center">
  <img src="docs/dark.png" alt="A Mermaid flowchart, Python code and a table in the dark theme" width="820">
</p>

**Edit.** Ctrl+E puts the source next to the page, and the page follows as you type: a formula appears when its
closing `$` does, a diagram when its block is complete.

<p align="center">
  <img src="docs/editing.gif" alt="Typing Markdown on the left while the formatted page, a formula and a diagram appear on the right" width="820">
</p>

**Make it yours.** Light, sepia, dark or automatic. Switching uncovers the new look from the swatch you clicked;
type, size and column width are one menu away.

<p align="center">
  <img src="docs/themes.gif" alt="The page switching from light to dark to sepia and back, uncovered from the clicked swatch" width="820">
</p>

The document in these pictures is [docs/tour.md](docs/tour.md): open it in SeeMD to try the same things.

## Download

Get `SeeMD-<version>-windows-x64-portable.zip` from the [latest release](https://github.com/rlpb/seemd/releases/latest),
unzip it anywhere and run `SeeMD.exe`. Settings stay in the `data` folder next to the program, so the copy is
portable. Delete that folder and SeeMD uses `%LOCALAPPDATA%\SeeMD` instead.

To make SeeMD open `.md` files when you double-click them, run `SeeMD.exe --register` once (no administrator rights).
Windows asks you to confirm it as the default app the first time. `--unregister` removes it.

Requirements: Windows 10 version 1809 or later, or Windows 11, 64-bit, with the Edge WebView2 Runtime (part of
Windows 11, normally present on Windows 10 with Edge; SeeMD offers the download page when it is missing).

The program is not code-signed, so Windows SmartScreen warns about a downloaded copy.
[SECURITY.md](SECURITY.md#verifying-a-download) shows how to check that the zip was built here, from a tagged commit.

## Features

**Reading**
- LaTeX with KaTeX, chemistry with `\ce{…}`, Mermaid diagrams, syntax highlighting, footnotes with a preview on
  hover, task lists, callouts of every type including foldable ones, Obsidian `[[wiki links]]` and `![[image.png|300]]`.
- Live reload when the file changes on disk. SeeMD reopens each file where you stopped.
- Click an image or a diagram to zoom it. Alt+← or the mouse back button returns to where you were before following
  a link.
- The sidebar lists the headings, or the Markdown files of the folder.
- Zoom (Ctrl+wheel or a touchpad pinch) and column width are remembered per file. The text re-wraps on every frame of
  the gesture and the block under the pointer stays where it is.

**Several documents**
- One running instance. Opening another file asks whether to show it side by side, in a new window or in place of
  the current one, or does what you chose in Settings.
- Drag a document by its name onto an edge of another to split that space, or onto its middle to swap them.

**Editing**
- The pencil (Ctrl+E) opens a source editor with live preview, a formatting bar, smart lists, and autosave that keeps
  the file's encoding and line endings.
- Pasted images are saved to `assets/`. Pasted web, Word or Excel content becomes Markdown (Ctrl+Shift+V pastes plain
  text). Tab and Enter move through table cells and keep the columns aligned.
- Export as PDF (A4, always on a light page).

**The window**
- Borderless, with glass toolbars that appear on mouse movement and adapt to the window's width.
- Light, sepia, dark or automatic theme. Changing it uncovers the new look from the swatch you clicked instead of blending
  two pages.
- 16 interface languages, switchable without restarting: Deutsch, English, Español, Français, Italiano, Nederlands,
  Polski, Português, Türkçe, Русский, العربية, हिन्दी, 简体中文, 繁體中文, 日本語, 한국어.
- Nothing runs in the background unless you switch on "Instant opening", which keeps SeeMD resident for about 0.45 s
  from launch to text, at the cost of roughly 400 MB of memory.

All the keyboard shortcuts are in the `…` menu.

## Safety

A document is content, never code.

- HTML inside it is sanitized: no scripts, no event handlers, no `data-*` attributes, no ids or names that collide
  with the program's own.
- A document on a local disk cannot make SeeMD contact a network server: `\\server\share` images and links are
  refused unless the document itself was opened from that server, so opening a file cannot leak your Windows
  sign-in.
- A link opens another program only for plain document and media types. Anything else is shown in Explorer.
- The page cannot navigate away from SeeMD.

These rules are checked by the smoke test on every change and before every release.

## What SeeMD is not

- **Not a notes app.** It has no vault, no database, no sync and no account. It opens files where they are.
- **Not cross-platform yet.** The window is native Windows code. The page is portable, and a port would need a shell
  per system (see [CONTRIBUTING.md](CONTRIBUTING.md#porting)).
- **Not an IDE.** The editor is for changing a document, not for writing code.

## FAQ

**Why does it need WebView2?** The document is drawn by the Edge engine that ships with Windows, which is why the
program is 8 MB instead of a few hundred: it does not carry a browser of its own.

**Does it send anything anywhere?** No. SeeMD has no telemetry, no update check and no account, and it never uploads
your files. The only connections it makes are the ones a document asks for: an image linked from the web, such as a
badge in a README, is loaded from that site, as in any Markdown viewer. Network shares are the exception described
under [Safety](#safety).

**Where are my settings?** In the `data` folder next to `SeeMD.exe` for the portable copy, otherwise in
`%LOCALAPPDATA%\SeeMD`.

**Is there an installer?** One is written (`src/Setup.cs`) but it has not been tested yet, so releases ship only the
portable zip.

## Security

Report a vulnerability privately through the repository's **Security** tab. [SECURITY.md](SECURITY.md) explains what
counts and how to verify a download.

## Development

```powershell
.\build\fetch-deps.ps1   # once: pinned npm packages and the WebView2 SDK
.\build.ps1              # -> dist\SeeMD.exe
.\tests\smoke.ps1        # checks the built program, exits 1 on failure
.\package.ps1            # -> release\
```

Only what ships with Windows is needed, plus Node.js for the build scripts. [CONTRIBUTING.md](CONTRIBUTING.md) covers
the architecture, the tests and the things that must not be undone.

## Support

SeeMD is free and stays free. If it saved you time, you can buy me a coffee.

<div align="center">
<a href="https://ko-fi.com/rlpb_"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Support this project on Ko-fi" height="36"></a>
</div>

## License

[Apache License 2.0](LICENSE), with the attribution notice in [NOTICE](NOTICE). The program ships third-party
components under their own licences, listed in `THIRD-PARTY-NOTICES.txt` inside every release.

<div align="center">
<sub>Keywords: Markdown viewer for Windows · Markdown reader · Markdown editor with live preview · KaTeX · Mermaid · portable · WebView2</sub>
</div>
