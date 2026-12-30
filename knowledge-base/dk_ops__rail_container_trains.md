---
title: Container Trains at a Port Terminal (research notes)
category: ops
topic: rail_container_trains
filename: dk_ops__rail_container_trains.md
version: 1.0
status: draft
last_updated: 2026-12-30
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
| Tracks | 3 today; planned: all extended to 750 m, plus a fourth | [P] same. A [2020 article](https://www.elestrechodigital.com/2020/09/12/el-puerto-de-algeciras-opero-400-trenes-en-los-primeros-ocho-meses-del-ano/) already calls it a 750 m three-track siding, so today's working length is unclear |
| Capacity after that | Up to 10 trains of 750 m a day | [P] same |
| Position | A strip about 62 m wide, about 60 m landward of the blocks' truck end. Its north end is about 280 m south of the terminal's north edge; it runs south past the edge of the photo (at least 480 m) | [M] `docs/reference/tti-algeciras/aerial-tti-terminal-road-layout.webp` |
| Cranes | No gantry crane or crane rails in the photo, only concrete beside the tracks, so probably reach stackers | [M] what it shows, [G] the conclusion |
| Traffic, whole T1 | 49,006 TEU in January to October 2022; 121 trains and 6,915 TEU in October; over 1,000 trains that year | [P] [Cadena de Suministro](https://www.cadenadesuministro.es/noticias/el-puerto-de-algeciras-supera-los-1-000-trenes-operados-en-un-ejercicio_1412469_102.html) |
| Boxes per train | About 57 TEU. The source does not say whether an arrival and its departure count as one train or two | [D] 6,915 / 121 |
| Import and export | 54.8% import, 45.2% export (2020) | [P] [El Estrecho Digital](https://www.elestrechodigital.com/2020/09/12/el-puerto-de-algeciras-opero-400-trenes-en-los-primeros-ocho-meses-del-ano/) |
| Destinations | Madrid (Abroñigal, Coslada), Azuqueca, Zaragoza, Barcelona, Marín | [P] Cadena de Suministro, above |
| Line | Single track, not electrified, 176 km to Bobadilla | [P] [El Canal](https://www.diarioelcanal.com/puerto-de-algeciras/) |

**Not found:** TTI's own boxes by rail, the timetable, who works the trains, how boxes travel between TTI's yard and T1, today's longest train on the line.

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
