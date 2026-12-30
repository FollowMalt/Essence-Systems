/* ESSENCE — "Try the apps" page. Working demos of Astra and Allura built on the HTML rebuilds.
   Made-up music and example answers only. Nothing is saved or sent anywhere. No libraries. */
"use strict";
(() => {
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const tpl = (attr, v) => { const t = $(`template[${attr}="${v}"]`); return t ? t.content.firstElementChild.cloneNode(true) : null; };
const secs = (s) => { const [m, x] = String(s).split(":").map(Number); return m * 60 + x; };
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* Small message over a demo ("That's not in the demo" and friends) */
function toaster(frame) {
  const el = $(".try-toast", frame); let timer;
  return (msg) => { if (!el) return; el.textContent = msg; el.classList.add("is-on"); clearTimeout(timer); timer = setTimeout(() => el.classList.remove("is-on"), 2600); };
}

/* Computer / phone switch for each app */
function modes(section, onChange) {
  const btns = $$(".try-modes button", section);
  const set = (m) => {
    btns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === m)));
    $$(".try-stage", section).forEach((s) => { s.hidden = s.dataset.stage !== m; });
    onChange && onChange(m);
  };
  btns.forEach((b) => b.addEventListener("click", () => set(b.dataset.mode)));
  if (window.matchMedia("(max-width: 760px)").matches) set("phone");
}

/* Make made-up controls usable from the keyboard too */
function pressable(root, sel) {
  $$(sel, root).forEach((el) => { if (!el.hasAttribute("tabindex")) { el.tabIndex = 0; el.setAttribute("role", "button"); } });
}
function onActivate(root, handler) {
  root.addEventListener("click", handler);
  root.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.getAttribute("role") === "button") { e.preventDefault(); handler(e); } });
}

/* ═══════════════════════════════ ASTRA ═══════════════════════════════ */
const dataEl = $("#astra-demo-data");
const astraSection = $("[data-try-astra]");
if (dataEl && astraSection) {
  const D = JSON.parse(dataEl.textContent);
  const songs = D.songs;
  const cover = (s) => `<span class="ax-cover ax-p${s.p}" style="--a:${s.a};--b:${s.b}"></span>`;
  const ICON = {};
  // Borrow the play/pause icons from the rebuilt screens so they match exactly
  const npT = tpl("data-ax-view", "phone"), homeT = tpl("data-ax-view", "home");
  ICON.pause = $(".axn-play", npT).innerHTML;
  ICON.play = $(".ax-player .ax-play", homeT).innerHTML;

  const S = {
    i: 2, t: 76, playing: false, shuffle: false, repeat: false, from: "Road Trip",
    radio: -1, vol: 0.8, view: "home", eq: D.eq_gain.slice(), eqOn: true, preset: "Bass boost",
    sleep: 0, fade: 2, viz: true, phoneView: "phone-library", lyricOffset: 0,
  };
  const song = () => songs[S.i];
  const len = () => secs(song().len);
  const listeners = new Set();
  const changed = () => listeners.forEach((f) => f());

  function play(i, from) {
    if (typeof i === "number") { S.i = (i + songs.length) % songs.length; S.t = 0; }
    if (from) S.from = from;
    if (from !== undefined && !String(from).includes("FM")) S.radio = -1;
    S.playing = true; changed();
  }
  function next(step = 1) {
    if (S.radio >= 0) { tune(S.radio + step); return; }
    if (S.shuffle && step > 0) { let n; do { n = Math.floor(Math.random() * songs.length); } while (n === S.i); play(n); }
    else if (step < 0 && S.t > 4) { S.t = 0; changed(); }
    else play(S.i + step);
  }
  function tune(k) {
    const n = D.radio.length; S.radio = (k + n) % n;
    const st = D.radio[S.radio];
    const title = st.now.split(" · ")[0];
    const idx = songs.findIndex((s) => s.title === title);
    S.i = idx >= 0 ? idx : S.i; S.t = 40 + ((S.radio * 37) % 90);   // join mid-song, like the real thing
    S.from = `${st.f} FM ${st.name}`; S.playing = true; changed();
  }
  // Clock: real time while playing
  let last = performance.now();
  setInterval(() => {
    const now = performance.now(), dt = (now - last) / 1000; last = now;
    if (!S.playing) return;
    S.t += dt;
    if (S.t >= len()) { if (S.repeat) S.t = 0; else { next(1); return; } }
    tick.forEach((f) => f());
  }, 250);
  const tick = new Set();
  const songFrom = (el) => {
    const row = el.closest(".ax-tr, .ax-row, .ax-row-s, .ax-rank, .ax-album, .ax-rel");
    if (!row) return -1;
    const name = $("b", row) && $("b", row).textContent.trim();
    let i = songs.findIndex((s) => s.title === name);
    if (i < 0) i = songs.findIndex((s) => s.album === name);
    if (i < 0) i = songs.findIndex((s) => s.artist === name);
    if (i < 0 && row.classList.contains("ax-rel")) i = 2;   // Harbor Lights' other releases: play their single
    return i;
  };

  /* ───────── Computer ───────── */
  const deskFrame = $("[data-astra-desk]");
  const desk = $(".ax-desk", deskFrame);
  const toastD = toaster(deskFrame);
  desk.removeAttribute("aria-hidden");
  desk.setAttribute("role", "application");
  desk.setAttribute("aria-label", "Astra demo");
  const main = $(".ax-main", desk);
  const bar = $(".ax-player", desk);
  const NAV = { Home: "home", Library: "songs", Artists: "artist", Playlists: "playlists", Devices: "devices", "Smart Library": "smart" };
  const navOf = { home: "Home", songs: "Library", albums: "Library", artist: "Artists", playlists: "Playlists", devices: "Devices", device: "Devices", smart: "Smart Library" };
  let prevView = "home";

  function show(v) {
    if (v !== "nowplaying" && v !== "lyrics" && v !== "eq") prevView = v;
    S.view = v;
    const t = tpl("data-ax-view", v);
    main.innerHTML = $(".ax-main", t).innerHTML;
    desk.className = desk.className.replace(/\bax-view-\S+/g, "").trim() + " ax-view-" + v;
    $$(".ax-nav", desk).forEach((n) => n.classList.toggle("on", n.lastChild.textContent.trim() === navOf[v]));
    main.scrollTop = 0;
    setup[v] && setup[v]();
    pressable(main, ".ax-tr:not(.ax-th), .ax-row, .ax-row-s, .ax-rank, .ax-album, .ax-pl, .ax-st, .ax-acts em, .ax-tabs em, .ax-quick span, .ax-btn, .ax-cycle span, .ax-eqpre em, .ax-dial-top em, .ax-dev em, .ax-dacts em, .ax-back, .ax-x, .ax-mini-btn, .ax-upnext > b i, .ax-tog");
    paint();
  }

  // What each screen does once it's on
  const setup = {
    songs() {
      const box = $(".ax-search", main);
      const input = document.createElement("input");
      input.className = "ax-search try-input"; input.type = "search"; input.placeholder = box.textContent; input.setAttribute("aria-label", "Search songs");
      box.replaceWith(input);
      input.addEventListener("input", () => {
        const q = input.value.trim().toLowerCase();
        $$(".ax-tr:not(.ax-th)", main).forEach((r) => { r.hidden = q && !r.textContent.toLowerCase().includes(q); });
      });
    },
    albums() { setup.songs(); },
    nowplaying() { npPatch(); },
    lyrics() { npPatch(); lyricsBuild(); },
    eq() { npPatch(); eqWire(); },
    radio() { radioPaint(); },
  };

  function npPatch() {
    const s = song(), np = $(".ax-np", main); if (!np) return;
    np.style.setProperty("--a", s.a); np.style.setProperty("--b", s.b);
    const art = $(".ax-np-art .ax-cover", np); art.outerHTML = cover(s);
    $(".ax-np-left .ax-big", np).textContent = s.title;
    $(".ax-np-left .ax-big + span", np).textContent = `${s.artist} · ${s.album}`;
    $(".ax-np-left .ax-kicker", np).textContent = S.radio >= 0 ? `ASTRA RADIO · ${S.from}`.toUpperCase() : `PLAYING FROM ${S.from}`.toUpperCase();
    const cyc = $$(".ax-cycle span", np);
    const sleepL = ["Off", "15 min", "30 min", "End of song"], fadeL = ["Off", "3s", "6s", "12s"];
    if (cyc[1]) cyc[1].querySelector("b").textContent = S.eqOn ? S.preset : "Off";
    if (cyc[2]) cyc[2].querySelector("b").textContent = sleepL[S.sleep];
    if (cyc[3]) cyc[3].querySelector("b").textContent = fadeL[S.fade];
    if (cyc[4]) cyc[4].querySelector("b").textContent = S.viz ? "On" : "Off";
    $(".ax-leds", np).style.visibility = S.viz ? "" : "hidden";
    const up = $(".ax-upnext:not(.ax-lyrics)", np);
    if (up) {
      const order = songs.map((x, k) => (S.i + 1 + k) % songs.length).slice(0, songs.length - 1);
      up.innerHTML = `<b>Up Next <i role="button" tabindex="0">Lyrics</i></b>` + order.map((k) => { const x = songs[k]; return `<div class="ax-row-s" role="button" tabindex="0">${cover(x)}<div><b>${esc(x.title)}</b><span>${esc(x.artist)}</span></div><small>${x.len}</small></div>`; }).join("");
    }
  }

  function lyricsBuild() {
    const box = $(".ax-lyrics", main); if (!box) return;
    const lines = song().title === "Neon Tide" ? D.lyrics : null;
    box.innerHTML = `<b><i role="button" tabindex="0">Up Next</i> Lyrics</b>` + (lines
      ? lines.map((l) => `<p>${esc(l)}</p>`).join("") + `<small class="ax-lyr-note">✓ TIMED LYRICS · <span class="try-inline" data-nudge="-1" role="button" tabindex="0">« SOONER</span> · <span class="try-inline" data-nudge="1" role="button" tabindex="0">LATER »</span> · OTHER VERSION</small>`
      : `<p class="on">♪</p><p class="past">These made-up songs only have lyrics for “Neon Tide”.</p><small class="ax-lyr-note try-inline" data-play-lyrics role="button" tabindex="0">▶ PLAY NEON TIDE WITH LYRICS</small>`);
    lyricsTick();
  }
  function lyricLine(lines) {
    // Spread the lines over the song, after a short intro
    const per = (len() - 20) / lines.length;
    return Math.floor((S.t - 12 + S.lyricOffset) / per);
  }
  function lyricsTick() {
    const ps = $$(".ax-lyrics p", main);
    if (!ps.length || song().title !== "Neon Tide") return;
    const k = lyricLine(D.lyrics);
    ps.forEach((p, j) => { p.className = j === k ? "on" : j < k ? "past" : ""; });
  }

  // EQ: drag any band, or pick a preset
  const PRESETS = { "Flat": [0,0,0,0,0,0,0,0,0,0], "Bass boost": D.eq_gain, "Less bass": [-6,-5,-3,-1,0,0,0,0,0,0], "Treble boost": [0,0,0,0,0,1,3,5,6,7],
    "Vocal": [-2,-1,0,2,4,4,3,1,0,-1], "Rock": [5,4,2,0,-1,-1,1,3,4,5], "Chill": [3,2,1,0,-1,-2,-2,-1,0,1], "Loud": [6,5,3,1,0,0,1,3,5,6] };
  function eqPaint() {
    const cols = $$(".ax-eqs span b", main);
    cols.forEach((b, k) => {
      const g = S.eq[k], h = Math.abs(g) * 4, top = g >= 0 ? 50 - h : 50;
      const i = $("i", b), em = $("em", b);
      i.style.top = top + "%"; i.style.height = h + "%"; em.style.top = (50 - g * 4) + "%";
    });
    const head = $(".ax-eqp-h", main);
    if (head) { head.firstChild.textContent = `EQ · ${S.preset} `; const on = $("em", head); on.textContent = S.eqOn ? "● EQ ON" : "○ EQ OFF"; on.classList.toggle("on", S.eqOn); }
    $$(".ax-eqpre em", main).forEach((e) => e.classList.toggle("on", e.textContent === S.preset));
    $(".ax-eqp", main) && $(".ax-eqp", main).classList.toggle("try-eq-off", !S.eqOn);
  }
  function eqWire() {
    const cols = $$(".ax-eqs span b", main);
    cols.forEach((b, k) => {
      b.classList.add("try-drag"); b.tabIndex = 0; b.setAttribute("role", "slider"); b.setAttribute("aria-label", `${D.eq_hz[k]} Hz`);
      b.setAttribute("aria-valuemin", "-12"); b.setAttribute("aria-valuemax", "12");
      const set = (y) => { const r = b.getBoundingClientRect(); S.eq[k] = Math.max(-12, Math.min(12, Math.round((0.5 - (y - r.top) / r.height) * 24))); S.preset = "Custom"; b.setAttribute("aria-valuenow", S.eq[k]); eqPaint(); };
      b.addEventListener("pointerdown", (e) => { b.setPointerCapture(e.pointerId); set(e.clientY); e.preventDefault(); });
      b.addEventListener("pointermove", (e) => { if (b.hasPointerCapture(e.pointerId)) set(e.clientY); });
      b.addEventListener("keydown", (e) => { const d = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (!d) return; e.preventDefault(); S.eq[k] = Math.max(-12, Math.min(12, S.eq[k] + d)); S.preset = "Custom"; eqPaint(); });
    });
    eqPaint();
  }

  function radioPaint() {
    const r = $(".ax-radio", main); if (!r) return;
    const k = S.radio >= 0 ? S.radio : D.radio.findIndex((x) => x.live);
    const st = D.radio[k];
    $(".ax-freq", r).textContent = st.f;
    $(".ax-dial-top div b", r).textContent = `FM · ${st.name}`;
    $(".ax-dial-top div span", r).textContent = S.radio >= 0 ? `${song().title} · ${song().artist}` : st.now;
    $(".ax-scale b", r).style.left = ((parseFloat(st.f) - 88) * 5) + "%";
    $$(".ax-st", r).forEach((row, j) => {
      const on = j === S.radio; row.classList.toggle("on", on);
      $("em", row).textContent = on ? "● LIVE" : `${D.radio[j].n} songs`;
    });
    const off = $(".ax-head .ax-btn", r); if (off) off.textContent = S.radio >= 0 ? "TURN OFF RADIO" : "PICK A STATION";
  }

  // Player bar, every screen
  function paint() {
    const s = song();
    bar.style.setProperty("--a", s.a);
    desk.style.setProperty("--a", s.a);   // living themes take the song's colours
    $(".ax-cover", bar).outerHTML = cover(s);
    const meta = bar.children[1];
    $("b", meta).textContent = s.title; $("span", meta).textContent = s.artist;
    $("small", meta).textContent = S.radio >= 0 ? `● LIVE · ${S.from}` : `From ${S.from}`;
    $(".ax-play", bar).innerHTML = S.playing ? ICON.pause : ICON.play;
    $(".ax-play", bar).setAttribute("aria-label", S.playing ? "Pause" : "Play");
    const rings = $$(".ax-pc-btns .ring", bar);
    rings[0].classList.toggle("try-on", S.shuffle); rings[1].classList.toggle("try-on", S.repeat);
    rings[0].setAttribute("aria-pressed", S.shuffle); rings[1].setAttribute("aria-pressed", S.repeat);
    $(".ax-vol i", bar).style.width = S.vol * 100 + "%";
    $$(".ax-tr:not(.ax-th)", main).forEach((r) => r.classList.toggle("on", $("b", r) && $("b", r).textContent === s.title));
    if (S.view === "nowplaying" || S.view === "lyrics" || S.view === "eq") npPatch();
    if (S.view === "radio") radioPaint();
    timePaint();
  }
  function timePaint() {
    const sm = $$(".ax-pc-bar small", bar);
    sm[0].textContent = fmt(S.t); sm[1].textContent = song().len;
    $(".ax-pc-bar .axp-bar i", bar).style.width = (S.t / len() * 100) + "%";
    if (S.view === "lyrics") lyricsTick();
    if (S.view === "nowplaying" || S.view === "lyrics" || S.view === "eq") {
      $$(".ax-leds i", main).forEach((i) => i.style.setProperty("--h", S.playing && !reduce ? 1 + Math.floor(Math.random() * 6) : 1));
    }
  }
  listeners.add(() => paint());
  tick.add(() => timePaint());

  // Sync animation for devices
  function syncBtn(btn, done = "✓ SYNCED") {
    if (btn.dataset.busy) return;
    btn.dataset.busy = "1"; const was = btn.textContent; let p = 0;
    const act = $(".ax-activity", desk);
    const actWas = act.innerHTML;
    act.innerHTML = `<b>⟳ Activity <em>syncing</em></b><small>Copying songs to your player…</small>`;
    const iv = setInterval(() => {
      p = Math.min(100, p + 7 + Math.random() * 12);
      btn.textContent = p < 100 ? `SYNCING ${Math.floor(p)}%` : done;
      if (p >= 100) { clearInterval(iv); act.innerHTML = actWas; toastD("Sync complete. Your player is up to date."); setTimeout(() => { btn.textContent = was; delete btn.dataset.busy; }, 2200); }
    }, reduce ? 60 : 260);
  }

  onActivate(desk, (e) => {
    const el = e.target;
    const navEl = el.closest(".ax-nav");
    if (navEl) { const n = navEl.lastChild.textContent.trim(); if (NAV[n]) show(NAV[n]); else toastD("Settings aren't part of the demo."); return; }
    // Player bar
    if (el.closest(".ax-player")) {
      const btn = el.closest(".ax-pc-btns > span");
      if (btn) {
        const k = [...btn.parentNode.children].indexOf(btn);
        if (k === 0) { S.shuffle = !S.shuffle; toastD(S.shuffle ? "Shuffle on" : "Shuffle off"); }
        if (k === 1) next(-1);
        if (k === 2) S.playing = !S.playing;
        if (k === 3) next(1);
        if (k === 4) { S.repeat = !S.repeat; toastD(S.repeat ? "Repeat this song" : "Repeat off"); }
        changed(); return;
      }
      const seek = el.closest(".axp-bar");
      if (seek) { const r = seek.getBoundingClientRect(); S.t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * len(); timePaint(); return; }
      const vol = el.closest(".ax-vol");
      if (vol) { const r = vol.getBoundingClientRect(); S.vol = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); paint(); return; }
      if (el.closest(".ax-pr .up, .ax-pr .q, .ax-cover, .ax-player > div:nth-child(2)")) { show(S.view === "nowplaying" ? prevView : "nowplaying"); return; }
      return;
    }
    // Screen by screen
    const t = el.textContent.trim();
    if (el.closest(".ax-tabs em")) {
      if (t === "SONGS") show("songs"); else if (t === "ALBUMS") show("albums");
      else { const tabs = $$(".ax-tabs em", main); tabs.forEach((x) => x.classList.toggle("on", x === el)); rewind(t); }
      return;
    }
    if (el.closest(".ax-quick span")) {
      const map = { "Smart Library · 6": "smart", "Astra Rewind": "rewind", "Astra Radio": "radio" };
      if (map[t]) show(map[t]); else toastD(t === "Phone page" ? "The phone page shows a code to pair the phone app. Try the Phone tab above." : "In the real app this opens your music folders and CDs.");
      return;
    }
    if (el.closest(".ax-btn")) {
      if (t === "TURN OFF RADIO") { S.radio = -1; S.from = "Road Trip"; changed(); show("home"); toastD("Radio off"); }
      else if (t === "PICK A STATION") tune(2);
      else if (t === "SCAN LIBRARY") scan(el);
      else if (t === "SCAN FOR DEVICES") toastD("No new players found. Plug in a Walkman or iPod and Astra finds it.");
      else if (t.includes("NEW PLAYLIST")) toastD("New playlist made. In the real app you'd name it and drag songs in.");
      else toastD("That opens a window on your PC in the real app.");
      return;
    }
    if (el.closest(".ax-x")) { S.radio = -1; S.from = "Road Trip"; changed(); show("home"); return; }
    if (el.closest(".ax-dial-top em")) { tune((S.radio >= 0 ? S.radio : 2) + (t === "◀" ? -1 : 1)); return; }
    const st = el.closest(".ax-st");
    if (st) { tune($$(".ax-st", main).indexOf(st)); toastD(`Tuned to ${D.radio[S.radio].f} FM · joined mid-song`); return; }
    const pl = el.closest(".ax-pl");
    if (pl) {
      if (el.closest(".ax-pl-edit")) { toastD("The phone app's cover maker is in the Phone tab above."); return; }
      const name = $("b", pl).textContent; const k = D.playlists.findIndex((p) => p.name === name);
      play((k * 3) % songs.length, name); toastD(`Playing ${name}`); return;
    }
    if (el.closest(".ax-upnext > b i")) { show(S.view === "lyrics" ? "nowplaying" : "lyrics"); return; }
    if (el.closest("[data-nudge]")) { S.lyricOffset += Number(el.dataset.nudge) * 2; lyricsTick(); toastD(el.dataset.nudge < 0 ? "Lyrics a little sooner" : "Lyrics a little later"); return; }
    if (el.closest("[data-play-lyrics]")) { play(2); show("lyrics"); return; }
    const cyc = el.closest(".ax-cycle span");
    if (cyc) {
      const k = $$(".ax-cycle span", main).indexOf(cyc);
      if (k === 0) show(S.view === "lyrics" ? "nowplaying" : "lyrics");
      if (k === 1) show(S.view === "eq" ? "nowplaying" : "eq");
      if (k === 2) { S.sleep = (S.sleep + 1) % 4; toastD(S.sleep ? "Sleep timer set" : "Sleep timer off"); npPatch(); }
      if (k === 3) { S.fade = (S.fade + 1) % 4; npPatch(); }
      if (k === 4) { S.viz = !S.viz; npPatch(); }
      return;
    }
    if (el.closest(".ax-eqpre em")) { S.preset = t; S.eq = PRESETS[t].slice(); S.eqOn = true; eqPaint(); npPatch(); return; }
    if (el.closest(".ax-eqp-h em")) { S.eqOn = !S.eqOn; eqPaint(); npPatch(); return; }
    if (el.closest(".ax-eqp-h i")) { show("nowplaying"); return; }
    // Devices
    if (el.closest(".ax-dacts em.gold.off")) { toastD("This player isn't plugged in. Plug it in and Astra syncs it."); return; }
    if (el.closest(".ax-dev em, .ax-dacts em.gold, .ax-dm-btns em.gold")) { syncBtn(el); return; }
    if (el.closest(".ax-dacts em.auto")) { const off = !el.classList.contains("off"); el.classList.toggle("off", off); el.textContent = off ? "AUTO-SYNC OFF" : "● AUTO-SYNC ON"; toastD(off ? "Auto-sync off for this player" : "Astra will sync this player whenever it's plugged in"); return; }
    if (el.closest(".ax-dacts em") && t === "MANAGE") { show("device"); return; }
    if (el.closest(".ax-back")) { show("devices"); return; }
    if (el.closest(".ax-tog")) { el.classList.toggle("on"); return; }
    if (el.closest(".ax-dm .ax-acts--wrap em")) {
      const card = el.closest(".ax-dm-card"), label = $(".ax-label", card).textContent;
      if (/QUALITY|WRITTEN/.test(label)) { $$("em", card).forEach((x) => x.classList.toggle("on", x === el)); toastD(`Set to ${t.toLowerCase()}`); }
      else toastD("Tools like this work on a real plugged-in player.");
      return;
    }
    if (el.closest(".ax-dm-btns em")) { toastD(t === "PREVIEW SYNC" ? "Preview: 12 songs to add, 0 to remove." : "Make the player look how you like, in the real app."); return; }
    // Smart Library fixes
    if (el.closest(".ax-fix .ax-acts em")) {
      const fix = el.closest(".ax-fix");
      const msg = { APPLY: "✓ Applied. You can undo it from the history.", SKIP: "Skipped for now.", REJECT: "Rejected. Astra won't suggest this again.", EDIT: "" }[t];
      if (t === "EDIT") { toastD("In the real app you can change any field before applying."); return; }
      fix.innerHTML = `<b>${$("b", fix).innerHTML}</b><small>${msg}</small>`; fix.classList.add("try-done"); return;
    }
    // Artist page
    if (el.closest(".ax-ar-head .ax-acts em")) {
      if (t.includes("PLAY")) play(2, "Harbor Lights");
      else if (t.includes("SHUFFLE")) { S.shuffle = true; play(2, "Harbor Lights"); }
      else toastD("The full discography opens as its own page in the real app.");
      return;
    }
    if (el.closest(".ax-mini-btn")) { play(0, "Astra Rewind"); return; }
    // Any song anywhere
    const i = songFrom(el);
    if (i >= 0) { play(i, S.view === "artist" ? "Harbor Lights" : S.view === "rewind" ? "Astra Rewind" : S.view === "albums" ? songs[i].album : S.view === "home" ? "Recently Added" : "Library"); return; }
  });

  const RW = { "This month": ["38", "402", "210", "61"], "This year": ["412", "3,980", "641", "129"], "All time": ["1,906", "18,240", "1,248", "186"] };
  function rewind(t) {
    if (!RW[t]) return;
    $(".ax-rw-title", main).textContent = t;
    $$(".ax-rw-stats b", main).forEach((b, k) => { b.textContent = RW[t][k]; });
  }
  function scan(btn) {
    const ring = $(".ax-ring b", main); if (!ring || btn.dataset.busy) return;
    btn.dataset.busy = "1"; btn.textContent = "SCANNING…"; let p = 0;
    const iv = setInterval(() => { p += 9; ring.textContent = Math.min(p, 98) + "%"; if (p >= 98) { clearInterval(iv); btn.textContent = "SCAN LIBRARY"; delete btn.dataset.busy; toastD("Scan done. 15 suggestions, nothing changed until you press Apply."); } }, reduce ? 20 : 90);
  }

  // Living themes above the computer demo
  const themes = $("[data-try-themes]");
  themes.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-theme]"); if (!b) return;
    desk.className = desk.className.replace(/\bax-th-\S+/g, "").trim() + " ax-th-" + b.dataset.theme;
    $$("button", themes).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  });

  // Player bar controls are always there: make them reachable
  pressable(desk, ".ax-nav, .ax-pc-btns > span, .ax-pr .up, .ax-pr .q, .ax-player .ax-cover");
  $$(".ax-pc-btns > span", bar).forEach((b, k) => b.setAttribute("aria-label", ["Shuffle", "Previous", "Play", "Next", "Repeat"][k]));
  show("home");

  /* ───────── Phone ───────── */
  const phoneFrame = $("[data-astra-phone]");
  const screen = $("[data-phone-screen]", phoneFrame);
  const toastP = toaster(phoneFrame);
  const tabs = $("[data-phone-tabs]");
  const cv = { layout: "Collage", name: "Along the bottom", hue: 330, order: [0, 1, 2, 3, 4, 5, 6, 7, 8], draw: false, strokes: null };

  function phoneShow(v) {
    S.phoneView = v;
    const el = tpl("data-ax-view", v);
    el.removeAttribute("aria-hidden");
    screen.innerHTML = ""; screen.appendChild(el);
    $$("button", tabs).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.screen === v)));
    if (v === "phone-library") libSetup(el);
    if (v === "phone-cover") coverSetup(el);
    if (v === "phone-lyrics") phoneLyrics(el);
    pressable(el, ".axn-ctrl span, .axn-pills em, .axn-seg em, .axn-chev, .ax-row-s, .axp-mini, .axp-tabs em, .axp-add, .axr-st, .axr-btns span, .axc-btns em, .axc-sw i, .axc-use, .axn-head em");
    phonePaint();
  }
  function libSetup(el) {
    const box = $(".axp-search", el);
    const input = document.createElement("input");
    input.className = "axp-search try-input"; input.type = "search"; input.placeholder = box.textContent; input.setAttribute("aria-label", "Search your music");
    box.replaceWith(input);
    input.addEventListener("input", () => { const q = input.value.trim().toLowerCase(); $$(".ax-row-s", el).forEach((r) => { r.hidden = q && !r.textContent.toLowerCase().includes(q); }); });
  }
  function phoneLyrics(el) {
    const box = $(".axn-lyrics", el);
    if (song().title !== "Neon Tide") { box.innerHTML = `<p class="next">♪</p><p>These made-up songs only have lyrics for “Neon Tide”.</p><p class="next try-inline" data-play-lyrics role="button" tabindex="0">▶ Play it</p>`; return; }
    box.innerHTML = D.lyrics.map((l) => `<p>${esc(l)}</p>`).join("");
  }
  function phonePaint() {
    const el = screen.firstElementChild; if (!el) return;
    const s = song();
    if (el.classList.contains("axn") && S.phoneView !== "phone-cover") { el.style.setProperty("--a", s.a); el.style.setProperty("--b", s.b); }
    const c = $(".axn-cover .ax-cover", el); if (c) c.outerHTML = cover(s);
    const meta = $(".axn-meta", el); if (meta) { $("b", meta).textContent = s.title; $("span", meta).textContent = s.artist; }
    const head = $(".axn-head small", el); if (head) head.textContent = S.radio >= 0 ? `ASTRA RADIO · ${S.from}`.toUpperCase() : `PLAYING FROM ${S.from}`.toUpperCase();
    const pb = $(".axn-play", el); if (pb) { pb.innerHTML = S.playing ? ICON.pause : ICON.play; pb.setAttribute("aria-label", S.playing ? "Pause" : "Play"); }
    const tg = $$(".axn-ctrl .tog", el); if (tg.length) { tg[0].classList.toggle("try-off", !S.shuffle); tg[1].classList.toggle("try-off", !S.repeat); }
    const mini = $(".axp-mini", el);
    if (mini) { mini.style.setProperty("--a", s.a); $(".ax-cover", mini).outerHTML = cover(s); $("b", mini).textContent = s.title; $("div span", mini).textContent = s.artist; $(".ax-play", mini).textContent = S.playing ? "❚❚" : "▶"; }
    if (S.phoneView === "phone-radio") {
      const k = S.radio >= 0 ? S.radio : D.radio.findIndex((x) => x.live), st = D.radio[k];
      $(".axr-freq", el).firstChild.textContent = st.f;
      $(".axr-station", el).textContent = st.name;
      $(".axr-onair", el).innerHTML = S.radio >= 0 ? `<em>● LIVE</em> ${esc(s.title)} · ${esc(s.artist)}` : `Tap a station to tune in`;
      $(".axr-dial b", el).style.left = ((parseFloat(st.f) - 88) * 5) + "%";
      $$(".axr-dial i", el).forEach((i, j) => i.classList.toggle("on", j === S.radio));
      $$(".axr-st", el).forEach((row, j) => { row.classList.toggle("on", j === S.radio); const em = $("em", row); if (em) em.remove(); if (j === S.radio) row.insertAdjacentHTML("beforeend", "<em>● LIVE</em>"); });
      const big = $(".axr-btns .big", el); if (big) big.innerHTML = S.playing && S.radio >= 0 ? ICON.pause : ICON.play;
    }
    phoneTime();
  }
  function phoneTime() {
    const el = screen.firstElementChild; if (!el) return;
    const sc = $(".axn-scrub i", el); if (sc) sc.style.width = (S.t / len() * 100) + "%";
    const tm = $$(".axn-time span", el); if (tm.length) { tm[0].textContent = fmt(S.t); tm[1].textContent = "-" + fmt(Math.max(0, len() - S.t)); }
    $$(".axn-leds i", el).forEach((i) => i.style.setProperty("--h", S.playing && !reduce ? 1 + Math.floor(Math.random() * 6) : 1));
    if (S.phoneView === "phone-lyrics" && song().title === "Neon Tide") {
      const k = lyricLine(D.lyrics), ps = $$(".axn-lyrics p", el);
      ps.forEach((p, j) => { p.className = j === k ? "try-now" : j === k + 1 ? "next" : j < k ? "try-gone" : ""; });
    }
  }
  listeners.add(() => phonePaint());
  tick.add(() => phoneTime());

  /* Cover maker: layout, shuffle, name, colour, and real drawing */
  const LAYOUT = { One: 1, Two: 2, Four: 4, Nine: 9, Collage: 5 };
  function coverPaint(el) {
    const grid = $(".axc-grid", el), n = LAYOUT[cv.layout];
    const pool = cv.order.map((k) => songs[k % songs.length]);
    grid.innerHTML = pool.slice(0, n).map(cover).join("");
    grid.dataset.layout = cv.layout;
    el.style.setProperty("--a", cv.hue);
    const name = $(".axc-name", el); name.hidden = cv.name === "None"; name.classList.toggle("try-big", cv.name === "Big");
    $$(".axc-seg", el).forEach((seg, j) => $$("em", seg).forEach((x) => x.classList.toggle("on", x.textContent === (j === 0 ? cv.layout : cv.name))));
    $$(".axc-sw i", el).forEach((i) => i.classList.toggle("on", Number(i.style.getPropertyValue("--h")) === cv.hue));
    $$(".axc-btns em", el).forEach((b) => { if (b.textContent.includes("Draw")) b.classList.toggle("on", cv.draw); });
    el.classList.toggle("try-drawing", cv.draw);
  }
  function coverSetup(el) {
    const art = $(".axc-art", el);
    const doodle = $(".axc-doodle", art);
    const canvas = document.createElement("canvas");
    canvas.className = "try-canvas"; canvas.width = 600; canvas.height = 600;
    canvas.setAttribute("aria-label", "Draw on the cover");
    art.insertBefore(canvas, $(".axc-name", art));
    const ctx = canvas.getContext("2d");
    if (cv.strokes) { const img = new Image(); img.onload = () => ctx.drawImage(img, 0, 0); img.src = cv.strokes; doodle.remove(); }
    let drawing = false, lastP = null;
    const pt = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 600, (e.clientY - r.top) / r.height * 600]; };
    canvas.addEventListener("pointerdown", (e) => {
      if (!cv.draw) return; e.preventDefault(); canvas.setPointerCapture(e.pointerId); drawing = true; lastP = pt(e);
      if (doodle.isConnected) doodle.remove();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drawing) return; const p = pt(e);
      ctx.strokeStyle = `hsl(${(cv.hue + 40) % 360} 100% 80%)`; ctx.lineWidth = 9; ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.shadowColor = `hsl(${cv.hue} 90% 60%)`; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.moveTo(...lastP); ctx.lineTo(...p); ctx.stroke(); lastP = p;
    });
    const end = () => { if (drawing) { drawing = false; cv.strokes = canvas.toDataURL(); } };
    canvas.addEventListener("pointerup", end); canvas.addEventListener("pointercancel", end);
    coverPaint(el);
  }

  onActivate(screen, (e) => {
    const el = e.target, t = el.textContent.trim(), root = screen.firstElementChild, v = S.phoneView;
    const ctrl = el.closest(".axn-ctrl > span");
    if (ctrl) {
      const k = [...ctrl.parentNode.children].indexOf(ctrl);
      if (k === 0) { S.shuffle = !S.shuffle; toastP(S.shuffle ? "Shuffle on" : "Shuffle off"); }
      if (k === 1) next(-1);
      if (k === 2) S.playing = !S.playing;
      if (k === 3) next(1);
      if (k === 4) { S.repeat = !S.repeat; toastP(S.repeat ? "Repeat this song" : "Repeat off"); }
      changed(); return;
    }
    const scrub = el.closest(".axn-scrub");
    if (scrub) { const r = scrub.getBoundingClientRect(); S.t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * len(); phoneTime(); return; }
    if (el.closest(".axn-pills em")) {
      if (t === "Lyrics") phoneShow(v === "phone-lyrics" ? "phone" : "phone-lyrics");
      else if (t.includes("Sooner") || t.includes("Later")) { S.lyricOffset += t.includes("Sooner") ? -2 : 2; phoneTime(); toastP(t.includes("Sooner") ? "Lyrics a little sooner" : "Lyrics a little later"); }
      else if (t === "Other version") toastP("Astra looks for another timed version of these lyrics.");
      else if (t === "Album") toastP(`${song().album} · ${song().artist}`);
      else if (t === "Sleep") { S.sleep = (S.sleep + 1) % 4; toastP(["Sleep timer off", "Sleep in 15 minutes", "Sleep in 30 minutes", "Sleep at the end of this song"][S.sleep]); }
      else if (t === "+ Playlist") toastP(`Added “${song().title}” to Road Trip`);
      else if (t === "EQ") toastP("The full EQ is on the Computer tab: Now Playing, then EQ.");
      return;
    }
    if (el.closest("[data-play-lyrics]")) { play(2); phoneShow("phone-lyrics"); return; }
    const seg = el.closest(".axn-seg em, .axc-seg em");
    if (seg && v !== "phone-cover") { $$("em", seg.parentNode).forEach((x) => x.classList.toggle("on", x === seg)); if (t === "Computer") toastP("Now playing on your computer's speakers"); else if (t === "This phone") toastP("Now playing on this phone"); return; }
    if (el.closest(".axn-chev")) { phoneShow(v === "phone-radio" || v === "phone-cover" ? "phone" : "phone-library"); return; }
    if (el.closest(".axn-head em")) { toastP("More options: share, go to artist, add to queue."); return; }
    if (el.closest(".axp-mini")) { if (el.closest(".ax-play")) { S.playing = !S.playing; changed(); } else phoneShow("phone"); return; }
    if (el.closest(".axp-tabs em")) { if (t !== "Songs") toastP(`${t} looks just like the computer's ${t.toLowerCase()} page. Try it on the Computer tab.`); return; }
    if (el.closest(".axp-add")) { toastP("In the real app this adds music saved on your phone to your library."); return; }
    const row = el.closest(".ax-row-s");
    if (row) { const i = songFrom(row); if (i >= 0) play(i, "Library"); return; }
    const st = el.closest(".axr-st");
    if (st) { tune($$(".axr-st", root).indexOf(st)); toastP(`Tuned to ${D.radio[S.radio].f} FM`); return; }
    const rb = el.closest(".axr-btns span");
    if (rb) { if (rb.classList.contains("big")) { if (S.radio < 0) tune(2); else { S.playing = !S.playing; changed(); } } else tune((S.radio >= 0 ? S.radio : 2) + (t === "◀" ? -1 : 1)); return; }
    // Cover maker
    if (v === "phone-cover") {
      if (seg) { const j = $$(".axc-seg", root).indexOf(seg.parentNode); if (j === 0) cv.layout = t; else cv.name = t; coverPaint(root); return; }
      const b = el.closest(".axc-btns em");
      if (b) {
        if (t.includes("Draw")) { cv.draw = !cv.draw; toastP(cv.draw ? "Draw on the cover with your finger or mouse" : "Drawing off"); }
        else if (t === "Shuffle") cv.order = cv.order.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
        else toastP("In the real app this opens your photos.");
        coverPaint(root); return;
      }
      const sw = el.closest(".axc-sw i");
      if (sw) { cv.hue = Number(sw.style.getPropertyValue("--h")); coverPaint(root); return; }
      if (el.closest(".axc-use")) { toastP("Cover saved to Road Trip. It shows on every device."); return; }
    }
  });
  tabs.addEventListener("click", (e) => { const b = e.target.closest("button[data-screen]"); if (b) phoneShow(b.dataset.screen); });
  phoneShow("phone-library");

  modes(astraSection, (m) => { if (m === "phone") phonePaint(); });
}

/* ═══════════════════════════════ ALLURA ═══════════════════════════════
   Her real phone app in a frame (allura/phone, unchanged from her look kit). We only build its address. */
const alSection = $("[data-try-allura]");
if (alSection) {
  const frame = $("[data-al-phone] iframe", alSection), base = alSection.dataset.src;
  const st = { screen: "chat", play: "1", theme: "" };
  const load = () => {
    const q = new URLSearchParams({ screen: st.screen });
    if (st.play) q.set("play", "1");
    if (st.theme) q.set("theme", st.theme);
    if (reduce) q.set("motion", "0");
    frame.src = `${base}?${q}`;
  };
  const group = (sel, fn) => {
    const g = $(sel, alSection);
    g.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; $$("button", g).forEach((x) => x.setAttribute("aria-pressed", String(x === b))); fn(b); load(); });
  };
  group("[data-al-screens]", (b) => { st.screen = b.dataset.screen; st.play = b.dataset.play || ""; });
  group("[data-al-themes]", (b) => { st.theme = b.dataset.theme; st.play = ""; });
  // Keep the phone's own 390 x 844 layout and scale it to fit
  const box = $("[data-al-phone]", alSection);
  const fit = () => box.style.setProperty("--s", Math.min(1, box.clientWidth / 390).toFixed(4));
  if ("ResizeObserver" in window) new ResizeObserver(fit).observe(box); fit();
  // Load it once it's close to the screen, so it doesn't slow the page down
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: "400px" });
    io.observe(box);
  } else load();
}
})();
