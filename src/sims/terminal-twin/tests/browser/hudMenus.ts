/** Opens a HUD menu (`store/hudStore.ts`) unless it is open already; a second click on its button would close it. */
import { expect, type Page } from '@playwright/test'

const MENUS = {
  display: { button: 'tt-display-menu', panel: 'tt-settings' },
  overlays: { button: 'tt-overlays-menu', panel: 'tt-overlays-panel' },
  speeds: { button: 'tt-speed-menu', panel: 'tt-speed-menu-panel' },
} as const

export async function openHudMenu(page: Page, menu: keyof typeof MENUS): Promise<void> {
  const { button, panel } = MENUS[menu]
  if (!(await page.getByTestId(panel).isVisible())) await page.getByTestId(button).click()
  await expect(page.getByTestId(panel)).toBeVisible()
}
