# TTI Algeciras 2028 (#601): plan and handover

Branch `claude/project-thread-prs97e`. Ticket #601 says what must be true; this file says what was decided, what is done and what is next.
Update it with every push. Delete it when the ticket closes.

## Decisions

- **Way out:** a new optional `landside.gate.outAt: 'far-end'`. The one truck road runs on past the last block to the out lanes there: no
  outbound road and no turning loop. Absent = today's layout, so old event logs stay the same. London Gateway can use it too.
  With the truck area beside the gate the setting has no effect (the road ends at the area).
- **Where trucks vanish:** at the Isla Verde road, straight out from the out lanes. Driving off south along it would cross the trucks coming in.
- **Trains:** a first version without them, said on the start screen. They follow with #600.
- **Days:** today's ships, trucks and yard, without `trains` and `landShuttles`.
- **Racks:** 14 in the six new blocks (2, 2, 2, 2, 3, 3) = 896 places, for the published "some 900".

## Steps

- [ ] 1. Engine: `outAt`, graph, tests
- [ ] 2. Drawing: two gates, road, masts, wear, picking, plan, cameras, trees off the way out
- [ ] 3. Layout, days, texts, "planned" and assumed figures on the start screen, own start date
- [ ] 4. Pictures, look at it by day
- [ ] 5. Crane plan pace, comparison with today over 8 paired seeds, report
- [ ] 6. Docs, `pnpm run verify`, PR ready
- [ ] 7. Trains (#600): separate PR

## Notes for whoever goes on

(none yet)
