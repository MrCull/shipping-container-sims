/**
 * What a terminal's scenery is made of (`<id>/scenery.ts`, loaded on demand by `looks.ts`). Types only; the data half of a
 * terminal is `types.ts`.
 */
import type * as THREE from 'three'
import type { GroundSite, GroundStore } from '../modules/groundStore'
import type { InfraAssetName } from '../modules/infrastructureAssets'

/** What a scenery builder gets to add its procedural parts with (scene axes: quay along +x, water towards -z). */
export interface SceneryContext {
  group: THREE.Group
  /** Quay length (m) of the scenario. */
  quayLengthM: number
  /** Where the trucks' exit road crosses to the public road (x, m; #601): nothing may stand there. Null without one. */
  wayOut: { x0: number; x1: number } | null
  /** With a rail terminal under gantries (#602): how far out along its first track the tracks are drawn (x on the engine's map). The scenery draws the line from there. Null without one. */
  railEndX: number | null
  /** Flat-shaded, disposed with the backdrop. */
  flat(color: string): THREE.Material
  /** 1 by day, 0 at night: the sky's own uniform, for materials that light up after dark. */
  daylight: { value: number }
  /** The scene's moving water (shared, disposed by the scene); wear it on a horizontal plane. */
  water: THREE.Material
  /** Adds a named mesh at a position; its geometry is disposed with the backdrop. */
  add(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh
  /** Registers something to dispose with the backdrop. */
  track(thing: { dispose(): void }): void
}

/** The distant scenery of one terminal (or the generic coastline). */
export interface TerminalScenery {
  /** Reported by `__tt.atmosphere().scene.backdrop.kind`. */
  kind: string
  /** Named parts the builder adds (dev API / tests). */
  parts: string[]
  /** Parts a phase 2 GLB replaces once loaded: part name to asset. Parts not listed stay procedural. */
  modelParts: Partial<Record<string, InfraAssetName>>
  /**
   * Ticket #172: world x (m) a model part is cut at once its GLB loads: the part keeps the side x >= this value. For a part
   * whose baked geometry runs past where it should stop (over water), so the GLB matches its stand-in. Parts not listed are not cut.
   */
  modelClipX?: Partial<Record<string, number>>
  /** The scenery brings its own land: the plain plane behind the terminal is not drawn. */
  ownLand?: boolean
  /** How far the terminal's apron runs north of the quay (m, along -x); absent = 600. */
  apronNorthM?: number
  /** Fog far distance (m): far enough that the farthest scenery is hazy, not erased. */
  fogFarM: number
  /** Multiplies the water's own red, green and blue; absent = clear blue sea. */
  waterTint?: readonly [number, number, number]
  /** The quay faces the midday sun, which then stands over the water; absent = it stands behind the terminal. */
  sunOverWater?: boolean
  /**
   * Where the opening camera stands relative to the overview target (scene metres, +z landward). A low, seaward-facing
   * pose shows the scenery on the horizon; absent = the generic three-quarter pose from above.
   */
  defaultCameraOffset?: { x: number; y: number; z: number }
  /** Boxes and trailers standing on the terminal's spare ground; null where the scenario's layout leaves no room. */
  groundStore?(site: GroundSite): GroundStore | null
  build(ctx: SceneryContext): void
}
