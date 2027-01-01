# Terminal Twin guide

Everything Terminal Twin does, part by part. Terminal Twin is a working model of an automated container port. Ships, cranes, shuttle carriers, stacking cranes, trucks and trains all do their jobs in 3D, and you can watch, measure, change and repeat any of it.

To find one thing quickly, use your browser's own page search (Ctrl+F, or Cmd+F on a Mac).

## Quick start

1. Open Terminal Twin and pick **Small terminal**. It is the quickest to run and the easiest to follow.
2. Press **Start**. The run plays at 10 times real speed.
3. Drag to turn the camera, scroll to zoom, and click any ship, crane, vehicle or box to see its details.
4. Press `B` for the Dashboard, which says how the terminal is coping and why.
5. Press `N` to ride along with the next truck.

**Reset** takes a run back to the start. The same scenario with the same seed always plays out in exactly the same way.

## Terminals and scenarios

The start screen offers a terminal, a version where there is more than one, and a day. It shows the size of the run before you start it, and it remembers the last scenario you started.

| Terminal | Version | Day | What you get |
|---|---|---|---|
| Small terminal | Today | Normal day | A made-up terminal: 3 quay cranes, 6 yard blocks, 8 shuttle carriers and 3 ships. Good for learning. |
| TTI Algeciras | Today | Normal day | The Spanish hub: 850 m of quay, 8 quay cranes, 16 blocks, 23 shuttle carriers, 4 ships and a train. Trucks are served beside the gate. |
| TTI Algeciras | Today | Peak day | Five ships within 40 minutes, a yard that starts 75% full, three times the usual trucks, and two trains. |
| TTI Algeciras | 2028 | Normal day | The planned expansion: 10 quay cranes, 22 blocks, 29 shuttle carriers. Trucks drive to the blocks and tractors serve the trains. |
| TTI Algeciras | 2028 | Peak day | Today's peak day at the expanded terminal, so you can compare the two. |
| London Gateway | Today | Normal day | 1,690 m of quay, 16 quay cranes, 39 blocks, 60 shuttle carriers, 4 ships and 11 trains a day under rail gantries. |
| London Gateway | Today | Peak day | Five large ships within an hour, one of which has to wait, and 1.4 times the usual trucks. A heavy run for a laptop. |

Where a version rests on guesses or leaves something out, the start screen lists them under **What is assumed in this version** or **What is simplified or assumed here**.

Three more buttons sit under Start: **Settings** ([change anything about the run](#settings)), **Test benches** ([small set-ups that show one behaviour](#test-benches)) and **Load a run** ([carry on from a save](#save-load-and-rewind)). If you change the settings of a scenario, its card says **Changed** and **Undo changes** puts it back.

## What happens on the terminal

### Ships

- Five sizes: Feeder (140 m), Feedermax (180 m), Panamax (294 m), Neo-Panamax (366 m) and ULCV (400 m).
- A ship arrives, waits at anchor if there is no room, moors, is worked, unmoors and leaves. Her label shows what she is doing, with a countdown before work and boxes done during it.
- Boxes come off and go on by bay, on deck and in the hold. Hatch covers are unlashed, lifted off, stacked on the quay, put back and secured.
- Boxes for later ports stay on board. Loading puts later ports and heavy boxes low in each stack, and never a 20 ft box on top of a 40 ft one.

### Quay cranes (STS)

- They share one rail, cannot pass each other, and wait or step aside when a neighbour is too close.
- They can lift two 20 ft boxes at once. Their booms go up for mooring and to pass a ship's bridge or funnel.
- Every ship gets a crane plan: which crane works which bay, in which order, and when it should finish.

### Shuttle carriers (SHC)

- They carry boxes between the quay cranes and the yard blocks on one-way lanes. They reserve the crossings they drive over, queue near the work, and can take two 20 ft boxes at once if you allow it.
- They hand over on pads at the quay end of each block, called the WSTP.

### Yard blocks and yard cranes (ASC)

- Each block has one or two automated stacking cranes on one rail. One looks after the quay end (WSTP), the other the truck end (LSTP). They wait and step aside for each other.
- Boxes are grouped so that those leaving together stand together. When a wanted box is buried, the crane digs it out first.
- Refrigerated boxes (reefers) only go where there is a plug. Empties have a pool of their own, and ships pick from it.
- Transhipment boxes stay for a time and then go out on another ship.

### Trucks and the gate

- Trucks come to drop off an export or an empty, collect an import or an empty, or do both in one visit. How many come depends on the hour of the day.
- They queue, check in at a kiosk, go to their place, are served, and drive out. A busy terminal can use booked time slots and holding places.
- At TTI today, trucks stop beside the gate and shuttle carriers bring their boxes. At the other terminals they back in at the end of a yard block.
- Past the gate, a truck sets off only when its whole way is clear of the other trucks on the move.

### Trains

- A train brings boxes and takes booked ones away, against a deadline. A box that misses its train goes on the next one, or by truck.
- At TTI, reach stackers lift the boxes, and shuttle carriers (today) or tractors with trailers (2028) carry them. At London Gateway, rail gantries work over several tracks and tractors move the boxes on cassettes. The gantries and the tractors keep clear of each other.
- Trains can carry one layer of boxes, or two where nothing is in the way overhead.

### The view itself

- The sun moves with the clock, but every run starts locked to daylight. Turn off **Display**, **Daylight** to see dusk and the floodlit night.
- Boxes carry their shipping line's colours and markings. Cranes, vehicles and ships gain detail as you get closer.
- The land, roads, buildings and water round TTI Algeciras and London Gateway follow the real places.
- A banner marks each ship that sails, and a note says when the next one is due while the quay is empty.

## Moving around

The bar at the bottom has camera views: **Quay**, **Yard**, **Gate**, **Trains** and **Overview**. Gate and Trains are there only if the terminal has them.

**Follow next truck** selects the next truck to arrive and follows it from the gate until it leaves. To follow anything else, select it and press `F` or **Follow** in the inspector. You can turn and zoom with the mouse while you follow. Moving the camera away stops it.

With a mouse, drag with the left button to turn, drag with the right button to move, scroll to zoom and double click to go somewhere. All keys are under [Keyboard shortcuts](#keyboard-shortcuts).

On a phone or tablet:

| Gesture | What it does |
|---|---|
| Drag | Rotate and tilt the camera |
| Pinch | Zoom in and out |
| Two fingers | Move across the ground |
| Tap | Show the name of a ship, crane, vehicle or container |
| Tap the name | Open its details |
| Double tap | Go to a container or a spot on the ground |

To see more of the 3D view, press `H` or use the small arrows to fold away the top bar, the KPI strip and the bottom bar. On a phone they start folded.

## Controlling time

The top bar shows the time, the date and how long the run has lasted.

- **Pause** and **Resume**, or the space bar.
- **Speed**: 1, 2, 5, 10, 30, 60, 120, 300, 600, 1,200, 1,800 or 3,600 times real time. If your computer cannot keep up, the bar shows the speed you are really getting.
- **Step**: go to the next single event. Useful with the [event feed](#event-feed-and-breakpoints).
- **Run to…**: jump to a time you enter, or to the **Next vessel departure**. The run is worked out at full speed without drawing it.
- **Reset**: back to the start with the same seed.
- **New Scenario**: choose another one.

To go back in time, use a [rewind point](#save-load-and-rewind).

## Selecting and inspecting

Click a container, ship, crane, vehicle, train or hatch cover. The **Inspector** opens on the right (`I`) and shows:

- **State** and **Current job**: what it is doing now, from where to where.
- **Box details**: shipping line, size and ISO type, weights, ports of loading and discharge, how it came and how it leaves, booking, reefer temperature, and days on the terminal.
- **Custody history**: everything that has held the box, with times.
- **Vessel status**: phase, ETA, start of work, and boxes done and remaining, in total and per crane. **Open bay viewer** goes to [the ship's bays](#bay-viewer-and-crane-plan).
- **Recent events**: what happened to it. Click one to see why it happened.
- **Follow**, **Deselect**, and **Open its page**, which shows it in the [Dashboard](#dashboard).

Two things open a window of their own: clicking a ship opens the bay viewer, and clicking the gatehouse opens the [truck bookings](#gatehouse-and-truck-bookings).

## On-screen figures and overlays

### KPI strip

The figures across the top of the 3D view. One flashes when it crosses a level worth noticing. **More** adds Net moves/h and Carriers empty.

| Figure | Meaning |
|---|---|
| Moves | Boxes the quay cranes have put down, on the quay or on a ship |
| Vessels done | Ships that have left |
| Gross moves/h | Boxes an hour of all quay cranes added up, counting only time with work, waits included |
| Net moves/h | The same without the waits for shuttle carriers and for other cranes |
| Carriers busy | Share of the time shuttle carriers were driving, loaded or empty |
| Carriers empty | Share of the distance they drove without a box |
| Yard cranes busy | Share of the time yard cranes were working |
| Yard fill | How full the yard is |
| Transfer pad wait | How long a box stands on a pad before a yard crane takes it |

### Overlays

The **Overlays** menu draws extra information on the terminal. `O` hides the ones you picked and shows them again.

| Overlay | What it draws |
|---|---|
| Lane graph | The one-way lanes of the shuttle carriers |
| Reservations | Crossings reserved at this moment |
| Occupancy | Which pads and quay positions are free or taken |
| Labels | What each crane, carrier and ship is doing |
| Stacking crane rails | The stretch of rail each yard crane has reserved |

### Colour by

**Colour by** colours every box by one property and shows a legend.

| Choice | Colours boxes by |
|---|---|
| Default (line livery) | Their real shipping line look |
| Shipping line | One plain colour per line |
| POD | Port of discharge |
| Weight class | Light, medium or heavy |
| ISO type | Container type code |
| Length (20 / 40 / 45) | Size |
| Special (reefer, hazardous, OOG) | Special cargo. The scenarios have no hazardous or out-of-gauge boxes yet |
| Flow | Import, export, transhipment or empty |
| Leaves by | Ship, train or truck |
| Came by | Ship, train or truck |
| Dwell time | How long they have been here |
| Planned departure | How soon they leave, or overdue |
| Transit status | Advised, arrived, on the terminal, loaded or departed |
| This call / ROB | Worked at this call, or staying on board |

### Display menu

- **On-board boxes**: show, grey out or hide the boxes that stay on a ship.
- **Daylight**: keep it light all night. On at the start of every run; turn it off to see the night.
- **Light theme** or **Dark theme** for the panels.
- **Quality**: Auto, Low, Medium or High. Auto lowers the detail when frames are slow and raises it again when there is room.
- **Stats** (`P`, or click the FPS figure): frames per second, draw calls, triangles and more. Its **Benchmark** button plays a fixed tour for about 6 minutes and downloads the results. It loads its own run in place of yours, so save first.

## Bay viewer and crane plan

Click a ship to open it. You can drag the window by its header and resize it from the corner. It has three views.

### This bay

- One bay from the end, deck above and hold below, with every box. Point at a box for its details.
- **Discharge plan** or **Load plan**, each with boxes done and to go.
- The ship from the side: how much work each bay has left, which crane is where, and how late each bay is running. Click a bay to open it.
- **This bay against its first plan**: how much time was lost before the crane got here, how much in this bay, and what the crane waited for.
- **Work packages**: the jobs in this bay, by crane, and how far they are.
- **Follow** keeps the bay that a crane is working on screen.
- **Colour by**, for this window only. **Weight** shows tonnes per box, the weight of every stack, the balance of the ship, and heavy boxes standing on light ones.

### Whole ship

Every bay of the ship at once, with its progress and how late it is, and the ship's expected finish against the first plan.

### Crane plan

- Bays across and time down, with a bar for every job of every crane. Solid bars have happened, pale ones are predicted.
- The first plan is drawn beside what really happens, with red for late.
- A card per crane: how late it is, its boxes an hour, the pace it needs to catch up, and the share of its time spent waiting.
- Waits are split into **Box to load**, **Room on the quay**, **Hatch cover** and **Another crane**.
- Predicted conflicts, where two cranes will be in each other's way.

## Gatehouse and truck bookings

Click the gatehouse, or **Truck bookings** in the bottom bar. Only terminals with trucks have it.

| View | What it tells you |
|---|---|
| Overview | Whether the gate is clear, busy or backed up, where the trucks are, where the time of a visit goes, and what is worth knowing |
| Trucks and trains | How the shuttle carriers on the land side are shared between trucks and trains. Only where there are trains |
| Forecast | Trucks still to come in the next 4, 12 or 24 hours |
| Visit types | Trucks per hour by what they come to do: drop off, collect or both, laden or empty |
| By time | Trucks and average queue in each time slot |
| Breakdown | Trucks grouped by job, time slot, yard block or ship |
| List | Every truck, to search, filter and sort. Click one to see it in 3D |

Where trucks are served beside the gate, the window also shows every truck place, and what the truck on it is waiting for. In a scenario without bookings, the figures for the hours ahead are estimates, and the window says so.

## Dashboard

Press `B`. The Dashboard explains the whole terminal in plain sentences, and every name in it is a link. **Show in 3D** flies to the thing you are reading about, and **Back** returns to where you were.

| Tab | What it tells you |
|---|---|
| Overview | The whole terminal at a glance, in the order a box travels: ships, quay cranes, shuttles, yard cranes, yard blocks, trucks and trains |
| Equipment | What every machine is doing, how it spent its time, and who is waiting for whom |
| Yard | Every block compared, seen from above, with the boxes that need digging out |
| Trains | Whether each train will be ready in time, where its boxes are, and what sets the pace. Only where there are trains |
| Charts | Every measured figure over time |
| Final report | The result of the run, once it has ended |

### Equipment pages

- Under Equipment there is a page for all **Quay cranes**, all **Shuttles** and all **Yard cranes**, and a page for each single machine.
- A machine's page shows what it is doing now, a strip of its last 2 hours, boxes or jobs an hour against the average, and its next or last jobs.
- A quay crane's page also names the blocks that kept it waiting. A yard crane's page shows the jobs waiting for it and its digging.

### Yard pages

- The whole yard: a table of all blocks that sorts by any column, what is in the yard, and what takes it away.
- One block: every box from above, from the side and from the end, what is on its pads and truck bays, and the next boxes to dig out.
- The maps can be coloured by **Digging**, **Stack height**, **Time in yard**, **Type of box** or, with trains, **Leaves by**.

### Charts

- Groups: **Quay**, **Horizontal transport**, **Yard**, **Landside** and **TOS handlers**, by hour or by shift.
- A timeline of ships and cranes, a heat map of yard fill per block, and a landside summary.
- Zoom with the scroll wheel or slider. Every chart but the heat map has a **Table view**.

## Final report and exports

When a run ends, the **Final report** opens. It has the headline figures, highlights such as the hardest-working crane and the longest wait, and tables for cranes, ships, trains, the accuracy of the crane plans and the [decision points](#decision-points).

You can export:

| File | Contents |
|---|---|
| KPI report (JSON) | All figures of the run |
| KPI series (CSV) | Every figure per hour, per shift and in total, for a spreadsheet |
| Event log (JSON) | Everything that happened |
| Event log (CSV) | The same, for a spreadsheet |

A run ends when all its ships have left, unless you set [other end conditions](#settings).

## Save, load and rewind

Open **Save / Load** in the top bar.

- **Save config**: the settings and the seed. Small, and it plays the same run again from the start.
- **Save snapshot**: the whole run as it stands. Loading it carries on from exactly there.
- Saves are kept in this browser only. **Export config file** and **Export snapshot file** write a file to keep or share, and **Import file…** reads one.
- **Rewind**: the run keeps a rewind point every 15 simulated minutes. Jump to any of them, or change the interval, which counts from the next load, reset or rewind.

A snapshot made by another version of the engine cannot be resumed exactly. You are then offered a restart from its settings instead.

Your choices for the theme, quality, sound, units and folded bars are also remembered in this browser.

## Settings

Open **Settings** on the start screen, or **New Scenario** during a run. A mistake is marked on the tab that holds it, and the run does not start until it is fixed.

### Scenario

Choose a scenario or a test bench. Each one says what it shows, what to watch for, and how big it is.

### Vessels

- A table of ships. Set each one's arrival, size class, boxes to discharge and load, transhipment in and out, empties, and the most cranes that may work it. Add and remove ships.
- **Generate N vessels…** makes a schedule from a number of ships, the time between them, how much that time varies, how busy each call is, a mix of sizes, a mix of import, export and transhipment, and its own seed.
- How long transhipment boxes stay, and how many empties are in the pool at the start.

### Yard and equipment

- **Layout**: quay length and number of quay cranes, with a plan of the terminal that follows your changes.
- **Quay cranes**: speeds, lock and unlock times, how much their moves vary, and how much the drivers of the shuttle carriers vary.
- **Landside**: peak trucks per hour, gate lanes in and out, trucks served beside the gate or at the blocks, truck places, shuttles for trucks and trains, trains a day, and one or two layers of boxes on them.
- **Shuttle carriers**: how many, speeds, lock times, and twin carry.
- **Yard blocks and stacking cranes**: number of blocks; bays, tiers, pads and truck stalls for all of them or block by block; one or two cranes per block, and their speeds.
- **Yard start**: pre-filled to a level you choose, a warm-up that is not counted in the results, or empty.
- **Vessel planning**: how the boxes that stay on board are stowed, and how load boxes are given their cells.
- **Subsystem modes**: run the quay cranes, the choice of berths or the yard as **Real**, **Instant** (no time passes) or **Off**, to study the rest without it.

### Advanced

- **Seed**: the number behind all chance in the run. Another seed gives another day. **Re-roll** picks one.
- **Start date/time**.
- **End conditions**: stop after a number of ships, hours or moves, whichever comes first.
- **Display**: language format for dates and numbers, and metric or imperial units.
- **Strict checks**: check the rules of the terminal after every event instead of now and then. Slower.
- **Decision points**: see below.

## Decision points

A real terminal is run by a terminal operating system (TOS), which decides who does what. In Terminal Twin you can change how each of those decisions is made, under **Settings**, **Advanced**. That makes it a test bench for TOS logic.

| Decision point | What it decides |
|---|---|
| `berthAllocation` | Where a ship moors |
| `cranePlan` | Which cranes work which bays, and in what order |
| `workPackageRelease` | How far ahead jobs are released to the yard |
| `stsGroundPosition` | Where a quay crane puts a box down |
| `shcDispatch` | Which job a shuttle carrier takes next |
| `wtpPadSelection` | Which block and pad a box goes to |
| `yardAllocation` | Which stack a box goes on |
| `ascDispatch` | Which yard crane takes a job |
| `rehandleTarget` | Where a box that is in the way goes |
| `emptyAllocation` | Which empties a ship gets |
| `gateLaneAssignment` | Which gate lane a truck takes |
| `transferStallSelection` | Which truck stall a truck goes to |
| `landCarrierDispatch` | Which truck or train box a shuttle on the land side takes |
| `trainLoadPlan` | Which box goes on which wagon |

Each one can also be given a delay (fixed, uniform or exponential), timeouts and errors, to see what a slow or failing TOS does to the terminal. While a reply is pending, the terminal either keeps running or pauses the clock. If a reply fails, a fallback strategy answers, and the final report counts how often.

### Strategies

The first one of each decision point is used when nothing else is chosen. The terminals on the start screen choose their own for three: `chained-nearest` for shuttle carriers, `spread-drops` for truck stalls, and `balanced` for pads, or `balanced-stack-first` at London Gateway.

| Decision point | Strategy | How it decides |
|---|---|---|
| `berthAllocation` | `first-fit` | The first place along the quay where the ship fits |
| `berthAllocation` | `best-fit` | The free gap that wastes the least quay |
| `cranePlan` | `as-today` | Neighbouring bays for each crane, with about the same number of boxes each |
| `cranePlan` | `balanced-moves` | The old name of `as-today` |
| `cranePlan` | `equal-bays` | Neighbouring bays for each crane, with the same number of bays each |
| `cranePlan` | `hatch-clear` | Shares the bays as `as-today`, then picks the working order with the least waiting for hatch covers and for other cranes |
| `workPackageRelease` | `keep-k-ahead` | Keeps the next 2 pieces of work of each crane released, so the yard can prepare |
| `workPackageRelease` | `just-in-time` | Releases the next piece only when the crane has run out |
| `stsGroundPosition` | `lowest-free-lane` | The free place nearest the water |
| `stsGroundPosition` | `highest-free-lane` | The free place farthest from the water |
| `shcDispatch` | `oldest-job` | The box that has waited longest |
| `shcDispatch` | `nearest-job` | The nearest box |
| `shcDispatch` | `chained-nearest` | The nearest box, asked for straight after each delivery. With no work at hand, the carrier waits near the next job instead of parking |
| `shcDispatch` | `paired-dual-cycle` | As `chained-nearest`, but prefers a box to load after a discharged one and the other way round, so it drives empty less |
| `shcDispatch` | `predispatch` | As `chained-nearest`, and sends idle carriers ahead to where a box is about to be ready |
| `wtpPadSelection` | `first-free` | The first free pad on the list |
| `wtpPadSelection` | `nearest-box` | The free pad nearest the box |
| `wtpPadSelection` | `balanced` | Weighs the distance against how full and how busy each block is |
| `wtpPadSelection` | `balanced-stack-first` | The same block as `balanced`, then the pad nearest its stacks |
| `wtpPadSelection` | `last-free` | The last free pad on the list |
| `yardAllocation` | `grouped` | With boxes of its own kind, such as the same ship and port, with the first to leave on top |
| `yardAllocation` | `nearest-wtp` | The nearest stack to the pad, low stacks first |
| `yardAllocation` | `random` | Any stack that is allowed |
| `ascDispatch` | `waterside-first` | The waterside crane does the quay side and the landside crane the trucks. They help each other when there is room |
| `ascDispatch` | `pre-retrieval` | As `waterside-first`, and an idle crane fetches a box before its truck gets there |
| `ascDispatch` | `balanced` | The idle crane that has done the fewest jobs |
| `rehandleTarget` | `nearest-valid` | The nearest stack that is allowed, low stacks first |
| `rehandleTarget` | `min-future-rehandles` | A stack where it buries no box that is needed sooner |
| `emptyAllocation` | `iso-type-best-position` | The right type with the fewest boxes on top, then the nearest to the ship |
| `emptyAllocation` | `nearest-wtp` | The ones nearest the pads |
| `emptyAllocation` | `oldest-first` | The ones that have stood longest |
| `gateLaneAssignment` | `lowest-free-lane` | The first free lane |
| `gateLaneAssignment` | `least-used-lane` | The free lane that has had the fewest trucks |
| `transferStallSelection` | `nearest-to-box` | A stall at the block of the box it collects, or the nearest to the gate for a drop-off |
| `transferStallSelection` | `spread-drops` | The same for a collection. A drop-off weighs the distance against how full and how busy each block is |
| `transferStallSelection` | `least-loaded-block` | A stall at the block with the fewest trucks |
| `landCarrierDispatch` | `nearest-job` | The least empty driving, with something extra for trucks that have waited. Trains go after trucks until time runs short |
| `landCarrierDispatch` | `longest-wait` | The truck that has stood longest |
| `trainLoadPlan` | `fewest-digs` | The boxes with the fewest others on top first |
| `trainLoadPlan` | `booking-order` | The order they were booked in, however deep they stand |

## Event feed and breakpoints

Press `L` for a live list of everything that happens, with a filter by type, box or machine.

- Click an event to see what it was about, and its **Cause chain**: every event that led to it, back to the first.
- For a decision, you also see what was asked, which strategy answered, and the answer.
- Add a **breakpoint** on an event type, a container, a piece of equipment or a decision point. The run stops when it is hit, and **Continue** goes on.

## Sound

Sounds come from where they happen, so they grow as the camera gets closer. Set the volume or mute everything with the speaker button. **Advanced sounds**, in the same place, switches each sound on or off and lets you hear it. **Terminal mix** is the normal choice, and **Trucks only** leaves just trucks standing and driving.

- **Ships**: vessel horn, arrival wash, alongside, departure wash.
- **Cranes and spreaders**: STS and ASC travel warnings, lift, lower, lock, unlock, quayside and yard impacts, and a landed cue.
- **Vehicles**: shuttle carrier travel, truck idle, truck driving, air brake, reversing beeper.
- **Around**: refrigerated container fans, harbour ambience, a seagull now and then, and a chime when the scenario is complete.

## Keyboard shortcuts

Press `?` during a run for this list. Shortcuts do nothing while you type in a field.

| Key | What it does |
|---|---|
| `Left drag` | Rotate and tilt the camera |
| `Right drag` | Move across the ground |
| `Wheel` | Zoom towards the cursor |
| `Double click` | Go to a container or a spot on the ground |
| `Space` | Pause / resume |
| `0` | Pause |
| `.` | Single-step to the next event |
| `F` | Follow the selection |
| `N` | Follow the next truck to arrive |
| `Esc` | Close the topmost panel, then deselect |
| `B` | Dashboard |
| `O` | Toggle overlays |
| `L` | Event feed and debugger panel |
| `I` | Inspector panel |
| `P` | Performance overlay (FPS, draw calls, triangles) |
| `H` | Collapse or restore the top bar, KPI strip and overlay bar |
| `K` | View: quay |
| `Y` | View: yard |
| `G` | View: landside and gate |
| `V` | View: whole terminal |
| `WASD` | Pan the camera (hold; arrow keys work too) |
| `Shift` | Pan faster (hold with WASD or the arrows) |
| `Q / E` | Turn the camera left / right (hold) |
| `PgUp / PgDn` | Tilt up / down (hold) |
| `= / -` | Zoom in / out (hold; + and numpad work too) |
| `?` | Show these shortcuts |

## Test benches

Small set-ups that each show one behaviour. They start in seconds. Open them with **Test benches** on the start screen.

### Container flows

| Test bench | What happens |
|---|---|
| Smallest working terminal | One crane discharges ten boxes to the ground. The first thing to run. |
| Discharge to the yard | One crane sends ten boxes through the whole chain into a yard stack. |
| Load from the yard | Ten export boxes travel from the stack to the vessel, the chain in reverse. |
| Discharge, then load | One crane unloads eight boxes, loads eight, and the ship departs. |
| Transshipment between two ships | Ship A discharges eight boxes and ship B loads them after a 10 minute yard stay. |

### Quay and ships

| Test bench | What happens |
|---|---|
| Two ships, one berth | Two Panamax ships compete for one berth on a 450 m quay. |
| Booms up for berthing | Crane booms go up while ships moor and unmoor, and come down to work. |
| Booms up past bridge and funnel | Cranes raise their booms to pass a big ship's bridge and funnel, then lower them to work. |
| Small ship overtakes at anchorage | A small ship berths ahead of a big one that is waiting for room. |
| Four cranes on one ship | Four cranes share a single large vessel call and keep to their rail order. |
| Twin 20 ft lifts | One crane lifts pairs of 20 ft boxes together. |
| Stowing 20 ft and 40 ft boxes | Mixed sizes in hold and on deck, and never a 20 ft box on top of a 40. |
| Stowage by destination and weight | Later ports and heavy boxes go low in each stack. |
| Hatch covers: full cycle | Deck work, covers off, hold work, covers back on, then deck loading in one bay. |
| Hatch covers: deck work only | Only deck boxes are worked, so no hatch cover is ever lifted. |
| Bays that stay on board | A feeder keeps 3 of 7 bays untouched, with hatch covers closed. |

### Shuttle carriers

| Test bench | What happens |
|---|---|
| Shuttle carriers: one crane, two carriers | Two carriers take each box from the crane to a transfer pad. |
| Twin 20 ft lifts with shuttle carriers | The crane lands pairs of 20 ft boxes in one lane; carriers take both at once. |
| Shuttle carriers: queues and chaining | Four carriers share one pad, with waiting areas and nearest-job dispatch. |
| Shuttle carriers: moving early | Carriers set off before the box is ready, based on the predicted ready time. |
| Shuttle carriers: paired dual cycling | One crane discharges while another loads, and carriers pair the two jobs. |

### Yard and cranes

| Test bench | What happens |
|---|---|
| Yard cranes: sharing one rail | Two automated stacking cranes on one block wait and step aside for each other. |
| Loading empties from a pool | A feeder loads 4 empty 40 ft MSC boxes picked from 16. |
| Choosing empties by type | Eighteen empty 40 ft boxes picked by ISO type and best yard position. |
| Yard stacks keep one length | A pre-filled yard takes 20 ft and 40 ft boxes without mixing lengths in a stack. |
| Yard stacking by group | Imports by line, exports by ship and port, transshipment and empties apart. |
| Reefers in powered rows | A third of the boxes are reefers: powered rows only, at most 4 high. |
| Yard cranes: digging out buried boxes | Random stacking buries exports, so the crane moves blockers first. |
| Yard cranes: fetch before the truck | The box is already at the stall when the truck arrives. |
| Shipping line colours | Twelve boxes of mixed lines and sizes, to check the liveries. |

### Gate and trucks

| Test bench | What happens |
|---|---|
| Trucks: drop and pick in one visit | One truck leaves an export and collects an import. |
| Trucks: queue at a one-lane gate | A burst of 14 trucks fills the gate queue and the transfer stalls. |
| Trucks: appointment windows | Trucks book 30 minute windows, and a bunched window hits its cap. |
| Trucks: holding area overflow | Ten trucks arrive at once. Two fit in holding, the rest wait outside. |
| Trucks: served beside the gate | Trucks stop beside the gate. Shuttles bring and fetch their boxes. |
| Train: boxes in and out | A train brings boxes and takes others away. |
| Train: two layers of boxes | A double-stacked train is unloaded and loaded. |
| Train: tractors at the block ends | Tractors with trailers run a train's boxes, between the trucks. |
| Trains: gantries and cassettes | Two trains at once under two gantries; tractors carry the boxes on cassettes. |
| Trucks: morning peak | Random arrivals through a 4-lane gate to two blocks with paired cranes. |

## What is not modelled

So that you do not read more into a run than is there:

- Breakdowns, maintenance, fuel and batteries, wind and weather.
- Dangerous goods, and out-of-gauge cargo.
- Customs, inspections and holds.
- Staff and shifts. Shifts only group the figures.
- Ship stability, ballast and weight limits per stack. The weight view shows figures, not limits.
- Alarms, temperatures and power cuts of refrigerated boxes.

The quay, yard and equipment of the real terminals come from published sources and aerial photos where they exist. Ships, trucks and boxes are made up to be realistic. They are not real schedules or real cargo, and the results are not official figures of any terminal.

## Command line tools

For developers, with the source code. They run the same engine without the 3D view, so a run gives the same result in both.

| Command | What it does |
|---|---|
| `pnpm run tt:run` | Run a scenario and print its figures. Can change strategies, save events, figures and snapshots |
| `pnpm run tt:experiment` | Compare settings over many seeds and say whether the difference is real |
| `pnpm run tt:diff` | Find the first event at which two runs differ |
| `pnpm run tt:plan` | Print a ship's crane plan |
| `pnpm run tt:sts` | Show where the time of the quay cranes went |
| `pnpm run tt:profile` | Show where the time of a whole run went |
| `pnpm run tt:cpu` | Show which code takes the computer's time |
| `pnpm run tt:bench` | Measure the speed of the engine |
| `pnpm run tt:golden` | Check that the test benches still give their recorded results |

The developer documentation, with every flag and every rule, starts at `src/sims/terminal-twin/docs/README.md` in the [source code](https://github.com/MrCull/shipping-container-sims/tree/main/src/sims/terminal-twin/docs).
