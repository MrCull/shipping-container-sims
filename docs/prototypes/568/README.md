# Largest ships with the bridge forward (#568)

Throwaway mockup of the 400 m and 366 m classes with the bridge forward and the funnel aft. The decisions are in the issue.

- `ships.jpg`: the 3D view now and in the mockup, peak day at 3 h
- `funnel.jpg`: the engine casing and funnel from the sea
- `bay-viewer.png`: the ship strip now and in the mockup
- `mockup.patch`: the source changes on `1711e51`, without the generated hulls. Apply it, then run `pnpm run tt:assets --only vessels --no-previews --python "$(scripts/install-bpy.sh | tail -n 1)"`. Not for merging: the funnel's height as an obstacle is a fixed number, the crane plan ignores crossings, the Whole ship and Crane plan views show no gap, and the tests are not updated.
