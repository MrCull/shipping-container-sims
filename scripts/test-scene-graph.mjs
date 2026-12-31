// Tests scripts/scene-graph.mjs: node --test scripts/test-scene-graph.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sceneFiles, sourcesAt } from './scene-graph.mjs'

const tt = 'src/sims/terminal-twin/'

test('follows imports, re-exports, lazy imports, folders and @/ paths, but not type-only imports or packages', () => {
  const sources = new Map([
    ['src/a/entry.ts', "import * as THREE from 'three'\nimport {\n  one,\n} from './one'\nexport { two } from '../b'\nconst late = import('@/c/late')\nimport type { T } from './types'\nimport './side'"],
    ['src/a/one.ts', "import { back } from './entry'"],
    ['src/b/index.ts', ''],
    ['src/c/late.ts', "import { deep } from './deep'"],
    ['src/c/deep.ts', ''],
    ['src/a/side.ts', ''],
    ['src/a/types.ts', ''],
    ['src/a/other.ts', "import './entry'"],
  ])
  assert.deepEqual([...sceneFiles(sources, ['src/a/entry.ts'])].sort(), ['src/a/entry.ts', 'src/a/one.ts', 'src/a/side.ts', 'src/b/index.ts', 'src/c/deep.ts', 'src/c/late.ts'])
})

test('an entry point that is gone is an error, not an empty scene', () => {
  assert.throws(() => sceneFiles(new Map()), /sceneRenderer\.ts/)
})

test('this repo: renderers and rigs are in the scene, the text and data of windows and the sounds are not', () => {
  const scene = sceneFiles(sourcesAt('HEAD'))
  for (const f of ['stackShade', 'landsideRenderer', 'containerInstancer', 'water', 'vesselHull', 'equipmentKinds/sts']) assert.ok(scene.has(`${tt}modules/${f}.ts`), f)
  for (const f of ['cranePlanText', 'cranePlanView', 'craneWork', 'gateBookings', 'dashboardModel', 'soundShots']) assert.ok(!scene.has(`${tt}modules/${f}.ts`), f)
  // the scenery and what only it draws, also since the renderer no longer imports it (#598)
  for (const f of ['terminals/tti-algeciras/scenery', 'terminals/tti-algeciras/layout.today', 'modules/trees', 'modules/parkedCars']) assert.ok(scene.has(`${tt}${f}.ts`), f)
  for (const f of ['pictures', 'tti-algeciras/texts']) assert.ok(!scene.has(`${tt}terminals/${f}.ts`), f)
})
