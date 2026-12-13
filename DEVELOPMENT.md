# Developing Azkript

[Back to the overview](README.md) · [User guide](USER_GUIDE.md) · [Release procedure](RELEASING.md)

## Setup

Use Node.js 22.12 or newer and npm 10 or newer. Windows is the primary desktop target.

```powershell
npm ci
npm start
```

The browser interface can also be opened from `app/index.html`.

`npm ci` installs the pinned Electron and Playwright runtimes. Tests use the
project's dependencies directly; no research checkout or filesystem links are
required.

The Windows packager and release verifier use the pinned `@electron/asar`.
The NSIS targets do not use Squirrel's 7-Zip copy step, so `allowScripts`
disables the `electron-winstaller` install hook on npm versions that support it.
The transitive `temp@0.9.4` package uses a small build-only adapter for recursive
cleanup of literal paths. Review the adapter when updating `temp` or removing
the packager's Squirrel dependency.

## Renderer structure

`app/js/app.js` initializes the renderer controllers and connects the workspace,
production and story panels to them. `app/index.html` loads the controllers as
local classic scripts so the browser version can still run from `file://` with
the same content security policy as the desktop app.

- `renderer/document-session.js` owns the active document, file identity and edit
  version. `document-files.js` coordinates opening, saving and recovery.
  `history.js` returns undo and redo snapshots without replacing the active draft itself.
- `renderer/editor.js`, `formatting.js` and `writing-tools.js` handle input,
  selection, formatting and screenplay editing commands. Whole-draft edits from
  feature panels go through the same session and history path.
- `renderer/workspace-layout.js` renders the shell. `planning-views.js`, `ribbon.js`,
  `dialogs.js` and `settings.js` own their respective controls and views.
- `renderer/pages.js`, `find.js` and `table-read.js` own pagination, search and
  playback state. The document controller resets their pending work on a draft switch.

Rendering reads the active draft without replacing it. Asynchronous operations
use the draft generation to reject results from a previously opened file and
the edit version when newer edits can invalidate a result.

## Checks and brand assets

The rounded ribbon uses original, font-free SVG geometry. To change its palette
or geometry, regenerate the shared app symbols and Windows icons together:

```powershell
npm run brand:build
npm run brand:sync
npm run brand:icons
npm run brand:check
```

Windows frames are rendered at their native sizes; 16–32 px use the small optical
variant. Packaging rejects stale SVGs, sprites or icon assets using their source
hashes. The retired page-and-letter artwork is absent from the current build;
review historical revisions separately before making the repository public.

Python 3.11 or newer is required for development checks and the pinned Pillow
image tools. The optional dependency-free file-format utilities support Python 3.10.
Browser checks require Chrome; set `CHROME_PATH` when it is installed elsewhere.

```powershell
python -m pip install -r requirements-dev.txt
python -m pip_audit --strict -r requirements-dev.txt
npm test
npm run test:public
python -m unittest discover -s tests -v
npm run test:ui
npm run test:security
npm run test:workspace
npm run test:production
npm run test:story
```

GitHub Actions runs publication and dependency checks, JavaScript and Python
tests, editor and interchange workflows, and hidden Windows desktop checks for
saving, PDF export, recovery and security. Interchange always tests the checked-in
fixtures and also checks a local vendor template corpus when installed. Set
`FDX_TEMPLATE_DIR` to point to a specific corpus.
`npm run test:vendor` compares an Azkript export with an authorized Final Draft
re-save supplied through `AZKRIPT_VENDOR_REFERENCE_DIR`. It checks screenplay
structure, text, page and element formatting, revision ranges and scene numbers.
The fixture manifest can also require native production metadata and observed
page or line parity.
Page and line claims require the SHA-256 hashes of both observed files, the
observation date and the original font families.
Automated accessibility checks inspect Chromium's accessibility backend;
physical input methods and real screen-reader behavior require separate
interactive acceptance tests.

## Windows builds and signing

```powershell
npm run package:win
npm run verify:release
```

Windows builds use the version in `package.json` for both wrappers in `dist/`.

- `Azkript-<version>-portable.exe`
- `Azkript-Setup-<version>.exe`
- `win-unpacked/Azkript.exe`

The installer registers Azkript under Open With while preserving existing file
defaults. Uninstall keeps user data. Builds are currently unsigned.

The portable executable uses the local Azkript profile by default. Set
`AZKRIPT_USER_DATA` before launch to select a different profile directory.
See [local data and privacy](PRIVACY.md), [third-party notices](THIRD_PARTY_NOTICES.md)
and the [release procedure](RELEASING.md) before distributing a build.

`npm run release:build` builds, verifies packaged source freshness, and writes
`dist/release.json` plus `SHA256SUMS.txt`. The manifest records artifact hashes,
source revision, dirty state and pinned dependency versions. The manual Windows
beta workflow runs source/workspace tests and retains those exact artifacts.
This provides a repeatable build procedure and deterministic manifests; signed
EXE bytes are not claimed to be reproducible across machines or timestamp runs.

For a signed build, follow the [publisher checks](RELEASING.md#signed-windows-builds).
Signing has not been exercised with a real publisher identity yet.

Set `AZKRIPT_TRUSTED_SIGNER` to the publisher's 40-hex-digit certificate thumbprint before
launching the app to enable local update/rollback staging. Choose a release
manifest beside its installer. The app checks version direction and streams
the installer into a new folder while verifying its size and SHA-256. It checks
Authenticode, the timestamp, publisher, product, exact version and embedded
Setup filename, then rechecks the staged bytes before writing a receipt.
It never runs an installer automatically. Keep the earlier installer and a draft
backup for rollback, close the app and run the staged installer explicitly.
Update/rollback validation has automated synthetic coverage; a real signed
cross-version installation/rollback acceptance run remains pending.

## File-format tools

The optional `fdformat` Python package provides dependency-free inspection and
conversion utilities for FDX/FDXT and `.fddat` files:

```powershell
python -m fdformat --help
```

`fdformat inspect --json` includes document ScriptNotes under `notes` and
inline ScriptNotes under the corresponding paragraph. Treat the result as
private. Word and scene counts exclude notes. Both `inspect` and `validate`
return exit code 1 when the document lacks a Content section or has more
than one.

