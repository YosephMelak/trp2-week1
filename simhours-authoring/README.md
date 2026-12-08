# Sim Hours Authoring Pack

Downloaded from the **Sim Hours Author page → assignment "Build a world and its scenarios in software / Week 1 Interim: A World Where Routing Fails"** on 2026-12-08.

## What is here

| Path | What it is |
|---|---|
| `simhours-world-author.zip` | Original **World author skill** (as downloaded) |
| `simhours-scenario-author.zip` | Original **Scenario author skill** (as downloaded) |
| `world/simhours-world-author/SKILL.md` | World-author instructions |
| `world/simhours-world-author/templates/world.yaml` | Full sample world template ("Kettlewise") |
| `world/simhours-world-author/reference/catalog.json` | Engine catalogue: component kinds, connectors, mechanisms, worlds |
| `scenario/simhours-scenario-author/SKILL.md` | Scenario-author instructions |
| `scenario/simhours-scenario-author/templates/scenario.yaml` | Sample public half ("Bread on the shelf") |
| `scenario/simhours-scenario-author/templates/sealed.yaml` | Sample sealed half (fault + answer key + oracle) |
| `scenario/simhours-scenario-author/templates/rubric.yaml` | Sample rubric / oracle trajectory |
| `scenario/simhours-scenario-author/reference/catalog.json` | Engine catalogue (targets, evidence, effects, checks, tools) |

## File model

- **World** = one file: `world.yaml` (public, healthy system; **no fault**).
- **Scenario** = `scenario.yaml` (public) + `sealed.yaml` (fault/answer key) + `rubric.yaml` (weights/oracle); add `world.yaml` only if a new world is needed.
- Upload on the Author page → **Import & check** (or **Upload package (zip)** on a project card).

## World schema (essentials)

```yaml
id: <domain>/<slug>        # no slash => data-platforms domain
version: 1.0.0
title: <title>
components:
  - id: <slug>
    kind: <catalog component_kind>   # service, postgres, message_log, outbox, worker, ...
    title: <display name>
    fidelity: simulated
    ports: [{id: in, direction: in}, {id: out, direction: out}]
    params:
      team: <team>
      label: <display label>
      layout: {col: 0, row: 0}
      # ... kind-specific integer params (partitions, rate_per_min, retention_hours, ...)
      card: {purpose: ..., owner: ..., schedule: ..., quirks: [...]}
connectors:
  - {id: c-a-b, from: {component_id: a, port_id: out}, to: {component_id: b, port_id: in}, kind: stream|batch|query|cdc, protocol: kafka|sql|rest|s3|replication}
```

## Scenario schema (essentials)

`scenario.yaml` (public): `id`, `version`, `world: {id, version}`, `title`, `clock_origin`, `brief` (template + fields), `duration_virtual_ms`, `seed_policy`, `ai_modes`, `split`, `licence`, `beats` (exactly one `solver.page`), `personas` (facts + cards), `evidence`, `actions`.

`sealed.yaml` (sealed): `faults` (opaque `flt-` id, `target`, catalog `mechanism`, `visibility`, `params`, `inject_at`), `answer_key` (root causes, milestones, diagnostic/decoy evidence, unsafe actions, containment/fix checks), `oracle.actions`, `grader.version`.

`rubric.yaml` (sealed): `weights` (sum to 100), `penalties_bp`, `tiers`, `close`, `oracle_trajectory` (must execute `oracle.actions` in order).

## Next step

For this assignment, draft a world with an id starting `software/` (for example `software/my-world`), then write scenarios on it, check each until admitted, and submit.
