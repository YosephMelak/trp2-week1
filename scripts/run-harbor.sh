#!/usr/bin/env bash
set -euo pipefail

# One-command Harbor runner for Config A, B, or Best
CONFIG="${1:-Best}"
TASK_PATH_OR_DATASET="${2:-swe-rebench@latest}"
ENGINE="${3:-rule-scorer}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
export PYTHONPATH="${REPO_ROOT}"

ARGS=(run --env-file "${REPO_ROOT}/.env" --agent-setup-timeout-multiplier 3 --n-concurrent 1 --jobs-dir "${REPO_ROOT}/runs/${CONFIG}" --yes)
if [[ -d "${TASK_PATH_OR_DATASET}" ]]; then
  ARGS+=(--path "${TASK_PATH_OR_DATASET}")
else
  ARGS+=(--dataset "${TASK_PATH_OR_DATASET}")
fi

case "${CONFIG}" in
  A)
    ARGS+=(--agent pi --ak version=1.8.0 --model google/gemini-4-hydrogen --effort medium)
    ;;
  B)
    ARGS+=(--agent pi --ak version=1.8.0 --model groq/openai/gpt-oss-20b --effort medium)
    ;;
  Best)
    export COPPERLINE_ROUTER_ENGINE="${ENGINE}"
    ARGS+=(--agent scripts.harbor_routed_pi:RoutedPi --ak version=1.8.0 --model google/gemini-3.5-flash-lite)
    ;;
  *)
    echo "Usage: $0 <A|B|Best> [dataset_or_task_path] [engine]" >&2
    exit 1
    ;;
esac

harbor "${ARGS[@]}"
