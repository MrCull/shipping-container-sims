# Trains at the terminal (ENGINE_VERSION 0.92.0)

**Question.** A daily train to Madrid takes 28 boxes away and brings 28 (#564). It uses the yard cranes and the five shuttle carriers that also serve the trucks. Is it ready in time, and what does it cost the trucks and the ships?

**Answer.** All 22 trains were ready more than an hour before their deadline. Trucks wait no longer, and any loss of quay crane moves is within the noise.

How many boxes, wagons and machines TTI's trains have, and when they come, is not published. Those figures are assumed: `knowledge-base/dk_ops__rail_container_trains.md`.

## With and without trains

The same scenario with and without `rail`, differences paired by seed with 95 % confidence intervals. The gate was still that of engine 0.90.0: the later change to it is in [gate-handover-report.md](gate-handover-report.md), which has trains in all its runs. The invariants were off for speed; `tests/trains.test.ts` runs with them on.

**TTI Algeciras, normal day.** 28 hours, seeds 1 to 8.

| KPI | Without | With | Difference |
|---|---|---|---|
| Truck visit, arrival to gate out | 569 s | 567 s | -2 +/- 10 s |
| Trucks served | 642 | 630 | -12 +/- 23 |
| Longest queue at the gate, mean of the seeds | 6.0 | 6.5 | +0.5 +/- 0.8 |
| Quay crane moves | 3,787 | 3,758 | -30 +/- 41 |
| Boxes moved out of the way, all | 2,537 | 2,507 | -30 +/- 52 |

**TTI Algeciras, peak day,** two trains. 26 hours, seeds 1 to 7.

| KPI | Without | With | Difference |
|---|---|---|---|
| Truck visit, arrival to gate out | 655 s | 630 s | -25 +/- 17 s |
| Trucks served | 1,421 | 1,421 | 0 +/- 4 |
| Longest queue at the gate, mean of the seeds | 18.3 | 19.7 | +1.4 +/- 5.2 |
| Quay crane moves | 3,848 | 3,871 | +23 +/- 40 |

Why peak-day visits get shorter was not looked into.

**The trains**

| | Normal day | Peak day |
|---|---|---|
| Ready in time | 8 of 8 | 14 of 14 |
| Ready before the deadline | 71 to 77 min | 69 to 78 min |
| Lifting 28 off and 28 on | 2.05 to 2.16 h | 2.03 to 2.18 h |
| Boxes that missed their train, all runs together | 1 | 1 |
| Share of the boxes by land that went by train | 8 % | 6 % |

The two reach stackers set the pace: 56 lifts at 13 an hour each take 2.15 h.

## Measured again before the merge

The tables above were made before the yard moved to its real place (#563) and the quay cranes got their published pace (#571). With both, seeds 1 to 4 (normal day, 28 hours) and 1 to 3 (peak day, 26 hours), paired by seed:

| | Normal day without | With | Peak day without | With |
|---|---|---|---|---|
| Truck visit | 466 s | 461 s | 525 s | 526 s |
| Quay crane moves | 3,855 | 3,876 | 3,990 | 3,995 |
| Trains ready in time | | 4 of 4 | | 6 of 6 |
| Ready before the deadline | | 70 to 73 min | | 67 to 75 min |
| Boxes that missed their train | | 0 | | 0 |

Single seeds differ by more, up and down, so this says only that no large loss shows.

## Keeping a train's boxes together

Boxes moved out of the way for the booked boxes, in a run on the normal day:

| Yard strategy | Boxes moved | Seeds |
|---|---|---|
| `grouped` (default): a train's boxes stand together | 17 | 1 to 4 |
| `random` | 35 | 1 to 4 |

Half as many, not the third the plan for #564 aimed at. Before the boxes were booked by stack, `grouped` needed 47 (seeds 1 to 3).

## What the runs showed

- **A train must be booked by what it can load.** A flat wagon takes one 40 ft box. Booked by number alone, up to 21 boxes in a run stood in the yard when the list closed and had no place on the train.
- **Boxes still on a ship need a ship that is early.** Of a ship that comes 20 h before the list closes the boxes were ashore in time.

## Not covered

Late trains, trains on several tracks, and the double-stacked train in long runs: the small terminal with one or two of them a day was run for 26 hours with three seeds, and all 12 trains of those 9 runs were ready in time.
