# Yard cranes hoist at the published speed (ENGINE_VERSION 0.88.0)

**Question.** TTI Algeciras reports more than 28 moves an hour. Do our quay cranes keep up, and what holds them back (#571)?

**Change.** Presets only: the ASCs hoist at 36 m/min loaded and 72 m/min empty, as published for [Rotterdam, Antwerp and Hamburg](https://www.porttechnology.org/wp-content/uploads/2019/05/PT44-10.pdf), instead of the assumed 30 and 60 (`PRESET_ASC_HOIST`). TTI publishes no speed for its own.

**How the pace is counted.** Moves per crane per hour with work on a vessel, all cranes together. "No hatch" leaves out hatch covers, lashing and boom moves, as published crane rates do; waits for boxes and for other cranes still count. `tt:sts` prints both. The source does not say how the 28 is counted, or that it is per crane: that is our reading [A].

## Moves per hour

Paired by seed, 95 % confidence intervals, no invariant violations in any run. The baseline runs to its last ship; the peak day is its first 12 hours. #578 is the TTI yard in its real shape; #566 adds trucks served beside the gate (it includes #578). Both were open when this was measured.

| Layout | Scenario | Seeds | No hatch, 30/60 | No hatch, 36/72 | Difference |
|---|---|--:|--:|--:|--:|
| 0.88.0 | baseline | 8 | 27.7 | 28.5 | +0.8 +/- 0.3 |
| 0.88.0 | peak day | 8 | 24.7 | 26.1 | +1.4 +/- 0.4 |
| with #578 | baseline | 4 | 27.5 | 28.9 | +1.5 +/- 0.8 |
| with #578 and #566 | baseline | 8 | 28.1 | 29.0 | +0.9 +/- 0.3 |
| with #578 and #566 | peak day | 8 | 25.2 | 26.4 | +1.1 +/- 0.8 |

Also on 0.88.0:

| | 30/60 | 36/72 | Difference |
|---|--:|--:|--:|
| Baseline, all time with work on a vessel | 25.0 | 25.7 | +0.7 +/- 0.3 |
| Baseline, last ship away | 35.9 h | 35.1 h | -0.8 +/- 0.2 h |
| Baseline, truck visit | 756 s | 731 s | -25 +/- 12 s |
| Peak day, truck visit | 987 s | 918 s | -68 +/- 22 s |

## Where a crane's time goes

Seconds per move on 0.88.0, 8 seeds. 28 moves an hour is 129 s.

| | Baseline, 30/60 | Baseline, 36/72 | Peak day, 30/60 | Peak day, 36/72 |
|---|--:|--:|--:|--:|
| Lifting and travelling | 106 | 106 | 104 | 105 |
| Waiting for a load box | 21 | 17 | 36 | 29 |
| Hatch covers and lashing | 14 | 14 | 7 | 6 |
| Waiting for another crane | 3 | 4 | 5 | 5 |

The quay crane's own speeds already match published ones. What is left to win is the wait for load boxes, most of which are still in the yard when the crane asks. Digging buried boxes out earlier was tried on 0.86.0 and did not help (#571).

## Plan times

The whole peak day with its own seed (99), 0 violations. `TTI_PLAN_PACE` stays as it is.

| Vessel | Finish, 30/60 | Finish, 36/72 | Mean start error, 30/60 | Mean start error, 36/72 |
|---|--:|--:|--:|--:|
| V001 | 11.3 h | 11.2 h | 1,580 s | 1,207 s |
| V002 | 31.9 h | 31.3 h | 3,963 s | 4,973 s |
| V003 | 56.2 h | 54.2 h | 964 s | 1,660 s |
| V004 | 96.8 h | 67.2 h | 2,856 s | 737 s |
| V005 | 66.1 h | 64.3 h | 1,387 s | 2,031 s |
| Mean | | | 2,150 s | 2,122 s |

V004's 30 hours are not the hoist's doing. In the slower run one crane (STS108) works the whole ship, in the faster one four do: which cranes are free when a ship berths decides it. With #578 and #566 the 36/72 run finishes V004 at 95.7 h, also without any wait between cranes.
