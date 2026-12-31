# Vessels, cranes and shuttles

[Start here](../README.md) · [Numbered sources](../sources/Index.md) · 31 December 2026

**Published operating envelope.** The original ZPMC cranes reached about 70 m from the quay line. Cranes 9 to 12 had remote capability, and the guide describes crane OCR and driver-operated shuttles. It does not establish a driverless fleet. Berth 4 is described as all-electric. Historical 25 m/s wind capability is a design reference, not a universal operational stop rule. [1,3,14]

## Import discharge (proposed event sequence based on [3])

1. Allocate an along-quay interval for ship length plus clearances, moor, assign a non-crossing STS gang and select bay work. Respect hatch, lashing and deck-before-hold dependencies.
2. Before starting a lift, reserve enough compatible ground footprint in the backreach. Keep hatch covers, lashing activity and container lanes mutually exclusive where their envelopes intersect.
3. Complete ship pick, trolley, lower, unlock and confirm box IDs. Only then does the STS release the ground job to the carrier pool. The STS can start another cycle while free positions remain.
4. A carrier straddles the grounded box, lifts it, travels to a free waterside transfer position (WTP), sets down and clears. Reserve the destination before committing a vehicle to an unbuffered move.
5. The waterside ASC retrieves after clearance, moves along the block and stores at a compatible position. Record actual location, any holds and the next destination. The SHC is already free.
6. For import collection the landside ASC retrieves the box. For transshipment the waterside ASC brings it back to a WTP for the onward vessel. No gate visit is generated for transshipment.

## Export load

Plan backwards from vessel bay, cutoff and crane sequence. Retrieve or pre-marshall export boxes in time, reserving WTP, carrier and STS staging space. A carrier places the box at the receiving crane's backreach. Confirm box, vessel, bay and load approval before ship loading. Maintain deck/hold order and hatch closure. Pair an outbound leg with a discharge return where the itinerary and deadlines permit. Do not assume every trip can be paired.

| Lift mode | Footprint and handling rule for the sim |
|---|---|
| Single 20, 40 or high cube | One box, correct spreader length and vertical clearance |
| Twin 20 | Two distinct IDs end-to-end on one 40 ft line. Reserve both halves together. For single-box SHCs, allow two sequential pickups from that lane |
| Tandem 40 | Two parallel 40 ft footprints. Reserve both before lowering. Two downstream jobs unless one verified machine can carry the combined load |
| Quad 20 | Two parallel tandem footprints, each containing an end-to-end pair. Retain four IDs, four destinations and individual weights |

The STS lift modes are documented [1,3]. Ground pattern and downstream split above are **Sim**. No public evidence established the precise separation process, twin-capable carrier count, or use frequency. Check total and per-spreader limits, matching heights, adjacent vessel cells and load balance. An 80 t STS capability does not propagate to an ASC, SHC or wagon. Default to supported single/twin modes and leave the others off until intermediate custody works. Count crane cycles, boxes and TEU separately.

**Charging history.** Kalmar confirms 21 electric straddles including 12 with megawatt interfaces [12]. DP World reported two FastCharge stations, up to four hours' running and 45 minutes to charge in its 2025 order announcement [13]. The older guide's six-minute opportunity-charge trial involved different hardware. Use separate equipment power profiles. See the updated evidence below. A useful stress check is 21 × 0.75 / 4.75 ≈ 3.32 continuously occupied chargers if all 21 followed that conservative cycle around the clock. Two historical stations alone cannot support that assumption. Model shift breaks, other chargers or lower utilisation explicitly. Never infer today's charger count from that calculation.

## Charging update

The 2024 project documents identify **eight liquid-cooled charging dispensers** for an initial group of eight electric carriers. The operator reports a 550 kW power unit, whereas the supplier reports eight 500 kW units [38,39]. Both describe 500 A continuous charging and approximately 45 minutes for a full charge. The two FastCharge stations in [13] are a different reporting unit. There is no reliable basis to sum them to ten or assume simultaneous full output at all dispensers.

Represent dispenser, physical parking bay, electrical supply group and connector compatibility independently. For a trial, use eight visible dispensers and compare two, four and eight concurrent sessions. Apply the earlier queue calculation only to the assumed duty cycle. Log state of charge and downtime, keeping the electric subset within the total carrier population.
