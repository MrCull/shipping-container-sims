# Thames, mudflats and the distant horizon

[Start here](../README.md) · [Numbered sources](../sources/Index.md) · 31 December 2026

## Landscape by direction

| Sector | Grounded features | How the view should read |
|---|---|---|
| West / upstream, beyond B4 | New quay works, then Stanford Wharf Nature Reserve and Mucking Flats [19,21,29,30] | End the hard quay at the construction boundary. Transition to low sea defences, sinuous creeks, exposed brown-grey mud and muted green marsh |
| Inland / broadly north | Reclaimed flat ground, warehouses, roads and rail, Fobbing Marshes, a low ridge and the direction of Corringham and Fobbing [27,29] | Leave a thin, uneven line of trees and scattered low buildings behind warehouse roofs. The ridge sits well below crane booms |
| East / downstream | Shell Haven jetty, oil storage, Thames Haven and Holehaven Creek [27,30] | Break the shoreline with narrow industrial structures and tidal channels. Tank groups and pipes are more distinctive than arbitrary tall refinery towers |
| Across the river / Kent | Salt Fleet Flats opposite the port. Wider context includes Blyth Sands, Cliffe Marshes and the Cooling and Cow Marshes area [29–31] | Broad water followed by a thin strip of tidal flats, a low sea wall and open grazing marsh. Use sparse trees and drainage lines. The far bank should be almost horizontal |

The four sectors describe different views. Do not place all of the named marshes directly opposite the centre of B2. Source 29, Figure 18, is useful for the land boundary. Source 30 distinguishes the separate compensation sites on each bank. The former Shell Haven refinery footprint has been redeveloped. Historical refinery imagery can mislead a present-day build.

## Water and elevation

- Use an opaque, silty grey-green to brown river with short wind ripples, broad broken highlights and occasional wakes. Shift the reflected colour with the sky. Keep the open reach free of ornamental marinas, blue tropical water and mountain reflections.
- The earlier shipmasters guide [15] gives mean high water springs at 6.1 m and mean low water springs at 0.6 m relative to chart datum. The older deck elevation is 9.9 m in the same reference. That gives **3.8 m** deck above water at mean spring high and **9.3 m** at mean spring low. These are illustrative levels, not a forecast or limits.
- If the deck top is world Y = 0, water Y = tide above chart datum − 9.9 m. If the renderer already assumes a different fixed sea level, retain that datum throughout the scene. Do not subtract the offset twice. Keep shore vegetation elevations separate from chart datum unless a verified conversion is available.
- Implement an optional low/high visual comparison first. Reveal mud, dark pile bands and creek channels at low water. Keep quay edge, gantries and jetty deck fixed. Move the waterline, vessels and wakes together only if vessel geometry, fender contacts and hoist reach remain consistent. Otherwise leave the operating water fixed and vary the distant flats only.
- Use a sharply defined vertical working quay, then irregular tidal edges away from it. Small drainage ditches, narrow grass banks and shallow ponds break up the reclaimed land. Avoid procedural noise beneath crane rails or truck lanes.

## Indicative colour swatches

These are art-direction starting values in sRGB, not sampled asset colours. Use wetness, sky illumination and aerial perspective for variation.

| Surface | Starting hex |
|---|---|
| Thames midtone | `#647875` |
| Wet silt / exposed mud | `#71695A` |
| Saltmarsh / dry grass | `#82865D` |
| Warehouse roof | `#B9C2C5` |
| Copper cladding | `#A76040` |
| Worn concrete / asphalt | `#96958F` / `#585F62` |

Keep the low Kent bank visible on a clear day but fade it before near-field cranes in haze. London skyscrapers, the Thames Barrier and the Dartford crossing should not be close background features. No surveyed skyline bearings, exact river width or height field are supplied.
