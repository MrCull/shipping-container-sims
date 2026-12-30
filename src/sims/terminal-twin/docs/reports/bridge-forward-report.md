# The largest ships with the bridge forward (ENGINE_VERSION 0.88.0 to 0.89.0)

**Question.** Real ships of 366 m and 400 m have the bridge about two thirds of the way forward and the funnel aft, each in a gap between container bays. What does that cost the quay cranes, which have to raise the boom to pass either one, and what does it cost to draw (#568)?

**Change.** `ulcv` and `neo-panamax`: a bridge gap of 16 m and a funnel gap of 14 m and 20 m between the bays, in place of one block behind all of them ([assets-pipeline.md](../assets-pipeline.md)). The cells per class stay the same. The crane rules are in [quay.md](../subsystems/quay.md).

## Moves per hour

TTI Algeciras, peak day, from the start to 100,000 s, seeds 1 to 8, differences paired by seed with 95 % confidence intervals. One 400 m ship is worked by five cranes through the whole period. Both sides are from before the faster yard crane hoist (#571).

| KPI | Before | After | Difference |
|---|---|---|---|
| Gross moves per hour, all cranes | 194.3 | 194.4 | +0.1 +/- 2.8 |
| Net moves per hour (waits left out), all cranes | 252.9 | 253.6 | +0.6 +/- 0.5 |
| Boxes moved | 4,107 | 4,115 | +8 +/- 32 |
| Cranes waiting for each other on the rail | 172 min | 188 min | +16 +/- 31 min |

No measurable loss of pace. A crane passes the bridge or the funnel only when its next work lies beyond it: 5 times in each run, against 0 or 1 before. Each time costs about 5 minutes (raise and lower 150 s each).

No invariant violations in any run, `sts.boom-clear` included. A separate check of the event logs, which does not use the engine's own code, found no crane that travelled over or stood at a bridge or funnel with its boom down.

## Drawing cost

Peak day on High at 1280x720, mean of eight moments between 2 h and 7.25 h after the start.

| Camera | Draw calls, before | After | Triangles, before | After |
|---|---|---|---|---|
| Opening view | 648 | 678 | 1,549,492 | 1,604,528 |
| Overview | 407 | 410 | 1,090,506 | 1,090,577 |
| The 400 m ship from the sea | 477 | 477 | 1,249,471 | 1,249,138 |
| The 400 m ship from the quay | 792 | 746 | 1,670,542 | 1,659,728 |
| Its bow | 727 | 707 | 1,610,173 | 1,611,622 |
| Its stern | 746 | 722 | 1,418,016 | 1,421,183 |
| From above | 545 | 510 | 892,417 | 881,463 |

The opening view has 4 % more to draw because of a crane, not the ship: the aft bays now reach further aft, so STS104 works 30 m nearer the camera, inside the 250 m where a crane is drawn in full detail. With that distance at 235 m the extra goes, but so do the crane's stairs and ladders, which are plain to see from there, so it stays at 250 m. The other views are level or lighter. Single moments differ by up to 121 draw calls either way, because the cranes stand elsewhere. The render budget (TTI baseline) measures the same counts before and after and is not raised.

**Not measured:** the frame rate on a real graphics card. `pnpm run tt:frame-bench` needs one.

## Found on the way

- The crane time split (`stsProductivity`) did not count boom moves within a cycle: it looked for them on `StsMoveStarted`, which does not carry them. Now it reads the pick and load events.
- A shuttle carrier that turned into a pad spur at speed was drawn with its corner through its neighbour on the next pad for a second. It also happened on 0.88.0 (seeds 1 and 4 of seeds 1 to 4, 2 h). The drawn turn is now done 4.5 m into the spur.
- The sea showed at the bottom of open holds that reach below the waterline (`panamax` and larger), on 0.88.0 too. An invisible sheet in each open pit now keeps it out, for one draw call per ship. It is in the figures above.
