import * as T from 'three'
import { describe, expect, it, vi } from 'vitest'
import { disposeObjects } from './craneScene'

describe('crane scene dispose', () => {
  it('frees every geometry, material and texture once, shared, nested, in arrays, on lines and sprites, plus extras', () => {
    const tex = new T.Texture()
    const shared = new T.MeshStandardMaterial({ map: tex })
    const geo = new T.BoxGeometry()
    const basic = new T.MeshBasicMaterial()
    const dashed = new T.LineDashedMaterial()
    const sprite = new T.SpriteMaterial({ map: new T.Texture() })
    const cached = new T.MeshStandardMaterial({ map: new T.Texture() })
    const root = new T.Scene()
    const nested = new T.Group()
    root.add(new T.Mesh(geo, shared), nested)
    nested.add(new T.Mesh(geo, shared), new T.Mesh(new T.PlaneGeometry(), [basic, shared]))
    nested.add(new T.Line(new T.BufferGeometry(), dashed), new T.Sprite(sprite))
    const disposables: { dispose(): void }[] = []
    root.traverse((o) => {
      const { geometry, material } = o as Partial<T.Mesh>
      if (geometry) disposables.push(geometry)
      if (material) disposables.push(...(Array.isArray(material) ? material : [material]))
    })
    disposables.push(tex, sprite.map!, cached, cached.map!)
    const spies = [...new Set(disposables)].map((d) => vi.spyOn(d, 'dispose'))
    disposeObjects([root], [cached, basic])
    for (const s of spies) expect(s).toHaveBeenCalledTimes(1)
    expect(spies.length).toBe(12)
  })
})
