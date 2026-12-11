from __future__ import annotations

import os
import shlex
from pathlib import Path
from typing import Any, override

from harbor.agents.installed.pi import Pi, _REMOTE_PI_CONFIG_DIR
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext

_REPO_ROOT = Path(__file__).resolve().parent.parent
_SRC_DIR = _REPO_ROOT / "src"
_POLICY_FILE = _REPO_ROOT / "policy" / "copperline-policy.json"

_REMOTE_EXT_DIR = _REMOTE_PI_CONFIG_DIR / "extensions" / "copperline-router"
_REMOTE_EXT_ENTRY = (_REMOTE_EXT_DIR / "index.ts").as_posix()
_REMOTE_POLICY_PATH = (_REMOTE_EXT_DIR / "copperline-policy.json").as_posix()

_PROVIDER_KEY_VARS = (
    "GEMINI_API_KEY",
    "GROQ_API_KEY",
    "NVIDIA_API_KEY",
    "OPENROUTER_API_KEY",
    "AI_GATEWAY_API_KEY",
)


class PinnedPi(Pi):
    """
    Harbor 0.28.0 Pi adapter subclass for pinned Config A / Config B baselines.
    Forces nvm's METHOD=script installer (curl/OpenSSL) instead of git clone (GnuTLS)
    so Debian 12 SWE-rebench containers do not fail with curl 56 GnuTLS EOF.
    """

    @staticmethod
    @override
    def name() -> str:
        return "pi"

    @override
    async def exec_as_agent(
        self,
        environment: BaseEnvironment,
        command: str,
        env: dict[str, str] | None = None,
        cwd: str | None = None,
        timeout_sec: int | None = None,
    ) -> Any:
        merged_env = dict(env) if env is not None else None
        if merged_env is not None:
            for key in _PROVIDER_KEY_VARS:
                val = os.environ.get(key, "").strip()
                if val:
                    merged_env.setdefault(key, val)
        if "nvm-sh/nvm" in command:
            merged_env = dict(merged_env) if merged_env is not None else {}
            merged_env.setdefault("METHOD", "script")
        return await super().exec_as_agent(
            environment,
            command,
            env=merged_env,
            cwd=cwd,
            timeout_sec=timeout_sec,
        )


class RoutedPi(PinnedPi):
    """
    Harbor 0.28.0 Pi adapter subclass that uploads the Copperline router plugin
    and policy into the task container, forwards all configured pool provider keys,
    and archives traces + receipts to /logs/agent/.
    """

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._copperline_env: dict[str, str] = {}

    @override
    def build_cli_flags(self) -> str:
        base = super().build_cli_flags()
        ext_flag = f"--extension {shlex.quote(_REMOTE_EXT_ENTRY)}"
        return f"{base} {ext_flag}".strip()

    @override
    async def exec_as_agent(
        self,
        environment: BaseEnvironment,
        command: str,
        env: dict[str, str] | None = None,
        cwd: str | None = None,
        timeout_sec: int | None = None,
    ) -> Any:
        merged_env = dict(env) if env is not None else None
        if merged_env is not None and self._copperline_env:
            merged_env.update(self._copperline_env)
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
        remote_engines_dir = (_REMOTE_EXT_DIR / "engines").as_posix()
        await self.exec_as_agent(
            environment,
            command=f"mkdir -p {shlex.quote(remote_engines_dir)} /logs/agent/traces",
        )

        for ts_file in sorted(_SRC_DIR.glob("*.ts")):
            await self._upload_config_text(
                environment,
                content=ts_file.read_text(encoding="utf-8"),
                remote_path=(_REMOTE_EXT_DIR / ts_file.name).as_posix(),
                filename=ts_file.name,
            )

        for engine_file in sorted((_SRC_DIR / "engines").glob("*.ts")):
            await self._upload_config_text(
                environment,
                content=engine_file.read_text(encoding="utf-8"),
                remote_path=(_REMOTE_EXT_DIR / "engines" / engine_file.name).as_posix(),
                filename=engine_file.name,
            )

        await self._upload_config_text(
            environment,
            content=_POLICY_FILE.read_text(encoding="utf-8"),
            remote_path=_REMOTE_POLICY_PATH,
            filename="copperline-policy.json",
        )

        task_id = self.logs_dir.parent.name if getattr(self, "logs_dir", None) else "harbor-task"
        env_overrides: dict[str, str] = {
            "COPPERLINE_POLICY_PATH": _REMOTE_POLICY_PATH,
            "COPPERLINE_ROUTER_TRACE_DIR": "/logs/agent/traces",
            "COPPERLINE_ROUTER_RECEIPT_PATH": "/logs/agent/receipt.json",
            "COPPERLINE_TASK_ID": task_id,
            "COPPERLINE_RUN_ID": task_id,
        }
        for key in ("COPPERLINE_ROUTER_ENGINE", "COPPERLINE_ROUTER_ENABLED", "COPPERLINE_ROUTER_PIN"):
            if key in os.environ and os.environ[key].strip():
                env_overrides[key] = os.environ[key].strip()
        for key in _PROVIDER_KEY_VARS:
            val = os.environ.get(key, "").strip()
            if val:
                env_overrides[key] = val

        self._copperline_env = env_overrides
        await super().run(instruction, environment, context)
