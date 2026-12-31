# Trucks served beside the gate (ENGINE_VERSION 0.89.0 to 0.92.0)

**Question.** At the real TTI Algeciras, trucks do not drive to the yard blocks. They are served in a handover area beside the gate by shuttle carriers, which run the boxes to and from ground places at the landside end of the blocks. What changes when the twin does the same (#577)?

**Change.** TTI presets only: `landside.handover` with 8 truck places. The 23 shuttle carriers are split: 18 for ships and 5 for trucks, on the peak day 15 and 8. The peak day takes at most 90 bookings an hour.

| | Published for TTI in 2022 | In the twin |
|---|---|---|
| Truck places beside the gate | 8 (6 before) | 8 |
| Shuttle carriers for trucks | 4 in the morning, 5 in the afternoon | 5; 8 on the peak day [assumed] |
| Bookings an hour on the peak day | not published | 90 [assumed] |

Source: `knowledge-base/dk_ops__rail_container_trains.md`, section 4.

## Before and after

24 hours, seeds 1 to 8, differences paired by seed with 95 % confidence intervals. The invariants were off in these runs; `tests/gate-handover.test.ts` runs the same area with them on.

**TTI Algeciras, normal day**

| KPI | Before | After | Difference |
|---|---|---|---|
| Truck visit, gate in to gate out | 522 s | 374 s | -148 +/- 10 s |
| 1 truck in 20 takes longer than | 865 s | 785 s | -79 +/- 53 s |
| Wait in front of the gate | 18 s | 22 s | +4 +/- 4 s |
| Trucks served | 487 | 489 | +3 +/- 25 |
| Quay crane moves | 3,095 | 3,117 | +22 +/- 49 |

**TTI Algeciras, peak day.** "Before, capped" is the old way of serving trucks with the new cap on bookings, so the last column shows the handover area alone.

| KPI | Before | Before, capped | After | After against before | After against capped |
|---|---|---|---|---|---|
| Truck visit, gate in to gate out | 574 s | 522 s | 415 s | -159 +/- 19 s | -107 +/- 10 s |
| 1 truck in 20 takes longer than | 1,258 s | 928 s | 833 s | -425 +/- 124 s | -95 +/- 29 s |
| Wait in front of the gate | 189 s | 72 s | 166 s | -23 +/- 47 s | +93 +/- 58 s |
| Longest queue at the gate, mean of the seeds | 39 | 10 | 21 | -18 +/- 5 | +11 +/- 8 |
| Trucks served | 1,603 | 1,236 | 1,241 | -362 +/- 4 | +5 +/- 2 |
| Quay crane moves | 3,647 | 3,656 | 3,648 | +1 +/- 29 | -8 +/- 37 |

- **Truck visits are 1.8 to 2.7 minutes shorter.** A truck waits for a carrier and one box, no longer for a particular yard crane.
- **Ships do not notice.** Quay cranes make the same number of moves with 18 or 15 shuttle carriers as with 23.
- **The cap costs about 360 trucks a day.** They ask for a time that is full and are turned away. 8 places cannot serve the 216 trucks an hour that came at the busiest time before.
- **On the peak day the queue moves to the gate.** 90 trucks an hour is close to what 8 places can serve, so when several blocks have to dig, trucks wait outside for a free place. The visit and the wait together are 37 +/- 62 s shorter than with the cap alone, so within the noise.

## What else was tried on the peak day

Differences against 15 and 8 carriers with 8 places, paired by seed.

| Carriers for ships and trucks | Places | Seeds | Visit | Wait in front of the gate | Longest queue |
|---|---|---|---|---|---|
| 17 and 6 | 8 | 8 | -2 +/- 11 s | -33 +/- 44 s | -4 +/- 5 |
| 15 and 8 | 10 | 4 | -57 +/- 48 s | -88 +/- 115 s | -8 +/- 15 |
| 15 and 8 | 12 | 4 | -66 +/- 22 s | -96 +/- 110 s | -10 +/- 13 |

Two more places help more than two more carriers. The presets keep the published 8 places. They keep 8 carriers for trucks too, although 6 do as well, because the trains of #564 will share them.

## What had to change with it

- **Digging starts at the gate.** The block begins to dig a truck's box out once the truck is through the gate, not when it stands in its place.
- **Room is promised later.** Every truck inside the gate used to hold room for the boxes above its own. In a nearly full yard all blocks could then promise more than they had, and the digging stopped for good. Now a truck holds that room once it has a place or its digging has begun.
- **One way in and out per place.** Carriers and trucks never cross: carriers come from the yard side, trucks from the gate side.

## More trucks on the peak day (ENGINE_VERSION 0.92.0)

**Question.** The cap turned about 370 of the day's 1,625 trucks away. What fills the 8 places?

**What was found.** A truck that brings a box stands in its place for 40 s, one that collects a box for 5 to 8 minutes. The block set the box out only once the truck had its place, and dug only once it was through the gate.

**Change.**

- `landside.handover.fetchAhead` (both TTI presets): the block starts on the box when the truck arrives at the gate, and sets it out on a pad while it keeps two others free.
- `landside.appointments.moveWithinS` (peak day, 4 hours [assumed]): a truck whose time is full gets the nearest time with room.
- The peak day takes 104 bookings an hour, before 90 [assumed].

First 12 hours with the trains of #564, differences paired by seed with 95 % confidence intervals.

**Peak day,** seeds 1 to 6

| KPI | Before | After | Difference |
|---|---|---|---|
| Trucks served | 936 | 1,178 | +242 +/- 2 |
| Truck visit, arrival to gate out | 697 s | 618 s | -79 +/- 68 s |
| Longest queue at the gate, mean of the seeds | 16 | 18 | +2 +/- 6 |
| Quay crane moves | 2,068 | 2,048 | -19 +/- 53 |

In the booking plan of 24 hours 102 trucks are turned away, before 372. They ask for the first two hours, when every time within 4 hours is full.

**Normal day,** seeds 1 to 4, `fetchAhead` alone: a visit takes 475 s, before 575 s.

**Other caps,** seeds 1 to 3, with `fetchAhead` and `moveWithinS`

| Bookings an hour | Trucks served | Visit | Longest queue |
|---|---|---|---|
| 90 | 1,067 | 548 s | 11 |
| 104 | 1,179 | 631 s | 16 |
| 120 | 1,275 | 845 s | 36 |

**A nearly full yard can still jam.** One block of two bays, 75 % full, with five trucks at once (`tests/gate-handover.test.ts`): 16 of 60 seeds stop for good without `fetchAhead`, 4 of 60 with it. No TTI run did.
