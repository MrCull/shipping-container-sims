# Shipping Container Sims, Agent Guide

## Project overview

A Vue 3 + TypeScript web app that hosts shipping-container-themed simulations and games. Each sim lives in its own folder under `src/sims/` and is auto-discovered at build time.

## Tech stack

Package manager: **pnpm**. Stack, versions and scripts: `package.json`.

## Verification

- Before handing work back after code changes, run **`pnpm run verify`**: every check, lint and both builds, then only the unit tests your changed paths need and, when they can change the Terminal Twin 3D view, the triangle limit test in a browser. PRs to `main` run the same in CI. `pnpm run verify <branch>` compares with an integration branch; `pnpm run verify:all` runs every unit test instead; `pnpm test:sim <id>` runs one sim; `pnpm run lint:fix` applies ESLint fixes.
- The other browser smoke tests (`pnpm run test:smoke`, Playwright) are not part of `verify`, which ends by naming the groups the change selects and the command that runs them. It does run the browser tests you add or change. CI selects the same groups from the changed files: add a `smoke:<group>` label only for a group that selection misses, since every label restarts the PR's CI.
- **Code review**: run `/code-review` against `origin/main` on every PR that changes code, before you report it or ask for the merge, naming the ticket (or the owner's request) as the spec. Fix each finding or answer it in the PR body.
- **Bug you find and leave unfixed**: file it at once as a GitHub issue labelled `needs-triage`, with the command or steps that show it, and link it in the PR body. A plan or handover file is not enough. An implementer reports it, and the orchestrator files it.
- Whether `main` is green, which open PRs are ready to merge and which ones collide: `node scripts/pr-status.mjs`. Run it before starting on an area others may be changing.
- PR branch behind `main`: merge `main` in with `scripts/sync-main.sh`. It settles the `ENGINE_VERSION` and golden clashes that two Terminal Twin PRs always have. Push the result at once: CI is its `verify`, unless you resolved code by hand.
- pnpm hands a literal `--` to the script: write `pnpm run lint --fix`.
- In a unit test, read engine state every event through `sim.query`, not `sim.snapshot()`, which clones the state and the whole event log.
- How tests are selected, smoke labels, CI jobs, where each file is type-checked: `docs/agents/tooling.md`. Terminal Twin scripts (`tt:*`) and which test level a behaviour belongs to: its sim guide.

## Agent tooling

Cloud-session hooks, Blender (`bpy`), screenshots, README media, implementer worktrees, `bg.sh`, the frame-rate benchmark: `docs/agents/tooling.md`. Heavy-lock tools (one heavy job at a time across worktrees): `scripts/bg.sh run --heavy`, `scripts/proof-runner.sh` and `pnpm run tt:experiment` (skips the lock under `BG_HEAVY_HELD=1`).

## Project structure

```
src/sims/                ★ Each sim/game gets its own self-contained sub-folder
    └── <sim-id>/
        ├── definition.ts        Metadata (SimDefinition), auto-discovered
        ├── <SimName>.vue        Root component for the game
        ├── components/          Sim-specific Vue components
        │   ├── ui/              UI widgets (meters, bars, popups)
        │   └── modals/          Modal dialogs (start, level-complete, fail)
        ├── composables/         Sim-specific composables (scene, audio, game loop)
        ├── modules/             Pure-TS logic (scoring, physics, levels, renderers)
        ├── store/               Sim-specific Pinia store(s)
        ├── types/               Sim-specific TypeScript interfaces
        └── assets/              Sim-specific media (3D models, sounds, textures)

available-media/
├── 3d-models/       Pre-sourced 3D assets (inventory: `available-media/README.md`)
└── sound-samples/   Sound effects for gameplay feedback

knowledge-base/      Domain knowledge reference files (dk_*.md); TTI Algeciras operations: dk_ops__tti_algeciras_operations.md, its 2028 expansion: dk_ops__tti_algeciras_2028.md; London Gateway: docs/reference/london-gateway/; TTI STS cranes and CC0 reference photos (`knowledge-base/images/tti-algeciras-sts/cc0/`): dk_equipment__tti_algeciras_sts_cranes.md
```

**Sim isolation is the #1 structural rule.** All code, components, composables, stores, types, and media for a sim live inside its own `src/sims/<sim-id>/` folder. Only logic genuinely reused by multiple sims belongs in the top-level `src/composables/` or `src/components/`. When a sim needs media from `available-media/`, copy the files into the sim's own `assets/` folder.

## Sim-specific agent guides

Read the sim's guide before changing it (architecture, seams, tests, known pitfalls). A sim that grows beyond a prototype gets one beside its code.

- **[Terminal Twin](src/sims/terminal-twin/terminal-twin-AGENTS.md)**: automated-terminal digital twin with a headless engine, CLI, 3D view and Blender asset pipeline. Its deeper docs are indexed by `src/sims/terminal-twin/docs/README.md`; its terms are in [GLOSSARY.md](GLOSSARY.md).
- **[Box Empire](src/sims/box-empire/box-empire-AGENTS.md)**: terminal operations tycoon.
- **[Container Stack / Contenga](src/sims/container-stack/AGENTS.md)**: 3D Jenga-style stacking game.
- **[Stowage Master](src/sims/stowage-master/stowage-master-AGENTS.md)**: container stowage puzzle, with optional Jev assist.
- **[Lock & Load](src/sims/lock-and-load/lock-and-load-AGENTS.md)**: phone-first STS crane operator game.
- **[Yardshift](src/sims/yardshift/yardshift-AGENTS.md)**: phone-first container yard puzzle.

## Key conventions

- **Auto-discovery**: Sims are registered via `import.meta.glob('@/sims/*/definition.ts')`. No manual imports needed, just add a folder.
- **Composition API only**: Always use `<script setup lang="ts">`. No Options API.
- **Scoped styles**: Use `<style scoped>` in all components.
- **CSS variables**: Use the design tokens defined in `src/assets/main.css` (e.g. `--color-primary`); `scripts/check-no-hex-colours.mjs` (in `verify`) ratchets hex colours in `.vue` files down against `scripts/hex-colour-baseline.json` (`--update` lowers it).
- **Realistic equipment**: every machine, vehicle and ship should look like a named real one, close up too, and is not done while it still looks like plain boxes. Before you add or redraw one, read `docs/agents/realistic-equipment.md`: what to match and how to judge it.
- **Commit trailers**: a commit message's only trailer is the session link, `Claude-Session: <session link>`. No model name in commits, code or docs, and no `Co-Authored-By` line. Squash-merge a PR with `node scripts/merge-pr.mjs <number> --wait`, which waits for its checks (`scripts/wait-ci.sh <sha>` only waits, and prints what failed): GitHub's own squash message adds that line.
- **No em dash**: never write the em dash character (U+2014) in any text (code, strings, comments, docs, commits, issues, PR bodies); use a comma, colon, full stop, brackets or "to". `scripts/check-no-em-dash.mjs` (part of `verify` and CI) fails on it.
- **Volume and mute**: every sim sound plays through the shared audio store, with `gainFor(soundGain, channel)` (one-shot sounds, Web Audio gain nodes) or `followMasterGain(element, soundGain, channel)` (music, narration), never a fixed `volume`; `scripts/check-sim-audio-gain.mjs` (in `verify`) enforces it.
- **App shell**: before changing audio controls, menu music, the home page, SEO (titles, sitemap, per-sim pages: generated, never hand-edited) or the build stamp, read `docs/agents/app-shell.md`.
- **Keep the guides current**: a change to tooling, conventions or structure updates its doc in the same change. This file is loaded in every session (through `CLAUDE.md`, which only imports it), so it holds only rules every task needs and pointers; details go in `docs/agents/` or the sim's guide.

## Plans

All agent plans should be created in the **`.ai/plans/`** folder at the repo root.

## Skills

- **`.claude/skills/`**: engineering workflows run as slash commands (`/to-spec`, `/to-tickets`, `/implement`, `/tdd`, `/code-review`, `/pr`), vendored from Matt Pocock (`UPSTREAM.md`). `/jfdi` (local) runs grill, spec, tickets, implement and retro unattended, taking the recommended answer to every question.
- **`.ai/skills/<name>/SKILL.md`**: domain skills with interfaces, default values and factory functions. They are not loaded for you: read the one that matches before you build.
  - `adding-a-sim`: any new game or sim.
  - `container-cargo-entities`, `vessel-entities`, `terminal-equipment-entities`: boxes and cargo, ships and stowage, cranes and vehicles.
  - `terminal-infrastructure`, `terminal-operations`, `terminal-economics`: berths, yards and roads; container flows, KPIs and EDI; tariffs, revenue and costs.
  - `threejs-vue3-animation`: 3D scenes, instancing, assets, cameras and animation.
- **`.agents/skills/`**: where new skills go. `jev-integration`: using Jev (TypeSafe System One) for bounded semantic decisions.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues on `MrCull/shipping-container-sims`. See `docs/agents/issue-tracker.md`.

### Triage labels

The default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Implementing a spec

For `/implement-spec`, the orchestrator steps are in `docs/agents/implementing.md` and the implementer brief in `docs/agents/implementer-brief.md`. When `/to-tickets` splits a spec, each ticket carries the spec-wide limits that bind it and names the owner of any shared interface, and the last ticket is "Run the browser smoke suite and fix regressions", blocked by all the others: `docs/agents/issue-tracker.md`, **When `/to-tickets` splits a spec**.

### Domain docs

Single-context: one root [`GLOSSARY.md`](GLOSSARY.md) (currently Terminal Twin terms) plus `docs/adr/`, created lazily. See `docs/agents/domain.md`.

## Available media

Pre-sourced 3D models and sound effects live in `available-media/`; copy only what a sim needs into its own `assets/`. Inventory, format notes and ideas for more: [available-media/README.md](available-media/README.md).
