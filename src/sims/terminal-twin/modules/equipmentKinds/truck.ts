/** Landside truck: bounds, inspector view, dev-API state and its scene renderer (the landside scene: roads, gate, stalls and the trucks). */
import { isCassetteId, isCassetteTractorId, type CassetteTractorState, type RailTractorState, type TruckState } from '../../engine'
import { CassetteFleet } from '../cassetteFleet'
import type { EntityView } from '../entityInspector'
import { TRUCK } from '../equipmentDims'
import { LandsideScene } from '../landsideRenderer'
import { ParkedVehicles } from '../parkedVehicles'
import { loadTruckModels } from '../truckAssets'
import type { EquipmentKindDef, KindFrame, KindRenderer, KindRendererHost } from './types'

class TruckRenderer implements KindRenderer {
  private landside: LandsideScene
  private readonly cassettes: CassetteFleet

  constructor(private host: KindRendererHost) {
    this.landside = new LandsideScene(host.model)
    this.cassettes = new CassetteFleet(host.model)
    host.scene.add(this.landside.group, this.cassettes.group)
    if (host.model.config.landside) {
      const parks: ParkedVehicles[] = []
      loadTruckModels().then(
        (models) => {
          if (host.isDisposed()) return
          this.landside.setTruckModels(models)
          // the parked lorries and trailers of the scenery wear them too
          host.scene.traverse((o) => void (o instanceof ParkedVehicles && parks.push(o)))
          for (const park of parks) park.useTruckModels?.(models)
        },
        (err: unknown) => console.warn('Terminal Twin: truck GLBs failed to load; keeping procedural trucks', err),
      )
    }
  }

  update(frame: KindFrame): void {
    this.landside.update(frame.t, frame.cameraPosition, frame)
    this.cassettes.update(frame.t, frame.cameraPosition, frame.lodScale)
    if (!frame.live) return
    const { model } = this.host
    for (const id of model.truckIds) {
      const p = model.truckPose(id, frame.t)
      if (!p.visible || isCassetteId(id)) continue
      const reversing = model.isReversing(id, frame.t)
      frame.sounds.push({ id, machine: 'truck', x: p.x, y: 2, z: p.z, motion: model.isDriving(id, frame.t) ? 'driving' : 'idle' })
      if (reversing) frame.sounds.push({ id, machine: 'truck', x: p.x, y: 2, z: p.z, motion: 'reversing' })
    }
  }

  onInfrastructureLoaded(): void {
    this.landside.useGateModels()
  }

  rigState(): Record<string, unknown> {
    return this.landside.rigStates()
  }

  stats() {
    return { landside: this.landside.stats() }
  }

  dispose(): void {
    this.landside.dispose()
    this.cassettes.dispose()
  }
}

/** A tractor of the rail terminal (#600): it never came through the gate and has a bay of its own. */
function tractorView(truck: Readonly<TruckState>, tractor: RailTractorState): EntityView {
  return {
    kind: 'truck',
    id: truck.id,
    facts: [
      { label: 'inspector.fact.status', value: truck.status },
      { label: 'inspector.fact.trackBay', value: tractor.bayId },
      ...(tractor.cassette ? [{ label: 'inspector.fact.tractor' as const, value: tractor.cassette.tractorId, link: tractor.cassette.tractorId !== null }] : []),
      { label: 'inspector.fact.stall', value: truck.stallId },
      { label: 'inspector.fact.carrying', value: truck.carrying, link: truck.carrying !== null },
      { label: 'inspector.fact.trips', value: String(tractor.trips) },
    ],
    job: tractor.box ? [{ label: 'inspector.fact.container', value: tractor.box.containerId, link: true }] : null,
    custody: [],
  }
}

/** A tractor that moves cassettes (#602). */
function cassetteTractorView(tractor: Readonly<CassetteTractorState>): EntityView {
  return {
    kind: 'truck',
    id: tractor.id,
    facts: [
      { label: 'inspector.fact.status', value: tractor.status },
      { label: 'inspector.fact.cassette', value: tractor.cassetteId, link: tractor.cassetteId !== null },
      { label: 'inspector.fact.cassetteTrips', value: String(tractor.trips) },
    ],
    job: null,
    custody: [],
  }
}

function truckView(truck: Readonly<TruckState>): EntityView {
  if (truck.tractor) return tractorView(truck, truck.tractor)
  const open = truck.legs.filter((l) => !l.done)
  return {
    kind: 'truck',
    id: truck.id,
    facts: [
      { label: 'inspector.fact.status', value: truck.status },
      { label: 'inspector.fact.transaction', value: truck.transaction },
      { label: 'inspector.fact.stall', value: truck.stallId },
      { label: 'inspector.fact.carrying', value: truck.carrying, link: truck.carrying !== null },
    ],
    job:
      open.length > 0
        ? open.map((l) => ({ label: 'inspector.fact.container' as const, value: l.containerId, link: true }))
        : null,
    custody: [],
  }
}

export const truckKind: EquipmentKindDef<'truck'> = {
  kind: 'truck',
  sceneKey: 'trucks',
  rigKey: 'truckRigs',
  labelled: false,
  ids: (model) => model.truckIds,
  bounds(model, id, time) {
    const p = model.truckPose(id, time)
    if (!p.visible) return null
    if (isCassetteId(id)) return { x: p.x, y: 0.75, z: p.z, sx: 12.6, sy: 1.5, sz: 3, yaw: p.yaw }
    // the box on the chassis stands at the origin; the cab is ahead along the body's heading
    const cx = p.x + Math.cos(p.yaw) * ((TRUCK.rearX + TRUCK.frontX) / 2)
    const cz = p.z - Math.sin(p.yaw) * ((TRUCK.rearX + TRUCK.frontX) / 2)
    return { x: cx, y: TRUCK.height / 2, z: cz, sx: TRUCK.frontX - TRUCK.rearX + 0.6, sy: TRUCK.height, sz: TRUCK.width + 0.6, yaw: p.yaw }
  },
  sceneState: (model, id, t) => ({ status: model.statusAt('truck', id, t), ...model.truckPose(id, t) }),
  describe: (state) => (isCassetteTractorId((state as TruckState).id) ? cassetteTractorView(state as CassetteTractorState) : truckView(state as TruckState)),
  createRenderer: (host) => new TruckRenderer(host),
}
