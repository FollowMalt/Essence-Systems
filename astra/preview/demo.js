/* Runs Astra's real phone and TV pages with no computer behind them. It answers the pages' own requests from
 * sample.js and plays the songs in preview/songs. It loads before the page's own scripts (tools/astra-app.py adds it).
 * Nothing goes to Astra or Essence, nothing is saved in the visitor's browser: changes last until the page is reloaded. */
(function () {
  "use strict";
  const HERE = new URL(".", document.currentScript.src).href, S = window.ASTRA_SAMPLE, q = new URLSearchParams(location.search);
  const isTv = /tv\.html$/.test(location.pathname);   // (the same file also serves the computer page, astra/computer/)
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const put = (obj, key, value) => { try { Object.defineProperty(obj, key, { configurable: true, writable: true, value }); } catch (e) { /* the browser says no: fine */ } };

  // ---- nothing outlives the page: settings and downloads are kept in memory only
  for (const name of ["localStorage", "sessionStorage"]) {
    const box = new Map();
    put(window, name, { getItem: (k) => (box.has(String(k)) ? box.get(String(k)) : null), setItem: (k, v) => { box.set(String(k), String(v)); },
      removeItem: (k) => { box.delete(String(k)); }, clear: () => box.clear(), key: (i) => [...box.keys()][i] || null, get length() { return box.size; } });
  }
  const shelves = new Map(), nameOf = (r) => (typeof r === "string" ? r : r.url);
  put(window, "caches", {
    open: async (n) => { if (!shelves.has(n)) shelves.set(n, new Map()); const m = shelves.get(n);
      return { match: async (r) => { const x = m.get(nameOf(r)); return x && x.clone(); }, put: async (r, res) => { m.set(nameOf(r), res); },
        delete: async (r) => m.delete(nameOf(r)), keys: async () => [...m.keys()].map((u) => new Request(new URL(u, location.href))) }; },
    delete: async (n) => shelves.delete(n), has: async (n) => shelves.has(n), keys: async () => [...shelves.keys()], match: async () => undefined });
  const set = (k, v) => localStorage.setItem(k, v);
  set("astraLoadAhead", "off");                                 // the real app loads 15 minutes ahead; a visitor's data is their own
  set("astraHls", "0");                                         // (streaming in pieces needs the computer)
  set("astraScene", q.get("theme") || "cosmos");
  if (q.get("motion") === "0") set("astraVisuals", "saver");
  if (q.get("weather")) set("astraWeatherPreview", q.get("weather"));
  if (navigator.serviceWorker) put(navigator.serviceWorker, "register", () => Promise.reject(new Error("Not in the demo")));

  // Back stays inside the app: it never takes the website itself back a page
  const trail = [location.hash]; let going = false;
  addEventListener("hashchange", () => { if (going) going = false; else trail.push(location.hash); }, true);
  put(history, "back", () => { if (trail.length < 2) { location.hash = "#/"; return; } trail.pop(); going = true; location.hash = trail[trail.length - 1] || "#/"; });

  // a demo inside another page never takes the keyboard (or scrolls that page) until someone taps it
  let touched = false;
  for (const t of ["pointerdown", "keydown"]) addEventListener(t, () => { touched = true; }, { capture: true });
  const focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (o) { if (touched || isTv) focus.call(this, Object.assign({ preventScroll: true }, o)); };
  if (!isTv) { const look = document.createElement("style"); look.textContent = "*{scrollbar-width:none!important}*::-webkit-scrollbar{display:none!important}"; document.head.appendChild(look); }

  // ---- the library
  let id = 0;
  const L = S.library, songs = [], artists = [];
  const albums = L.albums.map((a) => {
    let ar = artists.find((x) => x.name === a.artist); if (!ar) { ar = { id: artists.length + 1, name: a.artist, img: false }; artists.push(ar); }
    const mine = a.songs.map((t, i) => {
      const s = { id: ++id, title: t, artist: a.artist, album: a.name, art: true, duration: Math.round(S.lengths[id - 1] || 180), year: a.year, genre: a.genre || "", track: i + 1,
        format: "MP3", bitrate: 320, added: "2026-12-" + String(1 + (id % 28)).padStart(2, "0"), albumArtist: a.artist, artists: [ar] };
      songs.push(s); return s; });
    return { name: a.name, artist: a.artist, year: a.year, art: true, songs: mine, ar, cover: a.cover };
  });
  const byTitle = (t) => songs.find((s) => s.title === t), byId = (n) => songs.find((s) => s.id === +n);
  // newest first, mixing the last three albums so their covers alternate
  const newest = albums.slice(-3).reverse(), late = new Set(newest.flatMap((a) => a.songs));
  const recent = () => [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => newest.map((a) => a.songs[i]).filter(Boolean)).concat(songs.filter((s) => !late.has(s)).reverse());
  const coverOf = (n) => { const s = byId(n), a = s && albums.find((x) => x.songs.includes(s)); return a ? HERE + "covers/" + a.cover + ".jpg" : ""; };
  let lists = L.playlists.map((p, i) => ({ id: i + 1, name: p.name, accent: p.accent, color: "", cover: "", pinned: false, ids: p.songs.map((t) => byTitle(t)).filter(Boolean).map((s) => s.id) }));
  const secs = (ids) => ids.reduce((n, x) => n + byId(x).duration, 0);
  const covers = (ids) => { const seen = new Set(); return ids.filter((x) => { const a = byId(x).album; if (seen.has(a)) return false; seen.add(a); return true; }).slice(0, 4); };
  const listInfo = (p) => ({ id: p.id, name: p.name, accent: p.color || p.accent, color: p.color, cover: p.cover, pinned: p.pinned, songCount: p.ids.length, seconds: secs(p.ids), covers: covers(p.ids) });
  const shuffle = (ids, seed) => { const a = ids.slice(); let x = seed || 1; for (let i = a.length - 1; i > 0; i--) { x = (x * 1103515245 + 12345) % 2147483648; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const mixOf = (name, extra) => { const own = songs.filter((s) => s.artist === name).map((s) => s.id); return own.concat(shuffle(songs.map((s) => s.id).filter((x) => !own.includes(x)), extra).slice(0, 10)); };
  const mixes = [
    { key: "recent", name: "Recently added", description: "The newest songs in your library.", ids: recent().map((s) => s.id).slice(0, 20) },
    { key: "repeat", name: "On Repeat", description: "What you keep coming back to.", ids: shuffle(songs.map((s) => s.id), 77).slice(0, 12) },
    { key: "deep", name: "Deep Cuts", description: "Songs you haven't played in a while.", ids: shuffle(songs.map((s) => s.id), 13).slice(0, 9) },
    ...artists.slice(0, 4).map((a, i) => ({ key: "artist-" + a.id, name: a.name + " Mix", description: a.name + " and music like it from your library.", ids: mixOf(a.name, 31 + i) })),
  ];
  const mixInfo = (m) => ({ key: m.key, name: m.name, description: m.description, songCount: m.ids.length, covers: covers(m.ids) });

  // ---- the radio: every playlist and mix is a station, in today's order, the same at every second for everyone
  const midnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() / 1000; };
  const FREQ = [89.9, 93.7, 98.1, 105.3, 94.9, 101.7, 102.3, 91.3, 96.5, 99.7, 107.1, 106.1, 88.7, 104.1];
  const stations = () => { const day = new Date().getDate();
    return [...lists.filter((p) => p.ids.length > 2).map((p) => ({ key: "p" + p.id, name: p.name, kind: "playlist", ids: p.ids })), ...mixes.map((m) => ({ key: "m-" + m.key, name: m.name, kind: "mix", ids: m.ids }))]
      .slice(0, FREQ.length).map((s, i) => { const ids = shuffle(s.ids, day * 97 + i); return Object.assign(s, { freq: FREQ[i], ids, durs: ids.map((x) => S.lengths[x - 1]) }); }).sort((a, b) => a.freq - b.freq); };
  const slim = (s) => ({ id: s.id, title: s.title, artist: s.artist, album: s.album, art: true, duration: s.duration });
  function onAir(st, now) {
    const total = st.durs.reduce((a, b) => a + b, 0), into = (((now - midnight()) % total) + total) % total;
    let i = 0, t = 0; while (i < st.durs.length - 1 && t + st.durs[i] <= into) t += st.durs[i++];
    let start = now - (into - t); const up = [];
    for (let k = 0; k < 25; k++) { const j = (i + k) % st.ids.length; up.push({ song: slim(byId(st.ids[j])), start }); start += st.durs[j]; }
    return { station: { key: st.key, name: st.name, kind: st.kind, freq: st.freq }, song: up[0].song, start: up[0].start, upcoming: up.slice(1), serverTime: Date.now() / 1000 };
  }

  // ---- the made-up computer (Play on: Computer). It keeps time but makes no sound
  const PC = { items: songs.slice(0, 12), i: 2, at: Date.now(), pos: 41, playing: false, shuffle: false, repeat: "off", context: "Your library" };
  const pcTime = () => { let t = PC.pos + (PC.playing ? (Date.now() - PC.at) / 1000 : 0);
    while (PC.items[PC.i] && t > PC.items[PC.i].duration) { t -= PC.items[PC.i].duration; PC.i = (PC.i + 1) % PC.items.length; PC.pos = t; PC.at = Date.now(); } return t; };
  const pcState = () => { const position = pcTime(), s = PC.items[PC.i]; return { song: s ? slim(s) : null, playing: PC.playing, shuffle: PC.shuffle, repeat: PC.repeat, context: PC.context, position, duration: s ? s.duration : 0,
    upNext: PC.items.slice(PC.i + 1, PC.i + 41).map((x, k) => Object.assign(slim(x), { position: PC.i + 1 + k })), upNextCount: Math.max(0, PC.items.length - PC.i - 1) }; };
  function pcCmd(cmd, v) {
    const pos = pcTime(), go = (i) => { PC.i = (i + PC.items.length) % PC.items.length; PC.pos = 0; PC.at = Date.now(); PC.playing = true; };
    if (cmd === "toggle") { PC.pos = pos; PC.at = Date.now(); PC.playing = !PC.playing; }
    else if (cmd === "next") go(PC.i + 1); else if (cmd === "prev") go(pos > 3 ? PC.i : PC.i - 1); else if (cmd === "jump") go(+v);
    else if (cmd === "seek") { PC.pos = +v || 0; PC.at = Date.now(); }
    else if (cmd === "shuffle") PC.shuffle = !!v;
    else if (cmd === "repeat") PC.repeat = { off: "all", all: "one", one: "off" }[PC.repeat];
    else if (cmd === "remove") PC.items.splice(+v, 1); else if (/^clear/.test(cmd)) PC.items.length = PC.i + 1;
    else if (cmd === "move") { const [x] = PC.items.splice(+v[0], 1); PC.items.splice(+v[1], 0, x); }
  }

  // ---- players, Smart Library, history
  const players = L.players.map((d, i) => ({ id: i + 1, name: d.name, type: d.type, model: d.model, connected: d.connected, lastSynced: "2026-12-30T18:2" + i, on: new Set(d.on.map((x) => x + 1)) }));
  const playerSongs = (d) => new Set(lists.filter((p) => d.on.has(p.id)).flatMap((p) => p.ids));
  const job = { on: false };
  function startJob(name, phase, total, ms, message, done) {
    Object.assign(job, { on: true, name, phase, total, done: 0, message: "", at: 0, kind: /Sync/.test(name) ? "sync" : "smart_scan" });
    const iv = setInterval(() => { job.done++; if (job.done >= total) { clearInterval(iv); job.on = false; job.message = message; job.at = Date.now() / 1000; if (done) done(); } }, ms);
  }
  const fix = (n, title, label, confidence, reason, changes, evidence) => { const s = byTitle(title) || songs[n]; return { id: n, songId: s.id, kind: "metadata", label: s.title + " · " + s.artist, confidence, reason, changes, evidence, canApply: true, canEdit: true, computerOnly: false, picture: "", group: label, fill: {} }; };
  let fixes = [
    fix(1, "Coral Code", "ready", "high", "Fill in what's missing from the album it belongs to", [{ field: "Genre", from: "", to: "Chillwave" }, { field: "Year", from: "", to: "2025" }], ["Same artist", "Same title", "Same length"]),
    fix(2, "Folded Maps", "ready", "high", "The title has the file's track number in it", [{ field: "Title", from: "03 Folded Maps", to: "Folded Maps" }], ["The other songs on the album are written this way"]),
    fix(3, "Echo Valley", "review", "medium", "This song looks like it belongs to an album you have", [{ field: "Album", from: "Unknown album", to: "Static Bloom" }], ["Same artist", "Length is within a second"]),
    fix(4, "Garden Gate", "missing", "medium", "No genre", [{ field: "Genre", from: "", to: "Indie rock" }], ["The rest of the album says so"]),
    fix(5, "Blue Hour", "tidy", "medium", "Extra spaces and capitals", [{ field: "Artist", from: "JUNIPER  FIELDS", to: "Juniper Fields" }], ["Matches 4 other songs"]),
  ];
  let applied = 6, history_ = [
    { batchId: 2, reason: "Smart Library: album details", when: "Yesterday, 6:41 PM", count: 2, undone: false, changes: [{ field: "Year", label: "Undertow", old: "", new: "2025" }, { field: "Track", label: "Undertow", old: "", new: "4" }] },
    { batchId: 1, reason: "You fixed a song", when: "Dec 28, 9:12 PM", count: 1, undone: false, changes: [{ field: "Title", label: "Iron Roses", old: "iron roses (1)", new: "Iron Roses" }] }];
  function applyFix(p) { fixes = fixes.filter((x) => x !== p); applied++;
    history_.unshift({ batchId: Date.now() + p.id, reason: "Smart Library: " + p.reason, when: "Just now", count: p.changes.length, undone: false, changes: p.changes.map((c) => ({ field: c.field, label: p.label, old: c.from, new: c.to })) }); }
  const settings = { themePreset: "galaxy", lightMode: false, reducedEffects: false, smartIntakeOnline: true, version: S.version,
    presets: [["nebula", "Nebula"], ["supernova", "Supernova"], ["deepSpace", "Deep Space"], ["aurora", "Aurora"], ["galaxy", "Galaxy"]].map(([key, name]) => ({ key, name })) };

  const NO = (error, code) => ({ __code: code || 400, error });
  const DEMO = "This is the website's demo, so that part is only in the real Astra.";
  const has = (t, x) => String(t).toLowerCase().includes(x);
  const page = (all, key, u, n) => { const o = +(u.get("offset") || 0), m = +(u.get("limit") || n); return { total: all.length, [key]: all.slice(o, o + m) }; };
  const albumInfo = (a) => ({ name: a.name, artist: a.artist, year: a.year, art: true, songs: a.songs.length });
  function sorted(u) {
    const w = (u.get("q") || "").toLowerCase().trim(), by = u.get("sort");
    const l = songs.filter((s) => !w || has(s.title, w) || has(s.artist, w) || has(s.album, w));
    if (by === "recent") return l.reverse();
    return l.sort((a, b) => (by === "artist" ? a.artist.localeCompare(b.artist) || a.id - b.id : a.title.localeCompare(b.title)));
  }

  function reply(path, u, body, post) {
    let m;
    const is = (re) => (m = path.match(re));
    if (path === "status") return { apiVersion: 8, version: S.version, busy: job.on, job: job.kind || "", current: job.on ? job.name : "", phase: job.phase || "", name: "", done: job.done || 0, total: job.total || 0, queued: [], message: job.message || "", ok: true, finishedAt: job.at || 0, secureUrl: "" };
    if (path === "login" || path === "ping" || path === "phonelog" || path === "played" || path === "prepare") return { ok: true };
    if (path === "stats") return { songs: songs.length, albums: albums.length, artists: artists.length, seconds: secs(songs.map((s) => s.id)) };
    if (path === "recent") return recent().slice(0, +(u.get("limit") || 12));
    if (path === "library/all") return { songs: sorted(u) };
    if (path === "library") return page(sorted(u), "songs", u, 60);
    if (path === "albums") { const w = (u.get("q") || "").toLowerCase(), by = u.get("sort");
      return page(albums.filter((a) => !w || has(a.name, w) || has(a.artist, w)).sort((a, b) => (by === "year" ? b.year - a.year : by === "artist" ? a.artist.localeCompare(b.artist) : a.name.localeCompare(b.name))).map(albumInfo), "albums", u, 60); }
    if (path === "artists") { const w = (u.get("q") || "").toLowerCase();
      return page(artists.filter((a) => !w || has(a.name, w)).map((a) => Object.assign({ songs: songs.filter((s) => s.artist === a.name).length }, a)).sort((a, b) => a.name.localeCompare(b.name)), "artists", u, 60); }
    if (is(/^artists\/(\d+)$/)) { const a = artists[m[1] - 1]; if (!a) return NO("Not here", 404); const own = albums.filter((x) => x.artist === a.name);
      return { id: a.id, name: a.name, img: false, songCount: own.reduce((n, x) => n + x.songs.length, 0), albums: own.map((x) => ({ name: x.name, art: true, real: true, songs: x.songs })), collaborators: artists.filter((x) => (x.id + a.id) % 3 === 0 && x !== a).slice(0, 3) }; }
    if (path === "album") { const a = albums.find((x) => x.name === u.get("name")); if (!a) return NO("Not here", 404);
      return Object.assign(albumInfo(a), { songs: a.songs, artists: [a.ar], seconds: secs(a.songs.map((s) => s.id)), release: null }); }
    if (is(/^song\/(\d+)$/)) { const s = byId(m[1]); return Object.assign({}, s, { playlists: lists.map((p) => ({ id: p.id, name: p.name, on: p.ids.includes(s.id) })), devices: players.map((d) => ({ id: d.id, name: d.name, on: playerSongs(d).has(s.id), locked: playerSongs(d).has(s.id), viaPlaylist: playerSongs(d).has(s.id) })) }); }
    if (is(/^song\/(\d+)\/playlist$/)) { const p = lists.find((x) => x.id === +body.playlistId), n = +m[1]; if (p) { p.ids = p.ids.filter((x) => x !== n); if (body.on) p.ids.push(n); } return { ok: true }; }
    if (is(/^song\/(\d+)\/edit$/)) { const s = byId(m[1]), f = body.fields || {}; for (const k of ["title", "artist", "genre"]) if (f[k]) s[k] = f[k]; const p = fixes.find((x) => x.id === body.proposalId); if (p) applyFix(p); return { ok: true, changed: 1, changes: 1 }; }
    if (is(/^song\/(\d+)\/lookup$/)) return post ? { ok: true } : { state: "done", found: false, reason: DEMO };
    if (path === "playlists" && !post) return lists.slice().sort((a, b) => b.pinned - a.pinned).map(listInfo);
    if (path === "playlists") { const p = { id: Math.max(0, ...lists.map((x) => x.id)) + 1, name: body.name || "New playlist", accent: "#b58cff", color: "", cover: "", pinned: false, ids: [] }; lists.push(p); return listInfo(p); }
    if (path === "playlists/order") { lists.sort((a, b) => body.ids.indexOf(a.id) - body.ids.indexOf(b.id)); return { ok: true }; }
    if (is(/^playlists\/(\d+)(?:\/(\w+))?$/)) {
      const p = lists.find((x) => x.id === +m[1]); if (!p) return NO("That playlist is gone.", 404);
      const does = { add: () => { p.ids.push(...(body.songIds || []).filter((x) => !p.ids.includes(x))); }, remove: () => { p.ids = p.ids.filter((x) => x !== body.songId); }, reorder: () => { p.ids = body.songIds; },
        rename: () => { p.name = body.name; }, delete: () => { lists = lists.filter((x) => x !== p); }, pin: () => { p.pinned = !!body.on; }, look: () => { if (body.removeCover) p.cover = ""; else p.color = body.color || ""; },
        cover: () => { if (body instanceof Blob) p.cover = URL.createObjectURL(body); } }[m[2]];
      if (does) { does(); return { ok: true, added: 1 }; }
      return Object.assign(listInfo(p), { songs: p.ids.map(byId) }); }
    if (path === "lists") return (u.get("ids") || "").split(",").map((x) => lists.find((p) => p.id === +x)).filter(Boolean).map((p) => ({ id: p.id, name: p.name, ids: p.ids }));
    if (path === "astra-playlists") return mixes.map(mixInfo);
    if (path === "astra-playlist") { const x = mixes.find((y) => y.key === u.get("key")); return x ? Object.assign(mixInfo(x), { songs: x.ids.map(byId) }) : NO("Not here", 404); }
    if (path === "radio") { const now = Date.now() / 1000; return { serverTime: now, plan: "demo", stations: stations().map((s) => ({ key: s.key, name: s.name, kind: s.kind, freq: s.freq, songs: s.ids.length, now: onAir(s, now).song })) }; }
    if (path === "radio/now") { const s = stations().find((x) => x.key === u.get("station")); return s ? Object.assign(onAir(s, +(u.get("t") || Date.now() / 1000)), { plan: "demo" }) : NO("That station is off the air.", 404); }
    if (path === "radio/day") return { plan: "demo", dayStart: midnight(), stations: stations(), songs: Object.fromEntries(songs.map((s) => [s.id, slim(s)])) };
    if (path === "players") return { players: [] };
    if (path === "players/hello") return { cmds: [] };
    if (path === "remote") return pcState();
    if (path === "remote/cmd") { pcCmd(body.cmd, body.value); return pcState(); }
    if (path === "remote/play") { PC.items = (body.ids || []).map(byId).filter(Boolean); PC.i = Math.max(0, PC.items.findIndex((s) => s.id === body.start)); PC.pos = 0; PC.at = Date.now(); PC.playing = true; PC.context = body.context || ""; return pcState(); }
    if (path === "remote/queue") { const add = (body.ids || []).map(byId).filter(Boolean); if (body.mode === "next") PC.items.splice(PC.i + 1, 0, ...add); else PC.items.push(...add); return pcState(); }
    if (path === "devices") return players.map((d) => ({ id: d.id, name: d.name, type: d.type, model: d.model, connected: d.connected }));
    if (is(/^devices\/(\d+)(?:\/(\w+))?$/)) {
      const d = players[m[1] - 1]; if (!d) return NO("Not here", 404);
      const n = playerSongs(d).size, fresh = d.synced ? 0 : 5;
      if (m[2] === "playlist") { if (body.on) d.on.add(+body.playlistId); else d.on.delete(+body.playlistId); d.synced = false; return { ok: true }; }
      if (m[2] === "all") { d.on = new Set(body.on ? lists.map((p) => p.id) : []); d.synced = false; return { ok: true }; }
      if (m[2] === "preview") return { addCount: Math.min(n, fresh), updateCount: 0, unchangedCount: Math.max(0, n - fresh), estimatedBytes: Math.min(n, fresh) * 4.1e6, freeBytes: 3.1e9, spaceWarning: false, warnings: [], adding: [...playerSongs(d)].slice(0, fresh).map(byId).map(slim) };
      if (m[2] === "sync") { startJob("Syncing " + d.name, "Copying songs", Math.max(4, fresh), 900, d.name + " is up to date.", () => { d.synced = true; d.lastSynced = new Date().toISOString(); }); return { queued: false }; }
      return { id: d.id, name: d.name, type: d.type, model: d.model, connected: d.connected, songCount: n, lastSynced: d.lastSynced, playlists: lists.map((p) => ({ id: p.id, name: p.name, songs: p.ids.length, on: d.on.has(p.id), deviceOnly: false })) }; }
    if (path === "smart") { const c = { all: fixes.length }; for (const k of ["ready", "review", "missing", "tidy"]) c[k] = fixes.filter((x) => x.group === k).length;
      return { totalSongs: songs.length, songsVerified: songs.length - fixes.length, artistsVerified: artists.length, releasesKnown: albums.length, fixesApplied: applied, readyToApply: c.ready, needsYou: c.review + c.missing, counts: c, scanning: job.on && job.kind === "smart_scan" }; }
    if (path === "smart/proposals") { const f = u.get("filter"), l = fixes.filter((x) => f === "all" || x.group === f); return { total: l.length, items: l.slice(+(u.get("offset") || 0)) }; }
    if (is(/^smart\/proposals\/(\d+)\/(\w+)$/)) { const p = fixes.find((x) => x.id === +m[1]); if (p && m[2] === "apply") applyFix(p); else fixes = fixes.filter((x) => x !== p); return { ok: true }; }
    if (path === "smart/apply-high") { const l = fixes.filter((x) => x.confidence === "high"); l.forEach(applyFix); return { applied: l.length, failed: [] }; }
    if (path === "smart/scan" || path === "smart/analyze") { startJob("Smart Library", "Checking songs", songs.length, 160, "Scan finished. Nothing changes until you press Apply."); return { queued: false }; }
    if (path === "history") return history_;
    if (path === "history/undo") { const b = history_.find((x) => x.batchId === body.batchId); if (b) b.undone = true; return { ok: true }; }
    if (path === "settings") { if (post && body.key in settings) settings[body.key] = body.value; return settings; }
    if (path === "lyrics/fetch-all") { startJob("Lyrics", "Looking for lyrics", songs.length, 120, "Lyrics are up to date."); return { ok: true }; }
    if (is(/^lyrics\/(\d+)(?:\/(\w+))?$/)) { const s = byId(m[1]), lines = s && L.lyrics[s.title]; if (m[2] === "nudge") { s.offset = (s.offset || 0) + body.seconds; return { offset: s.offset }; }
      if (!lines) return { kind: "instrumental" };
      const len = S.lengths[s.id - 1], from = len * .14, step = (len * .72) / lines.length;
      return { kind: "synced", offset: s.offset || 0, versions: 1, lines: lines.map((text, i) => ({ t: +(from + i * step).toFixed(2), text })) }; }
    if (path === "rewind") { const p = u.get("period"), k = p === "month" ? 1 : p === "year" ? 9 : 21, top = ["Velvet Orbit", "Tidepool", "Golden Hour", "Glass Cities", "Static Bloom"].map(byTitle).filter(Boolean);
      return { empty: false, minutes: 640 * k + 37, plays: 212 * k, songs: Math.min(songs.length, 28 + k), discoveries: 6, topArtists: top.map((s, i) => ({ name: s.artist, plays: (46 - i * 7) * k, minutes: (150 - i * 22) * k, art: true, songId: s.id })),
        topSongs: top.map((s, i) => ({ id: s.id, title: s.title, artist: s.artist, art: true, plays: (24 - i * 3) * k })), topAlbum: { name: top[0].album, artist: top[0].artist, art: true, songId: top[0].id }, topGenre: "Synthwave",
        bestDay: { date: "2026-12-19", minutes: 184 }, sources: { phone: 310 * k, computer: 250 * k, tv: 80 * k }, topSongIds: top.map((s) => s.id) }; }
    if (path === "weather") return { kind: "clear", phase: "day", day: true, wind: 9, live: true };
    if (path === "shortcuts" || path === "shortcuts/new") return { key: "only-in-the-real-astra" };
    if (path === "imports") return [];
    if (path === "deadspot") return { songs: [] };
    if (path === "report/info") return { text: "" };
    if (path === "report") return NO("This is the website's demo, so nothing was sent. In the real Astra, this button reaches Essence.");
    return NO(DEMO);
  }

  // ---- the pages' own requests land here
  const real = window.fetch.bind(window), root = new URL(".", location.href);
  const inApi = (url) => { const x = new URL(url, location.href); return x.origin === root.origin && x.pathname.startsWith(root.pathname + "api/") ? { path: x.pathname.slice(root.pathname.length + 4), u: x.searchParams, x } : null; };
  // a picture or a song by its Astra address -> the demo's own file
  function fileFor(url) {
    const a = typeof url === "string" && /(^|\/)api\//.test(url) && inApi(url); if (!a) return "";
    const n = a.path.match(/^(art|stream|visual)\/(\d+)/);
    if (n) return n[1] === "art" ? coverOf(n[2]) : HERE + "songs/song-" + n[2] + (n[1] === "stream" ? ".mp3" : ".bin") + (n[1] === "stream" ? a.x.hash : "");
    if (a.path === "album-art") { const al = albums.find((y) => y.name === a.u.get("name")); return al ? HERE + "covers/" + al.cover + ".jpg" : ""; }
    return "";
  }
  window.ASTRA_FILE = (url) => fileFor(url) || url;             // for the computer page, which writes its pictures as HTML
  window.fetch = async function (what, opts) {
    const url = typeof what === "string" ? what : what.url || String(what), a = inApi(url);
    if (!a) return real(what, opts);
    const file = fileFor(url); if (file) return real(file);
    let body = opts && opts.body;
    if (typeof body === "string") try { body = JSON.parse(body); } catch (e) { body = {}; }
    await wait(30);
    let out;
    try { out = reply(a.path, a.u, body || {}, !!(opts && opts.method === "POST")); } catch (e) { console.error("demo:", a.path, e); out = NO(DEMO); }
    const { __code: code, ...rest } = Array.isArray(out) ? {} : out;
    return new Response(JSON.stringify(Array.isArray(out) ? out : rest), { status: code || 200, headers: { "Content-Type": "application/json" } });
  };
  // <img src>, <audio src> and cover backgrounds don't go through fetch: point them at the same files
  const attr = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (k, v) {
    if (k === "src") v = fileFor(v) || v;
    else if (k === "style" && /url\(["']?api\/art\//.test(v)) v = v.replace(/api\/art\/(\d+)/g, (_, n) => coverOf(n));
    return attr.call(this, k, v);
  };
  for (const C of [HTMLImageElement, HTMLMediaElement]) { const d = Object.getOwnPropertyDescriptor(C.prototype, "src");
    Object.defineProperty(C.prototype, "src", { configurable: true, enumerable: true, get: d.get, set(v) { d.set.call(this, fileFor(v) || v); } }); }

  if (window.MediaMetadata) { const M = window.MediaMetadata;       // the lock screen's cover
    put(window, "MediaMetadata", function (d) { return new M(Object.assign({}, d, { artwork: ((d && d.artwork) || []).map((x) => Object.assign({}, x, { src: fileFor(x.src) || x.src })) })); }); }

  let lastOn = null;                                            // the browser forgets what was selected when the page around the frame is clicked
  document.addEventListener("focusin", (e) => { lastOn = e.target; });
  // ---- the page around the frame can stop the music (another demo was opened)
  addEventListener("message", (e) => {
    if (e.origin !== location.origin || !e.data) return;
    if (e.data.astra === "pause") document.querySelectorAll("audio").forEach((x) => x.pause());
    if (e.data.astra === "go") location.hash = e.data.hash;
    if (e.data.astra === "key") { touched = true; if (document.activeElement === document.body && lastOn && lastOn.isConnected) lastOn.focus(); const el = document.activeElement || document.body; el.dispatchEvent(new KeyboardEvent("keydown", { key: e.data.key, bubbles: true, cancelable: true })); }
  });
})();
