# One-command Harbor runner for Config A, B, or Best
param(
    [ValidateSet("A", "B", "Best")]
    [string]$Config = "Best",
    [string]$TaskIdsFile = "HELDOUT.md",
    [string]$Engine = "rule-scorer",
    [string]$Dataset = "swe-rebench/swe-rebench-leaderboard@latest",
    [string]$TaskPath = "",
    [string]$JobsDir = "",
    [string]$JobName = "",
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

$HarborExe = Join-Path $RepoRoot ".venv\Scripts\python.exe"
$EnvFile = Join-Path $RepoRoot ".env"
if (-not $JobsDir) {
    $JobsDir = Join-Path $RepoRoot "runs\$Config"
}

$CommonArgs = @(
    "-m", "harbor.cli.main",
    "run",
    "--env-file", $EnvFile,
    "--agent-setup-timeout-multiplier", "3",
    "--environment-build-timeout-multiplier", "3",
    "--n-concurrent", "$Concurrent",
    "--jobs-dir", $JobsDir,
    "--yes"
)
if ($JobName) {
    $CommonArgs += @("--job-name", $JobName)
}

if ($TaskPath) {
    $CommonArgs += @("--path", $TaskPath)
} else {
    $CommonArgs += @("--dataset", $Dataset)
    if (Test-Path (Join-Path $RepoRoot $TaskIdsFile)) {
        $ids = Get-Content (Join-Path $RepoRoot $TaskIdsFile) | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith("#") -and -not $_.StartsWith(">") -and $_ -notmatch '\s' }
        foreach ($id in $ids) {
            $pattern = if ($id -like "*/*") { $id } else { "*/$id" }
            $CommonArgs += @("--include-task-name", $pattern)
        }
    }
}

if ($Config -eq "A") {
    $CommonArgs += @("--agent", "scripts.harbor_routed_pi:PinnedPi", "--ak", "version=1.8.0", "--model", "google/gemini-3.5-flash", "--effort", "medium")
} elseif ($Config -eq "B") {
    $CommonArgs += @("--agent", "scripts.harbor_routed_pi:PinnedPi", "--ak", "version=1.8.0", "--model", "groq/openai/gpt-oss-20b", "--effort", "medium")
} else {
    $env:COPPERLINE_ROUTER_ENGINE = $Engine
    $CommonArgs += @("--agent", "scripts.harbor_routed_pi:RoutedPi", "--ak", "version=1.8.0", "--model", "google/gemini-3.5-flash-lite", "--effort", "medium")
}

& $HarborExe @CommonArgs
