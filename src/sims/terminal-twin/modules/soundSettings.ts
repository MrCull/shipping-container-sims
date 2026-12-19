import { positionalUrls } from './positionalSound'
import { cueUrls } from './soundPlayer'

export const sampleUrls = { ...positionalUrls, ...cueUrls }
export type Sample = keyof typeof sampleUrls
export const truckSamples: Sample[] = ['truckIdle', 'truckEngine']
export const samples = [...truckSamples, ...(Object.keys(sampleUrls) as Sample[]).filter(s => !truckSamples.includes(s))]
// The older global landing cue would double the local impact. Keep it available for comparison.
export const terminalMix = samples.filter(s => s !== 'landed')
const key = 'terminal-twin.enabled-sounds.v1'

export function readSamples(storage: Storage | null): Sample[] {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(key) ?? 'null')
    if (Array.isArray(saved)) return samples.filter(s => saved.includes(s))
  } catch {
    // Ignore unreadable settings.
  }
  return [...terminalMix]
}

export function saveSamples(storage: Storage | null, enabled: Sample[]): void {
  try {
    storage?.setItem(key, JSON.stringify(enabled))
  } catch {
    // Keep the session selection when browser storage is blocked.
  }
}
