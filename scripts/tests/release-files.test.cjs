'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const asar = require('@electron/asar');
const { runtimeFiles } = require('../lib/release-files.cjs');

test('the pinned ASAR creates an archive with a separately unpacked helper', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'azkript-asar-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'app');
  const archive = path.join(root, 'app.asar');
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, 'index.html'), 'editor');
  fs.writeFileSync(path.join(source, 'helper.ps1'), 'helper');

  await asar.createPackageWithOptions(source, archive, { unpack: '*.ps1' });
  assert.equal(asar.extractFile(archive, 'index.html').toString(), 'editor');
  assert.equal(fs.readFileSync(path.join(`${archive}.unpacked`, 'helper.ps1'), 'utf8'), 'helper');
});

test('the packager temp dependency cleans up literal paths in both modes', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'azkript-packager-temp-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const requireFromInstaller = createRequire(require.resolve('electron-winstaller'));
  const temp = requireFromInstaller('temp').track();

  const asyncFolder = temp.mkdirSync({ dir: root, prefix: 'async [folder] ' });
  fs.writeFileSync(path.join(asyncFolder, 'child'), 'temporary');
  assert.equal((await temp.cleanup()).dirs, 1);
  assert.deepEqual(fs.readdirSync(root), []);

  const syncFolder = temp.mkdirSync({ dir: root, prefix: 'sync [folder] ' });
  fs.writeFileSync(path.join(syncFolder, 'child'), 'temporary');
  assert.equal(temp.cleanupSync().dirs, 1);
  assert.deepEqual(fs.readdirSync(root), []);
});
test('release inventory follows packaging rules and automatically includes new runtime files', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'azkript-inventory-'));
  try {
    fs.mkdirSync(path.join(root, 'app/tests'), { recursive: true });
    fs.mkdirSync(path.join(root, 'desktop/tests'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ build: { files: ['app/**/*', '!app/tests/**/*', 'desktop/**/*', '!desktop/tests/**/*', 'README.md', 'package.json'] } }));
    for (const file of ['app/new-module.js', 'app/tests/private-test.cjs', 'desktop/security.js', 'desktop/tests/test.cjs', 'README.md']) fs.writeFileSync(path.join(root, file), 'fixture');
    assert.deepEqual(runtimeFiles(root), ['README.md', 'app/new-module.js', 'desktop/security.js']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
