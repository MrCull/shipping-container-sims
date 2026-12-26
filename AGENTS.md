# Shipping Container Sims, Agent Guide

## Project overview

A Vue 3 + TypeScript web app that hosts shipping-container-themed simulations and games. Each sim lives in its own folder under `src/sims/` and is auto-discovered at build time.

## Tech stack

Package manager: **pnpm**. Stack, versions and scripts: `package.json`.

## Verification

Before handing work back after code changes, run **`pnpm run verify`** (dependency check, lint, build, then only the unit tests your change needs). Pull requests to `main` run the same checks in CI (`.github/workflows/pr-checks.yml`). Use `pnpm run lint:fix` for ESLint auto-fixes.

- **Scoped unit tests:** `verify` runs the cheap checks, lint and the build over the whole app, then `node scripts/unit-select.mjs --run`, which picks vitest projects from the changed paths and prints the base, the scope and a reason per path. Rule (first match per path): Markdown and `docs/` folders are ignored; smoke-only paths (`scripts/smoke-map.txt`, `*.smoke.ts`, `src/tests/browser/`) and a script whose own `node --test` file runs in `verify:checks` run no unit tests, except the `scripts/` files vitest imports; `src/sims/<id>/**` selects that sim; other `src/`, `package.json`, the lockfile, vite/vitest/tsconfig/eslint/playwright config, `scripts/` and `.github/` select all; anything else runs no unit tests. A sim with no unit tests is skipped with a reason line, and scope `none` passes with a clear line. Changed paths and base match `test:related` (committed, staged, unstaged and untracked; default base the merge commit's first parent, else the merge-base with `origin/main`); pass your integration branch as the base (`pnpm run verify <branch>`). **`pnpm run verify:all`** runs every unit test (the old `verify`); `pnpm test:sim <id>` runs one sim. `--json` prints one object for CI. Test: `node --test scripts/test-unit-select.mjs`.

- **Script arguments:** pnpm passes arguments after the script name straight through (`pnpm run lint --fix` works), and a `--` is handed to the script literally. In `.claude/launch.json` and similar, write `pnpm exec vite --port 5174`, not `pnpm run dev --port 5174`.
- **Unit-test speed:** vitest runs one project per sim folder with tests (named by sim id, discovered from `src/sims/`) plus `shared` for tests outside `src/sims/` (`scripts/vitest-projects.mjs`). `pnpm test:sim <id>` runs one sim's tests and prints the total wall time; `pnpm test` runs every project. `vitest.config.ts` runs one fork per CPU (`maxWorkers: '100%'`), and CI restores vitest's per-file durations so the slowest files start first. In a test, read the engine state every event through `sim.query`, not `sim.snapshot()` (a snapshot clones the state and the whole event log), and let tests in one file share one expensive preset run in `beforeAll` when none of them changes it.
- **Where checks run:** test files (`*.test.ts`, `*.smoke.ts`) and Node-only CLI code (`src/sims/*/cli/`) are type-checked by `tsconfig.tools.json`, not `tsconfig.app.json`. Terminal Twin scripts (`pnpm run tt:*`): the sim guide's "How to prove a change works" lists them.
- **Browser smoke tests** (`pnpm run test:smoke`, Playwright) are not part of `verify`. Run only the groups a change needs: `node scripts/smoke-select.mjs --base <branch> --head HEAD --grep` prints the pattern. Commands, CI jobs, spec review rules and the **Smoke labels** every PR that changes `src/` carries: `docs/agents/tooling.md`. Which test level a behaviour belongs to: the sim guide's "Test levels".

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

knowledge-base/      Domain knowledge reference files (dk_*.md); TTI Algeciras operations: dk_ops__tti_algeciras_operations.md; TTI STS cranes and CC0 reference photos (`knowledge-base/images/tti-algeciras-sts/cc0/`): dk_equipment__tti_algeciras_sts_cranes.md
```

**Sim isolation is the #1 structural rule.** All code, components, composables, stores, types, and media for a sim live inside its own `src/sims/<sim-id>/` folder. Only logic genuinely reused by multiple sims belongs in the top-level `src/composables/` or `src/components/`. When a sim needs media from `available-media/`, copy the files into the sim's own `assets/` folder.

## Sim-specific agent guides

Each sim that has grown beyond a trivial prototype maintains its own agent guide alongside its code:

- **[Box Empire](src/sims/box-empire/box-empire-AGENTS.md)**: Terminal operations tycoon sim. Architecture, modules, components, composables, layout, assets, shipping-line liveries, and known behaviours.
- **[Container Stack / Contenga](src/sims/container-stack/AGENTS.md)**: 3D Jenga-style container stacking game. Phase state machine, Three.js rendering split, pointer interaction, stability physics, scoring, level timers, audio, and known pitfalls.
- **[Stowage Master](src/sims/stowage-master/stowage-master-AGENTS.md)**: Container stowage puzzle sim. Phase state machine, physics (list/trim/VCG), scoring, disaster system, 10 levels, ship presets, rendering modules, optional Jev assist, and known pitfalls.
- **[Terminal Twin](src/sims/terminal-twin/terminal-twin-AGENTS.md)**: Event-driven automated-terminal digital twin / TOS test bench. Headless engine API, events and causality, invariants, fixtures and golden summaries, CLI runner, browser host (Web Worker, 3D view, time controls, `window.__tt` dev API), phase 2 asset pipeline (Blender `bpy` generators, `pnpm run tt:assets`, asset budget check in CI, dev asset viewer), and "How to prove a change works". A full agent-facing doc set (architecture, engine, data structures, algorithms, subsystems, decision points, invariants, tooling and optimisation guides) is in its `docs/` folder, indexed by `docs/README.md`. Domain terms: **[GLOSSARY.md](GLOSSARY.md)**.
- **[Lock & Load](src/sims/lock-and-load/lock-and-load-AGENTS.md)**: Phone-first STS crane operator game (spec #402). Pure engine (`createShift`, fixed 120 Hz `tick`, arcade handling profile, event vocabulary) and presentation seams, level data, scoring and saves, destination guidance, split and cab views, level select and onboarding, audio and haptics, settings (handedness, steady hands) and phone layout, thin Three.js renderer and Vue HUD, `window.__ll` dev hook, unit-test budget (suite under 5 s).
- **[Yardshift](src/sims/yardshift/yardshift-AGENTS.md)**: Phone-first container yard puzzle (spec #374). Engine and presentation pure seams (`createShift`, `present`/`input`), phone-first `screenLayout`, level data, solver and fixtures (`ys:solve`), thin 2D canvas and Vue renderers, `window.__ys` dev hook, unit-test budget (suite under 5 s).

## Key conventions

- **Auto-discovery**: Sims are registered via `import.meta.glob('@/sims/*/definition.ts')`. No manual imports needed, just add a folder.
- **Composition API only**: Always use `<script setup lang="ts">`. No Options API.
- **Scoped styles**: Use `<style scoped>` in all components.
- **CSS variables**: Use the design tokens defined in `src/assets/main.css` (e.g. `--color-primary`); `scripts/check-no-hex-colours.mjs` (in `verify`) ratchets hex colours in `.vue` files down against `scripts/hex-colour-baseline.json` (`--update` lowers it).
- **Commit trailers**: a commit message's only trailer is the session link, `Claude-Session: <session link>`. No model name in commits, code or docs, and no `Co-Authored-By` line. Squash-merge a PR with `node scripts/merge-pr.mjs <number>`: GitHub's own squash message adds that line.
- **No em dash**: never write the em dash character (U+2014) in any text (code, strings, comments, docs, commits, issues, PR bodies); use a comma, colon, full stop, brackets or "to". `scripts/check-no-em-dash.mjs` (part of `verify` and CI) fails on it.
- **Volume and mute**: the shared audio control (`src/components/AudioControls.vue`) sets a master volume, a music level, an effects level and one mute-all in `src/stores/audio.ts`. `masterGain` is the master volume, or 0 when muted; `musicGain` and `sfxGain` are the master gain times each channel's level. Every sound names its channel (`'music'` for background tracks, `'sfx'` for effects, ambience and voice) and plays at its own gain times that channel's gain: `gainFor(soundGain, channel)` for a one-shot sound or a Web Audio gain node, `followMasterGain(element, soundGain, channel)` for an element that keeps playing (music, narration), so the sliders change it live. A new sim sound goes through one of these, never a fixed `volume` (`scripts/check-sim-audio-gain.mjs`, in `verify`, enforces it). Menu music starts muted: `useMenuMusic` calls `enterMenu()`, which holds the mute for the home page only (not stored) unless the stored `menuMusicOn` is set; unmuting there (button or slider) sets it, muting clears it, and leaving restores the stored mute. A sim may unmute for its visit with `holdSoundMuted(false)` (Yardshift does), writing neither mute nor sliders; a mute chosen inside ends the hold. `AudioControls` with `show-level` adds a four-bar level meter to the sliders button (the home page uses it); a page outside a sim themes the teleported popover through the `--audio-popover-*` variables. Smoke: `src/tests/browser/menu-music-volume.smoke.ts`.
- **Home page**: `src/pages/HomePage.vue` is a light poster wall of `GameTile`s, one per playable sim, with its `cardImage` (a 16:9 screenshot in the sim's `assets/`) as the cover. The game opened last (`src/utils/lastPlayed.ts`, set by `SimPage.vue`) is the big first tile with a Continue badge. Smoke: `src/tests/browser/home-wall.smoke.ts`.
- **SEO**: `src/utils/seo.ts` holds the site origin (`https://www.container-games.net`, the bare domain redirects there), titles, descriptions and JSON-LD. `vite-plugins/seoPages.ts` fills index.html's `seo:start`/`seo:end` block and, at build, writes `sitemap.xml`, `robots.txt`, a `sim/<id>.html` per playable sim (its own head, so crawlers and link previews see the game without running JavaScript) and the `staticwebapp.config.json` rewrites that serve them at `/sim/<id>`, all from the sims' definitions: never hand-edit a sitemap. Each page's HTML also carries readable content inside `#app` (between `seo-body:start`/`seo-body:end`: a heading, description and links to every game) that Vue replaces on mount. A sim's optional `seoKind` (e.g. "free container yard puzzle game") and `seoKeywords` feed its title, heading and JSON-LD; the home page's visible "Free container games and puzzle challenges" section lists every game for crawlers that run JavaScript. `src/composables/useSiteHead.ts` keeps the head current in the browser. The home share image is `public/og-image.jpg` (1200 by 630).
- **Build stamp**: the main menu footer (`src/pages/HomePage.vue` only, never a sim) shows the build time and short commit hash. `vite.config.ts` injects `__BUILD_TIME__` and `__BUILD_COMMIT__` via `define` (commit from `git rev-parse`, else `GITHUB_SHA`, else empty so the stamp shows time only); `src/utils/buildStamp.ts` formats it, and the dev server shows "dev".
- **Keep this guide current**: When project-wide details change or new tooling, conventions, or structure are added that affect how agents or contributors work, update **AGENTS.md** in the same change (or a follow-up) so it stays accurate.

## Plans

All agent plans should be created in the **`.ai/plans/`** folder at the repo root.

## Skills

Agent-facing skill files live in **`.ai/skills/`** at the repo root (Markdown `SKILL.md` per topic). Each file documents conventions, schemas, or patterns for this codebase.

New skills go under **`.agents/skills/`** instead, the repo's new top-level naming/location standard for agent-facing content. Existing `.ai/skills/` entries have not been migrated yet.

**`.claude/skills/`** holds Matt Pocock's engineering-workflow skills (vendored from upstream, see `.claude/skills/UPSTREAM.md`), invoked as slash commands in Claude Code: e.g. `/grill-me`, `/to-spec`, `/to-tickets`, `/implement`, `/tdd`, `/diagnosing-bugs`, `/code-review`, `/pr`. They read their per-repo configuration from `docs/agents/` (see § Agent skills). `/jfdi` (local) runs grill, spec, tickets, implement and retro unattended, taking the recommended answer to every question.

Each folder holds one `SKILL.md` per topic with its own description: list them with `ls .ai/skills .agents/skills`.

### Project workflow

- **[Adding a sim](.ai/skills/adding-a-sim/SKILL.md)**: How to add a new game or simulation to the project. Follow this when creating, scaffolding, or implementing a new sim.

### Domain knowledge & entity design

These skills provide TypeScript interfaces, default value ranges, factory functions, and design guidance drawn from the `knowledge-base/` domain files. Use them when building simulation entities, operational logic, or 3D scenes.

- **[Container & Cargo Entities](.ai/skills/container-cargo-entities/SKILL.md)**: Physical specs (20ft/40ft/HC), ISO 6346 identity, logical attributes, lifecycle state machine, hazardous cargo (IMDG), hold/release logic, yard grouping heuristics, and factory functions.
- **[Vessel Entities](.ai/skills/vessel-entities/SKILL.md)**: Vessel classes (Feeder → ULCV), bay-row-tier coordinates, stowage slots, simplified stability model, voyage/manifest, vessel generation algorithms, and factory functions.
- **[Terminal Equipment Entities](.ai/skills/terminal-equipment-entities/SKILL.md)**: STS quay cranes (5 size classes), RMG/ASC/RTG yard cranes, reach stackers, terminal tractors, four-lens model (appearance/movement/capabilities/stop conditions), cycle times, animation state machines, and factory functions.
- **[Terminal Infrastructure](.ai/skills/terminal-infrastructure/SKILL.md)**: Berths, yard blocks, stacking rules & rehandle model, four layout archetypes (parallel RTG, perpendicular ASC, straddle, U-type), road network model, gatehouse infrastructure, terminal generation presets, and factory functions.
- **[Terminal Operations](.ai/skills/terminal-operations/SKILL.md)**: End-to-end container flows (import/export/transshipment), vessel loading/discharge sequences, crane cycle model, gatehouse processes, staff roles & shifts, KPIs with target ranges, EDI message types, simulation event system, and factory functions.
- **[Terminal Economics](.ai/skills/terminal-economics/SKILL.md)**: Tariff structure, base handling charges, surcharges, tiered storage/dwell fees, optional services, cargo-class modifiers, revenue/cost tracking, invoice generation, regional presets (Europe/Asia/Americas), and factory functions.

### Rendering & animation

- **[Three.js + Vue 3 Animation](.ai/skills/threejs-vue3-animation/SKILL.md)**: Four-layer architecture (domain → app state → scene adapter → render loop), scene conventions (units, axes, origins), `InstancedMesh` for containers, asset pipeline (glTF/Draco/KTX2), camera patterns, equipment animation state machines, container stack positioning, lighting, fidelity tiers, data-driven scene generation, and common pitfalls.

### Third-party integrations

- **[Jev integration](.agents/skills/jev-integration/SKILL.md)**: When and how to use Jev (TypeSafe System One) for bounded semantic decisions (Choice/Score/Noul questions), state design, provider API access, and turning judgments into application policy.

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
