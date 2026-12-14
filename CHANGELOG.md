# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.0] - 2026-12-14

SeeMD now runs on Windows, macOS and Linux.

### Added

- macOS (11 Big Sur or later), one program for Apple silicon and Intel, as a `.dmg`. The window keeps the system's
  buttons in its corner and the shortcuts use ⌘.
- Linux on x86_64 and aarch64, as an AppImage, a `.deb` and an `.rpm`, with a desktop entry for Markdown files.
- Windows on Arm.
- A Windows installer: for the current user, no administrator rights, adds the WebView2 Runtime if it is missing,
  offers SeeMD for `.md` files, uninstalls from Settings. The portable zip stays.
- `SHA256SUMS.txt` and a build-provenance attestation for every download.

### Changed

- The native shell is rewritten in Rust with Tauri 2, one program for every system. The page (reader, editor and
  window bar) is the same, adapted where the systems differ: file paths, ⌘ shortcuts on a Mac, printing, and files
  dropped from the system's file manager.
- Dragging a document by its name to arrange the grid works with the pointer instead of HTML drag and drop.
- A symbolic or hard link to a document is saved through: the file it points to gets the edit.
- On Windows, the settings kept by the page (theme, reading positions, zoom, the choices in Settings) start afresh
  after the update from 1.0.0, because the page now has another address. The old `WebView2` folder in
  `%LOCALAPPDATA%\SeeMD` can be deleted.
- `tests/smoke.js` replaces the PowerShell tests: one test with a verdict that runs on every system. It also edits
  and saves a file, changes it from outside, and hands a file over from a second launch.
- `THIRD-PARTY-NOTICES.txt` also lists the Rust crates the program is built from.
- The build is `npm run build` on any system (Node.js and Rust), instead of PowerShell scripts and the .NET Framework
  compiler.

### Removed

- The .NET Framework requirement on Windows.

## [1.0.0] - 2026-12-13

First public release.

### Added

- Markdown reader for Windows 10 (1809+) and 11: borderless window with glass toolbars that appear on mouse movement,
  KaTeX with `\ce{…}`, Mermaid, syntax highlighting, footnote previews, callouts, Obsidian wiki links and embeds,
  live reload, reading position remembered per file, image and diagram zoom, back navigation.
- Several documents in one window, arranged by dragging, and one running instance that asks where a new file goes.
- Source editor with live preview, formatting bar, smart lists, table navigation, pasted images and pasted web, Word
  or Excel content converted to Markdown, autosave that keeps encoding and line endings. Export as PDF.
- Per-file zoom and column width, light, sepia, dark and automatic themes, 16 interface languages switchable without a
  restart, optional resident mode ("Instant opening").
- Document safety: sanitized HTML, no network shares unless the document came from one, an allowlist of file types a
  link may open, no navigation away from the program.
- `tests/smoke.ps1`, a test with a verdict that starts the built program, checks the samples, KaTeX, Mermaid and the
  safety rules on a hostile document, and runs in CI and before every release.
- `build/fetch-deps.ps1`, which fetches the locked npm packages and the WebView2 SDK, checked against a pinned SHA-256.
- `docs/tour.md`, the short document shown in the README pictures.
- Portable zip with `SHA256SUMS.txt` and a build-provenance attestation, built by the release workflow.

### Security

- DOMPurify pinned to 3.5.1, which fixes GHSA-qm7q-q8h9-jg8q and GHSA-hrxw-jjj6-2g2j. SeeMD does not use the affected
  `SAFE_FOR_TEMPLATES` option, so earlier builds were not exposed, but the sanitizer is the program's main defence and
  stays on a patched release.

### Not included

- The installer in `src/Setup.cs` compiles but has not been run end to end, so releases ship only the portable zip.
  Before it is published it needs a run of every page (also in right-to-left and wide-script languages) and an
  install and uninstall on a clean user profile.

[Unreleased]: https://github.com/rlpb/seemd/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/rlpb/seemd/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/rlpb/seemd/releases/tag/v1.0.0
