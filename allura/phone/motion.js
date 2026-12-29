

(function () {
  if (window.__alluraOnce && window.__alluraOnce("motion.js")) return;
  "use strict";
  const reduce = () => document.documentElement.classList.contains("reduce-motion");
  const $ = (id) => document.getElementById(id);
  const CHECK = '<svg class="ic-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const COPY = '<svg class="ic-copy" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5"/>' +
               '<path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';

  let toastEl = null, toastT = 0;
  function checkToast(text, ok = true) {
    if (toastEl) toastEl.remove();
    clearTimeout(toastT);
    toastEl = document.createElement("div");
    toastEl.className = "mtoast"; toastEl.setAttribute("role", "status");
    toastEl.innerHTML = (ok ? CHECK : "") + "<span></span>";
    toastEl.querySelector("span").textContent = text;
    document.body.appendChild(toastEl);
    const mine = toastEl;
    toastT = setTimeout(() => { mine.classList.add("out"); setTimeout(() => mine.remove(), 320); }, 1500);
  }

  let beadY = null;
  function afterNav(nav, opening) {
    const items = [...nav.querySelectorAll(":scope > .nav-item")];
    items.forEach((b, i) => b.style.setProperty("--i", i));
    const cur = nav.querySelector(':scope > .nav-item[aria-current="page"]');
    let bead = nav.querySelector(":scope > .nav-bead");
    if (!cur) { if (bead) bead.remove(); nav.classList.remove("has-bead"); return; }
    if (!bead) { bead = document.createElement("div"); bead.className = "nav-bead"; bead.setAttribute("aria-hidden", "true"); nav.prepend(bead); }
    nav.classList.add("has-bead");
    const y = cur.offsetTop, h = cur.offsetHeight;
    bead.style.height = h + "px";
    if (beadY === null || opening || reduce()) {
      bead.style.transition = "none"; bead.style.transform = "translateY(" + y + "px)";
      void bead.offsetWidth; bead.style.transition = "";
    } else {

      bead.style.transition = "none"; bead.style.transform = "translateY(" + beadY + "px)";
      void bead.offsetWidth; bead.style.transition = "";
      bead.style.transform = "translateY(" + y + "px)";
    }
    beadY = y;
  }
  function drawerOpened(drawer) {
    if (reduce()) return;
    drawer.classList.remove("opening"); void drawer.offsetWidth; drawer.classList.add("opening");
    clearTimeout(drawerOpened._t);
    drawerOpened._t = setTimeout(() => drawer.classList.remove("opening"), 900);
  }

  let shownView = null;
  function viewIn(view) {

    if (!view || view === shownView) return;
    shownView = view;
    if (reduce()) return;
    view.classList.remove("view-in"); void view.offsetWidth; view.classList.add("view-in");
    setTimeout(() => view.classList.remove("view-in"), 450);
  }
  function pageIn(container) {
    if (!container || reduce()) return;
    const kids = [...container.children].filter((n) => !n.hidden);
    kids.forEach((n, i) => n.style.setProperty("--i", Math.min(i, 12)));
    container.classList.remove("page-in"); void container.offsetWidth; container.classList.add("page-in");
    clearTimeout(pageIn._t);
    pageIn._t = setTimeout(() => container.classList.remove("page-in"), 450 + kids.length * 45);
  }

  let freshId = null;
  function newChat(btn, id) {
    if (btn && !reduce()) { btn.classList.add("spin"); setTimeout(() => btn.classList.remove("spin"), 520); }
    freshId = id == null ? null : String(id);
  }
  function afterConversations(ul, ids) {
    if (!ul || freshId == null || reduce()) return;
    const i = ids.map(String).indexOf(freshId);
    if (i >= 0 && ul.children[i]) { ul.children[i].classList.add("fresh"); freshId = null; }
  }

  let typingSince = 0, starsDone = false, copied = { key: "", at: 0 };
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).catch(() => oldCopy(text));
    return oldCopy(text);
  }
  function oldCopy(text) {
    return new Promise((ok, fail) => {
      const t = document.createElement("textarea");
      t.value = text; t.style.cssText = "position:fixed;opacity:0;top:0;left:0";
      document.body.appendChild(t); t.select();
      try { document.execCommand("copy") ? ok() : fail(new Error("copy")); } catch (e) { fail(e); }
      t.remove();
    });
  }
  function addCopy(msg) {
    if (msg.querySelector(".msg-tools")) return;
    const text = msg._copyText;
    if (!text) return;
    const tools = document.createElement("div"); tools.className = "msg-tools";
    const b = document.createElement("button");
    b.type = "button"; b.className = "copy-btn"; b.setAttribute("aria-label", "Copy reply"); b.title = "Copy";
    b.innerHTML = COPY + CHECK;
    const key = msg.dataset.key || "";
    if (copied.key === key && performance.now() - copied.at < 1600) b.classList.add("done");
    b.addEventListener("click", async () => {
      try { await copyText(text); } catch (e) { checkToast("Couldn't copy", false); return; }
      copied = { key, at: performance.now() };
      b.classList.remove("done"); void b.offsetWidth; b.classList.add("done");
      setTimeout(() => b.classList.remove("done"), 1600);
      checkToast("Copied");
    });
    tools.appendChild(b);
    if (window.AlluraSpeak) {

      const s = document.createElement("button");
      s.type = "button"; s.className = "copy-btn speak-btn"; s.setAttribute("aria-label", "Read it out loud"); s.title = "Read it out loud";
      s.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>';
      s.addEventListener("click", () => window.AlluraSpeak(text));
      tools.appendChild(s);
    }
    if (window.AlluraReplyTo && msg.dataset.mid) {

      const r = document.createElement("button");
      r.type = "button"; r.className = "copy-btn reply-btn"; r.setAttribute("aria-label", "Reply to this"); r.title = "Reply";
      r.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v4"/></svg>';
      r.addEventListener("click", () => window.AlluraReplyTo(Number(msg.dataset.mid)));
      tools.appendChild(r);
    }
    if (window.AlluraFeedback) { try { window.AlluraFeedback(msg, tools); } catch (e) {   } }
    const meta = msg.querySelector(":scope > .win-card");
    msg.insertBefore(tools, meta || null);
  }
  function afterMessages(box) {
    const msgs = [...box.querySelectorAll(".msg.allura:not(.streaming)")];
    msgs.forEach(addCopy);
    box.querySelectorAll(".msg .sources").forEach((s) => [...s.children].forEach((a, i) => a.style.setProperty("--i", i)));

    const typing = box.querySelector(".msg.typing");
    const last = msgs[msgs.length - 1];
    if (last && !typing && !box.querySelector(".msg.streaming")) last.classList.add("latest");

    if (!typing) { typingSince = 0; starsDone = false; }
    else if (!reduce() && !starsDone && !document.documentElement.classList.contains("no-orb")) {
      const t = performance.now();
      if (!typingSince) typingSince = t;
      const waiting = typing.classList.contains("glow-wait");
      if (waiting || t - typingSince < 750) {
        const s = document.createElement("div"); s.className = "pre-stars"; s.setAttribute("aria-hidden", "true");
        for (let i = 0; i < 3; i++) { const im = document.createElement("img"); im.src = "allura_star.svg"; im.alt = ""; s.appendChild(im); }
        s.querySelectorAll("img").forEach((im, i) => { im.style.animationDelay = (i * 180 - (t - typingSince)) + "ms"; });
        typing.insertBefore(s, typing.querySelector(".bubble"));

        clearInterval(afterMessages._w);
        afterMessages._w = setInterval(() => {
          const tp = box.querySelector(".msg.typing");
          const e = performance.now() - typingSince;
          if (tp && (tp.classList.contains("glow-wait") || e < 750) && e < 4000) return;
          clearInterval(afterMessages._w);
          starsDone = true;
          if (tp) { tp.classList.remove("pre"); tp.querySelectorAll(".pre-stars").forEach((n) => n.remove()); }
        }, 200);
        if (!waiting) {
          typing.classList.add("pre");
          clearTimeout(afterMessages._t);
          afterMessages._t = setTimeout(() => {
            starsDone = true;
            const tp = box.querySelector(".msg.typing.pre");
            if (tp) { tp.classList.remove("pre"); const ps = tp.querySelector(".pre-stars"); if (ps) ps.remove(); }
          }, 750 - (t - typingSince));
        }
      } else {
        starsDone = true;
      }
    }
    jumpCheck(box);
  }

  let jump = null;
  function jumpCheck(box) {
    if (!jump) {
      jump = document.createElement("button");
      jump.type = "button"; jump.className = "jump-btn"; jump.id = "btn-jump"; jump.hidden = true;
      jump.setAttribute("aria-label", "Jump to the newest message");
      jump.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>';
      jump.addEventListener("click", () => { box.scrollTo({ top: box.scrollHeight, behavior: reduce() ? "auto" : "smooth" }); });
      const composer = $("composer");
      composer.parentNode.insertBefore(jump, composer);
      box.addEventListener("scroll", () => jumpCheck(box), { passive: true });
    }
    const up = box.scrollHeight - box.scrollTop - box.clientHeight > 320;
    if (jump.hidden === up) jump.hidden = !up;
  }

  document.addEventListener("click", (ev) => {
    const sw = ev.target.closest && ev.target.closest(".switch");
    if (!sw || reduce()) return;
    sw.classList.remove("sliding"); void sw.offsetWidth; sw.classList.add("sliding");
    setTimeout(() => sw.classList.remove("sliding"), 320);
  }, true);

  function themeWash(ev, apply) {
    const x = ev && ev.clientX != null ? ev.clientX : innerWidth / 2, y = ev && ev.clientY != null ? ev.clientY : innerHeight / 2;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    if (reduce()) { apply(); return; }
    if (document.startViewTransition) {
      const vt = document.startViewTransition(apply);
      vt.ready.then(() => {
        document.documentElement.animate({ clipPath: ["circle(0px at " + x + "px " + y + "px)", "circle(" + r + "px at " + x + "px " + y + "px)"] },
                                         { duration: 620, easing: "cubic-bezier(.2,.8,.2,1)", pseudoElement: "::view-transition-new(root)" });
      }).catch(() => {});
      return;
    }

    apply();
    const w = document.createElement("div"); w.className = "theme-wash";
    w.style.background = "radial-gradient(circle at " + x + "px " + y + "px, " +
      getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() + "55, transparent 70%)";
    w.style.clipPath = "circle(0px at " + x + "px " + y + "px)";
    w.style.setProperty("--r", r + "px"); w.style.setProperty("--x", x + "px"); w.style.setProperty("--y", y + "px");
    document.body.appendChild(w);
    setTimeout(() => w.remove(), 700);
  }

  window.AlluraMotion = { afterNav, drawerOpened, viewIn, pageIn, newChat, afterConversations, afterMessages,
                          themeWash, checkToast };
})();
