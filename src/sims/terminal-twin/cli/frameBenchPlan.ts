/** The pure part of `tt:frame-bench`: which build runs when, and what a result file is called. */

/** The order of the runs, by build index. Every second pass is reversed (A B, B A), so a laptop that warms up favours neither. */
export function runOrder(builds: number, passes: number): number[] {
  const once = Array.from({ length: builds }, (_, i) => i)
  return Array.from({ length: passes }, (_, p) => (p % 2 === 0 ? once : [...once].reverse())).flat()
}

/** `terminal-twin-benchmark-<start>-headless-<gpu>-<commit>.json`, as the files in `docs/benchmarks/` are named. */
export function resultName(startedAt: string, gpu: string, commit: string): string {
  const stamp = startedAt.replace(/\.\d+Z$/, 'Z').replace(/[-:]/g, '')
  const model = /Direct3D|ANGLE/.test(gpu) ? (/ANGLE \([^,]*, ([^,]*?)(?: \(0x| Direct3D|,)/.exec(gpu)?.[1] ?? gpu) : gpu
  const slug = model
    .toLowerCase()
    .replace(/\((r|tm)\)/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
  return `terminal-twin-benchmark-${stamp}-headless-${slug}-${commit}.json`
}

/** Software WebGL: its frame times say nothing about a graphics card. */
export const isSoftware = (gpu: string | null): boolean => !gpu || /swiftshader|llvmpipe|software|basic render/i.test(gpu)

/** A probe this many times slower than the fastest one was not run at full speed (efficiency cores: about 3.6 times). */
const SLOW_FACTOR = 2
/** Above this share of slow probes the run says more about the machine than about the build. */
const MAX_SLOW_SHARE = 0.1

/**
 * The share of a run's speed probes (a fixed piece of work, in ms) that came out slow, and whether that voids the run.
 * `all` holds the probes of every run so far: a run that was slow from start to end shows against another one.
 */
export function slowdown(run: readonly number[], all: readonly number[] = run): { share: number; void: boolean } {
  if (run.length === 0) return { share: 0, void: true }
  const sorted = [...all].sort((a, b) => a - b)
  const fast = sorted[Math.floor(sorted.length * 0.05)]
  const share = run.filter((ms) => ms > fast * SLOW_FACTOR).length / run.length
  return { share, void: share > MAX_SLOW_SHARE }
}
