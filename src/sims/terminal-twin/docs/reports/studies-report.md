# What-if studies: first results (ENGINE_VERSION 0.100.0)

Measured with the three studies of #663, #664 and #665. How they work and what the words mean: [../studies.md](../studies.md). Every
outcome here is this simulator's own. Nothing was held against a real terminal.

## Five quay cranes against four on London Gateway's largest ship (#663)

The [London Gateway report](london-gateway-report.md) (engine 0.94.0) found four cranes quicker: 22.7 h against 26.8 h with the ship
alone, and a ship gets at most four there since. **On engine 0.100.0 it is mostly the other way round.**

The largest ship (V001) with its limit raised to five on a copy of the scenario, against a split over four of the same cranes. The
presets keep their limit of four. Times are hours from the start of the run to the end of the ship's last work package.

| Day | Ships | Seed | 5 cranes | 4 cranes | Four is later by | Cranes waiting for each other, 5 / 4 |
|---|---|---|---|---|---|---|
| normal | V001 alone | 1 | 16.6 | 18.5 | 1 h 57 min | 3.3 h / 0.1 h |
| normal | V001 alone | 2 | 21.6 | 21.2 | 19 min **earlier** | 11.0 h / 5.4 h |
| normal | V001 alone | 3 | 17.3 | 21.4 | 4 h 02 min | 5.1 h / 6.4 h |
| peak | V001 alone | 1 | 21.6 | 23.9 | 2 h 18 min | 6.5 h / 0.1 h |
| peak | V001 alone | 2 | 19.8 | 23.6 | 3 h 50 min | 2.5 h / 0 h |
| peak | V001 alone | 3 | 22.1 | 24.1 | 2 h 00 min | 8.6 h / 0.1 h |
| normal | all four ships, trucks and trains | 1 | 19.9 | 21.5 | 1 h 32 min | 6.5 h / 0.1 h |
| peak | all five ships, trucks and trains | 1 | 25.2 | 27.9 | 2 h 46 min | 5.1 h / 0.1 h |

- **Normal day, alone, three pairs**: four cranes are 1 h 53 min later on average, 95% interval from 7 h 17 min later to 3 h 31 min
  earlier. That shows no clear difference. **Peak day, alone, three pairs**: 2 h 43 min later, interval 16 min to 5 h 09 min later.
- In the full normal day all four ships leave later with four cranes on V001, by 1 to 92 minutes. In the full peak day V001, V002 and
  V005 leave 32 min to 2 h 46 min later, and V003 and V004 leave 25 min and 1 h 56 min earlier. The trucks come at random there and
  were not the same in both runs, so the verdict is `other-trucks`: these two rows prove nothing by themselves.
- *Added 2 January 2027:* every run of this study now gets the same trucks, and that verdict is gone. The two rows were not run again.
- The fifth crane still waits a great deal. The worst is between two cranes at bays 1 and 3, or 2 and 3: one stands still for hours
  for the other, 8 h 15 min on normal seed 2, which is the one where four cranes win.
- The estimates, nominal at this terminal, are 24 minutes to 5 h 27 min too early with five cranes.

So the limit of four deserves another look, with more seeds, before anyone changes it. This PR does not.

```
pnpm run tt:study cranes --only fewer-cranes --fixture <copy of the scenario> --vessel V001 --seeds 1,2,3 --json out.json
```

The copy: the preset's scenario with `maxSts: 5` on V001. Alone also means: no other ships, no trucks, no trains, no transshipment,
arrival at 0 and the end at its departure. Runtime: 80 to 120 s a pair alone, 9 minutes for the pair of full normal days and 24 for the peak days.

## One yard crane stops for half an hour on TTI's peak day (#664)

"TTI Algeciras, peak day" (booked trucks), seed 99. The waterside crane of block B05 is asked to stop after an hour and stands still
from 1:01:18 to 1:31:18. Measured to 2:30:00. One run of each, about a minute in all.

| Since the stop was asked for | As it is | Crane stops | Stops, boxes go elsewhere |
|---|---|---|---|
| Ship moves done | 347 | 345 | 345 |
| Extra waiting in the yard (job-minutes) | 0 | 174 | 87 |
| Other crane of B05 blocked | 0 min | 15 min | 0 min |
| Truck visit, 95% are shorter | 24.0 min | 22.5 min | 22.7 min |
| Queue back to normal after the repair | | 33 min | 44 min |

- The stop costs the ships two moves of 347: one block of sixteen takes little of the work.
- Sending 71 boxes elsewhere halves the extra waiting, but the queue takes 11 minutes **longer** to be back to normal. More waiting
  saved and a later recovery are both true: look at both.
- Truck visits came out a little shorter with the stop. Why was not looked into. One seed, one crane, one moment: no general rule.

```
pnpm run tt:study outage --preset "TTI Algeciras, peak day" --asc B05-ASC1 --at 3600 --horizon 9000 --json o.json
```

## How far off the finish forecasts are (#665)

TTI Algeciras today at 0.3 of its moves, normal day and peak day. For each: 5 made-up days to learn the usual rate, 20 to learn the errors
and 10 others to judge, every day with its own ships' sizes and arrival times. Errors are outcome minus forecast, in minutes: below 0
means the ship was done **earlier** than forecast.

| Day | Forecast made | By | Ships | Middle error | Middle size | Inside the 80% range | Width | Score |
|---|---|---|---|---|---|---|---|---|
| normal | when it gets its cranes | crane plan | 40 | -16 | 16 | 75% | 46 | 84 |
| normal | when it gets its cranes | usual rate | 38 | -3 | 10 | 87% | 41 | 57 |
| normal | an hour later | crane plan | 40 | -12 | 14 | 68% | 41 | 84 |
| normal | an hour later | usual rate | 38 | +3 | 9 | 84% | 38 | 50 |
| peak | when it gets its cranes | crane plan | 44 | -23 | 27 | 82% | 61 | 87 |
| peak | when it gets its cranes | usual rate | 44 | -4 | 17 | 86% | 69 | 82 |
| peak | an hour later | crane plan | 44 | -21 | 22 | 89% | 49 | 60 |
| peak | an hour later | usual rate | 44 | -9 | 13 | 93% | 60 | 64 |

- **The crane plan is too careful here**: ships are done about 20 minutes earlier than it says. Its pace was measured at full volume
  (`TTI_PLAN_PACE`), and these days have a third of the moves. That is the likely reason, and it was not tested.
- **The plain rate beats it**: moves still to do at the pace of earlier ships is closer for 25 of 38 ships on normal days and for 27 of 44
  on peak days, by 7 to 9 minutes on average. It was learned from days like the ones it is judged on, which the plan's pace was not.
- **An hour later is better**: the error is 3 minutes smaller on normal days (30 of 40 ships closer) and 5 on peak days (28 of 44).
- The plan's 80% range held 68% to 89% of the ships. Ships of one day are not independent: this is 10 days, not 40 ships.
- On the peak days 3 ships of the test days were not finished when the run ended and 3 got no cranes at all. They are counted and not in
  the errors, so the peak figures look somewhat better than they are.
- This says nothing of the full day, where the cranes get in each other's way more, or of London Gateway, whose estimates are nominal.

```
pnpm run tt:study forecast --preset "TTI Algeciras baseline" --moves-scale 0.3 --days 5,20,10 --json normal.json
pnpm run tt:study forecast --preset "TTI Algeciras, peak day" --moves-scale 0.3 --days 5,20,10 --json peak.json
```

Each JSON file has the split by day, the rates, the offsets and every ship. Runtime: 15 minutes for the normal days and 45 for the peak days, next
to other work.

### London Gateway in a browser (2 January 2027)

Normal day, 1 day to learn the rate and 2 to judge, run from the app in headless Chromium (#685): finished in 8 min 6 s, the page at
about 2.5 GB. All 8 ships were done later than the crane plan first said: the middle one 1 h 46 min, the worst about 13 h. The
usual rate was off the other way, by 2 h 22 min for the middle ship, but it was learned from one day. Two days judge nothing finely.

## Limits

- Few seeds for the cranes, one run for the outage.
- Forecast days are made up from one scenario at 0.3 of its moves, and vary only in call sizes and arrival times.
- No comparison with recorded shifts: there is no such data. A shift file can be judged, but no run can start from its inventory.
