# Windows beta releases

The supported release target is Windows x64. Keep installer-wizard, physical
input-method, screen-reader and signed cross-version acceptance separate from
automated source checks. Do not describe synthetic signing tests as signed
installation acceptance.

## Verify a clean checkout

Use the pinned dependencies and an installed Chrome. Run these commands from
PowerShell, stopping on any failure:

```powershell
npm ci
python -m pip install -r requirements-dev.txt
npm run test:public
npm audit --audit-level=moderate
python -m pip_audit --strict -r requirements-dev.txt
npm test
python -m unittest discover -s tests -v
npm run test:ui
npm run test:security
npm run test:workspace
npm run test:production
npm run test:story
npm run test:polish
```

`test:public` examines the working tree, index and every locally reachable commit.
Fetch the complete history before using that result to assess a repository
visibility change. Inspect screenshots and example files for private content as
well; text-pattern scanning cannot assess everything inside an image.

## Build and inspect artifacts

```powershell
npm run release:build
npm run test:desktop
```

`release:build` creates both Windows wrappers, compares every included runtime
file with the source, checks the pinned Electron runtime and its notices,
verifies the rendered package and icons, compares wrapper payloads and generates
`dist/release.json` and `dist/SHA256SUMS.txt`. A nonzero exit means the artifacts
must not be distributed. The manifest records whether the source is dirty;
publish a normal release from a reviewed, committed revision.

Azkript's original code is licensed under GPLv3 only. Keep `LICENSE` and
`THIRD_PARTY_NOTICES.md` in every application archive. Release notes must link to
the exact corresponding source revision, with its build scripts and dependency
lockfiles, beside the binary downloads. Keep that source available while the
binaries are offered. Third-party components retain their own license terms.
Official Azkript downloads are free; GPLv3 also permits commercial redistribution.

The manual GitHub Actions workflow builds an unsigned beta and stores artifacts.
It does not publish a GitHub Release or change repository visibility. Its
packaging commands explicitly use `--publish never`, including the signing
command; source checks enforce this because CI detection can otherwise trigger
implicit publishing in electron-builder. Its
packaged security, desktop, production, story and workspace checks use the
generated executable. The real portable wrapper and silent installer lifecycle
run in the disposable hosted Windows VM, including uninstall, same-version
reinstall, existing/missing file-default preservation and a profile-data marker.
The installed app must also migrate disposable pre-rename profiles. The test
locks Local Storage on Windows, quits at the warning, then relaunches after
unlocking. It checks the editor draft, theme, recovery, two existing profiles,
the Earlier recovery copies list and unchanged source bytes across restarts.
Run `npm run test:migration` locally for the browser and Electron regressions.
For a new public beta, supply `previous_version` and `previous_sha256` to the
workflow using the preceding public setup artifact. The disposable guest
installs that exact setup, seeds a saved draft, recovery draft and preference,
upgrades in place, and verifies the data and existing file defaults. It checks
the saved bytes, recovery and preference again after uninstall and reinstall.

The workflow generates `dist/QA-VERIFICATION.json` only after the required checks
pass. It binds evidence to the current clean commit and exact artifact hashes,
records skipped optional Python cases, and retains manual/signing limits.
Both npm and Python dependency audits must pass; npm alone does not inspect the
Python image and audit tools. Development checks require Python 3.11 or newer.
Silent VM acceptance does not establish visible-wizard, physical accessibility,
real user-profile migration or signed cross-version acceptance. A failed build
retains diagnostic logs separately; those logs are not release artifacts.
Workflow artifacts are retained for seven days; save accepted installers and
their receipts separately when preparing a release.
While the repository is private, a failed workflow also retains an explicitly
unverified build for one day to support debugging. It is not a release candidate.

Distribute the versioned artifacts listed in the current manifest. A local
`dist/` can also contain older builds, debug configuration and historical QA
receipts; do not publish that directory wholesale. Bind any QA receipt to the
current artifact hashes, and retain older evidence separately.

## Signed Windows builds

Use a current CA-issued code signing certificate with an accessible private
key in the Windows Current User or Local Machine Personal store. Install the
Windows SDK signing tools or set `SIGNTOOL_PATH` to the SDK's `signtool.exe`.
Keep certificates and keys out of Git. Supply only the 40-digit hexadecimal
thumbprint. In PowerShell, run `npm.cmd run release:sign -- THUMBPRINT`.

The build requires online RFC 3161 timestamping and SHA-256 signatures.
It checks the publisher and timestamp on the application, portable wrapper
and Setup with SignTool and Windows Authenticode before regenerating hashes.
The signed Setup resource must identify `Azkript-Setup-VERSION.exe`.
Verify the final hashes from `dist/SHA256SUMS.txt` before distribution.
Test a signed upgrade and rollback with two releases from the same pinned
publisher before describing that path as accepted.

## Manual acceptance

- Install using the visible wizard on a supported Windows machine.
- Open, edit, save and reopen a copy of a representative script.
- Exercise a physical IME, keyboard navigation and a real screen reader.
- Check PDF output, installed speech voices and rehearsal microphone controls.
- Verify file defaults, existing drafts and profile data survive upgrade.
- Uninstall, confirm intended data retention, and test reinstall.
- Review licensing, third-party notices, privacy information and known limits.

Keep the previous installer and independent draft backups when testing version
changes. Record the artifact hashes, Windows version, results and outstanding
limits alongside the release evidence.
