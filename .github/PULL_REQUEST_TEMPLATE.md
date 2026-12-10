## What this changes

<!-- One or two sentences. Link the issue if there is one. -->

## How it was tested

<!-- Paste the output of .\tests\smoke.ps1, and of the observation scripts you ran. "Should work" is not a test. -->

```
```

## Checklist

- [ ] `.\build.ps1` and `.\tests\smoke.ps1` pass on Windows
- [ ] C# 5 syntax only in `src\` (no `?.`, `=>` members, string interpolation, `out var`)
- [ ] New interface texts are in Italian in the code and translated in every `web\i18n\*.json`
      (`node build\i18n.js --strict` passes)
- [ ] The safety rules are untouched, or the change comes with a test for them
- [ ] No new runtime dependency, or the reason is explained above
- [ ] Pictures in light and dark for anything visual
- [ ] `CHANGELOG.md` updated under Unreleased
