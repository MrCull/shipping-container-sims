import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { buildBackdrop, backdropModelAssets } from '../modules/backdrop'
import { presets, SMALL_PRESET_NAME } from '../terminals/presets'
import { terminalOf } from '../terminals/catalogue'
import { loadScenery } from '../terminals/looks'
import { NORTH_QUAY_LENGTH_M, PEAK_DAY_PRESET_NAME, ROCK, TTI_PRESET_NAME } from '../terminals/tti-algeciras/constants'
import { sceneryFor } from './sceneryFor'

describe('terminal of a config', () => {
  const tti = presets[TTI_PRESET_NAME]()

  it('reads the site, whatever the run is called', () => {
    expect(terminalOf(tti)?.id).toBe('tti-algeciras')
    expect(terminalOf({ ...tti, name: 'My own terminal' })?.id).toBe('tti-algeciras')
  })

  it('knows a config saved before `site` existed by its preset name', () => {
    expect(terminalOf({ name: PEAK_DAY_PRESET_NAME })?.id).toBe('tti-algeciras')
    expect(terminalOf({ name: SMALL_PRESET_NAME })?.id).toBe('small')
    expect(terminalOf({ name: 'tracer' })).toBeNull()
  })

  it('gives a terminal this build does not know the generic coast', async () => {
    const unknown = { ...tti, site: { terminalId: 'elsewhere', versionId: 'today', dayId: 'normal-day' } }
    expect(terminalOf(unknown)).toBeNull()
    expect((await loadScenery(unknown)).kind).toBe('generic')
  })
})

describe('terminal folders', () => {
  it('no generic module outside the terminal folders names a preset', () => {
    const root = join(__dirname, '..')
    const offenders: string[] = []
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name)
        if (e.isDirectory()) {
          if (['tests', 'terminals', 'assets', 'node_modules'].includes(e.name)) continue
          walk(p)
        } else if (/\.(ts|vue)$/.test(e.name)) {
          if (/[A-Z]_PRESET_NAME/.test(readFileSync(p, 'utf8'))) offenders.push(p.slice(root.length))
        }
      }
    }
    walk(root)
    expect(offenders).toEqual([])
  })
})

describe('scenery by terminal', () => {
  it('gives TTI the Algeciras scenery and a generic preset the plain coastline', () => {
    expect(sceneryFor(TTI_PRESET_NAME).kind).toBe('tti')
    expect(sceneryFor(SMALL_PRESET_NAME).kind).toBe('generic')
    expect(sceneryFor('tracer').parts).not.toContain('rock')
    expect(backdropModelAssets(sceneryFor(TTI_PRESET_NAME)).slice(0, 2)).toEqual(['backdrop-rock', 'backdrop-coast']) // the surroundings follow (surroundings.test.ts)
    expect(backdropModelAssets(sceneryFor(SMALL_PRESET_NAME))).toEqual([])
  })

  it('places the Rock at true scale about 9 km east of the quay, inside the fog', () => {
    expect(ROCK.lengthM).toBe(5200)
    expect(ROCK.widthM).toBe(1200)
    expect(ROCK.heightM).toBe(426)
    expect(ROCK.distanceM).toBeGreaterThanOrEqual(8800)
    expect(ROCK.distanceM).toBeLessThanOrEqual(9500)
    const scenery = sceneryFor(TTI_PRESET_NAME)
    expect(scenery.fogFarM).toBeGreaterThan(ROCK.distanceM + ROCK.widthM)
    const b = buildBackdrop(scenery, 850)
    const rock = b.group.getObjectByName('rock') as THREE.Mesh
    rock.geometry.computeBoundingBox()
    const box = rock.geometry.boundingBox!
    expect(box.max.y).toBeCloseTo(426, 0)
    expect(rock.scale.y).toBe(1)
    expect(box.max.x - box.min.x).toBeCloseTo(5200, 0)
    expect(box.max.z - box.min.z).toBeCloseTo(1200, 0)
    expect(rock.position.z).toBeCloseTo(-ROCK.distanceM, 0)
    expect(rock.position.x).toBeCloseTo(425 + ROCK.offsetSouthM, 0)
    const quay = b.group.getObjectByName('northQuay') as THREE.Group
    expect(quay.children[0]).toBeDefined()
    expect(NORTH_QUAY_LENGTH_M).toBe(550)
    b.dispose()
  })

  it('the Rock profile has a steep north face and its summit in the north half', () => {
    const p = ROCK.profile
    expect(p[0][1]).toBe(0)
    expect(p[p.length - 1][1]).toBe(0)
    expect(Math.max(...p.map((q) => q[1]))).toBe(426)
    const north = p.find((q) => q[1] >= 250)!
    expect((north[0] - p[0][0]) / north[1]).toBeLessThan(0.5) // steeper than 2:1
    expect(p.find((q) => q[1] === 426)![0]).toBeLessThan(0)
  })
})
