<script>
// Heeler's icons, drawn here: 16-unit strokes in the text colour.
const PATHS = {
  chat:      ['M2.5 4A1.5 1.5 0 0 1 4 2.5h8A1.5 1.5 0 0 1 13.5 4v5.5A1.5 1.5 0 0 1 12 11H7.5l-3 2.5V11H4a1.5 1.5 0 0 1-1.5-1.5z'],
  search:    ['M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10z', 'M10.6 10.6 14 14'],
  refresh:   ['M13 8a5 5 0 1 1-1.5-3.6', 'M13 2.5v3h-3'],
  gear:      ['M2.5 4h6M12.5 4h1', 'M10.5 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z', 'M2.5 8h1.5M7 8h6.5', 'M5.5 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z', 'M2.5 12h7M12.5 12h1', 'M11 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z'],
  close:     ['M4 4l8 8M12 4l-8 8'],
  plus:      ['M8 3v10M3 8h10'],
  pr:        ['M4.5 5.5v5', 'M4.5 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z', 'M4.5 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z', 'M11.5 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z', 'M11.5 10.5V6.5a2 2 0 0 0-2-2H7.5', 'M9 3 7.5 4.5 9 6'],
  issue:     ['M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12z', 'M8 8.8a.8.8 0 1 0 0-1.6.8.8 0 0 0 0 1.6z'],
  check:     ['M3 8.5 6.5 12 13 4.5'],
  cross:     ['M4.5 4.5l7 7M11.5 4.5l-7 7'],
  pending:   ['M8 13A5 5 0 1 0 8 3a5 5 0 0 0 0 10z', 'M8 5.5V8l1.8 1.2'],
  changes:   ['M8 3v6M5 6h6M5 12.5h6'],
  comment:   ['M3 4.5A1.5 1.5 0 0 1 4.5 3h7A1.5 1.5 0 0 1 13 4.5v5A1.5 1.5 0 0 1 11.5 11H8l-3 2.5V11h-.5A1.5 1.5 0 0 1 3 9.5z'],
  archive:   ['M2.5 3.5h11v3h-11z', 'M3.5 6.5v6h9v-6', 'M6.5 9h3'],
  external:  ['M9.5 2.5h4v4', 'M13.5 2.5 8 8', 'M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3'],
  pencil:    ['M10.5 2.5l3 3-8 8H2.5v-3z', 'M9 4l3 3'],
  link:      ['M6.5 9.5l3-3', 'M7.5 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1', 'M8.5 11.5l-1 1A2.5 2.5 0 0 1 4 9l1-1'],
  send:      ['M2.5 8 13.5 2.5 10 13.5 7.5 9z', 'M7.5 9l6-6.5'],
  back:      ['M10 3 5 8l5 5'],
  menu:      ['M2.5 4h11M2.5 8h11M2.5 12h11'],
  more:      ['M3.5 9.1a1.1 1.1 0 1 0 0-2.2 1.1 1.1 0 0 0 0 2.2z', 'M8 9.1a1.1 1.1 0 1 0 0-2.2 1.1 1.1 0 0 0 0 2.2z', 'M12.5 9.1a1.1 1.1 0 1 0 0-2.2 1.1 1.1 0 0 0 0 2.2z'],
  briefcase: ['M2.5 5.5h11v7.5h-11z', 'M6 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5', 'M2.5 9h11'],
  dog:       ['M3 2.5 5.7 5.5h4.6L13 2.5l.4 5.7c0 3.4-2.4 5.8-5.4 5.8s-5.4-2.4-5.4-5.8z', 'M6.2 8.2h.1M9.7 8.2h.1', 'M7.2 10.6h1.6L8 11.5z'],
};

export default {
  name:  'HIcon',
  props: {
    name: { type: String, required: true },
    size: { type: Number, default: 16 },
  },
  computed: {
    paths() {
      return PATHS[this.name] || [];
    },
  },
};
</script>

<template>
  <svg
    class="h-icon"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path
      v-for="(d, i) in paths"
      :key="i"
      :d="d"
    />
  </svg>
</template>

<style scoped>
.h-icon { flex: none; display: inline-block; vertical-align: middle; }
</style>
