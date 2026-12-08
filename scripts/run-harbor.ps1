# One-command Harbor runner for Config A, B, or Best
param(
    [ValidateSet("A", "B", "Best")]
    [string]$Config = "Best",
    [string]$TaskIdsFile = "HELDOUT.md",
    [string]$Engine = "rule-scorer",
    [string]$Dataset = "swe-rebench@latest",
    [string]$TaskPath = "",
    [int]$Concurrent = 1
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot

# Put Docker on PATH without hardcoding a machine-specific install directory.
$dockerCandidates = @(
    (Get-Command docker -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
    "D:\Docker\App\resources\bin\docker.exe",
    "$env:ProgramFiles\Docker\Docker\resources\bin\docker.exe"
) | Where-Object { $_ -and (Test-Path $_) }
if ($dockerCandidates.Count -eq 0) {
    throw "docker.exe not found. Install Docker Desktop or add it to PATH."
}
$dockerDir = Split-Path -Parent $dockerCandidates[0]
if ($env:PATH -notlike "*$dockerDir*") {
    $env:PATH = "$dockerDir;$env:PATH"
}

$env:PYTHONPATH = $RepoRoot

$HarborExe = Join-Path $RepoRoot ".venv\Scripts\harbor.exe"
$EnvFile = Join-Path $RepoRoot ".env"
$JobsDir = Join-Path $RepoRoot "runs\$Config"

$CommonArgs = @(
    "run",
    "--env-file", $EnvFile,
    "--agent-setup-timeout-multiplier", "3",
    "--n-concurrent", "$Concurrent",
    "--jobs-dir", $JobsDir,
    "--yes"
)

if ($TaskPath) {
    $CommonArgs += @("--path", $TaskPath)
} else {
    $CommonArgs += @("--dataset", $Dataset)
    if (Test-Path (Join-Path $RepoRoot $TaskIdsFile)) {
        $ids = Get-Content (Join-Path $RepoRoot $TaskIdsFile) | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith("#") }
        foreach ($id in $ids) {
            $CommonArgs += @("--include-task-name", $id)
        }
    }
}

if ($Config -eq "A") {
    $CommonArgs += @("--agent", "pi", "--ak", "version=1.8.0", "--model", "google/gemini-4-hydrogen", "--effort", "medium")
} elseif ($Config -eq "B") {
    $CommonArgs += @("--agent", "pi", "--ak", "version=1.8.0", "--model", "groq/openai/gpt-oss-20b", "--effort", "medium")
} else {
    $env:COPPERLINE_ROUTER_ENGINE = $Engine
    $CommonArgs += @("--agent", "scripts.harbor_routed_pi:RoutedPi", "--ak", "version=1.8.0", "--model", "google/gemini-3.5-flash-lite")
}

& $HarborExe @CommonArgs
