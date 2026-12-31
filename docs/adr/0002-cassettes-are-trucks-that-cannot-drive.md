# 2. Rail gantries, and cassettes as trucks that cannot drive

Status: accepted (Terminal Twin, ticket #602, ENGINE_VERSION 0.97.0)

## Context

London Gateway's east rail terminal has six working tracks under five gantries on one runway. Tractors set boxes down beside the tracks
and at the blocks on cassettes, steel platforms they drive under and lift, and go on to other work. Until 0.96.0 the engine knew one
track, reach stackers, and tractors that stay with their trailer (`rail.carriers` tractors, #600). The tracks stand at 7.8 degrees to the
quay, and every road, zone and motion of the engine runs along X or Z.

## Decision

- **A cassette is a `TruckState`** (`CS1` up) with `tractor` set, as the tractors of #600, plus `tractor.cassette`: who tows it. Truck
  places, yard crane jobs, custody of the box, reservations and drawing stay those of a truck. It cannot drive: before each way it asks for one of
  the `state.rail.tractors` (`TL1` up), which drives to it, lifts it and leaves it at the other end (`engine/subsystems/cassettes.ts`).
- **The place first, then the tractor.** A cassette asks for a tractor only once a truck place is kept for it. The other way round, tractors
  waited under cassettes for places held by cassettes that needed those same tractors, and everything stood still.
- **Gantries are `StackerState`s** (`RG1` up) with a trolley and a turning spreader. Each has a section of the tracks and the row of stands;
  a border between two is in the middle of a wagon gap, and one at a time works near it. So they keep their order without a planner.
- **Trains use every track** under gantries. The tracks meet in one line outside, and a train has that throat to itself on its way in or out.
- **The angle is only drawn.** The engine keeps a flat map in which the tracks run along X. `yardPoint` and `trackPoint`
  (`engine/cassetteYard.ts`) say where a place on it really lies, with the ways in and out bending from the one direction to the other.
- **One rail area.** The west terminal, two tracks with reach stackers, is left out and named on the start screen.

## Consequences

- A truck is served while a loaded cassette waits for its gantry, and a box is counted once, with no new custody kind.
- Lengths on the bends differ by under 2 % between the flat map and what is drawn.
- The tractors' links between the two lanes cross the gantries' waterside rail, and nothing keeps a tractor there clear of a moving leg.
- A second rail area needs `LandsideGraph.track` and `RailLayout` to become lists.
