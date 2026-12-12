/* Azkript — one-time carry-over from the pre-rename profile folder.
 *
 * Electron derives `userData` from the application name, so renaming the app
 * means a returning user gets a brand-new, empty %APPDATA%\Azkript folder:
 * recent documents, window placement, the crash-recovery copy and the
 * renderer's Chromium-held document/prefs storage would all appear lost.
 *
 * This copies the old profile forward once. It never moves or deletes the old
 * folder, so rolling back to the previous build still finds its data, and it
 * leaves a marker after a complete copy. Retries preserve newer files.
 *
 * Kept free of Electron imports so the behaviour is unit-testable.
 */
"use strict";

const fsp = require("node:fs/promises");
const path = require("node:path");
const { BackupStore, canonicalPath, readFileVersion } = require("./document-safety");

const MARKER_NAME = ".migrated-from-final-draft-studio";
const CHROMIUM_STORES = new Set(["indexeddb", "local storage", "session storage"]);

// Do not carry Chromium network state, debugging ports, caches or abandoned
// atomic writes into the new profile. Locks on those files must not block it.
const PROFILE_ENTRIES = new Set([...CHROMIUM_STORES, "recent.json", "window-state.json", "recovery", "backups"]);

async function statIfPresent(file, stat = fsp.lstat) {
  try {
    return await stat(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

async function canCopy(source, destination) {
  if ((await statIfPresent(destination))?.isSymbolicLink()) return false;
  if ((await fsp.lstat(source)).isSymbolicLink()) {
    throw new Error("Cannot migrate a link from the legacy profile: " + source);
  }
  return true;
}

const COPY_OPTIONS = {
  recursive: true,
  force: false,
  errorOnExist: false,
  // fs.cp's link handling can replace an existing junction even with force disabled.
  filter: canCopy,
};

async function copyRecovery(source, destination, current) {
  if (!await canCopy(source, destination)) return;
  const from = path.join(source, "session.json");
  const to = path.join(destination, "session.json");
  if (!await statIfPresent(from) || !await canCopy(from, to)) return;
  if (!await statIfPresent(to)) {
    await fsp.mkdir(destination, { recursive: true });
    await fsp.cp(from, to, COPY_OPTIONS);
    return;
  }
  const legacy = await readFileVersion(from, { includeContents: true });
  if (legacy.identity === (await readFileVersion(to)).identity) return;

  // A different recovery slot must stay active. A separate content-addressed
  // bucket avoids pruning current history or duplicating a retry after a lock.
  const { document, title } = JSON.parse(legacy.contents);
  const documentId = "legacy-recovery:" + legacy.identity;
  const root = path.join(current, "backups");
  const history = new BackupStore(root);
  const bucket = history.bucket({ documentId });
  for (const folder of [root, path.join(root, bucket)]) {
    if ((await statIfPresent(folder))?.isSymbolicLink()) throw new Error("Cannot archive recovery through a link.");
  }
  const [existing] = await history.entriesIn(bucket);
  if (existing) {
    await history.read(existing.id);
  } else {
    await history.create({ documentId, document, title: title || document?.title, label: "Previous crash recovery" });
  }
}

async function copyChromiumStore(source, destination) {
  // A new Chromium database may exist by the time startup retries migration.
  // Keep each store intact and make a new copy visible only after all of it lands.
  if (await statIfPresent(destination)) return false;
  const stage = await fsp.mkdtemp(path.join(path.dirname(destination), ".migration-"));
  try {
    const stagedStore = path.join(stage, "store");
    await fsp.cp(source, stagedStore, COPY_OPTIONS);
    await fsp.rename(stagedStore, destination);
  } finally {
    await fsp.rm(stage, { recursive: true, force: true });
  }
  return true;
}

/**
 * Copy `legacyDir` into `userDataDir` once.
 *
 * @param {object} options
 * @param {string} options.userDataDir  Current (new) profile directory.
 * @param {string} options.legacyDir    Pre-rename profile directory.
 * @returns {Promise<{migrated: boolean, reason: string, copied: string[], preservedStores?: string[]}>}
 */
async function migrateProfile({ userDataDir, legacyDir }) {
  const current = path.resolve(userDataDir);
  const legacy = path.resolve(legacyDir);
  if (canonicalPath(current) === canonicalPath(legacy)) return { migrated: false, reason: "same-directory", copied: [] };

  const legacyStat = await statIfPresent(legacy, fsp.stat);
  if (!legacyStat) {
    return { migrated: false, reason: "no-legacy-profile", copied: [] };
  }
  if (!legacyStat.isDirectory()) {
    return { migrated: false, reason: "legacy-not-a-directory", copied: [] };
  }

  const marker = path.join(current, MARKER_NAME);
  if (await statIfPresent(marker)) {
    return { migrated: false, reason: "already-migrated", copied: [] };
  }

  await fsp.mkdir(current, { recursive: true });
  const entries = await fsp.readdir(legacy);
  const copied = [];
  const preservedStores = [];
  const failures = [];
  for (const entry of entries) {
    const key = entry.toLowerCase();
    if (!PROFILE_ENTRIES.has(key)) continue;
    try {
      const source = path.join(legacy, entry);
      const destination = path.join(current, entry);
      if (CHROMIUM_STORES.has(key)) {
        if (!await copyChromiumStore(source, destination)) {
          preservedStores.push(entry);
          continue;
        }
      } else if (key === "recovery") {
        await copyRecovery(source, destination, current);
      } else {
        await fsp.cp(source, destination, COPY_OPTIONS);
      }
      copied.push(entry);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length) throw new AggregateError(failures, "The legacy profile copy is incomplete");

  await fsp.writeFile(
    marker,
    `Migrated from ${legacy} on ${new Date().toISOString()}\n`,
    "utf8",
  );
  return { migrated: true, reason: "copied", copied, preservedStores };
}

module.exports = { migrateProfile, MARKER_NAME };
