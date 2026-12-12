'use strict';
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function version(value) {
  const match = typeof value === 'string' && value.match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  if (!match) throw new Error('Use a stable major.minor.patch release version.');
  const parts = match.slice(1).map(Number);
  if (!parts.every(Number.isSafeInteger)) throw new Error('Invalid release version.');
  return parts;
}
function compareVersions(a,b) { const left=version(a),right=version(b);for(let i=0;i<3;i++)if(left[i]!==right[i])return left[i]>right[i]?1:-1;return 0; }
function validateManifest(manifest) {
  if(manifest?.format!=='azkript-release'||manifest.schemaVersion!==1)throw new Error('Unsupported release manifest.');
  version(manifest.version);
  if(!Array.isArray(manifest.artifacts)||!manifest.artifacts.length)throw new Error('Release artifacts are missing.');
  const seen=new Set();
  for(const artifact of manifest.artifacts){
    if(typeof artifact.file!=='string'||path.basename(artifact.file)!==artifact.file||/[\\/:]/.test(artifact.file)||!/^Azkript[-\w.]+\.exe$/.test(artifact.file))throw new Error('Invalid release artifact path.');
    if(seen.has(artifact.file)||!/^[a-f0-9]{64}$/.test(artifact.sha256)||!Number.isSafeInteger(artifact.size)||artifact.size<=0)throw new Error('Invalid release artifact metadata.');
    seen.add(artifact.file);
  }
  return manifest;
}
async function signature(filename) {
  // The path is passed via the environment rather than interpolated into PowerShell code.
  const env={...process.env,AZKRIPT_SIGNATURE_FILE:filename};
  // Windows PowerShell must rebuild its own module path when a developer
  // launched the app from PowerShell 7, whose module binaries use another CLR.
  for(const key of Object.keys(env))if(key.toLowerCase()==='psmodulepath')delete env[key];
  const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = `
    $ErrorActionPreference = 'Stop'
    $s = Get-AuthenticodeSignature -LiteralPath $env:AZKRIPT_SIGNATURE_FILE
    $v = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($env:AZKRIPT_SIGNATURE_FILE)
    @{
      status = [string]$s.Status
      thumbprint = [string]$s.SignerCertificate.Thumbprint
      timestamped = ($null -ne $s.TimeStamperCertificate)
      productName = [string]$v.ProductName
      productVersion = [string]$v.ProductVersion
      originalFilename = [string]$v.OriginalFilename
    } | ConvertTo-Json -Compress`;
  const { stdout } = await run(powershell, ['-NoProfile', '-NonInteractive', '-Command', command],
    { env, windowsHide: true, timeout: 30000, maxBuffer: 32768 });
  return JSON.parse(stdout.trim());
}
async function matchesArtifact(filename, artifact, copy) {
  const hash = crypto.createHash('sha256');
  let size = 0;
  // end is inclusive. Read one extra byte to detect growth without following it indefinitely.
  for await (const chunk of createReadStream(filename, { end: artifact.size })) {
    size += chunk.length;
    if (size > artifact.size) return false;
    hash.update(chunk);
    if (copy) await copy.writeFile(chunk);
  }
  return size === artifact.size && hash.digest('hex') === artifact.sha256;
}

async function stageRelease({ manifestPath, currentVersion, directory, trustedThumbprint, rollback = false, verifySignature = signature }) {
  if (!/^[a-f0-9]{40}$/i.test(trustedThumbprint)) throw new Error('A trusted signing identity must be configured before staging updates.');
  const stat = await fs.stat(manifestPath);
  if (stat.size > 1024 * 1024) throw new Error('Release manifest is too large.');
  const manifest = validateManifest(JSON.parse(await fs.readFile(manifestPath, 'utf8')));
  const order = compareVersions(manifest.version, currentVersion);
  if (rollback ? order >= 0 : order <= 0) throw new Error(rollback ? 'Rollback must use an earlier release.' : 'Update must use a newer release.');
  const artifact = manifest.artifacts.find(a => a.file === `Azkript-Setup-${manifest.version}.exe`);
  if (!artifact) throw new Error('The versioned setup artifact is missing.');
  const source = path.join(path.dirname(manifestPath), artifact.file);
  const sourceStat = await fs.stat(source);
  if (!sourceStat.isFile() || sourceStat.size !== artifact.size || artifact.size > 512 * 1024 * 1024) throw new Error('Installer failed its hash/size check.');

  await fs.mkdir(directory, { recursive: true });
  const folder = await fs.mkdtemp(path.join(directory, `${manifest.version}-`));
  const target = path.join(folder, artifact.file);
  try {
    const copy = await fs.open(target, 'wx');
    try {
      if (!await matchesArtifact(source, artifact, copy)) throw new Error('Installer failed its hash/size check.');
    } finally {
      await copy.close();
    }
    const signed = await verifySignature(target);
    if (signed.status !== 'Valid' || signed.thumbprint?.toLowerCase() !== trustedThumbprint.toLowerCase()) throw new Error('Installer does not have a valid signature from the trusted publisher.');
    if (!signed.timestamped) throw new Error('Installer signature is missing its timestamp.');
    if (signed.productName !== 'Azkript' || signed.productVersion !== manifest.version) throw new Error('Installer product/version metadata does not match the release manifest.');
    if (signed.originalFilename !== artifact.file) throw new Error('Expected the signed Azkript Setup installer for this version.');
    if (!await matchesArtifact(target, artifact)) throw new Error('Staged installer changed during verification.');
    const receipt = {
      version: manifest.version, fromVersion: currentVersion, rollback, sha256: artifact.sha256,
      signer: signed.thumbprint, timestamped: signed.timestamped, originalFilename: signed.originalFilename,
      productName: signed.productName, productVersion: signed.productVersion,
    };
    await fs.writeFile(path.join(folder, 'receipt.json'), JSON.stringify(receipt, null, 2), { flag: 'wx' });
    return { version: manifest.version, path: target, sha256: artifact.sha256 };
  } catch (error) {
    await fs.rm(folder, { recursive: true, force: true });
    throw error;
  }
}
module.exports = { version, compareVersions, validateManifest, stageRelease, signature, sha256 };
