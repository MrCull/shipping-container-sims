# Lanes behind the crane, and shuttles that keep apart (ENGINE_VERSION 0.84.0 to 0.85.0)

**Question.** Shuttle carriers (SHCs) drove through boxes standing in the next lane and through each other: the lanes lay 3 m apart between the crane's legs, and a drawn SHC was 5.4 to 6.7 m wide. What does the real TTI Algeciras do, and what does it cost to do the same?

**What TTI does.** The shuttles work in the backreach lane, behind the crane's landside legs (Port Technology 68, 2015); the carriers are Kalmar SHC240H that pass one over one; the yard starts about 80 m from the quay edge ([knowledge base](../../../../../knowledge-base/dk_ops__tti_algeciras_operations.md)). The number of lanes and their spacing are assumptions.

**Change.** Three lanes 5.8 m apart behind the landside rail, hatch covers between the legs, the yard 22.4 m further back, boxes carried at 3.1 m, SHCs drawn at 0.8 of the model's width, and `apron.keepClear`: a trip departs only when its body stays clear of every other planned body and of standing boxes ([horizontal.md](../subsystems/horizontal.md)). Only the presets change.

## Overlaps as drawn

Peak day, seed 99, first 4 hours, counted once a second. A "case" is one pair (one pair per minute for two SHCs). Each version is measured with its own drawn width.

| What | 0.84.0 | 0.85.0 |
|---|---|---|
| SHC legs through a box standing at the quay | 244 cases, 1,157 s | 1 case, 1 s |
| Carried box through a standing box | 66 cases | 0 |
| SHC frame through SHC frame | 508 cases, 843 s | 0 |
| SHC walkway through SHC walkway only | not kept | 1 case, 1 s |

The one leg case is the tail of an SHC still swinging as it turns.

## Moves per hour

Peak day, 1 h warm-up and 8 h measured, seeds 1 to 8, differences paired by seed with 95 % confidence intervals. No invariant violations in any run.

| KPI | 0.84.0 | 0.85.0 | Difference |
|---|---|---|---|
| Gross moves per hour, all cranes | 175.0 | 169.1 | -5.8 +/- 6.0 (-3.3 %) |
| Net moves per hour (waits left out), all cranes | 243.8 | 223.2 | -20.6 +/- 1.4 (-8.5 %) |
| SHC busy | 29.2 % | 30.4 % | +1.2 +/- 0.9 points |
| Truck turnaround | 1,025 s | 1,012 s | -13 +/- 28 s |

**Where the crane pace goes.** The trolley carries every box about 30 m further landside and comes back; the cranes already fill the nearest lane first. The sim hoists and trolleys one after the other, where a real crane does both at once, so it feels the longer way more than TTI would. SHCs are not the limit: they wait for work or pads about as long as before. Their own waits for a clear way went from about 5 s to about 13 s per job (seeds 1 and 2, 4 h).

**Tried on the way** (same runs, seeds 1 to 4, gross): two lanes 7 m apart between the legs 169.9, against 173.2 for the old layout on those seeds. It also left the SHC against SHC overlaps, so it was dropped.

## Plan times

`TTI_PLAN_PACE.loadBoxesPerHour` goes from 130 to 112: load work took longer than its plan in every run below. Discharge needed no change, since the estimate already reads the lane positions. Mean start error of the first ship's packages, peak day:

| Seed | 0.84.0 | 0.85.0, old pace | 0.85.0, new pace |
|---|---|---|---|
| 99 | 1,322 s | 2,310 s | 880 s |
| 1 | 3,250 s | 2,628 s | 1,034 s |
| 2 | 4,548 s | 3,043 s | 1,472 s |
| 3 | 2,546 s | 6,666 s | 4,988 s |

The first ship finishes at (0.84.0 / 0.85.0): 10.5 / 11.9 h, 12.4 / 12.5 h, 13.5 / 12.4 h and 12.5 / 15.9 h for seeds 99, 1, 2 and 3. Seed 3 of 0.85.0 and seed 2 of 0.84.0 each have hours of cranes waiting for each other on the rail (16,885 s and 9,366 s), which no plan here predicts.

The whole peak day (seed 99, to the fifth vessel; before from [crane-plan-report.md](crane-plan-report.md)):

| Vessel | Finish 0.84.0 | Finish 0.85.0 | Predicted 0.85.0 | Mean start error 0.84.0 / 0.85.0 |
|---|---|---|---|---|
| V001 | 10.53 h | 11.88 h | 12.17 h | 1,322 / 880 s |
| V002 | 32.70 h | 34.95 h | 36.42 h | 1,939 / 3,134 s |
| V003 | 56.61 h | 60.82 h | 61.96 h | 723 / 1,698 s |
| V004 | 70.58 h | 75.77 h | 76.01 h | 1,125 / 737 s |
| V005 | 67.04 h | 71.96 h | 72.89 h | 537 / 1,121 s |

The last ship leaves its berth's work about 5 h (7 %) later. The mean start error over the five ships is 1,514 s against 1,129 s; without a measured pace it was 3,586 s.

## Step: cranes hoist and trolley together (ENGINE_VERSION 0.85.0 to 0.86.0)

**Question.** How much of the lost pace comes back when a crane lowers while it still trolleys landside, and starts out to the ship while it still hoists, as an operator does (`kinematics.sts.overlap`)?

Same runs as above: 8 h after 1 h warm-up, seeds 1 to 8, differences from 0.84.0 paired by seed; the whole day with seed 99. No invariant violations.

| | 0.84.0 | 0.85.0 | 0.86.0 | 0.86.0 against 0.84.0 |
|---|---|---|---|---|
| Gross moves per hour | 175.0 | 169.1 | 174.9 | -0.1 +/- 5.2 |
| Net moves per hour | 243.8 | 223.2 | 255.6 | +11.8 +/- 1.3 |
| Last of 5 ships done | 70.6 h | 75.8 h | 70.2 h | -0.4 h |
| Mean plan start error, 5 ships | 1,129 s | 1,514 s | 1,512 s | +383 s |

**Outcome.** The throughput of 0.84.0 is back. The cranes are now faster than before, and more of their time goes into waiting for boxes from the yard. The shorter times are in the plan estimate (`stsNominalCycle`).

**SHCs and what hangs from a crane** (first 3 h, seed 99, once a second): an SHC met a hanging box or an empty spreader in 228 seconds in 0.84.0. With overlap alone 17 s were left: an SHC drove in under the empty spreader while it was still rising from the box. The crane now holds the lane until the spreader is at 10.5 m, and none are left. SHC legs through a standing box: 1 s on the peak day, 3 s on the baseline and none on Small automated.

**Plan pace checked again.** Mean start error of the first ship (seeds 99, 1, 2, 3, before the spreader hold): 1,352 s at `loadBoxesPerHour` 112, 1,883 s at 122 and 2,717 s at 130, so `TTI_PLAN_PACE` stays as it is.

**Run time.** Three hours of the peak day take about 6 % more CPU time than in 0.84.0.

## Step: no box set down next to a planned drive (ENGINE_VERSION 0.86.0 to 0.87.0)

**Cause of the last leg cases.** The check at a crossing knew the boxes that stood there, but a box could still be set down too close to a drive that was already planned: by a crane, less than 20 m ahead of an SHC about to turn into the lane; by an SHC that delivered a load box; or in the lane next to a turn, which the tail of the SHC swings over. 9.5 m along the lane was also too little beside a turn.

**Change.** Cranes and SHCs set a box down only after such drives (`laneCrossedUntil`), and crossings keep 12 m.

**Outcome.** No SHC leg went through a standing box in 12 runs of 3 h, sampled every 0.5 s (peak day, baseline and Small automated, several seeds; three of them with the vessels of #572, where the old rule gave up to 4 cases). Nor in 8 more runs once #572 was merged, among them seed 6 of the peak day, which had 8 seconds of them in 0.86.0. Gross moves per hour over seeds 1 to 8: 177.1, against 174.9 in 0.86.0 and 175.0 in 0.84.0 (+2.2 +/- 7.1). The whole day with seed 99 ends at 71.8 h (0.86.0: 70.2 h; one run, so within the noise), with a mean plan start error of 1,182 s.
