#!/usr/bin/env python3
"""Run the Sim Hours pack's offline check.py on interim/world/, then pack the upload zips.

The world is a world v2 in the `software` domain (id `software/copperline-agent`): built-in units
(`use: builtin/<kind>@1`) plus the registry component `software/api-gateway`. The assignment's
upload check requires this ("world id ... puts it in domain 'data-platforms', but your assignment
grants 'software'"). The pack's check.py only understands v1 worlds, so this script builds a v1
stand-in in a temp dir for the offline check: units go back to `kind` + `params`, the registry
gateway becomes a plain `gateway` unit, ids lose the `software/` prefix, and the `description`
field (newer than check.py) is dropped. The real v2 world.yaml is what gets zipped.

The server is the authority: `world_validate` over MCP checks the v2 world, and the project
card's Upload package (zip) -> Check checks the whole bundle.

    python scripts/simhours-precheck.py            # v1 stand-in of the world plus every scenario
    python scripts/simhours-precheck.py --pack     # also build the zips in interim/upload/

--pack writes copperline-bundle.zip (world.yaml plus scenarios/<id>/...; for Upload package on the
project card) and one zip per scenario (scenario, sealed, rubric and world.yaml; the skill's
single-scenario format). The zips hold sealed halves: upload them only to Sim Hours.
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
WORLD_DIR = ROOT / "interim" / "world"
UPLOAD_DIR = ROOT / "interim" / "upload"
PACK = ROOT / "simhours-authoring"
WORLD_CHECK = PACK / "simhours-world-author" / "scripts" / "check.py"
SCENARIO_CHECK = PACK / "simhours-scenario-author" / "scripts" / "check.py"
FILES = ("scenario.yaml", "sealed.yaml", "rubric.yaml")
WORLD_ID = "software/copperline-agent"
SLUG_ID = "copperline-agent"

# Registry components have no v1 equivalent: stand them in with a unit of the same job.
STANDINS = {
    "software/api-gateway": {
        "kind": "gateway",
        "ports": [{"id": "in", "direction": "in"}, {"id": "out", "direction": "out"}],
        "portmap": {"requests_in": "in", "upstream_out": "out"},
    },
}


def to_v1(text: str) -> str:
    """World v2 text -> v1 text for check.py (offline only)."""
    world = yaml.safe_load(text)
    portmap: dict[str, dict[str, str]] = {}
    components = []
    for c in world["components"]:
        use = c["use"].split("@")[0]
        if use.startswith("builtin/"):
            props = dict(c["props"])
            ports = props.pop("ports")
            components.append(
                {"id": c["id"], "kind": use.split("/")[1], "title": c["title"], "fidelity": "simulated",
                 "ports": ports, "params": props}
            )
        else:
            s = STANDINS[use]
            portmap[c["id"]] = s["portmap"]
            components.append(
                {"id": c["id"], "kind": s["kind"], "title": c["title"], "fidelity": "simulated",
                 "ports": s["ports"],
                 "params": {"layout": c.get("layout", {"col": 0, "row": 0}),
                            "card": {"purpose": "stand-in for " + use, "owner": "offline check"}}}
            )

    def end(ref: str) -> dict[str, str]:
        comp, port = ref.split(".", 1)
        return {"component_id": comp, "port_id": portmap.get(comp, {}).get(port, port)}

    connectors = [
        {"id": k["id"], "from": end(k["from"]), "to": end(k["to"]), "kind": k["kind"], "protocol": k["protocol"]}
        for k in world["connectors"]
    ]
    v1 = {"id": SLUG_ID, "version": world["version"], "title": world["title"],
          "components": components, "connectors": connectors}
    return yaml.safe_dump(v1, sort_keys=False, width=200, allow_unicode=True)


def scenario_text(text: str) -> str:
    return text.replace(WORLD_ID, SLUG_ID)


def run(check: Path, target: Path) -> int:
    return subprocess.run([sys.executable, str(check), str(target)]).returncode


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pack", action="store_true")
    args = parser.parse_args()
    world_src = WORLD_DIR / "world.yaml"
    world_text = world_src.read_text(encoding="utf-8")
    if f"id: {WORLD_ID}" not in world_text or "domain: software" not in world_text:
        print(f"world.yaml must be a world v2 with id {WORLD_ID} and domain software")
        return 1
    failed = 0
    passed: list[Path] = []
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        v1_world = to_v1(world_text)
        world = tmp_path / "world.yaml"
        world.write_text(v1_world, encoding="utf-8")
        print("== world.yaml (v1 stand-in)")
        failed |= run(WORLD_CHECK, world) != 0
        for folder in sorted(p for p in WORLD_DIR.iterdir() if (p / "scenario.yaml").is_file()):
            print(f"\n== {folder.name}")
            dest = tmp_path / folder.name
            dest.mkdir()
            (dest / "world.yaml").write_text(v1_world, encoding="utf-8")
            for name in FILES:
                src = folder / name
                if src.is_file():
                    (dest / name).write_text(scenario_text(src.read_text(encoding="utf-8")), encoding="utf-8")
            status = run(SCENARIO_CHECK, dest)
            failed |= status != 0
            if status == 0:
                passed.append(folder)
    if args.pack:
        if failed:
            print("\nNot packed: fix the errors above first.")
            return 1
        UPLOAD_DIR.mkdir(exist_ok=True)
        for folder in passed:
            out = UPLOAD_DIR / f"{folder.name}.zip"
            with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
                for name in FILES:
                    zf.write(folder / name, arcname=name)
                zf.write(world_src, arcname="world.yaml")
            print(f"packed {out.relative_to(ROOT)}")
        bundle = UPLOAD_DIR / "copperline-bundle.zip"
        with zipfile.ZipFile(bundle, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.write(world_src, arcname="world.yaml")
            for folder in passed:
                for name in FILES:
                    zf.write(folder / name, arcname=f"scenarios/{folder.name}/{name}")
        print(f"packed {bundle.relative_to(ROOT)}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
