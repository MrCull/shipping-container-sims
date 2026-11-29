# Lock & Load prototype (look-dev, issue #373)

`lock-and-load-prototype.html` is a throwaway, single-file prototype of the STS crane operator game discussed in
issue #373 (working name Lock & Load). It exists to judge look, feel, camera and guidance before the spec and the
real sim under `src/sims/`. Its code is not the sim's code: the sim gets a pure TS core and its own tests.

Open the file in a browser. It loads three.js r128 from cdnjs and Google Fonts; everything else is inline.

## What it shows

- **Playable levels 1 to 3** in a real deck stow sequence (rows 01, 02, 03, 04... alternating either side of the
  centreline, deck tiers 82 and up, bay 14), with medal targets, a results screen and local PBs (browser storage).
- **Split view (default):** side view along the quay plus the operator's cab view looking down, both always on.
  Side, Close and Cab are full-screen alternatives.
- **Swinging load** on a variable-length pendulum (arcade profile: `ARC` in the script), near-inelastic contacts
  (a 20 to 30 t box barely rebounds), seating within ±25 cm, Perfect within ±5 cm and soft, hard impacts and drag
  claims.
- **Guidance:** white ghost box and corner posts at the slot, bay plan with real row and tier numbers, alignment
  bar (box now ▼, where it settles ◇) with one instruction at a time, nudge arrows when off the slot, travel line.
- **Controls:** joystick (A) or two sliders (B), keyboard (arrows or WASD, Space lock, E and Q travel and approach
  height, C camera, P pause), flick up or down for travel and approach height, contextual Lock/Unlock button that
  only appears when legal, Fine control toggle (the first workshop upgrade).
- **Expert autopilot** ("Watch an expert"): the reference controller. Medal times come from its runs (B):
  Gold about 1.1 × B, Master about 0.85 × B, Silver about 1.6 × B. Re-tune in playtests.
- **Audio:** synthesised crane motor, twistlock clunk, landing thud, clang, coins, Perfect chime, horn and a music
  loop that layers up with the clean streak.
- **Static screens:** onboarding, portrait in-game, results, level select as the ship, workshop, bonus moment.

## Debug hook

`window.__ll()` returns the live crane state (level time, trolley and load position, rope length, swing angle,
contacts) and `window.__llLast` the last finished level (time, medal, contacts, Perfects). Headless checks drive the
page with Playwright and read these.
