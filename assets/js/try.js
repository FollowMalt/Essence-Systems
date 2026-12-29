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

/* ═══════════════════════════════ ALLURA ═══════════════════════════════ */
const alSection = $("[data-try-allura]");
if (alSection) {
  const deskFrame = $("[data-allura-desk]"), phoneFrame = $("[data-allura-phone]");
  const deskRoot = $(".al", deskFrame), phoneRoot = $(".al", phoneFrame);
  const toastD = toaster(deskFrame), toastP = toaster(phoneFrame);
  [deskRoot, phoneRoot].forEach((r) => { r.removeAttribute("aria-hidden"); r.setAttribute("role", "application"); r.setAttribute("aria-label", "Allura demo"); });
  const main = $(".al-main", deskRoot);
  let view = "chat", busy = false;
  const history = [];   // [{me:true,html}] shared by computer and phone
  const notes = [];

  const GREETING = `Hi, I'm Allura. On your PC I run privately on your own computer. This is a small website demo, so try one of the ideas below, or ask me something simple.`;
  history.push({ me: false, html: `<p>${GREETING}</p>` });

  function chatBox(root) { return root === phoneRoot ? $(".alp-msgs", root) : $(".al-msgs", main); }
  function render(root) {
    const box = chatBox(root); if (!box) return;
    box.innerHTML = history.map((m) => m.me ? `<div class="al-msg me"><p>${esc(m.text)}</p></div>` : `<div class="al-msg her"><small>Allura</small>${m.html}</div>`).join("");
    box.scrollTop = box.scrollHeight;
  }
  function both(fn) { fn(phoneRoot); if (view === "chat") fn(deskRoot); }

  function composer(root) {
    const old = root === phoneRoot ? $(".alp-comp", root) : $(".al-input", main);
    if (!old) return;
    const form = document.createElement("form");
    form.className = old.className + " try-comp";
    form.innerHTML = `<input type="text" placeholder="Message Allura" aria-label="Message Allura" autocomplete="off" maxlength="200"><button type="submit" aria-label="Send"><em>↑</em></button>`;
    old.replaceWith(form);
    form.addEventListener("submit", (e) => { e.preventDefault(); const i = $("input", form); send(i.value); i.value = ""; });
  }

  function send(text) {
    text = String(text || "").trim(); if (!text || busy) return;
    history.push({ me: true, text });
    both(render);
    busy = true;
    both((r) => { const box = chatBox(r); box.insertAdjacentHTML("beforeend", `<div class="al-msg typing"><span class="al-dots"><i></i><i></i><i></i></span></div>`); box.scrollTop = box.scrollHeight; });
    const ans = answer(text);
    setTimeout(() => {
      history.push({ me: false, html: ans.html });
      both(render); busy = false;
      // Type the words in, like she does
      if (!reduce) both((r) => { const box = chatBox(r), p = box.lastElementChild && $("p", box.lastElementChild); if (p) typeIn(p); });
      ans.after && ans.after();
    }, reduce ? 150 : 700 + Math.random() * 500);
  }
  function typeIn(p) {
    const words = p.textContent.split(" "); const extras = [...p.parentNode.children].filter((x) => x !== p && x.tagName !== "SMALL");
    extras.forEach((x) => { x.style.opacity = 0; });
    p.textContent = ""; let k = 0;
    const iv = setInterval(() => { p.textContent += (k ? " " : "") + words[k++]; const box = p.closest(".al-msgs, .alp-msgs"); if (box) box.scrollTop = box.scrollHeight; if (k >= words.length) { clearInterval(iv); extras.forEach((x) => { x.style.transition = "opacity .4s"; x.style.opacity = 1; }); } }, 35);
  }

  const EX = `<em class="try-ex">Example answer</em>`;
  const say = (t, extra = "", ex = false) => ({ html: `<p>${esc(t)}</p>${extra}${ex ? EX : ""}` });
  const CITIES = { tokyo: "Asia/Tokyo", london: "Europe/London", paris: "Europe/Paris", "new york": "America/New_York", nyc: "America/New_York", "los angeles": "America/Los_Angeles", la: "America/Los_Angeles", chicago: "America/Chicago", sydney: "Australia/Sydney", berlin: "Europe/Berlin", dubai: "Asia/Dubai", seoul: "Asia/Seoul", toronto: "America/Toronto", miami: "America/New_York", denver: "America/Denver", "mexico city": "America/Mexico_City", mumbai: "Asia/Kolkata", delhi: "Asia/Kolkata", singapore: "Asia/Singapore", "hong kong": "Asia/Hong_Kong", moscow: "Europe/Moscow", "são paulo": "America/Sao_Paulo", "sao paulo": "America/Sao_Paulo", honolulu: "Pacific/Honolulu", hawaii: "Pacific/Honolulu", rome: "Europe/Rome", madrid: "Europe/Madrid", cairo: "Africa/Cairo", lagos: "Africa/Lagos" };
  const cap = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());

  function answer(raw) {
    const q = raw.toLowerCase().replace(/[’']/g, "'");
    let m;
    // Timers: really count down
    if ((m = q.match(/timer.*?(\d+(?:\.\d+)?)\s*(sec|second|s\b|min|minute|m\b|hour|hr|h\b)/)) || (m = q.match(/(\d+(?:\.\d+)?)\s*(sec|second|min|minute|hour|hr)s?\s*timer/))) {
      const n = parseFloat(m[1]), unit = m[2][0];
      const ms = n * (unit === "s" ? 1000 : unit === "h" ? 3600000 : 60000);
      const label = `${n} ${unit === "s" ? "second" : unit === "h" ? "hour" : "minute"}${n === 1 ? "" : "s"}`;
      return { ...say(`Timer set for ${label}. I'll let you know when it's done.`), after: () => setTimeout(() => {
        history.push({ me: false, html: `<p>⏱ Your ${esc(label)} timer is done.</p>` }); both(render); toastD("⏱ Timer done"); toastP("⏱ Timer done");
      }, Math.min(ms, 2147483000)) };
    }
    // Temperature
    if ((m = q.match(/(-?\d+(?:\.\d+)?)\s*°?\s*(f|fahrenheit|c|celsius)\b(?:\s*(?:to|in|into)\s*(f|fahrenheit|c|celsius))?/))) {
      const n = parseFloat(m[1]), from = m[2][0];
      const out = from === "f" ? `${(n - 32) * 5 / 9}` : `${n * 9 / 5 + 32}`;
      return say(`${n}°${from.toUpperCase()} is ${(+out).toFixed(1).replace(/\.0$/, "")}°${from === "f" ? "C" : "F"}.`);
    }
    // Distance and weight
    const UNITS = { mi: ["km", 1.609344, "miles", "kilometers"], mile: ["km", 1.609344, "miles", "kilometers"], km: ["mi", 1 / 1.609344, "kilometers", "miles"], kilometer: ["mi", 1 / 1.609344, "kilometers", "miles"],
      lb: ["kg", 0.45359237, "pounds", "kilograms"], pound: ["kg", 0.45359237, "pounds", "kilograms"], kg: ["lb", 1 / 0.45359237, "kilograms", "pounds"], kilo: ["lb", 1 / 0.45359237, "kilograms", "pounds"],
      ft: ["m", 0.3048, "feet", "meters"], feet: ["m", 0.3048, "feet", "meters"], foot: ["m", 0.3048, "feet", "meters"], inch: ["cm", 2.54, "inches", "centimeters"], in: ["cm", 2.54, "inches", "centimeters"], cm: ["in", 1 / 2.54, "centimeters", "inches"] };
    if ((m = q.match(/(\d+(?:\.\d+)?)\s*(miles?|mi|km|kilometers?|lbs?|pounds?|kg|kilos?|ft|feet|foot|inch(?:es)?|in|cm)\b/)) && /\b(to|in|into|convert|how many|how much)\b/.test(q)) {
      const n = parseFloat(m[1]); let key = m[2].replace(/s$/, "").replace(/es$/, "").replace(/ometer$/, "ometer");
      if (key === "inche") key = "inch"; if (key === "lb") key = "lb";
      const u = UNITS[key] || UNITS[m[2]]; if (u) return say(`${n} ${u[2]} is about ${(n * u[1]).toFixed(2).replace(/\.?0+$/, "")} ${u[3]}.`);
    }
    // Time in a city
    if (/\btime\b/.test(q) && (m = Object.keys(CITIES).sort((a, b) => b.length - a.length).find((c) => new RegExp(`\\b${c}\\b`).test(q)))) {
      const t = new Intl.DateTimeFormat([], { timeZone: CITIES[m], hour: "numeric", minute: "2-digit", weekday: "long" }).format(new Date());
      return say(`It's ${t} in ${cap(m === "nyc" ? "New York" : m === "la" ? "Los Angeles" : m)} right now.`);
    }
    if (/what time is it|what's the time|current time/.test(q)) return say(`It's ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} where you are.`);
    if (/what('s| is) (the )?date|what day is it|today's date/.test(q)) return say(`Today is ${new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" })}.`);
    // Days until
    const HOL = { christmas: [11, 25], "new year": [0, 1], "new years": [0, 1], halloween: [9, 31], "valentine": [1, 14], "valentines": [1, 14], "independence day": [6, 4], "4th of july": [6, 4], "fourth of july": [6, 4] };
    if (/days? (until|till|til|to)|how long until/.test(q)) {
      const h = Object.keys(HOL).find((k) => q.includes(k));
      if (h) {
        const now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        let d = new Date(today.getFullYear(), HOL[h][0], HOL[h][1]); if (d < today) d = new Date(today.getFullYear() + 1, HOL[h][0], HOL[h][1]);
        const n = Math.round((d - today) / 86400000);
        return say(n === 0 ? `${cap(h)} is today!` : `${n} day${n === 1 ? "" : "s"} until ${cap(h === "new years" ? "new year" : h)}.`);
      }
    }
    // Math
    const expr = q.replace(/what('s| is)|calculate|equals?|\?|=|please/g, "").replace(/x|×/g, "*").replace(/÷/g, "/").replace(/\bplus\b/g, "+").replace(/\bminus\b/g, "-").replace(/\btimes\b/g, "*").replace(/divided by/g, "/").trim();
    if (/^[\d\s.+\-*/()%^]+$/.test(expr) && /\d\s*[+\-*/%^]\s*[\d(]/.test(expr)) {
      try { const v = Function(`"use strict";return (${expr.replace(/\^/g, "**")})`)(); if (Number.isFinite(v)) return say(`${expr.replace(/\*\*/g, "^")} = ${+v.toFixed(8)}`); } catch (e) { /* fall through */ }
    }
    if ((m = q.match(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/))) return say(`${m[1]}% of ${m[2]} is ${+(m[1] * m[2] / 100).toFixed(4)}.`);
    // Notes
    if ((m = raw.match(/^(?:note|remember|jot down|write down|save a note)[:\s]+(.+)/i))) { notes.push(m[1]); return say(`Saved to your notes: “${m[1]}”. You have ${notes.length} note${notes.length === 1 ? "" : "s"} in this demo.`); }
    if (/my notes|show notes|what are my notes/.test(q)) return say(notes.length ? `Your notes: ${notes.map((n) => `“${n}”`).join(", ")}.` : `You don't have any notes yet. Try “note: buy milk”.`);
    // Weather (example)
    if (/rain|weather|forecast|umbrella|snow|sunny|temperature outside|hot outside|cold outside/.test(q)) return say("Yes, a little. Showers are likely after 3 PM, around 70% chance, then clearing by evening. Bring an umbrella if you're out in the afternoon.", `<div class="al-wx"><span>☀ Morning 74°</span><span>🌧 3 PM 70%</span><span>🌙 66°</span></div>`, true);
    // Places (example)
    if (/ramen|food|hungry|restaurant|eat|pizza|coffee|near me|nearby/.test(q)) return say("Three spots close to you have strong reviews. Kumo Ramen is the closest with a vegetarian broth, and Midori Bar is open latest tonight.", `<div class="al-cards"><span><b>Kumo Ramen</b><small>0.4 mi · open till 10</small></span><span><b>Noodle House</b><small>0.9 mi · open till 9</small></span><span><b>Midori Bar</b><small>1.2 mi · open till 12</small></span></div><div class="al-src"><em>openstreetmap.org</em><em>Menu</em><em>Reviews</em></div>`, true);
    // Research
    if (/charg(e|ing).*(overnight|night)|overnight.*charg/.test(q)) return { ...say("Good question to check properly. I'll research it and cross-check the sources. Opening Research."), after: () => setTimeout(() => { if (alMode === "desk") alShow("research"); else { history.push({ me: false, html: `<p>Bottom line: for most modern phones, no. They stop charging at full and many slow down near the end to protect the battery. Heat is the bigger risk, so don't charge under a pillow.</p><em class="try-ex">Example research · see the full report on the Computer tab</em>` }); render(phoneRoot); } }, 900) };
    if (/^research\b|look into|is it (true|bad|safe)|fact.?check/.test(q)) return say("In the full app I'd research that, check every claim against its sources, and show you where they disagree. This demo only has one research example: try “is it bad to charge my phone overnight?”");
    // Media and PC
    if (/play|pause|skip|volume|next song/.test(q)) return say("Done. In the real app I control whatever's playing on your PC, like Astra.", "", true);
    if (/battery|memory|ram|lock (my )?(pc|computer|screen)/.test(q)) return say("Your PC is at 82% battery and using 6.1 GB of 16 GB memory.", "", true);
    if (/^open\b|launch/.test(q)) return say("Opening it now. In the real app I open your shortcuts, folders and websites.", "", true);
    if (/define|meaning of|what does .+ mean|idiom/.test(q)) return say("In the real app I explain words and idioms in plain language. Here's one: “break the ice” means to say or do something that gets people talking and feeling relaxed.", "", true);
    // Small talk
    if (/^(hi|hey|hello|yo|sup|hiya|good (morning|evening|afternoon))\b/.test(q)) return say("Hey! I'm Allura. Want to try a timer, a conversion, or the time somewhere in the world?");
    if (/who are you|what are you|what can you do|help/.test(q)) return say("I'm Allura, a private AI that lives on your own computer. I can chat, do the weather, timers, notes, math, conversions, places nearby, research that checks its sources, and more. On this website I'm a small demo.");
    if (/private|privacy|data|cloud|online|internet/.test(q)) return say("On your PC, your conversations, memories and settings stay on your machine. I only go online to look things up for you. And this website demo doesn't save or send anything.");
    if (/thank/.test(q)) return say("Anytime!");
    if (/download|get you|install|price|cost|free/.test(q)) return say("I'm in Developer Beta right now. When my beta is ready I'll be in the Essence Launcher, the same place Astra installs from.");
    return say("This is a small website demo, so I only know a few tricks here. Try the weather, a timer, a conversion like “10 miles to km”, the time in another city, simple math, or “note: buy milk”.");
  }

  /* Computer: sidebar pages */
  function applyTheme(card) {
    const st = card.style, bg = st.getPropertyValue("--tb").trim(), a = st.getPropertyValue("--ta").trim(), c = st.getPropertyValue("--tc").trim();
    const light = /^#f|^#e|^#ff/i.test(bg);
    [deskRoot, phoneRoot].forEach((r) => {
      const set = (k, v) => r.style.setProperty(k, v);
      if (!bg || $("b", card).textContent === "Allura Violet") { r.removeAttribute("style"); r.classList.remove("try-light"); return; }
      set("--bg", bg); set("--acc", a); set("--acc-b", a); set("--ub", a); set("--ub2", c); set("--amb1", c);
      set("--glow", a + "4D"); set("--glow-s", c + "24"); set("--acc-s", light ? a : `color-mix(in srgb, ${a} 50%, #fff)`);
      set("--g-top", light ? `color-mix(in srgb, ${a} 12%, ${bg})` : `color-mix(in srgb, ${a} 22%, ${bg})`);
      const mix = (p) => `color-mix(in srgb, ${a} ${p}%, ${bg})`;
      set("--raised", mix(6)); set("--panel", mix(9)); set("--side", mix(5)); set("--surface", mix(light ? 8 : 13)); set("--surface-h", mix(18)); set("--card-b", mix(30)); set("--panel-b", mix(35)); set("--side-b", mix(25));
      set("--line", a + "29"); set("--line-s", a + "59");
      set("--t", light ? "#1b1630" : "#F5F2FF"); set("--t-soft", light ? "#2c2546" : "#E6DEFF"); set("--t-mut", light ? "#6a6390" : "#A497CC");
      r.classList.toggle("try-light", light);
    });
  }
  function alShow(v) {
    view = v;
    const t = tpl("data-al-view", v);
    main.innerHTML = $(".al-main", t).innerHTML;
    deskRoot.className = deskRoot.className.replace(/\bal-view-\S+/g, "").trim() + " al-view-" + v;
    $(".al-state", deskRoot).lastChild.textContent = v === "research" ? "Researching" : "Ready";
    const cur = { chat: "Chats", research: "Research", themes: "Themes" }[v];
    $$(".al-nav", deskRoot).forEach((n) => n.classList.toggle("on", n.textContent.trim().endsWith(cur)));
    if (v === "chat") { composer(deskRoot); render(deskRoot); }
    if (v === "research") research();
    if (v === "themes") {
      pressable(main, ".al-theme");
      const saved = deskRoot.dataset.theme || "Allura Violet";
      $$(".al-theme", main).forEach((c) => { const on = $("b", c).textContent === saved; c.classList.toggle("on", on); const sm = $("small", c); if (sm) sm.remove(); if (on) c.insertAdjacentHTML("beforeend", "<small>Current</small>"); });
    }
  }
  function research() {
    const stages = $$(".al-pipe span", main), cards = $$(".al-report .al-card, .al-where", main);
    if (reduce) return;
    stages.forEach((s) => { s.className = ""; }); cards.forEach((c) => c.classList.add("try-hide"));
    let k = 0;
    const iv = setInterval(() => {
      if (view !== "research") { clearInterval(iv); return; }
      stages.forEach((s, j) => { s.className = j < k ? "done" : j === k ? "now" : ""; });
      if (k >= stages.length) { clearInterval(iv); stages.forEach((s) => { s.className = "done"; }); $(".al-state", deskRoot).lastChild.textContent = "Ready";
        cards.forEach((c, j) => setTimeout(() => c.classList.remove("try-hide"), j * 220)); }
      k++;
    }, 650);
  }
  onActivate(deskRoot, (e) => {
    const nav = e.target.closest(".al-nav");
    if (nav) {
      const n = nav.textContent.trim().slice(1).trim() || nav.textContent.trim();
      const map = { Chats: "chat", Research: "research", Themes: "themes" };
      const key = Object.keys(map).find((k) => nav.textContent.includes(k));
      if (key) alShow(map[key]); else toastD(`${Object.keys({ Memory: 1, Planning: 1, Learning: 1, Settings: 1, About: 1 }).find((k) => nav.textContent.includes(k)) || n} isn't part of the website demo yet.`);
      return;
    }
    const th = e.target.closest(".al-theme");
    if (th) { deskRoot.dataset.theme = $("b", th).textContent; applyTheme(th); alShow("themes"); toastD(`${$("b", th).textContent} theme on. It follows you to your phone too.`); return; }
    if (e.target.closest(".al-q")) { research(); return; }
  });
  pressable(deskRoot, ".al-nav");

  /* Phone: same conversation */
  composer(phoneRoot); render(phoneRoot);
  const reset = $(".alp-top em", phoneRoot);
  if (reset) { reset.setAttribute("role", "button"); reset.tabIndex = 0; reset.setAttribute("aria-label", "New chat"); reset.addEventListener("click", () => { history.splice(1); both(render); toastP("New chat"); }); }

  /* Idea chips */
  $("[data-allura-chips]").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (view !== "chat" && alMode === "desk") alShow("chat"); send(b.textContent); });

  let alMode = "desk";
  alShow("chat");
  modes(alSection, (m) => { alMode = m; both(render); });
}
})();
