/* Exercise the real main process and Chromium stores in disposable sibling profiles. */
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { _electron } = require("playwright-core");

const root = path.resolve(__dirname, "../..");
const executable = process.env.AZKRIPT_TEST_EXECUTABLE;
const marker = ".migrated-from-final-draft-studio";

function environment(appData, override) {
  const env = { ...process.env, AZKRIPT_TEST_BACKGROUND: "1", AZKRIPT_TEST_APP_DATA: appData };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.FDSTUDIO_USER_DATA;
  delete env.AZKRIPT_USER_DATA;
  if (override) env.AZKRIPT_USER_DATA = override;
  return env;
}

async function launch(appData, override, check) {
  const app = await _electron.launch({
    executablePath: executable || require("electron"),
    args: [...(executable ? [] : ["."]), "--mute-audio", "--disable-renderer-backgrounding"],
    cwd: root, env: environment(appData, override),
  });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => !!document.querySelector("#appShell:not(.is-loading)") && !!window.azkript);
    const profile = override || path.join(appData, "Azkript");
    const settings = await app.evaluate(({ app, session, BrowserWindow }) => ({
      profile: app.getPath("userData"), session: session.defaultSession.storagePath,
      visible: BrowserWindow.getAllWindows().some(window => window.isVisible()),
    }));
    assert.deepEqual(settings, { profile, session: profile, visible: false });
    await check(page);
    await app.evaluate(({ session }) => session.defaultSession.flushStorageData());
  } finally {
    await app.close();
  }
}

async function verifyLockedStartup(appData, file) {
  const locker = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", [
    "$ErrorActionPreference = 'Stop'",
    "$lock = [IO.File]::Open($env:LOCK_TARGET, 'Open', 'Read', 'None')",
    "try { [Console]::WriteLine('locked'); [Console]::ReadLine() | Out-Null } finally { $lock.Dispose() }",
  ].join("\n")], { windowsHide: true, env: { ...process.env, LOCK_TARGET: file } });
  const released = once(locker, "close");
  try {
    const [ready] = await Promise.race([once(locker.stdout, "data"), released]);
    assert.equal(String(ready).trim(), "locked");
    // Background dialogs choose Cancel (Quit). Opening the editor even once
    // would create a competing Local Storage before the next launch.
    const child = spawn(executable || require("electron"), executable ? [] : ["."], {
      env: environment(appData), cwd: root, windowsHide: true, timeout: 30000,
    });
    let log = "";
    child.stderr.on("data", data => { log += data; });
    const [code] = await once(child, "close");
    assert.equal(code, 1, log);
    assert.match(log, /EBUSY/);
    assert.match(log, /Suppressed native prompt: Profile migration incomplete/);
    const names = await fs.readdir(path.join(appData, "Azkript"));
    assert.ok(!names.includes(marker) && !names.includes("Local Storage"));
  } finally {
    locker.stdin.end();
    assert.equal((await released)[0], 0, "Windows file lock must be released");
  }
}

async function fingerprint(folder) {
  const hash = crypto.createHash("sha256");
  for (const name of (await fs.readdir(folder, { recursive: true })).sort()) {
    const file = path.join(folder, name);
    const stat = await fs.lstat(file);
    assert.ok(!stat.isSymbolicLink());
    hash.update(name);
    if (stat.isFile()) hash.update(await fs.readFile(file));
  }
  return hash.digest("hex");
}

async function seed(page, prefix, title, theme) {
  await page.evaluate(async ({ prefix, title, theme }) => {
    const draft = FDModel.sampleDocument();
    draft.title = title;
    localStorage.clear();
    localStorage.setItem(prefix + ".document.v3", JSON.stringify(draft));
    localStorage.setItem(prefix + ".prefs.v2", JSON.stringify({ theme }));
    draft.title += " recovery";
    await azkript.writeRecovery({ document: draft, title: draft.title, dirty: true });
  }, { prefix, title, theme });
}

async function verify(page, title, theme, archives) {
  const data = await page.evaluate(async () => {
    const entries = await azkript.listBackups({ recoveryArchive: true });
    return {
      title: document.querySelector("#docTitle").innerText,
      saved: JSON.parse(localStorage.getItem("azkript.document.v3")).title,
      theme: document.documentElement.dataset.theme,
      legacy: Object.keys(localStorage).filter(key => key.startsWith("fdstudio.")),
      recovery: (await azkript.readRecovery()).document.title,
      archives: await Promise.all(entries.map(async entry => (await azkript.readBackup(entry.id)).document.title)),
    };
  });
  assert.deepEqual(data, { title, saved: title, theme, legacy: [], recovery: title + " recovery", archives });
}

async function main() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "azkript-rename-"));
  try {
    const legacy = path.join(temp, "Final Draft Studio");
    const current = path.join(temp, "Azkript");
    await launch(temp, legacy, page => seed(page, "fdstudio", "Legacy draft", "dark"));
    const original = await fingerprint(legacy);
    if (process.platform === "win32") {
      await verifyLockedStartup(temp, path.join(legacy, "Local Storage", "leveldb", "CURRENT"));
    }
    await launch(temp, null, page => verify(page, "Legacy draft", "dark", []));
    const receipt = await fs.readFile(path.join(current, marker), "utf8");
    assert.match(receipt, /^Migrated from /);
    await launch(temp, null, page => verify(page, "Legacy draft", "dark", []));
    assert.equal(await fs.readFile(path.join(current, marker), "utf8"), receipt);

    const both = path.join(temp, "both profiles");
    const other = path.join(both, "Azkript");
    const old = path.join(both, "Final Draft Studio");
    await fs.cp(legacy, old, { recursive: true });
    await launch(both, other, page => seed(page, "azkript", "Current draft", "light"));
    assert.ok(!(await fs.readdir(other)).includes(marker), "explicit override must bypass migration");
    await launch(both, null, page => verify(page, "Current draft", "light", ["Legacy draft recovery"]));
    assert.ok((await fs.readdir(other)).includes(marker));
    await launch(both, null, async page => {
      await verify(page, "Current draft", "light", ["Legacy draft recovery"]);
      await page.locator("#startCenterClose").click();
      await page.locator('[data-ribbon-tab="file"]').click();
      await page.locator('.ribbon-tab-panel:not([hidden]) [data-ribbon-command="file-backup"]').click();
      await page.getByRole("button", { name: "Earlier recovery copies" }).click();
      await page.locator(".history-version", { hasText: "Legacy draft recovery" }).waitFor();
    });
    assert.equal(await fingerprint(legacy), original);
    assert.equal(await fingerprint(old), original);
    console.log("PASS: pre-rename draft, preferences, recovery, override isolation, conflicting profiles, restart and unchanged originals");
  } finally {
    await fs.rm(temp, { recursive: true, force: true, maxRetries: 15, retryDelay: 150 });
  }
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { launch, fingerprint };
