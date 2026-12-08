#!/usr/bin/env python3
"""Run the Sim Hours pack's offline check.py on interim/world/.

The bundled check.py predates the world `description` field (schema 1.22.0). This copies each
folder to a temp dir, strips only that field, and runs check.py. World ids stay a plain slug
(`copperline-agent`): the live `scenario_check` rejects a `/` in a bare world.yaml id, and a project
upload puts the world in the assignment's domain itself. The engine's Import & check (or the MCP
`scenario_check`) stays the authoritative verdict.

    python scripts/simhours-precheck.py            # world plus every scenario folder
    python scripts/simhours-precheck.py --pack     # also build the upload zips in interim/upload/

--pack writes one zip per scenario (scenario, sealed, rubric and world.yaml; for Import & check)
and copperline-bundle.zip (world.yaml plus scenarios/<id>/...; for Upload package on the project
card). The zips hold sealed halves: upload them only to the Author page.
"""

from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORLD_DIR = ROOT / "interim" / "world"
UPLOAD_DIR = ROOT / "interim" / "upload"
PACK = ROOT / "simhours-authoring"
WORLD_CHECK = PACK / "simhours-world-author" / "scripts" / "check.py"
SCENARIO_CHECK = PACK / "simhours-scenario-author" / "scripts" / "check.py"
FILES = ("scenario.yaml", "sealed.yaml", "rubric.yaml", "world.yaml")


def normalise(text: str) -> str:
    return re.sub(r"^description: >-\n(?:  .*\n)+", "", text, flags=re.MULTILINE)


def run(check: Path, target: Path) -> int:
    return subprocess.run([sys.executable, str(check), str(target)]).returncode


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pack", action="store_true")
    args = parser.parse_args()
    failed = 0
    passed: list[Path] = []
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        world = tmp_path / "world.yaml"
        world.write_text(normalise((WORLD_DIR / "world.yaml").read_text(encoding="utf-8")), encoding="utf-8")
        print("== world.yaml")
        failed |= run(WORLD_CHECK, world) != 0
        for folder in sorted(p for p in WORLD_DIR.iterdir() if (p / "scenario.yaml").is_file()):
            print(f"\n== {folder.name}")
            dest = tmp_path / folder.name
            dest.mkdir()
            for name in FILES:
                src = folder / name if (folder / name).is_file() else WORLD_DIR / name
                if src.is_file():
                    (dest / name).write_text(normalise(src.read_text(encoding="utf-8")), encoding="utf-8")
            status = run(SCENARIO_CHECK, dest)
            failed |= status != 0
            if status == 0:
                passed.append(folder)
    if args.pack:
        if failed:
            print("\nNot packed: fix the errors above first.")
            return 1
        UPLOAD_DIR.mkdir(exist_ok=True)
        world_src = WORLD_DIR / "world.yaml"
        for folder in passed:
            out = UPLOAD_DIR / f"{folder.name}.zip"
            with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
                for name in FILES[:3]:
                    zf.write(folder / name, arcname=name)
                zf.write(world_src, arcname="world.yaml")
            print(f"packed {out.relative_to(ROOT)}")
        bundle = UPLOAD_DIR / "copperline-bundle.zip"
        with zipfile.ZipFile(bundle, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.write(world_src, arcname="world.yaml")
            for folder in passed:
                for name in FILES[:3]:
                    zf.write(folder / name, arcname=f"scenarios/{folder.name}/{name}")
        print(f"packed {bundle.relative_to(ROOT)}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
