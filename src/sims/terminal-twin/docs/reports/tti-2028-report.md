# TTI Algeciras 2028 beside today's terminal (ENGINE_VERSION 0.94.0)

**Question.** The planned terminal has 22 yard blocks instead of 16 and 10 quay cranes instead of 8, and its trucks drive to the block ends (#601). What does that change for the same ships and trucks?

Note (0.97.0, #614 and #615): trucks now queue clear of each other, see "Queue at the gate". Since 0.100.0 (#622) they also keep clear of each other past it, see the end. The tables below are from 0.94.0.

**Answer.** On the peak day the quay cranes make about 15 % more moves in 12 hours. On the normal day the ships do not need the extra cranes, and nothing changes that can be told from noise. A truck visit takes 1.5 to 2.5 minutes longer at the blocks than in today's truck area, but the queue at the gate is shorter on the peak day.

The plan is public only in part. The assumed figures are listed on the start screen and in `terminals/tti-algeciras/layout.2028.ts`; sources: `knowledge-base/dk_ops__tti_algeciras_2028.md`.

## Method

12 hours from 08:00, seeds 1 to 8, differences paired by seed with 95 % confidence intervals. The same ships, bookings and yard fill in each version. Invariants on: 0 violations in all 48 runs. Two things differ besides the layout:

- Today's version runs its trains, the 2028 version had none when this was run (#600 added them later). Without them it moved fewer boxes at the land side.
- Today 5 shuttle carriers (8 on the peak day) serve trucks and trains, and 18 (15) the ships. In 2028 all 29 serve the ships.

"Box ahead" is the 2028 version with `ascDispatch: pre-retrieval`: the yard crane brings a booked box to the truck end before its truck is there.

## Normal day

| KPI | Today | 2028 | Difference | 2028, box ahead | Difference |
|---|---|---|---|---|---|
| Quay crane moves | 1,438 | 1,456 | +18 +/- 21 | 1,461 | +23 +/- 21 |
| Trucks served | 377 | 378 | +1 +/- 28 | 378 | +1 +/- 16 |
| Truck visit, arrival to gate out | 460 s | 622 s | +162 +/- 16 s | 584 s | +124 +/- 12 s |
| Wait at the gate | 21 s | 21 s | 0 +/- 4 s | 20 s | -1 +/- 4 s |
| Wait in the truck place | 42 s | 64 s | +22 +/- 10 s | 46 s | +4 +/- 5 s |
| Yard crane busy | 26 % | 18 % | -8 +/- 1 | 18 % | -8 +/- 1 |

## Peak day

| KPI | Today | 2028 | Difference | 2028, box ahead | Difference |
|---|---|---|---|---|---|
| Quay crane moves | 2,075 | 2,396 | +321 +/- 81 | 2,397 | +322 +/- 88 |
| Trucks served | 1,178 | 1,177 | -1 +/- 1 | 1,177 | -1 +/- 1 |
| Truck visit, arrival to gate out | 589 s | 674 s | +85 +/- 39 s | 650 s | +61 +/- 40 s |
| Wait at the gate | 164 s | 108 s | -56 +/- 34 s | 108 s | -56 +/- 34 s |
| Longest queue at the gate, mean of the seeds | 18 | 12 | -6 +/- 4 | 12 | -6 +/- 4 |
| Wait in the truck place | 48 s | 93 s | +45 +/- 6 s | 83 s | +35 +/- 6 s |
| Yard crane busy | 46 % | 37 % | -9 +/- 1 | 37 % | -9 +/- 1 |

- A truck visit is longer because the yard crane itself serves the truck: it has to come, and first move the boxes on top. In the truck area a shuttle carrier brings a box that already stands on the ground.
- Fetching ahead saves a truck 38 +/- 12 s on the normal day and 24 +/- 8 s on the peak day, at no cost to the ships. The 2028 days do not use it, so that they differ from today's in the terminal only; it can be chosen in the settings.
- The peak day keeps today's limit of 104 bookings an hour. Trucks no longer wait for a place, so the gate could take more; no source says how many it should.

## Crane plan times

"Checking the pace" of [crane-plan-report.md](crane-plan-report.md), to the first ship that leaves:

| | First ship done, predicted | Actual | Mean start error |
|---|---|---|---|
| Peak day, today | 12:08 h | 10:17 h | 2,277 s |
| Peak day, 2028, today's pace | 14:07 h | 10:19 h | 5,519 s |
| Peak day, 2028, 170 load boxes an hour | 9:40 h | 10:19 h | 813 s |
| Normal day, 2028, either pace | 9:31 h | 9:37 h | 1,585 s |

With today's pace the peak day's times were predicted hours too late: the plan shares the terminal's supply of load boxes (`planPace.loadBoxesPerHour`, 112) over all cranes at work, and in 2028 more cranes load at once with more blocks and shuttle carriers behind them. The 2028 layout uses 170, tried beside 230 (1,383 s) on the peak day's own seed; seed 1 was the check (9:49 h predicted, 10:18 h actual). The later ships are still predicted hours too late. The pace changes predicted times only: the ships finished at the same second with each value.

## With trains (#600, ENGINE_VERSION 0.94.0)

The tables above are from before the 2028 days had trains. Since #600 both have today's: 28 boxes in and 28 out at 08:30, on the peak day again at 20:00, run by ten tractors that stand in the same truck places as the trucks. Same method, 2028 without and with trains, 12 hours, seeds 1 to 8, 0 violations in all 32 runs:

| KPI | Normal day, no trains | With trains | Difference | Peak day, no trains | With trains | Difference |
|---|---|---|---|---|---|---|
| Quay crane moves | 1,456 | 1,462 | +6 +/- 8 | 2,396 | 2,400 | +4 +/- 24 |
| Truck visit, arrival to gate out | 622 s | 615 s | -7 +/- 13 s | 674 s | 678 s | +4 +/- 11 s |
| Yard crane busy | 18.1 % | 18.4 % | +0.3 +/- 0.5 | 37.1 % | 37.3 % | +0.2 +/- 0.3 |
| First ship's time at the berth | 9.7 h | 9.3 h | -0.4 +/- 0.8 h | 10.1 h | 10.7 h | +0.5 +/- 0.3 h |

- The trains do not slow the trucks down, and the quay cranes make as many moves.
- The half hour of the peak day's first ship is chance, not the trains: next section.
- The morning train was ready in time in all 16 runs, 66 to 79 minutes before its deadline. One booked box missed it in 2 of them.
- The evening train of the peak day comes when these runs end. One run of 15 hours, seed 7, had it worked in full: 56 lifts done 2 h 7 min after work began.

### Why the first ship seemed to leave later (#609)

It does not, on average. When that ship leaves depends so strongly on small things that eight runs cannot show half an hour.

Peak day, run until the first ship has left, invariants on, three variants with the same seed: without trains, with trains, and without trains but with
mooring one second longer (1,801 s), which can delay nobody by itself.

| Compared with no trains | Pairs | First ship leaves later by, mean | Spread of one pair (standard deviation) |
|---|---|---|---|
| With trains | 18 | -4 +/- 21 min | 43 min |
| Mooring one second longer | 12 | +6 +/- 25 min | 42 min |

- One second of mooring moves the ship by as much as the trains do: from 29 minutes earlier to 127 minutes later.
- In four pairs followed lift by lift (seeds 1 to 4) the ship has the same boxes in the same places on board and in the yard, and the same number of lifts. What differs is
  how long its last crane waits for load boxes. That gap grows and shrinks all day (in seed 2 the ship with trains is 36 minutes ahead at one point and
  3 at the end), and much of it comes after the train has gone.
- The two lots of runs differ in how they end (after 12 hours, or with the first ship), which alone books other trucks: seed 1 without trains leaves 26 minutes
  apart between them. So the table above is a fresh sample, not the first one made longer.
- An effect of a few minutes cannot be ruled out. 24 seeds were planned; the runs were stopped at 18 pairs, with the answer clear. Seed 6 has no pair, see below.

**Seed 6 without trains stopped at 5:13 h:** a truck with a box to drop and one to fetch stood at block B03, which had no room for the first and may not
give it the second before (`landside.stranded-truck`). Left to run on, it stood there until the run ended at 7:13 h, while the terminal worked on around it. A known gap
([pitfalls](../pitfalls-and-gaps.md), "A dual transaction's drop has no room filter"), older than TTI 2028; 1 of the 52 runs had it. Mended in 0.97.0 (#615): see the next section.

## Queue at the gate (ENGINE_VERSION 0.97.0, #614 and #615)

Trucks used to drive into each other in the queue. Now each one keeps 20 m from the truck in front, centre to centre. Does that hold up the gate?

12 hours from 08:00, seeds 1 to 5, engine 0.95.0 against this change, both without the 2028 trains, differences paired by seed with 95 % confidence intervals:

| KPI | Today before | Today after | Difference | 2028 before | 2028 after | Difference |
|---|---|---|---|---|---|---|
| Truck visit, arrival to gate out | 583 s | 572 s | -11 +/- 42 s | 672 s | 678 s | +6 +/- 9 s |
| Wait at the gate | 156 s | 149 s | -7 +/- 24 s | 108 s | 109 s | +0.9 +/- 0.2 s |
| Longest queue at the gate, mean of the seeds | 16.6 | 16.6 | 0 +/- 6 | 11.2 | 11.2 | 0 |
| Trucks served | 1,179 | 1,179 | 0 +/- 1 | 1,176 | 1,176 | +1 +/- 1 |

- The gate lets as many trucks through as before. A truck in 2028 waits a second longer for its lane; no other difference can be told from noise.
- Drawn overlaps before the gate, seed 1, once a second: 34 pairs of trucks for 1,823 truck-seconds in the first 7,200 s of the 2028 peak day (up to 4.2 m deep), 58 pairs in the first 6,300 s of today's. After: none in either.
- Stuck trucks (#615): 24 seeds of the 2028 peak day run to their end with every truck out again. Seed 6 stopped at 18,781 s before.

## Trucks past the gate (ENGINE_VERSION 0.100.0, #622)

Trucks used to be drawn through each other at the truck places, in front of the blocks and on the way out. Now a truck waits where it stands until its whole trip keeps clear of all the others. Does the waiting cost anything?

Peak days from 08:00, this change against 0.98.0, differences paired by seed with 95 % confidence intervals:

| Terminal | Seeds x hours | Truck visit before | After | Difference | Quay crane moves per hour, difference |
|---|---|---|---|---|---|
| TTI today | 4 x 6 | 607 s | 614 s | +8 +/- 29 s | -0.7 +/- 11 |
| TTI 2028 | 4 x 6 | 685 s | 693 s | +9 +/- 23 s | 0 +/- 6 |
| London Gateway | 2 x 3 | 1,132 s | 1,131 s | -1 +/- 22 s | -0.7 +/- 5 |

- No difference can be told from noise. The same number of trucks gets in and out, give or take a few.
- Pairs of trucks drawn through each other, seed 1, once a second over the first 6,300 s: 31 at TTI today (up to 3.5 m deep), 6 at TTI 2028 and 8 at London Gateway before; none after. None either in 9,000 s of seeds 2 and 3 at TTI today and seed 2 at the other two.
- London Gateway's own tractors, on their way to a cassette, clipped others too (14 pairs in 21,600 s); they now wait in the same way: none in the first 10,000 s of seeds 1 and 2.
- The check takes about 4 % of the time of a run.
