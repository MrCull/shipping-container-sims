# A second row of WTP pads (ENGINE_VERSION 0.87.0 to 0.88.0)

**Question.** At the real TTI Algeciras the boxes on the quay side of each yard block stand two deep. What does the twin gain or lose when it does the same (#560)?

**Change.** Presets only: one row of 5 pads becomes two rows of 4, 18 m apart, and everything landside of them moves 18 m back ([horizontal.md](../subsystems/horizontal.md), **Two rows of pads**).

## Moves per hour

TTI Algeciras, peak day, 1 h warm-up and 8 h measured, seeds 1 to 8, differences paired by seed with 95 % confidence intervals. No invariant violations in any run. Both sides are on 0.86.0, before #575 and before the scenarios got TTI's own shipping lines (#561); not measured again since.

| KPI | One row of 5 | Two rows of 4 | Difference |
|---|---|---|---|
| Gross moves per hour, all cranes | 177.1 | 175.4 | -1.7 +/- 3.6 |
| Net moves per hour (waits left out), all cranes | 255.6 | 254.9 | -0.7 +/- 1.1 |
| ASC utilisation | 52.3 % | 53.3 % | +1.0 +/- 0.7 points |
| SHC busy | 31.9 % | 30.8 % | -1.2 +/- 0.7 points |
| Truck turnaround | 1,030 s | 1,039 s | +9 +/- 22 s |

The second row is for the look and for the real layout, not for pace: the pads were not the limit before.

## Overlaps as drawn

Peak day, seeds 99, 1, 2 and 3, 3 hours each, counted once a second. The last column adds the shuttle clearance of 0.87.0 (#575) and TTI's shipping lines (#561).

| What | One row (0.86.0) | Two rows on 0.86.0 | Two rows (0.88.0) |
|---|---|---|---|
| SHC frame through SHC frame | 1 s | 0 | 2 s, in 2 cases of 1 s |
| SHC through a box on a pad | 0 | 0 | 0 |
| SHC legs through a box in an STS lane | 1 s | 7 s | 0 |

Without **One SHC per column** an SHC on its way to one pad of a column drove through another that stood at the column's clear position (seed 99, 32 s).

## Plan times

First ship of the peak day. `TTI_PLAN_PACE` stays as it is: the start error did not grow.

| Seed | Finish, one row | Finish, two rows | Mean start error, one row | Mean start error, two rows |
|---|---|---|---|---|
| 99 | 10.9 h | 11.1 h | 1,577 s | 1,132 s |
| 1 | 11.7 h | 12.1 h | 1,148 s | 1,074 s |
| 2 | 12.2 h | 13.7 h | 1,450 s | 1,845 s |
| 3 | 12.1 h | 12.7 h | 1,333 s | 777 s |
| 4 | 11.1 h | 11.6 h | 2,744 s | 1,345 s |
| 5 | 14.0 h | 12.0 h | 3,567 s | 1,119 s |
| 6 | 13.5 h | 13.1 h | 3,355 s | 917 s |
| 7 | 12.7 h | 12.3 h | 2,758 s | 2,922 s |
| Mean | 12.3 h | 12.3 h | 2,242 s | 1,391 s |

The finish moves by +4 +/- 51 minutes: no measurable change. The spread comes from hours in which cranes wait for each other on the rail.

## Tried on the way

Seeds 1 to 4, 4 hours, gross moves per hour. All within the noise, so the strategies stay as they were.

| Pads | Gross |
|---|---|
| One row of 5 | 189.9 |
| Two rows of 5, front row first | 193.3 |
| Two rows of 5, discharge to the rear row first | 194.8 |
| Two rows of 5, loads to the rear row first | 193.7 |

Two rows of 5 over seeds 1 to 8 and 8 hours gave +2.3 +/- 7.9 against one row, and two rows of 4 +1.3 +/- 3.5, both before **One SHC per column**. Four is kept: a fifth column would take the room where an SHC waits between two blocks.
