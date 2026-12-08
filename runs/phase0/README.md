# Phase 0 evidence: Environment, Security & Platform Pinning

This directory is the auditable record for **Phase 0** of *The Routed Harness*.
Every number below comes from a saved file in this directory, produced on
**2026-12-08** by real Docker / Pi / Harbor runs. Nothing here is estimated
unless it is labelled `estimate`.

Phase 0 exit gate: *launch pinned Pi inside Harbor inside Docker, load a plugin,
and explain how the chosen providers price caches and handle mid-run switches.*

---

## 1. Platform verified live

| Item | Observed value | Where it is recorded |
| :--- | :--- | :--- |
| Docker Engine | `29.10.1` | this table; re-run command below |
| Docker backend | WSL, root `/var/lib/docker` on `D:\Docker\wsl` | `docker info` |
| Docker RAM | `16,648,929,280` bytes = **15.51 GiB** (`>= 4 GB` required) | `docker info` |
| Docker CPUs | `8` | `docker info` |
| Free space on `D:` | **233.73 GiB** (`>= ~30 GB` required) | `Get-PSDrive D` |
| Pi | `@earendil-works/pi-coding-agent@1.8.0` | `docker run … pi --version` |
| Harbor | `harbor==0.28.0` | `.venv\Scripts\harbor.exe --version` |
| Harbor Pi adapter | `pi` (`harbor.agents.installed.pi:Pi`) | `harbor.agents.installed.pi` import |
| Python | `3.12.10` | `.venv\Scripts\python.exe --version` |
| Node on host | `v24.22.1` | `node --version` |
| Reproducible image recipe | [`../../docker/pi-sandbox.Dockerfile`](../../docker/pi-sandbox.Dockerfile) | rebuilt image proof: `pi-sandbox-rebuild.console.log` |

### Pinned sandbox image

```text
tag:     pi-sandbox:1.8.0
id:      sha256:c6d7d4ccec204a521131b49f61eec9d53338ef84be068ff0dccdd2c4cdf30746
created: 2026-12-07T19:16:33.408241366Z
size:    861,010,065 bytes (0.80 GiB)
base:    node:24-bookworm-slim
```

Captured layer recipe (also encoded in `docker/pi-sandbox.Dockerfile`):

1. `node:24-bookworm-slim`
2. `apt-get install bash ca-certificates curl git ripgrep python3`
3. `npm install -g --ignore-scripts @earendil-works/pi-coding-agent@1.8.0`
4. `WORKDIR /workspace`
5. `ENTRYPOINT ["pi"]`

**Rebuild proof (2026-12-08):** `docker build -f docker/pi-sandbox.Dockerfile -t
pi-sandbox:phase0-rebuild .` exited `0`, and
`docker run --rm --entrypoint pi pi-sandbox:phase0-rebuild --version` printed
`1.8.0`. The rebuilt tag was
`sha256:690e87e865f489d38389fd373608a29d99ebd679544321752c5765707fabc374`
(861,058,094 bytes). The byte size and digest differ slightly from the original
image because BuildKit writes fresh attestation/base metadata; the Pi package
version and layer recipe match. Full build log:
[`pi-sandbox-rebuild.console.log`](pi-sandbox-rebuild.console.log).

### Credential isolation

- `.env` exists locally, is listed in `.gitignore`, and is **never printed or
  committed**.
- It contains exactly five provider keys:
  `GEMINI_API_KEY`, `GROQ_API_KEY`, `NVIDIA_API_KEY`, `OPENROUTER_API_KEY`,
  `AI_GATEWAY_API_KEY`.
- Keys reach containers only through `docker run --env-file .env` or Harbor
  `--env-file .env`; no key is baked into the image, a bind mount, or a log.

Re-verify:

```powershell
$d = 'D:\Docker\App\resources\bin\docker.exe'
& $d info --format '{{.ServerVersion}}|{{.NCPU}}|{{.MemTotal}}|{{.DockerRootDir}}'
& $d image inspect pi-sandbox:1.8.0 --format '{{.Id}}|{{.Created}}|{{.Size}}'
& $d run --rm --entrypoint pi pi-sandbox:1.8.0 --version
.venv\Scripts\harbor.exe --version
```

---

## 2. Model pool and cache pricing (single source of truth)

Taken from [`policy/copperline-policy.json`](../../policy/copperline-policy.json)
v`1.0.0`. Prices are USD per 1M tokens.

| Model key | Tier / role | Input | Cache read | Cache write | Output | Cache min | TTL | Effort resets cache |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| `google/gemini-4-hydrogen` | 3 / frontier | 1.50 | 0.075 | 0.00 | 7.50 | 4,096 | 300 s | yes |
| `google/gemini-3.5-flash-lite` | 2 / workhorse | 0.30 | 0.03 | 0.00 | 2.50 | 2,048 | 300 s | yes |
| `groq/openai/gpt-oss-20b` | 1 / cheap-fast | 0.17 | 0.09 | 0.00 | 0.36 | 1,024 | 7,200 s | no |
| `nvidia/mistralai/mistral-large-4-1t-a52b` | 2 / fallback | 0.00 | 0.00 | 0.00 | 0.00 | 1,024 | 300 s | no |

Pool spread (requirement: most expensive `>= 3x` cheapest per token):

- input: `1.50 / 0.17 = 8.82x`
- output: `7.50 / 0.36 = 20.83x`

The NVIDIA row is a free-tier fallback; the `0.00` prices are the published
free-tier rate, not a measured bill. `google/gemini-4-hydrogen` was unavailable
(`503 UNAVAILABLE`) during the cache probe on 2026-12-08, so cache behaviour was
measured on `google/gemini-3.5-flash-lite` instead. The failed hydrogen run is
kept honestly as `probes/cache-probe-hydrogen-503.jsonl`.

---

## 3. Probe evidence

Each probe is a real Pi extension (or plain Node script) run inside
`pi-sandbox:1.8.0`, mounted at `/evidence`. `.console.jsonl` is raw
`pi --mode json`; the shorter `.jsonl` beside it is the probe's own event log.

### 3.1 Mid-run model and effort switch — `probes/switch-probe.jsonl`

```
call 1  groq/openai/gpt-oss-20b   input 1086   cacheRead 0
turn_end 0 -> pi.setModel(groq/openai/gpt-oss-120b) -> model_select source "set", setModel true
call 2  groq/openai/gpt-oss-120b  input 1139   (immediately next before_provider_request)
turn_end 1 -> pi.setThinkingLevel("high") -> thinking_level_select medium -> high
call 3  groq/openai/gpt-oss-120b  input 1215   thinkingLevel "high"
call 4  groq/openai/gpt-oss-120b  input 31     cacheRead 1536
```

Conclusion: `pi.setModel()` and `pi.setThinkingLevel()` take effect on the very
next provider request in the same agent loop. The later `cacheRead 1536` shows
Groq's cache does warm at 1,024-token granularity.

### 3.2 Warm prefix cache and effort reset — `probes/cache-probe-flash-lite.jsonl`

Model held fixed at `google/gemini-3.5-flash-lite`, `thinking: medium`, with a
~6.4K-token appended system prompt:

```
call 1  input 6481  cacheRead 0
call 2  input 2611  cacheRead 4105
call 3  input 2714  cacheRead 4098
thinking_level_select medium -> high
call 4  input 6906  cacheRead 0
```

Conclusion: a warm Gemini prefix is read from cache on calls 2–3, and changing
thinking effort invalidates the cached prefix on the next call. This is the
empirical basis for `effortChangeResetsCache: true` and rule `P7`.

### 3.3 Failed hydrogen run (kept for honesty) — `probes/cache-probe-hydrogen-503.jsonl`

`google/gemini-4-hydrogen` returned HTTP `503` /
`"This model is currently experiencing high demand"` on the first call and on
retries. No cache numbers are claimed for hydrogen.

### 3.4 Cross-provider switch and `thought_signature` — `probes/cross-provider-probe.jsonl`

```
call 1  groq/openai/gpt-oss-20b   200, toolCall, cacheRead 1024
turn_end 0 -> pi.setModel(google/gemini-3.5-flash-lite)
call 2  google/gemini-3.5-flash-lite  HTTP 400
        INVALID_ARGUMENT: Function call is missing a thought_signature in functionCall parts
retry   call 3+ succeeds; later payloads contain thoughtSignatureParts
```

Conclusion: switching **into** Google once tool calls exist in history can fail
because Pi 1.8.0 drops the provider signature. This justifies rule `P4b`
(never switch into `google/*` mid-tool-loop). A transient `503` also appeared on
one retry; the run continued and finished successfully.

**Redaction note:** during one continuation the probe model chose to run
`env | grep -i pi_`, so `cross-provider-probe.console.jsonl` originally captured
live provider-key values in its tool-result text. Those values were replaced with
`<REDACTED>` before the file was kept. The shorter event log
(`cross-provider-probe.jsonl`) never contained environment values, and a repo
scan now finds no provider-key patterns under `runs/`, `traces/`, or `interim/`.

### 3.5 Groq free-tier TPM ceiling — `probes/groq-rate-limit-probe.jsonl`

`openai/gpt-oss-120b`, ~6.4K-token system prompt, 8 output tokens:

```
attempt 1  HTTP 200  prompt_tokens 4969  total_tokens 4977
           x-ratelimit-limit-tokens 8000
           x-ratelimit-remaining-tokens 3023
attempt 2  HTTP 429  "Limit 8000, Used 4840, Requested 4977"
           retry-after 14
```

Conclusion: Groq's free tier is a real 8,000 tokens-per-minute ceiling counted
per organisation. Rejected calls report no usage. The policy's
`maxPrefixTokens: 4500` for `gpt-oss-20b` is deliberately below this ceiling.

### 3.6 Real router plugin loads in the pinned image — `router-plugin-load.console.jsonl`

Ran the actual `src/index.ts` plugin (not a proxy) with the real policy:
`pi -e /router/index.ts` inside `pi-sandbox:1.8.0`. Exit code `0`.

```
[route] t=0 (call) -> groq/openai/gpt-oss-20b:low | rule=P0_ENGINE_ADVICE_ACCEPTED | stay=$0.00033 switch=$0.00033
...
Policy: v1.0.0 | Engine: rule-scorer | Calls: 1 (subtasks: 0) | Switches: 0 | Compactions: 0
```

Conclusion: the plugin's entry point, policy loader, engine factory, and receipt
renderer all load under the pinned Pi `1.8.0` runtime; the `typebox` import
resolves at runtime.

```powershell
$d = 'D:\Docker\App\resources\bin\docker.exe'
$src = (Resolve-Path 'src').Path
$pol = (Resolve-Path 'policy\copperline-policy.json').Path
& $d run --rm --env-file .env `
  -e COPPERLINE_POLICY_PATH=/policy/copperline-policy.json `
  -e COPPERLINE_ROUTER_ENGINE=rule-scorer `
  -v "${src}:/router" -v "${pol}:/policy/copperline-policy.json" `
  pi-sandbox:1.8.0 -p --mode json --no-session --no-tools `
  --provider groq --model openai/gpt-oss-20b `
  -e /router/index.ts "Reply with exactly: OK"
```

Mount the policy to a **separate** directory (here `/policy`), not over a path
inside the bind-mounted `src/`. Mounting a file into `src/copperline-policy.json`
makes Docker create an empty host file at that path, which then shadows the real
policy for local tests. That happened once during this audit; the empty file was
removed and the safe mount above is the documented command.

---

## 4. Harbor smoke test (exit-gate proof)

Canonical run directory: [`smoke-check__phase0-final/`](smoke-check__phase0-final/).

| Item | Value |
| :--- | :--- |
| Agent | `scripts.harbor_smoke_pi:SmokePi` (subclass of `harbor.agents.installed.pi:Pi`) |
| Task | local [`harbor-task/`](harbor-task/) (create `/app/smoke.txt` containing `OK`) |
| Result | **1/1 completed, reward `1.0`** |
| Wall time | `2026-12-08T11:45:05Z` → `11:45:56Z` (**51 s**) |
| Tokens | input `2373`, cache `256`, output `61` |
| Cost | `$0.00040489` |
| Plugin trace | [`agent/plugin-smoke-trace.jsonl`](smoke-check__phase0-final/harbor-task__4SWFYov/agent/plugin-smoke-trace.jsonl), 8 events |

The trace proves the extension was discovered, imported, and executed inside the
Harbor task container:

```text
module_loaded
extension_initialized
session_start                  (~/.pi/agent extension injected with --extension)
before_provider_request        real model call
assistant_message_end         stopReason "toolUse"
before_provider_request
assistant_message_end         stopReason "stop"
agent_settled
```

`smoke-check__phase0-attempt1/` is the earlier run. It also scored `1.0` but
predates `COPPERLINE_TASK_ID`; it is marked superseded in its `NOTE.md` and is
not the exit-gate evidence.

Re-run:

```powershell
$env:PYTHONPATH = (Resolve-Path '.').Path
$env:PYTHONIOENCODING = 'utf-8'
.venv\Scripts\harbor.exe run --env-file .env `
  --agent scripts.harbor_smoke_pi:SmokePi --ak version=1.8.0 `
  --model groq/openai/gpt-oss-20b --effort medium `
  --path "runs\phase0\harbor-task" --jobs-dir "runs\phase0" `
  --job-name smoke-check__phase0-final --n-concurrent 1 `
  --agent-setup-timeout-multiplier 3 --yes
```

On Windows, Harbor logs a **non-fatal** `UnicodeEncodeError` while debug-logging
the `→` character under the default `cp1252` console. The trial still completes
with reward `1.0`; setting `PYTHONIOENCODING=utf-8` suppresses the log noise.

### Harbor lint exception

`harbor lint` reports one finding and exits `1`:

```text
[shared-verifier] Verifier shares the agent sandbox; set verifier.environment_mode = "separate"
```

This is intentional. The smoke verifier must read
`/logs/agent/plugin-smoke-trace.jsonl` from the **same** sandbox to prove the
plugin loaded; a separate verifier container would not see that file. The
accepted run is:

```text
harbor lint --ignore shared-verifier runs\phase0\harbor-task   -> exit 0
```

Raw outputs: [`harbor-task-lint.raw.txt`](harbor-task-lint.raw.txt) (the one
finding) and [`harbor-task-lint.txt`](harbor-task-lint.txt) (clean with the
documented ignore).

---

## 5. Reproduce the whole directory

```powershell
# 1. Python environment (uv-managed venv)
uv pip install --python .venv\Scripts\python.exe -r requirements.txt

# 2. Pinned sandbox image
docker build -f docker/pi-sandbox.Dockerfile -t pi-sandbox:1.8.0 .

# 3. Probes (see each script header for the exact invocation)
docker run --rm --env-file .env `
  -e PHASE0_LOG=/evidence/switch-probe.jsonl `
  -v "${PWD}\runs\phase0\probes:/evidence" `
  -v "${PWD}\runs\phase0\probes\fixtures:/workspace" `
  pi-sandbox:1.8.0 -p --mode json --no-session `
  --provider groq --model openai/gpt-oss-20b `
  -e /evidence/switch-probe.ts `
  "Use the read tool to read /workspace/probe-a.txt, then report its first line."

# 4. Harbor smoke (command in section 4)
```

`requirements.txt` pins the direct dependency; `requirements.lock.txt` pins the
full resolved environment (`116` distributions).

---

## 6. File index

| Path | What it is |
| :--- | :--- |
| `probes/switch-probe.ts` | mid-run model / effort switch probe |
| `probes/cache-probe.ts` | warm-cache and effort-reset probe |
| `probes/cross-provider-probe.ts` | Groq → Google mid-tool-loop probe |
| `probes/groq-rate-limit-probe.mjs` | direct Groq TPM probe |
| `probes/*.jsonl` | probe event logs (evidence) |
| `probes/*.console.jsonl` | raw Pi JSON output for each run |
| `probes/cache-padding.txt` | ~6.4K-token prefix used to force Gemini caching |
| `probes/fixtures/` | files the tool-call probes read |
| `router-plugin-load.console.jsonl` | real `src/index.ts` loaded in `pi-sandbox:1.8.0` |
| `harbor-task/` | local smoke task (`task.toml`, instruction, env, verifier) |
| `smoke-plugin/startup-marker.ts` | extension uploaded by `SmokePi` |
| `smoke-check__phase0-final/` | canonical Harbor run, reward `1.0` |
| `smoke-check__phase0-attempt1/` | superseded first run, kept for audit |
| `harbor-task-lint*.txt` | lint finding + clean ignore run |
| `../../docker/pi-sandbox.Dockerfile` | reproducible sandbox image |
| `../../requirements.txt`, `../../requirements.lock.txt` | pinned Python environment |
| `../../scripts/harbor_smoke_pi.py` | `SmokePi` Harbor adapter |
| `../../scripts/harbor_routed_pi.py` | `RoutedPi` adapter used from Phase 2 onward |

---

## 7. Honest gaps

- `google/gemini-4-hydrogen` was `503` at test time; its cache row is from
  published policy values, not a successful live probe.
- The Phase 0 Harbor smoke uses `SmokePi` (a trivial extension) to prove the
  container + plugin loading path. A full `RoutedPi` run on real SWE-rebench
  tasks belongs to Phase 5, not this exit gate.
- The NVIDIA fallback's `0.00` prices are free-tier values and were not billed.
