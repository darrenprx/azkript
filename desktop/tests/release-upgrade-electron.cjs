/* Seed and check the same disposable Windows profile across installed builds. */
'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { _electron } = require('playwright-core');

const [, , phase, executable, profile, draftPath, version] = process.argv;
const title = 'Disposable upgrade draft';
const recoveryTitle = 'Unsaved upgrade recovery';
const preferencesKey = 'azkript.prefs.v2';

(async () => {
  assert.ok(['seed', 'verify'].includes(phase));
  const env = { ...process.env, AZKRIPT_USER_DATA: profile, AZKRIPT_TEST_BACKGROUND: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ executablePath: executable, env, args: ['--mute-audio', '--disable-renderer-backgrounding'] });
  try {
    const info = await app.evaluate(({ app: main }) => ({ version: main.getVersion(), profile: main.getPath('userData') }));
    assert.equal(info.version, version);
    assert.equal(path.resolve(info.profile), path.resolve(profile));
    const page = await app.firstWindow();
    await page.waitForFunction(() => !document.querySelector('#appShell').classList.contains('is-loading'));
    const values = { draftPath, title, recoveryTitle, preferencesKey };
    if (phase === 'seed') {
      const seeded = await page.evaluate(async values => {
        const draft = FDModel.sampleDocument();
        draft.title = values.title;
        const save = await azkript.saveFile({ path: values.draftPath, contents: FDX.serialize(draft), documentId: draft.documentId });
        localStorage.setItem(values.preferencesKey, JSON.stringify({ theme: 'dark' }));
        const recovery = FDModel.sampleDocument();
        recovery.title = values.recoveryTitle;
        return { savedPath: save.path, recovered: await azkript.writeRecovery({ document: recovery, title: recovery.title, dirty: true }) };
      }, values);
      assert.equal(seeded.savedPath, draftPath);
      assert.equal(seeded.recovered, true);
    } else {
      await app.evaluate(({ dialog }, file) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
      }, draftPath);
      const preserved = await page.evaluate(async values => {
        const recovery = await azkript.readRecovery();
        const file = await azkript.openFile();
        return {
          draft: FDX.parse(file.contents).title,
          recovery: recovery?.document?.title,
          theme: JSON.parse(localStorage.getItem(values.preferencesKey) || '{}').theme,
        };
      }, values);
      assert.deepEqual(preserved, { draft: title, recovery: recoveryTitle, theme: 'dark' });
    }
    console.log(`PASS: ${phase} version ${version} using the shared disposable profile`);
  } finally {
    const child = app.process();
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      const timeout = setTimeout(() => child.kill(), 10000);
      try {
        await app.evaluate(({ app: main }) => main.exit(0)).catch(() => {});
        await exited;
      } finally { clearTimeout(timeout); }
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
