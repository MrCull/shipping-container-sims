import { Box3 } from 'three'
import { describe, expect, it } from 'vitest'
import { buildBackdrop, GENERIC_SCENERY } from '../modules/backdrop'
import { TERMINAL_CATALOGUE } from '../terminals/catalogue'
import { sceneryFor } from './sceneryFor'

describe('backdrop', () => {
  it('uses the backdrop of its terminal, and the coastline where there is none', () => {
    expect(['TTI Algeciras baseline', 'London Gateway, normal day', 'Small automated'].map((name) => sceneryFor(name).kind)).toEqual(['tti', 'london-gateway', 'generic'])
    for (const terminal of TERMINAL_CATALOGUE) {
      const kinds = terminal.versions.flatMap((v) => v.scenarios.map((s) => sceneryFor(s.preset).kind))
      expect(new Set(kinds).size, terminal.id).toBe(1)
    }
    expect(sceneryFor('tracer').kind).toBe('generic')
  })

  it('builds the named parts, and only those', () => {
    for (const scenery of [sceneryFor('TTI Algeciras baseline'), sceneryFor('London Gateway, normal day'), GENERIC_SCENERY]) {
      const b = buildBackdrop(scenery, 1000)
      const names = b.group.children.map((c) => c.name).sort()
      expect(names).toEqual([...scenery.parts].sort())
      b.dispose()
    }
    expect(GENERIC_SCENERY.parts).not.toContain('rock')
  })

  it('draws the North Quay 550 m long (the Rock is in terminals.test.ts)', () => {
    const b = buildBackdrop(sceneryFor('TTI Algeciras baseline'), 1000)
    const quay = b.group.getObjectByName('northQuay') as import('three').Group
    const slab = quay.children[0] as import('three').Mesh
    slab.geometry.computeBoundingBox()
    const bb = slab.geometry.boundingBox!
    expect(bb.max.x - bb.min.x).toBe(550)
  })

  it('puts the North Quay at the north end (x < 0) and the ground parts on TTI only (#147)', () => {
    const b = buildBackdrop(sceneryFor('TTI Algeciras baseline'), 1000)
    b.group.updateMatrixWorld(true)
    const box = new Box3().setFromObject(b.group.getObjectByName('northQuay')!)
    expect(box.max.x).toBeLessThanOrEqual(1)
    expect(box.min.x).toBeLessThan(-60)
    expect(box.max.z - box.min.z).toBeCloseTo(550, 0)
    for (const part of ['tarmacSouth', 'northGround', 'seaChannel', 'hills', 'town']) expect(b.group.getObjectByName(part)).toBeDefined()
    b.dispose()
    for (const part of ['tarmacSouth', 'northGround', 'seaChannel', 'hills', 'town', 'northQuay']) expect(GENERIC_SCENERY.parts).not.toContain(part)
  })
})
