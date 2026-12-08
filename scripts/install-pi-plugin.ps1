# One-command install of the Copperline Pi Router into local/container Pi config
param(
    [string]$TargetDir = "$env:USERPROFILE\.pi\agent\extensions\copperline-router"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$PinnedPiVersion = "1.8.0"

function Get-PiVersion {
    $command = Get-Command pi -ErrorAction SilentlyContinue
    if (-not $command) { return $null }
    return (& pi --version 2>$null | Select-Object -First 1).Trim()
}

$current = Get-PiVersion
if ($current -ne $PinnedPiVersion) {
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
        throw "npm is required to install @earendil-works/pi-coding-agent@$PinnedPiVersion"
    }
    if ($current) {
        Write-Host "Found Pi $current; installing pinned Pi $PinnedPiVersion"
    } else {
        Write-Host "Pi not found; installing pinned Pi $PinnedPiVersion"
    }
    npm install -g --ignore-scripts "@earendil-works/pi-coding-agent@$PinnedPiVersion"
}

$verified = Get-PiVersion
if ($verified -ne $PinnedPiVersion) {
    throw "Pi version mismatch: expected $PinnedPiVersion, got '$verified'"
}

New-Item -ItemType Directory -Force -Path "$TargetDir\engines" | Out-Null
Copy-Item "$RepoRoot\src\*.ts" "$TargetDir\" -Force
Copy-Item "$RepoRoot\src\engines\*.ts" "$TargetDir\engines\" -Force
Copy-Item "$RepoRoot\policy\copperline-policy.json" "$TargetDir\copperline-policy.json" -Force

Write-Host "Installed copperline-router into $TargetDir (Pi $verified)"
