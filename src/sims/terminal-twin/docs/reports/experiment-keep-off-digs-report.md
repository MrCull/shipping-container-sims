# Experiment: keep new boxes off a stack being dug out for a ship (#657)

Measured against ENGINE_VERSION 0.100.0, on main at 328fc73c plus the change of #657. How to read it: [../experiments.md](../experiments.md).

## Question

While a yard crane moves the boxes off one that a ship wants, a new box can be put on the same stack and has to be moved as well. With
`yard.avoidDigs` it goes to another legal place in the block when there is one. Does that save rehandles, and what does it cost in crane
travel, waiting and work done?

## Run

```
pnpm run tt:experiment src/sims/terminal-twin/experiments/keep-off-digs.json --out /tmp/keep-off-digs --yes
```

- "TTI Algeciras baseline", 2 configs x 8 seeds (1 to 8), no warm-up, the first 8 h. 16 of 16 runs valid, 0 invariant violations. About 5 min
  with two runs at a time.
- The second trial is the same file with `"yardStart": { "targetPct": 80 }` added to both patches, for a fuller yard.
- Trucks come by appointment in both configs, so the two runs of a seed get the same trucks.

## It hardly ever has anything to do

| | Shipped day | Yard filled to 80 % |
|---|---|---|
| Boxes stacked in 8 h, per run | 682 to 724 | 675 to 723 |
| Boxes that went elsewhere for a dig, per run | 0 to 5 (16 in all eight runs) | 0 to 2 (6 in all eight runs) |
| Boxes with no other place | 0 | 0 |

One new box in about 350 was moved on the shipped day, and one in about 900 in the fuller yard. Two things already keep most boxes off a dig. The stack
is closed while a box on it waits for its crane, and the usual rule seldom picks that one stack among the hundreds of a TTI block.

## Result

Mean over the seeds; the difference is on minus off with its 95 % interval.

| | Shipped day: off | on | Difference | 80 %: off | on | Difference |
|---|---|---|---|---|---|---|
| Rehandles per productive move | 0.544 | 0.541 | -0.003 [-0.009, 0.003] | 0.594 | 0.595 | +0.001 [-0.011, 0.013] |
| Quay crane moves done | 961.5 | 958.9 | -2.6 [-7.9, 2.6] | 956.3 | 957.5 | +1.3 [-9.6, 12.1] |
| Quay cranes waiting on shuttles and yard, all together (`stsBoxWaitS`) | 11,569 s | 11,802 s | +233 [-466, 933] | 12,440 s | 12,125 s | -315 [-1,623, 994] |
| Yard crane driving, all together (`ascGantryM`) | 260.5 km | 260.0 km | -0.5 [-3.3, 2.3] | 269.8 km | 271.0 km | +1.2 [-0.4, 2.8] |
| Truck visit (`truckTurnaroundS`) | 455 s | 456 s | +1 [-8, 10] | 474 s | 475 s | +1 [-4, 6] |

A seed where no box was moved ends with the same figures on both sides. Where one or two boxes were moved, the rest of the run takes another course: single seeds in the
fuller yard ended 39 rehandles lower and 38 higher. That is chance, far more than one box can save or cost.

## Verdict

**No difference shown, so it stays off by default.** The guard on work done held in both trials. The guard on the quay cranes' wait is uncertain in
both, and the one on driving in the fuller yard: their intervals are wider than the limits of 2 % and 1 %, so an effect of that size is not ruled out.

What it does not show: a small terminal with few stacks per block, where a dig is more often the nearest place. In the test scenario of
`tests/avoid-digs.test.ts` (one block of 8 bays, 3 high, one ship unloading while another loads) it moved 10 of the 60 boxes.
