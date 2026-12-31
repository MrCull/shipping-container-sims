# Exceptions, empties, inspections and weighing

[Start here](../README.md) · [Numbered sources](../sources/Index.md) · 31 December 2026

| Cargo or event | Behaviour to model |
|---|---|
| Reefer | Allocate powered slot, connect, monitor, disconnect before relocation, reconnect if still stored. Track disconnected minutes and plug occupancy independently. A five-high yard does not guarantee five powered tiers |
| Empty | Route to line/type-compatible pool or park. The historical map shows separate twistlock preparation and numbered strike zones served by a forklift. Queue outside the active lift envelope. A dual ticket can combine an empty and a full move [2,5] |
| Out-of-gauge (OOG) | Route to special handling, waiting bay and controlled lift area. Check overhang, equipment and exclusion space. Keep unsupported units outside ordinary ASC cells. Direct-to-vessel truck-to-STS delivery is a specific exception [5 to 7] |
| Dangerous goods | Represent declarations, accepted classes, prohibited combinations, segregated slots and time limits as external policy inputs. No London-specific distance matrix was verified |
| Inspection hold | Prevent collection or onward release. Retrieve to cassette, take to the appropriate facility, queue, inspect, then return to storage or approved onward move. Inspection completion and authority release are distinct events |
| Failed OCR, wrong box, blocked trailer, breakdown | Stop only affected resources, retain custody, queue an intervention, then retry or replan. Include a finite operator pool as a sensitivity case |

**Border facilities.** The historic guide describes a 200,000 sq ft complex, 22 border inspection bays and eight customs examination bays [3]. Treat these as separate legacy capacities. Do not derive a current inspection rate or category split from them. The cassette design allows doors to open at inspection docks [8].

**Export verified gross mass (VGM).** The operator describes shipper-provided or terminal-determined weights via CNS Compass and carrier load cells [7]. Its fallback uses terminal weight when shipper data remains absent 24 hours before expected arrival, or when the discrepancy exceeds the larger of 900 kg and 5%. Retain measurement source and timestamp. Where the normal road flow bypasses carriers, leave the actual measurement event configurable pending confirmation. Never create a fictitious gate shuttle just to weigh a box. Block vessel load without a valid required weight. Direct deliveries and oversized cargo have separate arrangements [6,7].
