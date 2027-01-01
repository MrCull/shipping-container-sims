# London Gateway: measured geometry and operating facts

Added to the pack on 31 December 2026 for #602. Where it differs from the pack, this file is the better source.
Checked a second time: two block groups, 10 rows, 6 truck places and 4 waterside lanes on enlarged parts of the picture, the crane
orders, the reach of the new quay cranes, the Gemini rotations, and the train counts of 2018, 2024 and 2025. The rest was read once.

**World X of the twin** (+X to the left, looking inland) = 1,677.5 less `u`. That puts the measured west end at 1,690 and the
east end 11 m from 0.

Compiled 31 December 2026. Tags: published, measured from map, derived, not found.

## Method for "measured from map"

- Main image: Esri World Imagery (source Vantor, GE01 satellite), capture date 6 August 2025, 0.46 m resolution, stated absolute accuracy 8.5 m. Tile level 19. Berth 4 and its yard are complete in it. Metadata: https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer
- Resampled to quay axes. Origin (u=0, v=0): the south-west corner of OpenStreetMap way 1242571790 (quay crane area), 51.5019438 N, 0.4815354 E. u runs along the quay to the east on true bearing 79.64 deg, v runs inland on bearing 349.64 deg. Metres.
- Quay face is at v = -2.7. Subtract that to get distance from the quay face (add 2.7 m to v).
- Relative error: about 1 m for ground markings, 1 to 3 m for the tops of tall things (the satellite looked at an angle). Pitches come from autocorrelation over the whole bank and are good to about 0.1 m.
- OpenStreetMap via Overpass (database time 2026-12-31T12:24Z, ODbL). OSM holds NO yard blocks or ASC rails. It does hold quay crane area, rail tracks, roads and gate buildings.
- Environment Agency 1 m LiDAR would have given heights, but the service answered 429 twice.
- The image is for measuring only. Do not ship it.

## Overall plan

| Item | Value |
|---|---|
| Quay face, west to east | u -12.5 to 1666, so 1,679 m (published 1,690 m) |
| Quay west end | (51.501895, 0.481372) |
| Quay east end | (51.504608, 0.505171) |
| Quay bearing | 79.6 deg true. Facing the river 169.6, facing inland 349.6 |
| STS rails | OSM: 36 m apart (v 0.6 and 36.6). Image: about 35.5 to 36 m. Waterside rail about 4 m from the quay face |
| Yard fence, waterside | v 113 (116 m from quay face) |
| Waterside pads | v 121 to 150 |
| Storage starts | v about 154 (about 156 m from quay face) |
| West bank | 9 blocks, u 29 to 345 |
| Gap | u 345 to 525 (180 m): block-stacked boxes at u 358 to 445, marked single stacks at u 460 to 485, a lane, trailer parking at u 505 to 520. Looks like an empties or OOG yard (inference) |
| East bank | 30 blocks, u 526 to 1612 |
| Workshop buildings east of the bank | u 1640 to 1700, v 170 to 320 (OSM way 500191354) |
| Gate canopy | u about -850 to -825, v 595 to 640 (OSM 500191339, 500191342) |
| Second small canopy with lanes | u about -490, v 550 to 575 (OSM 500191334) |
| Call-forward style truck park | u -720 to -590, v 580 to 630, two rows of angled lorries (inference on use) |
| Inspection sheds | u -100 to 35, v about 608; u -169 to -119 (OSM 500191337, 500191336) |
| Main terminal road | v about 540 at u -300 to 0; bends down to v about 455 to 465 at u 750 to 1250; curves round the east end |
| Oil jetty | platform u 1905 to 1950, v 0 to 15; mooring points u 1797 to 2070; trestle to shore at u 1905. Platform starts about 240 m east of the quay end, almost in line with the quay |

## Blocks

| Block (own label, west to east) | centre u | truck barrier v | storage v from, to | length m | approx 20 ft bays | centre of waterside end lat, lon |
|---|---|---|---|---|---|---|
| W1 | 45 | 500 | 154, 474 | 320 | 49 | 51.503373, 0.481777 |
| W2 | 80 | 500 | 154, 474 | 320 | 49 | 51.503431, 0.482281 |
| W3 | 116 | 500 | 154, 474 | 320 | 49 | 51.503488, 0.482785 |
| W4 | 151 | 500 | 154, 474 | 320 | 49 | 51.503546, 0.483289 |
| W5 | 187 | 499.5 | 154, 474 | 320 | 49 | 51.503603, 0.483793 |
| W6 | 222 | 493 | 154, 467 | 314 | 48 | 51.503661, 0.484297 |
| W7 | 258 | 486.5 | 154, 460 | 307 | 47 | 51.503718, 0.484801 |
| W8 | 294 | 480 | 154, 454 | 300 | 46 | 51.503775, 0.485305 |
| W9 | 329 | 480 | 154, 454 | 300 | 46 | 51.503833, 0.485809 |
| E1 | 544 | 447.5 | 154, 422 | 268 | 41 | 51.50418, 0.488856 |
| E2 | 580 | 441 | 154, 415 | 262 | 40 | 51.504238, 0.48936 |
| E3 | 615 | 428.5 | 154, 402 | 249 | 38 | 51.504295, 0.489864 |
| E4 | 651 | 428.5 | 154, 402 | 249 | 38 | 51.504353, 0.490368 |
| E5 | 686 | 428.5 | 154, 402 | 249 | 38 | 51.50441, 0.490872 |
| E6 | 722 | 422 | 154, 396 | 242 | 37 | 51.504468, 0.491376 |
| E7 | 757 | 422 | 154, 396 | 242 | 37 | 51.504525, 0.49188 |
| E8 | 793 | 422 | 154, 396 | 242 | 37 | 51.504583, 0.492384 |
| E9 | 828 | 422 | 154, 396 | 242 | 37 | 51.50464, 0.492889 |
| E10 | 874 | 422 | 154, 396 | 242 | 37 | 51.504714, 0.493534 |
| E11 | 910 | 422 | 154, 396 | 242 | 37 | 51.504771, 0.494038 |
| E12 | 945 | 422 | 154, 396 | 242 | 37 | 51.504829, 0.494542 |
| E13 | 981 | 422 | 154, 396 | 242 | 37 | 51.504886, 0.495046 |
| E14 | 1016 | 422 | 154, 396 | 242 | 37 | 51.504943, 0.495551 |
| E15 | 1052 | 422 | 154, 396 | 242 | 37 | 51.505001, 0.496055 |
| E16 | 1087 | 422 | 154, 396 | 242 | 37 | 51.505058, 0.496559 |
| E17 | 1123 | 422 | 154, 396 | 242 | 37 | 51.505116, 0.497063 |
| E18 | 1158 | 415 | 154, 389 | 236 | 36 | 51.505173, 0.497567 |
| E19 | 1194 | 415 | 154, 389 | 236 | 36 | 51.505231, 0.498071 |
| E20 | 1229 | 415 | 154, 389 | 236 | 36 | 51.505288, 0.498575 |
| E21 | 1276 | 414.5 | 154, 388 | 235 | 36 | 51.505363, 0.499235 |
| E22 | 1312 | 414.5 | 154, 388 | 235 | 36 | 51.505421, 0.499739 |
| E23 | 1347 | 414.5 | 154, 388 | 235 | 36 | 51.505478, 0.500243 |
| E24 | 1383 | 414.5 | 154, 388 | 235 | 36 | 51.505536, 0.500747 |
| E25 | 1418 | 414.5 | 154, 388 | 235 | 36 | 51.505593, 0.501251 |
| E26 | 1454 | 408 | 154, 382 | 228 | 35 | 51.505651, 0.501755 |
| E27 | 1489 | 401.5 | 154, 376 | 222 | 34 | 51.505708, 0.502259 |
| E28 | 1525 | 386 | 154, 360 | 206 | 32 | 51.505766, 0.502763 |
| E29 | 1560 | 380 | 154, 354 | 200 | 31 | 51.505823, 0.503267 |
| E30 | 1596 | 374 | 154, 348 | 194 | 30 | 51.505881, 0.503771 |

Sum 1521 bays x 10 rows = 15210 ground slots, x 5 high = 76050 TEU. Upper bound: reefer bays are longer (15.5 m per 40 ft against 13.05 m), so the true number is a little lower.

- E30's landside end is hidden under a crane: its length is an estimate from the step pattern. Block labels W1 to E30 are mine. The real module numbers were not established.
- Pitch repeats every 71.1 m per PAIR of blocks: 34.1 m and 37.1 m alternately (mean 35.55 m). Dark rail corridors between the pads are alternately about 6.5 m and 9 to 10 m wide. Two corridors in the east bank are about 10 m wider still (u 842 to 861, after E9, and u 1243 to 1264, after E20).
- Rows: 10 across, 2.85 m pitch, 28.5 m overall. Counted in 8 blocks. One block (E21) has 9 marked rows plus a pale strip where the tenth would be.
- ASC rail gauge: about 30 m (29.5 to 30.5), from rail-end buffers. Not published anywhere found.
- 20 ft bay pitch 6.5 m, 40 ft bay pitch 13.05 m, from painted slots in the empty block E21.

## Block ends

- Landside: 6 truck bays per block, 4.5 m pitch, in BOTH the old and the new blocks. Lorries stand with cab inland, so they back in. Barrier line to storage about 26 m. No parked cassettes could be told apart from trailers at the block ends.
- Waterside: 4 lanes per block, 7.0 m pitch, each two 40 ft positions deep: 8 forty-foot places.

## Rail (axes turned to the track bearing, 87.4 deg true; x east, y inland, same origin)

- East terminal: six working tracks, OSM ways 505867906, 505867907, 505867912, 505867908, 505867905, 505867902, at y 618.4, 622.6, 628.0, 633.4, 637.8, 643.1 (x = 400). Pitches 4.2, 5.4, 5.4, 4.4, 5.3 m.
- Three more lines north: 505867910 (651.5), 505867911 (656.9), 103645988 (662.5). These are through or reception lines; boxes stood on wagons there too.
- Five gantries seen at x 25, 52, 305, 367, 783. Main beams 56 m long, crane 20 m along the track. Rail span not resolved.
- Cassette row: y 600 to 612, 45 deg to the track, x about 0 to 770. Tractor road y 578 to 600.
- Terminal ends: (51.507327, 0.48115) and (51.507647, 0.492453)
- West terminal: two tracks at y about 619.5 and 624. Concrete apron y 576 to 616 (40 m), x -1310 to -340 (about 970 m). Painted box slots 4 deep along its SOUTH edge (y 576 to 588), leaving about 28 m clear for reach stackers. Boxes stood on the ground there. No angled cassette stands seen.
- One full train on the reception line: x -975 to -310, about 665 m.

## Ships and cranes at the moment of the image

- Four ships: about 400 m at u 10 to 410 with 5 cranes; 265 m at u 475 to 740 with 3; 375 m at u 800 to 1175 with 4; 395 m at u 1230 to 1625 with 4. That is all 16 cranes.

## DfT 2025, port of London (London Gateway AND Tilbury), lo-lo, thousand boxes

| | In | Out |
|---|---|---|
| 20 ft | 176.9 (173.6 loaded) | 188.6 (143.3 loaded) |
| 40 ft | 549.2 (529.2 loaded) | 581.3 (310.3 loaded) |
| over 20, under 40 ft | 1.5 | 1.5 |
| over 40 ft | 38.2 (37.2 loaded) | 38.1 (5.7 loaded) |

Source: table PORT0203, July 2026, https://assets.publishing.service.gov.uk/media/6a62206b2dc18ebe4c3b2b07/port0203.ods
Derived: 1.78 TEU per box, 23% twenties, 3% of inbound boxes empty, 43% of outbound boxes empty.

## Reefer racks (measured, approximate, from white boxes and rack walkways)

- West bank: blocks W4 to W7, v 260 to 325, 4 to 5 racks one behind the other. East bank: E1 to E4 and E7 to E8 at about v 200 to 290; E13 to E16 near the landside end (v 345 to 400); E28 and E29 mid block and inland.
- A rack serves 8 of the 10 rows in W4 to W7; dry boxes stand in the other rows. Rack pitch 15.5 m per 40 ft bay.

## Operating facts and sources

- Rail services: 45 a week, arrivals plus departures (guide, October 2018); 11 daily plus 1 weekly (rail sheet, June 2024); 12 rising to 20 daily (operator letter, 5 August 2025); 22 daily (current table, undated).
  https://www.dpworld.com/london-gateway/-/media/project/dpwg/dpwg-tenant/europe/london-gateway/commercial/rail-access.pdf?rev=1f7dc959dcc04716a8f37bb1476baba2
- VBS peaks 04.00 to 07.00 and 12.00 to 18.00; 24 hour landside, weekends included (operator letter, 5 August 2025).
- Gemini 2026: AE1/NE2, AE3, AE5 call here. https://www.maersk.com/news/articles/2026/02/27/asia-europe-network-update-2026
- ECX (Hapag-Lloyd) average 10,204 TEU. https://mykn.kuehne-nagel.com/news/article/carrier-service-update-11-february-05-03-2026
- IOS (Hapag-Lloyd) calls twice per rotation, from 4 November 2026. https://mykn.kuehne-nagel.com/news/article/carrier-service-update-1-19-nov-19-11-2026
- Singapore Express, 23,664 TEU, 399 x 61 m, scheduled 29 December 08:00 to 31 December 16:00 (56 h). https://uk.news.yahoo.com/one-worlds-largest-container-ships-113518953.html
- 32 to 25 service strings between May and December 2025. https://app.eesea.com/news/a-challenging-year-at-london-gateway
- New quay cranes (January 2024): 73 m outreach, 30 m back reach, 56 m lift, 80 t. https://www.zpmc.com/content/676c11bb0025677d00000183
- ASCs: 60 Kalmar, 18 Konecranes (2023 to 2024), 18 more Konecranes ordered 2025 for a fleet of 96. https://www.worldcargonews.com/cargo-handling-equipment/2025/05/konecranes-to-supply-more-ascs-to-dp-world-london-gateway/

## Logistics park and the land to the east (added for the scenery)

- Outlines, roads, roundabouts, tanks, jetties and shoreline: © OpenStreetMap contributors, Open Database License (https://www.openstreetmap.org/copyright), read 31 December 2026. The reduced tables are in `src/sims/terminal-twin/terminals/london-gateway/mapData.ts`, in scene metres: x = 1677.5 - u, z = v + 2.7.
- Building plots, the wood and which roofs carry solar panels: read off a satellite picture.
- The park stands 9.5 degrees off the quay. 18 large buildings; three plots inland of the railway were still bare.
- DHL: 42 m high in the taller half (published). Lower half 24 m, UPS 14 m and most other sheds: estimated.
- Coryton power station: two chimneys 55 m high (published); its air-cooled condenser stands on legs about 20 m high (estimated).
- The land between the yard and Coryton (Thames Haven) holds no tanks. The nearest are the 23 of Shell Haven, north of the yard's east end.

## The coast downstream (added for the scenery)

- © OpenStreetMap contributors, Open Database License, read 1 January 2027; the reduced tables are in `src/sims/terminal-twin/terminals/london-gateway/coastData.ts`.
- Canvey Island lies 2.2 to 9.5 km east of the quay's middle (scene x -1370 to -8660) and its south shore reaches up to 490 m farther into the river than the line of the quay. Holehaven Creek parts it from Coryton.
- Streets of houses: squares of 250 m with at least 350 m of residential street (500 m on the mainland), each with its main direction. The houses themselves, and every height, are estimated.
