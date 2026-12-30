/**
 * What draws each page of the registry (`pages.ts`). Only `InfoWindow.vue` imports this: the pages import the registry for
 * their links, and in an import circle Vite reloads the whole app for every edit of a page instead of swapping it.
 */
import type { Component } from 'vue'
import type { PageView } from './pages'
import BlockPage from './BlockPage.vue'
import EquipmentPage from './EquipmentPage.vue'
import QuayCranePage from './QuayCranePage.vue'
import QuayCranesPage from './QuayCranesPage.vue'
import ShuttlePage from './ShuttlePage.vue'
import ShuttlesPage from './ShuttlesPage.vue'
import YardCranePage from './YardCranePage.vue'
import YardCranesPage from './YardCranesPage.vue'
import YardPage from './YardPage.vue'

export const PAGE_COMPONENTS: Record<PageView, Component> = { BlockPage, EquipmentPage, QuayCranePage, QuayCranesPage, ShuttlePage, ShuttlesPage, YardCranePage, YardCranesPage, YardPage }
