/**
 * Three.js side of the atmosphere (TT-21): sun, sky, fog, and the cheap night
 * mode. Night uses NO extra real lights and no shadow pass: high-mast poles
 * carry additive glow points (one draw call), and every crane or carrier gets a
 * glow point too (a second draw call). Colours blend between day and night.
 */
import * as THREE from 'three'
import { isCassetteId, isCassetteTractorId } from '../engine'
import { setStackDaylight } from './stackShade'
import { floodMapOf, setFloodGlow, useFloodMap, useQuayStrip } from './floodlight'
import { LOCO } from './trainModels'
import { Headlights, QuayStrip } from './workLights'
import { SHC, TRUCK } from './equipmentDims'
import { KINGPIN_X_M, TERMINAL_TRACTOR } from './cassetteModels'
import { ambientIntensity, type Lighting } from './atmosphere'
import type { QualityProfile } from './quality'
import type { SceneModel } from './sceneModel'
import { glowTexture } from './glowTexture'
import { MAX_MASTS, mastSpots } from './infrastructureLayout'
import { EnvironmentCache, environmentIntensity, skyColours } from './skyEnvironment'
import { createSkyDome, createSkyUniforms, setDisplayColour } from './skyDome'
import type { TerminalScenery } from '../terminals/sceneryTypes'
import { aimSunShadow, shadowBoxFor, ShadowSchedule, type GroundBounds } from './sunShadow'

const DAY = { horizon: new THREE.Color('#ccdce8'), zenith: new THREE.Color('#3873bd'), hemiSky: new THREE.Color('#cfe2fa'), hemiGround: new THREE.Color('#5a5248'), sun: new THREE.Color('#ffedd2') }
const NIGHT = { horizon: new THREE.Color('#0b1424'), zenith: new THREE.Color('#04070f'), hemiSky: new THREE.Color('#5c6d92'), hemiGround: new THREE.Color('#3b3a40'), sun: new THREE.Color('#ffe6c4') }
/** Sunlight through a clear sky: warm against the blue light of the sky. */
const LOW_SUN = new THREE.Color('#ffdcb0')
/** Strength of the lamp light on machines and ships at night, and where it comes from. */
const NIGHT_LAMPS = 1.7
const LAMPS_FROM = new THREE.Vector3(0.25, 1, 0.45).normalize()
const DUSK_SUN = new THREE.Color('#ffb070')
const DUSK_HORIZON = new THREE.Color('#e3a47c')

export interface AtmosphereState {
  mode: Lighting['mode']
  daylight: number
  shadows: boolean
  masts: number
  equipmentLights: number
  /** Sky reflections are in force (#248). */
  environment: boolean
  /** Environments built so far: at most one per lighting mode, never per frame (#248). */
  environmentBuilds: number
}

/** Renders the sky dome for a lighting mode into a PMREM texture (the reflection source). */
function buildSkyTexture(pmrem: THREE.PMREMGenerator, mode: Lighting['mode']): THREE.Texture {
  const sky = skyColours(mode)
  const geo = new THREE.SphereGeometry(50, 32, 16)
  const pos = geo.getAttribute('position')
  const colours = new Float32Array(pos.count * 3)
  const top = new THREE.Color(sky.zenith.r, sky.zenith.g, sky.zenith.b)
  const hor = new THREE.Color(sky.horizon.r, sky.horizon.g, sky.horizon.b)
  const gnd = new THREE.Color(sky.ground.r, sky.ground.g, sky.ground.b)
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 50
    if (y >= 0) c.copy(hor).lerp(top, Math.pow(y, 0.6))
    else c.copy(hor).lerp(gnd, Math.min(1, -y * 3))
    colours.set([c.r, c.g, c.b], i * 3)
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  const dome = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }))
  const sunMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(sky.sun.r, sky.sun.g, sky.sun.b) })
  const sun = new THREE.Mesh(new THREE.SphereGeometry(5, 12, 8), sunMat)
  sun.position.set(20, 30, 25)
  const scene = new THREE.Scene()
  scene.add(dome, sun)
  const target = pmrem.fromScene(scene, 0.04)
  geo.dispose()
  dome.material.dispose()
  sun.geometry.dispose()
  sunMat.dispose()
  return target.texture
}

/** From the middle of a reach stacker to the lamps at either end (m). */
const STACKER_BUMPER_M = 4.2

export class AtmosphereRig {
  readonly sun = new THREE.DirectionalLight('#fff4e0', 2.2)
  readonly hemi = new THREE.HemisphereLight('#dfe9f5', '#5a5248', 1.4)
  /** The sky dome's uniforms, shared with the water so both follow the time of day (`modules/skyDome.ts`). */
  readonly sky = createSkyUniforms()
  private readonly zenith = new THREE.Color(DAY.zenith)
  private readonly fog = new THREE.Fog(DAY.horizon, 700, 9000)
  private readonly toSun = new THREE.Vector3(0, 1, 0)
  private readonly shadowSchedule = new ShadowSchedule()
  private readonly masts: THREE.InstancedMesh
  private readonly mastGlow: THREE.Points
  private readonly equipGlow: THREE.Points
  private readonly equipPositions: Float32Array
  private equipCount = 0
  private readonly headlights = new Headlights()
  private readonly quayStrip: QuayStrip
  private quayTexture: THREE.Texture | null = null
  private mastCount = 0
  private readonly spots: [number, number][]
  private lighting: Lighting | null = null
  /** Quality (TT-19): the sun may cast shadows, and how many mast glow points night mode draws. */
  private shadowsAllowed = true
  private mastGlowLimit = Infinity
  private disposables: { dispose(): void }[] = []
  /** Sky reflections (#248): one PMREM environment per lighting mode, built on first use once a renderer is attached. */
  private envCache: EnvironmentCache<THREE.Texture> | null = null
  private pmrem: THREE.PMREMGenerator | null = null
  private reflectionsAllowed = true

  private readonly scene: THREE.Scene

  constructor(
    scene: THREE.Scene,
    private model: SceneModel,
    /** The scenery's own: fog that leaves the farthest backdrop piece hazy rather than erased, the water's colour, and where the sun stands. */
    private place: Pick<TerminalScenery, 'fogFarM' | 'waterTint' | 'sunOverWater'> = { fogFarM: 9000 },
  ) {
    this.scene = scene
    const dome = createSkyDome(this.sky)
    scene.add(dome)
    this.disposables.push(dome.geometry, dome.material)
    this.fog.far = place.fogFarM
    if (place.waterTint) this.sky.waterTint.value.set(...place.waterTint)
    scene.fog = this.fog
    this.sun.castShadow = true
    scene.add(this.hemi, this.sun, this.sun.target)

    // High-mast poles (always visible) and their glow (night only).
    const spots = mastSpots({ config: model.config, blocks: model.blockList, landside: model.landside }) // same spots as the phase 2 mast models (TT-28)
    this.spots = spots
    this.mastCount = Math.min(spots.length, MAX_MASTS)
    const poleGeo = new THREE.CylinderGeometry(0.35, 0.6, 30, 6)
    poleGeo.translate(0, 15, 0)
    const poleMat = new THREE.MeshStandardMaterial({ color: '#6b7078', roughness: 0.7 })
    this.masts = new THREE.InstancedMesh(poleGeo, poleMat, Math.max(1, this.mastCount))
    this.masts.count = this.mastCount
    const m = new THREE.Matrix4()
    const glow = new Float32Array(this.mastCount * 3)
    for (let i = 0; i < this.mastCount; i++) {
      const [x, z] = spots[i]
      m.makeTranslation(x, 0, z)
      this.masts.setMatrixAt(i, m)
      glow.set([x, 31, z], i * 3)
    }
    this.masts.frustumCulled = false
    scene.add(this.masts)
    const tex = glowTexture()
    const glowMat = (size: number) =>
      new THREE.PointsMaterial({
        size,
        sizeAttenuation: true,
        map: tex,
        color: '#ffd9a0',
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      })
    const mastGeo = new THREE.BufferGeometry()
    mastGeo.setAttribute('position', new THREE.BufferAttribute(glow, 3))
    this.mastGlow = new THREE.Points(mastGeo, glowMat(26))
    this.mastGlow.frustumCulled = false
    this.mastGlow.visible = false
    scene.add(this.mastGlow)

    const equipIds = model.config.sts.length + model.ascIds.length + model.shcIds.length + (model.rail?.gantries ? model.stackerIds.length : 0)
    this.equipPositions = new Float32Array(Math.max(1, equipIds) * 3)
    const equipGeo = new THREE.BufferGeometry()
    equipGeo.setAttribute('position', new THREE.BufferAttribute(this.equipPositions, 3))
    this.equipGlow = new THREE.Points(equipGeo, glowMat(9))
    this.equipGlow.frustumCulled = false
    this.equipGlow.visible = false
    scene.add(this.equipGlow, this.headlights.mesh)
    this.quayStrip = new QuayStrip(model.config.quay.lengthM)
    this.disposables.push(this.headlights, poleGeo, poleMat, this.masts, mastGeo, equipGeo, this.mastGlow.material as THREE.Material, this.equipGlow.material as THREE.Material)
    if (tex) this.disposables.push(tex)
    this.apply(lightingDay)
  }

  /** The phase 2 high-mast models (TT-28) draw the poles: hide the procedural ones (the night glow stays). */
  useMastModels(): void {
    this.masts.visible = false
  }

  /** Gives the rig the GPU renderer so it can bake the procedural sky into reflections (#248). Headless hosts never call it and get no reflections. */
  attachRenderer(renderer: THREE.WebGLRenderer): void {
    this.pmrem?.dispose()
    this.pmrem = new THREE.PMREMGenerator(renderer)
    const pmrem = this.pmrem
    this.envCache = new EnvironmentCache((mode) => buildSkyTexture(pmrem, mode))
    this.quayTexture = useQuayStrip(this.quayStrip)
    this.disposables.push(useFloodMap(floodMapOf(this.spots)), this.quayTexture)
    if (this.lighting) this.apply(this.lighting)
  }

  /** The environment follows the lighting mode (day, dusk, night), built once per mode; only its strength follows daylight. */
  private applyEnvironment(l: Lighting): void {
    if (!this.envCache || !this.reflectionsAllowed) {
      this.scene.environment = null
      return
    }
    this.scene.environment = this.envCache.get(l.mode)
    this.scene.environmentIntensity = environmentIntensity(l.daylight)
  }

  /** Apply a lighting state (cheap: only recolours and toggles). */
  apply(l: Lighting): void {
    this.lighting = l
    this.applyEnvironment(l)
    const d = l.daylight
    // the horizon glows while the sun is low, most at half daylight
    this.fog.color.lerpColors(NIGHT.horizon, DAY.horizon, d).lerp(DUSK_HORIZON, 0.6 * 4 * d * (1 - d))
    this.zenith.lerpColors(NIGHT.zenith, DAY.zenith, d)
    setDisplayColour(this.sky.skyHorizon.value, this.fog.color)
    setDisplayColour(this.sky.skyZenith.value, this.zenith)
    this.sky.skyDaylight.value = d
    this.hemi.color.lerpColors(NIGHT.hemiSky, DAY.hemiSky, d)
    this.hemi.groundColor.lerpColors(NIGHT.hemiGround, DAY.hemiGround, d)
    this.hemi.intensity = ambientIntensity(d)
    const warm = Math.max(0, 1 - Math.abs(l.sun.y - 40) / 90) * (l.mode === 'dusk' ? 1 : 0)
    this.sun.color.lerpColors(NIGHT.sun, DAY.sun, d).lerp(DUSK_SUN, warm * 0.6)
    // At night the "sun" is the light of all the lamps together, from high above: same light, no shadow pass.
    this.sun.intensity = NIGHT_LAMPS + (8.4 - NIGHT_LAMPS) * d
    this.sun.color.lerp(LOW_SUN, 0.5 * d)
    setStackDaylight(d)
    setFloodGlow(l.floodGlow)
    this.sun.castShadow = l.shadows && this.shadowsAllowed
    const p = sunPosition(l)
    const side = this.place.sunOverWater ? -1 : 1
    this.toSun.set(side * p.x, p.y, side * p.z).normalize()
    this.sky.sunDirection.value.copy(this.toSun)
    if (!this.sun.castShadow) this.sun.position.copy(this.toSun).lerp(LAMPS_FROM, 1 - d).multiplyScalar(300).add(this.sun.target.position)
    this.shadowSchedule.invalidate()
    const on = l.floodGlow > 0.02
    this.mastGlow.visible = on
    this.mastGlow.geometry.setDrawRange(0, Math.min(this.mastCount, this.mastGlowLimit))
    this.equipGlow.visible = on
    this.headlights.setGlow(l.floodGlow)
    ;(this.mastGlow.material as THREE.PointsMaterial).opacity = Math.min(1, l.floodGlow)
    ;(this.equipGlow.material as THREE.PointsMaterial).opacity = Math.min(1, l.floodGlow)
  }

  /** Applies the quality profile (TT-19): shadows on/off, shadow map size, and the night glow-point budget on the masts. */
  setQuality(profile: QualityProfile): void {
    this.shadowsAllowed = profile.shadows
    this.mastGlowLimit = profile.nightLights
    this.reflectionsAllowed = profile.environmentReflections
    if (this.sun.shadow.mapSize.x !== profile.shadowMapSize) {
      this.sun.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize)
      this.sun.shadow.map?.dispose()
      this.sun.shadow.map = null
    }
    if (this.lighting) this.apply(this.lighting)
    else this.sun.castShadow = profile.shadows
  }

  /**
   * Before a draw: aims the sun's shadow map at the ground in view and says whether it must be drawn again. `content`
   * names everything that moves shadows (display time, camera, loaded models); `always` skips the thrift.
   */
  updateShadow(camera: THREE.PerspectiveCamera, bounds: GroundBounds, content: string, always = false): boolean {
    if (!this.sun.castShadow) return false
    const box = shadowBoxFor(camera, this.toSun, bounds)
    if (always) this.shadowSchedule.invalidate()
    if (!this.shadowSchedule.due(box.key, content)) return false
    aimSunShadow(this.sun, this.toSun, box)
    return true
  }

  /** Test seam: environments built so far. */
  get environmentBuilds(): number {
    return this.envCache?.builds ?? 0
  }

  /** Follow the equipment with its glow points, work lights and headlights (only after dark). */
  update(t: number): void {
    if (!this.equipGlow.visible) return
    const model = this.model
    let n = 0
    const put = (x: number, y: number, z: number) => {
      this.equipPositions.set([x, y, z], n * 3)
      n++
    }
    const cranes = model.config.sts.map((s) => ({ x: model.stsPose(s.id, t).gantryX, boomDeg: model.boomAngleDeg(s.id, t) }))
    for (const c of cranes) put(c.x, 52, 4)
    const ships: [number, number][] = []
    for (const id of model.vesselIds) {
      const p = model.vesselPlacement(id, t)
      if (p && p.zOffset === 0 && p.lines > 0) ships.push([p.x, p.x + model.vesselSpec(id).loaM])
    }
    if (this.quayStrip.draw(cranes, ships) && this.quayTexture) this.quayTexture.needsUpdate = true
    const lights = this.headlights
    lights.begin()
    for (const id of model.ascIds) {
      const p = model.ascPose(id, t)
      put(p.x, 17, p.z)
    }
    for (const id of model.shcIds) {
      const p = model.shcPose(id, t)
      put(p.x, 5.5, p.z)
      // a shuttle drives either way and is lit at both ends
      for (const yaw of [p.yaw, p.yaw + Math.PI]) lights.put(p.x + (Math.cos(yaw) * SHC.length) / 2, p.z - (Math.sin(yaw) * SHC.length) / 2, yaw)
    }
    for (const id of model.truckIds) {
      const p = model.truckPose(id, t)
      if (!p.visible || isCassetteId(id)) continue
      const yaw = p.yaw + p.articulationRad
      const [pinM, noseM] = isCassetteTractorId(id) ? [KINGPIN_X_M, TERMINAL_TRACTOR.noseM] : [TRUCK.couplingX, TRUCK.frontX - TRUCK.couplingX]
      const nose = p.x + Math.cos(p.yaw) * pinM + Math.cos(yaw) * noseM
      const noseZ = p.z - Math.sin(p.yaw) * pinM - Math.sin(yaw) * noseM
      lights.put(nose, noseZ, yaw)
    }
    for (const id of model.stackerIds) {
      if (model.rail?.gantries) {
        const g = model.gantryPose(id, t)
        put(g.box.x, 12, g.box.z)
        continue
      }
      const p = model.stackerPose(id, t)
      for (const yaw of [p.yaw, p.yaw + Math.PI]) lights.put(p.x + Math.cos(yaw) * STACKER_BUMPER_M, p.z - Math.sin(yaw) * STACKER_BUMPER_M, yaw)
    }
    const { rail } = model
    for (const id of rail ? model.trainIds : []) {
      const offset = model.trainOffset(id, t)
      if (rail && offset !== null) {
        const at = model.onTrack(rail.trainX0 + rail.trainM + offset + 2 * LOCO.flat.halfM, model.trainTrackZ(id))
        lights.put(at.x, at.z, at.yaw)
      }
    }
    lights.end()
    this.equipCount = n
    this.equipGlow.geometry.setDrawRange(0, n)
    this.equipGlow.geometry.attributes.position.needsUpdate = true
  }

  state(): AtmosphereState {
    const l = this.lighting ?? lightingDay
    return {
      mode: l.mode,
      daylight: l.daylight,
      shadows: this.sun.castShadow,
      masts: this.mastGlow.visible ? Math.min(this.mastCount, this.mastGlowLimit) : 0,
      equipmentLights: this.equipGlow.visible ? this.equipCount : 0,
      environment: this.scene.environment !== null,
      environmentBuilds: this.environmentBuilds,
    }
  }

  dispose(): void {
    this.scene.environment = null
    for (const t of this.envCache?.values() ?? []) t.dispose()
    this.envCache?.clear()
    this.pmrem?.dispose()
    this.pmrem = null
    for (const d of this.disposables) d.dispose()
    this.disposables = []
  }
}

/** Where the sun stands for a lighting state, seen from the origin (never below 30 m, so it always shines down). */
export function sunPosition(l: Lighting): { x: number; y: number; z: number } {
  // half as high as in midsummer: the sides of the boxes catch the sun and every stack throws a shadow
  return { x: l.sun.x, y: 30 + 0.5 * Math.max(0, l.sun.y), z: l.sun.z }
}

const lightingDay: Lighting ={ mode: 'day', daylight: 1, sun: { x: 0, y: 300, z: 180 }, shadows: true, floodGlow: 0 }
