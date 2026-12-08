#!/usr/bin/env bash
set -euo pipefail

# One-command install of the Copperline Pi Router into pinned Pi (1.8.0)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
TARGET_DIR="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/extensions/copperline-router"
PINNED_PI_VERSION="1.8.0"

current_pi_version() {
  if command -v pi >/dev/null 2>&1; then
    pi --version 2>/dev/null | head -n 1 | tr -d '[:space:]'
  fi
}

CURRENT_PI="$(current_pi_version)"
if [ "${CURRENT_PI}" != "${PINNED_PI_VERSION}" ]; then
  if ! command -v npm >/dev/null 2>&1; then
    echo "npm is required to install @earendil-works/pi-coding-agent@${PINNED_PI_VERSION}" >&2
    exit 1
  fi
  if [ -n "${CURRENT_PI}" ]; then
    echo "Found Pi ${CURRENT_PI}; installing pinned Pi ${PINNED_PI_VERSION}"
  else
    echo "Pi not found; installing pinned Pi ${PINNED_PI_VERSION}"
  fi
  npm install -g --ignore-scripts "@earendil-works/pi-coding-agent@${PINNED_PI_VERSION}"
fi

VERIFIED_PI="$(current_pi_version)"
if [ "${VERIFIED_PI}" != "${PINNED_PI_VERSION}" ]; then
  echo "Pi version mismatch: expected ${PINNED_PI_VERSION}, got '${VERIFIED_PI}'" >&2
  exit 1
fi

mkdir -p "${TARGET_DIR}/engines"
cp "${REPO_ROOT}/src/"*.ts "${TARGET_DIR}/"
cp "${REPO_ROOT}/src/engines/"*.ts "${TARGET_DIR}/engines/"
cp "${REPO_ROOT}/policy/copperline-policy.json" "${TARGET_DIR}/copperline-policy.json"

echo "Installed copperline-router into ${TARGET_DIR} (Pi ${VERIFIED_PI})"
