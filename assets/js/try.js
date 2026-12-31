/* ESSENCE — "Try the apps" page. Each demo is its own page in a frame (astra/computer, astra/app, allura/phone);
   this file only loads, sizes and steers them. Nothing is saved or sent anywhere. No libraries. */
"use strict";
(() => {
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const tell = (frame, msg) => { if (frame.getAttribute("src")) frame.contentWindow.postMessage(msg, location.origin); };
const hush = (but) => $$("[data-try-astra] iframe").forEach((f) => { if (f !== but) tell(f, { astra: "pause" }); });

/* ═══════════════════════════════ ASTRA ═══════════════════════════════ */
const ax = $("[data-try-astra]");
if (ax) {
  let mode = "", near = false;
  const look = { desk: "classic", phone: "cosmos", tv: "cosmos" };   // the computer and the phone each keep their own theme, as in Astra
  const frames = {}, loaded = {};
  $$(".try-stage", ax).forEach((s) => { frames[s.dataset.stage] = $("iframe", s); });
  const load = (hash = "") => {                       // each version loads the first time it's looked at
    if (!near) return;
    const q = new URLSearchParams({ theme: look[mode] }); if (reduce) q.set("motion", "0");
    if (look[mode] === "window") q.set("weather", "clouds");
    // replace(), so the Back button leaves the page instead of stepping through the demo
    const url = `${ax.dataset[mode]}?${q}${hash}`, f = frames[mode];
    if (loaded[mode]) f.contentWindow.location.replace(url); else f.src = url;
    loaded[mode] = true;
  };
  const press = (group, b) => $$("button", group).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  const phoneTabs = $("[data-phone-tabs]", ax), themes = $("[data-try-themes]", ax), modeBtns = $(".try-modes", ax);
  const set = (m) => {
    mode = m; press(modeBtns, $(`[data-mode="${m}"]`, modeBtns));
    $$(".try-stage", ax).forEach((s) => { s.hidden = s.dataset.stage !== m; });
    themes.hidden = m === "tv";                       // the TV has one look
    hush(frames[m]); fitAll();
    press(themes, $(`[data-theme="${look[m]}"]`, themes));
    if (!loaded[m]) load();
  };
  // the computer changes theme on the spot; the phone and TV pages reopen where they were
  const retheme = () => {
    if (mode === "desk" && loaded.desk) { tell(frames.desk, { astra: "theme", theme: look.desk }); return; }
    let hash = ""; try { hash = loaded[mode] ? frames[mode].contentWindow.location.hash : ""; } catch (e) { /* not ready yet */ }
    load(hash);
  };
  const fitAll = () => $$("[data-fit]", ax).forEach((b) => { if (b.clientWidth) b.style.setProperty("--s", (b.clientWidth / b.dataset.fit).toFixed(5)); });
  if ("ResizeObserver" in window) { const ro = new ResizeObserver(fitAll); $$("[data-fit]", ax).forEach((b) => ro.observe(b)); } else window.addEventListener("resize", fitAll);

  modeBtns.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) set(b.dataset.mode); });
  themes.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b || b.dataset.theme === look[mode]) return; look[mode] = b.dataset.theme; press(themes, b); retheme(); });
  phoneTabs.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; press(phoneTabs, b); tell(frames.phone, { astra: "go", hash: b.dataset.hash }); });
  $(".try-remote", ax).addEventListener("mousedown", (e) => e.preventDefault());      // leave the selection on the TV
  $(".try-remote", ax).addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) tell(frames.tv, { astra: "key", key: b.dataset.key }); });
  // a theme picked inside the computer's own Settings
  window.addEventListener("message", (e) => { if (e.origin === location.origin && e.source === frames.desk.contentWindow && e.data && e.data.astra === "theme") { const b = $(`[data-theme="${e.data.theme}"]`, themes); if (b) { look.desk = e.data.theme; press(themes, b); } } });

  set(window.matchMedia("(max-width: 760px)").matches ? "phone" : "desk");
  const start = () => { near = true; load(); };
  if ("IntersectionObserver" in window) { const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: "300px" }); io.observe(ax); } else start();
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
    frame.src = `${base}?${q}`; hush(frame);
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
