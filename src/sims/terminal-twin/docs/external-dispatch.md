# Shuttle dispatch from an outside program

Checked against ENGINE_VERSION 0.101.0.

Read this when you want your own dispatcher (a TOS module, a .NET service) to pick the shuttle carriers' jobs, or when you change
`pnpm run tt:external` or anything in `external/`. It covers one decision point, `shcDispatch`; the other 13 stay inside (#666).

| Command | What it does |
|---|---|
| `tt:external record` | Runs a scenario, asks a service on this machine for every shuttle job, and saves the run in one file |
| `tt:external replay <file>` | Makes that run again with the service off and stops at the first thing that differs |
| `tt:external compare <a> <b>` | Says whether two recordings asked the same, chose the same and ended the same |

Exit code 0, 1 for a mismatch, a broken invariant or an engine error, 2 for wrong use. All flags: `pnpm run tt:external --help`.

## Try it

PowerShell, from the root of the repository. The example service needs the .NET SDK 10.0 (long-term support; built and run with
10.0.116). Nothing else does: `replay`, `compare`, `--in-process` and every test run without it.

```powershell
# window 1: the example service, nearest job first
dotnet run --project src/sims/terminal-twin/external/dotnet/ShcDispatcher

# window 2: the service, then our own nearest-job through the same path, then compare
pnpm run tt:external record --fixture shc-queue-chained --strategy shcDispatch=nearest-job --url http://127.0.0.1:5188 --out net.json
pnpm run tt:external record --fixture shc-queue-chained --strategy shcDispatch=nearest-job --in-process nearest-job --out builtin.json
pnpm run tt:external compare net.json builtin.json

# stop the service (Ctrl+C in window 1), then
pnpm run tt:external replay net.json
```

To see failures, let every fifth answer come late: start the service with `-- --delay-ms 3000 --delay-every 5` and record with
`--timeout-ms 1000`. Put your own rule in `NearestJob.Choose` (`external/dotnet/ShcDispatcher/Dispatcher.cs`).

**Choose a scenario in which the choice matters.** In most small fixtures a carrier is only ever offered one job, so any two
rules agree. `shc-paired-dual-cycle` is one of those. `shc-queue-chained` and `stow-mixed-20-40` offer up to three.

**Give both runs the same `--strategy shcDispatch=...`.** The name also decides how the carriers wait and park, and whether
`lastJobKind` is sent ([decision-points.md](decision-points.md)). Pads are chosen inside, by the strategy of `wtpPadSelection`.

## The message

`POST /v1/shc-dispatch`, JSON both ways, HTTP 200 for a decision. The schemas are what the code checks against
(`external/jsonSchema.ts`): `external/schema/shc-dispatch.request.v1.schema.json` and `shc-dispatch.reply.v1.schema.json`.

```json
{ "schemaVersion": 1, "runId": "7f0c...", "branchId": "main", "correlationId": "shcDispatch-14",
  "decisionPoint": "shcDispatch", "decisionVersion": 2, "simTimeS": 161.223,
  "order": { "batch": 0, "index": 0, "requestSeq": 41 },
  "request": { "shcId": "SHC01", "nodeId": "PARK1", "x": 0, "z": 40, "jobs": [ ... ], "wtpPads": [ ... ] } }
```

```json
{ "schemaVersion": 1, "runId": "7f0c...", "branchId": "main", "correlationId": "shcDispatch-14", "reply": { "jobId": "J1" } }
```

- Lengths are metres. `simTimeS` and `readyAt` are seconds of **simulated** time; the timeout is milliseconds of **wall** time.
- `jobId` must be there. `null` declines: the carrier parks, and no fallback answers. Leaving it out is an error.
- `twinCarry` only goes with a job offered with a `twin`. Left out or `true`: exactly that pair. `false`: the named box alone.
  Never `null`, and never with a declined job. `false` on a single job says nothing new and is allowed.
- A field that does not apply is left out, not `null`. `null` is used only where the schema says so (`occupiedBy`, `claimedBy`).
- A field the contract does not know is an error on both sides, so a misspelt `twinCarry` is never passed over.
- `external/examples/messages.json` holds good and bad messages. The TypeScript tests read it, and so does the .NET example:
  `dotnet run --project src/sims/terminal-twin/external/dotnet/ShcDispatcher -- --check src/sims/terminal-twin/external/examples`
  (it also checks repeated and changed questions).

A change of the request or reply shape (`DECISION_CONTRACT_VERSIONS.shcDispatch`) needs a new contract version and new schema files.

## Batches

The simulated clock stands still while a question is open (`asyncMode: 'pause'`, always). A **batch** is every `shcDispatch`
request that is open once the engine has nothing left to do at this time (`external/batches.ts#nextBatch`), in the order of
their `DecisionRequested` events (`order.requestSeq`, a number, so 10 comes after 9).

1. All requests of the batch are sent at once.
2. Nothing is applied until each has an answer or has run out of time.
3. The answers are applied in request order, each with everything it sets off at this time, before the next.
4. What is asked meanwhile is the next batch, at the same simulated time.

So the order in which answers arrive never changes a run. It is kept in `diagnostics.arrivals`.

## When an answer fails

One deadline covers a call from sending to the last byte of the body (`--timeout-ms`, default 5,000). An answer on the deadline is
late. The request is then given up. Nothing is sent twice, and redirects are not followed.

| What happens | `outcome` in the file | Engine |
|---|---|---|
| A usable answer | `reply` | the choice is checked and carried out |
| No whole answer in time | `timeout` | `DecisionFailed`, the fallback strategy answers (`--fallback`) |
| No connection, not HTTP 200, not JSON, wrong identity or version, unknown field, a job or pair that was not offered | `failure` with a code (`contract.ts#FAILURE_CODES`) | same |
| A late or second answer | not in the call; counted in `diagnostics` when the transport sees it. Over HTTP it does not: the connection is closed at the deadline | nothing |

## When the choice is out of date

Two carriers asked in one batch can name the same job. The first one applied has it. The reply of the other, or its fallback, is
**stale**: `ShcDispatchStale` says why (`job-taken`, `no-access`, `pair-broken`). Nothing is taken over, by halves or with
another partner. The carrier asks again under a new ID if other work is on offer than before, else it waits
(`engine/subsystems/shc.ts#dropStaleChoice`). This cannot go round at one time: an offer changes only when a carrier takes or returns work.

These checks hold for outside replies and their fallbacks. A handler passed to `createSimulation` is still trusted, so the
deliberately broken sets fail as they should.

## Identity, stop and restore

`runId`, `branchId` and `correlationId` together name one question for good. The same three come again only after a restore, with
the same body, so a service can answer from memory. The example does: two equal requests at one moment share one computation,
and another body under the same name gets HTTP 409. It compares the JSON, whatever the order of the keys, and forgets everything when it stops.

`Recorder` (`external/recorder.ts`) is the programming interface; a checkpoint has no command line flag.

- `checkpoint()` holds the engine snapshot, the calls so far and the answers of the open batch that are in already.
- `restore(checkpoint)` sends only the questions without an answer. Callbacks from before it are ignored, though the IDs are the same.
- To go on twice from one checkpoint, give the second one its own name: `restore(checkpoint, { branchId: 'b' })`. A recorder refuses to take one branch back past
  calls it has sent; a new process cannot know, so there it is up to you.
- `stop()` ends a recording for good, unless a checkpoint is restored after it. After the end of the run it does nothing.

## The file

One JSON file, one call and one event per line. It holds the whole scenario, the seed, the engine and contract versions, and:

- `calls`: the question, the first `outcome`, and the `consequence` the engine made of it (who chose, what, `assigned`,
  `declined`, `stale`, `no-pad` or `engine-stopped`).
- `start` and `events`: one hash for the filling of the yard before the start, then time, type and hash of every event. Only the
  measured `wallLatencyMs` is left out of a hash.
- `result`: the run summary. `diagnostics`: wall time and arrivals, never compared.

It never holds the address of the service, a header or what a broken answer said. It does hold the scenario, so look at a scenario of your own before you share it.

A replay takes the same path as the recording (`batches.ts`), with no transport and no timer. It compares each question before it
gives the recorded answer, then the consequence and the events, and at the end the results. It stops at the first difference
and names the entry, carrier, simulated time and field. To see the whole event that differs, replay the file with `--events` here and in a
checkout where it still fits (same `ENGINE_VERSION`), and give both logs to `tt:diff`.

A file replays only with the `ENGINE_VERSION` it was made with. `external/examples/recording.golden.json` is a small one with a
timeout, a broken answer and a stale choice: `pnpm run tt:external replay src/sims/terminal-twin/external/examples/recording.golden.json`.
After a new engine version, make it again: `UPDATE_GOLDEN=1 pnpm exec vitest run --project terminal-twin external-replay`.

## Limits

Loopback HTTP only, one decision point, no keep-running clock, no equipment feed. Measured cost: [reports/external-dispatch-report.md](reports/external-dispatch-report.md).
