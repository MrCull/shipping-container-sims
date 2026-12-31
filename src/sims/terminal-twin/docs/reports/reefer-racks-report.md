# Reefer racks at the truck end of the blocks (ENGINE_VERSION 0.92.0 to 0.93.0)

**Question.** The real TTI Algeciras keeps its refrigerated boxes at racks at the truck end of the yard blocks. The twin kept them in two rows along the whole block. What does the real layout cost (#565)?

**Answer.** About 2 % of the quay cranes' gross moves an hour, because reefers for ships travel the whole block. Truck visits stay the same on a normal day; on the peak day they take about 5 % longer, at the edge of the noise.

**Change.** TTI presets: 24 racks (three in B07 to B10, one elsewhere) with 1,536 forty-foot places instead of rows 1 and 2 of every block. Only reefers stand beside a rack, at most four high. B07 to B10 have 44 bays instead of 45, and all blocks end 3.35 m farther inland. The yard has 27,872 places instead of 28,800 and starts equally full by share, so with about 3 % fewer boxes. The share of reefers (8 %) is still an assumption.

## Before and after

Whole runs, seeds 1 to 7 and 99, differences paired by seed with 95 % confidence intervals. All 32 runs finished, with no invariant violation and no box refused a place.

**Normal day,** `TTI Algeciras baseline`

| KPI | Powered rows | Racks | Difference |
|---|---|---|---|
| Gross moves per hour, all cranes | 207.6 | 203.5 | -4.0 +/- 2.4 |
| Net moves per hour (waits left out), all cranes | 237.4 | 237.7 | +0.3 +/- 0.3 |
| Truck visit, arrival to gate out | 459 s | 461 s | +3 +/- 7 s |
| Digging lifts per useful lift | 0.56 | 0.55 | -0.02 +/- 0.01 |
| A box on a WTP pad | 89 s | 95 s | +6 +/- 3 s |
| Yard crane driving per job, waterside | 78 m | 96 m | +18 +/- 1 m |
| Yard crane driving per job, landside | 180 m | 213 m | +33 +/- 3 m |
| Whole run | 34.7 h | 35.1 h | +0.4 +/- 0.6 h |

**Peak day,** `TTI Algeciras, peak day`

| KPI | Powered rows | Racks | Difference |
|---|---|---|---|
| Gross moves per hour, all cranes | 212.1 | 207.3 | -4.9 +/- 3.1 |
| Net moves per hour (waits left out), all cranes | 250.4 | 250.4 | +0.1 +/- 0.2 |
| Truck visit, arrival to gate out | 540 s | 565 s | +25 +/- 26 s |
| Digging lifts per useful lift | 0.49 | 0.50 | +0.01 +/- 0.01 |
| A box on a WTP pad | 95 s | 100 s | +6 +/- 3 s |
| Yard crane driving per job, waterside | 105 m | 120 m | +15 +/- 1 m |
| Yard crane driving per job, landside | 159 m | 201 m | +41 +/- 3 m |
| Boxes that missed their train | 39.6 | 42.6 | +3 +/- 8 |
| Whole run | 67.5 h | 69.2 h | +1.7 +/- 0.7 h |

The landside crane drives farther too: the bays nearest the trucks now belong to the reefers, so every other box for a truck stands behind them. Before the layout changes of #554 to #565 a peak-day truck visit took 906 s (the issue's figure, other seeds).

## The first version: every truck went to four blocks

It had the racks, but the choice of a block for a truck's box still compared how full whole blocks are. B07 to B10 have a quarter of their places at the racks, and those are never full, so the four blocks looked empty and got the trucks' boxes. Their other places filled up, and the ships' boxes went elsewhere.

| Peak day | Powered rows | First version | Now |
|---|---|---|---|
| Truck visit, seeds 1 to 5 | 530 s | 876 s | 567 s |
| Gross moves per hour, seeds 1 to 5 | 213.7 | 201.4 | 207.2 |
| Jobs of the landside crane in each of B07 to B10, seeds 1 to 5 | 233 | 328 | 195 |
| Jobs of the landside crane in each other block, seeds 1 to 5 | 262 | 217 | 265 |

`engine/yardLayout.ts#fillFor` now gives the share of the places that a box could take, for ships (`balanced`), trucks (`spread-drops`) and the shuttles beside the gate alike.

## Plan times

`TTI_PLAN_PACE` stays as it is: the first ship's mean start error did not grow (normal day 1,134 s before, 1,050 s after; peak day 2,986 s before, 2,546 s after; both within the noise).

## Not tried

A yard crane that sets a reefer down at the truck end drives back empty even when a box for a ship is waiting there. Joining the two trips would win some of the loss back.
