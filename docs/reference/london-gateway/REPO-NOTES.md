# London Gateway pack: notes for this repo

The rest of this folder, except [MEASUREMENTS.md](MEASUREMENTS.md), is the research pack the owner supplied on 31 December 2026, unchanged. Start with its [README.md](README.md).
This file holds what differs in this repo, so read it before the pack's `simulation/` files. Ticket: #602.

**How far to trust it.** An AI wrote the pack from public sources. It tags its figures: **Published**, **Legacy**, **Derived**, **Sim**
(a proposed setting). Only **Published** ones may become `[V]` in a layout. The operator's table (source 1) was read again on
31 December 2026 and agrees: 1,690 m quay, 4 berths, 16 STS, 78 ASCs, 60 straddle carriers, 4 reach stackers, 5 rail gantries,
8 tracks of 775 m, 22 services a day, 12 truck lanes, over 3,000 reefer points, 3.4 million TEU, 45 minutes average truck turn.
The other links were not opened again.

## What the pack has wrong

Measured on a satellite picture of 6 August 2025, or read at the source: [MEASUREMENTS.md](MEASUREMENTS.md).

| The pack says | Found |
|---|---|
| One bank of blocks, 42 m apart (`terminal/Layout.md`) | Two groups, 9 west and 30 east, 180 m apart; 35.55 m from block to block on average |
| 8 rows, 48 bays everywhere | 10 rows; about 30 to 49 bays, the truck ends step |
| Six truck places, "confirm for Berth 4" | Six on old and new blocks |
| West rail transfer "unresolved" | Boxes stand on the ground beside the reach stackers. How they get there is still unknown |
| 22, 20 and about 45 trains do not reconcile | Different dates: 45 a week is 2018, 20 a day is August 2025, 22 a day is the table today |
| 98 yard cranes with berth 5 | The supplier's order makes 96 |

## What has moved since the pack was written

The pack was checked against engine 0.92.0 at commit 4c8485d. #598 then split terminals into data and looks:

| The pack says | Now |
|---|---|
| `TerminalProfile`, registered in `terminals/index.ts` | A `CatalogueTerminal` in `terminals/london-gateway/index.ts`, listed in `terminals/catalogue.ts`. It exists, with no scenarios, and shows as "Coming soon" |
| Presets in `scenario/presets.ts` | `layout.<version>.ts` and `days.ts` in the terminal's folder; `composeDay` puts them together |
| Scenery in the profile | `scenery.ts`, loaded through `terminals/looks.ts` |

The steps are in `src/sims/terminal-twin/docs/scenarios-and-persistence.md`, "Add a terminal or a version".

## Checked against the code (updated with #602's first step)

| Need | Today | So |
|---|---|---|
| 1,690 m, 16 STS, 39 blocks, 60 SHCs | Limits are 3,000 m, 24, 40 and 120 (`scenario/limits.ts`) | Fits. It is above the stress warnings (12 STS, 24 blocks, 40 SHCs), so measure the frame rate |
| 49 blocks with berth 5 | 40 at most | Raise the limit before berth 5 |
| Trucks served at the block end | The default when `landside.handover` is absent | Works. Leave out the layout's `truckArea` |
| 6 truck bays a block | Six with ten rows (`yard.rows: 10`) | Done: #602 |
| Gate in the west (high X) | `gate.end: 'high-x'` | Done: #602 |
| Blocks of different length, in two groups | `BlockConfig` takes any `x` and `bays`; `TerminalLayout.blockBays` and `yardPlacement.at` too | Done: #602 |
| Trains, rail gantries, trains side by side, cassettes | `rail.gantries`, `rail.carriers` cassettes (`docs/adr/0002-cassettes-are-trucks-that-cannot-drive.md`) | Done: #602 |
| Two rail areas | One rail area | The west one is left out: engine work |
| 22 trains a day | 11 that come and go, 36 boxes in and 36 out on 30 wagons [A] | The operator does not say whether arrivals and departures both count |
| Tractors' road y 578 to 600, tracks from y 618 | The same, all 12 m further inland | The truck road behind the west blocks is drawn wider than the real one |
| 10 rows a block | `yard.rows`, 8 to 10 | Done: #602 |

## Conflicts to keep in mind

- **Left and right.** The pack counts X from the west (berth 4). The scene looks inland with +X to the left, so world X = 1,690 less the pack's X.
- **Yard capacity.** 74,880 TEU is a sum over the trial's own numbers. The measured plan gives at most 76,050. Neither is published.
- **Machine counts that must not be added up:** 21 electric carriers are part of the 60; the 200 cassettes and 18 translifters come from a supplier.

## What is not known

How trucks and cassettes share the six places, how boxes reach the western rail area, the share of boxes that change ship, ship calls
a week, boxes per call and per train, and crane moves per hour. #602 keeps the list.

No photos are included: the pack holds only links and its own drawing (`scene/Orientation.svg`).
