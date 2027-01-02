# Shuttle dispatch from an outside program: parity and cost

Engine 0.101.0, 2027-01-02, a 4-CPU cloud container, Node 22.24, .NET SDK 10.0.116 (Release build). How it works: [external-dispatch.md](../external-dispatch.md) (#666).

## Does the .NET example do what our own rule does?

`nearest-job` in C# over HTTP against our `nearest-job` through the same batches (`--in-process nearest-job`), both with
`--strategy shcDispatch=nearest-job`, compared with `tt:external compare`, then replayed with the service stopped.

| Fixture | Calls | Most jobs on offer | Requests, choices, results | Event-log hash | Replay | Median per call |
|---|---|---|---|---|---|---|
| `shc-paired-dual-cycle` | 32 | 1 | same | same | same | 1.4 ms |
| `shc-queue-chained` | 24 | 3 | same | same | same | 1.6 ms |
| `stow-mixed-20-40` | 186 | 3 | same | same | same | 1.3 ms |
| `twin-discharge-shc` | 6 | 1 (pairs) | same | same | same | 2.5 ms |

With one job on offer any rule agrees, so the first and last rows show that the path works, not that the rule is the same. In the
two middle ones `oldest-job` chooses otherwise (from entry 13 and entry 34). The first call of a run took up to 173 ms: .NET starting up.

With every fifth answer 400 ms late and `--timeout-ms 200`, 6 of 32 calls fell back; with no service, all 32. Both runs ended with no
broken invariant and replayed the same.

## What it costs

- **A run without it: nothing measurable.** Three runs each of `main` and this branch, in turn: 20 x `shc-queue-chained` 927, 961
  and 1,007 ms against 938, 963 and 989 ms; the TTI peak day to 1.5 h 6.8, 7.6 and 7.0 s against 7.0, 7.6 and 7.1 s. Same hash on
  both (`1c8a39c4512206`). The app does not load `external/`.
- **Recording and replay: about 10% more.** TTI peak day to 2 h with sweeps only, 49,645 events, 306 calls in 299 batches, answered
  in process: 14.1 s plain, 15.6 s recorded, 15.9 s replayed. Most of it is hashing each event. The file is 5.3 MB, of which 3.8 MB are the requests: about 12 kB each.
- **The service**: about 1.5 ms per call here, so a few hundred calls add less than a second.
- 4 of those 306 calls were stale and asked again, so that happens on a real day, not only in the tests.

**Limits:** one machine, one run per figure for recording and replay, and wall times that move by about 10% between runs.
