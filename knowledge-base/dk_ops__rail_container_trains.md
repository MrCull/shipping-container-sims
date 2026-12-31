---
title: Container Trains at a Port Terminal (research notes)
category: ops
topic: rail_container_trains
filename: dk_ops__rail_container_trains.md
version: 1.4
status: draft
last_updated: 2026-12-31
priority: P2
sources:
  - Linked at each figure; collected for issue #564 (Terminal Twin trains that carry boxes)
---

## Summary

How a container train is planned, worked and sent off at a port terminal, what is known about rail at TTI Algeciras, and which planning and overview screens real terminal software has.

Each figure is tagged: **[P]** published, with the link; **[M]** measured on the repo's aerial photo, to within about 5%; **[D]** worked out here from published figures; **[G]** a guess or general knowledge.

## 1. Rail at TTI Algeciras

| Fact | Value | Basis |
|---|---|---|
| Service | Direct rail access, daily to Madrid and its hinterland | [P] [fact sheet](https://www.elestrechodigital.com/terminales/tti-algeciras) |
| Rail terminal | "T1", Isla Verde Exterior: a port terminal beside TTI, not TTI's own | [P] [El Canal](https://www.diarioelcanal.com/la-nueva-configuracion-de-la-concesion-de-tti-permitira-la-ampliacion-de-la-terminal-ferroportuaria-t1-de-algeciras/) |
| Tracks | 3 today; planned: all extended to 750 m, plus a fourth | [P] same. |
| Capacity after that | Up to 10 trains of 750 m a day | [P] same |
| Position | A strip about 62 m wide, landward of the shuttle carriers' road and fenced off from it. It starts at buffer stops about 295 m south of the terminal's north edge and runs south past the edge of the photo | [M] `docs/reference/tti-algeciras/aerial-tti-terminal-road-layout.webp`, section 4 below |
| Track length today | 590 to 630 m | [P] [El Estrecho Digital, 2025](https://www.elestrechodigital.com/2025/10/18/la-apba-inicia-el-proceso-para-recuperar-139-hectareas-de-tti-algeciras-y-ampliar-la-terminal-ferroportuaria-t1) |
| A train's stay | The first train of the 2020 Madrid service was due in at 11:00 and out at 14:00 | [P] [El Mercantil](https://elmercantil.com/2020/03/26/el-puerto-de-algeciras-recupera-la-conexion-ferroviaria-para-mercancias-con-madrid/) |
| Train length | About 450 m with 30 wagons, a 2010 service to Azuqueca | [P] [Vía Libre](https://www.vialibre-ffe.com/noticias.asp?not=6080) |
| Cranes | No gantry crane or crane rails in the photo, only concrete beside the tracks, so probably reach stackers | [M] what it shows, [G] the conclusion |
| Traffic, whole T1 | 49,006 TEU in January to October 2022; 121 trains and 6,915 TEU in October; over 1,000 trains that year | [P] [Cadena de Suministro](https://www.cadenadesuministro.es/noticias/el-puerto-de-algeciras-supera-los-1-000-trenes-operados-en-un-ejercicio_1412469_102.html) |
| Boxes per train | About 57 TEU. The source does not say whether an arrival and its departure count as one train or two | [D] 6,915 / 121 |
| Import and export | 54.8% import, 45.2% export (2020) | [P] [El Estrecho Digital](https://www.elestrechodigital.com/2020/09/12/el-puerto-de-algeciras-opero-400-trenes-en-los-primeros-ocho-meses-del-ano/) |
| Destinations | Madrid (Abroñigal, Coslada), Azuqueca, Zaragoza, Barcelona, Marín | [P] Cadena de Suministro, above |
| Line | Single track, not electrified, 176 km to Bobadilla | [P] [El Canal](https://www.diarioelcanal.com/puerto-de-algeciras/) |

**Found later** (31 December 2026): road vehicles carry the boxes between T1 and the terminals and hand them straight to the train, and only two
trains can be worked at once ([P], Ineco). Alsa was named to work the trains in December 2024. The time a train takes, step by step, and the plans
for 2028: [dk_ops__tti_algeciras_2028.md](dk_ops__tti_algeciras_2028.md), section 3.

**Not found:** TTI's own boxes by rail, today's timetable.

## 2. How a train is worked

1. **Booking.** Rail operators book boxes on a train. Each box is known by number, size and weight before the train comes.
2. **Announcing.** The rail operator sends the terminal the wagons in order and the boxes to unload and load. In Rotterdam this closes **2 hours before** the train's arrival slot, and the terminal can change that per train. [P] [Portbase](https://support.portbase.com/en/kennis/quick-start-guide-hinterland-container-notification-rail/)
3. **Planning.** A planner gives each box a wagon and a place, picks the track and lines the work up with the yard and the ships. HHLA's rail planner makes the unload and load lists, plans the tracks and the yard places, and compares plan with actual for every train. [P] [HHLA vacancy](https://hhla.de/karriere/stellenangebote/stellenausschreibung/rail-planner-6409)
4. **Arrival.** The train is placed on its track. Wagon numbers and order are checked against the list. [P] [Rail-Flow](https://rail-flow.com/terminal-operating-system/train-load-planning-wagon-check)
5. **Unloading and loading.** Gantry cranes or reach stackers lift the boxes. Tractors or automated vehicles run between the train and the yard, often with some ground storage beside the track.
6. **Checks.** Box places, weights and locks, then a brake test before the train may go. [P] for North America, [RailTEC](https://railtec.illinois.edu/wp/wp-content/uploads/2019/01/Rickett%20et%20al%202011.pdf)
7. **Ready.** The terminal reports the train ready. In Barcelona at least **2 hours before** it is due on the main line. [P] [Port of Barcelona rules](https://www.portdebarcelona.cat/sites/default/files/content/file/2024/08/05/98/ordenanzaferroviariadelarfpb.pdf)

### Time allowed on a track (Barcelona)

From placed to ready, when another train needs the track. [P] same rules.

| Train | Boxes | Time |
|---|---|---|
| 450 m | 35 | 3.0 h |
| 550 m | 40 | 3.4 h |
| 750 m | 60 | 5.0 h |

The rules do not say if the boxes are counted once or for unloading and loading together. If both ways, 35 off and 35 on in 3 h is about 23 lifts an hour. [D]

### Equipment

- **Reach stacker:** 12 to 15 lifts an hour. **Gantry crane:** 20 to 30. [P] [ESCAP](https://www.unescap.org/sites/default/files/12%20ESCAP%20-%20Concepts%20and%20methods%20for%20designing%20and%20operating%20dry%20ports.pdf)
- **Wagon (Sgnss 60 ft):** 19.64 m over buffers, 18.4 m loading length, about 20 t empty, 70 t load. One 40 ft and one 20 ft, or three 20 ft. [P] [VTG](https://www.vtg.com/hiring/our-fleet/i41060d); the loading patterns are [G]
- **Other Spanish ports:** Barcelona's APM terminal has 6 tracks of 750 m and 2 rail gantry cranes; Valencia's has 3 tracks of 750 m, 2 rubber-tyred gantries and 2 reach stackers. [P] [Barcelona](https://www.apmterminals.com/es/barcelona/about/rail-terminal), [Valencia](https://www.apmterminals.com/es/valencia/about/rail-terminal)
- **Closest match to TTI's yard:** Hamburg Altenwerder, also with two cranes on each block across the quay. Its automated vehicles also serve the rail station, which has 9 tracks of 720 m and 4 gantry cranes. [P] [HHLA](https://hhla.de/en/company/subsidiaries/container-terminal-altenwerder-cta/how-cta-works)

### What a good load plan does

- **Must hold:** box length fits the wagon, weight per wagon, axle and trailing load, dangerous goods apart.
- **Aims:** full wagons, few boxes dug out in the yard, short drives, few changes of the wagon's locking pins.
- **Redone** when something changes, and the planner can overrule it.

[P] [INFORM](https://erfarail.eu/uploads/pageimages/uirr%20erfa%20digital/INFORM_UIRR%20Workshop%20141216.pdf). Research on seaport trains has the same two aims, full trains and few digs: [Ambrosino and Siri 2015](https://www.sciencedirect.com/science/article/abs/pii/S1366554515000848).

## 3. Rail screens in real terminal software

| What it shows or does | Where |
|---|---|
| Train visits: number, service, direction, times, weight limits, live loading progress | [Navis N4](https://wpassets.porttechnology.org/wp-content/uploads/2021/03/23165155/Navis-Real-time-container-visibility-from-the-ship-to-the-rail-intermodal-yard.pdf) |
| Board of trains: status, wagons, boxes, TEU, planned beside actual arrival | [Teux](https://www.teux.ai/platform/rail-operations) |
| Tracks with their train, down to each wagon and box | Teux |
| Dashboards of trains and boxes: planned, in operation, done; red where a box is not ready; planned against actual load afterwards | Portbase, above |
| Pictures of the train to plan on, by drag and drop; colours per box | [Tideworks](https://tideworks.com/intermodal-pro/), [Master Terminal](https://www.jadelogistics-asia.com/hubfs/JadeLogisticsGroup_March2026/Pdf/jade-logistics-master-terminal-tos-overview.pdf) |
| Automatic load plan before the train arrives, with wagon weight and size rules | Master Terminal, Rail-Flow |
| Weekly timetable and load list per train | [RBS TOPO](https://wpassets.porttechnology.org/wp-content/uploads/2020/08/25154411/TOPO-Expert-Brochure.pdf) |

TTI chose CyberLogitec's OPUS Terminal and a digital twin in July 2026. The [announcement](https://www.elestrechodigital.com/en/2026/07/14/cyberlogitec-will-implement-a-new-operating-system-and-a-digital-twin-at-tti-algeciras) does not mention rail, and no public page shows OPUS's rail screens.

## 4. Road trucks at TTI, and how they stay clear of the trains

Trucks do not drive along the yard blocks at TTI. They are served at one handover area beside the gate, and shuttle carriers bring the boxes. Three sources agree:

- **A report on automated terminals (2015):** at TTI a manned shuttle carrier moves boxes between the yard and the truck lanes on the land side, unlike most terminals of its kind, where the yard crane serves the truck. [P] [IAPH](https://www.iaphworldports.org/n-iaph/wp-content/uploads/2020/11/ReportOnTerminalAutomation_PPDC_Apr2015.pdf), read through a summary, not word for word
- **Port news (2022):** truck loading positions went from 6 to 8, with 4 shuttle carriers for the gate in the morning and 5 in the afternoon. [P] [Diario del Puerto](https://www.diariodelpuerto.com/maritimo/el-puerto-de-algeciras-optimiza-la-entrada-y-salida-de-camiones-en-las-terminales-JI12380768)
- **The aerial photo:** trailers stand side by side at a long canopy north of the first block. No truck stands at a block; boxes stand on the ground there. [M]

From the yard inland, in the photo, to within about 5%: [M]

| Strip | Width | Use |
|---|---|---|
| Ends of the blocks | about 20 m | boxes set down, up to 5 side by side |
| Road along the blocks | about 30 m | shuttle carriers. That trucks stay off it: [G] from the photo |
| Fence | | |
| Rail terminal | about 62 m | 3 tracks about 5 to 6 m apart, with about 30 m of concrete between the tracks and the fence |
| Queue lane | about 10 m | trucks waiting for the gate, heading north |
| Public road | about 35 m | two carriageways |

Trucks drive north past the rail terminal, turn at the north end and go through the gate there. The tracks end south of it, so no truck crosses them.

**Planned** (more in [dk_ops__tti_algeciras_2028.md](dk_ops__tti_algeciras_2028.md)): ABB will automate truck loading "at the landside transfer zone" and new cranes enter service in 2028. [P] [Hellenic Shipping News](https://www.hellenicshippingnews.com/tti-algeciras-selects-abb-systems-to-support-terminal-growth/). TTI also asked to move the truck entrance from the north to a new place. [P] El Estrecho Digital, 2025, above. Where trucks will be served then: at the block ends, by the yard cranes (the CEO, same file).

### Between the yard and the train at automated terminals

| Way | Where |
|---|---|
| Internal trailers | Long Beach LBCT, Barcelona BEST, Busan BNCT, APM Virginia, DP World Brisbane |
| Straddle carriers to boxes on the ground beside the rail cranes | TraPac Los Angeles |
| Automated vehicles | Maasvlakte II APMT |
| Trailers with cassettes | Maasvlakte II RWG, London Gateway (`docs/reference/london-gateway/operations/Cassettes.md`) |

[P] IAPH report, above, read through a summary.

## 5. Double-stacked trains

**Where:** North America, India, China, Australia, Saudi Arabia, Panama, Kenya and Brazil. **Not in western Europe:** bridges, tunnels and overhead wires are too low. The Dutch Betuweroute was built with room in its tunnels, but its wires are too low. [P] [Wikipedia](https://en.wikipedia.org/wiki/Double-stack_rail_transport)

| Rule or figure | Value | Basis |
|---|---|---|
| 20 ft boxes | Only at the bottom, in pairs | [P] [CIRRELT 2022-31](https://www.cirrelt.ca/documentstravail/cirrelt-2022-31.pdf) |
| Top box | 40 ft or longer, and only once the bottom is full | [P] same |
| Weight | A limit per well, and the top box is limited by the weight and height of the bottom one, for the centre of gravity | [P] same |
| Order | Off: unlock, top, bottom. On: bottom, top, lock. Four connectors hold each top box | [P] [Wikipedia](https://en.wikipedia.org/wiki/Well_car) |
| Load limit | About 54 t per well on joined cars | [P] same |
| Five-well car for 40 ft boxes | About 81 m, so 16.2 m a well | [P] 265 ft in the [Greenbrier table](https://gbrx.com/wp-content/uploads/2021/10/2016-intermodal-car-brochure-v5-lores-1.pdf), whose rows do not name the model clearly |
| Height | Up to 6.17 m above the rail in the United States, 7.1 m on India's freight corridor | [P] Wikipedia, above |
| Wagon | Well cars in North America and China, flat wagons in India | [P] same |
| Real train | India: 90 TEU off and 180 on in 7 hours | [P] [APM Terminals Mumbai](https://www.apmterminals.com/en/mumbai/practical-information/news/2026/260713-GTI-Opens-New-Gateway-to-Indias-Inland-Markets-with-First-Double-Stack-Rail-Operation) |

## 6. A trial of trucks and trains sharing the carriers

A small model outside the game, 150 random runs each. [D] Shuttle carriers serve 8 truck places and set train boxes on 28 ground places beside the track; two reach stackers, each 13 lifts an hour, work between the ground and the train. Blocks 31 m apart, 36 trucks an hour, driving 7 m/s, 25 to 45 s to pick up or set down [G], 2 to 7 minutes for the yard crane plus 130 s for each box on top [G].

| Carriers | Truck visit, no train | Truck visit, with a train | Train lifting, 28 off and 28 on | Longest of 150 |
|---|---|---|---|---|
| 4 | 9.6 min | 9.8 min | 2.2 h | 2.6 h |
| **5** | **9.4 min** | **9.5 min** | **2.2 h** | **2.3 h** |
| 6 | 9.3 min | 9.3 min | 2.2 h | 2.4 h |

- The reach stackers set the pace, not the carriers: boxes on the ground let each work without waiting for the other.
- A full train, 35 each way: 2.8 h with 5 carriers. A double-stacked train, 50 each way: 3.9 h with 2 stackers, 2.7 h with 3.
- At 100 trucks an hour, 8 carriers keep a truck visit under 12 minutes, but are busy 73% of the time.
- **The game's traffic:** the baseline has at most 48 trucks an hour, so this fits. The peak day has 1,628 trucks in 24 hours and 216 in its busiest hour, measured in a run of the game. [M] That is far beyond 8 places:

| Peak day, one train of 28 each way, 40 runs | Truck visit, average | 1 in 20 takes longer than |
|---|---|---|
| Trucks come as today, 8 places, 14 carriers | 20.0 min | 49 min |
| Trucks come as today, 12 places, 14 carriers | 10.9 min | 17 min |
| Trucks come as today, 16 places, 14 carriers | 9.8 min | 16 min |
| Bookings spread to 90 an hour, 8 places, 6 carriers | 14.5 min | 23 min |
| **Bookings spread to 90 an hour, 8 places, 8 carriers** | **10.5 min** | **16 min** |

- At 90 an hour the 1,628 trucks take 18 hours.
- Not in the model: carriers in each other's way, ship work at the yard cranes, truck checks at the gate beyond 80 s.

## 7. A trial of where train boxes stand in the yard

A small model outside the game, 30 random runs of 40 days. [D] 230 imports a day go into 16 blocks, stacked up to 4 high. 28 of them leave on each daily train, 1 to 3 days after they arrive. Trucks fetch the rest in random order, after 5 days on average. All of these are guesses [G].

| How train boxes are stacked | Boxes to move out of the way for one train of 28 |
|---|---|
| Mixed with the boxes trucks fetch | about 28, at most 53 |
| By train, 4 in 10 booked before they are stacked | about 5, at most 13 |
| By train, 7 in 10 booked before they are stacked | about 2, at most 9 |
| By train, all booked before they are stacked | close to 0, at most 8 |

- Mixed, a train costs the landside cranes about one extra lift for each box it takes away.
- Stacking by train costs the trucks nothing here: 1.4 boxes in the way of each truck box in every row. That leaves out a nearly full yard, where a stack kept for one train has to be shared.
- What matters is how early a box is booked, so a booking should be made while the box is still on the ship.

## 8. What ships lose when shuttle carriers move to the land side

Runs of the game itself, 24 hours, seeds 2026, 7 and 99, with fewer shuttle carriers and trucks still served at the blocks. [M] Moves are quay crane moves, the average of the 3 seeds.

| Carriers left for ships | Baseline | Peak day |
|---|---|---|
| 23, as today | 3,107 | 3,664 |
| 18 | 3,104 | 3,664 |
| 15 | 3,105 | 3,658 |

The differences are smaller than between seeds. Ships do not need all 23 carriers, so 5 to 8 can serve trucks and trains.
