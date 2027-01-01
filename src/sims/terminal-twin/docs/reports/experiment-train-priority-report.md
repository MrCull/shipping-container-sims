# Experiment: a train's box against a truck's, gradual or sudden priority (#655)

Measured against ENGINE_VERSION 0.100.0, on main at 98205a23 plus the change of #655. How to read it: [../experiments.md](../experiments.md).

## Question

At TTI Algeciras today five shuttles serve trucks and trains. `landCarrierDispatch` `nearest-job` (`step`) puts a train's box 400 m
behind a truck's until its train has 30 min to spare, and 400 m before it from then on. Is the train ready earlier when the same change
comes gradually, between 40 and 20 min (`smooth-train-priority`, `smooth`), and what does that cost the trucks? The 30 min, the
20 to 40 min and the 400 m are all assumptions.

## On the shipped day nothing changes

Seed 1 of "TTI Algeciras baseline" (20 h) and of "TTI Algeciras, peak day" (14 h): whenever a train's box and a shuttle were matched, the
train still had more than 40 min to spare by the estimate of the request. Above 40 min the two rules are the same, so the two runs are the
same too. The trial file with `rail` taken out of both patches shows it for the morning: seeds 1 and 2 end with the same value for every
figure and a train ready 4,074 s and 4,278 s before its deadline. The trial therefore slows the reach stackers down from 13 to 10 lifts an hour in both configs, which brings the train into the
20 to 40 min.

## Run

```
pnpm run tt:experiment src/sims/terminal-twin/experiments/train-priority.json --out /tmp/train-priority --yes
pnpm run tt:experiment src/sims/terminal-twin/experiments/train-priority-two-shuttles.json --out /tmp/two --yes
```

- Each: 2 configs x 10 seeds (1 to 10), no warm-up, 5 h measured. TRAIN01 comes after 30 min and has to be ready after 4 h 30 min. About
  2 min on 4 cores, 20 of 20 runs valid, 0 invariant violations.
- Trucks come by appointment in both configs. Without it the yard decides what the next truck can collect, which moves every later arrival:
  the two runs of a seed then differed by up to 26 trucks. With it each seed had the same trucks on both sides (168 on average, out of the
  gate or still here at the end).

## Result

Mean over the seeds; the difference is `smooth` minus `step` with its 95 % interval.

| | Five shuttles: step | smooth | Difference | Two shuttles: step | smooth | Difference |
|---|---|---|---|---|---|---|
| Ready before the deadline (`trainMarginS`) | 1,871 s | 1,989 s | +118 [-49, 286] | 2,093 s | 2,088 s | -5 [-129, 118] |
| Bookings that missed their train | 0 | 0 | 0 | 0 | 0 | 0 |
| Trains unfinished at the end | 0 | 0 | 0 | 0 | 0 | 0 |
| Truck visits completed | 165.8 | 165.6 | -0.2 [-0.7, 0.3] | 165.8 | 165.8 | 0 [-0.9, 0.9] |
| Trucks still here at the end | 2.2 | 2.4 | +0.2 [-0.3, 0.7] | 2.2 | 2.2 | 0 [-0.9, 0.9] |
| Truck visit (`truckTurnaroundS`) | 454 s | 455 s | +1 [-5, 6] | 822 s | 867 s | +44 [-17, 106] |

With five shuttles the train of six seeds was ready at the same second under both rules. Of the other four, one was ready 708 s earlier,
two 287 s and 221 s earlier, and one 32 s later. With two shuttles every seed moved, from 301 s later to 217 s earlier. No train came late to its track, so no deadline moved.

## Verdict

**No difference shown, so the default stays.** With five shuttles the gradual rule costs the trucks nothing that can be measured, and its
gain for the train rests on one seed. With two shuttles a truck's visit takes 1.8 times as long, and there the gradual rule points the wrong
way: no gain for the train, and perhaps longer truck visits (the guard of 5 % is uncertain). A likely reason is that the
slowed reach stackers, more than the shuttles, decide when the train is ready: it was ready no later with two shuttles than with five. This
trial does not prove that.

What it does not show: a day with several trains at once, a busier gate, or a train that really runs late.
