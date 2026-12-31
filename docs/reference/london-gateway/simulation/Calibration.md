# Synthetic trials and calibration

[Start here](../README.md) · [Numbered sources](../sources/Index.md) · 31 December 2026

## Trial inputs, deliberately synthetic

Use these to expose bugs, not to claim London productivity. Numbers here can be replaced without changing the research.

| Trial | Inputs | Question |
|---|---|---|
| Tiny deterministic | 2 blocks, 2 ASCs each, 1 STS, 2 SHCs, 1 HGV, 1 tractor, 2 cassettes, 1 working rail track and 1 RMG | Can road and rail compete for the same landside ASC without corrupting custody? |
| Working day | Four-berth inventory, 60% starting fill, 10% free dig reserve, tentative 45% import / 45% export / 10% transshipment by unique box journey, 6 in + 6 out gate lanes | Does the gate or the busiest module cause the queue? Vary the split and flow mix |
| Rail contention | 2 simultaneous eastern trains, 1 western train. Start each with 20 flat-60 proxy wagons and 24 inbound and 24 outbound mixed boxes as below | Can concurrent services share RMGs and platforms? |
| Peak and disruption | 75% fill, double the appointment rate for an hour, one failed ASC, one unavailable RMG, a late train and delayed return of empty platforms | Does the system recover and do queues remain bounded after the disruption? |

For a 20-wagon flat-60 test use **16 × 40 ft plus 8 × 20 ft per direction**, placing one 20 alongside eight of the 40s if wagon pins and weights permit. This is 24 boxes, 40 TEU, with room for alternatives. A theoretical 60 TEU of length does not imply 30 separate 40 ft slots. Validate each wagon, not just total TEU.

## Calibration and monitoring

- At 3.0 million TEU per 365 days the reference is about 8,219 TEU/day. At an assumed 1.65 TEU per box handling this is about 4,981 waterside box handlings/day. At 12 active STS on average that implies 17.3 box handlings per active crane-hour. This is a check on assumptions, not a measured cycle speed.
- For a balanced daily demand test, let unique box journeys be N and transshipment fraction t. Waterside handlings ≈ N × (1 + t), inland handlings ≈ N × (1 − t). At t = 10% the example gives about 4,075 inland box handlings/day. At a trial 25% inland rail share that leaves about 3,057 road moves. With 20% dual visits averaging 1.2 moves per visit, about 2,547 visits/day, or 106/hour averaged across 24 hours. These depend on the denominator, empty movements and inventory change. Generate one linked demand ledger so the truck and train generators cannot book the same import.
- Compare measured average truck turn with the published 45 minutes, recording both gate-in to gate-out and total time including external queues. Also report median and 95th percentile by module, CFZ waits, exceptions and single versus dual visits.
- Record STS productive cycles, boxes, TEU, starvation and blocked backreach time. Track SHC empty kilometres, battery queue, WTP dwell, ASC interference, rehandles, powered-slot utilisation, empty park occupancy, cassette utilisation, empty returns, train ready time and missed connections.
- Start with existing engine velocities and acceleration profiles where compatible. No authoritative London-specific cycle distributions were found. Vary travel and dwell separately by ±20% before fitting a bottleneck. Keep scenario seeds fixed for paired comparisons.

## Timing sensitivity

The 106 visits/hour example assumes a continuous day. For a shorter operating window integrate the arrival profile over open hours, then renormalise. Test 75%, 100% and 125% of trial demand. Compare discharge throughput and inland deliveries over a steady-state interval after warm-up. Track variation in total yard inventory so a busy day clearing yesterday’s imports is not mistaken for a sustainable annual rate.
