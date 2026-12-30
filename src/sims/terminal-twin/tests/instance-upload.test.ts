/**
 * What the GPU holds for the instanced boxes is what the instancer wrote, on every drawn frame: with the shadow map drawn
 * only every other frame, and with frames that are updated but not drawn. Boxes on a ship went missing while zooming when
 * either lost an upload. three.js's own upload bookkeeping runs here, on a WebGL stub that keeps the bytes.
 */
import * as THREE from 'three'
import { WebGLAttributes } from 'three/src/renderers/webgl/WebGLAttributes.js'
import { WebGLObjects } from 'three/src/renderers/webgl/WebGLObjects.js'
import { expect, it } from 'vitest'
import { ContainerInstancer } from '../modules/containerInstancer'
import { SHADOW_EVERY_FRAMES, startUploadFrame } from '../modules/sunShadow'

const BOXES = 40

/** The parts of `WebGLRenderer.render` that upload buffers, in its order: main pass, frame count, shadow pass. */
function stubRenderer() {
  const held = new Map<object, Float32Array>()
  let bound: object = {}
  const gl = {
    FLOAT: 0x1406,
    createBuffer: () => ({}),
    bindBuffer: (_type: number, buffer: object) => (bound = buffer),
    bufferData: (_type: number, data: Float32Array) => held.set(bound, data.slice()),
    bufferSubData: (_type: number, byteOffset: number, data: Float32Array, start = 0, count = data.length) =>
      held.get(bound)!.set(data.subarray(start, start + count), byteOffset / data.BYTES_PER_ELEMENT),
  }
  const info = { render: { frame: 0 } }
  const attributes = new WebGLAttributes(gl as never)
  const geometries = {
    get: (_mesh: unknown, geometry: THREE.BufferGeometry) => geometry,
    update: (geometry: THREE.BufferGeometry) => Object.values(geometry.attributes).forEach((a) => attributes.update(a, 0)),
  }
  const objects = new WebGLObjects(gl as never, geometries as never, attributes, {} as never, info as never)
  return {
    info,
    render(meshes: THREE.InstancedMesh[], withShadows: boolean) {
      meshes.forEach((m) => objects.update(m))
      const drawn = meshes.map((m) => held.get(attributes.get(m.instanceMatrix)!.buffer)!.slice(0, m.count * 16))
      info.render.frame++
      if (withShadows) meshes.forEach((m) => objects.update(m))
      return drawn
    },
  }
}

function scene() {
  const inst = new ContainerInstancer({ '40': BOXES })
  for (let i = 0; i < BOXES; i++) inst.set(i, '40', i * 14, 1.3, 0, 0)
  const meshes = inst.group.children.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh)
  const camera = new THREE.PerspectiveCamera(40, 1.6, 1, 2000)
  /** Zooms in and out over the row of boxes, so boxes leave and enter the view on every frame. */
  const update = (frame: number) => {
    camera.position.set(280, 20, 60 + 250 * (1 + Math.sin(frame / 5)))
    camera.updateMatrixWorld()
    inst.end(camera.position, new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)))
  }
  const written = () => meshes.map((m) => m.instanceMatrix.array.slice(0, m.count * 16))
  return { update, meshes, written }
}

it('draws every box where it is on every frame while the camera zooms and the shadow map is drawn every other frame', () => {
  const { update, meshes, written } = scene()
  const renderer = stubRenderer()
  for (let frame = 0; frame < 80; frame++) {
    update(frame)
    startUploadFrame(renderer)
    const drawn = renderer.render(meshes, frame % SHADOW_EVERY_FRAMES === 0)
    expect(drawn, `frame ${frame}`).toEqual(written())
  }
})

it('uploads what was written on frames that were not drawn', () => {
  const { update, meshes, written } = scene()
  const renderer = stubRenderer()
  for (let frame = 0; frame < 80; frame++) {
    update(frame)
    if (frame % 4 !== 0) continue
    startUploadFrame(renderer)
    expect(renderer.render(meshes, false), `frame ${frame}`).toEqual(written())
  }
})
