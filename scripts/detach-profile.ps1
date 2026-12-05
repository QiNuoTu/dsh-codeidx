# dsh-codeidx: detach this checkout from the DSH desktop profile.
#
# Removes the bundle selection, the `link:` dependency, and the node_modules
# junction, so DSH boots exactly as it did before attach-profile.ps1.
# Use this if a DSH start fails and you need the profile back to a known-good
# state. Idempotent.
#
# Usage:  pwsh -File scripts/detach-profile.ps1 [-Profile desktop]

param([string]$Profile = 'desktop')

$ErrorActionPreference = 'Stop'
$pkg = 'dsh-codeidx'
$dir = Join-Path $env:USERPROFILE ".dsh\profiles\$Profile"
$manifest = Join-Path $dir 'package.json'

if (-not (Test-Path $manifest)) { throw "profile manifest not found: $manifest" }

$text = [IO.File]::ReadAllText($manifest, [Text.Encoding]::UTF8)
$json = $text | ConvertFrom-Json
$hasDep = $null -ne $json.dependencies.$pkg
$hasBundle = @($json.dsh.profile.bundles) -contains $pkg
$changed = $false

if ($hasBundle) {
  $text = [regex]::Replace($text, '(?m)^\s*"' + [regex]::Escape($pkg) + '",[ \t]*\r?\n', '')
  $changed = $true
  Write-Host "drop bundle: $pkg"
}

if ($hasDep) {
  $text = [regex]::Replace($text, '(?m)^\s*"' + [regex]::Escape($pkg) + '":\s*"[^"]*",[ \t]*\r?\n', '')
  $changed = $true
  Write-Host "drop dependency: $pkg"
}

if ($changed) {
  Copy-Item $manifest "$manifest.bak-detach-$(Get-Date -Format yyyyMMddHHmmss)" -Force
  [IO.File]::WriteAllText($manifest, $text, (New-Object Text.UTF8Encoding($false)))
  $check = [IO.File]::ReadAllText($manifest, [Text.Encoding]::UTF8) | ConvertFrom-Json
  if ($null -ne $check.dependencies.$pkg) { throw 'dependency removal did not survive parsing' }
  if (@($check.dsh.profile.bundles) -contains $pkg) { throw 'bundle removal did not survive parsing' }
}

$link = Join-Path $dir "node_modules\$pkg"
if (Test-Path $link) {
  $item = Get-Item $link -Force
  if ($item.LinkType -eq 'Junction' -or $item.LinkType -eq 'SymbolicLink') { cmd /c rmdir "$link" | Out-Null }
  else { throw "refusing to remove a real directory: $link" }
  Write-Host "remove junction: $link"
}

Write-Host 'detach done'