param([Parameter(Mandatory=$true)][string]$CertificateThumbprint, [string]$TimestampServer = 'http://timestamp.digicert.com')
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1') -Force
$taskRoot = Split-Path $PSScriptRoot -Parent
$taskPackage = Get-Content -LiteralPath (Join-Path $taskRoot 'package.json') -Raw | ConvertFrom-Json
$taskArtifacts = @('win-unpacked/Azkript.exe', "Azkript-$($taskPackage.version)-portable.exe", "Azkript-Setup-$($taskPackage.version).exe")
if ($CertificateThumbprint -notmatch '^[a-fA-F0-9]{40}$') { throw 'Supply a certificate thumbprint, never private key material.' }
if ($env:ELECTRON_BUILDER_OFFLINE -eq 'true') { throw 'Signed builds require online timestamping.' }
$now = Get-Date
$publisher = Get-ChildItem Cert:\CurrentUser\My, Cert:\LocalMachine\My -CodeSigningCert | Where-Object {
  $_.Thumbprint -eq $CertificateThumbprint -and $_.HasPrivateKey -and
  $_.NotBefore -le $now -and $_.NotAfter -gt $now -and $_.Subject -ne $_.Issuer
}
if (!$publisher) { throw 'No current, issuer-signed code signing certificate with a private key matches the supplied thumbprint.' }

# Use the same Windows SDK executable to sign and verify, including outside a Developer shell.
if (!$env:SIGNTOOL_PATH) {
  $kits = Get-ItemPropertyValue 'HKLM:\SOFTWARE\Microsoft\Windows Kits\Installed Roots' KitsRoot10
  $tool = Get-ChildItem -Path (Join-Path $kits 'bin\*\x64\signtool.exe') |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
  $env:SIGNTOOL_PATH = $tool.FullName
}
if (!$env:SIGNTOOL_PATH -or !(Test-Path -LiteralPath $env:SIGNTOOL_PATH -PathType Leaf)) { throw 'Install Windows SDK SignTool or set SIGNTOOL_PATH to signtool.exe.' }
# Let electron-builder sign the inner executable before producing both wrappers.
& node (Join-Path $PSScriptRoot 'build-writing-worker.cjs')
if ($LASTEXITCODE -ne 0) { throw 'Worker generation failed.' }
& node (Join-Path $taskRoot 'node_modules/electron-builder/out/cli/cli.js') --win --x64 --publish never --config.win.signExecutable=true --config.forceCodeSigning=true "--config.win.signtoolOptions.certificateSha1=$CertificateThumbprint" "--config.win.signtoolOptions.rfc3161TimeStampServer=$TimestampServer"
if ($LASTEXITCODE -ne 0) { throw 'Signed build failed.' }
foreach ($taskArtifact in $taskArtifacts) {
  $taskFile = Join-Path $taskRoot "dist/$taskArtifact"
  & $env:SIGNTOOL_PATH verify /pa /all /tw $taskFile
  if ($LASTEXITCODE -ne 0) { throw "SignTool verification or timestamp check failed: $taskArtifact" }
  $taskSignature = Get-AuthenticodeSignature -LiteralPath $taskFile
  if ($taskSignature.Status -ne 'Valid' -or !$taskSignature.TimeStamperCertificate -or $taskSignature.SignerCertificate.Thumbprint -ne $CertificateThumbprint) { throw "Signature verification failed: $taskArtifact" }
}
& node (Join-Path $PSScriptRoot 'verify-release.cjs')
if ($LASTEXITCODE -ne 0) { throw 'Signed release verification failed.' }
& node (Join-Path $PSScriptRoot 'verify-dist-payloads.cjs')
if ($LASTEXITCODE -ne 0) { throw 'Signed wrapper payload verification failed.' }
& node (Join-Path $PSScriptRoot 'release-manifest.cjs')
if ($LASTEXITCODE -ne 0) { throw 'Release manifest generation failed.' }
