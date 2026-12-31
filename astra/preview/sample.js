---
layout: null
---
/* The demo's library, filled in by Jekyll from _data/astra_library.json (songs, playlists, players, lyrics)
   and _data/astra_lengths.json (how long each song really is). Change it there, not here. */
window.ASTRA_SAMPLE = { version: {{ site.data.demos.astra.version | jsonify }}, library: {{ site.data.astra_library | jsonify }}, lengths: {{ site.data.astra_lengths | jsonify }} };
