# 1. ROB as a display-only floor

Status: accepted (Terminal Twin, spec #443, ticket #446, ENGINE_VERSION 0.72.0)

## Context

Arriving vessels carry boxes for later ports (ROB, remain on board). Until 0.71.0 Terminal Twin set whole bays aside for
them (`rob-bays`): a real ship instead carries ROB in every bay, under this port's discharge, and loads on top of it.
The engine's cranes, yard, KPIs and invariants are built around containers that this terminal handles.

## Decision

- ROB boxes stay display-only `RobBox` slot data (`VesselState.robBoxes`), never containers. They are not moved,
  counted in KPIs or seen by cranes.
- Under the default `layered` arrival stow they lie in the hold of every bay and raise each stack's floor
  (`robStackFloors`): discharge and every load booking start above them, in the TT-R07 state the ROB leaves.
- No deck ROB over a hold the call works: deck ROB only where the hold is full of ROB, so its hatch stays closed.
  Invariants `rob.floor` and `rob.no-deck-over-opened-hatch` hold it.
- A share of the stacks equal to the call's 20 ft share holds twin-20 ROB cells only, so 20 ft discharge and load
  find open stacks; without it small calls ran out of 40 ft cells. This is the one composition rule beyond 0.71.0's
  besides the farthest port lowest, kept by the owner at the #443 review.
- Restows (moving ROB to reach cargo below it) are out of scope.
- `rob-bays` stays selectable (`vesselPlanning.arrivalStow`, `--arrival-stow`) and plans exactly as 0.71.0. No preset
  uses it: the peak day's ROB bays were dropped so it runs layered.

## Consequences

- Every bay is workable, so more cranes can work a call; berth times fall against `rob-bays`.
- A small call arrives with holds full of ROB and works on deck only.
- A plan that needs a restow cannot be expressed; the cap on ROB per bay (the call's share plus 10 %) avoids needing one.
