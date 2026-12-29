# Linked terminal pages: mockup

Clickable mockup for the linked info pages of Terminal Twin (terminal, all equipment, one machine type, one machine).
The work is described in the GitHub issue "Terminal Twin: linked info pages". This folder is a picture of the target, not code to ship.

- Open it: `python3 -m http.server -d .ai/plans/terminal-pages 8000`, then http://localhost:8000 (it fetches `data.json`, so opening the file directly does not work).
- `data.json` is one run of `TTI Algeciras, peak day` (seed 99, engine 0.82.0) stopped at 28,800 s.
- The PNG files are screenshots of the main pages. `charts-*.jpg` are pictures of the current Dashboard charts at the same moment.
