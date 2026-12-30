# Crane plan (#288): cost and prediction accuracy

Measured against ENGINE_VERSION 0.54.0, branch `tt/288-crane-plan`, base main at 9fffaa2.

## Cost on the peak day

`tt:run --preset "TTI Algeciras, peak day" --until time:7200`, run directly with `tsx` (not `pnpm run`) under the heavy
lock, twice per side, alternating:

| | wall run 1 | wall run 2 | event-log hash |
|---|---|---|---|
| main (9fffaa2) | 53.3 s | 52.9 s | `0b4a244bab40fb` |
| crane plan branch | 51.2 s | 51.1 s | `0b4a244bab40fb` |

The event-log hash is identical, so the plan changes no event. The plan costs nothing measurable (the difference is
noise, in the branch's favour): one plan is built per vessel when its cranes are assigned, and the read recalculation runs
only when a view, `tt:plan` or the final report asks.

## Prediction accuracy (estimator v1, nominal cycle, no transport delay)

`pnpm run tt:plan --preset "TTI Algeciras, peak day" --vessel V001 --until vessels:1` (estimator before the first-package
change described below):

- finish predicted 9:19:36, actual 11:33:44 (the estimator is a lower bound: 2 h 14 min early);
- predicted conflict 0 s, actual rail wait 18,550 s over the vessel's cranes;
- mean package start error 4,853 s.

Why the prediction shows no conflict while rail wait is large: the cranes of a vessel all work their bays in ascending
order at the same nominal pace, so in the plan a crane reaches its boundary bay only after its neighbour has left it. The
rail wait comes from the cranes working at different real paces (hatch lashing waits, transport waits, twin lifts), which a
nominal estimator cannot see. A window is predicted only when the nominal paths overlap, so conflict seconds are a floor on
the pace-mismatch loss, not an estimate of it. Calibrating the estimator from the run (per crane measured moves per hour)
is the step that would make the prediction useful, and is out of scope of #288 (successor).

At sim time 7200 on the same preset (branch): V001 predicted conflict 0 s against 2,155 s actual rail wait, V002 0 s
against 2,089 s.

## Estimator change in this PR

A package now starts when the crane takes it and its duration includes the gantry travel from the previous bay (earlier the
travel was added before the predicted start while the engine marks the package started at once). Predicted finishes are
unchanged; start errors no longer carry a constant offset per crane.

## Estimator calibrated from measured pace (#423, ENGINE_VERSION 0.83.0 to 0.84.0)

**Question.** Every ship finished 1 to 4 hours after its plan and no wait between cranes was predicted. How close do the times get with the terminal's own pace in them?

**Where the time went** (events of the peak day, seeds 1, 2 and 99, and of the baseline):

- A lift takes the nominal cycle to its own cell plus about 6 s. The old estimate used one middle cell for the whole ship and counted a twin-20 pair as two lifts, so discharge was predicted too slow, by up to 25 %.
- A load lift also waits for its box: with 3 to 7 cranes at work about 400 s at the start of a load package and 15 s per box. Eight cranes loading at once got about 130 boxes an hour between them, so they waited 100 s and more per box.
- The first hatch cover of a bay waits for its lashing (110 s on average), and a deck load for the cover to be secured (180 s).
- Most rail wait comes at the start of a ship. The cranes stand far from their bays and leave one after another, each about 300 s after the one before.

**Change.** `quay.planPace` (`presets.ts#TTI_PLAN_PACE`) holds these six waits and the load supply. The plan adds them lift by lift and walks all cranes along the rail (`engine/cranePlan/railWalk.ts`).

**Method.** Peak day to the fifth vessel and the baseline to its end, moves scale 1, the default `as-today` plan. The pace was chosen on the peak day's seeds 1 and 2 and the baseline; seeds 99 and 3 are the check (99 was also used to find which waits matter, 3 was not looked at before). Both engines worked every package at the same times.

Peak day, seed 99 (before / after):

| Vessel | Finish actual | Finish predicted | Rail wait actual | Predicted | Mean start error |
|---|---|---|---|---|---|
| V001 | 10.53 h | 9.10 / 10.76 h | 396 s | 0 / 1,259 s | 2,943 / 1,322 s |
| V002 | 32.70 h | 29.04 / 32.31 h | 3,100 s | 0 / 2,616 s | 7,715 / 1,939 s |
| V003 | 56.61 h | 55.51 / 56.94 h | 4,799 s | 0 / 4,743 s | 2,985 / 723 s |
| V004 | 70.58 h | 69.49 / 70.47 h | 4,805 s | 0 / 2,849 s | 2,724 / 1,125 s |
| V005 | 67.04 h | 66.36 / 67.51 h | 800 s | 0 / 993 s | 1,564 / 537 s |

Mean start error, average of the vessels:

| Run | Before | After | Change |
|---|---|---|---|
| Peak day, seed 99 | 3,586 s | 1,129 s | -69 % |
| Peak day, seed 3 | 4,258 s | 1,327 s | -69 % |
| Baseline (used for the calibration) | 3,260 s | 1,579 s | -52 % |

**`hatch-clear`** (opt-in) scores its bay orders on these times. On the peak day, seed 99, it chose the same plans as before, so its result does not change (71.0 h, 15,285 s of rail wait; `as-today` 71.0 h, 13,901 s). Its mean start error falls from 3,617 to 1,063 s.

**Rail wait more than a factor of two off.** Three of the 14 vessels in these runs. Peak day V001, seed 99: 1,259 s predicted, 396 s actual. Baseline V001: 293 s and 783 s. Baseline V004: 1,477 s and 12,945 s. After the start of a ship, a wait depends on whether two neighbours reach adjoining bays at the same moment, and a few minutes either way decides it. In the baseline two of V004's cranes met in adjoining bays three times, for about an hour each. A plan made hours ahead cannot place that.

**Known limits.** The first hours of the peak day run slower than the pace (V001 on seed 3 finishes 1.4 h after its prediction): one average cannot cover them. The pace belongs to the TTI layout: with other shuttle or yard crane numbers it is only a starting point. "Small automated" and the fixtures have no pace and keep the nominal estimate.

**Checking the pace.** After a change to the yard, the shuttles or the cranes, run `pnpm run tt:run --preset "TTI Algeciras, peak day" --until vessels:1` (about 2 minutes; `vessels:5` for the whole table above) and compare its "Plan accuracy" lines with the "after" figures: V001 has a mean start error of 1,322 s with engine 0.84.0 and 880 s with 0.85.0 ([shuttle-lanes-report.md](shuttle-lanes-report.md)). A clear rise means the pace no longer fits. The waits themselves were read from the event log by a script that was not kept: the bullets under "Where the time went" say what each one is.
