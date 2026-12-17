import { useSimsStore } from '@/stores/sims'
import type { SimDefinition } from '@/types/sim'

/**
 * Registers all known sims into the Pinia store via glob discovery.
 * The build (`vite-seo-pages.ts`) reads the same definitions for each sim's static head and the sitemap.
 */
export function useSimRegistry() {
  const store = useSimsStore()

  async function registerAll() {
    const modules = import.meta.glob<{ definition: SimDefinition }>(
      '@/sims/*/definition.ts',
      { eager: true }
    )

    for (const mod of Object.values(modules)) {
      store.register(mod.definition)
    }
  }

  return { registerAll }
}
