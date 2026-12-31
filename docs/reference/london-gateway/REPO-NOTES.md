# London Gateway pack: notes for this repo

The rest of this folder is the research pack the owner supplied on 31 December 2026, unchanged. Start with its [README.md](README.md).
This file holds what differs in this repo, so read it before the pack's `simulation/` files. Ticket: #602.

**How far to trust it.** An AI wrote the pack from public sources. It tags its figures: **Published**, **Legacy**, **Derived**, **Sim**
(a proposed setting). Only **Published** ones may become `[V]` in a layout. The operator's table (source 1) was read again on
31 December 2026 and agrees: 1,690 m quay, 4 berths, 16 STS, 78 ASCs, 60 straddle carriers, 4 reach stackers, 5 rail gantries,
8 tracks of 775 m, 22 services a day, 12 truck lanes, over 3,000 reefer points, 3.4 million TEU, 45 minutes average truck turn.
The other links were not opened again.

## What has moved since the pack was written

The pack was checked against engine 0.92.0 at commit 4c8485d. #598 then split terminals into data and looks:

| The pack says | Now |
|---|---|
| `TerminalProfile`, registered in `terminals/index.ts` | A `CatalogueTerminal` in `terminals/london-gateway/index.ts`, listed in `terminals/catalogue.ts`. It exists, with no scenarios, and shows as "Coming soon" |
| Presets in `scenario/presets.ts` | `layout.<version>.ts` and `days.ts` in the terminal's folder; `composeDay` puts them together |
| Scenery in the profile | `scenery.ts`, loaded through `terminals/looks.ts` |

The steps are in `src/sims/terminal-twin/docs/scenarios-and-persistence.md`, "Add a terminal or a version".

## Checked against the code (engine 0.94.0)

| Need | Today | So |
|---|---|---|
| 1,690 m, 16 STS, 39 blocks, 60 SHCs | Limits are 3,000 m, 24, 40 and 120 (`scenario/limits.ts`) | Fits. It is above the stress warnings (12 STS, 24 blocks, 40 SHCs), so measure the frame rate |
| 49 blocks with berth 5 | 40 at most | Raise the limit before berth 5 |
| Trucks served at the block end | The default when `landside.handover` is absent | Works. Leave out the layout's `truckArea` |
| 6 truck bays a block | 5 at most: they must fit the 25.4 m crane span at 4.5 m pitch | Start with 5 and say so on screen |
| Trains | `railProblems` refuses trains without `landside.handover` | Engine work: #600 |
| Rail gantries, trains side by side, two rail areas | Reach stackers only, trains on the first track only, 4 tracks at most, one rail area | Engine work: #602 |
| Cassettes | None | Engine work: #602 |
| 8 rows a block | Fixed at 8 (`BLOCK_ROWS`) | The real row count is unknown, so 8 is an assumption |

## Conflicts to keep in mind

- **Block pitch.** The pack's trial has 42 m between blocks, only because 39 blocks then fill 1,690 m. It is not a measurement.
- **Left and right.** The pack counts X from the west (berth 4). The scene looks inland with +X to the left, so world X = 1,690 less the pack's X.
- **Yard capacity.** 74,880 TEU is a sum over the trial's own numbers, not a published figure.
- **Trains a day.** 22, 20 and "about 45 a week" are all published and do not agree. Take the timetable as an input and mark it assumed.
- **Machine counts that must not be added up:** 21 electric carriers are part of the 60; the 200 cassettes and 18 translifters come from a supplier.

## What is not known

The pack lists these at the end of `sources/Index.md` and in `sources/Review.md`. The ones that shape the layout: block length and rows,
handover pads per block, how the truck bays are shared with cassettes, how boxes reach the reach stackers at the western rail terminal,
and today's roads. An aerial photo to scale would settle most of them.

No photos are included: the pack holds only links and its own drawing (`scene/Orientation.svg`).
