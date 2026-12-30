

(function () {
  if (window.__alluraOnce && window.__alluraOnce("network.js")) return;
  "use strict";
  const STOP = new Set(("the and for with that this from what your you are was were have has had not but about into over " +
    "they them their there then than when where which while will would could should can just like also some more most " +
    "very much many such only other into onto upon been being does did done its it's his her him she he our out who whom " +
    "why how all any each few own same too off per via yes no ok okay user users allura thing things stuff something " +
    "favorite favourite name named likes like loves love wants want prefer prefers preference").split(" "));
  const words = (s) => new Set(String(s || "").toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/)
    .map((w) => w.replace(/'s$/, "").replace(/'/g, "")).filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w)));
  const cap = (s) => { s = String(s || "").replace(/_/g, " ").trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; };
  const short = (s, n) => { s = String(s || "").trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };

  function build(data) {
    const nodes = [], links = [];
    const add = (n) => { n.i = nodes.length; nodes.push(n); return n; };
    const core = add({ id: "core", kind: "core", label: "Allura", r: 15 });
    const hub = (id, label) => { const n = add({ id, kind: "hub", label, r: 10 }); links.push({ a: core, b: n, kind: "hub" }); return n; };
    const leaves = [];
    const mems = (data.memories || []).slice(0, 60);
    if (mems.length) {
      const hubs = {};
      for (const m of mems) {
        const cat = (m.category || "memory").toLowerCase();
        const hb = hubs[cat] || (hubs[cat] = hub("cat:" + cat, cap(cat === "memory" ? "Remembered" : cat)));
        const n = add({ id: "m:" + m.id, kind: "memory", label: short(m.key ? cap(m.key) : m.value, 26), r: 6,
                        title: m.key ? cap(m.key) : "Memory", text: m.value, data: m, w: words((m.key || "") + " " + m.value) });
        links.push({ a: hb, b: n, kind: "own" }); leaves.push(n);
      }
    }
    const know = (data.knowledge || []).slice(0, 40);
    if (know.length) {
      const hb = hub("learned", "Learned");
      for (const k of know) {
        const n = add({ id: "k:" + k.topic, kind: "learned", label: short(cap(k.topic), 26), r: 5 + Math.min(4, (k.sources || []).length / 2),
                        title: cap(k.topic), text: k.summary, data: k, w: words(k.topic) });
        links.push({ a: hb, b: n, kind: "own" }); leaves.push(n);
      }
    }
    const tops = (data.topics || []).slice(0, 30);
    if (tops.length) {
      const hb = hub("talk", "Talked about");
      const most = Math.max(1, ...tops.map((t) => t.count || 1));
      for (const t of tops) {
        const n = add({ id: "t:" + t.topic, kind: "topic", label: short(cap(t.topic), 26), r: 4 + 5 * Math.sqrt((t.count || 1) / most),
                        title: cap(t.topic), text: (t.count || 0) + ((t.count === 1) ? " message" : " messages"), data: t, w: words(t.topic) });
        links.push({ a: hb, b: n, kind: "own" }); leaves.push(n);
      }
    }

    const per = new Map();
    const pairs = [];
    for (let x = 0; x < leaves.length; x++) for (let y = x + 1; y < leaves.length; y++) {
      const A = leaves[x], B = leaves[y];
      let shared = 0; for (const w of A.w) if (B.w.has(w)) shared++;
      const need = A.kind === B.kind ? 2 : 1;
      if (shared >= need) pairs.push([shared, A, B]);
    }
    pairs.sort((p, q) => q[0] - p[0]);
    for (const [s, A, B] of pairs) {
      const ca = per.get(A) || 0, cb = per.get(B) || 0;
      if (ca >= 3 || cb >= 3) continue;
      per.set(A, ca + 1); per.set(B, cb + 1);
      links.push({ a: A, b: B, kind: "cross", s });
    }
    for (const n of nodes) { n.nb = new Set(); }
    for (const l of links) { l.a.nb.add(l.b); l.b.nb.add(l.a); }
    return { nodes, links, crosses: links.filter((l) => l.kind === "cross").length };
  }

  function cssVar(el, name, fb) { const v = getComputedStyle(el).getPropertyValue(name).trim(); return v || fb; }

  function draw(host, graph, opts) {
    opts = opts || {};
    const wrap = document.createElement("div"); wrap.className = "net-wrap";
    const cv = document.createElement("canvas"); cv.className = "net-canvas";
    cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Map of what Allura remembers and has learned. Tap a dot to see it.");
    wrap.appendChild(cv); host.appendChild(wrap);
    const ctx = cv.getContext("2d");
    const col = {
      core: cssVar(host, "--accent", "#8C6CFF"), hub: cssVar(host, "--accent-bright", "#A78BFF"),
      memory: cssVar(host, "--accent-soft", "#CDBBFF"), learned: cssVar(host, "--success", "#7EE0A8"),
      topic: cssVar(host, "--warning", "#FFC876"), text: cssVar(host, "--text", "#F5F2FF"),
      muted: cssVar(host, "--text-muted", "#A497CC"), line: cssVar(host, "--line-strong", "#B49CFF59"),
    };
    const { nodes, links } = graph;
    let W = 0, H = 0, dpr = 1;
    const view = { x: 0, y: 0, k: 1 };
    let sel = null, heat = 1, raf = 0, alive = true, touched = false;
    const still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

    const hubs = nodes.filter((n) => n.kind === "hub");
    nodes.forEach((n) => { n.x = 0; n.y = 0; n.vx = 0; n.vy = 0; });
    hubs.forEach((h, j) => { const a = (j / Math.max(1, hubs.length)) * Math.PI * 2; h.x = Math.cos(a) * 120; h.y = Math.sin(a) * 120; });
    for (const l of links) if (l.kind === "own") {
      const a = Math.random() * Math.PI * 2; l.b.x = l.a.x + Math.cos(a) * 60; l.b.y = l.a.y + Math.sin(a) * 60;
    }

    function step() {
      const n = nodes.length;
      for (let i = 0; i < n; i++) {
        const A = nodes[i];
        for (let j = i + 1; j < n; j++) {
          const B = nodes[j];
          let dx = B.x - A.x, dy = B.y - A.y; let d2 = dx * dx + dy * dy;
          if (d2 < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 0.5; }
          if (d2 > 160000) continue;
          const f = 900 / d2, d = Math.sqrt(d2);
          const fx = dx / d * f, fy = dy / d * f;
          A.vx -= fx; A.vy -= fy; B.vx += fx; B.vy += fy;
        }
      }
      for (const l of links) {
        const len = l.kind === "hub" ? 130 : l.kind === "own" ? 55 : 90;
        const st = l.kind === "cross" ? 0.006 : 0.03;
        const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = (d - len) * st; const fx = dx / d * f, fy = dy / d * f;
        l.a.vx += fx; l.a.vy += fy; l.b.vx -= fx; l.b.vy -= fy;
      }
      let e = 0;
      for (const A of nodes) {
        if (A.kind === "core") { A.x = 0; A.y = 0; A.vx = A.vy = 0; continue; }
        if (A.pin) { A.vx = A.vy = 0; continue; }
        A.vx -= A.x * 0.002; A.vy -= A.y * 0.002;
        A.vx *= 0.82; A.vy *= 0.82;
        const lim = 12; A.vx = Math.max(-lim, Math.min(lim, A.vx)); A.vy = Math.max(-lim, Math.min(lim, A.vy));
        A.x += A.vx * heat; A.y += A.vy * heat; e += Math.abs(A.vx) + Math.abs(A.vy);
      }
      heat = Math.max(0.02, heat * 0.992);
      return e / Math.max(1, nodes.length);
    }

    function size() {
      const r = wrap.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(200, r.width); H = Math.max(240, r.height);
      cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px";
    }
    function fit() {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const n of nodes) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
      const k = Math.min(1.6, Math.max(0.35, Math.min((W - 140) / Math.max(1, x1 - x0), (H - 70) / Math.max(1, y1 - y0))));
      view.k = k; view.x = -(x0 + x1) / 2 * k; view.y = -(y0 + y1) / 2 * k;
    }
    const sx = (n) => W / 2 + view.x + n.x * view.k, sy = (n) => H / 2 + view.y + n.y * view.k;

    function paint() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const lit = sel ? new Set([sel, ...sel.nb]) : null;
      for (const l of links) {
        const on = lit && (l.a === sel || l.b === sel);
        ctx.globalAlpha = lit ? (on ? 0.95 : 0.08) : (l.kind === "cross" ? 0.55 : 0.35);
        ctx.strokeStyle = l.kind === "cross" ? col.learned : col.line;
        ctx.lineWidth = on ? 2 : l.kind === "cross" ? 1.2 : 1;
        ctx.setLineDash(l.kind === "cross" ? [4, 4] : []);
        ctx.beginPath(); ctx.moveTo(sx(l.a), sy(l.a)); ctx.lineTo(sx(l.b), sy(l.b)); ctx.stroke();
      }
      ctx.setLineDash([]);
      for (const n of nodes) {
        const dim = lit && !lit.has(n);
        const r = n.r * Math.max(0.7, Math.min(1.4, view.k));
        ctx.globalAlpha = dim ? 0.18 : 1;
        if (n === sel || n.kind === "core") { ctx.shadowColor = col[n.kind] || col.core; ctx.shadowBlur = 14; }
        ctx.fillStyle = col[n.kind] || col.memory;
        ctx.beginPath(); ctx.arc(sx(n), sy(n), r, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        if (n === sel) { ctx.strokeStyle = col.text; ctx.lineWidth = 2; ctx.stroke(); }
        const show = n.kind === "core" || n.kind === "hub" || (lit ? lit.has(n) : view.k > 0.9);
        if (show && !dim) {
          ctx.font = (n.kind === "hub" || n.kind === "core" ? "600 13px " : "12px ") + "system-ui, sans-serif";
          ctx.fillStyle = n.kind === "hub" || n.kind === "core" ? col.text : col.muted;
          ctx.textAlign = "center"; ctx.textBaseline = "top";
          ctx.fillText(n.label, sx(n), sy(n) + r + 4);
        }
      }
      ctx.globalAlpha = 1;
    }

    function loop() {
      if (!alive) return;
      const e = step(); paint();
      raf = (e > 0.04 || dragging) ? requestAnimationFrame(loop) : 0;
      if (!raf && !touched) { fit(); paint(); }
    }
    const wake = () => { heat = Math.max(heat, 0.5); if (!raf && !still) raf = requestAnimationFrame(loop); else if (still) paint(); };

    const pts = new Map(); let dragging = null, panning = false, moved = 0, pinch = null, downAt = null;
    const local = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    function hit(p) {
      let best = null, bd = 24 * 24;
      for (const n of nodes) { const dx = sx(n) - p.x, dy = sy(n) - p.y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = n; } }
      return best;
    }
    cv.addEventListener("pointerdown", (e) => {
      cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, local(e));
      if (pts.size === 2) {
        const [p, q] = [...pts.values()]; pinch = { d: Math.hypot(p.x - q.x, p.y - q.y), k: view.k }; dragging = null; panning = false; return;
      }
      const p = local(e); downAt = p; moved = 0; touched = true;
      const n = hit(p);
      if (n && n.kind !== "core") { dragging = n; n.pin = true; } else panning = true;
    });
    cv.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      const prev = pts.get(e.pointerId), p = local(e); pts.set(e.pointerId, p);
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
        zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, pinch.k * d / Math.max(1, pinch.d)); return;
      }
      moved += Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
      if (dragging) {
        dragging.x = (p.x - W / 2 - view.x) / view.k; dragging.y = (p.y - H / 2 - view.y) / view.k; wake();
      } else if (panning) { view.x += p.x - prev.x; view.y += p.y - prev.y; paint(); }
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pinch) { if (pts.size < 2) pinch = null; return; }
      if (moved < 8 && downAt) { pick(hit(downAt)); }
      if (dragging) { dragging.pin = false; dragging = null; wake(); }
      panning = false; downAt = null;
    };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    function zoomAt(px, py, k) {
      k = Math.max(0.3, Math.min(3, k));
      const wx = (px - W / 2 - view.x) / view.k, wy = (py - H / 2 - view.y) / view.k;
      view.k = k; view.x = px - W / 2 - wx * k; view.y = py - H / 2 - wy * k; paint();
    }
    cv.addEventListener("wheel", (e) => { e.preventDefault(); touched = true; const p = local(e); zoomAt(p.x, p.y, view.k * (e.deltaY < 0 ? 1.12 : 0.89)); }, { passive: false });

    function pick(n) {
      sel = (n && n !== sel && n.kind !== "core") ? n : null;
      paint();
      if (opts.onPick) opts.onPick(sel);
    }
    const ro = window.ResizeObserver ? new ResizeObserver(() => { size(); paint(); }) : null;
    size();
    if (ro) ro.observe(wrap);
    for (let i = 0; i < 260; i++) step();
    heat = 0.3; fit(); paint();
    if (!still) raf = requestAnimationFrame(loop);
    return {
      select(id) { const n = nodes.find((x) => x.id === id); if (n) { sel = null; pick(n); } },
      fit() { fit(); paint(); },
      destroy() { alive = false; if (raf) cancelAnimationFrame(raf); if (ro) ro.disconnect(); wrap.remove(); },
    };
  }

  window.AlluraNet = { build, draw, words };
})();
