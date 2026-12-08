from __future__ import annotations

import os
import shlex
from pathlib import Path
from typing import Any, override

from harbor.agents.installed.pi import Pi, _REMOTE_PI_CONFIG_DIR
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext

_REPO_ROOT = Path(__file__).resolve().parent.parent
_SMOKE_EXTENSION = _REPO_ROOT / "runs" / "phase0" / "smoke-plugin" / "startup-marker.ts"
_REMOTE_EXT_DIR = _REMOTE_PI_CONFIG_DIR / "extensions" / "phase0-smoke"
_REMOTE_EXTENSION = _REMOTE_EXT_DIR / "startup-marker.ts"
_REMOTE_SMOKE_LOG = "/logs/agent/plugin-smoke-trace.jsonl"


class SmokePi(Pi):
    """
    Minimal Harbor 0.28.0 Pi adapter subclass for the Phase 0 exit gate.

    It uploads a trivial extension that writes a startup marker into
    /logs/agent, adds --extension to the Pi command, and forwards GROQ_API_KEY
    from the Harbor --env-file so the smoke task can make one real model call.
    """

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._smoke_env: dict[str, str] = {}

    @staticmethod
    @override
    def name() -> str:
        return "pi"

    @override
    def build_cli_flags(self) -> str:
        base = super().build_cli_flags()
        extension_flag = f"--extension {shlex.quote(_REMOTE_EXTENSION.as_posix())}"
        return f"{base} {extension_flag}".strip()

    @override
    async def exec_as_agent(
        self,
        environment: BaseEnvironment,
        command: str,
        env: dict[str, str] | None = None,
        cwd: str | None = None,
        timeout_sec: int | None = None,
    ) -> Any:
        merged_env = dict(env) if env is not None else {}
        if self._smoke_env:
            merged_env.update(self._smoke_env)
        return await super().exec_as_agent(
            environment,
            command,
            env=merged_env,
            cwd=cwd,
            timeout_sec=timeout_sec,
        )

    @override
    async def run(
        self,
        instruction: str,
        environment: BaseEnvironment,
        context: AgentContext,
    ) -> None:
        await self.exec_as_agent(
            environment,
            command=(
                "mkdir -p /logs/agent "
                f"{shlex.quote(_REMOTE_EXT_DIR.as_posix())}"
            ),
        )
        await self._upload_config_text(
            environment,
            content=_SMOKE_EXTENSION.read_text(encoding="utf-8"),
            remote_path=_REMOTE_EXTENSION.as_posix(),
            filename=_SMOKE_EXTENSION.name,
        )

        task_id = self.logs_dir.parent.name if getattr(self, "logs_dir", None) else "harbor-task"
        smoke_env = {
            "COPPERLINE_SMOKE_LOG": _REMOTE_SMOKE_LOG,
            "COPPERLINE_TASK_ID": task_id,
        }
        for key in ("GROQ_API_KEY",):
            value = os.environ.get(key, "").strip()
            if value:
                smoke_env[key] = value
        self._smoke_env = smoke_env

        await super().run(instruction, environment, context)
