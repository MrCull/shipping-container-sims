# Operational and visual acceptance tests

[Start here](../README.md) · [Numbered sources](../sources/Index.md) · 31 December 2026

1. **Road import.** A buried 40 ft import triggers valid rehandles and goes directly onto the HGV. No landside SHC job. Exit once, release two TEU of storage.
2. **Dual visit.** Drop an export at one block and collect elsewhere. Block the second bay temporarily. The visit waits without retaining the first bay or claiming a second gate admission.
3. **Twin discharge.** Two 20s share one longitudinal lane, then go to different blocks. Removing the first must leave the second half occupied. One STS cycle, two boxes, two TEU.
4. **Landside contention.** A cassette and truck request the same service position. Only one reservation succeeds. A broken safety interlock prevents truck service until explicitly cleared.
5. **Detachable buffer.** Delay the train. The tractor leaves the loaded platform and performs another move. The first box remains on its original platform until the RMG picks it.
6. **Rail geography.** Simultaneous east and west jobs use different handlers. Two east RMGs cannot pass through each other. A blocked track does not stop an unrelated free track.
7. **Inspection.** Held reefer is unavailable to gate and train. Track disconnected time through inspection and reconnection. Release does not duplicate or teleport the box.
8. **Resource exhaustion.** All destination stands occupied. No tractor departs for a nonexistent slot. Freeing a stand resumes eligible work. Empty cassette repositioning cannot starve indefinitely.
9. **Missed train.** Remove a late box from the loading list, preserve its location and release wagon reservation. Check weight, slot capacity and single-stack rules on every departure.
10. **Regression.** Run existing TTI goldens unchanged where compatible, deterministic replay and save/restore with a coupled frame. Verify worker deltas, browser picking, camera extent, vehicle clearance and full-day performance. Report approximations that remain.

11. **Geography.** From the river looking inland B4 is on the left and B1 on the right. Shell Haven lies beyond B1. Turn toward Kent and check that water reaches a low marsh bank, with no Gibraltar rock or container terminal opposite.
12. **Phase transition.** Toggle B5 construction and western rail expansion separately. Scenery alone must not create working capacity.
13. **Asset replacement.** At each detail level compare the procedural landmark and its loaded model. No duplicated buildings, floating quay, clipped rail crane or residual TTI scenery after switching profiles.
14. **Charge queue.** Run the same seed with two and eight concurrent sessions. Confirm the electric subset remains in the carrier total and no incompatible unit uses a charger.
15. **Tide.** At two water levels check vessel contact with water, fender clearance, exposed mud width and jetty piles. Tide visuals must not silently change cargo physics.
