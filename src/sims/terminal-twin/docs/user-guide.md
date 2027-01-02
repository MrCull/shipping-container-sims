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

### How the terminals differ

| | Small terminal | TTI Algeciras today | TTI Algeciras 2028 | London Gateway |
|---|---|---|---|---|
| Quay | 400 m | 850 m | 850 m | 1,690 m |
| Quay cranes | 3 | 8, of two sizes | 10, of two sizes | 16 |
| Yard blocks | 6 | 16 | 22 | 39 |
| Size of a block | 30 bays, 8 rows, 4 high | 44 or 45 bays, 8 rows, 5 high | 44 or 45 bays, 8 rows, 5 high | 30 to 49 bays, 10 rows, 5 high |
| Yard cranes | 12 | 32 | 44 | 78 |
| Shuttle carriers | 8 | 23, of which 5 serve trucks (8 on the peak day) | 29 | 60 |
| Gate lanes in and out | 2 and 2 | 3 and 3 | 3 and 3, the way out at the far end | 6 and 6 |
| Trucks are served | At the blocks | At 8 places beside the gate | At the blocks | At the blocks, 6 places each |
| Trucks a day | About 200 | About 500, peak day 1,500 | About 500, peak day 1,500 | About 1,800, peak day 2,600 |
| Trains a day | None | 1, peak day 2 | 1, peak day 2 | 11 |
| Boxes of a train are moved by | | 2 reach stackers and the shuttle carriers | 2 reach stackers and 10 tractors with trailers | 5 rail gantries, 14 tractors and 50 cassettes |
| Yard at the start | 60% full | 60% full, peak day 75% | 60% full, peak day 75% | 50% full, peak day 65% |
| Mostly | Mixed | Boxes that change ship | Boxes that change ship | Boxes to and from the country |
| Plugs for refrigerated boxes | None | Racks in every block | Racks in every block | Racks in every block |
| Crane booms go up and down | No | Yes | Yes | Yes |

Truck bookings and waiting places for trucks are used on the two peak days of TTI Algeciras. On the other days trucks come at random, more in the busy hours.

Six more buttons sit under Start: **Settings** ([change anything about the run](#settings)), **Test benches** ([small set-ups that show one behaviour](#test-benches)), **Beat the baseline** ([a short challenge with the shuttle carriers](#beat-the-baseline)), **Compare strategies** ([find out which of two ways to send out the shuttle carriers is better](#compare-two-strategies)), **Compare event logs** ([find the first place where two runs differ](#compare-two-event-logs)) and **Load a run** ([carry on from a save](#save-load-and-rewind)). If you change the settings of a scenario, its card says **Changed** and **Undo changes** puts it back.

## What happens on the terminal

### Boxes

- 20 ft, 40 ft and 40 ft high boxes, full or empty, dry or refrigerated. Each has its own number, shipping line, type code, weight, ports of loading and discharge, booking, and way in and out.
- Ten shipping lines: Maersk, MSC, CMA CGM, Hapag-Lloyd, ONE, Evergreen, COSCO, HMM, Yang Ming and ZIM.
- Import boxes come by ship and leave by truck or train, export boxes the other way round, and transhipment boxes change from ship to ship.

### Ships

- Five sizes: Feeder (140 m), Feedermax (180 m), Panamax (294 m), Neo-Panamax (366 m) and ULCV (400 m).
- A ship arrives, waits at anchor if there is no room, moors, is worked, unmoors and leaves. Ships are given a berth in the order they come; a [test bench](#quay-and-ships) shows a small one going first. Her label shows what she is doing, with a countdown before work and boxes done during it.
- On the start screen's terminals, mooring takes 30 minutes and unmooring 20.
- Boxes come off and go on by bay, on deck and in the hold. A bay is emptied before it is loaded.
- Hatch covers are unlashed (5 minutes), lifted off by the quay crane (4 minutes), stacked on the quay, put back and secured (3 minutes). A hold is never worked through a closed cover.
- The hold is narrower at the bottom, as in a real hull, so its outer stacks start higher.
- Boxes for later ports stay on board, under the boxes for this port or in bays of their own. Loading puts later ports and heavy boxes low in each stack, and never a 20 ft box on top of a 40 ft one.
- A ship waits for boxes that are still on their way to her.

### Quay cranes (STS)

- They share one rail, cannot pass each other, and wait or step aside when a neighbour is too close. Driving, trolley and hoist each speed up and slow down. Trolley and hoist can move at once; the crane stands still along the quay while they do.
- They can lift two 20 ft boxes at once.
- Their booms go up for mooring and to pass a ship's bridge or funnel. That takes two and a half minutes each way.
- At TTI, three of the cranes are a smaller class that cannot reach the top of the largest ships.
- They set boxes down in lanes on the quay. When all the places are taken, the crane waits.
- Every ship gets a crane plan: which crane works which bay, in which order, and when it should finish.

### Shuttle carriers (SHC)

- They carry boxes between the quay cranes and the yard blocks on one-way lanes, slow down in corners and keep clear of the cranes' legs.
- They reserve the crossings they drive over, so they never meet. They queue near the work and park when there is none.
- They can take two 20 ft boxes at once if you allow it.
- They hand over on pads at the quay end of each block, called the WSTP.

### Yard blocks and yard cranes (ASC)

- Each block has one or two automated stacking cranes on one rail. One looks after the quay end (WSTP), the other the truck end (LSTP). They wait and step aside for each other.
- A stack holds boxes of one length. Boxes are grouped so that those leaving together stand together. When a wanted box is buried, the crane digs it out first.
- Some stacks are kept free at the real terminals, so that there is always room to dig.
- Refrigerated boxes (reefers) only go where there is a plug, and no more than four high. At the real terminals, empties have a pool of their own. Ships at London Gateway load from it; at TTI they do once you give a ship **Empties** in the settings.
- Transhipment boxes stay for a time and then go out on another ship. Import boxes stay for some days before a truck comes.

### Trucks and the gate

- Trucks come to drop off an export or an empty, collect an import or an empty, or do both in one visit. How many come depends on the hour of the day.
- They queue and move up, check in at a kiosk (40 seconds), go to their place, reverse in, are served, and drive out past another kiosk (20 seconds).
- With bookings, each time slot takes a set number of trucks. A truck that finds its slot full gets the nearest one with room within 4 hours, or is turned down, and a truck whose job is not possible gets another.
- In a scenario file or with `--patch`, `landside.appointments` can let drivers stray from their booking: `maxEarlyS` and `maxLateS` (whole seconds) and `noShowProbability` (0 to 1). The bookings stay the same. It needs a yard that starts with boxes.
- With waiting places, a truck is let in when there is a place for it. The rest wait outside, and a truck that can be served may pass one that cannot.
- At TTI today, trucks stop beside the gate and shuttle carriers bring their boxes. At the other terminals they back in at the end of a yard block.
- Past the gate, a truck sets off only when its whole way is clear of the other trucks on the move.

### Trains

- A train brings boxes and takes booked ones away, against a deadline. It is placed, checked, unloaded, loaded and checked again. A box that misses its train goes on the next one, or by truck.
- At TTI, reach stackers lift the boxes, and shuttle carriers (today) or tractors with trailers (2028) carry them. At London Gateway, rail gantries work over several tracks and tractors move the boxes on cassettes. The gantries and the tractors keep clear of each other.
- In the 2028 version the track crosses the trucks' way out, and they wait while a train passes.
- Trains can carry one layer of boxes, or two where nothing is in the way overhead. Weight limits per wagon are kept.

### How exact it is

- Every move has a distance, a top speed and a speed-up, so its time is worked out and not guessed. Moves and drivers vary a little by chance, which the [seed](#advanced) fixes.
- The run checks its own rules as it goes: no two machines in one place, no box in the air, no crane past another. A broken rule stops the run.

### The view itself

- The sun moves with the clock, but every run starts locked to daylight. Turn off **Display**, **Daylight** to see dusk and the floodlit night.
- Boxes carry their shipping line's colours and markings. Cranes, vehicles and ships gain detail as you get closer.
- The land, roads, buildings and water round TTI Algeciras and London Gateway follow the real places.
- A banner marks each ship that sails, and a note says when the next one is due while the quay is empty.

## Moving around

The bar at the bottom has camera views: **Quay**, **Yard**, **Gate**, **Trains** and **Overview**. Only those the scenario has something to show in are there: **Yard** needs yard blocks, **Gate** needs road trucks and **Trains** needs a track.

**Follow next truck** selects the next truck to arrive and follows it from the gate until it leaves. It is there only where trucks come by road. To follow anything else, select it and press `F` or **Follow** in the inspector. You can turn and zoom with the mouse while you follow. Moving the camera away stops it.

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
- **Run to…** can also stop at the next event of a kind: **Next rehandle** where there is a yard, **Next train arrival** where trains come, and **Next TOS failure** where you have set [replies to fail](#decision-points) or to come too late. It stops there, paused, with the event open in the Inspector. One of your own breakpoints that comes first stops it too. If the run ends before the event, a message says so and the final report opens as usual.
- **Reset**: back to the start with the same seed.
- **New Scenario**: choose another one.

To go back in time, use a [rewind point](#save-load-and-rewind).

## Selecting and inspecting

Click a container, ship, crane, shuttle carrier, truck, train, hatch cover, or one of the machines of the rail terminal (reach stacker, gantry, tractor, cassette). The **Inspector** opens on the right (`I`) and shows:

- **State** and **Current job**: what it is doing now, from where to where.
- **Box details**: shipping line, size and ISO type, weights, ports of loading and discharge, how it came and how it leaves, booking, reefer temperature, and days on the terminal.
- **Custody history**: everything that has held the box, with times.
- **Vessel status**: phase, ETA, start of work, and boxes done and remaining, in total and per crane. **Open bay viewer** goes to [the ship's bays](#bay-viewer-and-crane-plan).
- **Recent events**: what happened to it. Click one to see why it happened.
- **Last wait for a box**, on a quay crane: where the box was while the crane last stood waiting for one to load, step by step: in its stack, on the yard crane, on a pad, on a shuttle carrier. The steps add up to the whole wait, and an open wait counts on. It says where the box was seen, not what caused the wait. You can also click a **StsWaitingForBox** or **StsBoxWaitEnded** event in the [feed](#event-feed-and-breakpoints). Where the log misses a step, that time is marked as unknown.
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
- **Stats** (`P`, or click the FPS figure): frames per second, draw calls, triangles and more. Its **Benchmark** button plays a fixed tour for about 6 minutes and downloads the results. It loads its own run in place of yours, so it asks first. Save what you want to keep.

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
- **Try other crane splits** and **How good are these forecasts?** start a [what-if study](#what-if-studies).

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
| List | Every truck, to search, filter and sort. On a day without bookings, only those that have arrived. Click one to see it in 3D |

The Overview gives the average visit of the trucks that left in the last hour, and beside it what half of them (**P50**) and 95 % of them (**P95**) stayed within, as an average hides the slowest. A visit runs from arriving at the gate to leaving, the queue included.

Drivers keep to their bookings, except where a scenario says they stray from them, such as the test bench **Trucks: early, late and no-shows**. The Overview then also counts who came **early**, **in their slot**, **late**, **did not come** or **may still come**. Together these are all the bookings. It goes by the time the truck turns up, so a truck that was in time but got its turn at the gate after its slot is the queue's doing, and is counted apart. The window calls a truck a no-show only once it can no longer come, and never says beforehand who will stay away. How far drivers stray is made up, not observed.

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
- A quay crane's page also names the blocks that kept it waiting. A yard crane's page shows the jobs waiting for it and its digging. Where a block has two cranes, **What if this crane stops?** starts a [what-if study](#what-if-studies).

### Yard pages

- The whole yard: a table of all blocks that sorts by any column, what is in the yard, and what takes it away.
- One block: every box from above, from the side and from the end, what is on its pads and truck bays, and the next boxes to dig out.
- How new boxes get their place. With **Keep new boxes off digs for ships** on, it also counts the boxes that went elsewhere for it, and those that had no other place.
- The maps can be coloured by **Digging**, **Stack height**, **Time in yard**, **Type of box** or, with trains, **Leaves by**.

### Charts

- **Quay**: boxes an hour per crane and per berth, what the cranes waited for (a carrier, work or the rail), work packages, boxes each ship has left, her time at the quay and at anchor.
- **Horizontal transport**: how the shuttle carriers spend their time, cycle times, jobs, and distance driven loaded and empty.
- **Yard**: how busy the yard cranes are, cycle times, jobs, fill of each block, digging per box moved, and how long boxes stand on the pads.
- **Landside**: trucks in and out, queue and wait at the gate, wait for a place, drive and visit times, trucks on the roads, use of the waiting places, and late bookings.
- **TOS handlers**: calls, reply times, failures, fallbacks, backlog, and machines standing idle for a decision.
- All of them by hour or by shift.
- A timeline of ships and cranes, a heat map of yard fill per block, and a landside summary.
- Zoom with the scroll wheel or slider. Every chart but the heat map has a **Table view**.

## Final report and exports

When a run ends, the **Final report** opens. It has the headline figures, highlights such as the hardest-working crane and the longest wait, and tables for cranes, ships, trains, the accuracy of the crane plans and the [decision points](#decision-points).

With a number of **Lashing teams per ship** set, the report has a **Lashing teams** card, for unlashing and for securing:

- **Covers waited for a team** and **Teams at work** are added up over the covers and the teams. Two covers that wait for the same minute count as two minutes, so this is not time the ship lost.
- **Cranes stood still because no team was free** is what the queue cost the cranes. **Cranes stood still for the rest of the job** is the wait that more teams would not have saved, mostly while the crew was at work on that cover.
- Whether the ship left later is for the ship table to say: run it again with more teams and compare. One crane can wait while another has the longer job.

**Left unfinished** counts what was still going on at the moment the run stopped: ships that had arrived and not left, trains not yet ready, and trucks in the gate queue and past it, up to the out gate. Ships and trucks still to come are not in it.

**Shuttle driving** shows how far all shuttle carriers of the quay drove empty, and how much that is for each completed trip. A trip with two boxes counts once. The share driven empty is an average of the carriers, each counted alike, so it can fall while the fleet drives farther. Driving to park and trips not finished at the end count as well, so a short run reads a little high. Shuttles and tractors on the land side are not in it.

**Truck bookings and visits** keeps two things apart. Bookings are all those made, also for the warm-up and for times after the end of the run, and say nothing about whether the truck has come: how many were made, how many of those were **moved** to another time slot or given **another job** because the first could not be done, and how many requests were **refused**. One booking can be both moved and changed. Visits are the trucks that left through the gate in the measured period, and the arrivals that brought an empty because their job could not be done by then. Without bookings only the visits are there. Where drivers stray from their bookings, a third part says how they kept them, over the whole run.

**Longest waits of boxes** lists, when you ask for it, the ten times a box stood ready longest for the next machine (a yard crane, a shuttle or a quay crane), or hung from a quay crane with no free place on the quay. One box can be in it more than once. It covers the whole run, warm-up included. Click a box to select it.

In the table of cranes, a **move** is one box and a **cycle** is one trip of the spreader, so two 20 ft boxes lifted together (a **twin lift**) are two moves in one cycle. **Boxes per cycle** is the one divided by the other. A cycle counts when the crane starts it and a move when the box is down, so a run stopped in the middle of a lift can read a little low, and one measured after a warm-up a little high.

In the table of plan accuracy, **Finish against plan** says how much earlier or later the cranes finished a ship than their plan predicted when it was made. It is not the error of the single starts, which has a column of its own.

**Copy run summary** puts the run on the clipboard as a few lines of plain text: scenario, seed, engine version, how long it was measured, why it stopped, the headline figures and the strategies that were used, with how often a fallback had to answer. For the exact settings use [Export config file](#save-load-and-rewind).

To see what a setting changed, choose **Pin as baseline**, change the setting and run again. The next final report shows both runs side by side and the change in moves, moves an hour, truck turnaround and how far the carriers drove empty. It says so when the scenario, the seed or the measured period differs. The baseline stays until you replace or clear it, or reload the page. It compares two runs only, so a small change can be chance.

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
- Saves are kept in this browser only. **Export config file** and **Export snapshot file** write a file to keep or share, and **Import file…** reads one. **New scenario** over that run opens with the settings of the file. What the file has and the settings have no field for is listed as **Settings not shown here**, and the new run keeps it.
- **Rewind**: the run keeps a rewind point every 15 simulated minutes. Jump to any of them, or change the interval, which counts from the next load, reset or rewind.

A snapshot made by another version of the engine cannot be resumed exactly. You are then offered a restart from its settings instead.

Your choices for the theme, quality, sound, units, colours, boxes on board, strict checks and folded bars are also remembered in this browser.

## Settings

Open **Settings** on the start screen, or **New Scenario** during a run. A mistake is marked on the tab that holds it, and the run does not start until it is fixed. A warning, such as for a very heavy run, does not stop you.

Once you change something, a line above the tabs' contents counts the **changes from the scenario as shipped**. Open it to see each one with its old and new value, and the seed. Changes stay with their scenario when you look at another one. **Undo changes** on the start screen takes them all back.

The **Guide** links open this guide at the part about those settings. Close it and you are back where you were, with your changes.

### Scenario

Choose a scenario or a test bench. Each one says what it shows, what to watch for, and how big it is. A time marked as an **estimate** is worked out from the arrivals, the time to moor and unmoor, and 25 boxes an hour for each crane. Waiting for a berth or for other cranes is not in it.

### Vessels

The table has a row for each ship, up to 60. Add and remove ships as you like.

| Column | What it sets |
|---|---|
| Arrival | When she arrives |
| Size class | One of the five sizes |
| Discharge | Boxes that come off |
| Tranship in | How many of those go on to another ship. The rest are imports |
| Load | Export boxes that go on |
| Tranship out | Boxes from other ships that go on |
| Empties | Empty boxes that go on, from the pool |
| Import / export / tranship % | The shares that come of the numbers you set. Not a setting |
| Max cranes | The most quay cranes that may work on her |

**Generate N vessels…** replaces the table with a schedule:

| Setting | What it does |
|---|---|
| Vessels | How many ships, up to 60 |
| First arrival | When the first one arrives |
| Interval (h) | Time between two ships |
| Jitter ± (min) | How much that time varies |
| Moves scale | How busy each call is. 1 is normal for her size |
| Generator seed | Another number gives another schedule |
| Size mix (weights) | How often each size comes |
| Flow mix (% of moves) | The shares of **Import**, **Export** and **Transhipment**. **TTI hub mix** sets 85% transhipment |

**Transhipment and empties**:

| Setting | What it does |
|---|---|
| Transhipment dwell, median (hours) | How long a box stays between two ships |
| Empty pool at start (boxes) | Empties in the yard when the run starts |
| Pool age, up to (days) | How long they may have stood there |

### Yard and equipment

Only what the scenario has is shown: one without trucks has no Landside part. Every speed follows your choice of units. A line under each group shows what the settings come to, such as boxes an hour for a crane that never waits.

**Layout**, with a plan from above that follows your changes:

| Setting | What it does |
|---|---|
| Quay length (m) | 100 to 3,000 m |
| Quay cranes | 1 to 24. They must fit on the quay |

**Quay cranes (ship-to-shore, STS)**:

| Setting | What it does |
|---|---|
| Gantry speed | Driving along the quay |
| Trolley speed | Moving the box out over the ship and back |
| Hoist speed, loaded | Lifting with a box |
| Hoist speed, empty | Lifting without one |
| Lock / unlock (s) | Time to grip a box and to let go |
| Move variation (± %) | How much a crane's moves vary by chance |
| Carrier driver variability (± %) | How much the trips of shuttle carriers vary by chance |

**Landside**:

| Setting | What it does |
|---|---|
| Peak trucks per hour | The busiest hour, up to 600. The other hours follow |
| Gate lanes in | Lanes with a kiosk on the way in |
| Gate lanes out | The same on the way out |
| Trucks are served | **Beside the gate**, by shuttle carriers, or **At the yard blocks**, by the yard cranes |
| Truck places | Places beside the gate |
| Shuttles for trucks and trains | Shuttle carriers that work on the land side only |
| Trains a day | None, 1 or 2, and up to 11 at London Gateway. Needs shuttles on the land side, or a scenario with its own rail tractors |
| Boxes on trains | **One layer** or **Double-stacked**. TTI Algeciras and London Gateway allow one layer: bridges, tunnels and wires are too low for two |

**Shuttle carriers (SHC)**:

| Setting | What it does |
|---|---|
| Count | 1 to 120 |
| Empty speed | Top speed without a box |
| Loaded speed | Top speed with a box |
| Acceleration, empty | How fast they speed up |
| Deceleration, empty | How fast they slow down |
| Lock / unlock (s) | Time to grip a box and to let go |
| Carriers can lift two 20 ft boxes at once (twin carry) | One trip for two boxes that a quay crane set down end to end. Without it, two trips |

**Yard blocks and stacking cranes (ASC)**:

| Setting | What it does |
|---|---|
| Blocks | 1 to 40. They must fit behind the quay |
| Bays (20 ft) | Length of a block, up to 80. For **All blocks**, or for each one |
| Tiers | How high boxes stand, up to 6 |
| Water-side pads per row | Places where shuttle carriers hand over, up to 5 |
| Truck stalls | Places at the truck end, up to 5, or 6 in blocks ten rows wide |
| Stacking cranes per block | **1 crane** or **2 cranes** |
| Keep new boxes off digs for ships | An experiment, off by default. While boxes are moved off one that a ship wants, a new box goes to another place in the block if there is one. Works with the yard strategies `grouped` and `nearest-wtp` |
| Gantry speed | Driving along the block |
| Trolley speed | Moving the box across the block |
| Hoist speed, loaded | Lifting with a box |
| Lock / unlock (s) | Time to grip a box and to let go |

**Yard start**:

| Choice | What it does |
|---|---|
| Pre-filled | Starts with boxes in the yard, up to the **Fill target (% of cells)** |
| Warm-up | Starts empty and runs for the **Warm-up (h)** you set, which the results leave out. Needs trucks |
| Empty | Starts empty. Trucks bring the export boxes |

**Vessel planning**:

| Setting | Choices |
|---|---|
| Arrival stow | **Layered (ROB under discharge)**: boxes that stay on board lie under those for this port. **ROB bays**: they have whole bays to themselves |
| Load stowage | `tier-first`: every bay is filled layer by layer, with later ports and heavy boxes low. `grouped`: boxes of one port and weight together. `round-robin`: one box to each bay in turn |
| Lashing teams per ship | Empty: every hatch cover is unlashed or secured as soon as it can be. A number, 1 or more: each ship has that many teams of its own, a team does one cover at a time, and the cover that has waited longest is next. Shown where the ships have hatch covers; no effect with the quay on instant. Shifts and walking are left out |

**Subsystem modes**: run a part as **Real**, **Instant** (the same steps, but they take no time) or **Off**, to study the rest without it. The parts are **Quay cranes**, **Berth allocation** and **Yard**.

### Advanced

The seed and start, the **End conditions**, the **Display** of figures, and the decisions.

| Setting | What it does |
|---|---|
| Seed | The number behind all chance in the run. Another seed gives another day. **Re-roll** picks one |
| Start date/time | The date and hour the run starts. The hour decides how many trucks come |
| Vessels completed | Stop after this many ships. Empty means all of them |
| Sim duration (hours) | Stop after this many hours |
| Total container moves | Stop after this many boxes |
| Locale | How dates and numbers are written |
| Units | Metric or imperial |
| Strict checks | Check the rules of the terminal after every event instead of now and then. Slower. Counts from the next run |
| Decision points | See below |

The run stops at the first end condition it meets.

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

You can also see what a slow or failing TOS does to the terminal:

| Setting | What it does |
|---|---|
| While a decision is pending | **Keep running**, or **Pause the clock** until the reply comes |
| Strategy | Who decides: one of the strategies below |
| Latency | How the delay of a reply varies: **None**, **Fixed**, **Uniform (0 to max)** or **Exponential** |
| Delay (ms) | How long a reply takes: always for **Fixed**, at most for **Uniform**, and on average for **Exponential** |
| Timeouts (%) | How many replies never come |
| Errors (%) | How many replies fail |

Three strategies have numbers you can change. Choose the strategy, then open **Tune** under it:

| Number | Strategy | What it does |
|---|---|---|
| Pairing distance (m) | `paired-dual-cycle` | How far a carrier goes for a box that makes a pair, such as one to load after a discharged one, when another box is nearer. 150 m at first |
| Weight of a full block (m) | `balanced`, `balanced-stack-first` | How much farther a box may go to avoid a fuller block. At the 6,000 m it starts with, a block that is 10 points fuller counts as 600 m farther away |
| Weight of a waiting yard crane job (m) | `balanced`, `balanced-stack-first` | The same for each job that waits for the yard cranes of the block. 60 m at first |

- The lowest and highest value stand under each field. Decimals are fine, with a point. The run does not start while a number is empty or out of range.
- These numbers are always in metres, also with imperial units.
- **Reset** puts one number back to that of the strategy. Another strategy keeps only the numbers it has too.
- The numbers you set are listed with your other changes, and go along when you save or export the run.

If a reply fails, a fallback strategy answers. The final report counts both: **Failed requests**, each one timed out or an error, and **Fallback replies**, the failed requests that were then answered. One failure that was put right shows as 1 and 1.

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
| `landCarrierDispatch` | `smooth-train-priority` | An experiment: the same, but the boxes of a train gain priority bit by bit, between 40 and 20 minutes to spare. For terminals where trucks and trains share the shuttles, such as TTI Algeciras today; elsewhere it does what `nearest-job` does |
| `landCarrierDispatch` | `longest-wait` | The truck that has stood longest |
| `trainLoadPlan` | `fewest-digs` | The boxes with the fewest others on top first |
| `trainLoadPlan` | `booking-order` | The order they were booked in, however deep they stand |

### Compare two strategies

One run can be lucky. **Compare strategies**, on the start screen and next to the decision points in the settings, runs a scenario twice for each seed, once with each of two strategies for the shuttle carriers, and compares the pairs. It works in the background without the 3D view, and your own run and settings stay as they are.

1. Choose the scenario, and two `shcDispatch` strategies: the **Baseline**, and the **Challenger** you think is better. The numbers each one uses stand under it.
2. Set the **Warm-up**, which is not measured, and the **Measured time**.
3. Type 1 to 10 **Seeds**. The line next to **Compare** says how many runs that makes. More seeds and more hours take longer.
4. Press **Compare**. **Stop** ends it at once, without a result. You can close the window while it works.

- The scenario runs as it is shipped, without changes you made in the settings.
- The aim is a smaller share of empty driving. The limit is the number of container moves: it may not drop by more than 2%. A challenger that drives less empty but breaks the limit, or may break it, does not win.
- **95% interval** is where the real difference very likely lies. If it includes zero, the result is **Inconclusive**: these seeds show no difference, which does not prove that there is none.
- With fewer than two valid pairs you see the figures, but no interval and no winner.
- **By seed** shows every pair. A run that failed, or has no figure, is left out of the sums, with the reason in the last column.
- **Repeat a run on the command line** gives the command for each run, for developers.

### Beat the baseline

A short challenge, on the start screen. One crane unloads a ship while a second loads another, and three shuttle carriers serve them both. Ships, boxes, cranes and carriers are fixed: you choose only how the carriers are sent out. Each try takes a second or so, without the 3D view, and your own run and settings stay as they are.

1. Read the **Target**: how far `chained-nearest` drives empty in the same round, and when its last ship leaves.
2. Choose a **Shuttle carrier dispatch**, and with `paired-dual-cycle` a **Pairing distance**.
3. Press **Try it**. To win, your carriers must drive **less** empty, and the last ship may leave no later. All 32 boxes must be moved.

- The result says which target was missed and by how much. A try with the same distance and the same finish is a draw. Even a thousandth of a metre counts.
- **Your tries in this round** keeps every try with its settings until you reload the page. Nothing is saved or sent anywhere.
- When you have beaten the practice round, take the same settings to the **Second round**. It has its own small differences and its own target, and what won the first may lose there. To find out what holds over many rounds, [compare two strategies](#compare-two-strategies).

### Compare two event logs

Did another setting really lead to another choice? **Compare event logs**, on the start screen and next to the downloads in the [final report](#final-report-and-exports), finds the first place where two runs differ. It is meant for short runs.

1. Download **Events (JSON)** from the final report of each run.
2. Choose the two files as **Log A** and **Log B**, each at most 10 MiB, and press **Compare**. They are read on your computer and not kept, and your own run stays as it is.

- **First different choice** goes through both logs until the same request got a different job, pad or slot, and shows both answers. A choice was selected, which does not say that it was carried out.
- It stops as soon as the logs are no longer comparable: something else happened, something came at another time, or the next request was not the same. It then says why, and what was the last thing they had in common. Later differences can come from the first, so it does not guess at them.
- Differences that leave the choices as they are, such as the name of the strategy, are listed apart. So is a strategy that failed, where its fallback gave the answer.
- **First raw difference** compares the events word by word, with up to three events before and after. Here the order in which the parts of an event are written counts too.
- A log holds the scenario name and the seed, but not the settings or the version of Terminal Twin. Two logs alone do not show that the runs started out the same.

### What-if studies

Three questions about the run on screen. Each is worked out in the background on a copy, and your own run stays as it is. **Save the result (JSON)** keeps the figures.

Before you press **Run it**, the window says how many runs it will make, what you get, and roughly how long it takes. A large terminal takes minutes for every run. The first time that is a guess. After one study of a terminal, it goes by how fast your computer was.

While it runs, you see what is being run, how far it is, the time gone and an estimate of the time left. **Stop** or closing the window ends it.

**Try other crane splits**, in the [crane plan](#crane-plan) of a ship:

- It goes back to the moment the ship got its cranes, moves one bay to a neighbour or leaves one crane out, and runs the three most promising plans to the end, beside the run as it was.
- With **Also try one bay that changes cranes during the work** it also tries one change halfway.
- Every plan gets the same ships and the same trucks at the same times. A truck whose box is not in the yard yet takes another one.
- **When the ship is done** sets the plans side by side, with a dashed line for the plan as it is. Click a split to see it below.
- **What each crane does** shows, for the plan as it is and the split you picked, which bay each crane works when. Red stripes mean that it stands still for the crane beside it. The bay that changes cranes has a dark outline.
- **When the ships leave** shows what the split does to every ship. **All figures** opens the table.
- A plan is only **Better** if this ship is done earlier and no ship leaves later. Each plan is run once, so a few minutes either way can be chance. The estimates in the table are too early on a busy quay: go by the runs.

**What if this crane stops?**, on the page of a yard crane that shares its block with another:

- From now on, the same hours run three times: as it is, with the crane standing still, and with the crane standing still while new import boxes go to other blocks.
- You see the jobs waiting over time, the ship moves, the truck visits, and how long the queue needs to get back to normal after the repair.
- It needs booked trucks or no trucks. Trucks that come at random would not be the same three times.

**How good are these forecasts?**, in the crane plan and the [final report](#final-report-and-exports):

- It takes two forecasts of every ship, when it gets its cranes and an hour later, and compares them with what came of it. Beside them stands the plain way: moves still to do, at the usual pace.
- The days are made up from your scenario, with other ship sizes and arrival times. That shows how well the forecast knows the simulator, not a real terminal.
- Or choose a **shift file** of your own. It is read on your computer and sent nowhere. Use made-up ids. **Save an example file** shows what it looks like. Terminal Twin can judge such a file, but not start a run from it.
- The chart has a mark for every judged ship. Left of the line it was done earlier than forecast, right of it later. The shaded range should hold 80% of the ships, and a diamond is a ship outside it.
- The range needs at least 20 days to learn from. On a large terminal that takes hours, so there the window starts with fewer days and no range. Put in more days if you have the time.
- **Stop** keeps the days that are done, as soon as one of them can be judged, and says how many the result rests on.

## Event feed and breakpoints

Press `L` for a live list of everything that happens, with a filter by type, box or machine.

- Click an event to see what it was about, and its **Cause chain**: every event that led to it, back to the first.
- For a decision, you also see what was asked, which strategy answered, and the answer. **Copy decision JSON** puts an answered one on the clipboard.
- For a `yardAllocation` decision you also see how many **legal positions** the block had for that box at that moment, and which was chosen. None chosen means either that there was none or that the strategy took none of them. Positions can overlap, as a 40 ft box takes two bays, so the number is not how many boxes would fit. Stacks the terminal keeps free are not counted.
- For a `wtpPadSelection` decision you also see **Why this pad**: the cheapest free pads with their distance, what the rule adds for a full and a busy block, and the total. The fill is that of the part of the block where this kind of box may stand, so it can differ for a reefer. Under **Try a rule on the same request** you can switch between `balanced` and `nearest-box` or change the weights, and see which pad that takes. It uses the request as it was sent, leaves the run alone, and does not say how the run would have gone on. `balanced-stack-first` picks the pad inside the block in a second step, which the table leaves out.
- Add a **breakpoint** on an event type, a container, a piece of equipment or a decision point. The run stops when it is hit, and **Continue** goes on.

## Sound

The sounds of machines and boxes come from where they happen, so they grow as the camera gets closer. The horn, the splashes, the harbour and the gulls sound the same everywhere. The speaker button mutes everything, and the arrow beside it has sliders for **Master**, **Music** and **Effects**.

**Advanced sounds**, in the same place, switches each sound on or off, with **Play** to hear it on its own. **Terminal mix** is the normal choice: all but the landed cue. **Trucks only** leaves just trucks standing and driving. **Enable all** and **Disable all** do what they say.

| Sound | When you hear it |
|---|---|
| Truck · idle | A truck stands with its engine running |
| Truck · driving | A truck drives |
| Truck · air brake | A truck stops |
| Reversing beeper | A truck or a shuttle carrier backs up |
| Shuttle carrier · travel | A shuttle carrier drives |
| STS · travel warning | A quay crane drives along the quay |
| ASC · travel warning | A yard crane drives along its block |
| Spreader · lift | A crane lifts |
| Spreader · lower | A crane lowers |
| Spreader · lock | A crane or a carrier grips a box |
| Spreader · unlock | A crane or a carrier lets go of a box |
| Container · quayside impact | A quay crane sets a box down |
| Container · yard impact | A yard crane or a shuttle carrier sets a box down |
| Container · landed cue | A second sound for a box that lands. Off in the normal mix |
| Refrigerated container · fan | Refrigerated boxes stand near |
| Vessel · arrival wash | A ship comes in |
| Vessel · alongside | A ship lies at the quay |
| Vessel · departure wash | A ship leaves |
| Vessel horn | A ship arrives, comes alongside or leaves |
| Harbour ambience | All the time, in the background |
| Seagull | Now and then |
| Scenario complete | The run has ended |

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
| Hatch covers: one lashing team | Two quay cranes, two hatch covers, and one lashing team to unlash them. |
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
| Trucks: early, late and no-shows | Drivers stray from their booking: up to 20 minutes early, 30 late, and 1 in 10 stays away. |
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

For developers, with the source code. They run the same engine without the 3D view, so a run gives the same result in both. `tt:run` can also change things that have no place in the settings window: the order of work on a ship, shuttle carriers, yard cranes, trucks or booms switched off, every tuning value of a strategy with `--param`, and any other value of a scenario with `--patch`.

| Command | What it does |
|---|---|
| `pnpm run tt:run` | Run a scenario and print its figures. Can change strategies, save events, figures and snapshots |
| `pnpm run tt:experiment` | Compare settings over many seeds and say whether the difference is real |
| `pnpm run tt:diff` | Find the first event at which two runs differ |
| `pnpm run tt:plan` | Print a ship's crane plan |
| `pnpm run tt:study` | Run a [what-if study](#what-if-studies) of one run |
| `pnpm run tt:external` | Let a program of your own pick the shuttle carriers' jobs, save the run, and replay it without that program |
| `pnpm run tt:sts` | Show where the time of the quay cranes went |
| `pnpm run tt:profile` | Show where the time of a whole run went |
| `pnpm run tt:cpu` | Show which code takes the computer's time |
| `pnpm run tt:bench` | Measure the speed of the engine |
| `pnpm run tt:golden` | Check that the test benches still give their recorded results |

The developer documentation, with every flag and every rule, starts at `src/sims/terminal-twin/docs/README.md` in the [source code](https://github.com/MrCull/shipping-container-sims/tree/main/src/sims/terminal-twin/docs).
