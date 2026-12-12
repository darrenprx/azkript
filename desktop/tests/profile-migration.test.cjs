/* Tests for the desktop profile carry-over from the pre-rename folder.
 *
 * The rename changes Electron's derived userData path, so this module is what
 * keeps an existing user's recent files, window state and recovery copy. The
 * behaviour worth protecting is: copy once, never clobber newer files, never
 * delete the old profile, and stay a no-op when there is nothing to carry.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { migrateProfile, MARKER_NAME } = require("../profile-migration.js");
const { BackupStore } = require("../document-safety.js");

async function makeTemp() {
  return fsp.mkdtemp(path.join(os.tmpdir(), "azkript-migration-"));
}

async function seedProfile(dir) {
  await fsp.mkdir(path.join(dir, "recovery"), { recursive: true });
  await fsp.mkdir(path.join(dir, "Local Storage"), { recursive: true });
  await fsp.mkdir(path.join(dir, "Cache"), { recursive: true });
  await fsp.writeFile(
    path.join(dir, "recent.json"),
    JSON.stringify({ version: 1, items: [{ path: "C:\\scripts\\a.fdx", name: "a.fdx" }] }),
  );
  await fsp.writeFile(path.join(dir, "window-state.json"), JSON.stringify({ width: 1200 }));
  await fsp.writeFile(path.join(dir, "recovery", "session.json"), JSON.stringify({ document: {} }));
  await fsp.writeFile(path.join(dir, "Local Storage", "leveldb.log"), "document-bytes");
  await fsp.writeFile(path.join(dir, "Cache", "cache-file"), "throwaway");
}

test("copies the pre-rename profile forward once and leaves the original", async () => {
  const temp = await makeTemp();
  try {
    const legacy = path.join(temp, "Final Draft Studio");
    const userData = path.join(temp, "Azkript");
    await seedProfile(legacy);

    const first = await migrateProfile({ userDataDir: userData, legacyDir: legacy });
    assert.equal(first.migrated, true);
    assert.equal(first.reason, "copied");

    assert.deepEqual(JSON.parse(await fsp.readFile(path.join(userData, "recent.json"), "utf8")), {
      version: 1,
      items: [{ path: "C:\\scripts\\a.fdx", name: "a.fdx" }],
    });
    assert.equal(fs.existsSync(path.join(userData, "window-state.json")), true);
    assert.equal(fs.existsSync(path.join(userData, "recovery", "session.json")), true);
    assert.equal(fs.existsSync(path.join(userData, "Local Storage", "leveldb.log")), true);
    /* Machine caches are skipped; copying them is slow and can hit locks. */
    assert.equal(fs.existsSync(path.join(userData, "Cache")), false);

    /* The old profile must survive so a rollback still works. */
    assert.equal(fs.existsSync(path.join(legacy, "recent.json")), true);

    const second = await migrateProfile({ userDataDir: userData, legacyDir: legacy });
    assert.equal(second.migrated, false);
    assert.equal(second.reason, "already-migrated");
    assert.equal(fs.existsSync(path.join(userData, MARKER_NAME)), true);
  } finally {
    await fsp.rm(temp, { recursive: true, force: true });
  }
});

test("a repeat run never overwrites work done in the new profile", async () => {
  const temp = await makeTemp();
  try {
    const legacy = path.join(temp, "Final Draft Studio");
    const userData = path.join(temp, "Azkript");
    await seedProfile(legacy);
    await migrateProfile({ userDataDir: userData, legacyDir: legacy });

    await fsp.writeFile(path.join(userData, "recent.json"), JSON.stringify({ items: ["newer"] }));
    await migrateProfile({ userDataDir: userData, legacyDir: legacy });
    assert.deepEqual(JSON.parse(await fsp.readFile(path.join(userData, "recent.json"), "utf8")), {
      items: ["newer"],
    });

    /* Also prove the copy itself does not clobber, not just the marker: drop
     * the marker and re-run, simulating a partially restored profile. */
    await fsp.rm(path.join(userData, MARKER_NAME), { force: true });
    const forced = await migrateProfile({ userDataDir: userData, legacyDir: legacy });
    assert.equal(forced.migrated, true, "a missing marker allows a retry");
    assert.deepEqual(
      JSON.parse(await fsp.readFile(path.join(userData, "recent.json"), "utf8")),
      { items: ["newer"] },
      "existing files survive a retry",
    );
  } finally {
    await fsp.rm(temp, { recursive: true, force: true });
  }
});

test("is a no-op without a legacy profile, or when both paths are the same", async () => {
  const temp = await makeTemp();
  try {
    const missing = await migrateProfile({
      userDataDir: path.join(temp, "Azkript"),
      legacyDir: path.join(temp, "Final Draft Studio"),
    });
    assert.deepEqual(missing, { migrated: false, reason: "no-legacy-profile", copied: [] });
    assert.equal(fs.existsSync(path.join(temp, "Azkript")), false);

    const same = path.join(temp, "one");
    await fsp.mkdir(same, { recursive: true });
    assert.equal((await migrateProfile({ userDataDir: same, legacyDir: same })).reason, "same-directory");

    const notDir = path.join(temp, "file-profile");
    await fsp.writeFile(notDir, "not a directory");
    assert.equal(
      (await migrateProfile({ userDataDir: path.join(temp, "Azkript2"), legacyDir: notDir })).reason,
      "legacy-not-a-directory",
    );
  } finally {
    await fsp.rm(temp, { recursive: true, force: true });
  }
});

test("retries an incomplete migration without overwriting the new profile", async () => {
  const temp = await makeTemp();
  try {
    const legacy = path.join(temp, "Final Draft Studio");
    const userData = path.join(temp, "Azkript");
    const recovery = path.join(userData, "recovery");
    const recent = path.join(userData, "recent.json");
    const marker = path.join(userData, MARKER_NAME);
    await seedProfile(legacy);
    const oldMarker = process.platform === "win32" ? MARKER_NAME.toUpperCase() : MARKER_NAME;
    await fsp.writeFile(path.join(legacy, oldMarker), "marker from a prior profile backup");
    await fsp.mkdir(userData);
    await fsp.writeFile(recovery, "blocks the recovery directory");

    const failure = await migrateProfile({ userDataDir: userData, legacyDir: legacy }).catch(error => error);
    assert.equal(fs.existsSync(marker), false, "an incomplete copy must leave the migration eligible for retry");
    assert.ok(failure instanceof AggregateError);
    assert.deepEqual(failure.errors.map(error => error.code), [process.platform === "win32" ? "EEXIST" : "ENOTDIR"]);
    assert.ok(fs.existsSync(recent));
    assert.ok(fs.existsSync(path.join(userData, "window-state.json")), "copy entries after the failed one");
    assert.equal(await fsp.readFile(recovery, "utf8"), "blocks the recovery directory");

    await fsp.unlink(recovery);
    await fsp.writeFile(recent, "newer recent files");
    const retry = await migrateProfile({ userDataDir: userData, legacyDir: legacy });
    assert.equal(retry.reason, "copied");
    assert.equal(await fsp.readFile(path.join(recovery, "session.json"), "utf8"), '{"document":{}}');
    assert.equal(await fsp.readFile(recent, "utf8"), "newer recent files");
    assert.ok(fs.existsSync(path.join(legacy, "recovery", "session.json")));
    assert.match(await fsp.readFile(marker, "utf8"), /^Migrated from /);
  } finally {
    await fsp.rm(temp, { recursive: true, force: true });
  }
});

test("preserves a junction or symlink already in the current profile", async () => {
  const temp = await makeTemp();
  try {
    const legacy = path.join(temp, "Final Draft Studio");
    const userData = path.join(temp, "Azkript");
    const original = path.join(temp, "original");
    const newer = path.join(temp, "newer");
    for (const dir of [legacy, userData, original, newer]) await fsp.mkdir(dir);
    await fsp.symlink(original, path.join(legacy, "recovery"), "junction");
    await fsp.symlink(newer, path.join(userData, "recovery"), "junction");

    await migrateProfile({ userDataDir: userData, legacyDir: legacy });
    assert.equal(await fsp.readlink(path.join(userData, "recovery")), newer);
  } finally {
    await fsp.rm(temp, { recursive: true, force: true });
  }
});

test("keeps an existing Chromium storage directory intact", async () => {
  const temp = await makeTemp();
  try {
    const legacy = path.join(temp, "Final Draft Studio");
    const userData = path.join(temp, "Azkript");
    const legacyStorage = path.join(legacy, "Local Storage");
    const newStorage = path.join(userData, "Local Storage");
    await seedProfile(legacy);
    await fsp.mkdir(newStorage, { recursive: true });
    await fsp.writeFile(path.join(newStorage, "CURRENT"), "new manifest");

    const result = await migrateProfile({ userDataDir: userData, legacyDir: legacy });
    assert.deepEqual(result.preservedStores, ["Local Storage"]);
    assert.deepEqual(await fsp.readdir(newStorage), ["CURRENT"]);
    assert.equal(await fsp.readFile(path.join(newStorage, "CURRENT"), "utf8"), "new manifest");
    assert.equal(await fsp.readFile(path.join(legacyStorage, "leveldb.log"), "utf8"), "document-bytes");
  } finally {
    await fsp.rm(temp, { recursive: true, force: true });
  }
});

test("archives a conflicting legacy recovery once, even across a partial retry", async t => {
  const temp = await makeTemp();
  t.after(() => fsp.rm(temp, { recursive: true, force: true }));
  const legacyDir = path.join(temp, "Final Draft Studio");
  const userDataDir = path.join(temp, "Azkript");
  const history = new BackupStore(path.join(userDataDir, "backups"));
  const session = dir => path.join(dir, "recovery", "session.json");
  const draft = title => JSON.stringify({ title, document: { title, paragraphs: [{ type: "Action", html: title }] } });
  await seedProfile(legacyDir);
  await fsp.mkdir(path.join(userDataDir, "recovery"), { recursive: true });
  await fsp.writeFile(session(legacyDir), draft("Earlier"));
  await fsp.writeFile(session(userDataDir), draft("Current"));
  const blocker = path.join(userDataDir, "window-state.json");
  await fsp.mkdir(blocker);
  await assert.rejects(migrateProfile({ legacyDir, userDataDir }), AggregateError);
  await fsp.rmdir(blocker);
  await migrateProfile({ legacyDir, userDataDir });
  assert.equal(await fsp.readFile(session(userDataDir), "utf8"), draft("Current"));
  assert.equal(await fsp.readFile(session(legacyDir), "utf8"), draft("Earlier"));
  const entries = await history.list({ recoveryArchive: true });
  assert.deepEqual(entries.map(item => item.title), ["Earlier"]);
  assert.deepEqual((await history.read(entries[0].id)).document, JSON.parse(draft("Earlier")).document);
});

test("a retry after copying recovery does not archive the identical session", async t => {
  const temp = await makeTemp();
  t.after(() => fsp.rm(temp, { recursive: true, force: true }));
  const legacyDir = path.join(temp, "Final Draft Studio");
  const userDataDir = path.join(temp, "Azkript");
  await seedProfile(legacyDir);
  await fsp.writeFile(path.join(legacyDir, "DevToolsActivePort"), "stale");
  await fsp.writeFile(path.join(legacyDir, "recovery", ".session.json.old.tmp"), "partial");
  await fsp.mkdir(path.join(legacyDir, "Network"));
  await migrateProfile({ legacyDir, userDataDir });
  await fsp.unlink(path.join(userDataDir, MARKER_NAME));
  await migrateProfile({ legacyDir, userDataDir });
  assert.deepEqual(await fsp.readdir(path.join(userDataDir, "recovery")), ["session.json"]);
  for (const item of ["Network", "DevToolsActivePort", "backups"]) {
    assert.equal(fs.existsSync(path.join(userDataDir, item)), false);
  }
});

test("a junction inside a legacy database cannot redirect the new profile", async t => {
  const temp = await makeTemp();
  t.after(() => fsp.rm(temp, { recursive: true, force: true }));
  const legacyDir = path.join(temp, "Final Draft Studio");
  const userDataDir = path.join(temp, "Azkript");
  await seedProfile(legacyDir);
  const link = path.join(legacyDir, "Local Storage", "leveldb");
  await fsp.symlink(path.join(legacyDir, "Cache"), link, "junction");
  await assert.rejects(migrateProfile({ legacyDir, userDataDir }), AggregateError);
  assert.equal(fs.existsSync(path.join(userDataDir, "Local Storage")), false);
  assert.equal(fs.existsSync(path.join(userDataDir, MARKER_NAME)), false);
  await fsp.unlink(link);
  await migrateProfile({ legacyDir, userDataDir });
  assert.ok(fs.existsSync(path.join(userDataDir, MARKER_NAME)));
});
