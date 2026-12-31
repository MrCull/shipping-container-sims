/**
 * What draws each page of the registry (`pages.ts`). Only `InfoWindow.vue` imports this: the pages import the registry for
 * their links, and in an import circle Vite reloads the whole app for every edit of a page instead of swapping it.
 */
import type { Component } from 'vue'
import type { PageView } from './pages'
import ChartsHost from '../ChartsHost.vue'
import BlockPage from './BlockPage.vue'
import EquipmentPage from './EquipmentPage.vue'
import OverviewPage from './OverviewPage.vue'
import QuayCranePage from './QuayCranePage.vue'
import QuayCranesPage from './QuayCranesPage.vue'
import ReportPage from './ReportPage.vue'
import ShuttlePage from './ShuttlePage.vue'
import ShuttlesPage from './ShuttlesPage.vue'
import TrainPage from './TrainPage.vue'
import TrainsPage from './TrainsPage.vue'
import YardCranePage from './YardCranePage.vue'
import YardCranesPage from './YardCranesPage.vue'
import YardPage from './YardPage.vue'

export const PAGE_COMPONENTS: Record<PageView, Component> = { BlockPage, ChartsHost, EquipmentPage, OverviewPage, QuayCranePage, QuayCranesPage, ReportPage, ShuttlePage, ShuttlesPage, TrainPage, TrainsPage, YardCranePage, YardCranesPage, YardPage }
