/**
 * Rendering-budget guard (#326), the pure part: compares the draw calls and triangles one frame drew at a fixed camera
 * with that camera's budget and words the failure. The smoke spec `terminal-twin-render-budget.smoke.ts` measures;
 * the budgets live in `renderBudget.budget.ts`. `RENDER_BUDGET_UPDATE=1` on the smoke run writes the measured counts
 * there (`updateBudgetSource`) and swaps the old reason for a placeholder the author fills in. Unit test: `tests/render-budget.test.ts`.
 */

export interface RenderCounts {
  calls: number
  triangles: number
}

/** One message per count over `budget * (1 + tolerance)`; empty when the frame is within budget. */
export function renderBudgetFailures(camera: string, measured: RenderCounts, budget: RenderCounts, tolerance: number, file: string): string[] {
  const counts: [keyof RenderCounts, string][] = [
    ['calls', 'draw calls'],
    ['triangles', 'triangles'],
  ]
  const failures: string[] = []
  for (const [key, label] of counts) {
    const allowed = Math.floor(budget[key] * (1 + tolerance))
    if (measured[key] <= allowed) continue
    failures.push(
      `${camera}: ${measured[key]} ${label} is over the budget of ${budget[key]} (+${Math.round(tolerance * 100)} % tolerance allows ${allowed}). ` +
        `A heavier scene is a reviewed change: raise the budget in ${file} in the same PR (RENDER_BUDGET_UPDATE=1 writes the measured counts there).`,
    )
  }
  return failures
}

/** Marks the reason line `updateBudgetSource` adds; a unit test fails while the committed budget file still holds it. */
export const RENDER_BUDGET_TODO = 'TODO(render-budget)'

const fmt = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '_')

/**
 * The budget file's source with each camera's budget set to `measured` (raised or lowered: a lighter scene gives its
 * room back) and the comment above the budgets replaced by a reason placeholder naming the old and new counts: the file
 * says why the current counts are what they are, git has the earlier reasons. Unchanged when every count already matches.
 */
export function updateBudgetSource(source: string, measured: Record<string, RenderCounts>, date: string): string {
  const changes: string[] = []
  let out = source
  for (const [camera, m] of Object.entries(measured)) {
    const key = /^[A-Za-z]+$/.test(camera) ? camera : `'${camera}'`
    const re = new RegExp(`^(\\s*)${key.replace(/[-']/g, (c) => `\\${c}`)}: \\{ calls: (\\d+), triangles: ([\\d_]+) \\},$`, 'm')
    const hit = re.exec(out)
    if (!hit) throw new Error(`no budget line for ${camera}`)
    const [calls, triangles] = [Number(hit[2]), Number(hit[3].replace(/_/g, ''))]
    if (calls === m.calls && triangles === m.triangles) continue
    changes.push(`${camera} ${calls} to ${m.calls} calls and ${fmt(triangles).replace(/_/g, ',')} to ${fmt(m.triangles).replace(/_/g, ',')} triangles`)
    out = out.replace(re, `${hit[1]}${key}: { calls: ${m.calls}, triangles: ${fmt(m.triangles)} },`)
  }
  if (changes.length === 0) return source
  const start = /^([ \t]*)start: /m.exec(out)
  if (!start) throw new Error('no start budget line')
  const todo = `${start[1]}// ${RENDER_BUDGET_TODO} re-measured ${date}: ${changes.join('; ')}. Say what got heavier or lighter and why.\n`
  return out.slice(0, start.index).replace(/(\n[ \t]*\/\/[^\n]*)+\n$/, '\n') + todo + out.slice(start.index)
}
