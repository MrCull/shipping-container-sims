# Terminal Twin: reefer racks at the truck end (reference for issue #565)

The issue is the source for what to build. This folder holds what it was based on. Nothing here ships.

| File | What it is |
|---|---|
| `mockup.png` | Today's reefer places and the proposed ones, to scale, and one rack from the side |
| `mockup.mjs` | Draws it: `node mockup.mjs` in this folder writes `mock.html`, open it and take a picture |
| `photo-racks.jpg` | Truck end of blocks B07 to B13, enlarged from `docs/reference/tti-algeciras/aerial-tti-terminal-road-layout.webp` |
| `trial.patch` | The throwaway engine trial behind the figures, against `1711e51` (engine only, no rack gap, nothing drawn). Copy its rules, not its style |

## Run the trial

```sh
git checkout 1711e51 && git apply .ai/plans/terminal-twin-reefer-racks/trial.patch
REEFERS=tti ZONE=hard pnpm run tt:run --preset "TTI Algeciras, peak day" --seed 99
```

`REEFERS`: `rows` (today), `even3` (three bays in every block) or `tti` (the proposal). `ZONE=hard` keeps other boxes out of the reefer places.
