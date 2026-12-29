/* eslint-disable */
/**
 * Reference calculation behind the yard view mockup (data.json): one peak-day run stopped at 8 h. Throwaway code: copy the rules, not the style.
 * The yard crane figures and digging lifts come from the reference data for issue 516, so both sets of pages agree:
 *   git show 525d17427606f07687bdbd6c879c52a6f4b1da98:.ai/plans/terminal-pages/data.json > /tmp/516.json
 * Run from the repo root (about a minute and a half): node_modules/.bin/tsx .ai/plans/terminal-twin-yard-view/extract.ts /tmp/data.json /tmp/516.json
 */
import { createSimulation } from '../../../src/sims/terminal-twin/engine/index.ts'
import { presets } from '../../../src/sims/terminal-twin/scenario/presets.ts'
import { blockersOf, computeRetrievalRanks } from '../../../src/sims/terminal-twin/engine/subsystems/rehandle.ts'
import { yardBoxView, yardGroupBreak } from '../../../src/sims/terminal-twin/engine/decisions/yardGrouping.ts'
import { readFileSync, writeFileSync } from 'node:fs'
const cfg: any = (presets as any)['TTI Algeciras, peak day']({}); const H = 8, END = H*3600
const sim: any = createSimulation(cfg); sim.runUntil({ time: END })
const st: any = sim.snapshot().state, evs: any[] = sim.eventLog(), ser = sim.kpiSeries().series
const ids = Object.keys(st.yardBlocks).sort(), now = st.now
const z = () => Array(H).fill(0)
const B: any = {}; for (const b of ids) B[b] = { id: b, in: z(), out: z(), dig: z(), lost: z(), truckS: z(), truckN: z(), fill: [], cranes: {}, waitingNow: [] }
for (const b of ids) for (const k of [1,2]) B[b].cranes[`${b}-ASC${k}`] = { ship: 0, truck: 0, dig: 0, now: null }
const hr = (t: number) => Math.min(H-1, Math.floor(t/3600))
const spread = (arr: number[], a: number, b: number) => { for (let h=0;h<H;h++) arr[h] += Math.max(0, Math.min(b,(h+1)*3600)-Math.max(a,h*3600)) }
const from = new Map<string,string>(), open: any = {}, wait: any = {}, stall: any = {}, everDug = new Set<string>()
for (const e of evs) { const p = e.payload
  if (e.type==='AscRetrieved' && !p.rehandle) { from.set(p.containerId, p.blockId); B[p.blockId].out[hr(e.t)]++ }
  if (e.type==='AscStacked') B[p.blockId][p.rehandle ? 'dig' : 'in'][hr(e.t)]++
  if (e.type==='RehandleRequired') everDug.add(p.containerId)
  if (e.type==='AscJobAssigned') open[p.ascId] = { t: e.t, k: p.rehandle?'dig':p.stallId?'truck':'ship' }
  if (e.type==='AscReady' && open[p.ascId]) { const o=open[p.ascId]; B[p.blockId].cranes[p.ascId][o.k] += e.t-o.t; delete open[p.ascId] }
  if (e.type==='TruckStallAssigned') stall[p.truckId] = { b: p.blockId }
  if (e.type==='TruckAtStall' && stall[p.truckId]) stall[p.truckId].t = e.t
  if (e.type==='TruckInterchangeDone' && stall[p.truckId]?.t !== undefined) { const s=stall[p.truckId]; B[s.b].truckS[hr(e.t)] += e.t-s.t; B[s.b].truckN[hr(e.t)]++; delete stall[p.truckId] }
  if (e.type==='StsWaitingForBox') wait[p.stsId] = { t: e.t, c: p.containerId }
  if (e.type==='StsBoxWaitEnded') { const w=wait[p.stsId]; const b=from.get(p.containerId); if (w && b) spread(B[b].lost, w.t, e.t); delete wait[p.stsId] } }
for (const [a,o] of Object.entries(open) as any[]) { const b=a.split('-')[0]; B[b].cranes[a][o.k] += now-o.t; B[b].cranes[a].now=o.k }
const names: any = {}; for (const v of cfg.vessels) names[v.id] = v.name ?? v.id
for (const [s,w] of Object.entries(wait) as any[]) { const y:any=Object.values(st.yardSlots).find((q:any)=>q.containerId===w.c); const b=from.get(w.c)??y?.blockId; if (b) { spread(B[b].lost, w.t, now); B[b].waitingNow.push({ sts: s, s: Math.round(now-w.t), box: w.c, where: st.containers[w.c].custody.kind }) } }
const booked = new Map<string, any>(); for (const v of Object.values(st.vesselSlots) as any[]) if (v.plannedContainerId) booked.set(v.plannedContainerId, v)
const pk = new Map<string,string>(); for (const w of Object.values(st.workPackages) as any[]) for (const s of (w.slotIds ?? w.moves?.map((m:any)=>m.slotId) ?? [])) pk.set(s, w.stsId)
const box: any[] = []; const vs = Object.keys(st.vessels)
for (const b of ids) { const rk = computeRetrievalRanks(st, cfg, b); const L: any[] = []; B[b].wanted=0; B[b].blocked=0; const extra = new Set<string>()
  for (const y of Object.values(st.yardSlots) as any[]) { if (y.blockId!==b) continue; const c = st.containers[y.containerId]; const bk = booked.get(c.id)
    const berth = bk && st.vessels[bk.vesselId].status==='berthed'
    const bl = berth ? blockersOf(st,y).filter((q:any)=>(rk.get(q.containerId)??1e9)>rk.get(c.id)!) : []
    if (berth) { B[b].wanted++; if (bl.length) { B[b].blocked++; bl.forEach((q:any)=>extra.add(q.containerId)) } }
    const o = st.loadOrders[c.id]
    const kind = !c.full ? 3 : ({ IMPORT:0, EXPORT:1, TRANSSHIPMENT:2, STORAGE:3 } as any)[c.props.direction]
    box.push([ids.indexOf(b), y.bay, y.row, y.tier, y.span, kind, Math.round(10*(now-(c.yardSince??0))/86400)/10, berth ? bl.length : -1, c.reefer?1:0])
    if (berth && bl.length) L.push({ id: c.id, ship: names[bk.vesselId], sts: o?.stsId ?? pk.get(bk.id) ?? null, n: bl.length, called: !!o, seq: o?.seq ?? 1e6+rk.get(c.id)!, at: `${y.bay}-${y.row}-${y.tier}` }) }
  L.sort((a,c)=>a.seq-c.seq); B[b].next = L.slice(0,6); B[b].calledBlocked = L.filter(q=>q.called).length; B[b].extra = extra.size
  B[b].fill = ser['yard.fill-pct'].entities[b].hourly.map((x:number)=>Math.round(x*10)/10)
  B[b].jobs = (Object.values(st.ascJobs) as any[]).filter(j=>j.blockId===b).map(j=>({ box: j.containerId, kind: j.kind==='rehandle'?'dig':(j.stallId||j.truckId)?(j.kind==='retrieve'?'load truck':'unload truck'):(j.kind==='retrieve'?'fetch for ship':'stack from ship'), crane: j.ascId }))
  B[b].pads = (Object.values(st.wtpPads) as any[]).filter(w=>w.blockId===b).map(w=>w.containerId?'box':w.claimedBy?'claimed':'free')
  B[b].stalls = (Object.values(st.landside.stalls) as any[]).filter(s=>s.blockId===b).map(s=>s.truckId ? { truck: s.truckId, at: stall[s.truckId]?.t!==undefined, s: stall[s.truckId]?.t!==undefined?Math.round(now-stall[s.truckId].t):null } : null) }
const at = new Map<string, any>()
for (const y of Object.values(st.yardSlots) as any[]) for (let k = 0; k < y.span; k++) at.set([y.blockId, y.bay + k, y.row, y.tier].join(), y)
for (const b of ids) B[b].onTop = [0, 0]
for (const y of Object.values(st.yardSlots) as any[]) { const w = y.tier > 1 && at.get([y.blockId, y.bay, y.row, y.tier - 1].join()); if (!w) continue
  B[y.blockId].onTop[1]++; if (yardGroupBreak(yardBoxView(st.containers[y.containerId]), yardBoxView(st.containers[w.containerId])) !== 'mixed') B[y.blockId].onTop[0]++ }
for (const b of ids) for (const k of ['lost','truckS']) B[b][k]=B[b][k].map(Math.round)
const asc = JSON.parse(readFileSync(process.argv[3]!, 'utf8')).asc
for (const b of ids) { for (const k of [1,2]) { const { now, box, hr, cyc, b2, dig } = asc[`${b}-ASC${k}`]; B[b].cranes[`${b}-ASC${k}`] = { now, box, hr, cyc, b2, dig } }
  B[b].dig = z().map((_: number, h: number) => asc[`${b}-ASC1`].dig[h] + asc[`${b}-ASC2`].dig[h]) }
writeFileSync(process.argv[2] ?? 'data.json', JSON.stringify({ ids, blocks: B, ships: vs.map(v=>({ name: names[v], status: st.vessels[v].status, load: st.vessels[v].remainingLoad, dis: st.vessels[v].remainingDischarge })), box }))
