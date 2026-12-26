// Run: node --test scripts/test-smoke-select.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { GROUPS } from './smoke-groups.mjs'
import { selectGroups, parseMap } from './smoke-select.mjs'

const map = parseMap(readFileSync(new URL('./smoke-map.txt', import.meta.url), 'utf8'))
const pick = (labels, files, specGroup = () => null) => selectGroups({ labels, files, map, specGroup })
const names = (r) => r.groups.map((g) => g.group)

test('labels only: each smoke:<group> label, with the label as the reason', () => {
  const r = pick(['smoke:camera', 'smoke:yard', 'bug'], ['src/sims/terminal-twin/modules/unmappedThing.ts'])
  assert.deepEqual(names(r), ['home-wall', 'camera', 'yard', 'weight'])
  assert.match(r.groups.find((g) => g.group === 'camera').reasons.join(), /label smoke:camera/)
})

test('an unknown smoke:<group> label is reported, not run', () => {
  const r = pick(['smoke:nope'], ['src/a.ts'])
  assert.deepEqual(names(r), ['core'])
  assert.match(r.warnings.join(), /smoke:nope/)
})

test('paths only: the map assigns groups, with the path as the reason', () => {
  const r = pick([], ['src/sims/terminal-twin/components/debug/DebugPanel.vue'])
  assert.deepEqual(names(r), ['home-wall', 'analysis'])
  assert.match(r.groups[1].reasons.join(), /components\/debug\/DebugPanel\.vue/)
})

test('union of labels and paths', () => {
  const r = pick(['smoke:setup'], ['src/sims/terminal-twin/modules/bayViewerLayout.ts'])
  assert.deepEqual(names(r), ['home-wall', 'setup', 'vessel', 'weight'])
})

test('the plain smoke label runs every group', () => {
  const r = pick(['smoke'], ['src/a.ts'])
  assert.deepEqual(names(r), GROUPS)
})

test('no change under src/ and no smoke label runs nothing', () => {
  const r = pick(['bug'], ['README.md', 'scripts/foo.sh', '.github/workflows/pr-checks.yml'])
  assert.deepEqual(names(r), [])
  assert.match(r.why, /no file under src\//)
})

test('labels win over the no-src rule: smoke runs every group, smoke:<group> runs core and that group', () => {
  const docs = ['README.md', 'docs/agents/tooling.md']
  assert.deepEqual(names(pick(['smoke'], docs)), GROUPS)
  assert.deepEqual(names(pick(['smoke:camera'], docs)), ['core', 'camera'])
  assert.deepEqual(names(pick(['smoke:camera'], [])), ['core', 'camera'])
})

test('CLI-only and unit-test changes in a sim run the home wall spec only (they can break the build)', () => {
  const r = pick([], [
    'src/sims/terminal-twin/cli/run.ts',
    'src/sims/terminal-twin/cli/assets/truckModel.ts',
    'src/sims/terminal-twin/docs/engine.md',
    'src/sims/terminal-twin/tests/camera-rig.test.ts',
  ])
  assert.deepEqual(names(r), ['home-wall'])
  assert.deepEqual(names(pick([], ['src/utils/format.test.ts'])), ['core'])
})

test('Markdown and docs/ paths under src/ select no smoke (spec #375 story 6)', () => {
  const r = pick([], [
    'src/sims/terminal-twin/terminal-twin-AGENTS.md',
    'src/sims/terminal-twin/docs/engine.md',
    'src/sims/terminal-twin/docs/diagram.png',
    'src/sims/yardshift/docs/notes.txt',
  ])
  assert.deepEqual(names(r), [])
  assert.match(r.why, /no file under src\//)
  assert.deepEqual(names(pick(['smoke:camera'], ['src/sims/terminal-twin/docs/engine.md'])), ['core', 'camera'])
})

test('docs next to shared src/ code do not turn a sim-only change into core', () => {
  assert.deepEqual(names(pick([], ['src/sims/stowage-master/modules/scoring.ts', 'src/docs/notes.md'])), ['home-wall'])
})

test('the pinch-gesture module maps to camera, which holds the phone pinch spec', () => {
  assert.deepEqual(names(pick([], ['src/sims/terminal-twin/modules/pinchGesture.ts'])), ['home-wall', 'camera', 'weight'])
})

test('a changed smoke spec selects its own group; a shared spec helper selects all', () => {
  const spec = 'src/sims/terminal-twin/tests/browser/terminal-twin-kpi.smoke.ts'
  const r = pick([], [spec], (f) => (f === spec ? 'analysis' : null))
  assert.deepEqual(names(r), ['home-wall', 'analysis'])
  assert.deepEqual(names(pick([], ['src/sims/terminal-twin/tests/browser/openTwin.ts'])), GROUPS)
})

test('Terminal Twin map lines are scoped to its folder: another sim whose file names match selects no Terminal Twin group', () => {
  const r = pick([], [
    'src/sims/box-empire/modules/truckRenderer.ts',
    'src/sims/box-empire/components/VesselInfo.vue',
    'src/sims/box-empire/components/ui/MoneyDisplay.vue',
    'src/sims/box-empire/components/TopBar.vue',
    'src/sims/box-empire/assets/sounds/level-up.mp3',
    'src/sims/box-empire/modules/scenario/tutorialScenario.ts',
    'src/sims/container-stack/modules/audio.ts',
    'src/sims/stowage-master/modules/bayLayout.ts',
    'src/sims/stowage-master/modules/boomArm.ts',
  ])
  assert.deepEqual(names(r), ['home-wall'])
})

test('the same names inside Terminal Twin still select their groups', () => {
  assert.deepEqual(names(pick([], ['src/sims/terminal-twin/modules/boomArm.ts'])), ['home-wall', 'equipment', 'weight'])
  assert.deepEqual(names(pick([], ['src/sims/terminal-twin/TerminalTwin.vue'])), ['home-wall', 'shell'])
})

test('a sim-only change runs the home wall spec instead of core, and says why', () => {
  const r = pick([], ['src/sims/stowage-master/modules/scoring.ts', 'src/sims/container-stack/definition.ts'])
  assert.deepEqual(names(r), ['home-wall'])
  assert.match(r.groups[0].reasons.join(), /every changed src\/ path is inside a sim folder/)
  assert.match(r.why, /home wall spec instead of core/)
})

test('a change outside the sim folders under src/ keeps core', () => {
  assert.deepEqual(names(pick([], ['src/sims/stowage-master/modules/scoring.ts', 'src/utils/format.ts'])), ['core'])
  assert.deepEqual(names(pick([], ['src/stores/audio.ts'])), ['core', 'shell'])
})

test('smoke:<group> labels do not bring core back on a sim-only change; smoke:core, the smoke label do', () => {
  const sim = ['src/sims/stowage-master/modules/scoring.ts']
  assert.deepEqual(names(pick(['smoke:camera'], sim)), ['home-wall', 'camera'])
  assert.deepEqual(names(pick(['smoke:core', 'smoke:camera'], sim)), ['core', 'camera'])
  assert.deepEqual(names(pick(['smoke'], sim)), GROUPS)
  assert.deepEqual(names(pick([], ['src/sims/terminal-twin/tests/browser/renderBudget.ts'])), ['home-wall', 'weight'])
})

test('every map line is scoped to a folder or is a shared src/ path outside src/sims/', () => {
  for (const { re, scope } of map) assert.ok(scope || re.source.startsWith('^src\\/'), re.source)
})

test('every group named in the map is a known group', () => {
  for (const { groups } of map) for (const g of groups) assert.ok(g === 'all' || GROUPS.includes(g), g)
})

test('a Lock & Load file named like a Terminal Twin area selects only its own group (#403)', () => {
  const files = [
    'src/sims/lock-and-load/modules/spreader.ts',
    'src/sims/lock-and-load/modules/truckLane.ts',
    'src/sims/lock-and-load/components/VesselBay.vue',
    'src/sims/lock-and-load/composables/useCamera.ts',
  ]
  for (const f of files) assert.deepEqual(names(pick([], [f])), ['home-wall', 'lock-and-load'], f)
})

test('a model change alone counts triangles, and each model folder brings its own area', () => {
  const of = (path) => names(pick([], [`src/sims/terminal-twin/assets/models/${path}`]))
  assert.deepEqual(of('shc/shc.glb'), ['home-wall', 'equipment', 'weight', 'engine'])
  assert.deepEqual(of('containers/container-40.glb'), ['home-wall', 'yard', 'weight'])
  assert.deepEqual(of('trucks/truck.glb'), ['home-wall', 'camera', 'equipment', 'weight', 'engine'])
  assert.deepEqual(of('hero-equipment/hero-shc.glb'), ['home-wall', 'equipment', 'weight'])
})
