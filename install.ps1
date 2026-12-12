<#
Installs the Plan Panel plugin into the Codex desktop app.

Usage:
  powershell -ExecutionPolicy Bypass -File install.ps1
  powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall
#>

param(
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$codex = 'C:/Program Files/WindowsApps/OpenAI.Codex_26.1201.5006.0_x64__2p2nqsd0c76g0/app/resources/codex.exe'

if (-not (Test-Path $codex)) {
  $found = Get-ChildItem 'C:/Program Files/WindowsApps' -Directory -Filter 'OpenAI.Codex_*' -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
  if ($found) {
    $codex = Join-Path $found.FullName 'app/resources/codex.exe'
  }
}

if (-not (Test-Path $codex)) {
  throw 'Could not find the codex CLI. Install the Codex desktop app first.'
}

if ($Uninstall) {
  & $codex plugin remove plan-panel@local-plan-panel
  & $codex plugin marketplace remove local-plan-panel
  Write-Host 'Plan Panel uninstalled.'
  return
}

Write-Host '1/2 Registering the local marketplace ...'
& $codex plugin marketplace remove local-plan-panel 2>$null | Out-Null
& $codex plugin marketplace add $root

Write-Host '2/2 Installing the plugin ...'
# Removing first is not required, but it makes the install deterministic. The
# plugin cache can be locked briefly by a running panel process, so retry.
for ($attempt = 1; $attempt -le 5; $attempt++) {
  & $codex plugin remove plan-panel@local-plan-panel 2>&1 | Out-Null
  if ($LASTEXITCODE -eq 0) { break }
  Write-Host "  plugin cache still locked, retrying ($attempt/5) ..."
  Start-Sleep -Seconds 6
}
& $codex plugin add plan-panel@local-plan-panel

Write-Host ''
Write-Host 'Plan Panel installed. Restart the Codex desktop app to use it.'
Write-Host 'The panel needs no extra runtime: it is served over loopback and hosted by Codex itself.'
