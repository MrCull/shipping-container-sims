<script setup lang="ts">
/** The quay cranes that wait for a box now: for how long, where the box is, and what the yard crane that has to bring it is doing. */
import { computed } from 'vue'
import BoxPlace from './BoxPlace.vue'
import InfoLink from './InfoLink.vue'
import { waitingCranes, yardCause } from '../../modules/infoEquipment'
import { aroundLink, minutes } from '../../modules/infoText'
import type { QuayCranesData } from '../../modules/quayCranes'
import type { YardCranesData } from '../../modules/yardCranes'
import { yardCraneName } from '../../modules/yardCraneText'
import { t } from '../../i18n/messages'

const props = defineProps<{ quay: QuayCranesData; yard: YardCranesData | null }>()

const rows = computed(() =>
  waitingCranes(props.quay).map((c) => {
    const cause = c.box && props.yard ? yardCause(c.box, props.yard) : null
    return { ...c, cause: cause && { crane: cause.crane, text: aroundLink(`info.waiting.${cause.doing}`) } }
  }),
)
const place = aroundLink('info.waiting.box')
</script>

<template>
  <ul
    v-if="rows.length > 0"
    class="list"
    data-testid="tt-info-waiting-cranes"
  >
    <li
      v-for="r in rows"
      :key="r.id"
    >
      <p>
        <InfoLink :to="{ page: 'machine', id: r.id }">
          {{ r.id }}
        </InfoLink> {{ t('info.waiting.for', { time: minutes(r.waitS) }) }}
      </p>
      <p
        v-if="r.box"
        class="note"
      >
        {{ place[0] }}<BoxPlace :box="r.box" />{{ place[1] }}
        <template v-if="r.cause">
          {{ r.cause.text[0] }}<InfoLink :to="{ page: 'machine', id: r.cause.crane.id }">
            {{ yardCraneName(r.cause.crane) }}
          </InfoLink>{{ r.cause.text[1] }}
        </template>
      </p>
    </li>
  </ul>
  <p
    v-else
    class="note"
  >
    {{ t('info.sts.noneWaiting') }}
  </p>
</template>

<style scoped src="./infoPage.css"></style>
