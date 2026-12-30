

"use strict";
window.__alluraStarted = true;

(() => {
  if (window.__alluraOnce && window.__alluraOnce("app.js")) return;
  const $ = (id) => document.getElementById(id);
  const views = ["loading", "unreachable", "signin", "pairing", "chat", "page"];

  const state = {
    csrf: "",
    account: null,
    core: { state: "offline", error: "" },
    connected: false,
    conversation: null,
    conversations: [],
    messages: new Map(),
    outbox: new Map(),
    attached: null,
    photoPreviews: new Map(),
    mine: new Set(),
    streaming: new Map(),
    turnStatus: null,
    processing: null,
    pending: new Set(),
    lastEventId: -1,
    boot: "",
    es: null,
    voice: { local_stt: false, allowed: false },
  };

  const prefs = load("allura.prefs", { speak: false, voiceMode: "", theme: "" });
  if (prefs.theme) document.documentElement.dataset.theme = prefs.theme;

  if (prefs.voiceDefaultV !== 59) { delete prefs.ttsVoice; prefs.voiceDefaultV = 59; savePrefs(); }

  document.documentElement.classList.toggle("reduce-motion", prefs.reduceMotion === true);
  document.documentElement.classList.toggle("no-orb", prefs.orbFlight !== true);

  document.documentElement.dataset.size = prefs.size || "standard";
  function load(key, fallback) { try { return Object.assign({}, fallback, JSON.parse(localStorage.getItem(key) || "{}")); } catch (e) { return fallback; } }
  function savePrefs() { try { localStorage.setItem("allura.prefs", JSON.stringify(prefs)); } catch (e) {   } }

  function show(name) {
    for (const v of views) $("view-" + v).hidden = v !== name;

    if (typeof EMBED !== "undefined" && EMBED.on && EMBED.home)
      document.body.classList.toggle("embed-home", name === "chat" ? EMBED.home === "Chats" : currentPage === EMBED.home);
    closeDrawer();
    logoAnim.kick();
    if (window.AlluraMotion && (name === "chat" || name === "page")) AlluraMotion.viewIn($("view-" + name));
  }

  function toast(text, ms = 3600) {
    const t = $("toast");
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, ms);
  }

  const logoAnim = (() => {
    const reduce = { get matches() { return prefs.reduceMotion === true; } };
    const running = new Map();
    function kick() {
      const motion = window.AlluraLogoMotion;
      for (const el of document.querySelectorAll(".logo-anim")) {
        const on = el.offsetParent !== null && !document.hidden;
        const still = !!(reduce && reduce.matches);
        const h = running.get(el);
        if (h && (!on || h.still !== still)) { h.handle.stop(); running.delete(el); }
        if (on && !running.has(el) && motion) {
          let handle = null;
          try { handle = motion.start(el.querySelector("canvas"), "allura_logo.png", { still }); } catch (e) { handle = null; }
          if (handle) { running.set(el, { handle, still }); el.classList.add("gl"); }
        }
      }
    }
    document.addEventListener("visibilitychange", kick);
    if (reduce && reduce.addEventListener) reduce.addEventListener("change", kick);
    return { kick };
  })();

  async function api(path, opts = {}) {
    const headers = Object.assign({}, opts.headers || {});
    if (opts.json !== undefined) headers["Content-Type"] = "application/json";
    if ((opts.method || "GET") !== "GET" && state.csrf) headers["X-Allura-CSRF"] = state.csrf;

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), opts.timeout || 20000);
    let res;
    try {
      res = await fetch(path, {
        method: opts.method || "GET",
        headers,
        body: opts.json !== undefined ? JSON.stringify(opts.json) : opts.body,
        credentials: "same-origin",
        cache: "no-store",
        signal: ctl.signal,
      });
    } finally { clearTimeout(timer); }
    let data = {};
    try { data = await res.json(); } catch (e) {   }
    if (res.status === 401 && data.signed_out) { signedOut(); throw new Error("signed out"); }
    if (!res.ok) { const err = new Error(data.error || ("HTTP " + res.status)); err.status = res.status; err.data = data; throw err; }
    return data;
  }

  function uid() {
    const a = new Uint8Array(12);
    crypto.getRandomValues(a);
    return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function probe(waitMs) {
    if (navigator.onLine === false) return { kind: "phone_offline" };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), waitMs || 9000);
    try {
      const res = await fetch("/api/auth/status", { credentials: "same-origin", cache: "no-store", signal: ctl.signal });
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (res.ok && data) return { kind: "ok", data };
      if (res.status >= 500 || !data) return { kind: "link_down" };
      return { kind: "ok", data };
    } catch (e) {
      return { kind: "pc_unreachable" };
    } finally { clearTimeout(timer); }
  }

  const UNREACH = {
    phone_offline: ["Your phone is offline.", "Connect to Wi-Fi or mobile data and I'll connect to your PC right away."],
    link_down: ["Allura Link isn't running on your PC.",
      "Your PC is reachable, but nothing is answering for Allura. If Allura Link is set to start with Windows it will be " +
      "back in a few seconds; otherwise open Allura on the PC."],
    pc_unreachable: ["Can't reach your PC right now.",
      "It may be asleep, turned off, or not connected to Tailscale. A phone can't wake a sleeping PC by itself: wake it " +
      "or turn it on, and I'll connect as soon as it answers."],
  };
  let reachTimer = null;
  function showUnreachable(kind) {
    const [title, body] = UNREACH[kind] || UNREACH.pc_unreachable;
    $("unreach-title").textContent = title;
    $("unreach-body").textContent = body;
    show("unreachable");
    clearInterval(reachTimer);
    let left = 10;
    const tick = () => {
      $("unreach-auto").textContent = "Trying again in " + left + " s…";
      if (left-- <= 0) { clearInterval(reachTimer); start(); }
    };
    tick();
    reachTimer = setInterval(tick, 1000);
  }

  function saveSnapshot(st) {
    try {
      const msgs = (st.messages || []).slice(-40).map((m) => Object.assign({}, m, { meta: m.meta && m.meta.window
        ? { window: m.meta.window, actions: m.meta.actions, blocks: m.meta.blocks, size: m.meta.size }
        : { sources: (m.meta || {}).sources, actions: (m.meta || {}).actions, image: (m.meta || {}).image,
            blocks: (m.meta || {}).blocks, size: (m.meta || {}).size } }));
      localStorage.setItem("allura.snapshot", JSON.stringify({ at: Date.now(), account: state.account,
        conversation: st.conversation, conversations: (st.conversations || []).slice(0, 20), messages: msgs }));
    } catch (e) {   }
  }
  function openFromSnapshot() {
    let snap = null;
    try { snap = JSON.parse(localStorage.getItem("allura.snapshot") || "null"); } catch (e) { snap = null; }
    if (!snap || !snap.account || !snap.conversation || Date.now() - (snap.at || 0) > 14 * 86400e3) return false;
    state.account = snap.account;
    state.conversation = snap.conversation;
    state.conversations = snap.conversations || [];
    state.messages.clear();
    for (const m of snap.messages || []) state.messages.set(m.id, m);
    state.connected = false;
    show("chat");
    const acc = state.account || {};
    $("who").textContent = acc.display_name || acc.username || "";
    $("side-avatar").textContent = (acc.display_name || acc.username || "?").charAt(0).toUpperCase();
    renderAll();
    renderStatus();
    return true;
  }
  async function probeQuick() {

    for (let i = 0; i < 4; i++) {
      const r = await probe(i < 3 ? 3500 : 9000);
      if (r.kind === "ok" || r.kind === "phone_offline") return r;
      await new Promise((ok) => setTimeout(ok, 700));
    }
    return probe(9000);
  }
  let openedInstantly = false;

  let startedAt = Date.now(), tries = 0, starting = false;
  function startAgain(why) {
    if (starting) return;
    tries += 1;
    try { api("/api/client-log", { method: "POST", json: { stuck: why, tries } }).catch(() => {}); } catch (e) {   }
    if (tries >= 4 && !sessionStorage.getItem("allura-watchdog-reload")) {
      sessionStorage.setItem("allura-watchdog-reload", "1");
      location.reload();
      return;
    }
    start();
  }
  let loadingSince = 0;
  setInterval(() => {
    const loadingShown = !$("view-loading") || !$("view-loading").hidden;

    if (loadingShown && document.visibilityState === "visible") {
      loadingSince = loadingSince || Date.now();
      if (Date.now() - loadingSince > 150000) { loadingSince = Date.now(); startAgain("loading too long"); return; }
    } else loadingSince = 0;
    const notIn = !state.csrf && !(document.getElementById("view-signin") && !document.getElementById("view-signin").hidden)
      && !(document.getElementById("view-pairing") && !document.getElementById("view-pairing").hidden);
    if (document.visibilityState === "visible" && notIn && Date.now() - startedAt > 15000 && (loadingShown || state.account)) {
      startedAt = Date.now();
      startAgain("watchdog");
    }
  }, 5000);

  { const s = document.getElementById("boot-stuck"); if (s) s.remove(); }

  const LAUNCH = { chat: "", call: false, ask: "" };
  try {
    const q = new URLSearchParams(location.search);
    const u = q.get("u");
    if (u && $("in-username") && !$("in-username").value) $("in-username").value = u.slice(0, 64);
    LAUNCH.chat = q.get("chat") === "new" ? "new" : "";
    LAUNCH.call = q.get("call") === "1";
    LAUNCH.ask = (q.get("ask") || "").slice(0, 2000);
    if (u || LAUNCH.chat || LAUNCH.call || LAUNCH.ask) history.replaceState(null, "", location.pathname);
  } catch (e) {   }
  async function launchActions() {
    const want = Object.assign({}, LAUNCH);
    LAUNCH.chat = ""; LAUNCH.call = false; LAUNCH.ask = "";
    if (want.chat === "new" || want.call || want.ask) {
      try { await newChat(); } catch (e) {   }
    }
    if (want.ask) {
      const box = $("in-message");
      box.value = want.ask; box.dispatchEvent(new Event("input")); box.focus({ preventScroll: true });
    }
    if (want.call) {

      const b = document.createElement("button");
      b.type = "button"; b.className = "launch-call"; b.textContent = "Tap to start your call";
      b.addEventListener("click", () => { b.remove(); window.AlluraCall.start(); });
      document.body.appendChild(b);
      setTimeout(() => b.remove(), 30000);
    }
  }
  async function start() {
    clearInterval(reachTimer);
    starting = true; startedAt = Date.now();
    try { await startInner(); } catch (e) {
      try { api("/api/client-log", { method: "POST", json: { start_error: String(e && e.message || e).slice(0, 200) } }).catch(() => {}); } catch (x) {   }
    } finally { starting = false; }
  }

  async function startInner() {
    let instant = false;
    try { instant = !openedInstantly && openFromSnapshot(); } catch (e) { instant = false; }
    if (instant) {
      openedInstantly = true;
      const r = await probeQuick();
      if (r.kind !== "ok") { setConnected(false); clearTimeout(retryTimer); retryTimer = setTimeout(recover, 3000); return; }
      const st = r.data;
      state.core = st.core || state.core;
      if (!st.signed_in) return showSignin(st.setup_needed);
      state.csrf = st.csrf;
      state.account = st.account;
      if (st.state === "pairing") return showPairing(st.pair_code);
      if (["offline", "error", "starting"].includes(state.core.state) && canWake()) { skipBoot = state.core.state === "starting"; return bootAllura(!skipBoot); }
      return enterChat();
    }
    show("loading");
    bootText({ status: "Connecting to your PC…" });
    const r = await probeQuick();
    if (r.kind !== "ok") return showUnreachable(r.kind);
    const st = r.data;
    state.core = st.core || state.core;
    if (!st.signed_in) return showSignin(st.setup_needed);
    state.csrf = st.csrf;
    state.account = st.account;
    if (st.state === "pairing") return showPairing(st.pair_code);
    if (state.core.state === "starting" && canWake()) { skipBoot = true; return bootAllura(false); }
    enterChat();
  }

  function canWake() { return !!(state.account && state.account.permissions && state.account.permissions.wake); }

  function bootText({ lead = "", status = "", detail = "", actions = false }) {
    $("boot-lead").textContent = lead; $("boot-lead").hidden = !lead;
    $("boot-status").textContent = status;
    $("boot-detail").textContent = detail; $("boot-detail").hidden = !detail;
    $("boot-actions").hidden = !actions;
  }

  const bootLogo = (() => {
    let h = null, L = null, starting = null, pendingDone = null;
    const reduce = prefs.reduceMotion === true;
    function fallback() {
      if (h || !window.AlluraLogoMotion2) return;
      const box = $("boot-logo");
      try { h = AlluraLogoMotion2.start(box.querySelector("canvas"), "allura_logo.png", { still: reduce }); } catch (e) { h = null; }
      if (h) box.classList.add("gl");
    }
    return {
      start() {
        if (L || h || starting) return;
        if (document.documentElement.dataset.theme === "Neon") return;
        if (!window.AlluraLoader) return fallback();
        starting = fetch("loader_parts.html", { cache: "force-cache" }).then(r => r.ok ? r.text() : Promise.reject())
          .then(parts => {
            const box = $("boot-anim");
            box.hidden = false; $("boot-logo").hidden = true;
            L = AlluraLoader.mount(box, parts, { reduceMotion: reduce, status: false, bar: false });
            if (pendingDone) { const cb = pendingDone; pendingDone = null; this.settle(cb); }
          })
          .catch(() => { starting = null; fallback(); });
      },
      progress(pct) { if (L) L.progress(pct); },
      settle(cb) {
        if (L) { L.onDone(cb); L.connected(); return; }
        if (h) { h.settle(() => { h.stop(); h = null; $("boot-logo").classList.remove("gl"); cb(); }); return; }
        if (starting) { pendingDone = cb; setTimeout(() => { if (pendingDone === cb) { pendingDone = null; cb(); } }, 6000); return; }
        cb();
      },
    };
  })();
  const STAGE_PROGRESS = { starting: 8, link: 15, ace: 25, model: 50, warmup: 85, ready: 100 };
  function bootProgress(stage) {
    const pct = STAGE_PROGRESS[stage] != null ? STAGE_PROGRESS[stage] : 8;
    $("boot-bar-fill").style.width = Math.max(4, pct) + "%";
    $("boot-bar").setAttribute("aria-valuenow", String(pct));
    bootLogo.progress(pct);
  }

  let booting = null;
  async function bootAllura(requestStart) {
    show("loading");
    bootLogo.start();
    bootProgress("starting");
    const lead = requestStart ? "Sorry, Allura isn't online right now. I'm starting her on your PC…" : "Allura is starting on your PC…";
    bootText({ lead, status: "Starting Allura…" });
    if (requestStart) {
      try {
        const out = await api("/api/core/wake", { method: "POST", json: {} });
        state.core = Object.assign({}, state.core, out.core || {});
      } catch (e) {
        if (e.message === "signed out") return;
        if (e.status !== 429) {
          return bootText({ lead, status: "Allura couldn't be started.", detail: e.message, actions: true });
        }
      }
    }
    const began = Date.now();
    const token = booting = {};
    while (booting === token) {
      const r = await probe();
      if (booting !== token) return;
      if (r.kind !== "ok") return showUnreachable(r.kind);
      const core = (r.data && r.data.core) || {};
      state.core = Object.assign({}, state.core, core);
      if (core.state === "ready") {
        bootText({ lead: "", status: "Allura is ready." });
        bootProgress("ready");
        booting = null;
        skipBoot = true;
        bootLogo.settle(enterChat);
        return;
      }
      if ((core.state === "error" || core.state === "offline") && (token.rewakes || 0) < 2) {

        token.rewakes = (token.rewakes || 0) + 1;
        bootText({ lead, status: "Allura restarted on your PC. Starting her again…" });
        try { await api("/api/core/wake", { method: "POST", json: {} }); } catch (e) {   }
        await new Promise((res) => setTimeout(res, 2000));
        continue;
      }
      if (core.state === "error" || core.state === "offline") {
        booting = null;
        return bootText({ lead: "Allura couldn't start on your PC.", status: core.error || "Something went wrong while she was starting.",
                          detail: "Check Allura on the PC (data\\link_service.log has the details), then try again.", actions: true });
      }
      bootProgress(core.stage || "starting");
      const secs = Math.round((Date.now() - began) / 1000);
      bootText({ lead, status: (core.stage_label || "Starting Allura") + "…",
                 detail: secs > 45 ? "Still working. The first start on this PC can take a minute or two." : "" });
      await new Promise((res) => setTimeout(res, 1500));
    }
  }
  $("btn-boot-retry").addEventListener("click", () => bootAllura(true));
  $("btn-boot-chat").addEventListener("click", () => { booting = null; skipBoot = true; enterChat(); });

  function showSignin(setupNeeded) {
    state.csrf = "";
    stopEvents();
    $("setup-note").hidden = !setupNeeded;
    if (!$("in-device").value) $("in-device").value = guessDeviceName();
    show("signin");
    setTimeout(() => $("in-username").focus(), 50);
  }

  function guessDeviceName() {
    const ua = navigator.userAgent;
    const standalone = window.navigator.standalone || matchMedia("(display-mode: standalone)").matches;
    const base = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android phone"
      : /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : "Browser";
    return base + (standalone ? " (app)" : "");
  }

  const forgot = { id: "", secret: "", token: "", timer: null };
  function forgotStep(n, err) {
    [1, 2, 3].forEach((i) => { $("forgot-step" + i).hidden = i !== n; });
    $("forgot-error").hidden = !err; $("forgot-error").textContent = err || "";
  }
  function showForgot(on) {
    $("form-signin").hidden = on; $("forgot-card").hidden = !on;
    if (!on) { clearInterval(forgot.timer); forgot.timer = null; }
  }
  $("btn-forgot").addEventListener("click", () => { showForgot(true); forgotStep(1); setTimeout(() => $("in-forgot-name").focus(), 50); });
  $("btn-forgot-back").addEventListener("click", () => showForgot(false));
  $("btn-forgot-skip").addEventListener("click", () => { $("in-username").value = $("forgot-username").textContent; showForgot(false); $("in-password").focus(); });
  $("btn-forgot-send").addEventListener("click", async () => {
    const name = $("in-forgot-name").value.trim();
    if (!name) return forgotStep(1, "Type your name or username.");
    try {
      const r = await api("/api/auth/forgot", { method: "POST", json: { name, device_label: $("in-device").value || "" } });
      Object.assign(forgot, { id: r.id, secret: r.secret });
      $("forgot-code").textContent = r.code; forgotStep(2);
      clearInterval(forgot.timer);
      forgot.timer = setInterval(async () => {
        try {
          const s = await api("/api/auth/forgot/status?id=" + encodeURIComponent(forgot.id) + "&secret=" + encodeURIComponent(forgot.secret));
          if (s.state === "approved") { clearInterval(forgot.timer); forgot.token = s.token; $("forgot-username").textContent = s.username; forgotStep(3); }
          else if (s.state === "denied") { clearInterval(forgot.timer); forgotStep(1, "The owner didn't approve that one."); }
          else if (s.state === "gone") { clearInterval(forgot.timer); forgotStep(1, "That request expired. Ask again."); }
        } catch (e) {   }
      }, 3000);
    } catch (e) { forgotStep(1, e.message || "Couldn't ask just now."); }
  });
  $("btn-forgot-reset").addEventListener("click", async () => {
    const password = $("in-forgot-pass").value;
    try {
      const r = await api("/api/auth/forgot/reset", { method: "POST", json: { id: forgot.id, secret: forgot.secret, token: forgot.token, password } });
      $("in-username").value = r.username; $("in-password").value = password;
      showForgot(false);
      $("form-signin").requestSubmit();
    } catch (e) { forgotStep(3, e.message || "Couldn't set that password."); }
  });

  async function loadRecovery() {
    if (!isOwner() || !$("recovery-card")) return;
    try {
      const r = await api("/api/recovery");
      const list = (r && r.requests) || [];
      $("recovery-card").hidden = !list.length;
      const box = $("recovery-list"); box.innerHTML = "";
      for (const q of list) {
        const row = document.createElement("div"); row.className = "setting";
        const info = document.createElement("div");
        const who = q.account ? (q.account.display_name || q.account.username) + " (" + q.account.username + ")" : "no account by that name";
        info.innerHTML = "";
        const a = document.createElement("div"); a.textContent = "“" + q.name + "” → " + who;
        const b = document.createElement("div"); b.className = "muted tiny"; b.textContent = "Code " + q.code + (q.device ? " · " + q.device : "");
        info.append(a, b);
        const btns = document.createElement("div"); btns.style.display = "flex"; btns.style.gap = "6px";
        for (const [label, ok] of [["Approve", true], ["Deny", false]]) {
          const bt = document.createElement("button"); bt.type = "button"; bt.className = "btn btn-small" + (ok ? "" : " btn-ghost");
          bt.textContent = label; bt.disabled = ok && !q.account;
          bt.addEventListener("click", async () => { await api("/api/recovery/decide", { method: "POST", json: { id: q.id, approve: ok } }); loadRecovery(); });
          btns.appendChild(bt);
        }
        row.append(info, btns); box.appendChild(row);
      }
    } catch (e) {   }
  }

  $("form-signin").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const err = $("signin-error");
    err.hidden = true;
    const username = $("in-username").value.trim();
    const password = $("in-password").value;
    if (!username || !password) { err.textContent = "Enter your username and password."; err.hidden = false; return; }
    $("btn-signin").disabled = true;
    $("btn-signin").textContent = "Signing in…";
    try {
      const out = await api("/api/auth/login", { method: "POST", json: { username, password, device_label: $("in-device").value.trim() } });
      $("in-password").value = "";
      state.csrf = out.csrf;
      if (out.state === "pairing") showPairing(out.pair_code);
      else start();
    } catch (e) {
      err.textContent = e.data && e.data.setup_needed ? e.message : (e.message === "Failed to fetch" ? "Can't reach your PC." : e.message);
      err.hidden = false;
      if (e.data && e.data.setup_needed) $("setup-note").hidden = false;
    } finally {
      $("btn-signin").disabled = false;
      $("btn-signin").textContent = "Sign in";
    }
  });

  let pairTimer = null;
  function showPairing(code) {
    $("pair-code").textContent = code ? code.replace(/(\d{3})(\d{3})/, "$1 $2") : "––––––";
    show("pairing");
    clearInterval(pairTimer);
    pairTimer = setInterval(async () => {
      try {
        const st = await api("/api/auth/status");
        if (!st.signed_in) { clearInterval(pairTimer); $("pair-hint").textContent = ""; showSignin(false); toast("The request expired or was declined. Sign in again."); return; }
        if (st.state === "active") { clearInterval(pairTimer); state.csrf = st.csrf; state.account = st.account; enterChat(); toast("Device approved"); }
      } catch (e) {   }
    }, 2500);
  }

  $("btn-pair-cancel").addEventListener("click", async () => {
    clearInterval(pairTimer);
    try { await api("/api/auth/logout", { method: "POST", json: {} }); } catch (e) {   }
    showSignin(false);
  });

  $("btn-retry-reach").addEventListener("click", start);

  function signedOut() {
    stopEvents();
    try { localStorage.removeItem("allura.snapshot"); } catch (e) {   }
    state.account = null;
    state.messages.clear();
    showSignin(false);
  }

  async function signOut() {
    try { await api("/api/auth/logout", { method: "POST", json: {} }); } catch (e) {   }
    signedOut();
    toast("Signed out");
  }
  $("btn-signout").addEventListener("click", signOut);
  $("btn-signout-2").addEventListener("click", signOut);

  let skipBoot = false;
  async function enterChat() {

    if (!skipBoot && ["offline", "error"].includes(state.core.state) && canWake()) { skipBoot = true; return bootAllura(true); }
    skipBoot = false;
    show("chat");
    const acc = state.account || {};
    $("who").textContent = acc.display_name || acc.username || "";
    $("who-role").textContent = acc.owner ? "Owner" : (acc.username ? "Member" : "");
    $("side-avatar").textContent = (acc.display_name || acc.username || "?").charAt(0).toUpperCase();
    $("device-line").textContent = acc.username ? "Account: " + acc.username + (acc.is_admin ? " (administrator)" : "") : "";
    currentPage = "Chats";
    await loadState();
    openEvents();
    loadVoice();
    if (EMBED.on) return EMBED.start();
    $("in-message").focus({ preventScroll: true });
    launchActions();
  }

  var EMBED = {
    on: new URLSearchParams(location.search).get("embed") === "1",
    home: "",
    start() {
      const [page, tab] = decodeURIComponent((location.hash || "").slice(1)).split("/");
      const ok = PAGES.some((p) => p.name === page) ? page : "Work";
      if (tab) subTab[ok] = tab;
      EMBED.home = ok;
      document.body.classList.add("embedded");
      for (const id of ["btn-menu", "btn-page-menu"]) $(id).setAttribute("aria-label", "Back to " + ok);
      goPage(ok);
    },
    back() { closeViewer(); goPage(EMBED.home); },
  };

  async function loadState(conversationId) {
    try {
      const st = await api("/api/state" + (conversationId ? "?conversation=" + encodeURIComponent(conversationId) : ""));
      if (maybeUpdate(st && st.app_build)) return;
      applyState(st);
    } catch (e) {
      if (e.message !== "signed out") setConnected(false);
    }
  }

  function maybeUpdate(build) {
    const mine = ((document.querySelector('script[src*="app.js"]') || {}).src || "").split("v=")[1] || "";
    if (!build || !mine || build === decodeURIComponent(mine)) return false;
    const box = document.getElementById("in-message");
    const typing = box && box.value.trim();
    const busy = state.streaming && state.streaming.size;
    const tried = sessionStorage.getItem("allura-reloaded-for") === build;
    if (typing || busy || tried) return false;
    sessionStorage.setItem("allura-reloaded-for", build);
    location.reload();
    return true;
  }

  let ensuring = null;
  function ensureScripts() {
    if (ensuring) return ensuring;
    const need = [["AlluraGlow", "glow.js"], ["AlluraMotion", "motion.js"], ["AlluraBlocks", "blocks.js"], ["AlluraNet", "network.js"]]
      .filter(([g]) => !window[g]);
    if (!need.length) return Promise.resolve(true);
    ensuring = Promise.all(need.map(([g, file]) => new Promise((done) => {
      const s = document.createElement("script");
      s.src = file + "?r=" + Date.now();
      s.onload = s.onerror = () => done(!!window[g]);
      document.body.appendChild(s);
    }))).then((ok) => {
      ensuring = null;
      try { renderMessages(); } catch (e) {   }
      const all = ok.every(Boolean);
      if (!all) ensureScripts.failed = (ensureScripts.failed || 0) + 1;
      if (all && currentPage !== "Chats" && $("view-page") && !$("view-page").hidden) renderPage(currentPage);
      return all;
    });
    return ensuring;
  }

  function partsNote() {
    if (ensureScripts.failed) return "Part of the app didn't arrive from your PC. Pull down to refresh, or close and reopen the app.";
    ensureScripts();
    return "Loading this page's parts from your PC…";
  }
  setTimeout(ensureScripts, 2500);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") setTimeout(ensureScripts, 1500); });

  async function reportClient() {
    if (reportClient.done) return;
    reportClient.done = true;
    let geo = "n/a";
    try { if (navigator.permissions) geo = (await navigator.permissions.query({ name: "geolocation" })).state; } catch (e) { geo = "unknown"; }
    const info = {
      build: (document.querySelector('script[src*="app.js"]') || {}).src || "",
      glow: !!window.AlluraGlow, motion: !!window.AlluraMotion, loader: !!window.AlluraLoader,
      blocks: !!window.AlluraBlocks, net: !!window.AlluraNet,
      reduce: document.documentElement.classList.contains("reduce-motion"),
      geolocation: "geolocation" in navigator, geoPermission: geo, secure: window.isSecureContext,
      standalone: !!(navigator.standalone || matchMedia("(display-mode: standalone)").matches),
      sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
      lost: (window.__alluraLost || []).join(","),
      errors: (window.__alluraErrors || []).slice(0, 5),
      ua: navigator.userAgent.slice(0, 160),
    };
    try { await api("/api/client-log", { method: "POST", json: info }); } catch (e) {   }
  }

  function applyState(st) {
    setTimeout(reportClient, 1500);
    state.conversation = st.conversation;
    state.conversations = st.conversations || [];
    state.threads = st.threads || [];
    state.parent = st.parent || null;
    state.messages.clear();
    for (const m of st.messages || []) state.messages.set(m.id, m);
    state.pending = new Set((st.pending || []).map((p) => p.message_id));
    state.processing = st.processing;
    state.moreBefore = !!st.more_before;
    state.streaming.clear();
    state.turnStatus = null;
    state.core = st.core || state.core;
    if (state.lastEventId < 0 || st.boot !== state.boot) state.lastEventId = st.last_event_id;
    state.boot = st.boot;

    for (const m of state.messages.values()) if (m.client_msg_id) state.outbox.delete(m.client_msg_id);
    renderAll();
    saveSnapshot(st);

    for (const [cid, o] of state.outbox) if (o.status === "waiting") deliver(cid);
  }

  const LUCIDE = {"images": "<path d=\"M18 22H4a2 2 0 01-2-2V6\"/><path d=\"m22 13-1.296-1.296a2.41 2.41 0 00-3.408 0L11 18\"/><circle cx=\"12\" cy=\"8\" r=\"2\"/><rect width=\"16\" height=\"16\" x=\"6\" y=\"2\" rx=\"2\"/>", "message-circle-text": "<path d=\"M3.086 17.509a2 2 0 00-.094-1.167 10 10 0 114.777 4.719 2 2 0 00-1.099-.092l-3.413.998a1 1 0 01-1.236-1.168z\"/><path d=\"M8 12h9\"/><path d=\"M8 16h5\"/><path d=\"M8 8h7\"/>", "database": "<ellipse cx=\"12\" cy=\"5\" rx=\"9\" ry=\"3\"/><path d=\"M3 5V19A9 3 0 0 0 21 19V5\"/><path d=\"M3 12A9 3 0 0 0 21 12\"/>", "globe": "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20\"/><path d=\"M2 12h20\"/>", "layout-dashboard": "<rect width=\"7\" height=\"9\" x=\"3\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"5\" x=\"14\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"9\" x=\"14\" y=\"12\" rx=\"1\"/><rect width=\"7\" height=\"5\" x=\"3\" y=\"16\" rx=\"1\"/>", "webhook": "<path d=\"M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2\"/><path d=\"m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06\"/><path d=\"m12 6 3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8\"/>", "palette": "<circle cx=\"13.5\" cy=\"6.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"17.5\" cy=\"10.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"8.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"6.5\" cy=\"12.5\" r=\".5\" fill=\"currentColor\"/><path d=\"M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z\"/>", "sliders-horizontal": "<line x1=\"21\" x2=\"14\" y1=\"4\" y2=\"4\"/><line x1=\"10\" x2=\"3\" y1=\"4\" y2=\"4\"/><line x1=\"21\" x2=\"12\" y1=\"12\" y2=\"12\"/><line x1=\"8\" x2=\"3\" y1=\"12\" y2=\"12\"/><line x1=\"21\" x2=\"16\" y1=\"20\" y2=\"20\"/><line x1=\"12\" x2=\"3\" y1=\"20\" y2=\"20\"/><line x1=\"14\" x2=\"14\" y1=\"2\" y2=\"6\"/><line x1=\"8\" x2=\"8\" y1=\"10\" y2=\"14\"/><line x1=\"16\" x2=\"16\" y1=\"18\" y2=\"22\"/>", "info": "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 16v-4\"/><path d=\"M12 8h.01\"/>", "arrow-up": "<path d=\"m5 12 7-7 7 7\"/><path d=\"M12 19V5\"/>", "square": "<rect width=\"14\" height=\"14\" x=\"5\" y=\"5\" rx=\"2\" fill=\"currentColor\"/>", "x": "<path d=\"M18 6 6 18\"/><path d=\"m6 6 12 12\"/>", "plus": "<path d=\"M5 12h14\"/><path d=\"M12 5v14\"/>", "users-round": "<path d=\"M18 21a8 8 0 0 0-16 0\"/><circle cx=\"10\" cy=\"8\" r=\"5\"/><path d=\"M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3\"/>", "user-plus": "<path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"/><circle cx=\"9\" cy=\"7\" r=\"4\"/><line x1=\"19\" x2=\"19\" y1=\"8\" y2=\"14\"/><line x1=\"22\" x2=\"16\" y1=\"11\" y2=\"11\"/>", "user": "<path d=\"M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2\"/><circle cx=\"12\" cy=\"7\" r=\"4\"/>"};
  function lucide(name, cls) {
    return '<svg class="lucide' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
      + 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (LUCIDE[name] || '') + '</svg>';
  }

  const RESEARCHY = /search|read|research|look|web|check/i;
  function setTypingGlobe(label) {
    const b = document.querySelector('#messages .msg.typing .bubble');
    if (b) b.classList.toggle('researching', RESEARCHY.test(label || ''));
  }

  function render() {
    renderMessages();
    renderFocusBar();
    renderStatus();
    renderConversations();
    const stop = document.getElementById("btn-stop");
    if (stop) stop.hidden = state.pending.size === 0;

    const comp = document.getElementById("composer");
    if (comp) comp.classList.toggle("answering", state.pending.size > 0);
  }
  const renderAll = render;

  function fmtTime(ts) {
    const d = new Date(ts * 1000);
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  function mdInline(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
      .replace(/(https?:\/\/[^\s<)]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
  }
  function renderMarkdown(el, text) {
    const out = [];
    const blocks = (text || "").split(/```/);
    blocks.forEach((blk, i) => {
      if (i % 2 === 1) {
        const lm = blk.match(/^([a-z0-9+#-]*)\n/i);
        const code = blk.replace(/^[a-z0-9+#-]*\n/i, "");
        out.push('<pre data-lang="' + ((lm && lm[1]) || "").toLowerCase() + '"><code>' +
                 code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</code></pre>");
        return;
      }
      let list = null;
      for (const line of blk.split("\n")) {
        const m = line.match(/^\s*(?:[-*\u2022]|\d+[.)])\s+(.*)$/);
        if (m) {
          const tag = /^\s*\d/.test(line) ? "ol" : "ul";
          if (list !== tag) { if (list) out.push(`</${list}>`); out.push(`<${tag}>`); list = tag; }
          out.push("<li>" + mdInline(m[1]) + "</li>");
          continue;
        }
        if (list) { out.push(`</${list}>`); list = null; }

        const hm = line.match(/^\s*(#{1,4})\s+(.+?)\s*#*\s*$/);
        if (hm) { const lv = hm[1].length <= 2 ? 3 : 4; out.push(`<h${lv} class="md-h">` + mdInline(hm[2]) + `</h${lv}>`); continue; }
        const qm = line.match(/^\s*>\s?(.*)$/);
        if (qm) { out.push('<blockquote class="md-q">' + mdInline(qm[1]) + "</blockquote>"); continue; }
        out.push(line.trim() ? "<p>" + mdInline(line) + "</p>" : "");
      }
      if (list) out.push(`</${list}>`);
    });
    el.innerHTML = out.join("");
    el.querySelectorAll("pre").forEach((pre) => codeBar(el, pre));
  }

  const RUN_KIND = { html: "web", htm: "web", xml: "", svg: "web", css: "css", js: "js", javascript: "js",
                     python: "python", py: "python", python3: "python" };
  function codeKind(pre) {
    const lang = pre.dataset.lang || "";
    if (lang in RUN_KIND) return RUN_KIND[lang];
    const code = pre.textContent;
    if (/^\s*(?:<!doctype html|<html|<body|<div|<svg|<canvas|<h1)/i.test(code)) return "web";
    if (/^\s*(?:def |import |from \w+ import |print\()/m.test(code) && !/[;{}]\s*$/m.test(code)) return "python";
    return "";
  }
  function codeBar(bubble, pre) {
    const kind = codeKind(pre);
    const bar = document.createElement("div");
    bar.className = "code-bar";
    const label = document.createElement("span");
    label.className = "code-lang";
    label.textContent = pre.dataset.lang || (kind === "web" ? "html" : kind) || "code";
    bar.appendChild(label);
    const copy = document.createElement("button");
    copy.type = "button"; copy.className = "code-btn"; copy.textContent = "Copy";
    copy.addEventListener("click", () => {
      const done = () => { copy.textContent = "Copied"; setTimeout(() => { copy.textContent = "Copy"; }, 1500); };
      if (navigator.clipboard) navigator.clipboard.writeText(pre.textContent).then(done, () => {});
    });
    bar.appendChild(copy);
    if (kind && kind !== "css") {
      const run = document.createElement("button");
      run.type = "button"; run.className = "code-btn code-run"; run.textContent = "▶ Run";
      run.addEventListener("click", () => runCode(bubble, pre, kind, run));
      bar.appendChild(run);
    }
    pre.parentNode.insertBefore(bar, pre);
  }
  function runCode(bubble, pre, kind, btn) {
    let code = pre.textContent;
    if (kind === "web") {

      const css = [], js = [];
      bubble.querySelectorAll("pre").forEach((p) => {
        if (p === pre) return;
        const k = codeKind(p);
        if (k === "css") css.push(p.textContent);
        else if (k === "js") js.push(p.textContent);
      });
      if (!/<html|<body|<head/i.test(code)) code = "<!DOCTYPE html><html><head><meta charset=\"utf-8\"></head><body>" + code + "</body></html>";
      if (css.length) code = code.replace(/<\/head>/i, "<style>" + css.join("\n") + "</style></head>");
      if (js.length) code = code.replace(/<\/body>(?![\s\S]*<\/body>)/i, "<script>" + js.join("\n") + "<\/script></body>");
    }
    let box = pre.nextElementSibling;
    if (box && box.classList.contains("code-output")) box.remove();
    box = document.createElement("div");
    box.className = "code-output";
    const head = document.createElement("div");
    head.className = "code-output-head";
    head.textContent = kind === "web" ? "Preview" : "Output";
    const close = document.createElement("button");
    close.type = "button"; close.className = "code-btn"; close.textContent = "Close";
    close.addEventListener("click", () => box.remove());
    head.appendChild(close);
    const frame = document.createElement("iframe");
    frame.className = "code-frame";
    frame.setAttribute("sandbox", "allow-scripts allow-modals allow-forms");
    frame.setAttribute("title", "Code output");
    frame.style.height = kind === "web" ? "340px" : "60px";
    frame.src = "run.html";
    box.appendChild(head); box.appendChild(frame);
    pre.parentNode.insertBefore(box, pre.nextSibling);
    const onMsg = (e) => {
      if (e.source !== frame.contentWindow) return;
      const d = e.data || {};
      if (d.allura_run === "ready") frame.contentWindow.postMessage({ allura_run: "code", kind, code }, "*");
      else if (d.allura_run === "height" && kind !== "web") frame.style.height = Math.min(Math.max(d.h, 40), 420) + "px";
    };
    window.addEventListener("message", onMsg);
    const gone = new MutationObserver(() => { if (!box.isConnected) { window.removeEventListener("message", onMsg); gone.disconnect(); } });
    gone.observe(bubble, { childList: true, subtree: true });
    if (btn) btn.textContent = "▶ Run again";
  }

  function linkify(el, text) {
    const parts = text.split(/(https?:\/\/[^\s)]+)/g);
    for (const part of parts) {
      if (/^https?:\/\//.test(part)) {
        const a = document.createElement("a");
        a.href = part; a.textContent = part; a.target = "_blank"; a.rel = "noopener noreferrer";
        el.appendChild(a);
      } else if (part) {
        el.appendChild(document.createTextNode(part));
      }
    }
  }

  function renderLive(el, text) {
    if (window.AlluraBlocks) text = AlluraBlocks.hideMarkers(text);
    const i = (text || "").indexOf("\u2063");
    const done = i >= 0 ? text.slice(0, i) : text;
    const typing = i >= 0 ? text.slice(i + 1) : "";
    linkify(el, done);
    if (typing) {
      const span = document.createElement("span");
      span.className = "typing-now";
      span.textContent = (done ? " " : "") + typing;
      el.appendChild(span);
    }
  }

  let planCache = null;
  function livePlan() {
    if (!planCache || Date.now() - planCache.at > 15000) {
      planCache = { at: Date.now(), p: api("/api/pages/planning").then((d) => {
        if (!d || !d.ok) return null;
        const m = new Map();
        for (const k of ["goals", "tasks", "reminders"]) for (const i of d[k] || []) m.set(i.id, !!i.done);
        for (const l of d.lists || []) for (const i of l.items || []) m.set(i.id, !!i.done);
        for (const p of d.projects || []) for (const i of p.steps || []) m.set(i.id, !!i.done);
        return m;
      }).catch(() => null) };
    }
    return planCache.p;
  }

  function bubble(kind, text, opts = {}) {
    const wrap = document.createElement("div");
    wrap.className = "msg " + kind + (opts.streaming ? " streaming" : "");
    if (opts.key) wrap.dataset.key = opts.key;

    if (opts.key && window.AlluraGlow && !AlluraGlow.isNew(opts.key)) wrap.classList.add("settled");
    if (opts.replyTo != null) wrap.dataset.replyTo = String(opts.replyTo);
    if (kind === "allura" || kind === "typing" || kind === "error") {
      const who = document.createElement("div");
      who.className = "who";
      const mk = document.createElement("img"); mk.src = "allura_logo_flat.svg"; mk.alt = ""; mk.className = "who-mark";
      who.append(mk, document.createTextNode("Allura"));
      wrap.appendChild(who);
    }
    const b = document.createElement("div");
    b.className = "bubble";
    if (opts.streamId != null) wrap.dataset.stream = String(opts.streamId);
    if (kind === "typing") {

      b.innerHTML = window.AlluraGlow ? AlluraGlow.pill(text) :
        lucide("globe", "globe") + '<span class="dots"><i></i><i></i><i></i></span><span class="typing-label"></span>';
      b.classList.add("pill");
      b.querySelector(".typing-label").textContent = (text || "Thinking") + "…";
    } else if (opts.streaming) {
      renderLive(b, text);
    } else if (kind === "allura") {

      const body = opts.sources && opts.sources.length ? (text || "").split(/\n\s*\nSources:\n/)[0] : text;

      if (opts.blocks && opts.blocks.length && window.AlluraBlocks &&
          AlluraBlocks.fill(b, body, opts.blocks, { markdown: renderMarkdown, card: windowCard, send: (t) => send(t),
                                                   fresh: !wrap.classList.contains("settled"),
                                                   act: pageAction, plan: livePlan, planChanged: () => { planCache = null; } })) {
        if (opts.size && opts.size !== "compact" && opts.size !== "standard") wrap.classList.add("wide");
      } else renderMarkdown(b, body);
      if (opts.size) wrap.classList.add("size-" + opts.size);
      wrap._copyText = body;
    } else {
      linkify(b, text);
    }
    if (opts.fileName) {
      const chip = document.createElement("div");
      chip.className = "sent-file"; chip.textContent = "📄 " + opts.fileName;
      wrap.appendChild(chip);
    }

    if (opts.photo) {
      const pic = document.createElement("img");
      pic.className = "sent-photo"; pic.alt = "Photo you sent"; pic.src = opts.photo;
      pic.addEventListener("click", () => window.open(opts.photo, "_blank", "noopener"));
      wrap.appendChild(pic);
    }

    if (opts.card) {
      opts.card.classList.add("in-bubble");
      if (kind === "allura" && !(text || "").trim()) b.classList.add("card-only");
      b.appendChild(opts.card);
      b.classList.add("has-card");
      wrap.classList.add("wide");
    }
    wrap.appendChild(b);
    if (opts.sources && opts.sources.length) {
      const s = document.createElement("div");
      s.className = "sources";
      for (const src of opts.sources.slice(0, 5)) {
        if (!src.url || !/^https?:\/\//.test(src.url)) continue;
        const a = document.createElement("a");
        a.href = src.url; a.target = "_blank"; a.rel = "noopener noreferrer";
        a.textContent = src.source || src.domain || new URL(src.url).hostname.replace(/^www\./, "");
        a.title = src.title || "";
        s.appendChild(a);
      }
      if (s.childNodes.length) wrap.appendChild(s);
    }

    const rx = opts.reactions || {};
    const shown = kind === "user" ? rx.allura : (rx.user || rx.thumb);
    if (shown) {
      const badge = document.createElement("span");
      badge.className = "react-badge"; badge.textContent = shown;
      b.appendChild(badge);
      b.classList.add("has-react");
    }
    if (opts.meta) wrap.appendChild(opts.meta);
    return wrap;
  }

  function mapsLink(p) {
    const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent);
    const q = encodeURIComponent(p.name + (p.address ? ", " + p.address : ""));
    if (apple) return "https://maps.apple.com/?q=" + q + (p.lat != null ? "&ll=" + p.lat + "," + p.lon : "");
    return "https://www.google.com/maps/search/?api=1&query=" + (p.lat != null ? p.lat + "," + p.lon : q);
  }

  function placesCard(win) {
    const card = document.createElement("div");
    card.className = "win-card places-card";
    if (win.embed) {
      const f = document.createElement("iframe");
      f.src = win.embed; f.loading = "lazy"; f.title = win.title || "Map";
      f.setAttribute("referrerpolicy", "no-referrer");
      f.setAttribute("sandbox", "allow-scripts allow-same-origin");
      f.className = "places-map";
      card.appendChild(f);
    }
    for (const p of win.items || []) {
      const a = document.createElement("a");
      a.className = "place"; a.href = mapsLink(p); a.target = "_blank"; a.rel = "noopener noreferrer";
      const top = document.createElement("div"); top.className = "place-top";
      const name = document.createElement("span"); name.className = "place-name"; name.textContent = p.name;
      const dist = document.createElement("span"); dist.className = "place-dist"; dist.textContent = p.distance || "";
      top.append(name, dist);
      a.appendChild(top);
      const bits = [p.kind, p.address].filter(Boolean).join(" · ");
      if (bits) { const d = document.createElement("div"); d.className = "place-sub"; d.textContent = bits; a.appendChild(d); }
      if (p.hours) { const h = document.createElement("div"); h.className = "place-sub"; h.textContent = "Hours: " + p.hours; a.appendChild(h); }
      card.appendChild(a);

      {
        const acts = document.createElement("div"); acts.className = "place-acts";

        if (/restaurant|fast.food|cafe|food|pizza|burger|mexican|chicken|sandwich|coffee|ice.cream|bakery|sushi|taco|wings|bbq|steak|seafood|asian|italian|thai|chinese|indian|diner|breakfast/i.test(p.kind || "")) {
          const o = document.createElement("button"); o.type = "button"; o.className = "btn btn-small btn-primary"; o.textContent = "Order";
          o.addEventListener("click", () => send("I want to order " + p.name));
          acts.appendChild(o);
        }
        if (/^https?:\/\//i.test(p.website || "")) {
          const w = document.createElement("a"); w.className = "btn btn-small"; w.textContent = "Website";
          w.href = p.website; w.target = "_blank"; w.rel = "noopener noreferrer"; acts.appendChild(w);
        }
        if (p.phone) {
          const c = document.createElement("a"); c.className = "btn btn-small"; c.textContent = "Call";
          c.href = "tel:" + String(p.phone).replace(/[^\d+]/g, ""); acts.appendChild(c);
        }
        if (acts.children.length) card.appendChild(acts);
      }
    }
    return card;
  }

  const orders = new Map();
  function menuCard(win) {
    const card = document.createElement("div");
    card.className = "win-card menu-card";
    const bar = document.createElement("div"); bar.className = "win-bar";
    const title = document.createElement("span"); title.textContent = "🍽 " + (win.title || "Menu");
    bar.appendChild(title); card.appendChild(bar);

    const key = win.builder ? "store:" + win.place : (win.url || win.title) + (win.preset_id ? "#" + win.preset_id : "");
    if (!orders.has(key)) {
      const m = new Map(win.builder ? keptOrder(key) : []);
      for (const p of win.preset || []) m.set(p.name, { price: p.price, qty: p.qty || 1 });
      orders.set(key, m);
    }
    const order = orders.get(key);
    const addins = win.addins || [];
    const summary = document.createElement("div"); summary.className = "order-box";
    const drawOrder = () => {
      summary.textContent = "";
      if (win.builder) keepOrder(key, order);
      if (!order.size) { summary.appendChild(Object.assign(document.createElement("div"), { className: "place-sub", textContent: "Tap items to add them to your order." })); }
      let total = 0;
      for (const [name, it] of order) {
        const row = document.createElement("div"); row.className = "order-row";
        const n = document.createElement("span"); n.textContent = it.qty + " × " + (it.dish || name);
        if (it.picks) n.appendChild(Object.assign(document.createElement("div"), { className: "place-sub", textContent: it.picks.join(", ") }));
        const minus = document.createElement("button"); minus.type = "button"; minus.className = "linkish"; minus.textContent = "−";
        minus.addEventListener("click", () => { it.qty -= 1; if (it.qty <= 0) order.delete(name); drawOrder(); });
        row.append(n, minus); summary.appendChild(row);
        total += (parseFloat(String(it.price).replace(/[^\d.]/g, "")) || 0) * it.qty;
      }
      if (order.size && addins.length) {
        const a = document.createElement("div"); a.className = "order-total"; a.textContent = "With: " + addins.join(", ");
        summary.appendChild(a);
      }
      if (order.size) {
        const t = document.createElement("div"); t.className = "order-total"; t.textContent = "About $" + total.toFixed(2) + " before tax";
        summary.appendChild(t);
      }
      const acts = document.createElement("div"); acts.className = "place-acts";
      if (order.size) {
        const copy = document.createElement("button"); copy.type = "button"; copy.className = "btn btn-small"; copy.textContent = "Copy order";
        copy.addEventListener("click", async () => {
          const lines = [...order].map(([n, it]) => it.qty + " x " + n).join("\n") + (addins.length ? "\nWith: " + addins.join(", ") : "");
          try { await navigator.clipboard.writeText(lines); toast("Order copied"); } catch (e) { toast(lines); }
        });
        acts.appendChild(copy);
      }
      if (win.url) {
        const go = document.createElement("a"); go.className = "btn btn-small btn-primary"; go.textContent = "Order on their site";
        const dish = [...order.values()].find((it) => it.url);
        go.href = (dish && dish.url) || win.url; go.target = "_blank"; go.rel = "noopener noreferrer"; acts.appendChild(go);
      }
      summary.appendChild(acts);
    };
    if (win.builder) buildDish(card, win, (entry, it) => {
      const cur = order.get(entry) || Object.assign({ qty: 0 }, it);
      cur.qty += 1; order.set(entry, cur); drawOrder(); toast("Added to your order");
    });
    for (const s of win.sections || []) {
      const det = document.createElement("details"); det.className = "menu-sec";
      const sum = document.createElement("summary"); sum.textContent = s.section + " (" + s.items.length + ")";
      det.appendChild(sum);
      for (const it of s.items) {
        const b = document.createElement("button"); b.type = "button"; b.className = "menu-item";
        const n = document.createElement("span"); n.textContent = it.name;
        const p = document.createElement("span"); p.className = "place-dist"; p.textContent = it.price || "";
        b.append(n, p);
        b.addEventListener("click", () => {
          const cur = order.get(it.name) || { price: it.price, qty: 0 };
          cur.qty += 1; order.set(it.name, cur); drawOrder();
        });
        det.appendChild(b);
      }
      card.appendChild(det);
    }
    drawOrder();
    card.appendChild(summary);
    return card;
  }

  function keptOrder(key) {
    try { return (JSON.parse(localStorage.getItem("allura.orders") || "{}")[key]) || []; } catch (e) { return []; }
  }
  function keepOrder(key, order) {
    try {
      const all = JSON.parse(localStorage.getItem("allura.orders") || "{}");
      if (order.size) all[key] = [...order]; else delete all[key];
      localStorage.setItem("allura.orders", JSON.stringify(all));
    } catch (e) {   }
  }

  function buildDish(card, win, add) {
    const b = win.builder, said = win.dish || {};
    let dish = b.dishes.find((d) => d.name === said.dish) || b.dishes[0];
    const picks = new Map(b.groups.map((g) => [g.name, new Set((said.picks || {})[g.name] || [])]));
    const cost = (it) => parseFloat(String(it.price || "").replace(/^\$/, "")) || 0;
    const price = () => b.groups.reduce((sum, g, i) => {
      const each = g.items.filter((it) => picks.get(g.name).has(it.name)).map(cost);
      return sum + (i === 0 ? Math.max(0, ...each) : each.reduce((x, y) => x + y, 0));
    }, 0);
    const box = document.createElement("div"); box.className = "dish-box";
    const chips = (row, items, on, tap) => {
      for (const it of items) {
        const c = document.createElement("button"); c.type = "button"; c.className = "chip dish-chip";
        c.textContent = it.name + (it.price ? " " + it.price : "");
        if (it.note || it.cal) c.title = [it.note, it.cal].filter(Boolean).join(", ");
        c.setAttribute("aria-pressed", on(it) ? "true" : "false");
        c.addEventListener("click", () => { tap(it); draw(); });
        row.appendChild(c);
      }
    };
    const draw = () => {
      box.textContent = "";
      const part = (name, hint) => {
        box.appendChild(Object.assign(document.createElement("div"), { className: "dish-part", textContent: name + (hint ? " · " + hint : "") }));
        const row = document.createElement("div"); row.className = "dish-row"; box.appendChild(row); return row;
      };
      chips(part("Build your own"), b.dishes, (d) => d === dish, (d) => { dish = d; });
      for (const g of b.groups) {
        const set = picks.get(g.name);
        chips(part(g.name, g.most === 1 ? "pick one" : g.most ? "up to " + g.most : ""), g.items, (it) => set.has(it.name), (it) => {
          if (set.delete(it.name)) return;
          if (g.most && set.size >= g.most) set.delete([...set][0]);
          set.add(it.name);
        });
      }
      const go = document.createElement("button"); go.type = "button"; go.className = "btn btn-small dish-add";
      const ready = picks.get(b.groups[0].name).size > 0;
      go.disabled = !ready;
      go.textContent = ready ? "Add to order · $" + price().toFixed(2) : "Pick a " + b.groups[0].name.toLowerCase() + " first";
      go.addEventListener("click", () => {
        const names = b.groups.flatMap((g) => g.items.filter((it) => picks.get(g.name).has(it.name)).map((it) => it.name));
        add(dish.name + ": " + names.join(", "), { price: price().toFixed(2), dish: dish.name, picks: names, url: dish.url });
        for (const s of picks.values()) s.clear();
        draw();
      });
      box.appendChild(go);
    };
    draw(); card.appendChild(box);
  }

  function listCard(win) {
    const card = document.createElement("div");
    card.className = "win-card places-card" + (win.kind === "videos" ? " videos-card" : "");
    const bar = document.createElement("div"); bar.className = "win-bar";
    const title = document.createElement("span");
    title.textContent = (win.kind === "links" ? "📅 " : win.kind === "videos" ? "▶ " : "🛒 ") + (win.title || "");
    bar.appendChild(title); card.appendChild(bar);
    for (const it of win.items || []) {
      const a = document.createElement("a");
      a.className = "place"; a.href = it.url; a.target = "_blank"; a.rel = "noopener noreferrer";
      if (/^\/api\/image\/[0-9a-f]{20}\.(jpg|png|webp|gif)$/.test(it.img || "")) {
        const pic = document.createElement("img"); pic.className = "item-pic"; pic.src = it.img; pic.alt = ""; pic.loading = "lazy";
        a.appendChild(pic);
      }
      const top = document.createElement("div"); top.className = "place-top";
      const name = document.createElement("span"); name.className = "place-name"; name.textContent = it.name || it.label;
      const right = document.createElement("span"); right.className = "place-dist"; right.textContent = it.price || "";
      top.append(name, right); a.appendChild(top);
      const sub = [it.where, it.note, it.rating].filter(Boolean).join(" · ");
      if (sub) { const d = document.createElement("div"); d.className = "place-sub"; d.textContent = sub; a.appendChild(d); }
      if (it.buy) {

        const cb = document.createElement("button"); cb.type = "button"; cb.className = "btn btn-small btn-primary save-later";
        cb.textContent = "Add to cart";
        cb.addEventListener("click", async (e) => {
          e.preventDefault(); e.stopPropagation(); cb.disabled = true; cb.textContent = "Filling the cart…";
          const r = await pageAction({ action: "open_cart", shop: it.buy.shop, id: it.buy.id, where: it.where || "" });
          cb.disabled = false; cb.textContent = "Add to cart";
          if (r && r.ok) { card.after(checkoutCard(r)); } else toast((r && r.error) || "Couldn't fill that cart. Nothing was ordered.", 7000);
        });
        a.appendChild(cb);
      } else if (win.can_order && /^https?:\/\//.test(it.url || "")) {

        const ob = document.createElement("button"); ob.type = "button"; ob.className = "btn btn-small btn-primary save-later";
        const theirs = /^https?:\/\/(?:[\w-]+\.)*(?:amazon\.[a-z.]{2,6}|chipotle\.com)(?:[\/?#]|$)/i.test(it.url), label = theirs ? "Open on the computer" : "Order this";
        ob.textContent = label;
        ob.addEventListener("click", async (e) => {
          e.preventDefault(); e.stopPropagation(); ob.disabled = true; ob.textContent = theirs ? "Opening it…" : "Getting it ready…";
          const r = await pageAction({ action: "shop_checkout", url: it.url, where: it.where || "" });
          if (r && r.ok && r.token) { card.replaceWith(checkoutCard(Object.assign({ kind: "checkout", items: [{ name: it.name, price: it.price }] }, r))); }
          else { ob.disabled = false; ob.textContent = label; toast((r && r.error) || "Couldn't get to checkout. Nothing was ordered.", 7000); }
        });
        a.appendChild(ob);
      }
      if (win.can_save) {

        const sv = document.createElement("button"); sv.type = "button"; sv.className = "btn btn-small btn-ghost save-later";
        sv.textContent = "Save for later";
        sv.addEventListener("click", async (e) => {
          e.preventDefault(); e.stopPropagation(); sv.disabled = true;
          const r = await pageAction({ action: "save_item", name: it.name || "", url: it.url || "", price: it.price || "", where: it.where || "" });
          if (r && r.ok !== false) { sv.textContent = "Saved ✓"; toast("Saved for later"); } else { sv.disabled = false; if (r && r.error) toast(r.error); }
        });
        a.appendChild(sv);
      }
      card.appendChild(a);
    }
    return card;
  }

  function checkoutCard(win) {
    const card = document.createElement("div");
    card.className = "win-card places-card checkout-card";
    const bar = document.createElement("div"); bar.className = "win-bar";
    const title = document.createElement("span"); title.textContent = "🧾 " + (win.title || ((win.site || "Store") + " order"));
    bar.appendChild(title); card.appendChild(bar);
    const body = document.createElement("div"); body.className = "order-box";
    for (const it of win.items || []) {
      const row = document.createElement("div"); row.className = "place-top checkout-row";
      const n = document.createElement("span"); n.className = "place-name"; n.textContent = (it.qty && String(it.qty) !== "1" ? it.qty + " × " : "") + (it.name || "");
      const p = document.createElement("span"); p.className = "place-dist"; p.textContent = it.price || "";
      row.append(n, p); body.appendChild(row);
    }
    for (const [label, v] of [["Ship to", win.ship_to], ["Paying with", win.pay_with], ["Arrives", win.arrives]]) {
      if (!v) continue;
      const d = document.createElement("div"); d.className = "place-sub"; d.textContent = label + ": " + v; body.appendChild(d);
    }
    const tot = document.createElement("div"); tot.className = "checkout-total";
    tot.textContent = win.total ? "Total " + win.total : "Total: check it on the store's page";
    body.appendChild(tot);
    const btns = document.createElement("div"); btns.className = "place-actions";
    const place = document.createElement("button"); place.type = "button"; place.className = "btn btn-primary btn-small"; place.textContent = "Place order";
    const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "btn btn-ghost btn-small"; cancel.textContent = "Cancel";
    const note = document.createElement("div"); note.className = "place-sub";
    note.textContent = "Nothing is charged until you tap Place order.";
    place.addEventListener("click", async () => {
      if (!win.token) return;
      place.disabled = cancel.disabled = true; place.textContent = "Placing…";
      const r = await pageAction({ action: "place_order", token: win.token });
      if (r && r.ok) {
        note.textContent = "Ordered ✓" + (r.order_number ? " · order " + r.order_number : "") + (r.total ? " · " + r.total : "");
        place.remove(); cancel.remove(); win.token = "";
      } else {
        note.textContent = (r && r.error) || "It didn't go through. Nothing was ordered.";
        place.textContent = "Place order"; cancel.disabled = false;
        if (!(r && r.uncertain)) win.token = "";
        place.disabled = !win.token;
      }
    });
    cancel.addEventListener("click", async () => {
      if (win.token) await pageAction({ action: "cancel_order", token: win.token });
      win.token = ""; note.textContent = "Canceled. Nothing was ordered."; place.remove(); cancel.remove();
    });
    if (win.finish) {
      for (const n of win.notes || []) body.appendChild(Object.assign(document.createElement("div"), { className: "place-sub", textContent: n }));
      if (/^https:\/\//.test(win.finish)) {
        const go = document.createElement("a"); go.className = "btn btn-primary btn-small"; go.textContent = "Finish on their page";
        go.href = win.finish; go.target = "_blank"; go.rel = "noopener noreferrer"; btns.append(go);
      }
      note.textContent = "Nothing is ordered yet. Shipping and tax show up there, and you pay there.";
      const rules = document.createElement("div"); rules.className = "place-sub";
      for (const k of win.links || []) {
        if (!/^https:\/\//.test(k.url || "")) continue;
        const a = document.createElement("a"); a.href = k.url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = k.title;
        if (rules.childNodes.length) rules.append(" · "); rules.append(a);
      }
      body.append(btns, note, rules); card.appendChild(body); return card;
    }
    if (win.token) btns.append(place, cancel);
    else note.textContent = "This summary has expired or was used. Ask Allura again for a fresh total.";
    body.append(btns, note); card.appendChild(body);
    return card;
  }

  function imageCard(win) {
    const card = document.createElement("div");
    card.className = "win-card image-card";
    const bar = document.createElement("div"); bar.className = "win-bar";
    const title = document.createElement("span"); title.textContent = "🖼 " + (win.title || "");
    bar.appendChild(title); card.appendChild(bar);
    if (/^\/api\/image\/[0-9a-f]{20}\.(jpg|png|webp|gif)$/.test(win.src || "")) {
      const img = document.createElement("img"); img.src = win.src; img.alt = win.title || "Picture"; img.loading = "lazy";
      img.className = "found-image";
      card.appendChild(img);
    }
    const credit = document.createElement("div"); credit.className = "place-sub image-credit";
    if (/^https:\/\//.test(win.url || "")) {
      const a = document.createElement("a"); a.href = win.url; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.textContent = "From " + (win.credit || "the web"); credit.appendChild(a);
    } else credit.textContent = "From " + (win.credit || "the web");
    card.appendChild(credit);
    return card;
  }

  function choicesCard(win) {
    const card = document.createElement("div");
    card.className = "win-card choices-card";
    const bar = document.createElement("div"); bar.className = "win-bar";
    const title = document.createElement("span"); title.textContent = "❓ " + (win.title || "Which one?");
    bar.appendChild(title); card.appendChild(bar);
    const grid = document.createElement("div"); grid.className = "choice-grid";
    for (const it of win.items || []) {
      const b = document.createElement("button"); b.type = "button"; b.className = "choice";
      if (/^\/api\/image\/[0-9a-f]{20}\.(jpg|png|webp|gif)$/.test(it.img || "")) {
        const pic = document.createElement("img"); pic.src = it.img; pic.alt = ""; b.appendChild(pic);
      } else {
        const ph = document.createElement("div"); ph.className = "choice-ph"; ph.textContent = "🖼"; b.appendChild(ph);
      }
      const l = document.createElement("div"); l.className = "choice-label"; l.textContent = it.label || ""; b.appendChild(l);
      if (it.sub) { const s = document.createElement("div"); s.className = "choice-sub"; s.textContent = it.sub; b.appendChild(s); }
      b.addEventListener("click", () => {
        for (const x of grid.children) x.disabled = true;
        b.classList.add("picked");
        if (it.say) send(it.say);
      });
      grid.appendChild(b);
    }
    card.appendChild(grid);
    return card;
  }

  function chartCard(win) {
    const card = document.createElement("div");
    card.className = "win-card chart-card";
    const bar = document.createElement("div"); bar.className = "win-bar";
    const title = document.createElement("span"); title.textContent = "📊 " + (win.title || "Chart");
    bar.appendChild(title); card.appendChild(bar);
    const body = document.createElement("div"); body.className = "chart-body";
    const max = Math.max(100, ...(win.bars || []).map((b) => Number(b.value) || 0));
    for (const b of win.bars || []) {
      const row = document.createElement("div"); row.className = "chart-row";
      const label = document.createElement("span"); label.className = "chart-label"; label.textContent = b.label || "";
      const track = document.createElement("span"); track.className = "chart-track";
      const fill = document.createElement("span"); fill.className = "chart-fill";
      fill.style.width = Math.max(2, (Number(b.value) || 0) / max * 100) + "%";
      track.appendChild(fill);
      const val = document.createElement("span"); val.className = "chart-value";
      val.textContent = (Number(b.value) || 0) + (win.unit || "");
      row.append(label, track, val);
      if (b.source) row.title = "From " + b.source;
      body.appendChild(row);
    }
    if (win.note) { const n = document.createElement("div"); n.className = "place-sub chart-note"; n.textContent = win.note; body.appendChild(n); }
    card.appendChild(body);
    return card;
  }

  const painted = new Map();

  const paintKey = (svg) => { let n = 5381; for (let k = 0; k < svg.length; k++) n = ((n * 33) ^ svg.charCodeAt(k)) >>> 0; return svg.length + "-" + n.toString(36); };
  const paintLog = () => { try { const v = JSON.parse(localStorage.getItem("allura.paints") || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  function rememberPaint(plain, part, color) {
    const key = paintKey(plain), all = paintLog(), mine = (all.find((x) => x[0] === key) || [key, {}])[1];
    mine[part] = color;
    try { localStorage.setItem("allura.paints", JSON.stringify(all.filter((x) => x[0] !== key).concat([[key, mine]]).slice(-40))); } catch (e) {   }
  }
  function paintPart(svg, part, color) {
    const rgb = (c) => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)), light = (c) => .3 * c[0] + .59 * c[1] + .11 * c[2];
    const doc = new DOMParser().parseFromString(svg || "", "image/svg+xml");
    const g = Array.from(doc.querySelectorAll("g[id]")).find((x) => x.id === part);
    const shapes = g ? Array.from(g.querySelectorAll("[fill]")).filter((x) => /^#[0-9a-f]{6}$/i.test(x.getAttribute("fill"))) : [];
    if (!shapes.length || !/^#[0-9a-f]{6}$/i.test(color)) return "";
    const base = light(rgb(shapes[0].getAttribute("fill"))), to = rgb(color);
    for (const s of shapes) {
      const by = Math.max(-90, Math.min(90, light(rgb(s.getAttribute("fill"))) - base));
      const c = "#" + to.map((v) => Math.round(by < 0 ? v * (1 + by / 160) : v + (255 - v) * by / 200).toString(16).padStart(2, "0")).join("");
      s.setAttribute("fill", c);
      if (s.getAttribute("stroke")) s.setAttribute("stroke", c);
    }
    return new XMLSerializer().serializeToString(doc);
  }
  function drawingCard(win) {
    const plain = win.svg || "";
    if (win.parts && !painted.has(plain)) {
      const was = (paintLog().find((x) => x[0] === paintKey(plain)) || [])[1];
      let svg = plain;
      for (const part in was || {}) svg = paintPart(svg, part, was[part]) || svg;
      if (svg !== plain) painted.set(plain, svg);
    }
    if (painted.has(plain)) win = Object.assign({}, win, { svg: painted.get(plain) });
    const card = document.createElement("div");
    card.className = "win-card drawing-card";
    const img = document.createElement("img");
    img.className = "drawing";
    img.alt = win.title || "Allura's drawing";
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(win.svg || "");
    const bar = document.createElement("div");
    bar.className = "drawing-bar";
    const cap = document.createElement("span");
    cap.textContent = "🎨 " + (win.title || "My drawing");
    const save = document.createElement("button");
    save.type = "button"; save.className = "btn btn-small"; save.textContent = "Save picture";
    save.addEventListener("click", async () => {
      try {
        const c = document.createElement("canvas");
        await new Promise((ok, no) => { if (img.complete && img.naturalWidth) ok(); else { img.onload = ok; img.onerror = no; } });

        c.width = 1280; c.height = Math.round(1280 * ((img.naturalHeight || 480) / (img.naturalWidth || 640)));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const blob = await new Promise((ok) => c.toBlob(ok, "image/png"));
        const name = (win.title || "allura-drawing").replace(/[^a-z0-9]+/gi, "-").slice(0, 40) + ".png";
        const file = new File([blob], name, { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: win.title || "Allura's drawing" });
        } else {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob); a.download = name; a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        }
      } catch (e) {
        if (!(e && e.name === "AbortError")) toast("Couldn't save the picture on this phone.");
      }
    });
    bar.append(cap, save);
    card.append(img, bar);

    if (win.credit) {
      const cr = h("div", "draw-credit muted tiny");
      const safe = /^https:\/\/commons\.wikimedia\.org\//i.test(win.credit_url || "") ? win.credit_url : "";
      if (safe) { const a = h("a", "", win.credit); a.href = safe; a.target = "_blank"; a.rel = "noopener"; cr.appendChild(a); }
      else cr.textContent = win.credit;
      card.appendChild(cr);
    }
    if (win.parts && win.parts.length) {
      const row = h("div", "draw-parts");
      let picked = "";

      const paints = h("div", "draw-paints"); paints.hidden = true;
      const show = () => { img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(win.svg || ""); };
      const paint = (color) => {
        const svg = paintPart(win.svg, picked, color);
        if (!svg) return;
        win.svg = svg;
        painted.set(plain, svg);
        rememberPaint(plain, picked, color);
        show();
      };
      for (const [name, c] of [["Red", "#c62828"], ["Orange", "#f08c1e"], ["Yellow", "#f2c81d"], ["Green", "#2e8b45"], ["Blue", "#2456c9"],
                               ["Purple", "#7d3cc0"], ["Black", "#1b1b1e"], ["Silver", "#bfc1c7"], ["White", "#f4f4f2"]]) {
        const b = h("button", "draw-paint"); b.type = "button"; b.title = name; b.setAttribute("aria-label", name); b.style.background = c;
        b.addEventListener("click", () => paint(c));
        paints.appendChild(b);
      }
      const any = h("input", "draw-paint"); any.type = "color"; any.value = "#2456c9"; any.setAttribute("aria-label", "Any color");
      any.addEventListener("change", () => paint(any.value));
      paints.appendChild(any);
      const pick = (id, chip) => {
        picked = picked === id ? "" : id;
        paints.hidden = !picked;
        for (const c of row.querySelectorAll(".chip")) c.setAttribute("aria-pressed", c === chip && picked ? "true" : "false");
        if (!picked) { img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(win.svg || ""); return; }
        const doc = new DOMParser().parseFromString(win.svg || "", "image/svg+xml");
        for (const g of doc.querySelectorAll("g[id]")) if (g.id !== picked) g.setAttribute("opacity", "0.18");
        img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(doc));
      };
      for (const p of win.parts) {
        const c = h("button", "chip", p.id); c.type = "button"; c.title = p.name;
        c.addEventListener("click", () => pick(p.id, c));
        row.appendChild(c);
      }
      card.append(row, paints);
      card.classList.add("in-parts");
    }
    if (win.parts || win.credit) {
      const dl = h("button", "btn btn-small btn-ghost", "Download SVG"); dl.type = "button";
      dl.addEventListener("click", () => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([win.svg || ""], { type: "image/svg+xml" }));
        a.download = (win.title || "drawing").replace(/[^a-z0-9]+/gi, "-").slice(0, 40) + ".svg"; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      });
      bar.insertBefore(dl, save);
    }

    if (win.title !== "Your photo, drawn" && !win.parts && !win.credit) {
      const tweaks = document.createElement("div"); tweaks.className = "draw-tweaks";
      for (const [label, say] of [["➕ Bigger", "make it bigger"], ["➖ Smaller", "make it smaller"],
                                  ["🎨 New colors", "new colors"], ["🌄 New background", "new background"],
                                  ["⇄ Flip", "turn it around"]]) {
        const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-small btn-ghost";
        b.textContent = label;
        b.addEventListener("click", () => send(say));
        tweaks.appendChild(b);
      }
      card.appendChild(tweaks);
    }
    return card;
  }

  function fileCard(win) {
    const card = document.createElement("div");
    card.className = "win-card file-card";
    const icon = document.createElement("div"); icon.className = "file-icon"; icon.textContent = win.type || "FILE";
    const info = document.createElement("div"); info.className = "file-info";
    const n = document.createElement("div"); n.className = "file-name"; n.textContent = win.name || "File";
    const sz = document.createElement("div"); sz.className = "file-size muted tiny";
    sz.textContent = win.size ? (win.size > 1048576 ? (win.size / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(win.size / 1024)) + " KB") : "";
    info.append(n, sz);
    const a = document.createElement("a");
    a.className = "btn btn-small"; a.textContent = "Download"; a.href = win.url || "#"; a.setAttribute("download", win.name || "");
    card.append(icon, info, a);
    return card;
  }

  function projectCard(win) {
    const card = h("div", "win-card proj-card");
    const head = h("div", "proj-head");
    head.append(h("div", "proj-title", "📁 " + (win.title || "Project")),
                h("span", "proj-badge " + (win.tested ? "ok" : "warn"), win.tested ? "Tested ✓" : "Has a problem"));
    card.appendChild(head);
    const t = win.tests || {};
    const facts = [(win.files || []).length + " files",
                   t.ran ? (t.browser ? (t.ok ? "ran clean in a locked browser" : "crashed in the test browser")
                                      : (t.ok ? (t.count ? t.count + (t.count === 1 ? " test passed" : " tests passed") : "loads without errors") : (t.failed || "some") + (t.failed === 1 ? " test failed" : " tests failed"))) : "",
                   win.passes ? win.passes + " fix pass" + (win.passes === 1 ? "" : "es") : ""].filter(Boolean);
    card.appendChild(h("div", "proj-sub muted tiny", facts.join(" · ")));
    if (win.problem) card.appendChild(h("div", "proj-problem tiny", "Still wrong: " + win.problem));
    const view = h("pre", "proj-view hidden");
    const tree = h("div", "proj-tree");
    let open = null;
    const show = (row, text, cls) => {
      if (open === row) { view.classList.add("hidden"); row.classList.remove("on"); open = null; return; }
      if (open) open.classList.remove("on");
      open = row; row.classList.add("on");
      view.className = "proj-view" + (cls ? " " + cls : "");
      view.textContent = "";
      if (cls === "diff") {
        for (const ln of String(text || "").split("\n")) {
          const span = h("span", ln.startsWith("+") && !ln.startsWith("+++") ? "add" : ln.startsWith("-") && !ln.startsWith("---") ? "del" : ln.startsWith("@@") ? "hunk" : "", ln + "\n");
          view.appendChild(span);
        }
      } else view.textContent = text || "";
    };
    const purpose = {}; for (const f of win.plan || []) purpose[f.path] = f.purpose;
    const files = (win.files || []).slice().sort((a, b) => a.path.localeCompare(b.path));
    let lastDir = "";
    for (const f of files) {
      const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/") + 1) : "";
      if (dir && dir !== lastDir) { tree.appendChild(h("div", "proj-dir", "📂 " + dir)); lastDir = dir; }
      const row = h("button", "proj-file" + (dir ? " nested" : ""));
      row.type = "button";
      row.append(h("span", "proj-fname", f.path.slice(dir.length)), h("span", "muted tiny", f.lines + " lines"));
      if (purpose[f.path]) row.title = purpose[f.path];
      row.addEventListener("click", () => show(row, f.text, ""));
      tree.appendChild(row);
    }
    card.appendChild(tree);
    const diffs = win.diffs || [];
    if (diffs.length) {
      card.appendChild(h("div", "proj-label tiny", "What changed"));
      const box = h("div", "proj-tree");
      for (const d of diffs) {
        const row = h("button", "proj-file"); row.type = "button";
        const n = h("span", "proj-fname", d.path);
        const c = h("span", "tiny"); c.append(h("span", "add", "+" + d.added), " ", h("span", "del", "−" + d.removed));
        row.append(n, c);
        row.addEventListener("click", () => show(row, d.diff, "diff"));
        box.appendChild(row);
      }
      card.appendChild(box);
    }
    card.appendChild(view);
    if (win.zip && win.zip.url) {
      const a = h("a", "btn btn-small proj-zip", win.tested ? "Download the tested build (.zip)" : "Download the files (.zip)");
      a.href = win.zip.url; a.setAttribute("download", win.zip.name || "project.zip");
      card.appendChild(a);
    }
    return card;
  }

  const MODE_ICON = { drive: "🚗", walk: "🚶", bike: "🚲" };
  const MODE_WORD = { drive: "Drive", walk: "Walk", bike: "Bike" };
  function directionsCard(win) {
    const NS = "http://www.w3.org/2000/svg";
    const card = document.createElement("div");
    card.className = "win-card dir-card";
    const map = document.createElementNS(NS, "svg");
    map.setAttribute("viewBox", "0 0 320 170"); map.setAttribute("class", "dir-map"); map.setAttribute("aria-hidden", "true");
    card.appendChild(map);
    const info = document.createElement("div"); info.className = "dir-info";
    const to = document.createElement("div"); to.className = "dir-to"; to.textContent = win.to || win.title || "";
    const from = document.createElement("div"); from.className = "dir-from";
    from.textContent = (win.address ? win.address + " · " : "") + "from " + (win.from === "Home" ? "your saved home" : "your location");
    info.append(to, from);
    const tabs = document.createElement("div"); tabs.className = "dir-tabs"; tabs.setAttribute("role", "tablist");
    const acts = document.createElement("div"); acts.className = "dir-acts";
    const go = document.createElement("a"); go.className = "btn dir-go"; go.target = "_blank"; go.rel = "noopener noreferrer";
    const goog = document.createElement("a"); goog.className = "btn btn-ghost dir-alt"; goog.textContent = "Google Maps";
    goog.target = "_blank"; goog.rel = "noopener noreferrer";
    acts.append(go, goog);
    const modes = (win.modes || []).filter((m) => m && MODE_WORD[m.mode]);
    function draw(m) {
      while (map.firstChild) map.removeChild(map.firstChild);
      for (let i = 1; i < 6; i++) {
        const h = document.createElementNS(NS, "line");
        h.setAttribute("x1", 0); h.setAttribute("x2", 320); h.setAttribute("y1", i * 30); h.setAttribute("y2", i * 30 + (i % 2 ? 6 : -4));
        h.setAttribute("class", "dir-street"); map.appendChild(h);
        const v = document.createElementNS(NS, "line");
        v.setAttribute("y1", 0); v.setAttribute("y2", 170); v.setAttribute("x1", i * 55); v.setAttribute("x2", i * 55 + (i % 2 ? -8 : 5));
        v.setAttribute("class", "dir-street"); map.appendChild(v);
      }
      const pts = (m.line || []).filter((p) => Array.isArray(p) && p.length === 2 && isFinite(p[0]) && isFinite(p[1]));
      if (pts.length < 2) return;
      const d = pts.map((p, i) => (i ? "L" : "M") + p[0] + " " + p[1]).join(" ");
      for (const cls of ["dir-casing", "dir-route dir-" + m.mode]) {
        const path = document.createElementNS(NS, "path"); path.setAttribute("d", d); path.setAttribute("class", cls);
        map.appendChild(path);
      }
      const dot = (p, cls, r) => { const c = document.createElementNS(NS, "circle"); c.setAttribute("cx", p[0]); c.setAttribute("cy", p[1]);
        c.setAttribute("r", r); c.setAttribute("class", cls); map.appendChild(c); };
      dot(pts[0], "dir-start", 6);
      dot(pts[pts.length - 1], "dir-end", 7);
      dot(pts[pts.length - 1], "dir-end-core", 2.5);
    }
    function pick(i) {
      const m = modes[i];
      tabs.querySelectorAll(".dir-tab").forEach((t, j) => { t.classList.toggle("on", j === i); t.setAttribute("aria-selected", j === i ? "true" : "false"); });
      draw(m);
      go.textContent = "Go · " + m.time; go.href = /^https:\/\//.test(m.apple || "") ? m.apple : (win.url || "#");
      goog.href = /^https:\/\//.test(m.google || "") ? m.google : (win.url || "#");
    }
    modes.forEach((m, i) => {
      const t = document.createElement("button"); t.type = "button"; t.className = "dir-tab"; t.setAttribute("role", "tab");
      const ic = document.createElement("span"); ic.className = "dir-ic"; ic.textContent = MODE_ICON[m.mode];
      const tm = document.createElement("span"); tm.className = "dir-time"; tm.textContent = m.time;
      const ds = document.createElement("span"); ds.className = "dir-dist"; ds.textContent = MODE_WORD[m.mode] + " · " + m.dist;
      t.append(ic, tm, ds);
      t.addEventListener("click", () => pick(i));
      tabs.appendChild(t);
    });
    card.append(info, tabs, acts);
    if (modes.length) pick(0);
    return card;
  }

  function decisionCard(win) {
    const card = document.createElement("div");
    card.className = "win-card decide-card";
    const bar = document.createElement("div"); bar.className = "win-bar";
    const title = document.createElement("span"); title.textContent = "⚖️ " + (win.title || "Thinking it through");
    bar.appendChild(title); card.appendChild(bar);
    const opts = (win.options || []).filter((o) => typeof o === "string" && o);
    if (opts.length) {
      const row = document.createElement("div"); row.className = "decide-opts";
      opts.forEach((o, i) => {
        if (i) { const vs = document.createElement("span"); vs.className = "decide-vs"; vs.textContent = "or"; row.appendChild(vs); }
        const c = document.createElement("span"); c.className = "decide-opt"; c.textContent = o; row.appendChild(c);
      });
      card.appendChild(row);
    }
    const math = (win.math || []).filter((m) => m && m.label);
    if (math.length) {
      const tbl = document.createElement("div"); tbl.className = "decide-math";
      math.forEach((m, i) => {
        const r = document.createElement("div");
        r.className = "decide-row" + (/^After|^Left over/.test(m.label) ? " total" : "") +
          (/^-/.test(m.value || "") ? " neg" : "");
        const a = document.createElement("span"); a.textContent = m.label;
        const b = document.createElement("span"); b.textContent = m.value;
        r.append(a, b); tbl.appendChild(r);
      });
      card.appendChild(tbl);
    }
    const fups = (win.followups || []).filter((f) => f && f.label && f.say);
    if (fups.length) {
      const row = document.createElement("div"); row.className = "decide-fups";
      for (const f of fups) {
        const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-small btn-ghost decide-fup";
        b.textContent = f.label;
        b.addEventListener("click", () => { b.disabled = true; send(f.say); });
        row.appendChild(b);
      }
      card.appendChild(row);
    }
    return card;
  }

  function termCard(lines, live, kind) {
    const box = document.createElement(live ? "div" : "details");
    const files = kind === "files";
    const plan = kind === "plan" || files;
    box.className = "term" + (live ? " term-live" : "") + (plan ? " term-plan" : "") + (files ? " term-files" : "");
    const head = document.createElement(live ? "div" : "summary");
    head.className = "term-head";
    const dots = document.createElement("span"); dots.className = "term-dots"; dots.innerHTML = "<i></i><i></i><i></i>";
    const ok = lines.filter((l) => l && l.state === "done").length, bad = lines.some((l) => l && l.state === "fail");
    const ttl = document.createElement("span");
    ttl.textContent = files ? "See every change (" + lines.length + ")" : plan ? (live ? "Plan" : (bad ? "\u26A0 Checked " + ok + " of " + lines.length + " steps"
                                                   : "\u2713 Checked it in " + lines.length + " steps"))
      : live ? "allura \u2014 coding" : (bad ? "\u26A0 Coded it (" : "\u2713 Coded it (") + lines.length + " steps)";
    head.append(dots, ttl);
    box.appendChild(head);
    const body = document.createElement("div"); body.className = "term-body";
    for (const l of files ? lines : lines.slice(-14)) {
      if (!l || typeof l.text !== "string") continue;
      const row = document.createElement("div"); row.className = "term-line " + (l.state || "run");
      const mark = document.createElement("span"); mark.className = "term-mark";
      mark.textContent = l.state === "done" ? "\u2713" : l.state === "fail" ? "\u2717" : l.state === "todo" ? "\u25CB" : "\u203A";
      const txt = document.createElement("span"); txt.className = "term-text"; txt.textContent = l.text;
      row.append(mark, txt);

      if (live && l.state === "run" && Array.isArray(l.peek) && l.peek.length) {
        const scr = document.createElement("div"); scr.className = "term-screen";
        l.peek.forEach((ln, k) => {
          const d = document.createElement("div"); d.className = "term-code" + (k === l.peek.length - 1 ? " typing" : "");
          d.textContent = String(ln);
          if (k === l.peek.length - 1) d.style.setProperty("--n", String(Math.max(1, String(ln).length)));
          scr.appendChild(d);
        });
        row.appendChild(scr);
      }
      if (live && l.state === "run") {
        const bar = document.createElement("div"); bar.className = "term-bar";
        const fill = document.createElement("i");
        if (typeof l.progress === "number") fill.style.width = Math.round(Math.max(.04, Math.min(1, l.progress)) * 100) + "%";
        else bar.classList.add("busy");
        bar.appendChild(fill); row.appendChild(bar);
      }
      body.appendChild(row);
    }
    box.appendChild(body);
    return box;
  }

  var THREAD_STATE = { working: "Working", done: "Done", stopped: "Stopped", failed: "Didn't finish", idle: "Not started" };
  function busyBar() { const bar = h("span", "link-bar"); bar.appendChild(h("i", "")); return bar; }
  function openThread(id) { closeViewer(); currentPage = "Chats"; show("chat"); openConversation(id); }
  function projectLinkCard(win) {
    const b = h("button", "link-card proj-link" + (win.new ? " pop" : "")); b.type = "button";
    const ico = h("span", "link-ico");
    ico.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 7h6l2 2h10v10H3z"/></svg>';
    const txt = h("span", "link-txt");
    txt.append(h("span", "link-k", win.new ? "New project" : "Project"), h("span", "link-t", win.title || "Project"),
               h("span", "link-d", "Open project manager"));
    b.append(ico, txt);
    b.addEventListener("click", () => openProjectChat({ id: win.id, name: win.title }));
    return b;
  }
  function threadLinkCard(win) {
    const st = win.state || "working";
    const b = h("button", "link-card thread-link st-" + st); b.type = "button";
    const txt = h("span", "link-txt"), top = h("span", "link-top");
    top.append(h("span", "link-k", "Thread"), h("span", "link-badge", THREAD_STATE[st] || st));
    txt.append(top, h("span", "link-t", win.title || "Thread"),
               h("span", "link-d", st === "working" ? "Working on it in its own thread" : (win.summary || "Tap to read it or keep talking in it")));
    if (st === "working") txt.appendChild(busyBar());
    b.appendChild(txt);
    b.addEventListener("click", () => openThread(win.id));
    return b;
  }

  function researchLinkCard(win) {
    const b = h("button", "link-card research-link"); b.type = "button";
    const ico = h("span", "link-ico");
    ico.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 4h11l3 3v13H5z"/><path d="M8 10h8M8 14h8M8 18h5"/></svg>';
    const txt = h("span", "link-txt");
    txt.append(h("span", "link-k", "Full report"), h("span", "link-t", win.title || "Research"),
               h("span", "link-d", [win.sources ? win.sources + " sources" : "", win.quotes ? win.quotes + " quotes" : "", "Open the report"].filter(Boolean).join(" \u00b7 ")));
    b.append(ico, txt);
    b.addEventListener("click", () => { researchOpen = win.id; subTab.Work = "Research"; goPage("Work"); });
    return b;
  }
  function windowCard(win) {
    if (win.kind === "research_link") return researchLinkCard(win);
    if (win.kind === "project_link") return projectLinkCard(win);
    if (win.kind === "thread_link") return threadLinkCard(win);
    if (win.kind === "decision") return decisionCard(win);
    if (win.kind === "directions") return directionsCard(win);
    if (win.kind === "file") return fileCard(win);
    if (win.kind === "project") return projectCard(win);
    if (win.kind === "drawing") return drawingCard(win);
    if (win.kind === "chart") return chartCard(win);
    if (win.kind === "choices") return choicesCard(win);
    if (win.kind === "image") return imageCard(win);
    if (win.kind === "checkout") return checkoutCard(win);
    if (win.kind === "places") return placesCard(win);
    if (win.kind === "menu") return menuCard(win);
    if (win.kind === "products" || win.kind === "links" || win.kind === "videos") return listCard(win);
    const card = document.createElement("div");
    card.className = "win-card";
    const bar = document.createElement("div");
    bar.className = "win-bar";
    const title = document.createElement("span");
    title.textContent = (win.kind === "map" ? "🗺 " : "🌐 ") + (win.title || "");
    const open = document.createElement("a");
    open.className = "btn btn-small"; open.textContent = "Open in browser";
    open.href = win.url; open.target = "_blank"; open.rel = "noopener noreferrer";
    bar.append(title, open);
    card.appendChild(bar);
    if (win.kind === "map" && win.embed) {
      const f = document.createElement("iframe");
      f.src = win.embed; f.loading = "lazy"; f.title = win.title || "Map";
      f.setAttribute("referrerpolicy", "no-referrer");
      f.setAttribute("sandbox", "allow-scripts allow-same-origin");
      card.appendChild(f);
    } else if (win.text) {
      const body = document.createElement("div");
      body.className = "win-text";
      body.textContent = win.text;
      card.appendChild(body);
    }
    return card;
  }

  const PILL_HOLD_MS = 3200;
  function held(id) {
    return id != null && id === state.heldId && Date.now() < (state.heldUntil || 0);
  }
  function holdFor(id) {
    state.heldId = id;
    const left = (state.heldUntil || 0) - Date.now();
    if (left > 0) { clearTimeout(state.heldTimer); state.heldTimer = setTimeout(() => renderMessages(), left + 30); }
  }

  let loadingEarlier = false;
  async function loadEarlier() {
    if (loadingEarlier || !state.moreBefore || !state.conversation) return;
    const ids = [...state.messages.values()].filter((m) => m.conversation_id === state.conversation.id).map((m) => m.id);
    if (!ids.length) return;
    loadingEarlier = true;
    const box = $("messages"), fromBottom = box.scrollHeight - box.scrollTop;
    try {
      const out = await api("/api/history?conversation=" + encodeURIComponent(state.conversation.id) + "&before=" + Math.min(...ids));
      for (const m of out.messages || []) state.messages.set(m.id, m);
      state.moreBefore = !!out.more_before;
      renderMessages();
      box.scrollTop = box.scrollHeight - fromBottom;
    } catch (e) { toast("Couldn't load older messages just now."); }
    loadingEarlier = false;
  }
  $("messages").addEventListener("scroll", () => { if ($("messages").scrollTop < 60) loadEarlier(); }, { passive: true });

  const stick = { on: true, last: 0, touching: false };
  (function () {
    const box = $("messages");
    box.addEventListener("scroll", () => {
      const gap = box.scrollHeight - box.scrollTop - box.clientHeight;

      if (box.scrollTop < stick.last - 2 && gap > 2) stick.on = false;
      else if (gap < 40 && !stick.touching) stick.on = true;
      stick.last = box.scrollTop;
    }, { passive: true });
    box.addEventListener("touchstart", () => { stick.touching = true; }, { passive: true });
    const up = () => {
      stick.touching = false;
      if (box.scrollHeight - box.scrollTop - box.clientHeight < 40) stick.on = true;
    };
    box.addEventListener("touchend", up, { passive: true }); box.addEventListener("touchcancel", up, { passive: true });
  })();
  function followEnd(force) {
    const box = $("messages");
    if (!force && (!stick.on || stick.touching)) return;
    if (force) stick.on = true;
    if (box.scrollHeight - box.clientHeight - box.scrollTop <= 1) return;
    box.style.scrollBehavior = "auto";
    box.scrollTop = box.scrollHeight;
    box.style.scrollBehavior = "";
    stick.last = box.scrollTop;
  }

  (function () {
    const box = $("messages"), view = $("view-chat");
    if (!box || !view || !window.ResizeObserver) return;
    let last = -1, tall = -1;
    const measure = () => {
      let h = 0;
      for (let el = box.nextElementSibling; el; el = el.nextElementSibling) {
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.position === "absolute" || cs.position === "fixed" || el.id === "queue-hand") continue;
        h += el.offsetHeight + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom);
      }
      h = Math.round(h);
      if (!view.offsetHeight || (h === last && view.offsetHeight === tall)) return;
      last = h; tall = view.offsetHeight;
      view.style.setProperty("--dock-h", h + "px");
      const pic = $("attach-preview");
      view.style.setProperty("--pic-h", (pic && !pic.hidden ? pic.offsetHeight + 8 : 0) + "px");
      followEnd(false);
    };
    const ro = new ResizeObserver(measure);
    const watch = () => { for (let el = box.nextElementSibling; el; el = el.nextElementSibling) ro.observe(el); measure(); };
    new MutationObserver(watch).observe(view, { childList: true });
    ro.observe(view);
    watch();
  })();

  const hand = { seen: new Set(), open: false, list: [] };
  function cardText(m) { return String(m.text || "").replace(/\s+/g, " ").trim(); }
  async function takeBack(m, card) {
    try {
      const r = await api("/api/queue/remove", { method: "POST", json: { message_id: m.id } });
      if (r && r.ok) {
        if (card) { card.classList.add("tossed"); await new Promise((ok) => setTimeout(ok, 260)); }
        state.pending.delete(m.id); m.status = "cancelled"; state.messages.delete(m.id); hand.seen.delete(m.id);
        renderMessages();
        if (!hand.list.length) spreadClose();
        return true;
      }
      toast("She already started on that one.");
    } catch (err) {   }
    return false;
  }
  function renderQueue(queued) {
    const before = new Set(hand.seen);
    hand.list = queued;

    for (const id of before) {
      if (queued.some((m) => m.id === id)) continue;
      hand.seen.delete(id);
      const m = state.messages.get(id);
      if (!m || m.status === "cancelled") continue;
      const node = document.querySelector('.msg[data-key="u:' + (m.client_msg_id || m.id) + '"]');
      if (node) { node.classList.remove("played"); void node.offsetWidth; node.classList.add("played"); }
    }
    let el = $("queue-hand");
    if (!queued.length) {
      if (el) { el.classList.add("empty"); setTimeout(() => { if (!hand.list.length && el.parentNode) el.remove(); }, 300); }
      if (hand.open) spreadClose();
      return;
    }
    if (!el) {
      el = document.createElement("button");
      el.type = "button"; el.id = "queue-hand"; el.className = "queue-hand";
      el.addEventListener("click", spreadOpen);
      const comp = $("composer"); comp.parentNode.insertBefore(el, comp);
    }
    el.classList.remove("empty");
    el.setAttribute("aria-label", queued.length === 1 ? "1 message waiting. Show it" : queued.length + " messages waiting. Show them");
    const shown = queued.slice(-5), n = shown.length;
    el.innerHTML = "";
    shown.forEach((m, i) => {
      const c = document.createElement("span"); c.className = "h-card";
      const mid = (n - 1) / 2;
      c.style.setProperty("--r", ((i - mid) * 14) + "deg");
      c.style.setProperty("--x", ((i - mid) * 17) + "px");
      c.style.setProperty("--y", (Math.abs(i - mid) * 5) + "px");
      c.style.zIndex = String(i + 1);
      if (!hand.seen.has(m.id)) { c.classList.add("deal"); hand.seen.add(m.id); }
      const t = document.createElement("span"); t.className = "h-text"; t.textContent = cardText(m).slice(0, 40);
      c.appendChild(t); el.appendChild(c);
    });
    queued.forEach((m) => hand.seen.add(m.id));
    const count = document.createElement("span"); count.className = "h-count"; count.textContent = String(queued.length);
    el.appendChild(count);
    if (hand.open) spreadDraw(false);
  }
  function spreadOpen() {
    if (!hand.list.length) return;
    hand.open = true;
    let ov = $("queue-spread");
    if (!ov) {
      ov = document.createElement("div"); ov.id = "queue-spread"; ov.className = "queue-spread";
      ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", "Messages waiting");
      ov.addEventListener("click", (e) => { if (!e.target.closest(".s-card")) spreadClose(); });
      document.body.appendChild(ov);
    }
    ov.hidden = false; ov.classList.remove("closing");
    spreadDraw(true);
  }
  function spreadDraw(fly) {
    const ov = $("queue-spread");
    if (!ov) return;
    ov.innerHTML = "";
    const head = document.createElement("div"); head.className = "s-head";
    head.textContent = hand.list.length === 1 ? "Waiting for her: she'll answer it next" : "Waiting for her: she'll answer these together";
    ov.appendChild(head);
    const table = document.createElement("div"); table.className = "s-table";
    hand.list.forEach((m, i) => {
      const c = document.createElement("div"); c.className = "s-card" + (fly ? " fly" : "");
      c.style.setProperty("--tilt", (((m.id * 37) % 9) - 4) + "deg");
      c.style.setProperty("--d", (i * 55) + "ms");
      const t = document.createElement("div"); t.className = "s-text"; t.textContent = cardText(m);
      const foot = document.createElement("div"); foot.className = "s-foot";
      const mark = document.createElement("img"); mark.src = "allura_star.svg"; mark.alt = ""; mark.setAttribute("aria-hidden", "true");
      foot.append(mark, document.createTextNode("Allura · " + (i + 1)));
      const x = document.createElement("button"); x.type = "button"; x.className = "s-x"; x.setAttribute("aria-label", "Don't send this one");
      x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      x.addEventListener("click", async (e) => { e.stopPropagation(); x.disabled = true; if (!(await takeBack(m, c))) x.disabled = false; });
      c.append(x, t, foot); table.appendChild(c);
    });
    ov.appendChild(table);
    const tip = document.createElement("div"); tip.className = "s-tip"; tip.textContent = "Tap outside the cards to put them back";
    ov.appendChild(tip);
  }
  function spreadClose() {
    hand.open = false;
    const ov = $("queue-spread");
    if (!ov || ov.hidden) return;
    const quick = document.documentElement.classList.contains("reduce-motion");
    ov.classList.add("closing");
    setTimeout(() => { if (!hand.open) { ov.hidden = true; ov.classList.remove("closing"); } }, quick ? 0 : 280);
  }

  function renderMessages() {
    const box = $("messages");
    const keepTop = box.scrollTop;
    box.querySelectorAll(".msg, .notice, .load-earlier, .term-live").forEach((n) => n.remove());
    if (state.moreBefore) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "load-earlier btn btn-ghost btn-small"; b.textContent = "Load earlier messages";
      b.addEventListener("click", loadEarlier);
      box.appendChild(b);
    }
    const sorted = [...state.messages.values()].filter((m) => !state.conversation || m.conversation_id === state.conversation.id)
      .sort((a, b) => a.id - b.id);

    const byId = new Set(sorted.map((m) => m.id)), kids = new Map(), top = [];
    for (const m of sorted) {
      if (m.role !== "user" && m.reply_to != null && byId.has(m.reply_to)) {
        if (!kids.has(m.reply_to)) kids.set(m.reply_to, []);
        kids.get(m.reply_to).push(m);
      } else top.push(m);
    }
    const msgs = [];
    for (const m of top) { msgs.push(m); for (const k of kids.get(m.id) || []) msgs.push(k); }
    const repliedTo = new Set(msgs.filter((m) => m.reply_to).map((m) => m.reply_to));

    const busyWith = state.processing && state.pending.has(state.processing) ? state.processing : null;
    const queued = [];
    for (const m of msgs) {
      if (m.role === "user" && busyWith && m.id !== busyWith && m.id > busyWith && state.pending.has(m.id) &&
          m.status === "queued") { queued.push(m); continue; }
      if (m.role === "user") {
        const meta = document.createElement("div");
        meta.className = "meta";
        meta.textContent = fmtTime(m.created_at) + (m.origin === "desktop" ? " · from the PC" : "");
        if (m.status === "cancelled" && !repliedTo.has(m.id)) {
          const f = document.createElement("span"); f.className = "failed"; f.textContent = "Not answered";
          meta.appendChild(f);
        }
        const sentFile = (m.meta || {}).file;
        const sentPic = (m.meta || {}).image;
        const local = m.client_msg_id && state.photoPreviews && state.photoPreviews.get(m.client_msg_id);
        const unode = bubble("user", m.text, { meta, key: "u:" + (m.client_msg_id || m.id),
          photo: local || (sentPic && /^[0-9a-f]{20}\.(jpg|png|webp)$/.test(sentPic) ? "/api/image/" + sentPic : null),
          fileName: sentFile ? String(sentFile).replace(/^[0-9a-f]{16}_/, "") : null,
          reactions: (m.meta || {}).reactions });
        const uq = (m.meta || {}).quote;
        if (uq && uq.text) { const ub = unode.querySelector(".bubble"); if (ub) ub.insertBefore(quoteBlock(uq), ub.firstChild); }
        attachReplyGesture(unode, m);
        box.appendChild(unode);
      } else if (m.role === "allura") {
        if (held(m.reply_to)) { holdFor(m.reply_to); continue; }
        let win = (m.meta || {}).window;

        if (win && win.auto && prefs.autoPictures === false) win = null;
        if (win && win.kind === "image" && win.credit === "you") {
          const asked = m.reply_to != null ? state.messages.get(m.reply_to) : null;
          if (asked && (asked.meta || {}).image) win = null;
        }

        const blks = Array.isArray((m.meta || {}).blocks) ? m.meta.blocks.filter((bk) => bk.type !== "card" || win)
          .map((bk) => (bk.type === "card" ? Object.assign({}, bk, { data: win }) : bk)) : null;
        const node = bubble("allura", m.text, Object.assign(blks && blks.length
                                                                ? { blocks: blks, size: (m.meta || {}).size,
                                                                    sources: !win || win.auto ? (m.meta || {}).sources : undefined }
                                                                : win ? { card: windowCard(win), sources: win.auto ? (m.meta || {}).sources : undefined }
                                                                : { sources: (m.meta || {}).sources },
                                                            { key: "a:" + m.id, replyTo: m.reply_to, reactions: (m.meta || {}).reactions }));

        const term = (m.meta || {}).terminal;
        if (Array.isArray(term) && term.length) {
          const bub = node.querySelector(".bubble");
          if (bub) bub.insertBefore(termCard(term, false, (m.meta || {}).terminal_kind), bub.firstChild);
        }

        const allActs = (m.meta || {}).actions;

        const memActs = Array.isArray(allActs) ? allActs.filter((a) => a.kind === "memory") : [];
        const acts = Array.isArray(allActs) ? allActs.filter((a) => a.kind !== "memory") : [];
        if (memActs.length) {
          const fresh = !node.classList.contains("settled");
          if (memActs.some((a) => a.quiet)) {
            const mark = document.createElement("div");
            mark.className = "mem-mark" + (fresh ? " fresh" : "");
            mark.title = memActs.map((a) => a.text).join("\n");
            mark.innerHTML = '<span class="g" aria-hidden="true">' + lucide("webhook") + "</span>";
            const lbl = document.createElement("span"); lbl.textContent = "Remembered";
            mark.appendChild(lbl);
            mark.addEventListener("click", () => toast(memActs.map((a) => a.text.replace(/^Saved to memory: /, "")).join(" · ")));
            (node.querySelector(".bubble") || node).appendChild(mark);
          }
          if (fresh) window.dispatchEvent(new CustomEvent("allura:memory-saved", { detail: {} }));
        }
        if (acts.length) {
          const row = document.createElement("div");
          row.className = "action-chips";
          acts.slice(0, 4).forEach((a, i) => {
            const c = document.createElement("span");
            c.className = "action-chip " + String(a.kind || "").replace(/[^a-z]/g, "");
            c.style.setProperty("--i", String(i));

            c.innerHTML = '<svg class="chk" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/>' +
              '<path d="M7 12.5l3.2 3.2L17 9"/></svg>';
            c.appendChild(document.createTextNode((a.icon ? a.icon + " " : "") + (a.text || "")));
            row.appendChild(c);
          });
          (node.querySelector(".bubble") || node).appendChild(row);
        }

        const aq = (m.meta || {}).quote;
        if (aq && aq.text) { const ab = node.querySelector(".bubble"); if (ab) ab.insertBefore(quoteBlock(aq), ab.firstChild); }
        attachReplyGesture(node, m);
        box.appendChild(node);
      } else if (m.role === "error") {

        const asked = m.reply_to != null ? state.messages.get(m.reply_to) : null;
        let meta = null;
        if (asked && asked.text && m === msgs[msgs.length - 1]) {
          meta = document.createElement("div");
          meta.className = "meta";
          const r = document.createElement("button");
          r.type = "button"; r.className = "btn btn-small retry"; r.textContent = "Retry";
          r.addEventListener("click", () => send(asked.text));
          meta.appendChild(r);
        }
        box.appendChild(bubble("error", m.text, meta ? { meta } : {}));
      } else {
        const n = document.createElement("div"); n.className = "notice"; n.textContent = m.text; box.appendChild(n);
      }
      if (m.role === "user" && state.streaming.has(m.id) && held(m.id)) holdFor(m.id);
      if (m.role === "user" && state.streaming.has(m.id) && !repliedTo.has(m.id) && !held(m.id)) {
        box.appendChild(bubble("allura", state.streaming.get(m.id), { streaming: true, streamId: m.id, key: "s:" + m.id }));
      }
    }

    for (const [cid, o] of state.outbox) {
      if (state.conversation && o.conversation_id && o.conversation_id !== state.conversation.id) continue;
      const meta = document.createElement("div");
      meta.className = "meta";
      if (o.status === "failed") {
        const f = document.createElement("span"); f.className = "failed"; f.textContent = "Not sent";
        const r = document.createElement("button"); r.type = "button"; r.textContent = "Retry";
        r.addEventListener("click", () => deliver(cid));
        meta.append(f, r);
      } else {
        meta.textContent = "Sending…";
      }
      box.appendChild(bubble("user", o.text, { meta, key: "u:" + cid, photo: o.preview || null, fileName: o.fileName || null }));
    }
    const waiting = [...state.pending].some((id) => !state.streaming.has(id)) || [...state.outbox.values()].some((o) => o.status !== "failed") ||
      held(state.heldId);

    if (waiting) {
      let label = state.turnStatus ? state.turnStatus.label :
        (state.core.state === "starting" ? (state.core.stage_label || "Starting Allura") : "Thinking");
      if (state.core.state === "offline" || state.core.state === "error") label = "Waiting for Allura";
      if (!state.connected) label = "Waiting for your PC";
      box.appendChild(bubble("typing", label, { key: "typing" }));
      if (state.term && state.pending.has(state.term.message_id)) box.appendChild(termCard(state.term.lines, true, state.term.kind));
    }
    renderQueue(queued);
    $("empty").hidden = msgs.length > 0 || state.outbox.size > 0;
    if (typeof quickVisible === "function") try { quickVisible(); } catch (e) {   }
    chatNameBubble();
    if (window.AlluraGlow) AlluraGlow.afterRender(box);
    if (window.AlluraMotion) AlluraMotion.afterMessages(box);

    if (renderMessages.forceScroll || (stick.on && !stick.touching)) followEnd(renderMessages.forceScroll);
    else if (box.scrollTop !== keepTop) { box.scrollTop = keepTop; stick.last = box.scrollTop; }
    renderMessages.forceScroll = false;
  }

  function renderStatus() {
    const el = $("status"), text = $("status-text");
    const core = state.core.state;
    let s, label;
    if (!state.connected) { s = "connecting"; label = navigator.onLine === false ? "No internet" : "Connecting"; }
    else if (core === "ready") {
      const busy = state.pending.size > 0;
      s = busy ? "busy" : "ready";
      label = busy ? (state.turnStatus ? state.turnStatus.label : "Thinking") : "Ready";
    }
    else if (core === "starting") { s = "starting"; label = state.core.stage_label || "Starting"; }
    else if (core === "error") { s = "error"; label = "Error"; }
    else { s = "offline"; label = "Offline"; }
    el.dataset.state = s;
    text.textContent = label;

    const banner = $("banner"), wake = $("btn-wake");
    const canWake = !!(state.account && state.account.permissions && state.account.permissions.wake);
    if (state.connected && core === "offline") {
      banner.hidden = false; banner.dataset.tone = "";
      $("banner-title").textContent = "Allura is asleep on your PC.";
      $("banner-body").textContent = canWake ? "Wake her up, or just send a message and she'll start." : "Ask the PC's administrator to start Allura.";
      wake.hidden = !canWake;
    } else if (state.connected && core === "starting") {
      banner.hidden = false; banner.dataset.tone = "";
      $("banner-title").textContent = (state.core.stage_label || "Allura is starting") + "…";
      $("banner-body").textContent = "Allura is starting on your PC. Messages you send now are answered when she's ready.";
      wake.hidden = true;
    } else if (state.connected && core === "error") {
      banner.hidden = false; banner.dataset.tone = "error";
      $("banner-title").textContent = "Allura couldn't start.";
      $("banner-body").textContent = state.core.error || "Check Allura on your PC.";
      wake.hidden = !canWake; wake.textContent = "Try again";
    } else if (!state.connected && state.account) {
      banner.hidden = false; banner.dataset.tone = "";
      $("banner-title").textContent = "Reconnecting to your PC…";
      $("banner-body").textContent = "Your messages will send when the connection is back.";
      wake.hidden = true;
    } else {
      banner.hidden = true;
    }
    if (!wake.hidden && core !== "error") wake.textContent = "Wake Allura";
    $("version-line").textContent = state.core.version ? "Allura " + state.core.version + (state.core.model ? " · " + state.core.model : "") : "";
  }

  const showAll = { chats: false, topics: false };
  function moreButton(which, hidden, redraw) {
    const li = document.createElement("li"); li.className = "show-more";
    const b = document.createElement("button"); b.type = "button"; b.className = "linkish";
    b.textContent = showAll[which] ? "Show less" : "Show " + hidden + " more";
    b.addEventListener("click", () => { showAll[which] = !showAll[which]; redraw(); });
    li.appendChild(b);
    return li;
  }

  function chatNameBubble() {
    const el = $("chat-name");
    if (!el) return;
    const cur = state.conversation || {};
    const fresh = (state.conversations || []).find((c) => c.id === cur.id) || cur;
    const t = (fresh.title || "").trim();
    const name = (!t || t === "New chat" || $("empty") && !$("empty").hidden) ? "Allura" : t;
    if (el.textContent === name) return;
    el.classList.remove("swap"); void el.offsetWidth; el.classList.add("swap");
    el.textContent = name;
    el.title = name;
    el.classList.toggle("is-brand", name === "Allura");
  }

  function renderConversations() {
    chatNameBubble();
    const ul = $("conv-list");
    if (!ul) return;
    ul.textContent = "";

    const all = state.conversations;
    const shown = showAll.chats ? all : all.slice(0, 5);
    for (const c of shown) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("aria-current", state.conversation && c.id === state.conversation.id ? "true" : "false");
      const t = document.createElement("span"); t.className = "t"; t.textContent = c.title || "New chat";
      const d = document.createElement("span"); d.className = "d";
      d.textContent = new Date(c.updated_at * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      b.append(t, d);
      b.addEventListener("click", () => openConversation(c.id));
      li.appendChild(b);
      ul.appendChild(li);
    }
    if (all.length > 5) ul.appendChild(moreButton("chats", all.length - 5, renderConversations));
    if (window.AlluraMotion) AlluraMotion.afterConversations(ul, shown.map((c) => c.id));
  }

  const input = $("in-message");
  function autosize() {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 160) + "px";
    $("btn-send").disabled = !input.value.trim() && !state.attached;
    quickVisible();
  }

  function quickVisible() {
    const row = $("quick-row");
    if (!row) return;
    const v = input.value, slash = /^\s*\//.test(v), empty = !$("empty").hidden;
    const show = !state.attached && (slash || (empty && !v.trim()));
    row.classList.toggle("hide", !show);
    row.classList.toggle("slash", slash);
    const want = slash ? v.replace(/^\s*\//, "").trim().toLowerCase() : "";
    for (const b of row.querySelectorAll(".quick")) b.hidden = !!want && !b.textContent.toLowerCase().includes(want);
  }
  input.addEventListener("input", autosize);
  $("btn-stop").addEventListener("click", async () => {
    try { await api("/api/cancel", { method: "POST", json: {} }); } catch (e) { toast("Couldn't stop it just now."); }
  });
  input.addEventListener("keydown", (ev) => {

    if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing && !matchMedia("(pointer: coarse)").matches) {
      ev.preventDefault();
      $("composer").requestSubmit();
    }
  });

  if ($("quick-row")) {
    $("quick-row").addEventListener("click", (ev) => {
      const b = ev.target.closest(".quick");
      if (!b) return;
      if (b.dataset.send) { input.value = ""; autosize(); send(b.dataset.send); return; }
      input.value = b.dataset.fill || ""; autosize(); input.focus();
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) {   }
    });
    input.addEventListener("input", quickVisible);
  }
  $("composer").addEventListener("submit", (ev) => {
    ev.preventDefault();
    send(input.value);
  });

  const NEEDS_HERE = /\b(weather|forecast|temperature|rain(ing)?|snow(ing)?|outside|sunset|sunrise|near(est|by)?|closest|around (here|me)|close to me|by me|where am i|where i am|what street|which street|my location|directions to|from here|from me|how far (?:am i|is|to|away)|drive to|my home|where i live|live here|that location|this location|this spot|this place|this address|(?:this|here) is (?:my|where)|save (?:this|here|my current)|how long to|craving|hungry|starving)\b/i;
  function geoHelp(e) {
    if (e && e.code === 1) return "Your iPhone is blocking location for Allura. Settings > Privacy & Security > Location " +
      "Services: turn it on, set Safari Websites to \"While Using\", then reopen Allura and tap again.";
    if (e && e.code === 3) return "Your phone took too long to find you. Try again with Wi-Fi or GPS on.";
    return "Your phone couldn't get a location (" + ((e && e.message) || "unknown") + ").";
  }
  function reportGeo(result, detail) {
    try { api("/api/client-log", { method: "POST", json: { geo: result, detail: String(detail || "").slice(0, 120) } }); } catch (e) {   }
  }

  let lastFix = null;
  async function geoAllowed() {
    try { if (navigator.permissions) return (await navigator.permissions.query({ name: "geolocation" })).state === "granted"; }
    catch (e) {   }
    return !!lastFix;
  }
  async function hereForMessage(text) {
    if (NEEDS_HERE.test(text)) return await hereNow();
    if (!(await geoAllowed())) return null;
    if (lastFix && Date.now() - lastFix.t < 600000) {
      hereNow(8000);
      return { lat: lastFix.lat, lon: lastFix.lon, acc: lastFix.acc };
    }
    return await hereNow(4000);
  }
  function hereNow(waitMs) {
    const wait = waitMs || 20000;
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };

      setTimeout(() => { if (!done && wait >= 20000) reportGeo("no answer in 20 s", ""); finish(null); }, wait);
      navigator.geolocation.getCurrentPosition(
        (p) => { const v = { lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0) };
                 lastFix = Object.assign({ t: Date.now() }, v); finish(v); },
        (e) => { reportGeo("error " + e.code, e.message); if (e.code === 1) toast(geoHelp(e)); finish(null); },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 120000 });
    });
  }

  function replyTo(m, part) {
    const text = (part || speakableish(m.text || "")).trim().slice(0, 300);
    if (!text) return;
    state.replyTo = { message_id: m.id, text, role: m.role, part: !!part, conversation_id: m.conversation_id,
                      chat: (state.conversation && state.conversation.title) || "" };
    refreshReplyChip();
    input.focus();
  }
  function refreshReplyChip() {
    const r = state.replyTo;
    if (!r) return;
    const other = state.conversation && r.conversation_id && r.conversation_id !== state.conversation.id;
    let chip = $("reply-chip");
    if (!chip) {
      chip = document.createElement("div"); chip.id = "reply-chip"; chip.className = "reply-chip";
      const comp = $("composer"); comp.parentNode.insertBefore(chip, comp);
    }
    chip.innerHTML = "";
    const lab = document.createElement("div"); lab.className = "rc-label";
    lab.textContent = "Replying to " + (r.role === "user" ? "yourself" : "Allura") + (r.part ? " (just this part)" : "") +
      (other ? " · from " + (r.chat ? "“" + r.chat + "”" : "another chat") : "");
    const q = document.createElement("div"); q.className = "rc-quote"; q.textContent = "“" + r.text + "”";
    const x = document.createElement("button"); x.type = "button"; x.className = "rc-x"; x.textContent = "✕";
    x.setAttribute("aria-label", "Cancel reply"); x.addEventListener("click", clearReply);
    chip.append(lab, q, x);
  }
  function clearReply() { state.replyTo = null; const c = $("reply-chip"); if (c) c.remove(); }
  window.AlluraReplyTo = (id) => {
    const m = state.messages.get(id);
    if (!m) return;
    const node = document.querySelector('#messages [data-mid="' + id + '"]');
    const sel = (window.getSelection && String(window.getSelection())) || "";
    replyTo(m, sel && node && node.contains(window.getSelection().anchorNode) ? sel : "");
  };
  function speakableish(s) { return s.replace(/```[\s\S]*?```/g, " [code] ").replace(/\s+/g, " "); }
  function quoteBlock(q) {
    const d = document.createElement("div"); d.className = "msg-quote";
    const elsewhere = q.conversation_id && state.conversation && q.conversation_id !== state.conversation.id;
    d.textContent = (q.role === "user" ? "You" : "Allura") + (elsewhere ? " (in " + (q.chat ? "“" + q.chat + "”" : "another chat") + ")" : "") +
      ": “" + q.text + "”";
    const find = () => document.querySelector('#messages [data-mid="' + q.message_id + '"]');
    d.addEventListener("click", async () => {
      if (!find() && elsewhere) await openConversation(q.conversation_id);
      const el = find();
      if (el) { el.scrollIntoView({ block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1200); }
    });
    return d;
  }
  function attachReplyGesture(node, m) {
    node.dataset.mid = String(m.id);
    let timer = null;
    const start = () => { timer = setTimeout(() => {
      timer = null;
      const sel = (window.getSelection && String(window.getSelection())) || "";
      const inside = sel && node.contains(window.getSelection().anchorNode);
      replyTo(m, inside ? sel : "");
      if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) {   }
    }, 550); };
    const stop = () => { if (timer) { clearTimeout(timer); timer = null; } };
    const b = node.querySelector(".bubble");
    if (!b) return;
    b.addEventListener("touchstart", start, { passive: true });
    b.addEventListener("touchend", stop); b.addEventListener("touchmove", stop, { passive: true });
    b.addEventListener("contextmenu", (e) => {
      const sel = String(window.getSelection() || "");
      if (sel && !node.contains(window.getSelection().anchorNode)) return;
      e.preventDefault(); replyTo(m, sel);
    });
  }

  async function send(raw) {
    const photo = state.attached || null;
    const text = (raw || "").trim() || (photo ? (photo.file ? "Can you summarize this file?" : "What's in this picture?") : "");
    if (!text) return;
    const th = !photo && text.match(THREAD_ASK);
    if (th && state.conversation) { input.value = ""; autosize(); startThread(th[1].replace(/[.?!]+$/, "")); return; }
    input.value = "";
    autosize();
    const cid = uid();
    if (photo) {
      clearAttached(false);
      try { if (photo.file) state.nextFile = await photo.upload; else state.nextImage = await photo.upload; }
      catch (e) {

        input.value = (raw || "").trim(); autosize(); showAttached(photo);
        toast((e && e.message) || "That photo didn't go through. Check the connection and try again.");
        return;
      }
      if (!photo.file) state.photoPreviews.set(cid, photo.preview);
    }
    state.heldUntil = Date.now() + (document.documentElement.classList.contains("no-orb") ? 1500 : PILL_HOLD_MS);
    state.heldId = "pending:" + cid;
    const here = await hereForMessage(text);
    state.outbox.set(cid, { text, here, status: "sending", tries: 0, conversation_id: state.conversation && state.conversation.id,
                            call: !!(window.AlluraCall && AlluraCall.active()), image: state.nextImage || undefined,
                            preview: photo && !photo.file ? photo.preview : undefined,
                            file: state.nextFile || undefined, fileName: photo && photo.file ? photo.name : undefined,
                            quote: state.replyTo || undefined });
    clearReply();
    state.nextFile = null;
    state.nextImage = null;
    state.mine.add(cid);
    unlockSpeech();
    renderMessages.forceScroll = true;
    renderMessages();
    if (window.AlluraGlow) AlluraGlow.sent("u:" + cid);
    deliver(cid);
  }

  async function deliver(cid) {
    const o = state.outbox.get(cid);
    if (!o) return;
    if (!state.csrf) { o.status = "waiting"; renderMessages(); return; }
    o.status = "sending";
    o.tries += 1;
    renderMessages();
    try {
      const out = await api("/api/messages", { method: "POST", json: { text: o.text, client_msg_id: cid, conversation_id: o.conversation_id, here: o.here || undefined, call: o.call || undefined, image: o.image || undefined, file: o.file || undefined, quote: o.quote || undefined } });
      state.outbox.delete(cid);
      const m = out.message;
      if (state.heldId === "pending:" + cid) state.heldId = m.id;
      if (!state.messages.has(m.id)) state.messages.set(m.id, m);
      if (m.status === "queued" || m.status === "processing") state.pending.add(m.id);
      if (out.core) state.core = Object.assign({}, state.core, out.core);
      render();
    } catch (e) {
      if (e.status && e.status < 500 && e.status !== 408 && e.status !== 429) {
        o.status = "failed";
        toast(e.message);
      } else if (o.tries < 6) {

        setTimeout(() => deliver(cid), Math.min(15000, 800 * 2 ** o.tries));
        o.status = "sending";
      } else {
        o.status = "failed";
      }
      renderMessages();
    }
  }

  async function newChat() {
    closeDrawer();
    if (window.AlluraMotion) AlluraMotion.newChat($("btn-new"), null);
    try {
      const out = await api("/api/conversations", { method: "POST", json: {} });
      state.conversation = out.conversation;
      if (window.AlluraMotion) AlluraMotion.newChat(null, out.conversation.id);
      state.messages.clear();
      await loadState(out.conversation.id);
      input.focus();
    } catch (e) { if (e.message !== "signed out") toast(e.message); }
  }
  $("btn-new").addEventListener("click", newChat);
  $("btn-threads").addEventListener("click", () => openThreadsPage(state.conversation));

  async function openConversation(id) {
    closeDrawer();
    try {
      await api("/api/conversations/" + id + "/open", { method: "POST", json: {} });
      await loadState(id);

      if (state.replyTo) refreshReplyChip();
    } catch (e) { if (e.message !== "signed out") toast(e.message); }
  }

  $("btn-wake").addEventListener("click", async () => {
    try {
      const out = await api("/api/core/wake", { method: "POST", json: {} });
      state.core = Object.assign({}, state.core, out.core);
      renderStatus();
    } catch (e) { if (e.message !== "signed out") toast(e.message); }
  });

  let retryTimer = null;
  function openEvents() {
    stopEvents();
    const url = "/api/events?since=" + state.lastEventId + "&boot=" + encodeURIComponent(state.boot || "");
    const es = new EventSource(url, { withCredentials: true });
    state.es = es;
    es.onopen = () => { setConnected(true); state.lastHeard = Date.now(); };

    es.addEventListener("ping", () => { state.lastHeard = Date.now(); setConnected(true); });
    es.addEventListener("message", () => { state.lastHeard = Date.now(); });
    es.onerror = () => {
      setConnected(false);
      if (es.readyState === EventSource.CLOSED) {

        clearTimeout(retryTimer);
        retryTimer = setTimeout(recover, 4000);
      }
    };
    const on = (type, fn) => es.addEventListener(type, (ev) => {
      state.lastHeard = Date.now();
      let data = {};
      try { data = JSON.parse(ev.data || "{}"); } catch (e) { return; }
      if (ev.lastEventId) state.lastEventId = Math.max(state.lastEventId, parseInt(ev.lastEventId, 10) || 0);
      fn(data);
    });
    on("hello", (d) => {
      setConnected(true);
      if (state.boot && d.boot !== state.boot) { loadState(); }
    });
    on("resync", () => { loadState(); });
    on("signed_out", () => { signedOut(); toast("You were signed out."); });
    on("core", (d) => { state.core = Object.assign({}, state.core, d); renderStatus(); renderMessages(); });
    on("queue", () => {});

    on("reminder", (d) => {
      const text = d.id === 0 ? (d.text || "") : "Reminder: " + (d.text || "");
      toast("⏰ " + text, 12000);
      if (prefs.speak) speak("Hey, just a reminder: " + (d.text || "") + ".");
      try {
        if ("Notification" in window && Notification.permission === "granted")
          new Notification("Allura", { body: d.text || "Reminder", icon: "icon-192.png", tag: "allura-reminder-" + d.id });
        else if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
      } catch (e) {   }
    });
    on("message", (d) => onMessage(d.message));
    on("turn_started", (d) => { state.pending.add(d.message_id); state.processing = d.message_id; state.turnStatus = null; render(); });
    on("turn_status", (d) => {
      if (d.stage === "done") return;
      state.turnStatus = { message_id: d.message_id, label: d.label || "Thinking" };
      renderStatus();

      const t = document.querySelector("#messages .msg.typing .typing-label");
      if (t) t.textContent = state.turnStatus.label + "…"; else renderMessages();
      if (window.AlluraGlow) AlluraGlow.step(state.turnStatus.label);
      setTypingGlobe(state.turnStatus.label);
    });
    on("turn_terminal", (d) => {
      if (state.conversation && d.conversation_id !== state.conversation.id) return;
      state.term = { message_id: d.message_id, lines: Array.isArray(d.lines) ? d.lines : [], kind: d.kind || "code" };
      const live = document.querySelector("#messages .term-live");
      if (live) live.replaceWith(termCard(state.term.lines, true, state.term.kind)); else renderMessages();

      followEnd();
    });
    on("research_started", (d) => { state.turnStatus = { message_id: d.message_id, label: "Researching" }; renderStatus(); renderMessages(); });
    on("token", (d) => {
      if (state.conversation && d.conversation_id !== state.conversation.id) return;
      const first = !state.streaming.has(d.message_id);
      state.streaming.set(d.message_id, d.text);

      const askedLive = state.messages.get(d.message_id);
      if (askedLive && state.mine.has(askedLive.client_msg_id)) {
        const calling = !!(window.AlluraCall && AlluraCall.active());
        if ((calling || prefs.speak) && feedLive(d.message_id, d.text, false) && calling && live.said) AlluraCall.speakingEarly();
      }
      if (held(d.message_id)) { holdFor(d.message_id); return; }

      if (first) { renderMessages(); return; }
      if (state.tokenFrame) return;
      state.tokenFrame = requestAnimationFrame(() => {
        state.tokenFrame = 0;
        const box = $("messages");
        const live = box.querySelector('.msg.streaming[data-stream="' + d.message_id + '"] .bubble');
        if (!live) { renderMessages(); return; }
        live.textContent = "";
        renderLive(live, state.streaming.get(d.message_id) || "");
        followEnd();
      });
    });
    on("turn_done", (d) => {
      state.pending.delete(d.message_id);
      state.streaming.delete(d.message_id);
      if (state.processing === d.message_id) state.processing = null;
      state.turnStatus = null;
      render();
      refreshConversationList();
    });
    on("conversation", (d) => {

      if (!state.conversation || d.conversation.id !== state.conversation.id) loadState(d.conversation.id);
      else refreshConversationList();
    });
    on("conversation_deleted", () => refreshConversationList());
    on("conversations", () => refreshConversationList());
    on("reminder", (d) => { toast("⏰ " + (d.label || "Time's up")); });
  }

  async function refreshConversationList() {
    try {
      const st = await api("/api/state"); state.conversations = st.conversations || []; renderConversations();

      if (st.conversation && state.conversation && st.conversation.id === state.conversation.id) { state.threads = st.threads || []; renderFocusBar(); }
    } catch (e) {   }
  }

  function onMessage(m) {
    if (!m) return;
    if (m.client_msg_id) state.outbox.delete(m.client_msg_id);
    state.messages.set(m.id, m);
    if (m.role === "user" && (m.status === "queued" || m.status === "processing")) state.pending.add(m.id);
    if (m.reply_to) {
      state.pending.delete(m.reply_to);
      state.streaming.delete(m.reply_to);
      const asked = state.messages.get(m.reply_to);
      if (asked) asked.status = m.role === "error" ? "error" : "done";

      const did = m.role === "allura" && (m.meta || {}).actions;
      if (Array.isArray(did) && did.length && asked && state.mine.has(asked.client_msg_id))
        toast(did.map((a) => (a.icon ? a.icon + " " : "") + a.text).join("  ·  "), 3500);

      const already = m.role === "allura" && asked && state.mine.has(asked.client_msg_id) &&
        ((window.AlluraCall && AlluraCall.active()) || prefs.speak) ? feedLive(m.reply_to, m.text, true) : null;
      if (m.role === "allura" && asked && state.mine.has(asked.client_msg_id) && window.AlluraCall && AlluraCall.active())
        AlluraCall.reply(m.text, already);
      else if (m.role === "allura" && prefs.speak && asked && state.mine.has(asked.client_msg_id) && !already) speak(m.text);
    }
    if (state.conversation && m.conversation_id !== state.conversation.id) { refreshConversationList(); return; }
    render();
  }

  function stopEvents() {
    if (state.es) { state.es.close(); state.es = null; }
    clearTimeout(retryTimer);
  }

  function setConnected(v) {
    if (state.connected === v) return;
    state.connected = v;
    renderStatus();
    if (v) {

      for (const [cid, o] of state.outbox) if (o.status !== "failed") deliver(cid);
    }
  }

  async function recover() {
    try {
      const st = await api("/api/auth/status");
      if (!st.signed_in) return signedOut();
      if (st.state === "pairing") return showPairing(st.pair_code);
      state.csrf = st.csrf;
      await loadState(state.conversation && state.conversation.id);
      openEvents();
    } catch (e) {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(recover, 6000);
    }
  }

  let hiddenAt = 0;
  function resume() {

    if (!state.account || !state.csrf) { hiddenAt = 0; startAgain("resume"); return; }
    const away = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = 0;
    if (away < 1500 && state.es && state.es.readyState === EventSource.OPEN) return;
    recover();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hiddenAt = Date.now();
    else resume();
  });
  window.addEventListener("pageshow", (ev) => { if (ev.persisted) resume(); });
  window.addEventListener("online", () => { if (state.account) recover(); });

  setInterval(() => {
    if (document.visibilityState !== "visible" || !state.account || !state.csrf || !state.es) return;
    if (state.lastHeard && Date.now() - state.lastHeard > 40000) {
      state.lastHeard = Date.now();
      setConnected(false);
      recover();
    }
  }, 10000);
  window.addEventListener("offline", () => setConnected(false));

  for (const [id, name] of [["btn-send", "arrow-up"], ["btn-stop", "square"], ["btn-new", "plus"], ["btn-close-drawer", "x"]]) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = lucide(name);
  }
  $("btn-close-drawer").insertAdjacentHTML("afterbegin", '<img class="star-btn morph-star" src="allura_star.svg" alt="" aria-hidden="true">');

  const acct = document.querySelector(".side-account");
  if (acct) {
    acct.classList.add("tappable");
    acct.addEventListener("click", (ev) => { if (ev.target.closest("#btn-signout")) return; closeDrawer(); goPage("Profile"); });
  }
  const PAGES = [

    { name: "Chats", icon: "message-circle-text" }, { name: "Work", icon: "layout-dashboard" }, { name: "Assets", icon: "images" },
    { name: "Memory", icon: "webhook" }, { name: "Themes", icon: "palette" },
    { name: "Settings", icon: "sliders-horizontal" }, { name: "About", icon: "info" },
  ];

  window.addEventListener("allura:memory-saved", () => {
    const b = document.querySelector('.nav-item[data-page="Memory"]');
    if (!b) return;
    b.classList.remove("mem-pulse");
    void b.offsetWidth;
    b.classList.add("mem-pulse");
    setTimeout(() => b.classList.remove("mem-pulse"), 2600);
  });

  let currentPage = "Chats";
  let chatsOpen = true;
  function isOwner() { return !!(state.account && state.account.owner); }
  function renderNav() {
    const nav = $("side-nav");
    nav.textContent = "";
    for (const p of PAGES) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "nav-item"; b.dataset.page = p.name;
      b.setAttribute("aria-current", currentPage === p.name ? "page" : "false");
      b.innerHTML = '<span class="g" aria-hidden="true"></span><span class="l"></span>';
      b.querySelector(".g").innerHTML = lucide(p.icon);
      b.querySelector(".l").textContent = p.name;
      if (p.name === "Chats") {
        const chev = document.createElement("span"); chev.className = "chev"; chev.textContent = "▾"; chev.setAttribute("aria-hidden", "true");
        b.appendChild(chev);
        b.setAttribute("aria-expanded", chatsOpen ? "true" : "false");
        b.addEventListener("click", () => {
          if (currentPage !== "Chats") { goPage("Chats"); return; }
          chatsOpen = !chatsOpen; renderNav();
        });
        nav.appendChild(b);
        if (chatsOpen) {
          const sub = document.createElement("div"); sub.className = "nav-sub";
          const nb = document.createElement("button"); nb.type = "button"; nb.className = "new"; nb.id = "btn-new-2"; nb.textContent = "+  Clear board";
          nb.addEventListener("click", () => { goPage("Chats"); newChat(); });
          const ul = document.createElement("ul"); ul.className = "conv-list"; ul.id = "conv-list";
          sub.appendChild(nb);
          {
            const tl = document.createElement("ul"); tl.className = "conv-list topic-list"; tl.id = "topic-list";
            sub.appendChild(tl);
            loadTopics(tl);
          }
          const ch = document.createElement("div"); ch.className = "nav-label"; ch.textContent = "Chats"; ch.id = "chats-label";
          sub.append(ch, ul);
          nav.appendChild(sub);
          renderConversations();
          if (!state.conversations.length) {
            const li = document.createElement("li"); li.className = "empty-note"; li.textContent = "No saved chats yet";
            ul.appendChild(li);
          }
        }
        continue;
      }
      b.addEventListener("click", () => goPage(p.name));
      nav.appendChild(b);
    }
    if (window.AlluraMotion) AlluraMotion.afterNav(nav, renderNav.opening);
  }
  let topicsCache = [];
  async function loadTopics(tl) {
    const draw = () => {
      tl.textContent = "";
      if (!topicsCache.length) return;
      const lab = document.createElement("li"); lab.className = "nav-label"; lab.textContent = "Topics"; tl.appendChild(lab);
      const list = topicsCache.slice(0, 40);
      for (const t of (showAll.topics ? list : list.slice(0, 5))) {
        const li = document.createElement("li");
        const b = document.createElement("button"); b.type = "button";
        const n = document.createElement("span"); n.className = "t"; n.textContent = t.topic;
        const c = document.createElement("span"); c.className = "d"; c.textContent = t.count + (t.count === 1 ? " message" : " messages");
        b.append(n, c);
        b.addEventListener("click", () => openTopic(t.topic));
        li.appendChild(b); tl.appendChild(li);
      }
      if (list.length > 5) tl.appendChild(moreButton("topics", list.length - 5, draw));
    };
    draw();
    try { const r = await api("/api/pages/topics"); if (r.ok) { topicsCache = r.topics || []; if (tl.isConnected) draw(); } } catch (e) {   }
  }
  async function openTopic(topic) {
    currentPage = "Chats";
    show("page");
    const token = ++pageToken;
    $("page-title").textContent = topic;
    $("page-h1").textContent = topic;
    $("page-sub").textContent = "Everything said about this, oldest first.";
    $("phone-settings").hidden = true;
    const c = $("page-content"); c.textContent = "";
    c.appendChild(h("p", "muted small", "Loading…"));
    let d;
    try { d = await api("/api/pages/topic?name=" + encodeURIComponent(topic)); } catch (e) { d = { ok: false, error: e.message }; }
    if (token !== pageToken) return;
    c.textContent = "";
    const back = h("button", "btn btn-ghost btn-small", "Back to the board"); back.type = "button";
    back.addEventListener("click", () => goPage("Chats"));
    c.appendChild(back);
    if (!d.ok) { emptyNote(section("Couldn't load this topic"), d.error || "Try again in a moment."); return; }
    if (!(d.episodes || []).length) { emptyNote(section("0 messages"), "Nothing saved about this yet."); return; }

    const log = h("div", "topic-chat");
    let lastDay = "";
    for (const e of d.episodes || []) {
      const day = when(e.at);
      if (day !== lastDay) { log.appendChild(h("div", "topic-day", day)); lastDay = day; }
      if (e.you) log.appendChild(bubble("user", e.you, {}));
      if (e.allura) log.appendChild(bubble("allura", e.allura, {}));
    }
    c.appendChild(log);
    $("page-body").scrollTop = $("page-body").scrollHeight;
  }
  function goPage(name) {
    currentPage = name;
    if (name === "Chats") { show("chat"); return; }
    show("page");
    renderPage(name);
  }
  function openDrawer() {
    clearTimeout(drawerTimer);
    $("drawer").classList.remove("closing"); $("scrim").classList.remove("closing");
    $("drawer").hidden = false; $("scrim").hidden = false;
    $("btn-menu").setAttribute("aria-expanded", "true");
    $("btn-page-menu").setAttribute("aria-expanded", "true");
    renderNav.opening = true;
    renderNav();
    renderNav.opening = false;
    if (window.AlluraMotion) AlluraMotion.drawerOpened($("drawer"));
  }

  let drawerTimer = 0;
  function closeDrawer() {
    const d = $("drawer");
    $("btn-menu").setAttribute("aria-expanded", "false");
    $("btn-page-menu").setAttribute("aria-expanded", "false");
    if (d.hidden) return;
    const quick = document.documentElement.classList.contains("reduce-motion");
    d.classList.add("closing"); $("scrim").classList.add("closing");
    clearTimeout(drawerTimer);
    drawerTimer = setTimeout(() => {
      d.hidden = true; $("scrim").hidden = true;
      d.classList.remove("closing"); $("scrim").classList.remove("closing");
    }, quick ? 0 : 260);
  }
  const menuOrBack = () => (EMBED.on && EMBED.home ? EMBED.back() : openDrawer());
  $("btn-menu").addEventListener("click", menuOrBack);
  $("btn-page-menu").addEventListener("click", menuOrBack);

  const SUBTITLES = {
    Memory: "What Allura remembers, stored locally on your PC.",
    Research: "Ask, and Allura searches, reads and cross-checks sources. You see everything it checked.",
    Planning: "Your lists, to-dos, goals and reminders. Tell Allura in chat or change them here.",
    Projects: "Each project has a manager chat. Every job you give it runs in its own thread.",
    Assets: "Everything from your chats in one place: drawings, pictures, files, places, research and links.",
    Network: "What Allura remembers, learns and talks about with you, joined where they share a subject. All on your PC.",
    Memories: "What Allura remembers, stored locally on your PC.",
    Learning: "What Allura keeps from research, and what it only holds for now.",
    Themes: "Change how Allura looks on this phone. Applies instantly and is remembered.",
    Settings: "Allura's settings live on your PC. The ones marked “on your PC” can only be changed there.",
    About: "",
    Profile: "Your name, units and where you live. Allura uses these when she talks with you.",
  };
  function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function section(title) { const c = $("page-content"); c.appendChild(h("h2", "section-title", title)); const card = h("div", "pcard"); c.appendChild(card); return card; }
  function emptyNote(card, text) { card.appendChild(h("p", "empty-note", text)); }
  function when(ts) {
    if (!ts) return "";
    const d = typeof ts === "number" ? new Date(ts * 1000) : new Date(ts);
    return isNaN(d) ? String(ts) : d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  async function pageAction(json) {
    try { return await api("/api/pages/action", { method: "POST", json }); }
    catch (e) { if (e.message !== "signed out") toast(e.message); return { ok: false }; }
  }
  let pageToken = 0;
  async function renderPage(name) {
    const token = ++pageToken;
    if (netView) { netView.destroy(); netView = null; }
    closeViewer();
    $("page-title").textContent = name;
    $("page-h1").textContent = name;
    const group = TAB_GROUPS[name];
    const tab = group ? (group.find((t) => t[0] === subTab[name]) || group[0]) : null;
    $("page-sub").textContent = SUBTITLES[tab ? tab[0] : name] || "";
    const c = $("page-content");
    c.textContent = "";
    $("phone-settings").hidden = name !== "Settings";
    if ($("restart-card")) $("restart-card").hidden = !isOwner();
    if (name === "Settings") loadRecovery();
    $("page-body").scrollTop = 0;
    const settle = () => { if (window.AlluraMotion) AlluraMotion.pageIn(c); };
    if (name === "Themes") { renderThemes(); settle(); return; }
    const strip = () => { if (group) c.appendChild(tabStrip(name, group, tab[0])); };
    if (tab && !tab[1]) { strip(); tab[2]({}); settle(); return; }
    strip();
    c.appendChild(h("p", "muted small", "Loading…"));
    let data;
    try { data = await api("/api/pages/" + (tab ? tab[1] : name === "Profile" ? "settings" : name.toLowerCase())); }
    catch (e) { if (token !== pageToken) return; c.textContent = ""; if (e.message !== "signed out") emptyNote(section("Unavailable"), e.message); return; }
    if (token !== pageToken) return;
    c.textContent = "";
    strip();
    if (!data.ok) { emptyNote(section(data.offline ? "Allura is offline" : "Couldn't load this page"), data.error || "Try again in a moment."); return; }
    (tab ? tab[2] : ({ Assets: renderAssets, Settings: renderSettings, About: renderAbout, Profile: renderProfile })[name])(data);
    settle();
  }

  const TAB_GROUPS = {
    Work: [["Planning", "planning", (d) => renderWork(d)], ["Projects", "planning", (d) => renderProjects(d)],
           ["Research", "research", (d) => renderResearch(d)], ["Activity", "activity", (d) => renderActivity(d)],
           ["Fixes", "fixes", (d) => renderFixes(d)]],
    Memory: [["Network", "memory", (d) => renderNetwork(d)], ["Memories", "memory", (d) => renderMemory(d)], ["Learning", "learning", (d) => renderLearning(d)]],
  };
  const subTab = {};
  function tabStrip(page, group, current) {
    const seg = h("div", "seg page-tabs"); seg.setAttribute("role", "tablist"); seg.setAttribute("aria-label", page);
    for (const [t] of group) {
      const b = h("button", "", t); b.type = "button"; b.setAttribute("role", "tab");
      b.setAttribute("aria-checked", t === current ? "true" : "false");
      b.setAttribute("aria-selected", t === current ? "true" : "false");
      b.addEventListener("click", () => { if (t === current) return; subTab[page] = t; renderPage(page); });
      seg.appendChild(b);
    }
    return seg;
  }

  var focusFor = "";
  function renderFocusBar() {
    const bar = document.getElementById("focus-bar");
    if (!bar) return;
    const c = state.conversation;
    const threads = state.threads || [];
    const kind = c ? c.kind || "chat" : "";
    const show = !!c && (kind === "project" || kind === "thread" || threads.length > 0);
    document.body.classList.toggle("in-project", kind === "project");
    document.body.classList.toggle("in-thread", kind === "thread");

    const inJob = !!c && (kind === "project" || kind === "thread");
    bar.hidden = true;
    const tb = document.getElementById("btn-threads"), nb = document.getElementById("btn-new");
    if (tb) {
      tb.hidden = !inJob;
      const n = document.getElementById("threads-n");
      if (n) { n.textContent = threads.length ? String(threads.length) : ""; n.hidden = !threads.length; }
      tb.setAttribute("aria-label", "Threads" + (threads.length ? " (" + threads.length + ")" : ""));
    }
    if (nb) nb.hidden = inJob;
    focusFor = "";
    return;
    const key = [c.id, c.title, threads.length, (state.parent || {}).title].join("|");
    if (focusFor === key) return;
    focusFor = key;
    bar.textContent = "";
    const mk = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
    const left = mk("div", "focus-left", "");
    const label = { project: "Project", thread: "Thread", chat: "Chat" }[kind] || "Chat";
    const count = mk("span", "focus-count", "");
    left.append(mk("span", "focus-kind", label), mk("span", "focus-name", c.title || "New chat"), count);
    bar.appendChild(left);
    const btn = (text, fn, primary) => { const b = mk("button", "btn btn-small " + (primary ? "btn-primary" : "btn-ghost"), text); b.type = "button"; b.addEventListener("click", fn); bar.appendChild(b); return b; };
    if (kind === "thread" && state.parent) {
      left.querySelector(".focus-kind").textContent = "Thread in " + state.parent.title;
      btn("Back", () => openConversation(state.parent.id));
    }
    btn(threads.length ? "Threads " + threads.length : "Threads", openThreadSheet);
    if (kind === "project") {

      left.querySelector(".focus-kind").textContent = "Project manager";
      const find = () => api("/api/pages/planning").then((d) => ((d && d.projects) || []).find((x) => String(x.id) === String(c.ref)));
      btn("Details", () => find().then((p) => { if (p) projectDetails(p); }).catch(() => {}));
      find().then((p) => {
        const w = p ? (p.threads || []).filter((t) => t.state === "working").length : 0;
        if (p && focusFor === key) count.textContent = w ? w + " working" : "";
      }).catch(() => {});
    }
    if (kind !== "chat") btn("Main", () => { const first = (state.conversations || [])[0]; if (first) openConversation(first.id); else newChat(); });
  }

  function openThreadSheet() {
    closeViewer();
    const c = state.conversation; if (!c) return;
    const root = c.kind === "thread" && state.parent ? state.parent : c;
    const ov = document.createElement("div"); ov.className = "asset-viewer"; ov.id = "asset-viewer";
    ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", "Threads");
    const panel = h("div", "asset-panel thread-sheet");
    panel.append(h("div", "asset-big-title", "Threads in " + (root.title || "this chat")),
                 h("p", "muted small", "Side jobs split off this chat. Each keeps its own conversation; the main chat still knows about them."));
    const list = h("div", "thread-list");
    const rootBtn = h("button", "thread-row" + (c.id === root.id ? " on" : "")); rootBtn.type = "button";
    rootBtn.append(h("span", "t", root.title || "This chat"), h("span", "d", root.kind === "project" ? "Project chat" : "Main chat"));
    rootBtn.addEventListener("click", () => { closeViewer(); if (c.id !== root.id) openConversation(root.id); });
    list.appendChild(rootBtn);
    for (const t of state.threads || []) {
      const b = h("button", "thread-row" + (t.id === c.id ? " on" : "")); b.type = "button";
      b.append(h("span", "t", t.title), h("span", "d", t.messages + (t.messages === 1 ? " message" : " messages")));
      b.addEventListener("click", () => { closeViewer(); if (t.id !== c.id) openConversation(t.id); });
      list.appendChild(b);
    }
    panel.appendChild(list);
    const line = h("div", "field-inline work-add"); const inp = h("input", ""); inp.placeholder = "New thread about…"; inp.maxLength = 80;
    const go = h("button", "btn btn-primary btn-small", "Start"); go.type = "button";
    const start = () => { const t = inp.value.trim(); if (!t) return inp.focus(); startThread(t, root.id); };
    go.addEventListener("click", start); inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); start(); } });
    line.append(inp, go); panel.appendChild(line);
    const x = h("button", "btn btn-ghost btn-small", "Close"); x.type = "button"; x.addEventListener("click", closeViewer);
    panel.appendChild(x);
    ov.appendChild(panel);
    ov.addEventListener("click", (e) => { if (e.target === ov) closeViewer(); });
    document.body.appendChild(ov);
  }
  async function startThread(title, parentId) {
    const c = state.conversation;
    const pid = parentId || (c && (c.kind === "thread" && state.parent ? state.parent.id : c.id));
    if (!pid) return;
    try {
      const out = await api("/api/conversations/" + pid + "/thread", { method: "POST", json: { title } });
      closeViewer();
      await loadState(out.conversation.id);
      toast("Thread started: " + out.conversation.title);
      input.focus();
    } catch (e) { if (e.message !== "signed out") toast(e.message); }
  }

  const THREAD_ASK = /^(?:start|make|open|new)\s+(?:a\s+)?(?:new\s+)?thread(?:\s+(?:for|about|on))?\s*[:\-]?\s+(.{2,80})$/i;
  async function openProjectChat(p) {
    try {
      const out = await api("/api/projects/" + p.id + "/chat", { method: "POST", json: { name: p.name, created_at: p.created_at || 0 } });
      currentPage = "Chats"; show("chat");
      await loadState(out.conversation.id);
      input.focus();
    } catch (e) { if (e.message !== "signed out") toast(e.message); }
  }

  function projectExtras(card, p, after) {
    const addLine = (ph, max, label, fn) => {
      const line = h("div", "field-inline work-add"); const inp = h("input", ""); inp.placeholder = ph; inp.maxLength = max;
      const go = h("button", "btn btn-ghost btn-small", label); go.type = "button";
      const send = async () => { const t = inp.value.trim(); if (!t) return inp.focus(); go.disabled = true; after(await fn(t)); go.disabled = false; };
      go.addEventListener("click", send); inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); send(); } });
      line.append(inp, go); return line;
    };
    const part = (title) => { const d = h("div", "proj-part"); d.appendChild(h("div", "proj-part-title", title)); card.appendChild(d); return d; };
    const miles = p.milestones || [];
    if (miles.length || !p.done) {
      const m = part("Milestones");
      for (const ms of miles) {
        const steps = p.steps.filter((x) => x.milestone === ms.id), dn = steps.filter((x) => x.done).length;
        const row = h("label", "proj-row" + (ms.done ? " done" : ""));
        const cb = h("input", ""); cb.type = "checkbox"; cb.checked = ms.done;
        cb.addEventListener("change", async () => after(await pageAction({ action: ms.done ? "uncheck_plan_item" : "complete_plan_item", id: ms.id })));
        row.append(cb, h("span", "grow", ms.text), h("span", "k", steps.length ? dn + "/" + steps.length + " steps" : (ms.done ? "reached" : "")));
        m.appendChild(row);
      }
      if (!miles.length) m.appendChild(h("p", "muted small", "Big checkpoints (\u201cengine runs\u201d, \u201cfirst drive\u201d). Steps can go under them."));
      if (!p.done) m.appendChild(addLine("Add a milestone", 200, "Add", (t) => pageAction({ action: "add_milestone", id: p.id, text: t })));
      if (miles.length && p.steps.length) {
        const org = h("details", "proj-org"); org.appendChild(h("summary", "", "Put steps under milestones"));
        for (const st of p.steps) {
          const row = h("div", "proj-row"); const sel = h("select", "pinput"); sel.setAttribute("aria-label", "Milestone for " + st.text);
          sel.appendChild(new Option("No milestone", ""));
          for (const ms of miles) sel.appendChild(new Option(ms.text, String(ms.id), false, st.milestone === ms.id));
          sel.addEventListener("change", async () => after(await pageAction({ action: "set_step_milestone", id: st.id, milestone: sel.value })));
          row.append(h("span", "grow", st.text), sel); org.appendChild(row);
        }
        m.appendChild(org);
      }
    }
    const decs = p.decisions || [];
    if (decs.length || !p.done) {
      const d = part("Decisions");
      for (const x of decs.slice().reverse()) {
        const row = h("div", "proj-row"); row.append(h("span", "grow", x.text), h("span", "k", when(x.created_at)));
        d.appendChild(row);
      }
      if (!decs.length) d.appendChild(h("p", "muted small", "What you settled on, so nobody has to remember. In the project's chat you can say \u201cwe decided to\u2026\u201d."));
      if (!p.done) d.appendChild(addLine("Log a decision", 500, "Log", (t) => pageAction({ action: "add_decision", id: p.id, text: t })));
    }
    const files = p.files || [];
    if (files.length) {
      const f = part("Files"); const row = h("div", "net-near");
      const label = { research: "Research", drawing: "Drawing", picture: "Picture", file: "File", place: "Place", link: "Link" };
      for (const a of files) {
        const b = h("button", "chip", (label[a.kind] || "") + ": " + (a.title || "").slice(0, 40)); b.type = "button";
        b.addEventListener("click", () => (a.kind === "drawing" || a.kind === "picture") ? viewAsset(a) : openChatAt(a));
        row.appendChild(b);
      }
      f.appendChild(row);
    }
    const act = p.activity || [];
    if (act.length) {
      const det = h("details", "proj-org proj-activity"); det.appendChild(h("summary", "", "Activity"));
      for (const a of act.slice(0, 15)) { const row = h("div", "proj-row"); row.append(h("span", "grow", a.what), h("span", "k", when(a.at))); det.appendChild(row); }
      card.appendChild(det);
    }
  }

  function projectDetails(p, again) {
    const { panel, done } = sheet(p.name);
    if (p.goal) panel.appendChild(h("p", "proj-goal", p.goal));
    const after = async (r) => {
      if (r && r.ok === false && r.error) toast(r.error);
      planCache = null;
      try {
        const d = await api("/api/pages/planning");
        const np = ((d && d.projects) || []).find((x) => x.id === p.id);
        if (np) projectDetails(np, again); else closeViewer();
      } catch (e) {   }
    };
    projectExtras(panel, p, after);
    const acts = h("div", "net-acts");
    const talk = h("button", "btn btn-primary btn-small", "Open project manager"); talk.type = "button";
    talk.addEventListener("click", () => { closeViewer(); openProjectChat(p); });
    const fin = h("button", "btn btn-ghost btn-small", p.done ? "Reopen" : "Finished"); fin.type = "button";
    fin.addEventListener("click", async () => {
      const r = await pageAction({ action: p.done ? "uncheck_plan_item" : "complete_plan_item", id: p.id });
      closeViewer(); planCache = null; if (r && r.ok === false && r.error) toast(r.error); if (again) again();
    });
    const del = h("button", "btn btn-ghost btn-small", "Delete"); del.type = "button";
    del.addEventListener("click", async () => {
      if (del.dataset.sure !== "1") { del.dataset.sure = "1"; del.textContent = "Tap again to delete"; return; }
      const r = await pageAction({ action: "remove_plan_item", id: p.id });
      closeViewer(); planCache = null; if (r && r.ok === false && r.error) toast(r.error); if (again) again();
    });
    acts.append(talk, fin, del); panel.appendChild(acts);
    done();
  }
  function projectBlock(p, again) {
    const ths = p.threads || [];
    const working = ths.filter((t) => t.state === "working").length;
    const box = h("div", "proj-block" + (p.done ? " proj-done" : ""));
    const main = h("button", "proj-block-main"); main.type = "button";
    const top = h("span", "proj-block-top");
    top.append(h("span", "proj-block-name", p.name),
               h("span", "proj-badge" + (working ? " on" : ""), p.done ? "Finished" : working ? working + " working" : !ths.length ? "New" : ths.every((t) => t.state === "done") ? "All done" : "Idle"));
    const last = ths[0];
    const line = (p.goal || (last ? "Last: " + last.title : "No jobs yet")) + " \u00b7 " + ths.length + (ths.length === 1 ? " thread" : " threads");
    main.append(top, h("span", "proj-block-line", line));
    if (working) main.appendChild(busyBar());
    main.addEventListener("click", () => openProjectChat(p));
    const dots = h("button", "asset-dots proj-dots", "\u2022\u2022\u2022"); dots.type = "button";
    dots.setAttribute("aria-label", "More for " + p.name);
    dots.addEventListener("click", (e) => { e.stopPropagation(); projectDetails(p, again); });
    box.append(main, dots);
    return box;
  }
  function renderProjects(d) {
    const box = $("page-content");
    const again = () => { subTab.Work = "Projects"; renderPage("Work"); };
    const projects = d.projects || [];
    const open = projects.filter((p) => !p.done), finished = projects.filter((p) => p.done);
    const all = projects.reduce((n, p) => n + (p.threads || []).length, 0);
    const head = h("div", "proj-head");
    head.appendChild(h("p", "muted small grow", projects.length ? "Tap a project to open its project manager chat."
      : "A project gets its own manager chat. Every job you give it there runs in its own thread."));
    const ot = h("button", "btn btn-ghost btn-small", "Open threads" + (all ? " (" + all + ")" : "")); ot.type = "button";
    ot.addEventListener("click", openThreadsPage);
    head.appendChild(ot); box.appendChild(head);
    const list = h("div", "proj-list");
    for (const p of open.concat(finished)) list.appendChild(projectBlock(p, again));
    box.appendChild(list);
    const nw = h("div", "proj-new-row");
    const add = h("button", "btn btn-primary", "New project"); add.type = "button";
    const form = h("div", "proj-new-form"); form.hidden = true;
    const name = h("input", "pinput"); name.placeholder = "Project name (Trip plan, Garden redo\u2026)"; name.maxLength = 120;
    const goal = h("input", "pinput"); goal.placeholder = "Goal (optional)"; goal.maxLength = 300;
    const make = h("button", "btn btn-primary btn-small", "Create and open"); make.type = "button";
    make.addEventListener("click", async () => {
      const n = name.value.trim(); if (!n) return name.focus();
      make.disabled = true;
      const r = await pageAction({ action: "add_project", name: n, goal: goal.value.trim() });
      make.disabled = false; planCache = null;
      if (r && r.ok !== false && r.id != null) openProjectChat({ id: r.id, name: n, created_at: Date.now() / 1000 - 30 }); else if (r && r.error) toast(r.error);
    });
    name.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); make.click(); } });
    form.append(name, goal, make);
    add.addEventListener("click", () => { add.hidden = true; form.hidden = false; name.focus(); });
    nw.append(add, form); box.appendChild(nw);
  }

  async function openThreadsPage(from) {
    const token = ++pageToken;
    if (netView) { netView.destroy(); netView = null; }
    closeViewer(); currentPage = "Work"; show("page");
    $("page-title").textContent = "Threads"; $("page-h1").textContent = "Threads";
    $("page-sub").textContent = "Every job's thread. Tap one to read it or keep talking in it.";
    $("phone-settings").hidden = true; $("page-body").scrollTop = 0;
    const c = $("page-content"); c.textContent = "";
    const fromChat = from && from.id && from.kind && from.kind !== "chat";
    const back = h("button", "btn btn-ghost btn-small", fromChat ? "Back to " + (from.title || "the chat") : "Back to projects");
    back.type = "button";
    back.addEventListener("click", () => { if (fromChat) openConversation(from.id); else { subTab.Work = "Projects"; goPage("Work"); } });
    c.appendChild(back);
    const wait = h("p", "muted small", "Loading\u2026"); c.appendChild(wait);
    let d;
    try { d = await api("/api/pages/threads"); }
    catch (e) { if (token === pageToken && e.message !== "signed out") wait.textContent = e.message; return; }
    if (token !== pageToken) return;
    wait.remove();
    if (!d || !d.ok) { emptyNote(section("Couldn't load threads"), (d && d.error) || "Try again in a moment."); return; }
    const ths = d.threads || [];
    if (!ths.length) { emptyNote(section("No threads yet"), "Open a project and give it a job. Each job gets its own thread, and they all show up here."); return; }
    const groups = new Map();
    for (const t of ths) {
      if (!groups.has(t.parent_id)) groups.set(t.parent_id, { title: t.parent_title, kind: t.parent_kind, items: [] });
      groups.get(t.parent_id).items.push(t);
    }
    for (const g of groups.values()) {
      c.appendChild(h("h2", "section-title", g.title + (g.kind === "project" ? "" : " \u00b7 chat")));
      const list = h("div", "thread-page-list");
      for (const t of g.items) {
        const b = h("button", "link-card thread-link st-" + t.state); b.type = "button";
        const txt = h("span", "link-txt"), top = h("span", "link-top");
        top.append(h("span", "link-t", t.title), h("span", "link-badge", THREAD_STATE[t.state] || t.state));
        txt.append(top, h("span", "link-d", t.state === "working" ? "Working on it now" : (t.last || "No reply yet")),
                   h("span", "link-k", when(t.updated_at) + " \u00b7 " + t.messages + (t.messages === 1 ? " message" : " messages")));
        if (t.state === "working") txt.appendChild(busyBar());
        b.appendChild(txt);
        b.addEventListener("click", () => openThread(t.id));
        list.appendChild(b);
      }
      c.appendChild(list);
    }
    if (window.AlluraMotion) AlluraMotion.pageIn(c);
  }

  function renderMemory(d) {
    const s = d.stats || {};
    const stats = h("div", "stats");
    for (const [n, label] of [[s.memories, "Memories"], [s.knowledge, "Knowledge"], [s.preferences, "Preferences"],
                              [(s.session_turns || 0) + " / " + (s.session_turn_limit || 0), "This conversation"]]) {
      const st = h("div", "stat"); st.append(h("b", "", n == null ? 0 : n), h("span", "", label)); stats.appendChild(st);
    }
    $("page-content").appendChild(stats);
    if (d.tidy && d.tidy.text) {

      $("page-content").appendChild(h("p", "muted small tidy-note", d.tidy.text + (d.tidy.at ? " (" + when(d.tidy.at) + ")" : "")));
    }

    const again = () => { subTab.Memory = "Memories"; renderPage("Memory"); };
    const all = d.memories || [];

    const nice = (m) => { const k = m.key || "", v = m.value || ""; const i = k.toLowerCase().indexOf(v.toLowerCase());
      return i >= 0 && v ? k.slice(0, i) + v + k.slice(i + v.length) : (k && !/^(?:i like|likes?|preference)$/i.test(k) ? k + ": " : "") + v; };
    const card = (title, xs) => {
      if (!xs.length) return;
      const pc = h("div", "blk proj-card mem-prefs"); pc.appendChild(h("div", "blk-title", title));
      const chips = h("div", "net-near");
      for (const m of xs.slice(0, 24)) chips.appendChild(h("span", "chip", nice(m)));
      pc.appendChild(chips); $("page-content").appendChild(pc);
    };

    const facts = d.facts || [];
    if (facts.length) {
      const groups = [["People in your life", (f) => f.rel === "is"], ["What you have", (f) => f.rel === "owns" || f.rel === "plays" || f.rel === "uses"],
                      ["What you want", (f) => f.rel === "wants"], ["What you like", (f) => f.rel === "likes" || f.rel === "likes_look" || f.rel === "into"],
                      ["Not your thing", (f) => f.rel === "dislikes"],
                      ["Other things you've told her", (f) => !["is", "owns", "plays", "uses", "wants", "likes", "likes_look", "into", "dislikes"].includes(f.rel)]];
      for (const [title, pick] of groups) {
        const xs = facts.filter(pick);
        if (!xs.length) continue;
        const pc = h("div", "blk proj-card mem-prefs"); pc.appendChild(h("div", "blk-title", title));
        for (const f of xs.slice(0, 40)) {
          const row = h("div", "row mem-row");
          const g = h("div", "grow"); g.append(h("div", "", f.line), h("div", "k mem-src", (f.source || "") + (f.updated_at ? " · " + when(f.updated_at) : "")));
          const x = h("button", "linkish", "Forget"); x.type = "button";
          x.addEventListener("click", async () => { if ((await pageAction({ action: "forget_fact", id: f.id })).ok) { row.remove(); toast("Forgotten"); } });
          row.append(g, x); pc.appendChild(row);
        }
        $("page-content").appendChild(pc);
      }
    }
    const prefs = all.filter((m) => /pref|like|favorite|interest/i.test((m.category || "") + " " + (m.key || "")));
    if (!facts.length) card("What you like", prefs);
    if (!facts.length) card("What you have", all.filter((m) => !prefs.includes(m) && (/^has /i.test(m.key || "") || m.category === "owns")));
    const addBox = section("Tell her something to remember");
    const kIn = h("input", "pinput"); kIn.placeholder = "What it's about (my car, favorite food…)"; kIn.maxLength = 80;
    const vIn = h("input", "pinput"); vIn.placeholder = "What to remember (my bike is a blue Trek)"; vIn.maxLength = 500;
    const cat = h("select", "pinput"); cat.setAttribute("aria-label", "Kind");
    for (const [v, t] of [["general", "A fact"], ["preference", "Something I like"], ["person", "A person"], ["place", "A place"]]) cat.appendChild(new Option(t, v));
    const save = h("button", "btn btn-primary btn-small", "Remember"); save.type = "button";
    save.addEventListener("click", async () => {
      if (!vIn.value.trim()) return vIn.focus();
      save.disabled = true;
      const r = await pageAction({ action: "add_memory", key: kIn.value.trim(), value: vIn.value.trim(), category: cat.value });
      save.disabled = false; if (r.ok) { toast("Remembered"); again(); } else if (r.error) toast(r.error);
    });
    addBox.append(kIn, vIn, cat, save);
    const mem = section("Stored memories");
    if (!all.length) emptyNote(mem, "No memories yet.");
    for (const m of all) {
      const row = h("div", "row mem-row");
      const g = h("div", "grow"); g.append(h("div", "", m.value), h("div", "k", (m.key || "") + (m.category ? " · " + m.category : "")));
      const src = [m.source || "Saved before sources were kept", when(m.created_at), m.updated_at ? "corrected " + when(m.updated_at) : "",
                   m.was ? "was \u201c" + m.was + "\u201d (old)" : ""].filter(Boolean).join(" · ");
      g.appendChild(h("div", "k mem-src", src));
      const edit = h("button", "linkish", "Correct"); edit.type = "button";
      edit.addEventListener("click", () => {
        if (row.querySelector(".mem-edit")) return;
        const box = h("div", "mem-edit");
        const k2 = h("input", "pinput"); k2.value = m.key || ""; k2.maxLength = 80; k2.setAttribute("aria-label", "What it's about");
        const v2 = h("input", "pinput"); v2.value = m.value; v2.maxLength = 500; v2.setAttribute("aria-label", "What it should say");
        const ok = h("button", "btn btn-primary btn-small", "Save"); ok.type = "button";
        const no = h("button", "btn btn-ghost btn-small", "Cancel"); no.type = "button";
        ok.addEventListener("click", async () => {
          if (!v2.value.trim()) return v2.focus();
          const r = await pageAction({ action: "update_memory", id: m.id, value: v2.value.trim(), key: k2.value.trim() });
          if (r.ok) { toast("Corrected"); again(); } else toast(r.error || "That didn't save.");
        });
        no.addEventListener("click", () => box.remove());
        const btns = h("div", "net-acts"); btns.append(ok, no); box.append(k2, v2, btns); g.appendChild(box); v2.focus();
      });
      const f = h("button", "linkish", "Forget"); f.type = "button";
      f.addEventListener("click", async () => { if ((await pageAction({ action: "forget_memory", id: m.id })).ok) { row.remove(); toast("Forgotten"); } });
      const btns = h("div", "mem-btns"); btns.append(edit, f);
      row.append(g, btns); mem.appendChild(row);
    }
    const kn = section("Learned knowledge");
    if (!(d.knowledge || []).length) emptyNote(kn, "Nothing learned yet.");
    for (const k of d.knowledge || []) {
      const row = h("div", "row"); const g = h("div", "grow");
      g.append(h("div", "", k.topic), h("div", "k", k.summary)); row.appendChild(g); kn.appendChild(row);
    }
    const cx = section("This conversation");
    if (!(d.context || []).length) emptyNote(cx, "No conversation context yet.");
    for (const t of d.context || []) {
      const row = h("div", "row"); const g = h("div", "grow");
      g.append(h("div", "k", t.role === "user" ? "You" : "Allura"), h("div", "", t.text)); row.appendChild(g); cx.appendChild(row);
    }
  }

  let researchOpen = null;
  function depthPicker() {
    const seg = h("div", "seg"); seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", "Depth");
    seg.value = "standard";
    for (const [v, l] of [["quick", "Quick"], ["standard", "Standard"], ["deep", "Deep"]]) {
      const b = h("button", "", l); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", v === seg.value ? "true" : "false");
      b.addEventListener("click", () => { seg.value = v; for (const x of seg.children) x.setAttribute("aria-checked", x === b ? "true" : "false"); });
      seg.appendChild(b);
    }
    return seg;
  }
  async function askResearch(question, depth, chatId, status, btn) {
    btn.disabled = true;
    status.textContent = "";
    const steps = ["Planning the searches…", "Searching the web…", "Reading the pages…", "Checking the claims against each other…", "Writing the report…"];
    let i = 0; status.appendChild(h("p", "research-status", steps[0]));
    const tick = setInterval(() => { i = Math.min(steps.length - 1, i + 1); status.firstChild.textContent = steps[i]; }, 9000);
    let r;
    try { r = await api("/api/pages/action", { method: "POST", json: { action: "research_ask", question, depth, chat: chatId || "" }, timeout: 900000 }); }
    catch (e) { r = { ok: false, error: e.message }; }
    clearInterval(tick); btn.disabled = false;
    if (r && r.chat) { researchOpen = r.chat.id; subTab.Work = "Research"; renderPage("Work"); }
    else { status.textContent = ""; status.appendChild(h("p", "error", (r && r.error) || "Research didn't work.")); }
    if (r && !r.ok && r.error) toast(r.error);
  }

  function renderResearch(d) {
    const box = $("page-content");
    if (researchOpen) {
      api("/api/pages/research?chat=" + encodeURIComponent(researchOpen)).then((x) => {
        if (!x || !x.ok || !x.chat) { researchOpen = null; renderPage("Work"); return; }
        drawResearchChat(box, x);
      }).catch((e) => toast(e.message));
      return;
    }
    const card = h("div", "blk blk-check research-new");
    card.appendChild(h("div", "blk-title", "New research"));
    if (!d.web_enabled) card.appendChild(h("p", "pc-only", "Web research is off in Settings, so Allura can only use what she already knows."));
    const inp = h("input", "pinput"); inp.placeholder = "What should Allura look into?"; inp.maxLength = 300;
    const seg = depthPicker();
    const go = h("button", "btn btn-primary btn-small", "Research"); go.type = "button";
    const status = h("div", "");
    const start = () => { const q = inp.value.trim(); if (!q) return inp.focus(); askResearch(q, seg.value, "", status, go); };
    go.addEventListener("click", start); inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); start(); } });
    const row = h("div", "research-go"); row.append(seg, go);
    card.append(inp, row, status);
    box.appendChild(card);
    const chats = d.chats || [];
    if (chats.length) {
      box.appendChild(h("h2", "section-title", "Your research threads"));
      const list = h("div", "proj-list");
      for (const c of chats) {
        const main = h("button", "proj-block-main research-block-main"); main.type = "button";
        const top = h("span", "proj-block-top");
        top.append(h("span", "proj-block-name", c.title || "Research"), h("span", "proj-badge", when(c.updated_at)));
        main.append(top, h("span", "proj-block-line", c.messages + (c.messages === 1 ? " question" : " questions") + " \u00b7 tap to read the report"));
        main.addEventListener("click", () => { researchOpen = c.id; renderPage("Work"); });
        const wrap = h("div", "proj-block"); wrap.appendChild(main); list.appendChild(wrap);
      }
      box.appendChild(list);
    }
  }

  const TASK_STATE = { queued: "Waiting", running: "Working on it", paused: "Paused", interrupted: "Interrupted",
                       done: "Done", failed: "Didn't finish", cancelled: "Cancelled" };
  const TASK_KIND = { message: "Message", research: "Research", build: "Build", download: "Download" };

  const FIX_KIND = { old_topic: "Searched an old subject", defined_a_part: "Looked up a word, not the thing",
    lost_subject: "Lost who \u201che\u201d or \u201cit\u201d was", missed_build: "Missed a build", missed_change: "Missed a change",
    missed_memory: "Didn't save a memory", wrong_number: "Wrong number", mixed_up: "Mixed in something else",
    carried_over: "Stuck on the last subject", drawing: "Drawing looked off", draft: "Her draft had a problem",
    unclear: "No clear cause" };
  function renderFixes(d) {
    const box = $("page-content");
    if (!d.ok) { emptyNote(section("Fix log"), d.error || "The fix log couldn't be loaded."); return; }
    const items = d.items || [];
    const stats = h("div", "stats");
    for (const [n, label] of [[d.down || 0, "Thumbs down"], [d.up || 0, "Thumbs up"],
                              [items.filter((x) => x.now === "fixed").length, "Fixed since"],
                              [items.filter((x) => x.now === "still").length, "Still happen"]]) {
      const st = h("div", "stat"); st.append(h("b", "", n), h("span", "", label)); stats.appendChild(st);
    }
    box.appendChild(stats);
    box.appendChild(h("p", "muted small", "The last " + (d.days || 14) + " days. Each thumbs-down is matched to what ACE "
      + "recorded for that turn, then checked against how she understands it today."));
    const counts = Object.entries(d.counts || {}).filter(([k]) => k !== "unclear").sort((a, b) => b[1] - a[1]);
    if (counts.length) {
      const pc = h("div", "blk proj-card"); pc.appendChild(h("div", "blk-title", "What breaks most"));
      const chips = h("div", "net-near");
      for (const [k, n] of counts) chips.appendChild(h("span", "chip", (FIX_KIND[k] || k) + " \u00b7 " + n));
      pc.appendChild(chips); box.appendChild(pc);
    }
    const copy = h("button", "btn btn-ghost btn-small", "Copy the log"); copy.type = "button";
    copy.addEventListener("click", async () => {
      const text = items.map((x) => "- \"" + x.asked + "\" (" + (x.route || "?") + (x.topic ? ", searched " + x.topic : "") + ")\n  "
        + (x.why || []).map((w) => w.text).join(" ") + (x.now ? " [" + (x.now === "fixed" ? "fixed now" : "still happens") + "]" : "")).join("\n");
      try { await navigator.clipboard.writeText("Allura fix log\n" + text); toast("Copied"); } catch (e) { toast("Couldn't copy here"); }
    });
    box.appendChild(copy);
    const lessons = d.lessons || [];
    if (lessons.length) {

      const ls = section("Lessons she keeps");
      for (const x of lessons) {
        const row = h("div", "row fix-row"); const g = h("div", "grow");
        g.appendChild(h("div", "", x.lesson));
        g.appendChild(h("div", "k", [x.area && x.area.startsWith("code:") ? "From code checks (" + x.area.slice(5) + ")" : "From chats",
          x.count > 1 ? x.count + " times" : "once", when(x.last_at)].filter(Boolean).join(" \u00b7 ")));
        if (x.what) g.appendChild(h("div", "k fix-answer", "Last time: \u201c" + x.what + "\u201d"));
        row.appendChild(g); ls.appendChild(row);
      }
    }
    const list = section("Thumbs down");
    if (!items.length) emptyNote(list, "Nothing thumbed down lately.");
    for (const x of items) {
      const row = h("div", "row fix-row");
      const g = h("div", "grow");
      const top = h("div", "fix-top"); top.appendChild(h("b", "", x.asked || "(no message)"));
      if (x.now) top.appendChild(h("span", "fix-now fix-" + x.now, x.now === "fixed" ? "Fixed now" : "Still happens"));
      g.appendChild(top);
      g.appendChild(h("div", "k fix-answer", (x.answer || "").slice(0, 220)));
      for (const w of x.why || []) {
        const line = h("div", "fix-why");
        line.append(h("span", "fix-kind", FIX_KIND[w.kind] || w.kind), h("span", "", " " + w.text));
        g.appendChild(line);
      }
      g.appendChild(h("div", "k", [x.route, x.topic ? "searched \u201c" + x.topic + "\u201d" : "", when(x.at)].filter(Boolean).join(" \u00b7 ")));
      row.appendChild(g); list.appendChild(row);
    }
  }
  function renderActivity(d) {
    const box = $("page-content");
    const again = () => { subTab.Work = "Activity"; renderPage("Work"); };
    const tasks = d.tasks || [], open = tasks.filter((t) => t.open), recent = tasks.filter((t) => !t.open).slice(0, 12);
    const act = async (t, what) => { const r = await pageAction({ action: "task_" + what, id: t.id }); if (r.ok) { toast(what === "resume" ? "Resumed" : what === "pause" ? "Paused" : "Cancelled"); again(); } else if (r.error) toast(r.error); };
    const taskRow = (t) => {
      const row = h("div", "row task-row task-" + t.state);
      const g = h("div", "grow");
      g.append(h("div", "", t.title), h("div", "k", [TASK_KIND[t.kind] || t.kind, TASK_STATE[t.state] || t.state, t.progress && t.progress !== TASK_STATE[t.state] ? t.progress : "", when(t.updated_at)].filter(Boolean).join(" · ")));
      row.appendChild(g);
      const btns = h("div", "mem-btns");
      const b = (label, what, primary) => { const x = h("button", primary ? "btn btn-primary btn-small" : "linkish", label); x.type = "button"; x.addEventListener("click", () => act(t, what)); btns.appendChild(x); };
      if (["paused", "interrupted", "failed"].includes(t.state)) b("Resume", "resume", true);
      if (t.state === "queued" && t.kind === "message") b("Pause", "pause");
      if (t.open && t.state !== "running") b("Cancel", "cancel");
      if (btns.children.length) row.appendChild(btns);
      return row;
    };
    const pc = d.pc || {};
    if (pc.free_gb != null) {
      const st = h("div", "stats");
      for (const [n, label] of [[pc.free_gb + " GB", "Memory free of " + pc.total_gb + " GB"],
                                [pc.temp_c != null ? pc.temp_c + " \u00b0C" : pc.heat === "hot" ? "Hot" : "OK", pc.heat === "hot" ? "Heat, resting" : pc.temp_c != null ? "Heat" : "Heat (this PC gives no number)"]]) {
        const x = h("div", "stat"); x.append(h("b", "", n), h("span", "", label)); st.appendChild(x);
      }
      box.appendChild(st);
      if (pc.waiting) box.appendChild(h("p", "muted small", pc.waiting + ". Programs and drawings start when there's room; chat keeps going."));
    }
    const top = section(open.length ? "Needs you (" + open.length + ")" : "Tasks");
    if (!open.length) emptyNote(top, "Nothing waiting. If Allura ever stops in the middle of something, it shows up here so you can pick it back up.");
    for (const t of open) top.appendChild(taskRow(t));
    if (recent.length) { const r = section("Recently finished"); for (const t of recent) r.appendChild(taskRow(t)); }
    const log = section("What she did");
    const items = d.activity || [];
    if (!items.length) emptyNote(log, "Drawings, research, saved memories, files and finished tasks show up here as they happen.");
    const icon = { memory: "🧠", research: "🔎", drawing: "🎨", file: "📄", code: "💻", task: "⏯️", list: "📝", saved: "🔖", reminder: "⏰" };
    let day = "";
    for (const a of items) {
      const dd = new Date(a.at * 1000).toDateString();
      if (dd !== day) { day = dd; log.appendChild(h("div", "k act-day", dd === new Date().toDateString() ? "Today" : dd)); }
      const row = h("div", "row act-row"); row.append(h("span", "act-ic", icon[a.kind] || "•"), h("span", "grow", a.text), h("span", "k", new Date(a.at * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })));
      if (/^[0-9a-f]{16}$/.test(a.ref || "")) { row.classList.add("tap"); row.addEventListener("click", () => openChatAt({ conversation_id: a.ref })); }
      log.appendChild(row);
    }
  }

  function reportMarkdown(q, r) {
    const srcs = r.sources || [], L = [];
    L.push("# " + (q || r.topic || "Research"), "", "_" + [r.depth, "confidence " + (r.confidence || "unknown"), srcs.length + " sources", when(r.timestamp)].filter(Boolean).join(" · ") + "_", "", "## Answer", "");
    if (r.writeup) L.push(r.writeup);
    else if ((r.cited || []).length) L.push(r.cited.map((c) => c.text + (c.cites || []).map((i) => " [" + (i + 1) + "]").join("")).join(" "));
    else L.push(r.bottom_line || r.summary || "No clear answer was found.");
    if ((r.quotes || []).length) { L.push("", "## In their own words", ""); for (const qt of r.quotes) L.push("> \u201c" + qt.text + "\u201d (" + (qt.site || qt.url) + ", source " + (qt.source + 1) + ")", ""); }
    const sec = (t, xs) => { if (xs && xs.length) { L.push("", "## " + t, ""); for (const x of xs) L.push("- " + x); } };
    sec("Claims it tested", (r.claims || []).map((c) => (c.classification || "?") + ": " + c.claim + (c.cites || []).map((i) => " [" + (i + 1) + "]").join("")));
    sec("Where sources disagree", r.contradictions); sec("Different views", r.viewpoints); sec("Official statements", r.official_statements);
    sec("Still unsure", r.uncertainties); sec("Limits of this research", r.limitations);
    sec("What it searched", r.queries);
    if (srcs.length) { L.push("", "## Sources", ""); srcs.forEach((s, i) => L.push((i + 1) + ". " + (s.title || s.source_name || s.url) + (s.url ? " - " + s.url : "") + (s.category ? " (" + s.category + ")" : ""))); }
    sec("Pages it couldn't read", (r.failed_sources || []).map((f) => (f.title || f.url) + (f.url ? " - " + f.url : "") + ": " + (f.why || "")));
    return L.join("\n") + "\n";
  }
  function fullReport(q, r) {
    const { panel, done } = sheet("Full report");
    const md = reportMarkdown(q, r);
    const pre = h("pre", "research-full", md); panel.appendChild(pre);
    const acts = h("div", "net-acts");
    const copy = h("button", "btn btn-primary btn-small", "Copy"); copy.type = "button";
    copy.addEventListener("click", async () => { try { await navigator.clipboard.writeText(md); toast("Copied"); } catch (e) { toast("Couldn't copy here"); } });
    const dl = h("a", "btn btn-ghost btn-small", "Download"); dl.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
    dl.download = ((q || r.topic || "research").replace(/[^a-z0-9]+/gi, "-").slice(0, 50) || "research") + ".md";
    acts.append(copy, dl); panel.appendChild(acts); done();
  }
  function drawResearchChat(box, x) {
    const items = x.items || [];
    const nSrc = items.reduce((n, it) => n + ((it.report && it.report.sources) || []).length, 0);
    const nQ = items.reduce((n, it) => n + ((it.report && it.report.quotes) || []).length, 0);
    const top = h("div", "rt-head");
    const back = h("button", "btn btn-ghost btn-small", "All research"); back.type = "button";
    back.addEventListener("click", () => { researchOpen = null; renderPage("Work"); });
    const tt = h("div", "rt-title-wrap");
    tt.append(h("div", "rt-title", x.chat.title || "Research"),
              h("div", "k", "Research thread \u00b7 " + nSrc + (nSrc === 1 ? " source" : " sources") + " \u00b7 " + nQ + (nQ === 1 ? " quote" : " quotes")));
    top.append(back, tt);
    box.appendChild(top);
    const link = (u, t) => { if (!/^https?:\/\//i.test(u || "")) return h("span", "", t); const a = h("a", "asset-link", t); a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer"; return a; };
    const fold = (title, fill, open) => { const d = h("details", "rt-fold"); if (open) d.open = true; d.appendChild(h("summary", "", title)); fill(d); return d; };
    const day = (ts) => { const t = typeof ts === "number" ? new Date(ts * 1000) : null; return t && !isNaN(t) ? t.toLocaleDateString([], { month: "short", day: "numeric" }) : ""; };
    items.forEach((it, n) => {
      const r = it.report;
      const sec = h("section", "rt-item");
      const q = h("div", "rt-ask"); q.appendChild(h("div", "rt-ask-bubble", it.question)); sec.appendChild(q);
      if (!r) { sec.appendChild(h("p", "error", "This one didn't finish.")); box.appendChild(sec); return; }
      const srcs = r.sources || [];
      const anchor = (i) => "rsrc-" + n + "-" + i;
      const jump = (i) => { const t = document.getElementById(anchor(i)); if (!t) return; const f = t.closest("details"); if (f) f.open = true;
        t.scrollIntoView({ behavior: "smooth", block: "center" }); t.classList.add("flash"); setTimeout(() => t.classList.remove("flash"), 1400); };
      const sup = (i) => { const a = h("a", "cite", String(i + 1)); a.href = "#"; a.setAttribute("aria-label", "Source " + (i + 1));
        a.addEventListener("click", (e) => { e.preventDefault(); jump(i); }); return a; };
      const doc = h("article", "rt-doc");
      doc.appendChild(h("h2", "rt-h", r.topic || it.question));
      if (r.writeup) {

        const body = h("div", "rt-body"); renderMarkdown(body, r.writeup);
        body.querySelectorAll("p, li").forEach((el) => {
          if (!/\[\d{1,2}\]/.test(el.innerHTML)) return;
          el.innerHTML = el.innerHTML.replace(/\[(\d{1,2})\]/g, (m, k) => +k >= 1 && +k <= srcs.length ? '<a href="#" class="cite" data-src="' + (+k - 1) + '">' + k + "</a>" : "");
          el.querySelectorAll("a.cite").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); jump(+a.dataset.src); }));
        });
        doc.appendChild(body);
      } else if ((r.cited || []).length) {
        const para = h("p", "rt-lead");
        for (const c of r.cited) {
          para.appendChild(document.createTextNode(c.text));
          if ((c.cites || []).length) { const g = h("span", "cites"); for (const i of c.cites) g.appendChild(sup(i)); para.appendChild(g); }
          para.appendChild(document.createTextNode(" "));
        }
        doc.appendChild(para);
        if (r.summary && r.summary !== r.bottom_line) doc.appendChild(h("p", "rt-p", r.summary));
      } else doc.appendChild(h("p", "rt-lead", r.bottom_line || r.summary || "No clear answer was found."));

      const qs = r.quotes || [];
      if (qs.length) {
        doc.appendChild(h("h3", "md-h", "In their own words"));
        for (const qt of qs) {
          const bq = h("blockquote", "rt-quote");
          bq.appendChild(document.createTextNode("\u201c" + qt.text + "\u201d"));
          const cap = h("span", "rt-quote-src");
          cap.appendChild(link(qt.url, qt.site || qt.title || "source"));
          cap.appendChild(document.createTextNode(" \u00b7 source " + (qt.source + 1) + (day(r.timestamp) ? " \u00b7 read " + day(r.timestamp) : "")));
          bq.appendChild(cap); doc.appendChild(bq);
        }
      }
      if ((r.claims || []).length) doc.appendChild(fold("Claims she checked (" + r.claims.length + ")", (d) => {
        for (const c of r.claims.slice(0, 12)) {
          const row = h("div", "research-claim");
          row.append(h("span", "research-tag " + String(c.classification || "").toLowerCase().replace(/[^a-z]+/g, "-"), c.classification || "?"),
                     h("span", "", c.claim + (c.independent_sources ? " (" + c.independent_sources + " independent)" : "")));
          if ((c.cites || []).length) { const g = h("span", "cites"); for (const i of c.cites) g.appendChild(sup(i)); row.appendChild(g); }
          d.appendChild(row);
        }
      }));
      for (const [t, xs] of [["Where sources disagree", r.contradictions], ["Still unsure", r.uncertainties], ["Limits of this research", r.limitations]]) {
        if (xs && xs.length) doc.appendChild(fold(t, (d) => { const ul = h("ul", "research-list"); for (const v of xs.slice(0, 10)) ul.appendChild(h("li", "", v)); d.appendChild(ul); }));
      }
      const all = fold("All sources (" + srcs.length + ")", (d) => {
        srcs.forEach((sx, i) => {
          const card = h("div", "research-src" + (sx.relevance && sx.relevance !== "direct" ? " side" : "")); card.id = anchor(i);
          const t = h("div", "research-src-title"); t.append(h("span", "cite-n", String(i + 1)), link(sx.url, sx.title || sx.source_name || sx.url)); card.appendChild(t);
          card.appendChild(h("div", "k", [sx.source_name || sx.domain, sx.category, sx.is_primary ? "primary source" : "",
            sx.confidence != null ? "trust " + Math.round(sx.confidence * 100) + "%" : ""].filter(Boolean).join(" \u00b7 ")));
          if (sx.excerpt) card.appendChild(h("p", "research-excerpt", sx.excerpt));
          d.appendChild(card);
        });
        const failed = r.failed_sources || [];
        if (failed.length) { d.appendChild(h("div", "research-label", "Pages she couldn't read (" + failed.length + ")"));
          for (const f of failed) { const row = h("div", "research-src side"); const tt2 = h("div", "research-src-title"); tt2.appendChild(link(f.url, f.title || f.url)); row.append(tt2, h("div", "k", f.why || "")); d.appendChild(row); } }
        if ((r.queries || []).length) { d.appendChild(h("div", "research-label", "What she searched"));
          const chips = h("div", "net-near"); for (const v of r.queries.slice(0, 12)) chips.appendChild(h("span", "chip", v)); d.appendChild(chips); }
      });
      doc.appendChild(all);
      const acts = h("div", "rt-acts");
      const btn = (t, fn) => { const b = h("button", "btn btn-ghost btn-small", t); b.type = "button"; b.addEventListener("click", fn); acts.appendChild(b); return b; };
      btn("All sources (" + srcs.length + ")", () => { all.open = true; all.scrollIntoView({ behavior: "smooth", block: "start" }); });
      const md = reportMarkdown(it.question, r);
      const dl = h("a", "btn btn-ghost btn-small", "Download .md"); dl.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
      dl.download = ((it.question || r.topic || "research").replace(/[^a-z0-9]+/gi, "-").slice(0, 50) || "research") + ".md";
      acts.appendChild(dl);
      const st = h("div", "");
      if (r.depth !== "deep") { const deeper = btn("Dig deeper", () => askResearch(it.question, "deep", x.chat.id, st, deeper)); }
      if (n === items.length - 1) btn("Save to what she knows", async () => { const sv = await pageAction({ action: "save_research" }); if (sv.ok) toast("Saved: " + (sv.topic || "research")); else if (sv.error) toast(sv.error); });
      doc.append(acts, st);
      sec.appendChild(doc);
      box.appendChild(sec);
    });
    const ask = h("div", "rt-compose");
    const inp = h("input", "pinput"); inp.placeholder = "Ask a follow-up in this thread"; inp.maxLength = 300;
    inp.setAttribute("aria-label", "Ask a follow-up in this research thread");
    const seg = depthPicker();
    const go = h("button", "btn btn-primary btn-small", "Ask"); go.type = "button";
    const status = h("div", "");
    const start = () => { const q = inp.value.trim(); if (!q) return inp.focus(); askResearch(q, seg.value, x.chat.id, status, go); };
    go.addEventListener("click", start); inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); start(); } });
    const row = h("div", "research-go"); row.append(seg, go);
    ask.append(inp, row, status);
    box.appendChild(ask);
  }

  function renderWork(d) {
    const B = window.AlluraBlocks;
    const box = $("page-content");
    const again = () => { subTab.Work = "Planning"; renderPage("Work"); };
    const ctx = { act: pageAction, removable: true, planChanged: () => { planCache = null; } };
    const titleOf = (n) => n === "saved" ? "Saved for later" : n.charAt(0).toUpperCase() + n.slice(1) + (/list$/i.test(n) ? "" : " list");
    const rows = (items) => items.slice().sort((a, b) => a.done - b.done)
      .map((i) => ({ id: i.id, text: i.text, done: !!i.done, note: [i.due ? "Due " + i.due : "", i.price, i.where].filter(Boolean).join(" · ") }));
    const head = (title, right) => {
      const hd = h("div", "work-head"); hd.appendChild(h("h2", "", title));
      if (right) hd.appendChild(right);
      box.appendChild(hd);
    };
    const stack = () => { const s = h("div", "work-stack"); box.appendChild(s); return s; };
    const put = (where, block) => { const n = B ? B.draw(block, ctx) : null; if (n) where.appendChild(n); return n; };
    const addLine = (placeholder, onAdd) => {
      const line = h("div", "field-inline work-add"); const inp = h("input", ""); inp.placeholder = placeholder; inp.maxLength = 500;
      const go = h("button", "btn btn-primary btn-small", "Add"); go.type = "button";
      const send = async () => { const t = inp.value.trim(); if (!t) return inp.focus(); go.disabled = true; await onAdd(t, inp); go.disabled = false; };
      go.addEventListener("click", send);
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); send(); } });
      line.append(inp, go); return line;
    };
    const after = (r) => { if (r && r.ok !== false) again(); else if (r && r.error) toast(r.error); };
    if (!B) { emptyNote(section("Work"), partsNote()); return; }

    const lists = (d.lists || []).filter((l) => l.items && l.items.length);
    const open = (xs) => (xs || []).filter((i) => !i.done);
    const left = lists.filter((l) => l.name !== "saved").reduce((n, l) => n + open(l.items).length, 0);
    const now = Date.now() / 1000;
    const soon = open(d.reminders).filter((r) => !r.due_at || r.due_at > now - 3600);
    put(stack(), { type: "stat_tiles", data: { items: [
      { label: "Left on lists", value: String(left) }, { label: "Open tasks", value: String(open(d.tasks).length) },
      { label: "Goals", value: String(open(d.goals).length) }, { label: "Reminders", value: String(soon.length) }] } });

    const live = (d.projects || []).filter((p) => !p.done);
    if (live.length) {
      head("Projects", (() => { const b = h("button", "btn btn-ghost btn-small", "All projects"); b.type = "button";
        b.addEventListener("click", () => { subTab.Work = "Projects"; renderPage("Work"); }); return b; })());
      const ps = stack();
      for (const p of live) {

        const ths = p.threads || [], busy = ths.find((x) => x.state === "working");
        const pill = put(ps, { type: "task_header", data: { title: p.name, done: ths.filter((x) => x.state === "done").length, total: ths.length } });
        if (pill) {
          const next = busy ? "Working: " + busy.title : ths[0] ? "Last: " + ths[0].title : "";
          pill.classList.add("proj-pill"); pill.setAttribute("role", "button"); pill.tabIndex = 0;
          pill.title = next || "No jobs yet";
          if (next) pill.appendChild(h("span", "proj-next", next));
          pill.addEventListener("click", () => openProjectChat(p));
          pill.addEventListener("keydown", (e) => { if (e.key === "Enter") openProjectChat(p); });
        }
      }
    }

    head("Coming up");
    const up = stack();
    if (soon.length) {
      const items = soon.slice().sort((a, b) => (a.due_at || 9e12) - (b.due_at || 9e12)).slice(0, 10)
        .map((r) => ({ title: r.text, badge: whenBadge(r), tone: "accent" }));
      put(up, { type: "timeline", data: { items } });
    } else emptyNote(up, "No reminders. Tell Allura “remind me tomorrow at 9 to call the vet”.");

    head("Lists");
    const ls = stack();
    for (const l of lists) {
      const n = put(ls, { type: "checklist", data: { title: titleOf(l.name), items: rows(l.items), live: "planner" } });
      if (n && l.name !== "saved") n.appendChild(addLine("Add to " + titleOf(l.name).toLowerCase(), async (t) =>
        after(await pageAction({ action: "add_list_item", name: l.name, text: t }))));
    }
    const nw = h("div", "blk blk-check");
    nw.appendChild(h("div", "blk-title", lists.length ? "New list" : "Start a list"));
    if (!lists.length) nw.appendChild(h("p", "muted small", "Make one here, or tell Allura “add milk to my grocery list”."));
    const nameInp = h("input", "pinput"); nameInp.placeholder = "List name (Grocery, Target, Packing…)"; nameInp.maxLength = 40;
    nw.appendChild(nameInp);
    nw.appendChild(addLine("First items (milk, eggs, bread)", async (t) => {
      const name = nameInp.value.trim(); if (!name) { nameInp.focus(); return; }
      after(await pageAction({ action: "add_list_item", name, text: t }));
    }));
    ls.appendChild(nw);

    for (const [title, kind, items, ph] of [["To-do", "task", d.tasks, "Add a task"], ["Goals", "goal", d.goals, "Add a goal"]]) {
      const st = stack();
      const all = items || [];
      const recent = open(all).concat(all.filter((i) => i.done).slice(-5));
      const n = recent.length ? put(st, { type: "progress", data: { title: title, steps: rows(recent), live: "planner" } })
                              : (() => { const e = h("div", "blk blk-check"); e.appendChild(h("div", "blk-title", title)); st.appendChild(e); return e; })();
      if (!recent.length) n.appendChild(h("p", "muted small", kind === "task" ? "Nothing to do yet." : "No goals yet."));
      n.appendChild(addLine(ph, async (t) => after(await pageAction({ action: "add_plan_item", kind, text: t }))));
    }
    head("Add a reminder");
    const rm = h("div", "blk blk-check");
    rm.appendChild(addLine("Call mom tomorrow at 5", async (t) => after(await pageAction({ action: "add_plan_item", kind: "reminder", text: t }))));
    stack().appendChild(rm);
  }

  function whenBadge(r) {
    if (!r.due_at) return (r.due || "").slice(0, 24);
    const w = new Date(r.due_at * 1000), n = new Date();
    const hour = w.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(":00", "");
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((day(w) - day(n)) / 86400000);
    if (days === 0) return "Today " + hour;
    if (days === 1) return "Tomorrow " + hour;
    if (days > 1 && days < 7) return w.toLocaleDateString([], { weekday: "short" }) + " " + hour;
    return w.toLocaleDateString([], { month: "short", day: "numeric" });
  }

  function renderLearning(d) {
    const st = d.status || {};
    const stats = h("div", "stats");
    for (const [n, label] of [[st.knowledge_entries || 0, "Persistent knowledge"], [d.web_enabled ? "On" : "Off", "Web research"]]) {
      const s = h("div", "stat"); s.append(h("b", "", n), h("span", "", label)); stats.appendChild(s);
    }
    $("page-content").appendChild(stats);
    const kn = section("Persistent knowledge");
    if (!(d.knowledge || []).length) emptyNote(kn, "Nothing is currently being learned.");
    for (const k of d.knowledge || []) {
      const row = h("div", "row"); const g = h("div", "grow");
      g.append(h("div", "", k.topic), h("div", "k", k.summary),
               h("div", "k", "Confidence " + Math.round((k.confidence || 0) * 100) + "% · " + (k.sources || []).length + " sources · " + when(k.created_at)));
      row.appendChild(g); kn.appendChild(row);
    }
  }

  var netView = null;
  function renderNetwork(d) {
    const box = $("page-content");
    if (netView) { netView.destroy(); netView = null; }
    if (!window.AlluraNet) { emptyNote(section("Network"), partsNote()); return; }
    const graph = AlluraNet.build(d);
    const count = (k) => graph.nodes.filter((n) => n.kind === k).length;
    const tiles = window.AlluraBlocks && AlluraBlocks.draw({ type: "stat_tiles", data: { items: [
      { label: "Remembered", value: String(count("memory")) }, { label: "Learned", value: String(count("learned")) },
      { label: "Talked about", value: String(count("topic")) }, { label: "Connections", value: String(graph.crosses) }] } }, {});
    if (tiles) box.appendChild(tiles);
    if (graph.nodes.length < 3) {
      emptyNote(section("Nothing here yet"), "As you chat, Allura's memories, research and topics show up here as a map, joined where they share a subject.");
      return;
    }
    const legend = h("div", "net-legend");
    for (const [k, t] of [["memory", "Remembered"], ["learned", "Learned"], ["topic", "Talked about"], ["cross", "Shared subject"]]) {
      const i = h("span", "net-key net-" + k); i.appendChild(h("i", "")); i.appendChild(document.createTextNode(t)); legend.appendChild(i);
    }
    box.appendChild(legend);
    const detail = h("div", "pcard net-detail");
    const hint = () => { detail.textContent = ""; detail.appendChild(h("p", "muted small", "Tap a dot to see it. Drag dots to move them, drag the map to look around, pinch to zoom.")); };
    netView = AlluraNet.draw(box, graph, { onPick: (n) => {
      if (!n) return hint();
      detail.textContent = "";
      const kindName = { memory: "Remembered", learned: "Learned from research", topic: "Talked about", hub: "Group" }[n.kind] || "";
      detail.append(h("div", "k", kindName), h("h3", "net-title", n.title || n.label));
      if (n.text) detail.appendChild(h("p", "", n.text));
      if (n.kind === "learned" && n.data) detail.appendChild(h("div", "k", "Confidence " + Math.round((n.data.confidence || 0) * 100) + "% · "
        + (n.data.sources || []).length + " sources · " + when(n.data.created_at)));
      if (n.kind === "memory" && n.data && n.data.created_at) detail.appendChild(h("div", "k", "Saved " + when(n.data.created_at)));
      const near = [...n.nb].filter((x) => x.kind !== "core" && x.kind !== "hub");
      if (near.length) {
        detail.appendChild(h("div", "k net-near-label", n.kind === "hub" ? "In this group" : "Connected to"));
        const row = h("div", "net-near");
        for (const x of near.slice(0, 12)) {
          const b = h("button", "chip", x.label); b.type = "button";
          b.addEventListener("click", () => netView && netView.select(x.id));
          row.appendChild(b);
        }
        detail.appendChild(row);
      }
      const acts = h("div", "net-acts");
      if (n.kind === "topic") {
        const b = h("button", "btn btn-ghost btn-small", "Open the conversation"); b.type = "button";
        b.addEventListener("click", () => openTopic(n.data.topic)); acts.appendChild(b);
      }
      if (n.kind === "memory") {
        const b = h("button", "btn btn-ghost btn-small", "Forget this"); b.type = "button";
        b.addEventListener("click", async () => {
          if ((await pageAction({ action: "forget_memory", id: n.data.id })).ok) { toast("Forgotten"); renderPage("Memory"); }
        });
        acts.appendChild(b);
      }
      if (acts.children.length) detail.appendChild(acts);
    } });
    hint();
    box.appendChild(detail);
  }

  let assetFilter = "All";
  const ASSET_KINDS = [["All", null], ["Drawings", "drawing"], ["Pictures", "picture"], ["Files", "file"],
                       ["Places", "place"], ["Links", "link"], ["Research", "research"]];
  const safeUrl = (u) => (typeof u === "string" && /^(https?:\/\/|\/api\/(image|file|asset)\/)/i.test(u)) ? u : "";
  async function openChatAt(a) {
    closeViewer();
    currentPage = "Chats"; show("chat");
    await openConversation(a.conversation_id);
  }
  function closeViewer() { const v = document.getElementById("asset-viewer"); if (v) v.remove(); }
  function drawingUrl(svg) { return URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })); }

  const picOf = (a) => safeUrl(a.src) || (a.svg ? drawingUrl(a.svg) : "");
  function viewAsset(a) {
    closeViewer();
    const ov = h("div", "asset-viewer"); ov.id = "asset-viewer"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", a.title);
    const panel = h("div", "asset-panel");
    const img = h("img", "asset-big"); img.alt = a.title;
    img.src = picOf(a);
    panel.append(img, h("div", "asset-big-title", a.title), h("div", "k", [a.credit, a.chat, when(a.at)].filter(Boolean).join(" · ")));

    const hist = a.history || [];
    if (hist.length > 1) {
      let at = hist.findIndex((v) => v.n === a.version); if (at < 0) at = hist.length - 1;
      const vbar = h("div", "asset-versions");
      const label = h("span", "k", "");
      const older = h("button", "btn btn-ghost btn-small", "Older"); older.type = "button";
      const newer = h("button", "btn btn-ghost btn-small", "Newer"); newer.type = "button";
      const use = h("button", "btn btn-ghost btn-small", "Use this version"); use.type = "button";
      const paint = () => {
        const v = hist[at]; img.src = picOf(v);
        label.textContent = "Version " + v.n + " of " + hist.length + (v.n === a.version ? " (shown in Assets)" : "");
        older.disabled = at === 0; newer.disabled = at === hist.length - 1; use.hidden = v.n === a.version;
      };
      older.addEventListener("click", () => { at = Math.max(0, at - 1); paint(); });
      newer.addEventListener("click", () => { at = Math.min(hist.length - 1, at + 1); paint(); });
      use.addEventListener("click", async () => {
        const r = await pageAction({ action: "asset_version", id: a.id, version: String(hist[at].n) });
        if (r.ok) { closeViewer(); toast("Now showing version " + hist[at].n); renderPage("Assets"); } else if (r.error) toast(r.error);
      });
      vbar.append(older, label, newer, use); panel.appendChild(vbar); paint();
    }
    const acts = h("div", "net-acts");
    const chat = h("button", "btn btn-primary btn-small", "Open the chat"); chat.type = "button";
    chat.addEventListener("click", () => openChatAt(a)); acts.appendChild(chat);
    if (safeUrl(a.url)) { const s = h("a", "btn btn-ghost btn-small", "Source"); s.href = safeUrl(a.url); s.target = "_blank"; s.rel = "noopener noreferrer"; acts.appendChild(s); }
    const x = h("button", "btn btn-ghost btn-small", "Close"); x.type = "button"; x.addEventListener("click", closeViewer); acts.appendChild(x);
    panel.appendChild(acts); ov.appendChild(panel);
    ov.addEventListener("click", (e) => { if (e.target === ov) closeViewer(); });
    document.body.appendChild(ov);
  }

  function moreButton3(a) {
    const b = h("button", "asset-dots", "•••"); b.type = "button"; b.setAttribute("aria-label", "More for " + a.title);
    b.addEventListener("click", (e) => { e.stopPropagation(); assetMenu(a); });
    return b;
  }
  function sheet(title) {
    closeViewer();
    const ov = h("div", "asset-viewer"); ov.id = "asset-viewer"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", title);
    const panel = h("div", "asset-panel thread-sheet"); panel.appendChild(h("div", "asset-big-title", title));
    ov.appendChild(panel); ov.addEventListener("click", (e) => { if (e.target === ov) closeViewer(); });
    document.body.appendChild(ov);
    const close = h("button", "btn btn-ghost btn-small", "Close"); close.type = "button"; close.addEventListener("click", closeViewer);
    return { panel, done: () => panel.appendChild(close) };
  }
  function assetMenu(a) {
    const { panel, done } = sheet(a.title);
    const list = h("div", "thread-list");
    const opt = (t, d, fn) => { const b = h("button", "thread-row"); b.type = "button"; b.append(h("span", "t", t), h("span", "d", d)); b.addEventListener("click", fn); list.appendChild(b); };
    opt("Save for later", "Goes on your Saved list", async () => {
      const url = /^https?:\/\//.test(a.url || "") ? a.url : "";
      const r = await pageAction({ action: "save_item", name: a.title.slice(0, 120), url, where: a.chat || "" });
      closeViewer(); if (r.ok) toast("Saved for later"); else if (r.error) toast(r.error);
    });
    if (a.id) {
      opt("Rename", a.title, () => renameAsset(a));
      opt("Delete", "Only from Assets: the chat keeps it. You can restore it for 30 days", async () => {
        const r = await pageAction({ action: "asset_delete", id: a.id });
        closeViewer(); if (r.ok) { toast("Deleted. Restore it from Recently deleted"); renderPage("Assets"); } else if (r.error) toast(r.error);
      });
    }
    opt("Send to a chat", "One of your chats", () => pickTarget(a, "chat"));
    opt("Send to a project", "Lands in that project's chat", () => pickTarget(a, "project"));
    opt("Open the chat it came from", a.chat || "", () => openChatAt(a));
    panel.appendChild(list); done();
  }
  function renameAsset(a) {
    const { panel, done } = sheet("Rename");
    const inp = h("input", "input"); inp.type = "text"; inp.maxLength = 120; inp.value = a.title; inp.setAttribute("aria-label", "New name");
    const save = h("button", "btn btn-primary btn-small", "Save"); save.type = "button";
    const go = async () => {
      const title = inp.value.trim(); if (!title) return;
      const r = await pageAction({ action: "asset_rename", id: a.id, title });
      closeViewer(); if (r.ok) { toast("Renamed"); renderPage("Assets"); } else if (r.error) toast(r.error);
    };
    save.addEventListener("click", go);
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    const row = h("div", "net-acts"); row.appendChild(save);
    panel.append(inp, row); done(); setTimeout(() => { inp.focus(); inp.select(); }, 30);
  }
  function deletedSheet(list) {
    const { panel, done } = sheet("Recently deleted");
    panel.appendChild(h("p", "muted small", "Deleted items stay here for 30 days. Your chats still have them."));
    const box = h("div", "thread-list");
    for (const a of list) {
      const b = h("button", "thread-row"); b.type = "button";
      const left = Math.max(0, Math.ceil(30 - (Date.now() / 1000 - (a.deleted_at || 0)) / 86400));
      b.append(h("span", "t", a.title), h("span", "d", "Restore · " + left + (left === 1 ? " day left" : " days left")));
      b.addEventListener("click", async () => {
        const r = await pageAction({ action: "asset_restore", id: a.id });
        closeViewer(); if (r.ok) { toast("Restored"); renderPage("Assets"); } else if (r.error) toast(r.error);
      });
      box.appendChild(b);
    }
    panel.appendChild(box); done();
  }
  async function pickTarget(a, kind) {
    const { panel, done } = sheet(kind === "project" ? "Send to which project?" : "Send to which chat?");
    const list = h("div", "thread-list"); panel.appendChild(list);
    const send = async (to, name, label) => {
      const r = await pageAction({ action: "forward_asset", message_id: a.message_id, to, name, title: a.title });
      closeViewer(); if (r.ok) toast("Sent to " + label); else if (r.error) toast(r.error);
    };
    if (kind === "chat") {
      const chats = (state.conversations || []).filter((c) => c.id !== a.conversation_id).slice(0, 20);
      if (!chats.length) list.appendChild(h("p", "muted small", "No other chats yet."));
      for (const c of chats) {
        const b = h("button", "thread-row"); b.type = "button"; b.append(h("span", "t", c.title || "New chat"), h("span", "d", when(c.updated_at)));
        b.addEventListener("click", () => send(c.id, "", c.title || "the chat")); list.appendChild(b);
      }
    } else {
      list.appendChild(h("p", "muted small", "Loading…"));
      let d = null; try { d = await api("/api/pages/planning"); } catch (e) {   }
      list.textContent = "";
      const ps = ((d && d.projects) || []).filter((p) => !p.done);
      if (!ps.length) list.appendChild(h("p", "muted small", "No projects yet. Start one in Work, then Projects."));
      for (const p of ps) {
        const b = h("button", "thread-row"); b.type = "button";
        b.append(h("span", "t", p.name), h("span", "d", p.steps.filter((s) => s.done).length + "/" + p.steps.length + " steps"));
        b.addEventListener("click", () => send("project:" + p.id, p.name, p.name)); list.appendChild(b);
      }
    }
    done();
  }
  let assetOrigin = "All";
  const ASSET_ORIGINS = [["All", null], ["Uploaded", "uploaded"], ["Created", "created"], ["Saved", "saved"]];
  function renderAssets(d) {
    const box = $("page-content");
    const everything = d.assets || [];
    const wantOrigin = (ASSET_ORIGINS.find((o) => o[0] === assetOrigin) || ASSET_ORIGINS[0])[1];
    const all = wantOrigin ? everything.filter((a) => a.origin === wantOrigin) : everything;
    const gone = d.deleted || [];
    const trash = () => {
      if (!gone.length) return;
      const b = h("button", "btn btn-ghost btn-small asset-more", "Recently deleted (" + gone.length + ")"); b.type = "button";
      b.addEventListener("click", () => deletedSheet(gone)); box.appendChild(b);
    };
    const n = (k) => all.filter((a) => a.kind === k).length;
    const tiles = window.AlluraBlocks && AlluraBlocks.draw({ type: "stat_tiles", data: { items: [
      { label: "Drawings", value: String(n("drawing")) }, { label: "Pictures", value: String(n("picture")) },
      { label: "Files", value: String(n("file")) }, { label: "Research", value: String(n("research")) }] } }, {});
    if (tiles) box.appendChild(tiles);
    if (everything.length) {
      const oc = h("div", "asset-chips asset-origins");
      for (const [label, o] of ASSET_ORIGINS) {
        const c = o ? everything.filter((a) => a.origin === o).length : everything.length;
        if (o && !c) continue;
        const b = h("button", "chip", label + " " + c); b.type = "button";
        b.setAttribute("aria-pressed", assetOrigin === label ? "true" : "false");
        b.addEventListener("click", () => { assetOrigin = label; assetFilter = "All"; renderPage("Assets"); });
        oc.appendChild(b);
      }
      box.appendChild(oc);
    }

    const parts = d.parts || [];
    if (parts.length && (assetFilter === "All" || assetFilter === "Parts")) {
      box.appendChild(h("h2", "section-title", "Parts library (" + parts.length + ")"));
      const grid = h("div", "asset-grid parts-grid");
      for (const p of (assetFilter === "Parts" ? parts : parts.slice(0, 12))) {
        const t = h("button", "asset-tile part-tile"); t.type = "button"; t.setAttribute("aria-label", p.name);
        const im = h("img", ""); im.alt = ""; im.loading = "lazy";
        im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(p.svg || "");
        t.append(im, h("span", "asset-cap", p.name + (p.subject && p.subject !== p.name ? " · " + p.subject : "")));
        t.addEventListener("click", () => {
          const { panel, done } = sheet(p.name);
          const big = h("img", "part-big"); big.alt = p.name; big.src = im.src; panel.appendChild(big);
          const src = p.source || {};
          panel.appendChild(h("div", "muted tiny", (src.kind === "web" ? "From the web: " + (src.credit || "") + (src.license ? " · " + src.license : "")
                                                    : "From " + (src.credit || "your photo")) + " · part of " + (p.subject || "a drawing")));
          const del = h("button", "btn btn-ghost btn-small", "Remove from the library"); del.type = "button";
          del.addEventListener("click", async () => { const r = await pageAction({ action: "part_remove", id: p.id }); done(); if (r.ok) { toast("Removed"); renderPage("Assets"); } else if (r.error) toast(r.error); });
          panel.appendChild(del);
        });
        grid.appendChild(t);
      }
      box.appendChild(grid);
      if (assetFilter !== "Parts" && parts.length > 12) {
        const b = h("button", "btn btn-ghost btn-small asset-more", "See all " + parts.length + " parts"); b.type = "button";
        b.addEventListener("click", () => { assetFilter = "Parts"; renderPage("Assets"); }); box.appendChild(b);
      }
      if (assetFilter === "Parts") { const b = h("button", "btn btn-ghost btn-small asset-more", "Back to everything"); b.type = "button"; b.addEventListener("click", () => { assetFilter = "All"; renderPage("Assets"); }); box.appendChild(b); return; }
    }
    if (!all.length) {
      emptyNote(section("Nothing here yet"), everything.length ? "Nothing " + assetOrigin.toLowerCase() + " yet." :
        "Drawings, pictures, files, places and research from your chats show up here. Try “draw me a fish in space”.");
      trash();
      return;
    }
    const chips = h("div", "asset-chips");
    for (const [label, kind] of ASSET_KINDS) {
      if (kind && !n(kind)) continue;
      const b = h("button", "chip", label + (kind ? " " + n(kind) : "")); b.type = "button";
      b.setAttribute("aria-pressed", assetFilter === label ? "true" : "false");
      b.addEventListener("click", () => { assetFilter = label; renderPage("Assets"); });
      chips.appendChild(b);
    }
    box.appendChild(chips);
    const want = (ASSET_KINDS.find((k) => k[0] === assetFilter) || ASSET_KINDS[0])[1];
    const one = !!want;
    const pick = (k, cap) => { const xs = all.filter((a) => a.kind === k); return one ? xs : xs.slice(0, cap); };
    const more = (k, label, shown) => {
      if (one || n(k) <= shown) return null;
      const b = h("button", "btn btn-ghost btn-small asset-more", "See all " + n(k) + " " + label.toLowerCase()); b.type = "button";
      b.addEventListener("click", () => { assetFilter = label; renderPage("Assets"); });
      return b;
    };
    const head = (t) => box.appendChild(h("h2", "section-title", t));

    for (const [k, label, cap] of [["drawing", "Drawings", 6], ["picture", "Pictures", 6]]) {
      if (want && want !== k) continue;
      const xs = pick(k, cap); if (!xs.length) continue;
      head(label);
      const grid = h("div", "asset-grid");
      for (const a of xs) {
        const t = h("button", "asset-tile"); t.type = "button"; t.setAttribute("aria-label", a.title);
        const im = h("img", ""); im.loading = "lazy"; im.alt = "";
        im.src = picOf(a);
        im.addEventListener("error", () => { t.classList.add("gone"); im.remove(); t.prepend(h("span", "asset-gone", "Picture expired")); });
        t.append(im, h("span", "asset-cap", a.title + (a.versions > 1 ? " · v" + a.version : "")));
        t.addEventListener("click", () => viewAsset(a));
        const cell = h("div", "asset-cell"); cell.append(t, moreButton3(a));
        grid.appendChild(cell);
      }
      box.appendChild(grid);
      const m = more(k, label, cap); if (m) box.appendChild(m);
    }

    const rowsOf = (k, label, cap, fill) => {
      if (want && want !== k) return;
      const xs = pick(k, cap); if (!xs.length) return;
      head(label);
      const card = h("div", "pcard");
      for (const a of xs) {
        const row = h("div", "row asset-row"); const g = h("div", "grow");
        g.appendChild(h("div", "", a.title));
        fill(a, g, row);
        g.appendChild(h("div", "k", [a.chat, when(a.at)].filter(Boolean).join(" · ")));
        row.prepend(g);
        row.appendChild(moreButton3(a));
        card.appendChild(row);
      }
      box.appendChild(card);
      const m = more(k, label, cap); if (m) box.appendChild(m);
    };
    const link = (u, text) => { const a = h("a", "asset-link", text); a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer"; return a; };
    rowsOf("file", "Files", 6, (a, g, row) => {
      g.appendChild(h("div", "k", [a.type || (a.title.split(".").pop() || "").toUpperCase(), a.size ? Math.max(1, Math.round(a.size / 1024)) + " KB" : "",
                                   a.mine ? "You sent it" : "Allura made it"].filter(Boolean).join(" · ")));
      if (safeUrl(a.url)) { const dl = link(safeUrl(a.url), "Download"); dl.removeAttribute("target"); dl.setAttribute("download", ""); row.appendChild(dl); }
    });
    rowsOf("place", "Places", 4, (a, g) => {
      for (const i of (a.items || []).slice(0, 3)) g.appendChild(h("div", "k", i.name + (i.address ? " · " + i.address : "")));
      if (safeUrl(a.url)) g.appendChild(link(safeUrl(a.url), "Map"));
    });
    rowsOf("link", "Links", 4, (a, g) => {
      for (const i of (a.items || []).slice(0, 3)) {
        if (safeUrl(i.url)) g.appendChild(link(safeUrl(i.url), (i.name || i.url).slice(0, 70) + (i.price ? " · " + i.price : "")));
      }
      if (!(a.items || []).length && safeUrl(a.url)) g.appendChild(link(safeUrl(a.url), "Open"));
    });
    rowsOf("research", "Research", 8, (a, g) => {
      g.appendChild(h("div", "k", (a.sources || 0) + (a.sources === 1 ? " source" : " sources")));
    });
    trash();
  }

  const THEMES = [
    { name: "Allura Violet", desc: "The original Allura look. Dark, violet, soft.", bg: "#0B0914", panel: "#161227", a: "#8C6CFF", b: "#1D1733", light: false, mode: "dark" },
    { name: "Midnight", desc: "Deep blue night with periwinkle accents.", bg: "#070912", panel: "#10152A", a: "#6F82FF", b: "#161D38", light: false, mode: "dark" },
    { name: "OLED", desc: "True black panels with Allura's violet, easy on OLED screens.", bg: "#000000", panel: "#050308", a: "#8C6CFF", b: "#120E1E", light: false, mode: "dark" },
    { name: "Allura Light", desc: "Pastel purple, white and turquoise, with the same soft glow.", bg: "#F7F4FF", panel: "#FFFFFF", a: "#8B6CF0", b: "#F3EEFF", light: true, mode: "light" },
    { name: "Midnight Light", desc: "Turquoise, baby blue and white. Bright and calm.", bg: "#F3FAFD", panel: "#FFFFFF", a: "#36B2CC", b: "#EDF7FB", light: true, mode: "light" },
    { name: "White OLED", desc: "Pure white panels with pastel purple, the OLED look in light.", bg: "#FFFFFF", panel: "#FFFFFF", a: "#A58BF5", b: "#FAF8FF", light: true, mode: "light" },
    { name: "Neon", desc: "Glowing neon-sign tubes on a dark wall. Allura lights up when she starts.", bg: "#07020F", panel: "#0E0520", a: "#B44CFF", b: "#160A2E", light: false, mode: "neon" },
  ];
  function renderThemes() {
    const grid = h("div", "theme-tiles"); grid.setAttribute("role", "radiogroup"); grid.setAttribute("aria-label", "Theme");
    const cur = prefs.theme || "Allura Violet";
    for (const t of THEMES) {
      const b = h("button", "theme-tile"); b.type = "button"; b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", t.name === cur ? "true" : "false"); b.style.background = t.panel;
      const mini = h("div", "mini"); mini.style.background = t.bg;
      const i1 = h("i"); i1.style.cssText = "left:10px;top:12px;width:40%;background:" + t.b;
      const i2 = h("i"); i2.style.cssText = "right:10px;top:32px;width:45%;background:" + t.a;
      const i3 = h("i"); i3.style.cssText = "left:10px;top:50px;width:55%;background:" + t.b;
      mini.append(i1, i2, i3);
      b.append(mini, h("div", "", t.name + (t.mode === "neon" ? "  ·  Neon" : t.light ? "  ·  Light" : "  ·  Dark")), h("div", "k muted tiny", t.desc));
      b.addEventListener("click", (ev) => {
        const apply = () => {
          prefs.theme = t.name === "Allura Violet" ? "" : t.name; savePrefs();
          if (prefs.theme) document.documentElement.dataset.theme = prefs.theme; else delete document.documentElement.dataset.theme;
          renderPage("Themes");
        };
        if (window.AlluraMotion) AlluraMotion.themeWash(ev, apply); else apply();
      });
      grid.appendChild(b);
    }
    $("page-content").appendChild(grid);
  }

  const PROFILE_KEYS = new Set(["user.name", "units", "location.home", "location.allow_ip_lookup"]);
  function renderProfile(d) {
    const top = section("");
    top.previousElementSibling.remove();
    const me = state.account || {};
    const head = h("div", "profile-head");
    const av = h("span", "avatar big", ((me.display_name || "?").trim()[0] || "?").toUpperCase());
    const who = h("div", "");
    who.append(h("div", "profile-name", me.display_name || ""), h("div", "muted small", me.owner ? "Owner of this PC" : "Account on this PC"));
    head.append(av, who);
    top.appendChild(head);
    renderSettings(d, "profile");
    const out = section("Account");
    const b = h("button", "btn btn-ghost", "Sign out"); b.type = "button";
    b.addEventListener("click", () => $("btn-signout").click());
    out.appendChild(b);
  }
  function renderSettings(d, only) {
    const v = d.values || {};
    const editable = new Set(d.editable || []);
    function row(card, label, help) {
      const r = h("div", "setting"); const l = h("div", ""); l.appendChild(h("div", "", label));
      if (help) l.appendChild(h("div", "muted tiny", help));
      r.appendChild(l); card.appendChild(r); return r;
    }
    async function set(key, value) {
      const r = await pageAction({ action: "set_setting", key, value });
      if (r.ok && r.applies !== "restart" && window.AlluraMotion) AlluraMotion.checkToast("Saved");
      else if (r.ok) toast(r.applies === "restart" ? "Saved. Takes effect when Allura next starts." : "Saved");
      return r.ok;
    }

    function skip(key) { return only === "profile" ? !PROFILE_KEYS.has(key) : PROFILE_KEYS.has(key); }
    if (only === "profile") {
      const you = section("You");
      text(you, "user.name", "Your name");
      choice(you, "units", "Units", [{ value: "imperial", label: "Imperial" }, { value: "metric", label: "Metric" }]);
      const where = section("Where you are");
      text(where, "location.home", "Home city");
      toggle(where, "location.allow_ip_lookup", "Approximate location from IP");
      return;
    }
    function readonly(r, text) { const x = h("div", "ro-value"); x.append(h("div", "", text), h("div", "pc-only", "Change on your PC")); r.appendChild(x); }
    function toggle(card, key, label, help) {
      if (skip(key)) return;
      const r = row(card, label, help);
      if (!editable.has(key)) return readonly(r, v[key] ? "On" : "Off");
      const sw = h("button", "switch"); sw.type = "button"; sw.setAttribute("role", "switch"); sw.setAttribute("aria-label", label);
      sw.appendChild(h("span")); sw.setAttribute("aria-checked", v[key] ? "true" : "false");
      sw.addEventListener("click", async () => { const nv = sw.getAttribute("aria-checked") !== "true"; if (await set(key, nv)) sw.setAttribute("aria-checked", nv ? "true" : "false"); });
      r.appendChild(sw);
    }
    function text(card, key, label, help) {
      if (skip(key)) return;
      const r = row(card, label, help);
      if (!editable.has(key)) return readonly(r, v[key] || "Not set");
      const inp = h("input", "pinput"); inp.value = v[key] || ""; inp.maxLength = 120; inp.style.maxWidth = "50%";
      inp.addEventListener("change", () => set(key, inp.value.trim()));
      r.appendChild(inp);
    }
    function number(card, key, label, help) {
      const r = row(card, label, help);
      if (!editable.has(key)) return readonly(r, String(v[key] || ""));
      const inp = h("input", "pinput short"); inp.type = "number"; inp.min = "1"; inp.max = "600"; inp.value = v[key] || ""; inp.inputMode = "numeric";
      inp.addEventListener("change", () => { const n = parseInt(inp.value, 10); if (n >= 1 && n <= 600) set(key, n); });
      r.appendChild(inp);
    }
    function choice(card, key, label, options, help) {
      if (skip(key)) return;
      const r = row(card, label, help);
      if (!editable.has(key)) { const o = options.find((x) => x.value === v[key]); return readonly(r, o ? o.label : (v[key] || "")); }
      const seg = h("div", "seg"); seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", label);
      for (const o of options) {
        const b = h("button", "", o.label); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", v[key] === o.value ? "true" : "false");
        b.addEventListener("click", async () => { if (await set(key, o.value)) { v[key] = o.value; for (const x of seg.children) x.setAttribute("aria-checked", x === b ? "true" : "false"); } });
        seg.appendChild(b);
      }
      r.appendChild(seg);
    }
    const gen = section("General");
    text(gen, "user.name", "Your name");
    choice(gen, "units", "Units", [{ value: "imperial", label: "Imperial" }, { value: "metric", label: "Metric" }]);
    toggle(gen, "brief.enabled", "Morning brief", "Each morning she posts your weather, reminders and headlines in the chat. You can still ask for it any time.");
    const loc = section("Location & privacy");
    text(loc, "location.home", "Home city");
    toggle(loc, "location.allow_ip_lookup", "Approximate location from IP");
    const res = section("Research");
    toggle(res, "research.enable_web", "Use the web for research");
    number(res, "research.max_fetch_pages", "Pages read in deep research");
    number(res, "research.timeout_seconds", "Web timeout (seconds)");
    text(res, "research.searxng_url", "Extra search: SearXNG address");
    readonly(row(res, "Extra search: Brave API key"), (d.secrets || {})["research.brave_api_key"] ? "Set" : "Not set");
    readonly(row(res, "Backup search: Tavily API key"), (d.secrets || {})["research.tavily_api_key"] ? "Set (enter it on the PC)" : "Not set (enter it on the PC)");
    const voice = section("Voice (on your PC)");
    toggle(voice, "voice.enabled", "Enable voice");
    const ai = section("AI");
    const models = d.voice_models || [];
    if (editable.has("model.voice") && models.length > 1) {
      const r = row(ai, "Voice model", "Which language model is Allura's voice. Takes effect when Allura next starts.");
      const sel = h("select", "pinput"); sel.style.maxWidth = "55%";
      const adv = d.advice || {}, fits = adv.fits || {};
      for (const m of models) { const o = h("option", "", m.label + (fits[m.value] ? " \u00b7 " + fits[m.value] : "")); o.value = m.value; sel.appendChild(o); }
      sel.value = v["model.voice"] || "SmolLM2";
      sel.addEventListener("change", () => set("model.voice", sel.value));
      r.appendChild(sel);
      if (adv.best_label) row(ai, "Best for this PC: " + adv.best_label, adv.pc + ". Voices up to about " + adv.largest_gb + " GB run well here. You can pick any of them.");
    } else readonly(row(ai, "Voice model"), v["model.voice"] || "SmolLM2");
    readonly(row(ai, "Language model"), d.model || "Unknown");
    const link = section("Allura Link");
    toggle(link, "link.enabled", "Allura Link");
    toggle(link, "link.require_device_approval", "New devices need approval on the PC");
    readonly(row(link, "Accounts and devices"), "Settings → Accounts");

    for (const card of [...$("page-content").querySelectorAll(".pcard")]) {
      if (!card.children.length) { const t = card.previousElementSibling; if (t && t.matches("h2.section-title")) t.remove(); card.remove(); }
    }
  }

  function renderAbout(d) {
    const card = section("Allura");
    for (const [k, val] of [["Version", d.version || "Unknown"], ["Language model", d.model || "Unknown"],
                            ["Status", d.online ? "Running on your PC" : "Not running"], ["Signed in as", (state.account || {}).display_name || ""]]) {
      const r = h("div", "setting"); r.append(h("div", "", k), h("div", "ro-value", val)); card.appendChild(r);
    }
    const rep = h("button", "btn btn-small", "Report an issue"); rep.type = "button"; rep.addEventListener("click", () => reportNote(0));
    const acts = h("div", "net-acts"); acts.appendChild(rep); card.appendChild(acts);
    if ((d.departments || []).length) { const c = section("Departments"); const t = h("div", "tags"); for (const x of d.departments) t.appendChild(h("span", "", x)); c.appendChild(t); }
    if ((d.tools || []).length) { const c = section("Tools"); const t = h("div", "tags"); for (const x of d.tools) t.appendChild(h("span", "", x)); c.appendChild(t); }
    const lc = section("Allura Link");
    lc.appendChild(h("p", "muted small", "This phone talks only to your own PC over Tailscale. Your conversations and memories stay on your PC."));
  }
  $("btn-close-drawer").addEventListener("click", closeDrawer);
  $("scrim").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") closeDrawer(); });

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);

  async function loadVoice() {
    try { state.voice = await api("/api/voice"); } catch (e) { state.voice = { local_stt: false, allowed: false }; }
    const modes = [];
    if (state.voice.allowed && state.voice.local_stt && canRecord) modes.push("pc");
    if (state.voice.allowed && SR) modes.push("browser");
    if (!modes.includes(prefs.voiceMode)) prefs.voiceMode = modes[0] || "";
    $("btn-mic").hidden = modes.length === 0;
    $("row-voice-mode").hidden = modes.length < 2 && !modes.includes("browser");
    document.querySelectorAll("#seg-voice button").forEach((b) => {
      b.hidden = !modes.includes(b.dataset.mode);
      b.setAttribute("aria-checked", b.dataset.mode === prefs.voiceMode ? "true" : "false");
    });
    voiceHelp();
    $("sw-speak").setAttribute("aria-checked", prefs.speak ? "true" : "false");
    const tts = (state.voice && state.voice.tts) || {};
    if ($("btn-call")) $("btn-call").hidden = !(tts.available && modes.length);
    $("sw-speak").disabled = !tts.available && !("speechSynthesis" in window);
    $("speak-help").textContent = tts.available ? "Allura reads her replies out loud in her own voice."
      : "Uses this phone's built-in voice (Allura's own voice isn't installed on the PC).";
    const sel = $("sel-tts-voice");
    if (tts.available && sel) {
      sel.textContent = "";
      for (const v of tts.voices || []) { const o = document.createElement("option"); o.value = v.id; o.textContent = v.name; sel.appendChild(o); }
      sel.value = (tts.voices || []).some((v) => v.id === prefs.ttsVoice) ? prefs.ttsVoice : tts.default;
      $("row-tts-voice").hidden = false;
    } else if ($("row-tts-voice")) $("row-tts-voice").hidden = true;
    $("sw-motion").setAttribute("aria-checked", prefs.reduceMotion === true ? "false" : "true");
    if ($("sw-orb")) $("sw-orb").setAttribute("aria-checked", prefs.orbFlight === true ? "true" : "false");
  }

  function voiceHelp() {
    $("voice-mode-help").textContent = prefs.voiceMode === "pc"
      ? "Your voice is recorded here and turned into text by Allura on your PC (Vosk). Nothing goes to a third party."
      : "Uses your browser's speech recognition. On iPhone that's Apple's speech service, not Allura's.";
  }

  document.querySelectorAll("#seg-voice button").forEach((b) => b.addEventListener("click", () => {
    prefs.voiceMode = b.dataset.mode; savePrefs(); loadVoice();
  }));

  function sizeSeg() {
    document.querySelectorAll("#seg-size button").forEach((b) =>
      b.setAttribute("aria-checked", b.dataset.size === (prefs.size || "standard") ? "true" : "false"));
  }
  document.querySelectorAll("#seg-size button").forEach((b) => b.addEventListener("click", () => {
    prefs.size = b.dataset.size; savePrefs();
    document.documentElement.dataset.size = prefs.size;
    sizeSeg();
    if (window.AlluraMotion) AlluraMotion.checkToast("Saved");
  }));
  sizeSeg();
  $("sw-motion").addEventListener("click", () => {
    prefs.reduceMotion = !(prefs.reduceMotion === true); savePrefs();
    document.documentElement.classList.toggle("reduce-motion", prefs.reduceMotion);
    $("sw-motion").setAttribute("aria-checked", prefs.reduceMotion ? "false" : "true");
    if (window.AlluraMotion) AlluraMotion.checkToast("Saved");
  });

  if ($("sw-orb")) $("sw-orb").addEventListener("click", () => {
    prefs.orbFlight = !(prefs.orbFlight === true); savePrefs();
    document.documentElement.classList.toggle("no-orb", prefs.orbFlight !== true);
    $("sw-orb").setAttribute("aria-checked", prefs.orbFlight ? "true" : "false");
    if (window.AlluraMotion) AlluraMotion.checkToast("Saved");
  });

  if ($("btn-loc")) $("btn-loc").addEventListener("click", () => {
    const help = $("loc-help");
    if (!navigator.geolocation) { help.textContent = "This browser can't share location."; return; }
    help.textContent = "Asking your phone…";
    navigator.geolocation.getCurrentPosition(
      (p) => { help.textContent = "Location works (accurate to about " + Math.round(p.coords.accuracy || 0) + " m). Ask \"where am I?\"";
               reportGeo("ok", Math.round(p.coords.accuracy || 0)); },
      (e) => { help.textContent = geoHelp(e); reportGeo("error " + e.code, e.message); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });

  if ($("btn-restart")) $("btn-restart").addEventListener("click", async () => {
    const b = $("btn-restart");
    if (b.dataset.confirm !== "1") {
      b.dataset.confirm = "1"; b.textContent = "Tap again to restart";
      setTimeout(() => { if (b.dataset.confirm === "1") { b.dataset.confirm = ""; b.textContent = "Restart"; } }, 4000);
      return;
    }
    b.dataset.confirm = ""; b.disabled = true; b.textContent = "Restarting…";
    try {
      const r = await api("/api/restart", { method: "POST", json: {} });
      if (r && r.ok) { $("restart-help").textContent = "Restarting now. She'll be back in about a minute, and this page reconnects by itself."; }
      else { throw new Error((r && r.error) || "no"); }
    } catch (e) {
      b.disabled = false; b.textContent = "Restart";
      toast((e && e.message) || "Couldn't restart her just now.");
      return;
    }
    setTimeout(() => { b.disabled = false; b.textContent = "Restart"; }, 60000);
  });

  $("sw-speak").addEventListener("click", () => {
    prefs.speak = !prefs.speak; savePrefs();
    $("sw-speak").setAttribute("aria-checked", prefs.speak ? "true" : "false");
    unlockSpeech();
    if (!prefs.speak) stopSpeaking();
  });

  const ttsAudio = new Audio();
  ttsAudio.preload = "auto";
  const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
  let speechUnlocked = false, ttsQueue = [], ttsToken = 0;
  function unlockSpeech() {
    if (speechUnlocked || !prefs.speak) return;
    try { ttsAudio.src = SILENT; const p = ttsAudio.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {   }
    try { if ("speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch (e) {   }
    speechUnlocked = true;
  }
  document.addEventListener("click", unlockSpeech, { capture: true });

  function speakable(text) {
    return (text || "").split(/\n\s*\nSources:\n/)[0].replace(/```[\s\S]*?```/g, " ").replace(/https?:\/\/\S+/g, "")
      .replace(/[*_`#>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 1500);
  }
  function chunksOf(text) {
    const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [text];
    const out = []; let cur = "";
    for (const s of sentences) {

      if ((cur + s).length > (out.length ? 260 : 90) && cur) { out.push(cur.trim()); cur = ""; }
      if (!out.length && cur && /[.!?]["')\]]*\s*$/.test(cur) && cur.length > 24) { out.push(cur.trim()); cur = ""; }
      cur += s;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  const player = { key: "", pieces: [], idx: 0, paused: false, done: true, my: -1, wake: null, fetchChain: null,
                   played: 0, running: false, waiters: [] };
  const voiceCache = new Map();
  function wakePlayer() { const w = player.wake; player.wake = null; if (w) w(); }
  function settleWaiters() {
    player.waiters = player.waiters.filter((w) => {
      if (player.my !== ttsToken || player.idx >= w.n) { w.done(); return false; }
      return true;
    });
  }
  function cacheVoice(key, pieces) {
    if (!key || !pieces.length || pieces.some((p) => !p.url)) return;
    voiceCache.delete(key); voiceCache.set(key, pieces);
    while (voiceCache.size > 2) {
      const [old, ps] = voiceCache.entries().next().value;
      voiceCache.delete(old);
      if (old !== player.key) ps.forEach((p) => { try { URL.revokeObjectURL(p.url); } catch (e) {   } });
    }
  }
  function stopSpeaking() {
    ttsToken++; ttsQueue = [];
    try { ttsAudio.pause(); } catch (e) {   }
    try { if ("speechSynthesis" in window) speechSynthesis.cancel(); } catch (e) {   }
    if (!voiceCache.has(player.key)) player.pieces.forEach((p) => { if (p.url) { try { URL.revokeObjectURL(p.url); } catch (e) {   } } });
    Object.assign(player, { pieces: [], idx: 0, paused: false, done: true, key: "" });
    wakePlayer(); settleWaiters(); voiceBar.hide();
  }
  async function fetchVoice(piece, voice) {
    const res = await fetch("/api/tts", { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-Allura-CSRF": state.csrf || "" },
      body: JSON.stringify({ text: piece, voice }) });
    if (!res.ok) throw new Error("tts " + res.status);
    return URL.createObjectURL(await res.blob());
  }
  function playerStart(key) {
    stopSpeaking();
    Object.assign(player, { key, pieces: [], idx: 0, paused: false, done: false, my: ttsToken, played: 0,
                            fetchChain: Promise.resolve() });
    voiceBar.show();
  }
  function playerAdd(text, voice) {
    const my = player.my, piece = { text, url: null, dur: 0, at: 0 };

    piece.ready = player.fetchChain = player.fetchChain.then(async () => {
      if (my !== ttsToken) return;
      try { piece.url = await fetchVoice(text, voice); } catch (e) { piece.failed = true; }
      voiceBar.update();
    });
    player.pieces.push(piece);
    wakePlayer(); runPlayer();
  }
  function playerEnd() {
    player.done = true; wakePlayer();
    const my = player.my, key = player.key, pieces = player.pieces;
    player.fetchChain.then(() => { if (my === ttsToken) cacheVoice(key, pieces); });
  }
  function playPiece(p, my) {
    return new Promise((done) => {
      if (my !== ttsToken || !p.url) return done("gone");
      player.stopCurrent = (why) => { player.stopCurrent = null; done(why); };
      ttsAudio.onended = () => { p.dur = ttsAudio.duration || p.dur; p.at = 0; player.stopCurrent = null; done("ended"); };
      ttsAudio.onerror = () => { player.stopCurrent = null; done("ended"); };
      if (ttsAudio.src !== p.url) ttsAudio.src = p.url;
      if (window.AlluraCall && AlluraCall.active()) CallOrb.speaking(ttsAudio, p);
      try { if (p.at) ttsAudio.currentTime = p.at; } catch (e) {   }
      const pr = ttsAudio.play(); if (pr && pr.catch) pr.catch(() => { player.stopCurrent = null; done("ended"); });
    });
  }
  async function runPlayer() {
    if (player.running) return;
    player.running = true;
    const my = player.my;
    try {
      while (my === ttsToken) {
        if (player.idx >= player.pieces.length) {
          settleWaiters();
          if (player.done) break;
          voiceBar.update();
          await new Promise((r) => { player.wake = r; });
          continue;
        }
        if (player.paused) { voiceBar.update(); await new Promise((r) => { player.wake = r; }); continue; }
        const p = player.pieces[player.idx];
        if (!p.url && !p.failed) { voiceBar.update("loading"); await p.ready; continue; }
        if (p.failed) { player.idx++; continue; }
        voiceBar.update("playing");
        const why = await playPiece(p, my);
        if (why === "ended") { player.played += p.dur || 0; player.idx++; }
        else if (why === "skip") { p.at = 0; player.played += p.dur || 0; player.idx++; }
        settleWaiters();
      }
    } finally {
      player.running = false;
      if (my === ttsToken && player.done && player.idx >= player.pieces.length) setTimeout(() => {
        if (my === ttsToken && player.idx >= player.pieces.length) voiceBar.hide();
      }, 1200);
    }
  }

  function playerUntil(n) {
    return new Promise((done) => { player.waiters.push({ n, done }); settleWaiters(); });
  }
  const voiceCtl = {
    toggle() {
      if (player.paused) { player.paused = false; wakePlayer(); }
      else {
        player.paused = true;
        const p = player.pieces[player.idx];
        try { if (p) p.at = ttsAudio.currentTime || 0; ttsAudio.pause(); } catch (e) {   }
        if (player.stopCurrent) player.stopCurrent("paused");
      }
      voiceBar.update();
    },
    forward() {
      const p = player.pieces[player.idx];
      if (!p) return;
      try { ttsAudio.pause(); } catch (e) {   }
      if (player.stopCurrent) player.stopCurrent("skip");
      else { p.at = 0; player.idx = Math.min(player.idx + 1, player.pieces.length); wakePlayer(); }
    },
    back() {
      const p = player.pieces[player.idx];
      let at = 0; try { at = ttsAudio.currentTime || 0; } catch (e) {   }
      if (p) p.at = 0;
      if (at < 2 && player.idx > 0) { player.idx--; const q = player.pieces[player.idx]; player.played = Math.max(0, player.played - (q.dur || 0)); q.at = 0; }
      try { ttsAudio.pause(); } catch (e) {   }
      if (player.stopCurrent) player.stopCurrent("back");
      wakePlayer();
    },
    close() { stopSpeaking(); }
  };
  const voiceBar = (() => {
    let el = null, timer = null;
    function build() {
      el = document.createElement("div"); el.className = "voice-bar"; el.setAttribute("role", "region"); el.setAttribute("aria-label", "Allura speaking");
      el.innerHTML = '<span class="vb-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' +
        '<button type="button" class="vb-btn vb-back" aria-label="Back">⏮</button>' +
        '<button type="button" class="vb-btn vb-play" aria-label="Pause">⏸</button>' +
        '<button type="button" class="vb-btn vb-fwd" aria-label="Skip ahead">⏭</button>' +
        '<span class="vb-time">0:00</span><span class="vb-note"></span>' +
        '<button type="button" class="vb-btn vb-close" aria-label="Stop">✕</button>';
      el.querySelector(".vb-play").addEventListener("click", () => voiceCtl.toggle());
      el.querySelector(".vb-fwd").addEventListener("click", () => voiceCtl.forward());
      el.querySelector(".vb-back").addEventListener("click", () => voiceCtl.back());
      el.querySelector(".vb-close").addEventListener("click", () => voiceCtl.close());
      document.body.appendChild(el);
    }
    function secs() {
      let cur = 0; try { cur = player.paused ? ((player.pieces[player.idx] || {}).at || 0) : (ttsAudio.currentTime || 0); } catch (e) {   }
      const playing = player.pieces[player.idx] && player.pieces[player.idx].url;
      return player.played + (playing ? cur : 0);
    }
    function update(mode) {
      if (!el || el.hidden) return;
      const s = Math.max(0, Math.floor(secs()));
      el.querySelector(".vb-time").textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
      const play = el.querySelector(".vb-play");
      play.textContent = player.paused ? "▶" : "⏸"; play.setAttribute("aria-label", player.paused ? "Play" : "Pause");
      const left = player.pieces.filter((p) => !p.url && !p.failed).length;
      const loading = mode === "loading" || (!player.paused && player.pieces[player.idx] && !player.pieces[player.idx].url);
      el.classList.toggle("loading", !!loading); el.classList.toggle("paused", player.paused);
      el.querySelector(".vb-note").textContent = player.paused ? (left || !player.done ? "Paused, finishing her voice…" : "Paused") :
        loading ? "Getting her voice ready…" : "";
    }
    return {
      show() {
        media.set("playing");
        if (window.AlluraCall && AlluraCall.active()) return;
        if (!el) build();
        el.hidden = false; update();
        clearInterval(timer); timer = setInterval(() => update(), 500);
      },
      hide() { if (el) el.hidden = true; clearInterval(timer); timer = null; media.set("none"); },
      update(mode) { update(mode); if (player.pieces.length) media.set(player.paused ? "paused" : "playing"); }
    };
  })();

  const media = {
    on: "mediaSession" in navigator,
    last: "",
    set(state) {
      if (!this.on || state === this.last) return;
      this.last = state;
      try {
        if (state !== "none" && !this.ready) {
          this.ready = true;
          const ms = navigator.mediaSession;
          ms.setActionHandler("play", () => { if (player.paused) voiceCtl.toggle(); });
          ms.setActionHandler("pause", () => { if (!player.paused) voiceCtl.toggle(); });
          ms.setActionHandler("nexttrack", () => voiceCtl.forward());
          ms.setActionHandler("previoustrack", () => voiceCtl.back());
          try { ms.setActionHandler("stop", () => voiceCtl.close()); } catch (e) {   }
        }
        if (state !== "none") {
          const calling = !!(window.AlluraCall && AlluraCall.active());
          navigator.mediaSession.metadata = new MediaMetadata({
            title: calling ? "Call with Allura" : "Allura", artist: calling ? "On a call" : "Speaking",
            artwork: [{ src: "icon-192.png", sizes: "192x192", type: "image/png" },
                      { src: "icon-512.png", sizes: "512x512", type: "image/png" }] });
        }
        navigator.mediaSession.playbackState = state;
      } catch (e) {   }
    },
  };
  async function speak(text, voiceOverride) {
    const clean = speakable(text);
    if (!clean) return;
    const tts = (state.voice && state.voice.tts) || {};
    if (!tts.available) {
      stopSpeaking();
      if (!("speechSynthesis" in window)) return;
      try { const u = new SpeechSynthesisUtterance(clean); u.lang = navigator.language || "en-US"; speechSynthesis.speak(u); } catch (e) {   }
      return;
    }
    const voice = voiceOverride || prefs.ttsVoice || tts.default;
    const key = voice + "|" + clean;
    const cached = voiceCache.get(key);
    playerStart(key);
    if (cached) {

      player.pieces = cached.map((p) => Object.assign(p, { at: 0 }));
      player.done = true;
      runPlayer();
      return playerUntil(player.pieces.length);
    }
    const pieces = chunksOf(clean);
    pieces.forEach((pc) => playerAdd(pc, voice));
    playerEnd();
    return playerUntil(pieces.length);
  }

  const live = { id: null, said: 0, text: "" };
  function feedLive(id, text, final) {
    const tts = (state.voice && state.voice.tts) || {};
    if (!tts.available) return null;
    const voice = prefs.ttsVoice || tts.default;
    if (live.id !== id) {
      if (final) return null;
      Object.assign(live, { id, said: 0, text: "" });
      playerStart("live:" + id);
    }
    const clean = speakable(text);
    if (live.said && clean.slice(0, live.said) !== live.text.slice(0, live.said)) {
      return playerUntil(player.pieces.length);
    }
    let upto = clean.length;
    if (!final) {
      const ends = [...clean.matchAll(/[.!?]+["')\]]*(?=\s)/g)].map((m) => m.index + m[0].length);
      upto = ends.length ? ends[ends.length - 1] : 0;
      if (upto - live.said < (live.said ? 60 : 25)) return playerUntil(player.pieces.length);
    }
    const piece = clean.slice(live.said, upto).trim();
    live.said = Math.max(live.said, upto); live.text = clean;
    if (piece && player.key === "live:" + id) playerAdd(piece, voice);
    if (final && player.key === "live:" + id) { player.key = voice + "|" + clean; playerEnd(); }
    return playerUntil(player.pieces.length);
  }
  window.AlluraLive = feedLive;

  window.AlluraSpeak = (text) => { speechUnlocked = false; const was = prefs.speak; prefs.speak = true; unlockSpeech(); prefs.speak = was; speak(text); };
  if ($("sel-tts-voice")) $("sel-tts-voice").addEventListener("change", (e) => { prefs.ttsVoice = e.target.value; savePrefs(); });
  if ($("btn-tts-test")) $("btn-tts-test").addEventListener("click", () => {
    speechUnlocked = false; const was = prefs.speak; prefs.speak = true; unlockSpeech(); prefs.speak = was;
    speak("Hey" + (((state.account || {}).display_name || "").trim() ? " " + (state.account || {}).display_name.trim().split(/\s+/)[0] : "") + "! This is how I sound. Want me to read my replies to you like this?", $("sel-tts-voice").value);
  });

  let rec = null, recorder = null, chunks = [], stream = null, recTimer = null;
  $("btn-mic").addEventListener("click", () => {
    unlockSpeech();
    if (rec || recorder) return stopListening();
    if (prefs.voiceMode === "pc") return startRecording();
    return startRecognition();
  });
  $("btn-mic-stop").addEventListener("click", stopListening);

  function listeningUI(on, text) {
    $("listening").hidden = !on;
    $("btn-mic").classList.toggle("recording", on);
    if (text !== undefined) $("listening-text").textContent = text;
  }

  function micError(e) {
    const name = (e && (e.name || e.error)) || "";
    if (name === "NotAllowedError" || name === "not-allowed" || name === "service-not-allowed")
      toast("Microphone access was denied. You can allow it in your browser's settings, or keep typing.", 6000);
    else if (name === "NotFoundError" || name === "audio-capture") toast("No microphone was found.");
    else if (name === "network") toast("Speech recognition needs a connection. You can keep typing.");
    else if (name !== "no-speech" && name !== "aborted") toast("Voice input stopped working. You can keep typing.");
  }

  function startRecognition() {
    if (!SR) return toast("This browser doesn't support speech recognition. You can keep typing.");
    rec = new SR();
    rec.lang = navigator.language || "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    let finalText = "";
    rec.onresult = (ev) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) finalText += ev.results[i][0].transcript;
        else interim += ev.results[i][0].transcript;
      }
      listeningUI(true, (finalText + interim).trim() || "Listening…");
    };
    rec.onerror = (ev) => { micError(ev); };
    rec.onend = () => {
      rec = null;
      listeningUI(false);
      if (finalText.trim()) send(finalText);
    };
    try { rec.start(); listeningUI(true, "Listening…"); }
    catch (e) { rec = null; micError(e); }
  }

  async function startRecording() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch (e) { micError(e); return; }
    chunks = [];
    try { recorder = new MediaRecorder(stream); } catch (e) { stopStream(); toast("Recording isn't supported here."); return; }
    recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
    recorder.onstop = async () => {
      const blob = new Blob(chunks, { type: recorder.mimeType || "audio/mp4" });
      recorder = null;
      stopStream();
      listeningUI(true, "Turning that into text on your PC…");
      try {
        const pcm = await toPcm16(blob, 16000);
        const res = await fetch("/api/voice/transcribe", {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/octet-stream", "X-Sample-Rate": "16000", "X-Allura-CSRF": state.csrf },
          body: pcm,
        });
        const out = await res.json().catch(() => ({}));
        listeningUI(false);
        if (out.ok && out.text) send(out.text);
        else toast(out.error ? "Couldn't make that out (" + out.error + ")." : "Couldn't make that out.");
      } catch (e) {
        listeningUI(false);
        toast("Voice didn't go through. You can keep typing.");
      }
    };
    recorder.start();
    listeningUI(true, "Listening… tap Done when you're finished");
    clearTimeout(recTimer);
    recTimer = setTimeout(stopListening, 60000);
  }

  function stopStream() { if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; } }

  function stopListening() {
    clearTimeout(recTimer);
    if (rec) { try { rec.stop(); } catch (e) {   } }
    if (recorder && recorder.state !== "inactive") recorder.stop();
    else if (!rec) listeningUI(false);
  }

  async function toPcm16(blob, rate) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    const buf = await new Promise((res, rej) => blob.arrayBuffer().then((ab) => ctx.decodeAudioData(ab, res, rej)));
    ctx.close && ctx.close();
    const frames = Math.ceil(buf.duration * rate);
    const off = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, frames, rate);
    const src = off.createBufferSource();
    src.buffer = buf; src.connect(off.destination); src.start();
    const out = await off.startRendering();
    const f = out.getChannelData(0);
    const pcm = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) { const s = Math.max(-1, Math.min(1, f[i])); pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff; }
    return pcm.buffer;
  }

  const CallOrb = (() => {
    let cv = null, ctx = null, raf = 0, last = 0, lvl = 0, target = 0, follow = null, t0 = performance.now();
    const blobs = [[.30, .23, .55, 0], [.27, .31, .42, 2.1], [.33, .19, .48, 4.2], [.22, .37, .36, 1.3], [.25, .28, .4, 3.4]];
    function colors() {
      const cs = getComputedStyle(document.documentElement);
      const pick = (n, f) => (cs.getPropertyValue(n) || "").trim() || f;
      return [pick("--accent", "#8b5cf6"), pick("--accent-bright", "#a78bfa"), pick("--accent-soft", "#c4b5fd"),
              pick("--user-bubble", "#6d28d9"), pick("--text-soft", "#e9e1ff")];
    }
    let pal = null;
    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (now - last < 33) return;
      last = now;
      if (follow) {
        const { audio, env } = follow;
        const i = Math.floor((audio.currentTime || 0) / 0.05);
        target = audio.paused ? 0 : (env && i < env.length ? env[i] : 0.35 + 0.25 * Math.sin(now / 90));
      }
      lvl += (target - lvl) * (target > lvl ? 0.45 : 0.12);
      const host = cv.parentElement;
      if (host) host.style.setProperty("--lvl", lvl.toFixed(3));
      const w = cv.width, hgt = cv.height, t = (now - t0) / 1000;
      ctx.clearRect(0, 0, w, hgt);
      ctx.save();
      ctx.beginPath(); ctx.arc(w / 2, hgt / 2, w / 2, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = pal[3]; ctx.globalAlpha = .55; ctx.fillRect(0, 0, w, hgt); ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "lighter";
      blobs.forEach(([sx, sy, r, ph], k) => {
        const sp = .22 + k * .05 + lvl * .5;
        const x = w * (.5 + sx * Math.sin(t * sp + ph)), y = hgt * (.5 + sy * Math.cos(t * (sp * .8) + ph * 1.7));
        const rr = w * r * (1 + lvl * .35);
        const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
        g.addColorStop(0, pal[k % 3]); g.addColorStop(1, "transparent");
        ctx.globalAlpha = .55; ctx.fillStyle = g; ctx.fillRect(0, 0, w, hgt);
      });
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
      for (let b = 0; b < 3; b++) {
        const amp = hgt * (.025 + lvl * (.11 - b * .025)), base = hgt * (.5 + (b - 1) * .12);
        ctx.beginPath();
        for (let x = 0; x <= w; x += w / 48) {
          const y = base + amp * Math.sin(x / w * Math.PI * (2.2 + b) + t * (1.6 + b * .5) + b) * Math.sin(x / w * Math.PI);
          x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.strokeStyle = pal[4]; ctx.globalAlpha = .18 + lvl * .4 - b * .04; ctx.lineWidth = w * (.012 - b * .002);
        ctx.stroke();
      }
      ctx.restore();
    }
    function run(host) {
      if (!host) return;
      const c = host.querySelector("canvas");
      if (cv !== c) {
        cv = c; ctx = cv.getContext("2d");
        const dpr = Math.min(2, window.devicePixelRatio || 1), px = Math.round(host.clientWidth * dpr) || 400;
        cv.width = cv.height = px;
      }
      pal = colors();
      if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
    }
    function halt() { cancelAnimationFrame(raf); raf = 0; follow = null; target = lvl = 0; }
    document.addEventListener("visibilitychange", () => { if (document.hidden && raf) { cancelAnimationFrame(raf); raf = 0; }
                                                         else if (!document.hidden && cv && window.AlluraCall && AlluraCall.active()) run(cv.parentElement); });
    async function envelope(url) {
      try {
        const buf = await (await fetch(url)).arrayBuffer();
        const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        const ab = await new Promise((ok, no) => { const p = new Off(1, 1, 22050).decodeAudioData(buf, ok, no); if (p && p.catch) p.catch(no); });
        const d = ab.getChannelData(0), step = Math.max(1, Math.floor(ab.sampleRate * 0.05)), out = [];
        let peak = 0.0001;
        for (let i = 0; i < d.length; i += step) {
          let s = 0; const end = Math.min(d.length, i + step);
          for (let j = i; j < end; j += 4) s += d[j] * d[j];
          const r = Math.sqrt(s / Math.max(1, (end - i) / 4)); out.push(r); if (r > peak) peak = r;
        }
        return out.map((r) => Math.min(1, r / peak));
      } catch (e) { return null; }
    }
    function speaking(audio, piece) {
      follow = { audio, env: piece.env || null };
      if (!piece.env && piece.url && !piece.envLoading) {
        piece.envLoading = true;
        envelope(piece.url).then((env) => { piece.env = env; if (follow && follow.audio === audio) follow.env = env; });
      }
    }
    return { run, halt, level: (v) => { follow = null; target = v; }, speaking, quiet: () => { follow = null; target = 0; } };
  })();

  window.AlluraCall = (() => {
    let on = false, phase = "idle", el = null, srec = null, mstream = null, mrec = null, vadTimer = null;
    const LABEL = { listening: "Listening…", thinking: "Thinking…", speaking: "Talking…", idle: "" };

    let tipTimer = 0;
    const TIPS = { listening: ["Go ahead, I'm listening.", "Pause for a second when you're done and I'll answer.",
                               "You can type below instead, and I'll say the answer."],
                   thinking: ["Thinking it over…", "Looking that up. Quick ones come back faster."],
                   speaking: ["Tap the orb to stop her talking."] };
    function tip(p) {
      clearTimeout(tipTimer);
      const t = el && el.querySelector(".call-tip");
      if (!t) return;
      t.classList.remove("show");
      const list = TIPS[p] || [];
      if (!list.length) return;
      tipTimer = setTimeout(() => {
        if (!on || phase !== p) return;
        t.textContent = list[Math.floor(Math.random() * list.length)];
        t.classList.add("show");
        tipTimer = setTimeout(() => t.classList.remove("show"), 5200);
      }, p === "listening" ? 7000 : 4500);
    }
    function ui() {
      if (!el) {
        el = document.createElement("div");
        el.className = "call-overlay";
        el.innerHTML = '<div class="call-top"><span class="call-name"><span class="dot"></span>Allura</span>' +
          '<button type="button" class="btn call-end">End call</button></div>' +
          '<div class="call-stage"><div class="call-orb" role="button" aria-label="Allura"><canvas></canvas></div>' +
          '<div class="call-status" aria-live="polite"></div><div class="call-heard"></div><div class="call-tip"></div></div>' +
          '<form class="call-type" autocomplete="off"><input type="text" enterkeyhint="send" maxlength="2000" ' +
          'placeholder="Type to Allura" aria-label="Type to Allura"><button type="submit" aria-label="Send" disabled>' +
          '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button></form>';
        el.querySelector(".call-end").addEventListener("click", stop);
        el.querySelector(".call-orb").addEventListener("click", () => { if (phase === "speaking") { stopSpeaking(); if (on) setTimeout(listen, 250); } });
        const form = el.querySelector(".call-type"), box = form.querySelector("input"), go = form.querySelector("button");
        box.addEventListener("input", () => { go.disabled = !box.value.trim(); });
        box.addEventListener("focus", () => stopListening());
        form.addEventListener("submit", (ev) => {
          ev.preventDefault();
          const t = box.value.trim();
          if (!t) return;
          box.value = ""; go.disabled = true; box.blur();
          if (phase === "speaking") stopSpeaking();
          heard(t);
        });
        document.body.appendChild(el);
      }
      el.hidden = !on;
      el.dataset.phase = phase;
      el.querySelector(".call-status").textContent = LABEL[phase] || "";
      if (on) CallOrb.run(el.querySelector(".call-orb")); else CallOrb.halt();
      tip(phase);
    }
    function stopListening() {
      try { if (srec) { srec.onend = null; srec.abort(); srec = null; } } catch (e) {   }
      try { if (mrec && mrec.state !== "inactive") { mrec.onstop = null; mrec.stop(); } } catch (e) {   }
      clearInterval(vadTimer);
      CallOrb.level(0);
    }
    function setPhase(p, heardText) {
      phase = p; ui();
      if (heardText !== undefined) el.querySelector(".call-heard").textContent = heardText;
    }
    function start() {
      on = true; micless = false;
      speechUnlocked = false; const was = prefs.speak; prefs.speak = true; unlockSpeech(); prefs.speak = was;
      setPhase("listening", "Say something whenever you're ready.");
      listen();
    }
    function stop() {
      on = false;
      stopSpeaking();
      try { if (srec) srec.abort(); } catch (e) {   }
      try { if (mrec && mrec.state !== "inactive") mrec.stop(); } catch (e) {   }
      if (mstream) { mstream.getTracks().forEach((t) => t.stop()); mstream = null; }
      clearInterval(vadTimer);
      phase = "idle";
      clearTimeout(tipTimer); CallOrb.halt();
      if (el) el.hidden = true;
    }
    function heard(text) {
      if (!on) return;
      text = (text || "").trim();
      if (!text) return listen();
      setPhase("thinking", "You: " + text);
      send(text);
    }
    function listen() {
      if (!on) return;
      if (micless) return noMic();
      setPhase("listening");
      const pc = !!(state.voice && state.voice.local_stt && state.voice.allowed && canRecord);
      if (SR && (!pc || prefs.voiceMode !== "pc")) return listenBrowser();
      if (pc) return listenPc();
      noMic();
    }

    let micless = false;
    function noMic() {
      if (!on) return;
      micless = true;
      phase = "typing"; ui();
      el.querySelector(".call-status").textContent = "The mic isn't available here. Type below and she'll answer out loud.";
      el.querySelector(".call-heard").textContent = "";
    }
    function listenBrowser() {
      srec = new SR();
      srec.lang = navigator.language || "en-US"; srec.interimResults = true; srec.continuous = false;
      let fin = "";
      srec.onresult = (ev) => {
        let interim = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          if (ev.results[i].isFinal) fin += ev.results[i][0].transcript; else interim += ev.results[i][0].transcript;
        }
        el.querySelector(".call-heard").textContent = (fin + interim).trim();
      };
      srec.onerror = (ev) => { if (ev.error === "not-allowed" || ev.error === "service-not-allowed") { micError(ev); srec.onend = null; srec = null; noMic(); } };
      srec.onend = () => {
        srec = null;
        if (!on || phase !== "listening") return;
        if (fin.trim()) heard(fin); else setTimeout(listen, 300);
      };
      try { srec.start(); } catch (e) { setTimeout(listen, 800); }
    }
    async function listenPc() {
      try {
        mstream = mstream || await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      } catch (e) { micError(e); return noMic(); }
      const parts = [];
      try { mrec = new MediaRecorder(mstream); } catch (e) { toast("Recording isn't supported here."); return stop(); }
      mrec.ondataavailable = (ev) => { if (ev.data && ev.data.size) parts.push(ev.data); };

      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ac = new Ctx(), an = ac.createAnalyser();
      an.fftSize = 1024; ac.createMediaStreamSource(mstream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      let spoke = false, quietSince = 0;
      const t0 = Date.now();
      clearInterval(vadTimer);
      vadTimer = setInterval(() => {
        an.getByteTimeDomainData(buf);
        let s = 0; for (const v of buf) s += (v - 128) * (v - 128);
        const level = Math.sqrt(s / buf.length);
        CallOrb.level(Math.min(1, level / 28));
        if (level > 6) { spoke = true; quietSince = 0; } else if (spoke && !quietSince) quietSince = Date.now();
        if ((spoke && quietSince && Date.now() - quietSince > 1200) || Date.now() - t0 > 20000) {
          clearInterval(vadTimer);
          try { mrec.stop(); } catch (e) {   }
        }
      }, 100);
      mrec.onstop = async () => {
        clearInterval(vadTimer);
        try { ac.close(); } catch (e) {   }
        if (!on) return;
        if (!spoke) return listen();
        setPhase("thinking", "…");
        try {
          const pcm = await toPcm16(new Blob(parts, { type: (mrec && mrec.mimeType) || "audio/mp4" }), 16000);
          const res = await fetch("/api/voice/transcribe", { method: "POST", credentials: "same-origin",
            headers: { "Content-Type": "application/octet-stream", "X-Sample-Rate": "16000", "X-Allura-CSRF": state.csrf }, body: pcm });
          const out = await res.json().catch(() => ({}));
          heard(out.ok ? out.text : "");
        } catch (e) { listen(); }
      };
      mrec.start();
    }
    async function reply(text, alreadySpeaking) {
      if (!on) return;
      setPhase("speaking");
      try { await (alreadySpeaking || speak(text)); } catch (e) {   }
      if (on) setTimeout(listen, 250);
    }

    function speakingEarly() { if (on && phase !== "speaking" && phase !== "listening") setPhase("speaking"); }
    return { start, stop, reply, speakingEarly, active: () => on };
  })();
  if ($("btn-call")) $("btn-call").addEventListener("click", () => window.AlluraCall.start());

  if ($("btn-more")) {
    const menu = $("more-menu"), more = $("btn-more");
    const closeMenu = () => { menu.hidden = true; more.setAttribute("aria-expanded", "false"); more.classList.remove("open"); };
    more.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = menu.hidden;
      menu.hidden = !open; more.setAttribute("aria-expanded", open ? "true" : "false"); more.classList.toggle("open", open);
    });

    menu.addEventListener("click", (e) => { if (e.target.closest("button, label")) setTimeout(closeMenu, 50); });
    document.addEventListener("click", (e) => { if (!menu.hidden && !e.target.closest(".more-wrap")) closeMenu(); });
  }

  const photoLog = (step, detail) => {
    try { api("/api/client-log", { method: "POST", json: { photo: step, detail: String(detail || "").slice(0, 160) } }); } catch (e) {   }
  };

  const shrinkPhoto = async (file) => {
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((ok, no) => {
        const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("decode")); i.src = url;
      });
      const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
      if (blob && blob.size > 0) return blob;
      photoLog("shrink-empty", file.type);
    } catch (e) {
      photoLog("shrink-failed", (file.type || "?") + " " + (e && e.message));
    }
    return file;
  };

  const uploadPhoto = async (blob) => {
    const res = await fetch("/api/upload", { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/octet-stream", "X-Allura-CSRF": state.csrf || "" }, body: blob });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out.id) { photoLog("upload-refused", res.status + " " + (out.error || "")); throw new Error(out.error || "That photo didn't go through."); }
    return out.id;
  };
  function showAttached(photo) {
    state.attached = photo;
    const box = $("attach-preview");
    if (!box) return;
    const fileTag = box.querySelector(".attach-file");
    box.querySelector("img").hidden = !!photo.file;
    if (!photo.file) box.querySelector("img").src = photo.preview;
    if (fileTag) { fileTag.hidden = !photo.file; fileTag.textContent = photo.file ? "📄 " + photo.name : ""; }
    box.hidden = false;
    $("composer").classList.add("has-photo");
    autosize();
  }
  function clearAttached(revoke = true) {
    const p = state.attached;
    state.attached = null;
    if (revoke && p && p.preview) URL.revokeObjectURL(p.preview);
    const box = $("attach-preview");
    if (box) { box.hidden = true; box.querySelector("img").removeAttribute("src"); }
    if (p && p.preview && p.file) p.preview = null;
    $("composer").classList.remove("has-photo");
    autosize();
  }
  if ($("attach-cancel")) $("attach-cancel").addEventListener("click", () => { clearAttached(); input.focus(); });

  if ($("in-file")) $("in-file").addEventListener("change", async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { toast("That file is too big (10 MB at most)."); return; }
    const upload = (async () => {
      const res = await fetch("/api/upload-file", { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/octet-stream", "X-Allura-CSRF": state.csrf || "",
                   "X-File-Name": encodeURIComponent(file.name) }, body: file });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.id) throw new Error(out.error || "That file didn't go through.");
      return out.id;
    })();
    upload.catch(() => {});
    if (state.attached) clearAttached();
    showAttached({ file: true, name: file.name, upload });
    input.focus();
  });
  if ($("in-photo")) $("in-photo").addEventListener("change", async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) { photoLog("no-file"); return; }
    photoLog("picked", (file.type || "?") + " " + Math.round(file.size / 1024) + "KB");
    try {
      const blob = await shrinkPhoto(file);
      const upload = uploadPhoto(blob);
      upload.catch((e) => photoLog("upload-failed", e && e.message));
      if (state.attached) clearAttached();
      showAttached({ preview: URL.createObjectURL(blob), upload });
      input.focus();
    } catch (e) {
      photoLog("attach-failed", e && e.message);
      toast("I couldn't open that photo. Try a regular photo from your camera roll.");
    } finally {
      ev.target.value = "";
    }
  });

  const REACTS = ["\u2764\ufe0f", "\u{1F602}", "\u{1F44D}", "\u{1F62E}", "\u{1F622}", "\u{1F525}", "\u{1F64F}"];
  async function sendReaction(id, emoji, thumb) {
    try {
      const out = await api("/api/react", { method: "POST", json: { message_id: id, emoji, thumb: !!thumb } });
      if (out.message) { state.messages.set(out.message.id, out.message); renderMessages(); }
      if (thumb && emoji === "\u{1F44E}") reportNote(id);
      else if (out.told) toast("Thank you. Only the thumbs-up was sent, not the chat.", 2600);
    } catch (e) { toast("Couldn't send that reaction."); }
  }

  async function reportNote(id) {
    let d = null, kind = "bug";
    const about = id ? { message_id: id } : { where: matchMedia("(pointer: fine)").matches ? "computer" : "phone" };
    const inp = h("textarea", "input pinput"), reach = h("input", "input pinput"), boxes = {};
    const ask = (send) => api("/api/report", { method: "POST", timeout: 45000, json: Object.assign({ note: inp.value, type: kind, contact: reach.value, tech: !boxes.tech || boxes.tech.checked, chat: !!(boxes.chat && boxes.chat.checked), send }, about) });
    try { d = await ask(false); } catch (e) { d = null; }
    if (!d || !d.report) { toast(id ? "Thanks, I saved that one so it gets fixed." : "That didn't open. Try again in a moment.", 2600); return; }
    const { panel, done } = sheet(id ? "What went wrong?" : "Report an issue");
    panel.classList.add("report-form");

    const seg = h("div", "seg"); seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", "What kind of report");
    for (const [k, label] of [["bug", "Bug"], ["idea", "Idea"], ["question", "Question"]]) {
      const b = h("button", "", label); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", k === kind ? "true" : "false");
      b.addEventListener("click", () => { kind = k; for (const x of seg.children) x.setAttribute("aria-checked", x === b ? "true" : "false"); again(); });
      seg.appendChild(b);
    }
    inp.maxLength = 5000; inp.rows = 3; inp.placeholder = id ? "A few words help (you can leave this empty)" : "What happened, and what did you expect?"; inp.setAttribute("aria-label", "Your report");
    reach.type = "text"; reach.maxLength = 200; reach.placeholder = "How can we reach you? (optional)"; reach.setAttribute("aria-label", "How can we reach you (optional)"); reach.autocomplete = "off";
    const tick = (key, label, help, on) => {
      const l = h("label", "report-tick"), c = h("input", ""), t = h("span", ""); c.type = "checkbox"; c.checked = on; boxes[key] = c;
      t.append(h("span", "", label), h("span", "muted small", help)); l.append(c, t); return l;
    };
    const go = h("button", "btn btn-primary btn-small", d.goes_out ? "Send" : "Save"); go.type = "button";
    const see = h("details", "report-see"), sum = h("summary", "muted small", d.goes_out ? "See exactly what's sent" : "See exactly what's saved"), pre = h("pre", "report-pre");
    let turn = 0, soon = null;
    const show = async () => {
      const mine = ++turn;
      try { const r = await ask(false); if (mine === turn) pre.textContent = JSON.stringify(r.report, null, 1); } catch (e) {   }
    };
    const again = () => { clearTimeout(soon); if (see.open) soon = setTimeout(show, 400); };
    see.addEventListener("toggle", () => { if (see.open) show(); });
    inp.addEventListener("input", again); reach.addEventListener("input", again);
    see.append(sum, pre);
    const ticks = [tick("tech", "Include technical info", id ? "The kind of answer it was and how long it took." : "Whether you're on a phone or a computer.", true)];
    if (id) ticks.push(tick("chat", "Include this question and answer", "Helps find out why. Off unless you turn it on.", false));
    boxes.tech.addEventListener("change", again);
    if (boxes.chat) boxes.chat.addEventListener("change", () => { if (boxes.chat.checked && !see.open) see.open = true; else again(); });
    go.addEventListener("click", async () => {
      if (!id && inp.value.trim().length < 3) { inp.focus(); toast("A few words about it, please."); return; }
      go.disabled = true; go.textContent = d.goes_out ? "Sending\u2026" : "Saving\u2026";
      try { const r = await ask(true); closeViewer(); toast(r.sent ? "Thanks, your report was sent." : r.goes_out ? "I couldn't send it just now, so I saved it and will try again later." : "Saved. Thank you", 3200); }
      catch (e) { go.disabled = false; go.textContent = d.goes_out ? "Send" : "Save"; toast((e && e.status === 400 && e.message) || "That didn't go through. Try again."); }
    });
    const row = h("div", "net-acts"); row.appendChild(go);
    panel.append(seg, inp, reach, ...ticks, h("p", "muted small", d.goes_out ? "This goes privately to the Essence team. Names, emails, phone numbers and addresses are taken out of what you write." : "This stays on your PC. Nothing is sent anywhere."), see, row); done();
    row.appendChild(panel.lastElementChild);
    setTimeout(() => inp.focus(), 30);
  }
  function openPicker(id, anchor) {
    document.querySelectorAll(".react-picker").forEach((p) => p.remove());
    const m = state.messages.get(id) || {};
    const mine = ((m.meta || {}).reactions || {}).user || "";
    const pick = document.createElement("div");
    pick.className = "react-picker";
    for (const e of REACTS) {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = e; if (e === mine) b.classList.add("on");
      b.addEventListener("click", (ev) => { ev.stopPropagation(); pick.remove(); sendReaction(id, e === mine ? "" : e, false); });
      pick.appendChild(b);
    }
    anchor.appendChild(pick);
    setTimeout(() => document.addEventListener("click", function off() { pick.remove(); document.removeEventListener("click", off); }), 0);
  }
  window.AlluraFeedback = (msgEl, tools) => {
    const id = Number(String(msgEl.dataset.key || "").replace(/^a:/, ""));
    if (!id) return;
    const m = state.messages.get(id) || {};
    const thumb = ((m.meta || {}).reactions || {}).thumb || "";
    const mk = (emoji, label) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "copy-btn thumb-btn" + (thumb === emoji ? " on" : ""); b.title = label;
      b.setAttribute("aria-label", label);
      b.innerHTML = emoji === "\u{1F44D}"
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10v11M3 11h4v10H3zM7 11l4-8a2.5 2.5 0 0 1 3 2.6L13.5 10H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 21H7"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 14V3M21 13h-4V3h4zM17 13l-4 8a2.5 2.5 0 0 1-3-2.6l.5-4.4H5a2 2 0 0 1-2-2.3l1.2-7A2 2 0 0 1 6.2 3H17"/></svg>';
      b.addEventListener("click", () => sendReaction(id, thumb === emoji ? "" : emoji, true));
      return b;
    };
    tools.append(mk("\u{1F44D}", "Good answer"), mk("\u{1F44E}", "Bad answer"));
    const r = document.createElement("button");
    r.type = "button"; r.className = "copy-btn react-btn"; r.title = "React"; r.setAttribute("aria-label", "React");
    r.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/></svg>';
    r.addEventListener("click", (ev) => { ev.stopPropagation(); openPicker(id, tools); });
    tools.appendChild(r);
    let press = null;
    msgEl.addEventListener("touchstart", () => { press = setTimeout(() => openPicker(id, tools), 550); }, { passive: true });
    ["touchend", "touchmove", "touchcancel"].forEach((t) => msgEl.addEventListener(t, () => clearTimeout(press), { passive: true }));
  };

  const viewer = (() => {
    let box = null, img = null, zoomed = false, startY = 0;
    function build() {
      box = document.createElement("div");
      box.className = "pic-viewer"; box.hidden = true;
      box.innerHTML = '<button type="button" class="pic-close" aria-label="Close picture">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
        '<div class="pic-stage"><img alt=""></div><a class="pic-open" target="_blank" rel="noopener noreferrer" hidden>Open the page</a>';
      document.body.appendChild(box);
      img = box.querySelector("img");
      box.querySelector(".pic-close").addEventListener("click", close);
      box.addEventListener("click", (e) => { if (e.target === box || e.target.classList.contains("pic-stage")) close(); });
      let lastTap = 0;
      img.addEventListener("click", (e) => {
        e.stopPropagation();
        const now = Date.now();
        if (now - lastTap < 320 || !("ontouchstart" in window)) toggleZoom(e);
        lastTap = now;
      });
      box.addEventListener("touchstart", (e) => { startY = e.touches.length === 1 ? e.touches[0].clientY : 0; }, { passive: true });
      box.addEventListener("touchend", (e) => {
        if (!zoomed && startY && e.changedTouches[0].clientY - startY > 120) close();
      }, { passive: true });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !box.hidden) close(); });
    }
    function toggleZoom(e) {
      zoomed = !zoomed;
      box.classList.toggle("zoomed", zoomed);
      if (zoomed) {
        const stage = box.querySelector(".pic-stage");
        requestAnimationFrame(() => {
          const r = img.getBoundingClientRect();
          stage.scrollLeft = (r.width - stage.clientWidth) * ((e.clientX || stage.clientWidth / 2) / stage.clientWidth);
          stage.scrollTop = (r.height - stage.clientHeight) * ((e.clientY || stage.clientHeight / 2) / stage.clientHeight);
        });
      }
    }
    function open(src, alt, page) {
      if (!box) build();
      zoomed = false; box.classList.remove("zoomed");
      img.src = src; img.alt = alt || "Picture";
      const link = box.querySelector(".pic-open");
      if (page && /^https?:\/\//.test(page)) { link.href = page; link.hidden = false; } else link.hidden = true;
      box.hidden = false;
      document.documentElement.classList.add("viewing-pic");
    }
    function close() {
      if (!box) return;
      box.hidden = true;
      img.removeAttribute("src");
      document.documentElement.classList.remove("viewing-pic");
    }
    return { open, close };
  })();

  $("messages").addEventListener("click", (e) => {
    const pic = e.target.closest("img");
    if (!pic || !pic.closest(".msg") || pic.closest(".who") || pic.classList.contains("who-mark") ||
        pic.closest(".bubble.pill") || (pic.naturalWidth && pic.naturalWidth < 48)) return;
    e.preventDefault(); e.stopPropagation();
    const link = pic.closest("a");
    viewer.open(pic.currentSrc || pic.src, pic.alt, link ? link.href : "");
  }, true);

  function fitToScreen() {
    const vv = window.visualViewport;
    const h = vv ? vv.height : window.innerHeight;
    document.documentElement.style.setProperty("--app-h", Math.round(h) + "px");
    document.documentElement.style.setProperty("--app-top", Math.round(vv ? vv.offsetTop : 0) + "px");
    if (vv && vv.offsetTop === 0 && document.activeElement !== input) window.scrollTo(0, 0);
  }
  if (window.visualViewport) {
    visualViewport.addEventListener("resize", fitToScreen);
    visualViewport.addEventListener("scroll", fitToScreen);
  }
  window.addEventListener("orientationchange", () => setTimeout(fitToScreen, 300));
  input.addEventListener("blur", () => setTimeout(() => { window.scrollTo(0, 0); fitToScreen(); }, 120));
  fitToScreen();

  function applyAppIcon(which) {
    const v = which === "violet";
    const set = (id, href) => { const el = document.getElementById(id); if (el) el.setAttribute("href", href); };
    set("link-touch-icon", v ? "icon-violet-180.png" : "icon-180.png");
    set("link-icon", v ? "icon-violet-192.png" : "icon-192.png");
    set("link-manifest", v ? "manifest-violet.webmanifest" : "manifest.webmanifest");
  }
  applyAppIcon(prefs.appIcon);
  if ($("sw-auto-pics")) {
    const sw = $("sw-auto-pics");
    sw.setAttribute("aria-checked", prefs.autoPictures === false ? "false" : "true");
    sw.addEventListener("click", () => {
      prefs.autoPictures = prefs.autoPictures === false;
      sw.setAttribute("aria-checked", prefs.autoPictures === false ? "false" : "true");
      savePrefs(); renderMessages();
    });
  }
  if ($("sel-app-icon")) {
    $("sel-app-icon").value = prefs.appIcon === "violet" ? "violet" : "classic";
    $("sel-app-icon").addEventListener("change", (e) => {
      prefs.appIcon = e.target.value; savePrefs(); applyAppIcon(prefs.appIcon);
      toast(/iPhone|iPad/.test(navigator.userAgent)
        ? "Icon changed. To see it on your Home Screen: remove Allura there, then Share → Add to Home Screen again."
        : "Icon changed.", 6000);
    });
  }

  async function pushState() {
    const btn = $("btn-push"), help = $("push-help");
    if (!btn) return;
    const can = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (!can) {
      btn.disabled = true; btn.textContent = "Not here";
      help.textContent = /iPhone|iPad/.test(navigator.userAgent)
        ? "Add Allura to your Home Screen (Share → Add to Home Screen), open it from there, then turn this on."
        : "This browser can't show notifications.";
      return;
    }
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      const on = !!sub && Notification.permission === "granted";
      btn.textContent = on ? "On ✓" : (Notification.permission === "denied" ? "Blocked" : "Turn on");
      if (Notification.permission === "denied") help.textContent = "Notifications are blocked for Allura in your phone's settings.";
    } catch (e) {   }
  }
  function b64ToBytes(s) {
    const pad = "=".repeat((4 - (s.length % 4)) % 4);
    const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
  }
  async function turnOnPush() {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { toast("Notifications weren't allowed. You can change that in Settings."); return pushState(); }
      const info = await api("/api/push/key");
      if (!info.ok) { toast(info.error || "Notifications aren't set up on the PC yet."); return; }
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(info.key) });
      const out = await api("/api/push/subscribe", { method: "POST", json: { subscription: sub.toJSON() } });
      toast(out.ok ? "Notifications are on 🔔" : "The PC couldn't save that. Try again.");
    } catch (e) {
      toast("Couldn't turn on notifications here.");
    }
    pushState();
  }
  if ($("btn-push")) { $("btn-push").addEventListener("click", turnOnPush); setTimeout(pushState, 1500); }

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("sw.js").catch(() => {   });
  }

  start();
})();
