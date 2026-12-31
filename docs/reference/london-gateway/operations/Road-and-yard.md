# Yard, direct HGV exchange and gate

[Start here](../README.md) · [Numbered sources](../sources/Index.md) · 31 December 2026

## Stack behaviour

Two ASCs share each module, one normally towards the quay and one towards the road. For a first model assume equal-height non-passing gantries and a protected separation distance. Use common storage accessible from either end, with optional handoff via an intermediate slot. Crossing capability, fixed split points and exact internal priority rules were not established. [2 to 4]

For a first yard policy, store near the likely next service end, penalise predicted rehandles and travel, keep free dig slots, and avoid overloading a single busy landside ASC. A container close to the waterside is convenient on discharge but expensive for an imminent truck. Use booked collection and train deadlines when known. An advance dig may remain valuable even if the truck is late. Cancel the truck's bay reservation separately from the physical dig.

## Truck visit from booking to exit

The VBS is mandatory for road collection and delivery [6]. The illustrated guide documents a six-bay layout and the following interaction [3,5]. Apply six across all 39 as an extrapolation, yielding 234 nominal bay positions, **not** 234 parallel crane moves. Confirm how many positions can be occupied by cassettes and whether Berth 4 differs.

1. **Before arrival.** Link appointment, vehicle, driver and ordered transactions. For pickups check identity, physical availability, release and restrictions. Reserve feasible capacity at the target module, not just gate throughput. The operator describes preparing boxes before a booking and allowing some within-hour manual bookings [4].
2. **Gate-in.** OCR portal, pre-gate, main gate, then route ticket. Route unidentified, mismatched or blocked visits to an exception state. If the module cannot accept the visit, hold in the call-forward zone (CFZ) until called by registration.
3. **Approach.** Follow the landside road to the ticketed module. The guide allows the driver to select an available bay there. Reverse trailer between markers, cab facing out. A simulator may reserve a bay at final approach to prevent races.
4. **Check-in.** Driver prepares twistlocks for delivery, identifies left/right bay at the pedestal, confirms readiness and waits in the cab until summoned. A lamp and audible cue call the driver back to the pedestal.
5. **Protected lift.** Presence confirmation, clear light curtain and trailer alignment enable the move. Scanning guides the spreader. If an interlock fails, stop progress and request correction or remote assistance. Do not release the truck just because the crane reached its trolley coordinate.
6. **Delivery.** Landside ASC lifts from trailer and stores the export. **Collection.** ASC digs if necessary and places the import directly on the chassis. Release after clearance and completion checks, then secure the load as applicable.
7. **Next job.** A dual visit might drop at one module and collect at a different one, or visit an empty park. Reuse the visit ID with distinct move IDs. Complete outbound checks and OCR once.

A useful visit sequence is booked → gate queue → verified → held or called → reversing → checked in → lift enabled → working → clear → next stop or exit. Separate driver readiness, bay occupation and crane ownership. A held truck must not indefinitely lock an ASC. Model this as simulation logic, not live driver instructions.

See [special cargo](Special-cargo.md) for the separate empty park and exception routes.
