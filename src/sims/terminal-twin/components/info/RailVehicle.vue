<script setup lang="ts">
/**
 * A wagon or the locomotive from the side, in metres: x 0 is its middle, y 0 the top of the rail, y up (the parent turns the axis over).
 * The same machines with the same measures as the 3D models (`assets/generators/tt_assets/trains.py`): a 60 ft Sgns wagon on Y25 bogies
 * behind a Vossloh Euro 4000, or wells of a Gunderson Maxi-Stack behind an EMD SD70ACe.
 */
import type { WagonType } from '../../scenario/types'

defineProps<{ kind: 'wagon' | 'loco'; set: WagonType }>()

/** Posts of a well's side, and the louvres of a Euro 4000's five grilles. */
const POSTS = Array.from({ length: 13 }, (_, i) => (i - 6) * 1.02)
const GRILLES = [-7.2, -4.3, -1.35, 1.65, 4.6]
const DOORS = Array.from({ length: 8 }, (_, i) => -4.68 + i * 0.94)
</script>

<template>
  <!-- 60 ft flat wagon -->
  <g v-if="kind === 'wagon' && set === 'flat-60'">
    <g
      v-for="b in [-7.1, 7.1]"
      :key="b"
      :transform="`translate(${b} 0)`"
    >
      <path
        class="iron"
        d="M-1.56 .82V.7L-.5 .62-.38 .4H.38L.5 .62 1.56 .7V.82Z"
      />
      <template
        v-for="a in [-0.9, 0.9]"
        :key="a"
      >
        <circle
          class="wheel"
          :cx="a"
          cy=".46"
          r=".46"
        />
        <circle
          class="hub"
          :cx="a"
          cy=".46"
          r=".15"
        />
      </template>
    </g>
    <path
      class="iron"
      d="M-9.82 .84H-9.66V.97H-9.2V1.12H-9.66V1.25H-9.82ZM9.82 .84H9.66V.97H9.2V1.12H9.66V1.25H9.82Z"
    />
    <path
      class="frame"
      d="M-9.25 1.16V.85L-6.2 .8-4.7 .5H4.7L6.2 .8 9.25 .85V1.16Z"
    />
  </g>

  <!-- one well, with the trucks it shares; it is drawn over the boxes that stand in it -->
  <g v-else-if="kind === 'wagon'">
    <template
      v-for="a in [-8.99, -7.21, 7.21, 8.99]"
      :key="a"
    >
      <circle
        class="wheel"
        :cx="a"
        cy=".48"
        r=".48"
      />
      <circle
        class="hub"
        :cx="a"
        cy=".48"
        r=".15"
      />
    </template>
    <path
      class="iron"
      d="M-8.1 1.1H-7V1.3H-8.1ZM7 1.1H8.1V1.3H7Z"
    />
    <path
      class="frame"
      d="M-7.05 1.4V1L-6.4 .34H6.4L7.05 1V1.4Z"
    />
    <path
      class="seam"
      :d="POSTS.map((x) => `M${x} .42V1.26`).join('') + 'M-7.05 1.27H7.05'"
    />
  </g>

  <!-- Euro 4000: the same cab at both ends -->
  <g v-else-if="set === 'flat-60'">
    <path
      class="iron"
      d="M-11.51 .84H-11.35V.98H-10.8V1.12H-11.35V1.25H-11.51ZM11.51 .84H11.35V.98H10.8V1.12H11.35V1.25H11.51ZM-10.95 .25H-10.6V1H-10.95ZM10.95 .25H10.6V1H10.95ZM-2.3 .86V.34L-2.1 .2H2.1L2.3 .34V.86ZM2.7 .3H4.1V.86H2.7ZM-4.1 .15H-2.6V.86H-4.1Z"
    />
    <g
      v-for="b in [-7.3, 7.3]"
      :key="b"
      :transform="`translate(${b} 0)`"
    >
      <template
        v-for="a in [-1.8, 0, 1.8]"
        :key="a"
      >
        <circle
          class="wheel"
          :cx="a"
          cy=".53"
          r=".53"
        />
        <circle
          class="hub"
          :cx="a"
          cy=".53"
          r=".17"
        />
      </template>
      <path
        class="iron"
        d="M-2.5 .95V.72H2.5V.95Z"
      />
    </g>
    <path
      class="body"
      d="M11.02 .98 11.12 1.5 11.1 2.1 10.98 2.48 10.28 3.62 10.02 3.88 9.6 4 8.9 4.06H-8.9L-9.6 4-10.02 3.88-10.28 3.62-10.98 2.48-11.1 2.1-11.12 1.5-11.02 .98Z"
    />
    <template
      v-for="s in [-1, 1]"
      :key="s"
    >
      <g :transform="`scale(${s} 1)`">
        <path
          class="sweep"
          d="M11.02 .98 11.12 1.5 11.1 2.1 10.98 2.48 10.28 3.62 10.02 3.88 9.6 4 9.35 4.03 9.2 3.5 8.6 2.7 7.9 1.75 7.55 .98Z"
        />
        <path
          class="glass"
          d="M9.42 2.55H10.1L9.92 3.3H9.42ZM10.95 2.57 10.38 3.49 10.24 3.42 10.78 2.57ZM8.66 2.67H9.06V3.29H8.66Z"
        />
        <path
          class="seam"
          d="M8.47 1.4V3.52H9.25V1.4"
        />
        <circle
          class="lamp"
          cx="10.95"
          cy="2.2"
          r=".15"
        />
      </g>
    </template>
    <path
      class="iron"
      d="M-11.05 .98H11.05V1.3H-11.05ZM-7.6 4.06H7.6V4.14H-7.6ZM-1.45 4.14H-.35V4.26H-1.45Z"
    />
    <rect
      v-for="x in GRILLES"
      :key="x"
      class="grille"
      :x="x"
      y="2.64"
      width="2.6"
      height=".96"
    />
    <path
      class="seam"
      :d="GRILLES.map((x) => `M${x} 2.88h2.6M${x} 3.12h2.6M${x} 3.36h2.6`).join('')"
    />
  </g>

  <!-- SD70ACe: one cab, a nose ahead of it, a hood with a walkway behind -->
  <g v-else>
    <path
      class="iron"
      d="M-11.3 .7H-10.5V1H-11.3ZM11.3 .7H10.5V1H11.3ZM-10.5 .3-10.8 .2-10.6 1H-10ZM10.5 .3 10.8 .2 10.6 1H10ZM-3.8 .98V.5L-3.5 .22H3.5L3.8 .5V.98ZM-9.3 1.04H9.3V1.46H-9.3Z"
    />
    <g
      v-for="b in [-7.29, 7.29]"
      :key="b"
      :transform="`translate(${b} 0)`"
    >
      <template
        v-for="a in [-2.07, 0, 2.07]"
        :key="a"
      >
        <circle
          class="wheel"
          :cx="a"
          cy=".53"
          r=".53"
        />
        <circle
          class="hub"
          :cx="a"
          cy=".53"
          r=".17"
        />
      </template>
      <path
        class="iron"
        d="M-2.7 1V.75H2.7V1Z"
      />
    </g>
    <path
      class="body"
      d="M-9.4 1.84V4.46H5.95V1.84ZM8.2 1.84H9.98V2.72L9.72 3.22 9.5 3.32 8.2 3.5Z"
    />
    <path
      class="sweep"
      d="M5.95 1.84H8.36V3.42L8.12 4.36 7.95 4.62 7.6 4.74 6.2 4.76 5.95 4.7Z"
    />
    <path
      class="iron"
      d="M-10.5 1.42H10.5V1.84H-10.5ZM-9.3 3.62-9.1 4.5-8.9 4.74H-5.6L-5.4 4.5-5.2 3.62ZM2.75 3.82H5.95V4.72H2.75ZM-1.5 4.46H-.5V4.76H-1.5Z"
    />
    <path
      class="glass"
      d="M6.3 3.36H7V4.1H6.3ZM7.15 3.36H7.85V4.1H7.15ZM8.3 3.48 8.12 4.2 8 4.2 8.18 3.48Z"
    />
    <path
      class="seam"
      :d="DOORS.map((x) => `M${x - 0.47} 1.98V3.34`).join('') + 'M2.84 1.98V3.34M-9.3 3.42H5.9'"
    />
    <path
      class="rails"
      d="M-10.5 1.84V2.86H-9.5M-9.7 2.92H3.7L3.84 1.84M-6.7 1.84V2.92M-3.7 1.84V2.92M-.7 1.84V2.92M2.3 1.84V2.92M10.5 1.84V2.86H9.9"
    />
    <circle
      class="lamp"
      cx="9.9"
      cy="2.95"
      r=".15"
    />
  </g>
</template>

<style scoped>
.iron,
.wheel {
  fill: color-mix(in srgb, var(--tt-text) 78%, var(--tt-surface-raised));
}

.hub {
  fill: var(--tt-surface-raised);
}

.frame {
  fill: var(--tt-text-muted);
}

.body {
  fill: color-mix(in srgb, var(--tt-text-muted) 30%, var(--tt-surface-raised));
  stroke: var(--tt-text-muted);
  stroke-width: 0.08;
}

.sweep {
  fill: var(--tt-plan-sts);
}

.glass {
  fill: var(--tt-plan-water);
}

.grille {
  fill: var(--tt-text-muted);
}

.lamp {
  fill: var(--tt-surface-raised);
  stroke: var(--tt-text-muted);
  stroke-width: 0.06;
}

.seam,
.rails {
  fill: none;
  stroke: color-mix(in srgb, var(--tt-surface-raised) 60%, transparent);
  stroke-width: 0.07;
}

.body ~ .seam,
.rails,
g .sweep ~ .seam {
  stroke: color-mix(in srgb, var(--tt-text) 45%, transparent);
}
</style>
