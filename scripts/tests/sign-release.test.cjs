'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');

if (process.platform === 'win32') {
  test('signed builds stop before packaging without a publisher or online timestamping', () => {
    const script = path.resolve(__dirname, '../sign-release.ps1');
    for (const [offline, expected] of [
      ['true', /require online timestamping/],
      ['false', /No current, issuer-signed code signing certificate/],
    ]) {
      const result = spawnSync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-File', script, '0'.repeat(40),
      ], {
        encoding: 'utf8', windowsHide: true, timeout: 30000,
        env: { ...process.env, ELECTRON_BUILDER_OFFLINE: offline },
      });
      assert.equal(result.status, 1, result.error?.message);
      assert.match(result.stderr, expected);
    }
  });
}
