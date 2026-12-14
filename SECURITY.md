# Security policy

## Reporting a vulnerability

Report privately through GitHub: open the repository's **Security** tab and use
**Report a vulnerability**. That creates a draft advisory only the maintainers
can see.

Please do not open a public issue for a security problem.

You can expect a first reply within 7 days. If a fix is needed, the advisory
stays private until a patched release is out, and you are credited in it unless
you ask otherwise.

What counts, above all: a Markdown document that makes SeeMD run code, act on
the program's own buttons, open another program outside the allowed file types,
navigate the window away from SeeMD, or contact a `\\server\share` it was not
opened from. A document is content, never code, and any way around that is a
vulnerability.

## What the program touches

SeeMD reads the files you open and the images they reference, and writes only
your edits, pasted images (into `assets/` next to the document), PDFs you export
and its own settings folder (settings, the web engine's cache, and a small file
that lets a second launch find the running SeeMD). When you ask for them, it
also registers itself for `.md` files and to start with the system, under your
own user only. It has no telemetry, no update check and no account.
Images that a document links from the web are loaded from there, as in any
Markdown viewer.

## Verifying a download

The program is not code-signed, so Windows SmartScreen and macOS Gatekeeper ask
before the first start. Two checks replace what a signature would have told you.

**Where it was built.** Every file of a release carries a build-provenance
attestation, signed with a short-lived certificate GitHub issues to the workflow
run that made it. It names the repository, the workflow and the commit:

```sh
gh attestation verify SeeMD-1.1.0-windows-x64-setup.exe --repo rlpb/seemd
```

The command exits with an error for a file this repository's release workflow
did not build, including the same file with one byte changed.

**That the file is intact.** Each release lists the SHA-256 of every file in
`SHA256SUMS.txt`. On Linux and macOS, in the folder with the downloads:

```sh
sha256sum --check --ignore-missing SHA256SUMS.txt     # macOS: shasum -a 256 -c --ignore-missing SHA256SUMS.txt
```

On Windows:

```powershell
(Get-FileHash .\SeeMD-1.1.0-windows-x64-setup.exe -Algorithm SHA256).Hash
```

Every file is built only by the release workflow, from a tagged commit, on the
system it is for, after the smoke test and the shared repository checks have
passed on that commit. The libraries inside are the exact versions in the lock
files (`package-lock.json`, `build/deps/package-lock.json`,
`src-tauri/Cargo.lock`).
