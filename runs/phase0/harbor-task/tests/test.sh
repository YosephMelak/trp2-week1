#!/bin/bash
set -u

mkdir -p /logs/verifier
reward=0

if [ -f /app/smoke.txt ]; then
  normalized="$(tr -d '[:space:]' < /app/smoke.txt)"
  if [ "$normalized" = "OK" ]; then
    reward=1
  fi
fi

if [ -f /logs/agent/plugin-smoke-trace.jsonl ]; then
  echo "plugin smoke trace: present ($(wc -l < /logs/agent/plugin-smoke-trace.jsonl) lines)"
else
  echo "plugin smoke trace: missing"
fi

echo "$reward" > /logs/verifier/reward.txt
echo "reward=$reward"
