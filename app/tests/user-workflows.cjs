/* Background-only regressions for real writing and saving workflows. */
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../..');
const { chromium } = require(path.join(root, 'node_modules/playwright-core'));
const url = pathToFileURL(path.join(root, 'app/index.html')).href;

(async () => {
  const browser = await chromium.launch({ headless: true,
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--mute-audio'] });
  let failures = 0;
  async function check(name, run, desktop = false) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    try {
      await page.addInitScript(({ desktop }) => {
        localStorage.clear();
        localStorage.setItem('azkript.prefs.v2', JSON.stringify({ startCenter: false, smartTypeEnabled: false }));
        if (!desktop) return;
        window.__desktop = { recovery: null, clears: 0, confirmed: 0, cancelled: 0, saves: [] };
        window.azkript = {
          isDesktop: true, platform: 'win32', getInfo: async () => ({ version: 'test' }),
          readRecovery: async () => null, recent: async () => [], touchRecent: async () => true,
          updateState: value => { window.__desktop.state = value; },
          writeRecovery: async value => { window.__desktop.recovery = structuredClone(value); return true; },
          clearRecovery: async () => { window.__desktop.recovery = null; window.__desktop.clears++; },
          onCommand: cb => { window.__command = cb; }, onRequestSave: cb => { window.__requestSave = cb; },
          saveFile: options => new Promise(resolve => {
            window.__desktop.saves.push(options);
            window.__finishSave = () => resolve({ path: 'C:/temporary/draft.fdx', name: 'draft.fdx' });
          }),
          confirmClose: () => { window.__desktop.confirmed++; },
          cancelClose: () => { window.__desktop.cancelled++; },
        };
      }, { desktop });
      await page.goto(url);
      await page.waitForFunction(() => !document.querySelector('#appShell').classList.contains('is-loading'));
      if (desktop) await page.waitForFunction(() => !!window.__command);
      await run(page);
      assert.deepEqual(errors, []);
      console.log('PASS: ' + name);
    } catch (error) { failures++; console.error('FAIL: ' + name + '\n' + error.stack); }
    finally { await context.close(); }
  }
  const action = page => page.locator('.para[data-type="Action"]').first();
  const append = async (page, text) => { await action(page).click(); await page.keyboard.press('End'); await page.keyboard.type(text); };
  const revert = async page => {
    await page.evaluate(() => document.querySelector('[data-ribbon-command="file-revert"]').click());
    await page.locator('#appDialog .btn--danger').click();
    await page.waitForFunction(() => !document.querySelector('#appDialog').open);
  };
  await check('zero-width Unicode search terminates in the actual background worker', async page => {
    await action(page).fill('😀AZKRIPT_ZEROWIDTH_MARKER_93817');
    await page.keyboard.press('Control+f');
    await page.locator('[data-find-option="regex"]').click();
    await page.locator('#findInput').fill('AZKRIPT_ZEROWIDTH_MARKER_93817|(?=.)');
    await page.waitForFunction(() => document.querySelector('#findCount').textContent === '1 result');
    assert.equal(await page.locator('.find-result').count(), 1);
  });
  await check('IME confirmation does not split a paragraph or run shortcuts', async page => {
    const before = await page.locator('.para').count();
    await action(page).click();
    await action(page).evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
    assert.equal(await page.locator('.para').count(), before);
    await action(page).evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, isComposing: true, bubbles: true, cancelable: true })));
    assert.equal(await page.locator('#commandDialog').evaluate(el => el.open), false);
  });
  await check('Replace one expands regex captures and named groups', async page => {
    await action(page).fill('Alpha Alpha');
    await page.keyboard.press('Control+h');
    await page.locator('[data-find-option="regex"]').click();
    await page.locator('#findInput').fill('(?<word>Alpha)');
    await page.locator('#replaceInput').fill('$<word>/$12/$$');
    await page.locator('#findReplaceOne').click();
    assert.equal(await action(page).innerText(), 'Alpha/Alpha2/$ Alpha');
    await page.locator('#findReplaceAll').click();
    assert.equal(await action(page).innerText(), 'Alpha/Alpha2/$/Alpha/Alpha2/$2/$ Alpha/Alpha2/$');
  });
  await check('a browser import survives reload without an extra edit', async page => {
    await page.locator('#fileInput').setInputFiles(path.join(root, 'examples/sample.fdx'));
    await page.waitForFunction(() => document.querySelector('#docTitle').textContent === 'sample');
    const savedTitle = await page.evaluate(() => JSON.parse(localStorage.getItem('azkript.document.v3')).title);
    assert.equal(savedTitle, 'sample');
    // Remove the setup script on a new page so persisted data can be read as-is.
    const reopened = await page.context().newPage();
    await reopened.goto(url);
    await reopened.waitForFunction(() => !document.querySelector('#appShell').classList.contains('is-loading'));
    assert.equal(await reopened.locator('#docTitle').innerText(), 'sample');
  });
  await check('a slow file drop cannot replace a draft opened during the read', async page => {
    await page.evaluate(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([''], 'late.fdx'));
      window.azkript.pathForFile = () => 'late.fdx';
      window.azkript.readFile = () => new Promise(resolve => { window.finishDrop = resolve; });
      window.dispatchEvent(new DragEvent('drop', {dataTransfer:transfer, cancelable:true}));
    });
    await page.evaluate(() => window.__command({command:'new'}));
    await page.evaluate(() => {
      window.finishDrop({name:'late.fdx', contents:FDX.serialize(FDModel.sampleDocument())});
    });
    assert.equal(await page.locator('#docTitle').innerText(), 'Untitled Screenplay');
  }, true);
  await check('browser import preserves UTF-16 FDX text', async page => {
    const xml = '<?xml version="1.0" encoding="UTF-16"?><FinalDraft Title="Écriture"><Content><Paragraph Type="Action"><Text>東京 😀</Text></Paragraph></Content></FinalDraft>';
    await page.locator('#fileInput').setInputFiles({ name: 'unicode.fdx', mimeType: 'application/xml',
      buffer: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, 'utf16le')]) });
    await page.waitForFunction(() => document.querySelector('#docTitle').textContent === 'Écriture');
    assert.equal(await action(page).innerText(), '東京 😀');
  });
  await check('Revert uses the latest browser autosave', async page => {
    await append(page, ' AUTOSAVED');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('azkript.document.v3')).paragraphs.some(p => p.html.includes('AUTOSAVED')));
    await append(page, ' UNSAVED');
    await revert(page);
    assert.match(await action(page).innerText(), /AUTOSAVED/);
    assert.doesNotMatch(await action(page).innerText(), /UNSAVED/);
  });
  await check('a blocked browser save gives one warning on each manual attempt and keeps edits', async page => {
    await page.evaluate(() => {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'azkript.document.v3') throw new DOMException('Storage full', 'QuotaExceededError');
        setItem.call(this, key, value);
      };
    });
    await action(page).fill('Still here.');
    const notices = page.locator('.toast--error:not(.is-leaving)');
    for (let attempt = 0; attempt < 2; attempt++) {
      await page.keyboard.press('Control+s');
      assert.equal(await notices.count(), 1);
      assert.equal(await action(page).innerText(), 'Still here.');
      assert.equal(await page.locator('body.is-dirty').count(), 1);
      await notices.click();
    }
  });
  await check('edits during Save remain recoverable and Revert restores bytes actually saved', async page => {
    await append(page, ' SAVED-BEFORE');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => !!window.__finishSave);
    await append(page, ' EDITED-DURING');
    await page.waitForFunction(() => window.__desktop.recovery?.document.paragraphs.some(p => p.html.includes('EDITED-DURING')));
    await page.evaluate(() => window.__finishSave());
    await page.waitForFunction(() => !document.querySelector('#saveState').classList.contains('is-busy'));
    assert.equal(await page.evaluate(() => window.__desktop.state.dirty), true);
    assert.ok(await page.evaluate(() => window.__desktop.recovery), 'unsaved edits must keep a recovery copy');
    await revert(page);
    assert.match(await action(page).innerText(), /SAVED-BEFORE/);
    assert.doesNotMatch(await action(page).innerText(), /EDITED-DURING/);
  }, true);
  await check('Save on close refuses to discard edits made during the write', async page => {
    await append(page, ' BEFORE-CLOSE');
    await page.evaluate(() => { window.__requestSave(); });
    await page.waitForFunction(() => !!window.__finishSave);
    await append(page, ' AFTER-CLOSE');
    await page.evaluate(() => window.__finishSave());
    await page.waitForFunction(() => !document.querySelector('#saveState').classList.contains('is-busy'));
    assert.equal(await page.evaluate(() => window.__desktop.confirmed), 0);
    assert.equal(await page.evaluate(() => window.__desktop.cancelled), 1);
  }, true);
  await check('ribbon Close discards editor text and clears the native dirty flag', async page => {
    await append(page, ' DISCARDED-BY-CLOSE');
    await page.waitForFunction(() => !!window.__desktop.recovery);
    await page.evaluate(() => document.querySelector('[data-ribbon-command="file-close"]').click());
    await page.locator('#appDialog .btn--danger').click();
    await page.waitForFunction(() => document.querySelector('#startCenter').open && !window.__desktop.recovery);
    assert.equal(await page.evaluate(() => window.__desktop.state.dirty), false);
    assert.doesNotMatch(await action(page).evaluate(el => el.textContent), /DISCARDED-BY-CLOSE/);
  }, true);
  await check('the first edit immediately arms the native unsaved-changes guard', async page => {
    const dirty = await action(page).evaluate(el => {
      el.append(' immediate edit');
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
      return window.__desktop.state.dirty;
    });
    assert.equal(dirty, true);
  }, true);
  await check('a pending Save cannot attach its path to a different document', async page => {
    await append(page, ' SAVE-PENDING');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => !!window.__finishSave);
    await page.keyboard.press('Control+n');
    assert.equal(await page.locator('#appDialog').evaluate(el => el.open), false);
    assert.equal(await page.locator('#docTitle').innerText(), 'The Last Signal');
    assert.match(await action(page).innerText(), /SAVE-PENDING/);
    await page.evaluate(() => window.__finishSave());
    await page.waitForFunction(() => !document.querySelector('#saveState').classList.contains('is-busy'));
  }, true);
  await check('a late native file picker result cannot replace a newly opened draft', async page => {
    await page.evaluate(() => {
      window.azkript.openFile = () => new Promise(resolve => { window.__finishOpen = resolve; });
      window.__pendingOpen = window.__command({ command: 'open' });
    });
    await page.waitForFunction(() => !!window.__finishOpen);
    await page.evaluate(() => window.__command({ command: 'new' }));
    await page.evaluate(async () => {
      const doc = FDModel.sampleDocument();
      doc.title = 'Late picker';
      window.__finishOpen({ name: 'Late picker.fdx', contents: FDX.serialize(doc) });
      await window.__pendingOpen;
    });
    assert.equal(await page.locator('#docTitle').innerText(), 'Untitled Screenplay');
  }, true);
  await check('opening a different draft clears the previous Find results', async page => {
    await page.keyboard.press('Control+f');
    await page.locator('#findInput').fill('signal');
    await page.locator('.find-result').first().waitFor();
    await page.evaluate(() => window.__command({ command: 'new' }));
    assert.equal(await page.locator('#findDialog').evaluate(dialog => dialog.open), false);
    await page.keyboard.press('Control+f');
    await page.locator('#findInput').fill('signal');
    await page.waitForFunction(() => document.querySelector('#findCount').textContent === '0 results');
    assert.equal(await page.locator('.find-result').count(), 0);
  }, true);
  await check('switching drafts stops the previous table read', async page => {
    await page.evaluate(async () => {
      window.speechSynthesis.speak = () => {};
      await window.__command({ command: 'table-read' });
    });
    await page.waitForFunction(() => document.body.classList.contains('read-open'));
    await page.evaluate(() => window.__command({ command: 'new' }));
    assert.equal(await page.locator('#docTitle').innerText(), 'Untitled Screenplay');
    assert.equal(await page.locator('#readDock').evaluate(dock => dock.classList.contains('is-open')), false);
  }, true);
  await check('opening an FDXT creates a new screenplay without overwriting its template', async page => {
    for (const [index, [extension, template]] of [['fdx', true], ['fdxt', false]].entries()) {
      await page.evaluate(async ({ extension, template }) => window.__command({ command: 'open-document', payload: {
        path: `C:/templates/My Template.${extension}`, name: `My Template.${extension}`,
        contents: FDX.serialize(FDModel.sampleDocument(), { template }),
      } }), { extension, template });
      await page.keyboard.press('Control+s');
      await page.waitForFunction(count => window.__desktop.saves.length === count, index + 1);
      assert.equal(await page.evaluate(index => window.__desktop.saves[index].path, index), null);
      await page.evaluate(() => window.__finishSave());
      await page.waitForFunction(() => !document.querySelector('#saveState').classList.contains('is-busy'));
    }
  }, true);
  await check('multiline paste keeps the suffix after the pasted lines', async page => {
    await action(page).fill('beforeAFTER');
    await action(page).evaluate(el => {
      const range = document.createRange(); range.setStart(el.firstChild, 6); range.collapse(true);
      window.getSelection().removeAllRanges(); window.getSelection().addRange(range);
      const data = new DataTransfer(); data.setData('text/plain', 'ONE\nTWO');
      el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    });
    const pasted = await action(page).evaluate(el => [el.textContent, el.nextElementSibling.textContent]);
    assert.deepEqual(pasted, ['beforeONE', 'TWOAFTER']);
    await page.keyboard.type('!');
    assert.equal(await action(page).evaluate(el => el.nextElementSibling.textContent), 'TWO!AFTER');
  });
  await check('ribbon Paste updates saved content and undo history', async page => {
    await action(page).fill('before');
    await page.keyboard.press('End');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => ' PASTED' } });
    });
    await page.locator('.ribbon-tab-panel:not([hidden]) [data-ribbon-command="edit-paste"]').click();
    await page.waitForTimeout(150);
    assert.equal(await action(page).innerText(), 'before PASTED');
    await page.keyboard.press('Control+s');
    assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('azkript.document.v3')).paragraphs.some(p => p.html.includes('PASTED'))));
    await page.keyboard.press('Control+z');
    assert.doesNotMatch(await action(page).innerText(), /PASTED/);
  });
  await check('screenplay help filters local tips and reports empty results', async page => {
    await page.locator('[data-ribbon-tab="tools"]').click();
    await page.locator('.ribbon-tab-panel:not([hidden]) [data-ribbon-command="tools-ask"]').click();
    const search = page.locator('#appDialog input[type="search"]');
    await search.fill('dual dialogue');
    assert.match(await page.locator('#dialogBody').innerText(), /Ctrl\+D/);
    assert.doesNotMatch(await page.locator('#dialogBody').innerText(), /Revision Mode/);
    await search.fill('no such tip');
    assert.match(await page.locator('#dialogBody').innerText(), /No matching/);
    await search.clear();
    assert.match(await page.locator('#dialogBody').innerText(), /Revision Mode/);
  });
  await browser.close();
  if (failures) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
