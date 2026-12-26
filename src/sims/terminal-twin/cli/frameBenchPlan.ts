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
