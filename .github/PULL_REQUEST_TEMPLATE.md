## What this changes

<!-- One or two sentences. Link the issue if there is one. -->

## How it was tested

<!-- Paste the output of `node tests/smoke.js` and name the system you ran it on. "Should work" is not a test. -->

```
```

## Checklist

- [ ] `npm run build`, `cargo test --manifest-path src-tauri/Cargo.toml` and `node tests/smoke.js` pass
- [ ] New interface texts are in Italian in the code and translated in every `web/i18n/*.json`
      (`node build/i18n.js --strict` passes)
- [ ] The safety rules are untouched, or the change comes with a test for them
- [ ] No new runtime dependency, or the reason is explained above
- [ ] Pictures in light and dark for anything visual
- [ ] `CHANGELOG.md` updated under Unreleased
