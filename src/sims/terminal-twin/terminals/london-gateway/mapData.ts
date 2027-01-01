/**
 * What stands round London Gateway, from the map (scene axes: +x west, +z inland, m). Outlines, roads, tanks, jetties and shoreline:
 * (c) OpenStreetMap contributors, Open Database License (openstreetmap.org/copyright), read 31 December 2026 and reduced to
 * rectangles and lines. The building plots and the wood were read off a satellite picture. How the axes were laid:
 * `docs/reference/london-gateway/MEASUREMENTS.md`. Heights: [P] published, [M] on the map, [E] estimated.
 */
export type Spot = readonly [x: number, z: number]
export type Line = readonly Spot[]

/** Every shed of the logistics park stands square to its roads, 9.5 degrees off the quay. */
export const PARK_HEADING = (-9.5 * Math.PI) / 180

export type Side = 'north' | 'south' | 'east' | 'west'
export interface Shed {
  /** Who is in it, so that it can be found on a map. Never drawn. */
  name: string
  x: number
  z: number
  /** East to west and south to north (m). */
  length: number
  width: number
  eavesM: number
  /** Sides with dock doors, and how deep the lorry yard before them is (m). */
  docks: Partial<Record<Side, number>>
  /** Dark rows of solar panels on the roof. */
  panels?: true
}

/** All but DHL and UPS, which `logisticsPark.ts` builds as themselves. */
export const SHEDS: readonly Shed[] = [
  { name: 'Chill Hub', x: 2009, z: 1735, length: 107, width: 99, eavesM: 14, docks: { south: 42 } },
  { name: 'LG186', x: 1828, z: 1673, length: 228, width: 90, eavesM: 14, docks: { south: 40 } }, // [M]
  { name: 'SHP', x: 2088, z: 1511, length: 147, width: 89, eavesM: 14, docks: { north: 36 } },
  { name: 'Halo', x: 1901, z: 1442, length: 73, width: 137, eavesM: 12, docks: { west: 26 } },
  { name: 'Shed on Atlantic Avenue', x: 1805, z: 1425, length: 73, width: 132, eavesM: 12, docks: { east: 40 } },
  { name: 'UPS side shed', x: 2051, z: 1348, length: 21, width: 111, eavesM: 8, docks: {} },
  { name: 'London Gateway Logistics Centre', x: 1427, z: 1684, length: 278, width: 121, eavesM: 14, docks: { north: 34, south: 40 }, panels: true },
  { name: 'Compagnie Fruitiere', x: 1220, z: 1814, length: 62, width: 109, eavesM: 12, docks: { east: 34 } },
  { name: 'Shed west of Ziegler', x: 1244, z: 1608, length: 73, width: 102, eavesM: 12, docks: { east: 42 } },
  { name: 'Ziegler', x: 1046, z: 1647, length: 129, width: 270, eavesM: 14, docks: { east: 46 }, panels: true },
  { name: 'Cosco', x: 846, z: 1553, length: 122, width: 94, eavesM: 14, docks: { south: 38 } },
  { name: 'Currys', x: 1473, z: 1395, length: 280, width: 104, eavesM: 17, docks: { north: 34 } },
  { name: 'Kent Foods (LG150)', x: 1220, z: 1357, length: 90, width: 150, eavesM: 12, docks: { west: 36 }, panels: true }, // [M]
  { name: 'Shed west of Magnum', x: 1066, z: 1301, length: 98, width: 188, eavesM: 25, docks: { west: 34 }, panels: true },
  { name: 'Magnum', x: 878, z: 1329, length: 139, width: 63, eavesM: 14, docks: { north: 34 }, panels: true },
  { name: 'ElectroMarket', x: 911, z: 1200, length: 205, width: 37, eavesM: 12, docks: { north: 24 } },
]

/** [P] The tall half is 42 m high; [E] the lower half. Middle of both halves together, on the ground. */
export const DHL = { x: 1040, z: 1089, length: 255, lowWidth: 84, tallWidth: 86, lowM: 24, tallM: 42 }
/** Its wings run from `along` to `along` and `across` to `across` (m) from the middle, turned with the park. */
export const UPS = {
  x: 2255, z: 1314, eavesM: 14,
  wings: {
    bar: { along: [-146, 155], across: [73.7, 103], panels: false },
    hall: { along: [-146, 1.5], across: [21, 73.7], panels: true },
    westLeg: { along: [-44, 1.5], across: [-92, 21], panels: true },
    eastLeg: { along: [-146, -102], across: [-92, 21], panels: false },
  },
} as const

/** Roads: their middle line and width (m). */
export const OCEAN_BOULEVARD: { north: Line; south: Line; single: Line; median: Line } = {
  north: [[1756, 1060], [1774, 1055], [1862, 1055], [1938, 1057], [2013, 1058], [2090, 1066], [2216, 1087], [2301, 1099], [2410, 1115], [2489, 1131], [2595, 1159], [2687, 1190], [2786, 1219], [2952, 1246], [3300, 1240]],
  south: [[1754, 1032], [1779, 1041], [1862, 1045], [1938, 1047], [2013, 1048], [2089, 1056], [2210, 1075], [2303, 1089], [2454, 1109], [2542, 1123], [2603, 1140], [2731, 1189], [2804, 1211], [2899, 1229], [3015, 1233], [3300, 1226]],
  single: [[1712, 1044], [1651, 1036], [916, 939], [834, 930]],
  median: [[1766, 1049], [1862, 1050], [1938, 1052], [2013, 1053], [2090, 1061], [2210, 1081], [2300, 1094]],
}
export interface Road {
  width: number
  line: Line
  /** A dashed line down the middle. */
  dashed?: true
}
export const ROADS: readonly Road[] = [
  { dashed: true, width: 11, line: [[1735, 1070], [1727, 1108], [1696, 1328], [1668, 1497], [1662, 1545]] }, // Atlantic Avenue
  { dashed: true, width: 10, line: [[1654, 1590], [1631, 1722], [1612, 1836], [1617, 1871]] },
  { dashed: true, width: 9, line: [[1637, 1566], [1484, 1541], [1283, 1512], [1053, 1475], [943, 1457], [725, 1422]] }, // North Sea Crossing
  { dashed: true, width: 9, line: [[806, 957], [783, 1049], [769, 1131], [738, 1320], [725, 1422]] }, // Baltic Avenue
  { width: 8, line: [[1684, 1571], [1742, 1590], [1800, 1580], [1890, 1595], [1935, 1610], [1960, 1650]] },
  { width: 7, line: [[1157, 1491], [1138, 1606], [1114, 1748], [1100, 1785]] }, // Channel Close
  { width: 7, line: [[1004, 1287], [750, 1246]] }, // Caspian Close
  { width: 7, line: [[812, 909], [868, 625]] }, // Southern Avenue
  { width: 7, line: [[796, 914], [772, 904], [754, 884], [748, 862], [755, 801], [757, 767], [750, 733], [727, 693], [699, 657], [676, 643], [582, 629]] },
  { width: 9, line: [[2534, 1303], [2539, 1262], [2554, 1187], [2575, 1130], [2602, 1041], [2615, 963], [2617, 904]] }, // Pacific Avenue
  { width: 7, line: [[405, 1315], [375, 1271], [361, 1218], [363, 1151], [378, 1088], [415, 864], [439, 750], [451, 666], [479, 545]] }, // Arctic Avenue
  { width: 8, line: [[-192, 1142], [-140, 1106], [-100, 1056], [20, 845], [28, 816], [12, 691], [26, 645], [77, 588]] }, // Barkers Boulevard
]
/** The A1014, The Manorway: two carriageways, one lane each way east of Ziegler. `belt`: the side its trees stand on (m, as `beside`). */
export const BYPASS: readonly (Road & { belt: number })[] = [
  { belt: -14, width: 9, line: [[1464, 1908], [1561, 1882], [1646, 1868], [1750, 1868], [1908, 1879], [2044, 1909], [2232, 1954], [2417, 2040], [2521, 2117], [2650, 2347], [2753, 2463], [2963, 2535]] },
  { belt: 14, width: 9, line: [[1492, 1890], [1594, 1857], [1722, 1853], [1890, 1864], [2048, 1896], [2233, 1941], [2421, 2023], [2518, 2093], [2670, 2362], [2758, 2454], [2996, 2529]] },
  { belt: -14, width: 10, line: [[1464, 1908], [1342, 1956], [1251, 1970], [1163, 1960], [1070, 1919], [961, 1842], [629, 1597], [453, 1466], [359, 1380], [288, 1314], [234, 1293], [174, 1290], [-116, 1323]] },
]
export const ROUNDABOUTS: readonly { x: number; z: number; radius: number }[] = [
  { x: 1735, z: 1047, radius: 25 }, { x: 811, z: 934, radius: 25 }, { x: 1660, z: 1567, radius: 25 }, { x: -163, z: 1337, radius: 33 },
]

/** The plot between Ocean Boulevard and the railway; its first two corners are the edge on the road. */
export const SOUTH_PLOT: Line = [[1736, 1011], [848, 876], [891, 592], [1787, 730]]
/** Ground stripped for building. */
export const BARE_PLOTS: readonly Line[] = [
  SOUTH_PLOT,
  [[2001, 1377], [1727, 1331], [1767, 1112], [1812, 1072], [2045, 1086]],
  [[1331, 1286], [1328, 1303], [1676, 1344], [1711, 1110], [1691, 1068], [1660, 1056], [1233, 1000], [1190, 1263]],
]
/** The empty land east of the yard, up to the port's workshop. */
export const THAMES_HAVEN: Line = [[-75, 655], [-384, 560], [-565, 449], [-470, 262], [-150, 400], [-150, 500], [-72, 500]]
/** The wood between the yard's east end and Thames Haven. */
export const WOOD: Line = [[-150, 378], [-440, 245], [-390, 150], [-215, 75], [-160, 180], [-140, 330]]

export const CAR_PARKS: readonly Line[] = [
  [[518, 737], [478, 728], [512, 572], [580, 587], [571, 624], [552, 620], [544, 655], [532, 672]], // the port's staff
  [[853, 1150], [893, 1156], [940, 973], [903, 971], [886, 986]], // DHL
  [[2289, 1196], [2301, 1121], [2133, 1095], [2124, 1169]], // UPS
]

/** Where haulers leave their lorries, west of Pacific Avenue. */
export const TRUCK_PARK: Line = [[2867, 1105], [2640, 1068], [2652, 850], [2893, 890]]

/** Every storage tank: middle and radius (m). The first 23 are the Shell Haven terminal, the others Coryton. */
export const TANKS: readonly (readonly [x: number, z: number, radius: number])[] = [
  [351, 697, 22], [340, 749, 22], [337, 916, 15], [329, 959, 15], [322, 1002, 15], [312, 1058, 15], [295, 907, 15], [295, 687, 21],
  [287, 950, 15], [285, 1145, 15], [284, 738, 22], [279, 994, 15], [269, 1050, 15], [246, 1176, 15], [208, 892, 15], [200, 935, 15],
  [182, 1035, 15], [167, 1114, 15], [165, 884, 15], [146, 983, 15], [138, 1027, 15], [124, 1107, 15], [116, 1147, 9], [-430, 696, 13],
  [-448, 716, 8], [-684, 1421, 7], [-697, 1411, 6], [-713, 1410, 6], [-718, 1493, 7], [-720, 1515, 7], [-728, 1408, 6], [-740, 1490, 7],
  [-742, 1513, 7], [-745, 1407, 6], [-760, 1405, 6], [-761, 1489, 7], [-814, 1351, 16], [-831, 1306, 9], [-834, 1254, 16], [-868, 1306, 13],
  [-880, 1450, 32], [-880, 1252, 14], [-886, 1541, 32], [-892, 1654, 34], [-908, 1303, 12], [-925, 1252, 12], [-1033, 603, 9], [-1051, 615, 9],
  [-1124, 706, 7], [-1128, 738, 12], [-1129, 774, 12], [-1131, 830, 11], [-1144, 941, 7], [-1146, 966, 7], [-1148, 1029, 7], [-1151, 1054, 7],
  [-1157, 1090, 15], [-1160, 1131, 15], [-1167, 827, 11], [-1171, 940, 7], [-1173, 964, 7], [-1178, 1052, 7], [-1194, 697, 11], [-1196, 734, 11],
  [-1198, 770, 15], [-1205, 445, 32], [-1230, 866, 15], [-1234, 350, 32], [-1240, 694, 15], [-1241, 731, 15], [-1244, 767, 15], [-1258, 835, 12],
  [-1290, 691, 15], [-1292, 727, 15], [-1294, 763, 15], [-1296, 833, 12], [-1308, 439, 32], [-1315, 227, 32], [-1323, 345, 32], [-1340, 718, 9],
  [-1342, 742, 9], [-1344, 768, 9], [-1379, 715, 9], [-1381, 740, 9], [-1382, 766, 9], [-1399, 834, 15], [-1415, 363, 24], [-1438, 245, 40],
  [-1445, 877, 19], [-1479, 360, 24], [-1482, 856, 19], [-1510, 708, 9], [-1512, 733, 9], [-1514, 757, 9], [-1525, 827, 15], [-1549, 706, 9],
  [-1550, 356, 24], [-1551, 731, 9], [-1553, 755, 9], [-1554, 434, 24], [-1557, 241, 40], [-1568, 815, 15], [-1614, 691, 17], [-1616, 730, 17],
  [-1616, 351, 24], [-1621, 430, 24], [-1649, 711, 17],
]

/** The low bank round the four big tanks nearest the yard: middle, and length of a side (m). */
export const TANK_BANK = { x: 318, z: 718, sideM: 122, heading: -0.17 }
/** The disused pipe rack, from the bend of Ocean Boulevard eastwards. */
export const PIPE_RACK: readonly [Spot, Spot] = [[720, 867], [432, 809]]

/** Coryton: middle, length, width (m), heading (degrees) and [E] height of the power station and what stands round it. */
export const CORYTON: readonly (readonly [x: number, z: number, length: number, width: number, degrees: number, height: number])[] = [
  [-326, 729, 57, 24, 43, 26], [-154, 844, 60, 21, 41, 12], [-122, 811, 26, 18, 42, 9], [-202, 872, 17, 19, 39.5, 8], [-284, 800, 12, 34, 41, 14], [-356, 719, 28, 10, 39.5, 20], [-401, 717, 22, 21, 41, 18],
  [-439, 812, 25, 21, -6.5, 8], [-485, 891, 31, 17, -3, 7], [-550, 781, 76, 55, -3, 10], [-551, 726, 24, 41, -4.5, 9], [-550, 670, 49, 8, -12, 5], [-659, 805, 33, 27, -3, 8], [-701, 746, 38, 124, -3.5, 10],
  [-762, 775, 39, 35, -4, 9], [-822, 784, 33, 35, -3.5, 9], [-867, 689, 85, 45, -4, 11], [-866, 628, 87, 36, -4, 11], [-300, 1202, 57, 71, 1.5, 11], [-226, 1231, 43, 47, 2.5, 9], [-561, 1447, 39, 51, -4.5, 10],
  [-647, 1502, 13, 130, -6, 7], [-487, 1420, 40, 16, -7.5, 7], [-942, 1379, 15, 47, -5, 7],
]
/** The power station's air-cooled condenser, a ribbed block on legs, and [P] its two chimneys, 55 m high. */
export const CONDENSER = { x: -190, z: 777, length: 98, width: 61, degrees: 42.5, legsM: 20, topM: 34 }
export const CHIMNEYS: Line = [[-389, 750], [-396, 756]]
export const CHIMNEY_M = 55

/** The old jetty east of the oil jetty: its deck, the way to it from the shore and the walkway to its mooring points. */
export const OLD_JETTY: { deck: Line; approach: Line; walkway: Line } = {
  deck: [[-507, 58], [-573, 74], [-628, 61], [-695, 73], [-740, 80]],
  approach: [[-695, 73], [-678, 112], [-636, 215]],
  walkway: [[-678, 112], [-775, 131], [-865, 86], [-901, 90]],
}

/** The shoreline from Holehaven Creek's side of Coryton to the quay, east to west; farther east see `coastData.ts`. The notch is the mouth of Holehaven Creek. */
export const EAST_SHORE: Line = [
  [-1093, 405], [-1040, 455], [-1010, 358], [-957, 315], [-846, 280], [-694, 233], [-596, 188], [-554, 161], [-368, 93], [-237, 41], [-164, 45], [-87, 72],
]
