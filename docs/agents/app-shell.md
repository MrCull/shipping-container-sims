# App shell: shared audio, home page, SEO and build stamp

Everything outside a sim's own folder that a sim or the site relies on. `AGENTS.md` points here.

## Volume and mute

- The shared audio control (`src/components/AudioControls.vue`) sets a master volume, a music level, an effects level and one mute-all in `src/stores/audio.ts`. `masterGain` is the master volume, or 0 when muted; `musicGain` and `sfxGain` are the master gain times each channel's level.
- Every sound names its channel (`'music'` for background tracks, `'sfx'` for effects, ambience and voice) and plays at its own gain times that channel's gain: `gainFor(soundGain, channel)` for a one-shot sound or a Web Audio gain node, `followMasterGain(element, soundGain, channel)` for an element that keeps playing (music, narration), so the sliders change it live.
- A new sim sound goes through one of these, never a fixed `volume` (`scripts/check-sim-audio-gain.mjs`, in `verify`, enforces it).
- Menu music starts muted: `useMenuMusic` calls `enterMenu()`, which holds the mute for the home page only (not stored) unless the stored `menuMusicOn` is set; unmuting there (button or slider) sets it, muting clears it, and leaving restores the stored mute.
- A sim may unmute for its visit with `holdSoundMuted(false)` (Yardshift does), writing neither mute nor sliders; a mute chosen inside ends the hold.
- `AudioControls` with `show-level` adds a four-bar level meter to the sliders button (the home page uses it); a page outside a sim themes the teleported popover through the `--audio-popover-*` variables.
- Smoke: `src/tests/browser/menu-music-volume.smoke.ts`.

## Home page

- `src/pages/HomePage.vue` is a light poster wall of `GameTile`s, one per playable sim, with its `cardImage` (a 16:9 screenshot in the sim's `assets/`) as the cover.
- The game opened last (`src/utils/lastPlayed.ts`, set by `SimPage.vue`) is the big first tile with a Continue badge.
- Smoke: `src/tests/browser/home-wall.smoke.ts`.

## Leaving a sim

- `SimPage.vue` asks "Back to the menu?" (`src/components/LeaveSimDialog.vue`) before a game in progress is left, whichever way: the MENU button, a sim's own menu button (`router.push`) or the browser's back button.
- A sim takes part by exposing `leaveGuard` (`LeaveGuard` in `src/types/sim.ts`) from its root component: when a game is in progress, and how to hold its clock meanwhile. Without one, leaving never asks. A finished game (a result screen, an ended Terminal Twin run) is not in progress. A sim's own menu button must not reset the game before routing: the player may stay.
- Theme it through the `--leave-dialog-*` variables on `<body>` (Terminal Twin does, in `skin.css`).
- Smoke: `src/tests/browser/leave-sim.smoke.ts`.

## SEO

- `src/utils/seo.ts` holds the site origin (`https://www.container-games.net`, the bare domain redirects there), titles, descriptions and JSON-LD.
- `vite-plugins/seoPages.ts` fills index.html's `seo:start`/`seo:end` block and, at build, writes `sitemap.xml`, `robots.txt`, a `sim/<id>.html` per playable sim (its own head, so crawlers and link previews see the game without running JavaScript) and the `staticwebapp.config.json` rewrites that serve them at `/sim/<id>`, all from the sims' definitions: never hand-edit a sitemap.
- Each page's HTML also carries readable content inside `#app` (between `seo-body:start`/`seo-body:end`: a heading, description and links to every game) that Vue replaces on mount.
- A sim's optional `seoKind` (e.g. "free container yard puzzle game") and `seoKeywords` feed its title, heading and JSON-LD; the home page's visible "Free container games and puzzle challenges" section lists every game for crawlers that run JavaScript.
- A sim's optional `guide` (`{ file, title, description }`, a Markdown file in its folder) is also served as a page of its own at `/sim/<id>/guide`: static HTML with the whole text and no app script, written by `src/utils/guidePage.ts` with `vite-plugins/guidePage.css`, in the sitemap and linked from the home page and the prerendered pages. The router does not know it, so link to it with a plain `<a :href="guidePath(id)">`. `src/utils/guideText.ts` says which Markdown it can draw. Smoke: `src/tests/browser/guide-page.prod.smoke.ts`.
- `src/composables/useSiteHead.ts` keeps the head current in the browser.
- The home share image is `public/og-image.jpg` (1200 by 630).

## Build stamp

- The main menu footer (`src/pages/HomePage.vue` only, never a sim) shows the build time and short commit hash.
- `vite.config.ts` injects `__BUILD_TIME__` and `__BUILD_COMMIT__` via `define` (commit from `git rev-parse`, else `GITHUB_SHA`, else empty so the stamp shows time only); `src/utils/buildStamp.ts` formats it, and the dev server shows "dev".
