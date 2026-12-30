/* Runs Allura's real phone screens with no server behind them. It answers the app's own requests from sample.js.
 * Load it after sample.js and before every other script. Nothing here goes to the internet, asks for the microphone,
 * camera or location, or saves anything in the visitor's browser. */
(function () {
  "use strict";
  const S = window.ALLURA_SAMPLE, q = new URLSearchParams(location.search);
  const screen = (q.get("screen") || "chat").toLowerCase();
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

  // the app's saved settings live only as long as this page
  for (const name of ["localStorage", "sessionStorage"]) {
    const box = new Map();
    Object.defineProperty(window, name, { configurable: true, value: {
      getItem: (k) => (box.has(String(k)) ? box.get(String(k)) : null), setItem: (k, v) => { box.set(String(k), String(v)); },
      removeItem: (k) => { box.delete(String(k)); }, clear: () => box.clear(), key: (i) => [...box.keys()][i] || null, get length() { return box.size; } } });
  }
  localStorage.setItem("allura.prefs", JSON.stringify({ theme: q.get("theme") || "", size: q.get("size") || "", reduceMotion: q.get("motion") === "0", voiceDefaultV: 59 }));

  const no = () => Promise.reject(new Error("Not in the preview"));
  const put = (obj, key, value) => { try { if (obj) Object.defineProperty(obj, key, { configurable: true, value }); } catch (e) { /* the browser says no: fine */ } };
  if (navigator.mediaDevices) put(navigator.mediaDevices, "getUserMedia", no);
  put(navigator, "geolocation", undefined);
  if (navigator.serviceWorker) put(navigator.serviceWorker, "register", no);
  if (window.Notification) put(window.Notification, "requestPermission", () => Promise.resolve("denied"));

  // a preview inside another page never takes the keyboard until someone taps it
  let touched = false;
  addEventListener("pointerdown", () => { touched = true; }, { capture: true });
  addEventListener("keydown", () => { touched = true; }, { capture: true });
  const focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (o) { if (touched) focus.call(this, o); };

  // a phone shows no scrollbar, so a computer showing the phone doesn't either (it still scrolls)
  const look = document.createElement("style");
  look.textContent = "*{scrollbar-width:none!important}*::-webkit-scrollbar{display:none!important}";
  document.head.appendChild(look);

  // ---- the made-up server
  const streams = new Set();
  let eventId = 1, messageId = 100000, signedIn = screen !== "signin";
  let current = S.chats.find((c) => c.info.id === q.get("chat")) || S.chats[0];
  const core = { state: "ready", error: "", busy: false, queued: 0, stage: "", stage_label: "", model: "Fast", version: S.version, boot: "preview", last_event_id: 1, starting_for_s: 0, voice: { stt_available: false, tts_available: false } };
  const send = (type, data) => { eventId += 1; for (const s of [...streams]) s.emit(type, data, eventId); };

  window.EventSource = class {
    constructor() { this.readyState = 0; this.on = {}; streams.add(this);
      setTimeout(() => { if (this.readyState === 2) return; this.readyState = 1; if (this.onopen) this.onopen({}); this.emit("hello", { boot: "preview" }, eventId); }, 30);
      this.beat = setInterval(() => this.emit("ping", {}, eventId), 12000); }
    addEventListener(type, fn) { (this.on[type] = this.on[type] || []).push(fn); }
    removeEventListener(type, fn) { this.on[type] = (this.on[type] || []).filter((f) => f !== fn); }
    emit(type, data, id) { for (const fn of this.on[type] || []) fn({ type, data: JSON.stringify(data), lastEventId: String(id) }); }
    close() { this.readyState = 2; clearInterval(this.beat); streams.delete(this); }
  };
  window.EventSource.CONNECTING = 0; window.EventSource.OPEN = 1; window.EventSource.CLOSED = 2;

  async function answer(chat, asked) {
    const text = asked.text === S.play.ask ? S.play.answer : S.reply;
    const ids = { message_id: asked.id, conversation_id: chat.info.id };
    await wait(250); send("turn_started", ids); send("turn_status", Object.assign({ stage: "thinking", label: "Thinking" }, ids));
    await wait(1100); send("turn_status", Object.assign({ stage: "writing", label: "Writing" }, ids));
    await wait(700);
    const words = text.split(/(?<=\s)/);
    for (let i = 2; i < words.length; i += 2) { send("token", Object.assign({ text: words.slice(0, i).join("") }, ids)); await wait(70); }
    const m = { id: ++messageId, conversation_id: chat.info.id, role: "allura", text, origin: "allura", status: "done", reply_to: asked.id, meta: { sources: [], size: "standard" }, created_at: Date.now() / 1000 };
    asked.status = "done"; chat.messages.push(m);
    send("message", { message: m }); send("turn_done", ids);
  }

  const chatOf = (id) => S.chats.find((c) => c.info.id === id) || current;
  function reply(path, query, method, body) {
    const status = () => ({ signed_in: signedIn, state: signedIn ? "active" : "signed_out", setup_needed: false, csrf: "preview", pair_code: null, account: signedIn ? S.account : null, core });
    if (path === "/api/auth/status") return status();
    if (path === "/api/auth/login") { signedIn = true; return Object.assign({ ok: true }, status()); }
    if (path === "/api/auth/logout") { signedIn = false; return { ok: true }; }
    if (path === "/api/state") {
      current = chatOf(query.get("conversation"));
      const project = current.info.kind === "project";
      return { conversation: current.info, messages: current.messages, more_before: false, parent: null, threads: project ? S.pages.threads.threads : [],
               conversations: S.chats.filter((c) => c.info.kind === "chat").map((c) => c.info), pending: [], core, account: S.account };
    }
    if (path === "/api/history") return { messages: [], more_before: false };
    if (path === "/api/messages" && method === "POST") {
      const chat = chatOf(body.conversation_id);
      const m = { id: ++messageId, conversation_id: chat.info.id, role: "user", text: body.text || "", client_msg_id: body.client_msg_id, origin: "phone", status: "queued", reply_to: null, meta: {}, created_at: Date.now() / 1000 };
      chat.messages.push(m); answer(chat, m);
      return { ok: true, message: Object.assign({}, m), core };
    }
    if (path === "/api/conversations" && method === "POST") {
      const t = Date.now() / 1000, chat = { info: { id: "9" + String(++messageId).padStart(15, "0"), title: "New chat", created_at: t, updated_at: t, kind: "chat", ref: "", messages: 0 }, messages: [] };
      S.chats.unshift(chat); current = chat; return { ok: true, conversation: chat.info };
    }
    const project = path.match(/^\/api\/projects\/\w+\/chat$/);
    if (project) { current = S.chats.find((c) => c.info.kind === "project") || current; return { ok: true, conversation: current.info }; }
    if (path === "/api/voice") return { local_stt: false, local_stt_engine: "", allowed: false, tts: { available: false, voices: [] } };
    if (path === "/api/recovery") return { ok: true, requests: [] };
    if (path === "/api/pages/research" && query.get("chat")) return Object.assign({ ok: true }, S.pages.research_chat);
    if (path === "/api/pages/topic") return { ok: true, topic: query.get("name"), episodes: [] };
    const page = path.match(/^\/api\/pages\/(\w+)$/);
    if (page && S.pages[page[1]]) return Object.assign({ ok: true }, S.pages[page[1]]);
    if (/^\/api\/(tts|upload|upload-file|voice\/transcribe|push\/\w+|report)$/.test(path)) return { ok: false, error: "This is a preview.", code: 503 };
    return { ok: true };
  }

  const realFetch = window.fetch.bind(window);
  window.fetch = async function (what, opts) {
    const url = new URL(typeof what === "string" ? what : what.url, location.href);
    if (!url.pathname.startsWith("/api/")) return realFetch(what, opts);
    let body = {};
    try { body = JSON.parse((opts && opts.body) || "{}"); } catch (e) { /* a file: the preview doesn't take any */ }
    await wait(40);
    const out = JSON.parse(JSON.stringify(reply(url.pathname, url.searchParams, (opts && opts.method) || "GET", body)));
    return new Response(JSON.stringify(out), { status: out.code || 200, headers: { "Content-Type": "application/json" } });
  };

  // ---- open the screen the address asks for
  const TABS = { work: ["Work", "Planning"], planning: ["Work", "Planning"], projects: ["Work", "Projects"], research: ["Work", "Research"], activity: ["Work", "Activity"],
                 memory: ["Memory", "Network"], network: ["Memory", "Network"], memories: ["Memory", "Memories"], learning: ["Memory", "Learning"],
                 assets: ["Assets"], themes: ["Themes"], settings: ["Settings"], about: ["About"] };
  const until = async (find) => { for (let i = 0; i < 200; i++) { const x = find(); if (x) return x; await wait(50); } return null; };
  const shown = (id) => { const n = document.getElementById(id); return n && !n.hidden ? n : null; };
  addEventListener("load", async () => {
    if (screen === "signin" || !await until(() => shown("view-chat"))) return;
    if (screen === "menu") { const b = document.getElementById("btn-menu"); if (b) b.click(); return; }
    if (screen === "profile") { document.querySelector(".side-account").click(); return; }
    const t = TABS[screen];
    if (t) {
      document.getElementById("btn-menu").click();
      const nav = await until(() => document.querySelector('.nav-item[data-page="' + t[0] + '"]'));
      if (nav) nav.click();
      if (t[1]) { const tab = await until(() => [...document.querySelectorAll(".page-tabs button")].find((b) => b.textContent === t[1])); if (tab && tab.getAttribute("aria-checked") !== "true") tab.click(); }
      return;
    }
    if (q.get("play") === "1") {
      await wait(1200);
      const box = document.getElementById("in-message"), go = document.getElementById("btn-send");
      for (const c of S.play.ask) { box.value += c; box.dispatchEvent(new Event("input", { bubbles: true })); await wait(45); }
      await wait(350); if (go) go.click();
    }
  });
})();
