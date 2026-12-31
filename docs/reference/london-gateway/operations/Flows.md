# Container journeys

[Start here](../README.md) · [Numbered sources](../sources/Index.md) · 31 December 2026

Build the **three distinct exchanges** first. They determine where each vehicle drives, where a box can wait, and what blocks the next move.

| Exchange | Who does the lift? | What can wait there? |
|---|---|---|
| Vessel to yard | Ship-to-shore crane (STS), self-lifting shuttle carrier (SHC), waterside automated stacking crane (ASC) | Grounded boxes at the crane backreach and waterside transfer positions |
| Ordinary road to yard | Landside ASC directly over a reversed external trailer | The truck occupies a bay until released. A separate call-forward area can hold it beforehand |
| Rail or inspection to yard | Landside ASC, detachable cassette moved by tractor and translifter, then rail gantry or other destination handler | The cassette stays under the crane or at the destination after the tractor departs |

The east rail terminal uses rail-mounted gantries (RMGs). The first two western tracks opened with reach stackers. The western transfer surface is less well documented. Keep it configurable. None of these flows requires a normal HGV to go through a waterside shuttle lane. [1 to 5,8 to 11]

```mermaid
flowchart TD
  V[Vessel bay] <--> Q[STS backreach ground lanes]
  Q <-->|Shuttle carrier| W[Waterside pads]
  W <-->|Waterside ASC| Y[Automated stack]
  Y <-->|Landside ASC| B[Road bay]
  B <--> G[Call-forward and gate]
  Y <-->|Landside ASC| C[Parked cassette]
  C <-->|Tractor and translifter| E[East rail cassette apron]
  E <-->|RMG| T[East wagons]
  C <-->|Internal transfer| I[Inspection facility]
  Y <-->|Transfer method to verify| A[West rail apron]
  A <-->|Reach stacker| R[West wagons]
```

## Read by journey

- Import to lorry or export from road · [Quay](Quay.md) and [Road and yard](Road-and-yard.md).
- Import to train or export from rail · [Quay](Quay.md), [Rail](Rail.md) and [Cassettes](Cassettes.md).
- Inspection, weighing, empty return or OOG · [Special cargo](Special-cargo.md).
- Transshipment · [Quay](Quay.md). Only create a landside job if a documented exception requires one.
