# London Gateway: two full days and the cost of drawing it (ENGINE_VERSION 0.94.0)

**Question.** Does London Gateway (#602) run its two days to the end without a broken rule, how long do the ships take, and how much heavier is its 3D view than TTI's?

**Answer (without trains; with them: [the last section](#with-trains-engine_version-0980)).** Both days end with 0 broken rules. The normal day takes 23.5 hours for 4,500 boxes, the peak day 36.1 hours for 8,800. The view draws about 1.4 times the triangles and 1.7 times the draw calls of TTI's peak day.

One run each, `pnpm run tt:run --preset "London Gateway, normal day"` and `"London Gateway, peak day"`, each scenario's own seed, invariants on. No paired seeds: there is no other version to compare with yet.

## The two days

| | Normal day | Peak day |
|---|---|---|
| Ships | 4 | 5 |
| Quay crane moves | 4,500 | 8,800 |
| Last ship done | 23.5 h | 36.1 h |
| Broken rules | 0 (235,825 checks) | 0 (489,608 checks) |
| Trucks in, out | 1,866, 1,850 | 4,004, 3,991 |
| Truck visit, arrival to gate out, mean | 1,096 s | 1,117 s |
| Longest queue at the gate | 4 | 7 |
| Yard crane busy | 18 % | 24 % |

A truck visit is about 18 minutes. The drive takes four of them, because the gate stands about 800 m past the end of the quay. No published figure of the real terminal's truck visits was found to hold this against.

## Four quay cranes a ship, not five

The satellite picture shows 16 cranes shared out 5, 3, 4 and 4 over four ships. With five on the largest ship one of them stood waiting for its neighbours for 14.6 hours: its work lay within the minimum distance of the next crane's. The split of a ship over its cranes (`as-today`) does not see that.

| Largest ship of the normal day, alone at the quay | Done after |
|---|---|
| 5 cranes, `as-today` | 26.8 h |
| 5 cranes, `hatch-clear` | 26.8 h |
| 4 cranes, `as-today` | 22.7 h |

So a ship gets at most four here (`terminals/london-gateway/days.ts`). In the full day the largest ship was done after 23.1 h instead of 30.2 h, the second one after 19.2 h instead of 16.2 h: there one crane of four waited 8.2 hours for the same reason. A split that weighs the distance between cranes would help every terminal and is work of its own.

## Predicted times

| Finish of the ship, predicted / actual | V001 | V002 | V003 | V004 | V005 |
|---|---|---|---|---|---|
| Normal day | 21:04 / 23:08 | 13:52 / 19:12 | 10:11 / 11:20 | 9:57 / 11:01 | |
| Peak day | 24:14 / 27:51 | 21:38 / 25:56 | 15:08 / 25:07 | 9:44 / 13:43 | 26:26 / 35:40 |

The ships finish later than predicted: by a tenth to a fifth where no crane waits long, by more where one does (V002 on the normal day, V003 and V005 on the peak day) or many ships share the yard. The layout has no measured pace of its own (`planPace`), so the plan counts nominal crane cycles. TTI's pace is measured on TTI and was not copied. It changes predicted times only.

## The 3D view

Two hours into the peak day, High quality, 1280 x 720, one settled frame per view preset. Draw calls / triangles:

| View | London Gateway (29,422 boxes) | TTI, peak day (15,929 boxes) | TTI 2028, peak day (19,918 boxes) |
|---|---|---|---|
| Quay | 688 / 1.69 M | 415 / 1.20 M | 473 / 1.15 M |
| Yard | 735 / 1.72 M | 447 / 1.26 M | 531 / 1.29 M |
| Gate | 766 / 1.77 M | 338 / 1.06 M | 457 / 1.20 M |
| Overview | 767 / 1.78 M | 438 / 1.23 M | 477 / 1.21 M |

These are counts, not frame rates: this was measured on a machine without a graphics card. `pnpm run tt:frame-bench` on one with a card gives the frame rate; Auto quality lowers the detail where it is too low. The start screen warns that the run may be slow (`setup.check.heavy`).

### With the real buildings round the port

At the start of the peak day, same settings, the scenery before and after the real logistics park, tanks, power station and shoreline went in. Draw calls / triangles:

| View | Invented sheds | Real surroundings |
|---|---|---|
| Quay | 618 / 1.00 M | 620 / 1.03 M |
| Yard | 646 / 1.03 M | 646 / 1.05 M |
| Gate | 652 / 1.06 M | 654 / 1.09 M |
| Overview | 652 / 1.05 M | 654 / 1.09 M |

### With Canvey Island and the coast

Same way of measuring, on engine 0.98.0 with the trains in: the town down the coast adds 1 draw call and about 19,000 triangles to each of the four views, 1.5% (Quay 1.18 M to 1.20 M, Overview 1.27 M to 1.28 M). Looking straight down the coast adds both of its meshes, about 37,000.

## The acceptance tests of the reference pack

`docs/reference/london-gateway/simulation/Tests.md`, by number:

| Test | State |
|---|---|
| 1 Road import | The yard crane serves the truck directly, no shuttle carrier at the land side (`tests/london-gateway.test.ts`); rehandles by the engine's own tests |
| 2 Dual visit | Not modelled: a truck visits one block |
| 3 Twin discharge | As at TTI, engine tests |
| 4 Landside contention | A place at a block has one holder, truck or cassette, and both are served at one block at once (`tests/rail-cassettes.test.ts`). Left out: the safety interlock and a fault of it |
| 5 Detachable buffer | The tractor leaves a loaded cassette for a busy gantry and moves another one meanwhile (same test) |
| 6 Rail geography | Two gantries never pass each other (`rail.gantry-order`); two trains stand and are worked on two tracks at once (same test). Left out: the west terminal, and a track that is blocked by a fault |
| 8 Resource exhaustion | A tractor sets off to a block only once a place there is kept (`docs/adr/0002-cassettes-are-trucks-that-cannot-drive.md`); `rail.cassette-towed` fails on a forgotten cassette |
| 9 Missed train | A box that is not at the track in time goes to the next train and keeps its place; wagon rules checked all the time (`rail.wagon-load`, `tests/trains.test.ts`) |
| 7 Inspection | Not modelled |
| 10 Regression | TTI's golden runs unchanged; full days above |
| 11 Geography | `tests/london-gateway.test.ts`: jetty on the right, low Kent bank opposite |
| 12 Phases | Berth 5 is bare ground and has no capacity; no switch |
| 13 Asset replacement | No TTI name or scenery left (test); scenery has one level of detail |
| 14 Charging | Not modelled |
| 15 Tide | Not modelled; one water level |

## The row nearest the stacks first

Shuttles here use the pad choice `balanced-stack-first`: the block `balanced` picks, and in it the row of pads nearest the stacks before the row nearest the quay ([horizontal.md](../subsystems/horizontal.md)). It is an assumption. The satellite picture of 6 August 2025 has about 31 boxes on the row nearest the stacks and 34 on the other (counted by eye), and does not show who set them down. No published rule was found.

First 4 hours of the normal day, own seed, where the shuttles set boxes down:

| Pad choice | Row nearest the stacks | Row nearest the quay |
|---|---|---|
| `balanced` | 61 | 529 |
| `balanced-stack-first` | 553 | 37 |

Peak day, 1 h warm-up and 4 h measured, seeds 1 to 8, differences paired by seed with 95 % confidence intervals (`experiments/london-pad-rows.json`). No broken rules in any run. The window is mostly discharge.

| KPI | `balanced` | `balanced-stack-first` | Difference |
|---|---|---|---|
| Gross moves per hour, all cranes | 416.5 | 424.2 | +7.6 [-0.4, 15.7] |
| Net moves per hour (waits left out) | 519.6 | 519.4 | -0.2 [-2.4, 2.0] |
| SHC busy | 38.8 % | 40.2 % | +1.4 [0.4, 2.3] points |
| Yard crane busy | 33.2 % | 33.2 % | 0.0 [-0.8, 0.8] points |
| Truck turnaround | 1,142 s | 1,132 s | -10 [-27, 7] s |

No measurable change of pace. The shuttles are busy about 1.4 points more; the drive to the rear row is 18 m longer.

Both full days, one run each, own seed, against the figures at the top of this report:

| Last ship done | `balanced` | `balanced-stack-first` | Broken rules |
|---|---|---|---|
| Normal day | 23.5 h | 22.9 h | 0 |
| Peak day | 36.1 h | 35.1 h | 0 |

## With trains (ENGINE_VERSION 0.98.0)

The two days again, one run each with the scenario's own seed, eleven trains a day under five gantries (`terminals/london-gateway/railTerminal.ts`). Rules checked in sweeps (every 20,000 events); the fixture `train-with-cassettes` runs with every rule after every event.

| | Normal day | Normal day, no trains | Peak day |
|---|---|---|---|
| Last ship gone | 23.5 h | 23.0 h | 35.3 h |
| Broken rules | 0 | 0 | 0 |
| Trains gone, or loaded and ready | 10 | | 15 |
| From a train's arrival to its last lift | 1.4 to 1.8 h | | 1.4 to 1.8 h |
| Boxes that missed their train and took the next | 1 | | 5 |
| Truck visit, mean | 1,120 s | 1,102 s | 1,148 s |

One pair of runs does not show whether trains hold up the ships: on the version before the truck fixes of #624 the same pair ended at 23.2 h both. A train has 4.5 hours and needs under two, so the gantries stand still most of the time.

**Cost of the run.** The normal day, with and without trains at the same time on one machine: 225 s against 187 s, a fifth more; setting up 8.6 s against 8.3 s. One pair of runs, measured before #624 came in.

**Cost of the picture.** Two hours into the peak day with one train on its track, High quality, 1280 x 720. Draw calls / triangles:

| View | With trains | Without |
|---|---|---|
| Quay | 753 / 1.97 M | 680 / 1.72 M |
| Yard | 812 / 2.02 M | 712 / 1.75 M |
| Gate | 846 / 2.08 M | 733 / 1.79 M |
| Overview | 845 / 2.09 M | 732 / 1.80 M |
| Trains | 499 / 1.53 M | |

Counts, not frame rates, as above. Nobody has yet measured the frame rate with trains on a machine with a graphics card.

## Gantries that keep clear of the tractors, and a faster run (ENGINE_VERSION 0.99.0)

A gantry now has the links of the tractors' road to itself while its legs are in them (#626). The normal day, one run each with the scenario's own seed, both at the same time on one machine, rules checked in sweeps:

| | Before (0.98.0) | After |
|---|---|---|
| Last ship gone | 23.5 h | 23.3 h |
| Trains gone, or loaded and ready | 10 | 10 |
| From a train's arrival to its last lift, mean | 1.56 h | 1.55 h |
| Boxes that missed their train | 1 | 0 |
| Broken rules | 0 | 0 |
| Time to work the day out | 218 s | 165 s |

One pair of runs: it shows that the gantries do not fall behind, not that they got faster. The first 5 hours, with a train at work, also ran with every rule after every event: none broken, while the same rule breaks within two minutes of the first train's work in `train-with-cassettes` on the old engine.

Through the worker's host, as in the browser (`pnpm run tt:cpu "London Gateway, peak day" --host --from 7200 --for 1800`): x186, was x100, measured before the gantries' rule went in. What changed: [run-speed.md](../optimising/run-speed.md), last row of "What has been done".
