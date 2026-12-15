<div align="center">

<img src="docs/hero.jpg" alt="SeeMD, a Bauhaus-style poster: a large # breaks into squares and circles that build a formatted page" width="820">

# SeeMD

**A small, fast Markdown reader and editor.**
Formulas, diagrams and code drawn properly, in a quiet window that gets out of the way.

[![CI](https://github.com/rlpb/seemd/actions/workflows/ci.yml/badge.svg)](https://github.com/rlpb/seemd/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/rlpb/seemd?display_name=tag&sort=semver)](https://github.com/rlpb/seemd/releases/latest)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-black.svg)](LICENSE)
[![Windows, macOS, Linux](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey.svg)](#download)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-support-FF5E5B?logo=kofi&logoColor=white)](https://ko-fi.com/rlpb_)

[See it](#see-it) · [Download](#download) · [Features](#features) · [Safety](#safety) · [FAQ](#faq) · [Italiano](README.it.md)

</div>

<p align="center">
  <img src="docs/reading.png" alt="SeeMD showing a document with an outline sidebar, a formula and a flowchart" width="900">
</p>

---

## The problem

A `.md` file usually opens in a plain text editor, or in a code editor that shows the source. Rendering it properly
means a browser extension, a full note-taking app that wants to own your folders, or an Electron program that weighs
a few hundred megabytes and still draws LaTeX and Mermaid as plain text.

SeeMD is a reader first. Double-click a Markdown file and it opens in about a second, with formulas, diagrams and
syntax highlighting drawn, in a borderless window whose toolbar appears only when the mouse moves. When you need to
change something, the editor is one shortcut away, with a live preview next to it. The download is a few megabytes:
SeeMD draws with the web engine your system already has.

## See it

**Read.** Formulas, diagrams, highlighted code, tables and task lists are drawn the moment the file opens. The
toolbars fade out while you read and come back when the mouse moves.

<p align="center">
  <img src="docs/dark.png" alt="A Mermaid flowchart, Python code and a table in the dark theme" width="820">
</p>

**Edit.** Ctrl+E (⌘E on a Mac) puts the source next to the page, and the page follows as you type: a formula appears when its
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

Pick the file for your system from the [latest release](https://github.com/rlpb/seemd/releases/latest):

| System | Download | How to install |
|---|---|---|
| **Windows** 10 and 11 | `SeeMD-<version>-windows-x64-setup.exe` | Run it. Installs for your user only, no administrator rights, and lets `.md` files open in SeeMD. |
| | `SeeMD-<version>-windows-x64-portable.zip` | Unzip anywhere and run `SeeMD.exe`. Nothing is installed. |
| **Windows on Arm** | `…-windows-arm64-setup.exe`, `…-windows-arm64-portable.zip` | As above. |
| **macOS** 11 or later, Apple silicon and Intel | `SeeMD-<version>-macos-universal.dmg` | Open it and drag SeeMD to Applications. |
| **Linux**, any distribution | `SeeMD-<version>-linux-x86_64.AppImage` (or `-aarch64`) | Make it executable and run it. |
| **Debian, Ubuntu, Mint** | `seemd_<version>_amd64.deb` (or `_arm64`) | `sudo apt install ./seemd_<version>_amd64.deb` |
| **Fedora, openSUSE** | `seemd-<version>-1.x86_64.rpm` (or `.aarch64`) | `sudo dnf install ./seemd-<version>-1.x86_64.rpm` |

SeeMD is free and not code-signed (a signing certificate costs money every year), so the system asks before the
first start:

- **Windows:** SmartScreen says "Windows protected your PC". Click **More info**, then **Run anyway**.
- **macOS:** the first time, macOS says it cannot check SeeMD for malicious software. Open **System Settings** >
  **Privacy & Security**, scroll down and click **Open Anyway** next to SeeMD. That is needed once.
- **Linux:** nothing to confirm. On some distributions the AppImage needs FUSE 2 (`libfuse2`).

[SECURITY.md](SECURITY.md#verifying-a-download) shows how to check that a download was built here, from a tagged
commit, before you allow it.

**Portable copy (Windows).** Settings stay in the `data` folder next to the program, so the folder can travel on a
USB stick. Delete that folder and SeeMD uses `%LOCALAPPDATA%\SeeMD` instead. To make the portable copy open `.md`
files when you double-click them, run `SeeMD.exe --register` once (no administrator rights); `--unregister` removes
it.

**Requirements.** Windows uses the Edge WebView2 Runtime, part of Windows 11 and of an up-to-date Windows 10: the
installer adds it if it is missing, the portable copy offers the download page. macOS 11 Big Sur or later. On Linux
the `.deb` and `.rpm` bring in WebKitGTK; the AppImage carries it.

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
- The pencil (Ctrl+E, ⌘E on a Mac) opens a source editor with live preview, a formatting bar, smart lists, and autosave that keeps
  the file's encoding and line endings.
- Pasted images are saved to `assets/`. Pasted web, Word or Excel content becomes Markdown (Ctrl+Shift+V pastes plain
  text). Tab and Enter move through table cells and keep the columns aligned.
- Export as PDF (A4, always on a light page).

**The window**
- Borderless, with glass toolbars that appear on mouse movement and adapt to the window's width. On a Mac the
  window keeps its usual buttons in the corner, and the shortcuts use ⌘.
- Light, sepia, dark or automatic theme. Changing it uncovers the new look from the swatch you clicked instead of blending
  two pages.
- 16 interface languages, switchable without restarting: Deutsch, English, Español, Français, Italiano, Nederlands,
  Polski, Português, Türkçe, Русский, العربية, हिन्दी, 简体中文, 繁體中文, 日本語, 한국어.
- Nothing runs in the background unless you switch on "Instant opening", which keeps SeeMD ready in the tray or menu
  bar so that a file opens at once, at the cost of the memory a ready window uses.

All the keyboard shortcuts are in the `…` menu.

## Safety

A document is content, never code.

- HTML inside it is sanitized: no scripts, no event handlers, no `data-*` attributes, no ids or names that collide
  with the program's own.
- On Windows, a document on a local disk cannot make SeeMD contact a network server: `\\server\share` images and
  links are refused unless the document itself was opened from that server, so opening a file cannot leak your
  Windows sign-in.
- A link opens another program only for plain document and media types. Anything else, an application included, is
  shown in its folder.
- The page cannot navigate away from SeeMD.

The smoke test checks the sanitizer, `javascript:` links, links to programs and the blocked navigation on every
change and before every release, on Windows, macOS and Linux.

## What SeeMD is not

- **Not a notes app.** It has no vault, no database, no sync and no account. It opens files where they are.
- **Not an IDE.** The editor is for changing a document, not for writing code.

## FAQ

**Why is it so small?** The document is drawn by the web engine your system already has (Edge WebView2 on Windows,
WebKit on macOS and Linux), so SeeMD does not carry a browser of its own. The Linux AppImage is the exception: it
brings WebKitGTK along so that it runs on any distribution.

**Does it send anything anywhere?** No. SeeMD has no telemetry, no update check and no account, and it never uploads
your files. The only connections it makes are the ones a document asks for: an image linked from the web, such as a
badge in a README, is loaded from that site, as in any Markdown viewer. Network shares are the exception described
under [Safety](#safety).

**Where are my settings?** On Windows in `%LOCALAPPDATA%\SeeMD` (or in the `data` folder next to `SeeMD.exe` for
the portable copy), on macOS in `~/Library/Application Support/SeeMD`, on Linux in `~/.local/share/SeeMD`.

**How do I uninstall it?** Windows: Settings > Apps > Installed apps. macOS: drag SeeMD from Applications to the
Trash. Linux: `sudo apt remove seemd` or `sudo dnf remove seemd`, or delete the AppImage. Your documents are never
touched; the settings folder above can be deleted by hand.

## Security

Report a vulnerability privately through the repository's **Security** tab. [SECURITY.md](SECURITY.md) explains what
counts and how to verify a download.

## Development

```sh
npm ci                 # the build tools, as locked
npm run dev            # builds the page and starts SeeMD from the sources
npm run build          # the program and the installers for this system -> src-tauri/target/release/bundle
node tests/smoke.js    # checks the built program, exits 1 on failure
```

You need Node.js and Rust, plus the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) of your
system. [CONTRIBUTING.md](CONTRIBUTING.md) covers the architecture, the tests and the things that must not be undone.

## Support

SeeMD is free and stays free. If it saved you time, you can buy me a coffee.

<div align="center">
<a href="https://ko-fi.com/rlpb_"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Support this project on Ko-fi" height="36"></a>
</div>

## License

[Apache License 2.0](LICENSE), with the attribution notice in [NOTICE](NOTICE). The program ships third-party
components under their own licences, listed in `THIRD-PARTY-NOTICES.txt` inside every release.

<div align="center">
<sub>Keywords: Markdown viewer for Windows, macOS and Linux · Markdown reader · Markdown editor with live preview · KaTeX · Mermaid · portable · Tauri</sub>
</div>
