# Contributing to SeeMD

Thanks for taking a look. Bug reports with a sample document attached are the most useful thing you can send.

## Getting set up

You need Node.js 20 or later, Rust (stable) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)
of your system: WebView2 and the Visual Studio C++ build tools on Windows, Xcode's command line tools on macOS,
WebKitGTK 4.1 and a few libraries on Linux.

```sh
git clone https://github.com/rlpb/seemd
cd seemd
npm ci                 # the build tools, as locked (the Tauri command line)
npm run dev            # builds the page and starts SeeMD from the sources
npm run build          # the program and its installers -> src-tauri/target/release/bundle
node tests/smoke.js    # starts the built program and checks it, exits 1 on any failure
```

On Linux without a display, run the test as `xvfb-run -a node tests/smoke.js`.

## How it is built

- **Page:** `web/index.html`, `web/app.js`, `web/app.css`: the reader, the editor and the window's own title bar,
  the same on every system. The libraries are the npm packages pinned in `build/deps` (installed with
  `--ignore-scripts`, so nothing from the registry runs on the build machine). `build/build-web.js` copies them into
  `web/vendor` and writes the shipped page to `dist/web`, with its styles and start-up scripts inline
  (`build/inline-page.js`, allowed by hash in the CSP), so the first paint needs one response.
- **Host:** `src-tauri/`, a [Tauri 2](https://v2.tauri.app/) program in Rust. It opens the windows (borderless, the
  page draws its bar; on macOS the system's window buttons stay), serves local files to the page, reads and saves
  them, watches them for changes, shows the system's dialogs, menus and tray, and keeps one SeeMD per user.
  - `main.rs`: start-up, the command line, the window events.
  - `app.rs`: the windows and every message of the page (`{t: "open", …}` and so on, in `on_message`). Messages,
    menu commands and launches are handled one at a time on a thread of their own (`app::later`), never in the main
    thread's event handlers: on Windows a window made from there deadlocks.
  - `shim.js`: runs before the page and gives it `window.__seemd.host`, with `postMessage` and `"message"` events
    on top of Tauri's `invoke`, the address its files come from and the system it runs on.
  - `docurl.rs`: the address of a local file (`https://doc.localhost/<path>` on Windows, `doc://localhost/<path>`
    elsewhere), and back, refusing `..`.
  - `files.rs`: reading in any encoding, saving as the file was stored (encoding, line endings, permissions), with
    a temporary file and a rename.
  - `ipc.rs`: one SeeMD per user: a later launch hands its files over a loopback connection guarded by a random
    key in the settings folder.
  - `pdf.rs`: export as PDF with the system's own engine. `assoc.rs`: `--register` for the Windows portable copy.
- **Version:** the first line of `VERSION`, repeated in `src-tauri/Cargo.toml` (the build refuses to run when they
  differ). The `…` menu shows it. Raising it on `main` is how a release is made: the release workflow sees a version
  without a release, builds it and publishes it under the tag `v<version>`, which it creates on that commit.
- **Packages:** `npm run build` makes the installers of the system it runs on. `node build/package.js <system>`
  gives them their release names in `release/`, and on Windows also packs the portable zip. The release workflow
  does this on Windows (x64 and Arm), macOS (one program for Apple silicon and Intel) and Linux (x86_64 and
  aarch64), runs the smoke test on each, and publishes the files with `SHA256SUMS.txt` and build attestations.
- **Licences:** `build/notices.js` collects the licence of every shipped component, npm packages and Rust crates,
  into `THIRD-PARTY-NOTICES.txt`.
- **Icon:** `build/make-icon.py` draws it; `npx tauri icon <png> -o src-tauri/icons` makes the sizes.

## Running the tests

- `cargo test --manifest-path src-tauri/Cargo.toml` checks the host's pieces: addresses, encodings, saving, paths.
- `tests/smoke.js` is the test with a verdict. It starts the real program, lays out the samples, checks pictures,
  KaTeX and Mermaid, opens a hostile document and checks that nothing in it runs, edits and saves a file, changes it
  from outside, exports a PDF, follows a link to a program (it must be shown, not run), opens a second window, hands
  a file over from a second launch and quits. CI runs it on Windows, macOS and Linux on every
  push, on the program installed from its package (the Windows installer, the macOS app, the Debian package), and
  before every release on each program published.
- CI also fails on unformatted Rust (`cargo fmt --check`) and on any Clippy warning
  (`cargo clippy --all-targets -- -D warnings`): run both before a pull request.
- It sets `SEEMD_DATA` to a throw-away profile and stops only the instance it started. Never start the program in a
  test without `SEEMD_DATA`: it would use your real settings.
- `seemd --snapshot-dir=<dir>` runs any script dropped there as `cmd-0.js` inside the page and writes the result to
  `cmd-0.out` (`cmd-1.js` for the second window, and so on), and writes each window's title and position to
  `window-0.txt`. `window.seemdMock` exposes the page's internals. `SEEMD_TRACE=<file>` logs the start-up steps.

Known traps: WebKitGTK crashed on View Transitions, so on Linux the page changes without them. On a Linux machine
with no GPU (CI, a virtual display) set `WEBKIT_DISABLE_DMABUF_RENDERER=1`, or windows stay blank. Start-up times
double on battery: compare variants in the same session.

## Languages

Italian is the source language of the interface, in the code: `T('…')` in `web/app.js`, `tr("…")` and
`trf("…")` in the host, plain markup through `localize()`. `web/i18n/<code>.json` maps each Italian text to its
translation, for 15 more languages. After adding or changing a text, run `node build/i18n.js` and translate the new
keys in every file.
`--strict` fails on an incomplete language, and CI runs it.

The translations were produced with language models and checked only mechanically. Corrections from native
speakers are very welcome.

## House rules

**Security rules stay.** A document is content, never code. The sanitizer drops `data-*` attributes (the app finds its
own buttons by them), `name`, and ids equal to an app element's id (renamed `doc-…`). On Windows `\\server\share`
resources and links are refused unless the document was opened from that server, because they would leak the
Windows sign-in. A link opens another program only for an allowlist of extensions. Navigation away from
`index.html` is cancelled. A file is served to the page only under its own address, and an address that climbs with
`..` is refused. A change to any of these needs a check in `tests/smoke.js`.

**Nothing runs in the background, and there is never a console window.** Resident mode exists only when the user
switches on "Instant opening".

**Things that were hard to get right, do not undo them:**

- *The top of the window.* The fade under the toolbar is a plain gradient. A blurred, masked full-width layer there
  showed, rarely and on a weak graphics driver, a triangle like a folded page corner.
- *View Transitions.* A permanent `view-transition-name` switches off `backdrop-filter` in the element's glass
  children, so names are applied only under `html.vt-layout` / `html.vt-swap`. Every floating element is a layer with
  `view-transition-class: ui` and `z-index: 1`, and glass becomes flat (`--glass-flat`) while a transition runs. A
  document that arrives or leaves does not fade, because two texts would show through each other.
- *Theme change* is a clip-path reveal of one flat picture with CSS transitions off. Never crossfade light and dark:
  text and background meet at the same grey.
- *Zoom* is CSS `zoom` applied on every frame of the gesture, with the block under the pointer pinned and far blocks
  frozen with `content-visibility`.
- *Rendering is incremental* per top-level block. Raw HTML that opens an element in one block and closes it in
  another is kept as one unit (`htmlBalance`). Re-measure a 15,000-line document after touching `renderSync`.
- *App logic never waits on an animation or a frame*, because a hidden window produces none: every transition has a
  watchdog.
- *Start-up:* the floor is the system's web engine. The window is shown only when the text is laid out, so it never
  flashes empty.
- *Paths:* the page compares file names without letter case on Windows and macOS, with it on Linux, and writes them
  with the system's separator.

**The look is settled.** Fully rounded bars and buttons, full screen in the middle of the window buttons. Visual
changes are welcome when they fix something, not as a redesign.

**No new runtime dependency without a reason** in the pull request. Bumps of the page's libraries go through
`build/deps/package.json` and its lock file, of the Rust crates through `src-tauri/Cargo.toml` and `Cargo.lock`.

## Pull requests

Describe what changes and how you tested it, with the output of `node tests/smoke.js` and the system you ran it on.
Visual changes need pictures in light and dark. By contributing you agree that your contribution is released under the Apache License 2.0.
