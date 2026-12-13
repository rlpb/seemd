# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/rlpb/seemd/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/rlpb/seemd/releases/tag/v1.0.0
