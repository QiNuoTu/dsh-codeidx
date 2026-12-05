# dsh-codeidx: attach this checkout to the DSH desktop profile.
#
# Adds the `link:` dependency, selects the bundle, and creates the
# node_modules junction. Idempotent: running it twice changes nothing.
# Undo with detach-profile.ps1.
#
# Usage:  pwsh -File scripts/attach-profile.ps1 [-Profile desktop]

param([string]$Profile = 'desktop')

$ErrorActionPreference = 'Stop'
$pkg = 'dsh-codeidx'
$target = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$targetUrl = $target -replace '\\', '/'
$dir = Join-Path $env:USERPROFILE ".dsh\profiles\$Profile"
$manifest = Join-Path $dir 'package.json'

if (-not (Test-Path $manifest)) { throw "profile manifest not found: $manifest" }

$text = [IO.File]::ReadAllText($manifest, [Text.Encoding]::UTF8)
$json = $text | ConvertFrom-Json
$hasDep = $null -ne $json.dependencies.$pkg
$hasBundle = @($json.dsh.profile.bundles) -contains $pkg
$changed = $false

if (-not $hasDep) {
  $m = [regex]::Match($text, '(?m)^(\s*)"dsh-cache-billing":\s*"[^"]*",[ \t]*$')
  if (-not $m.Success) { throw 'unexpected manifest shape: no dependency anchor' }
  $insert = "`r`n      `"$pkg`": `"link:$targetUrl`","
  $text = $text.Insert($m.Index + $m.Length, $insert)
  $changed = $true
  Write-Host "add dependency: $pkg -> link:$targetUrl"
}

if (-not $hasBundle) {
  $m = [regex]::Match($text, '(?m)^(\s*)"dsh-live-compact",[ \t]*$')
  if (-not $m.Success) { throw 'unexpected manifest shape: no bundle anchor' }
  $text = $text.Insert($m.Index + $m.Length, "`r`n        `"$pkg`",")
  $changed = $true
  Write-Host "select bundle: $pkg"
}

if ($changed) {
  Copy-Item $manifest "$manifest.bak-codeidx-$(Get-Date -Format yyyyMMddHHmmss)" -Force
  [IO.File]::WriteAllText($manifest, $text, (New-Object Text.UTF8Encoding($false)))
  $check = [IO.File]::ReadAllText($manifest, [Text.Encoding]::UTF8) | ConvertFrom-Json
  if (-not $check.dependencies.$pkg) { throw 'dependency write did not survive parsing' }
  if (-not (@($check.dsh.profile.bundles) -contains $pkg)) { throw 'bundle write did not survive parsing' }
}

$modules = Join-Path $dir 'node_modules'
New-Item -ItemType Directory -Force -Path $modules | Out-Null
$link = Join-Path $modules $pkg
if (Test-Path $link) {
  Write-Host "node_modules\$pkg already present"
} else {
  $out = cmd /c mklink /J "$link" "$target" 2>&1
  if (-not (Test-Path $link)) { throw "junction failed: $out" }
  Write-Host "junction: $link -> $target"
}

Write-Host 'attach done'