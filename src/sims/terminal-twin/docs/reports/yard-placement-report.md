# The TTI yard in its real shape and place (ENGINE_VERSION 0.88.0 to 0.89.0)

**Question.** The blocks of the real TTI Algeciras stand about 31 m apart, from near the north end of the quay. In the twin they stood 40 m apart, centred on it. What changes when the twin does the same (#563)?

**Change.** TTI presets only: blocks 31 m apart, the first centred at 150 m (`yard.placement`), and waiting spots for SHCs within 60 m of their crane or block (`apron.queueReachM`). Trucks keep to their own block's manoeuvring lane, which only matters at this distance.

| | TTI (aerial photo, within about 5 %) | Before | After |
|---|---|---|---|
| Block to block | 30.5 to 31.2 m | 40 m | 31 m |
| Yard width | about 494 m | 624 m | 489 m |
| Quay north / south of the yard | about 134 / 222 m | 113 / 113 m | 138 / 223 m |

## Moves per hour

TTI Algeciras, peak day, 1 h warm-up and 8 h measured, seeds 1 to 8, differences paired by seed with 95 % confidence intervals. Both sides have the two rows of pads (#560). No invariant violations in any run.

| KPI | Before | After | Difference |
|---|---|---|---|
| Gross moves per hour, all cranes | 183.5 | 184.9 | +1.4 +/- 6.5 |
| Net moves per hour (waits left out), all cranes | 256.0 | 255.8 | -0.3 +/- 1.3 |
| SHC busy | 32.0 % | 30.1 % | -1.9 +/- 1.1 points |
| Empty share of SHC driving | 60.0 % | 60.0 % | 0.0 +/- 1.7 points |
| ASC utilisation | 54.1 % | 54.3 % | +0.2 +/- 1.0 points |
| Truck turnaround | 1,045 s | 956 s | -89 +/- 28 s |

The cranes keep their pace. SHCs and trucks have shorter ways.

## What had to change with it

Trial on 0.86.0 with one row of pads, seeds 1 to 4, same hours. "Empty share" is of SHC driving.

| Blocks | Pads across | Waiting spots | Gross moves per hour | Empty share |
|---|---|---|---|---|
| 40 m | 5 | as before | 178.0 | 62 % |
| 31 m | 5 | as before | 174.9 | 77 % |
| 31 m | 5 | within 60 m | 179.3 | 73 % |
| 31 m | 4 | within 60 m | 175.0 | 61 % |

With five pads across, no SHC fits between the pads of two blocks, so all spots lay past the south end of the yard. With four, one fits in each gap.

## Plan times

First ship of the peak day. `TTI_PLAN_PACE` stays as it is: the mean start error over the four seeds did not change.

| Seed | Finish before | Finish after | Mean start error before | Mean start error after |
|---|---|---|---|---|
| 99 | 11.3 h | 14.5 h | 1,580 s | 3,134 s |
| 1 | 12.2 h | 11.3 h | 1,057 s | 1,494 s |
| 2 | 12.5 h | 12.4 h | 2,515 s | 1,131 s |
| 3 | 11.4 h | 12.2 h | 1,657 s | 1,294 s |
| Mean | 11.8 h | 12.6 h | 1,702 s | 1,763 s |

Seed 99 after and seed 2 before each have about 3.8 hours of cranes waiting for each other on the rail, summed over the cranes. Such hours turn up in some seeds of every version (see [pad-rows-report.md](pad-rows-report.md)), and they make the finish of a single run a poor measure. Seed 99 is the preset's own seed, so the first ship of the peak day as it opens now finishes about 3 hours later.
