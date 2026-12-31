# Cassette handling and rail journeys

[Start here](../README.md) · [Numbered sources](../sources/Index.md) · 31 December 2026

## What physically moves

A **cassette** is a detachable steel platform supporting the container. A **translifter** is the low self-loading hydraulic trailer pulled by a terminal tractor. The tractor reverses the lowered trailer beneath a parked cassette, raises it, moves it, lowers it onto supports and withdraws. The cassette can now wait while the tractor takes another job. The container does not need a crane lift for each attach or detach. [8 to 10]

| Heavy-duty procurement dimension [10,25] | Value |
|---|---:|
| Overall length × width × height | 12.350 × 2.800 × 1.600 m |
| Corner support level | 1.300 m |
| Maximum tare | 4,500 kg |
| Maximum payload | 62,000 kg |
| Platform stacking design | Five high. Do not interpret as five loaded container tiers |

The original TTS case describes two 20s or one 40/45, and some double-stacked cassette loads [8]. Do not apply every old capability to every new frame. Start with a single 40 or two compatible end-to-end 20s, single layer. Two 31 t boxes reach the stated payload limit before adding platform tare for transport checks. A cassette carrying two boxes need not be lifted by a gantry as one load. UK wagon loads remain single-stack.

## Sea import to inland train

1. Assign a train service, compatible wagon position, terminal, deadline and planned retrieval time. A box may enter the yard before a train has been chosen.
2. Reserve a free platform and stand under the landside ASC. Position an empty cassette if required. Dig and place the box. Release the ASC immediately after a confirmed set-down.
3. Select a tractor/translifter when the cassette is ready. Reserve space at the receiving apron. Pick up and deliver the loaded frame, then detach and leave.
4. At east, the RMG picks the box from the parked frame, rotates and lands on the allocated wagon. At west, create a reach-stacker job from the selected compatible interface. Release the platform only when its last box is removed.
5. Return the empty frame to inventory, pair with an inbound box or reposition to a requesting block. The last mile to the wagon can happen well after the tractor has left.

## Inland train to export vessel

Receive and place the train, check consist and wagon locks, allocate work zones. Discharge wagon to empty cassette at east, or to the west interface. Dispatch the internal transport to the chosen landside module. The landside ASC lifts from the cassette to the export stack. Reuse or reposition the frame. The normal waterside ASC, SHC and STS load chain follows. Model inter-port or rail-to-road traffic with an explicit onward destination instead of creating an unnecessary ship leg.

## Resource and dispatch rules (Sim)

- A box has one physical parent at any instant. While moving it can be on cassette C17, which is coupled to translifter TL03. It cannot simultaneously be in the source bay and the destination wagon.
- Track empty platforms, free stands and tractors separately. A free tractor cannot solve a shortage of platforms. A full receiving apron blocks dispatch. Preserve some return capacity or provide an overflow plan.
- Let a platform be partly loaded. Reserve both 20 ft positions independently. Bound the time spent waiting for a second compatible box so a train cutoff can override pairing.
- Split railway arrival, track occupation, preparation, unloading, loading, checks, departure readiness and actual departure. Include conflicting approach routes and late arrival. Count the locomotive and clearances in usable train length.
- Score receiving jobs by deadline slack, stand starvation, deadhead distance and opportunity for a return load. Move choice belongs in the TOS policy layer. Safety and conservation belong in the engine.
- Keep a train's booked capacity, wagon length, payload, axle constraints and slot compatibility distinct. Do not silently move an unready box to a passing train. Record it as rolled and release reservations.

## Scope

The historic east interface is documented [8]. The equivalent west transfer remains unresolved. Test a supported parked platform and a ground-buffer variant separately, recording any additional handling equipment needed. See [rail layout](Rail.md).
