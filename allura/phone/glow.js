

(function () {
  if (window.__alluraOnce && window.__alluraOnce("glow.js")) return;
  "use strict";

  const reduce = () => document.documentElement.classList.contains("reduce-motion");
  const noOrb = () => document.documentElement.classList.contains("no-orb");
  const NS = "http://www.w3.org/2000/svg";

  const ICONS = {
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><ellipse class="mer" cx="12" cy="12" rx="10" ry="10"/><ellipse class="mer b" cx="12" cy="12" rx="10" ry="10"/>',
    book: '<g class="cover"><path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/></g><path class="page" d="M12 7.5a3.5 3.5 0 0 1 3.5-3.5H20v12.5h-5a3 3 0 0 0-3 3"/><path class="page b" d="M12 7.5a3.5 3.5 0 0 1 3.5-3.5H20v12.5h-5a3 3 0 0 0-3 3"/><path class="page c" d="M12 7.5a3.5 3.5 0 0 1 3.5-3.5H20v12.5h-5a3 3 0 0 0-3 3"/>',
    pencil: '<path d="M2 22h20" opacity=".35"/><path class="ink" pathLength="1" d="M2.5 19.5c1-1.6 1.8-1.6 2.4 0s1.4 1.6 2.4 0 1.8-1.6 2.4 0 1.4 1.6 2.4 0"/><g class="pen"><g transform="translate(2.5 19.5) scale(.6) translate(-2.3 -21.7)"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></g></g>',
    think: '<path class="big" d="M11 4c.4 3.6 2.4 5.6 6 6-3.6.4-5.6 2.4-6 6-.4-3.6-2.4-5.6-6-6 3.6-.4 5.6-2.4 6-6z"/><path class="sm" d="M19 2.5c.2 1.3.9 2 2.2 2.2-1.3.2-2 .9-2.2 2.2-.2-1.3-.9-2-2.2-2.2 1.3-.2 2-.9 2.2-2.2z"/><path class="sm b" d="M18.5 16.5c.2 1.1.8 1.7 1.9 1.9-1.1.2-1.7.8-1.9 1.9-.2-1.1-.8-1.7-1.9-1.9 1.1-.2 1.7-.8 1.9-1.9z"/>',

    phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><g class="feed"><rect x="8.5" y="5" width="7" height="4" rx="1"/><rect x="8.5" y="11" width="7" height="4" rx="1"/><rect x="8.5" y="17" width="7" height="4" rx="1"/><rect x="8.5" y="23" width="7" height="4" rx="1"/></g><path d="M10.5 19.5h3" opacity=".4"/>',
    menu: '<path d="M4 4h7a2 2 0 0 1 1 .3V20a2 2 0 0 0-1-.3H4z"/><path d="M20 4h-7a2 2 0 0 0-1 .3V20a2 2 0 0 1 1-.3h7z"/><path class="ln" d="M6 8h4M6 11h3M6 14h4M14 8h4M14 11h3M14 14h4"/><path class="fork" d="M17 1.5v3M15.8 1.5v3M18.2 1.5v3"/>',
    pin: '<path class="drop" d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle class="drop" cx="12" cy="9" r="2.5"/><ellipse class="ring" cx="12" cy="21.5" rx="4" ry="1"/>',
    cart: '<g class="roll"><path d="M2 3h2.5l2.4 11.2a1.6 1.6 0 0 0 1.6 1.3h8.7a1.6 1.6 0 0 0 1.5-1.2L21 7H5.6"/><circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/></g><path class="item" d="M11 4l2 2 2-2"/>',
    sun: '<circle cx="12" cy="11" r="4"/><g class="rays"><path d="M12 2v2M12 18v2M3 11h2M19 11h2M5.6 4.6 7 6M17 16l1.4 1.4M5.6 17.4 7 16M17 6l1.4-1.4"/></g><path class="cloud" d="M8 21h9a3 3 0 0 0 0-6 4.5 4.5 0 0 0-8.6 1.2A2.5 2.5 0 0 0 8 21z"/>',
    palette: '<path d="M12 2a10 10 0 0 0 0 20c1.1 0 1.8-.7 1.8-1.6 0-.5-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.8-1.6 1.8-1.6H17a5 5 0 0 0 5-5c0-4.9-4.5-8.6-10-8.6z"/><circle class="dab" cx="7.5" cy="10.5" r="1.3"/><circle class="dab b" cx="10.5" cy="6.5" r="1.3"/><circle class="dab c" cx="15.5" cy="7" r="1.3"/><path class="brush" d="M20 22l-5-5"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle class="iris" cx="12" cy="12" r="3"/><path class="lid" d="M2 12s3.6-7 10-7 10 7 10 7"/>',
    brain: '<path d="M9.5 3A2.5 2.5 0 0 0 7 5.5v.3A3 3 0 0 0 4.5 9a3 3 0 0 0 .7 1.9A3 3 0 0 0 5 16a3 3 0 0 0 3 3 2.5 2.5 0 0 0 4-1V5a2 2 0 0 0-2.5-2z"/><path d="M14.5 3A2.5 2.5 0 0 1 17 5.5v.3A3 3 0 0 1 19.5 9a3 3 0 0 1-.7 1.9A3 3 0 0 1 19 16a3 3 0 0 1-3 3 2.5 2.5 0 0 1-4-1"/><circle class="spark" cx="12" cy="10" r="1"/><circle class="spark b" cx="9" cy="13" r=".8"/><circle class="spark c" cx="15" cy="13" r=".8"/>',
    calc: '<rect x="5" y="2" width="14" height="20" rx="2"/><rect x="7.5" y="4.5" width="9" height="4" rx="1"/><g class="keys"><circle cx="9" cy="12.5" r=".9"/><circle cx="12" cy="12.5" r=".9"/><circle cx="15" cy="12.5" r=".9"/><circle cx="9" cy="16" r=".9"/><circle cx="12" cy="16" r=".9"/><circle cx="15" cy="16" r=".9"/><circle cx="9" cy="19.3" r=".9"/><circle cx="12" cy="19.3" r=".9"/><circle cx="15" cy="19.3" r=".9"/></g>',
    list: '<rect x="4" y="3" width="16" height="18" rx="2"/><path class="chk" d="M7 8l1.5 1.5L11 7M7 13l1.5 1.5L11 12M7 18l1.5 1.5L11 17"/><path d="M13 8.5h4M13 13.5h4M13 18.5h4" opacity=".6"/>',
    mail: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path class="flap" d="M3 6l9 7 9-7"/>',
    tag: '<g class="swing"><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.4"/></g>',
    screen: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path class="scan" d="M4 7h16"/>',
  };

  function kindOf(label) {
    const l = (label || "").toLowerCase();

    if (/\b(menu)\b/.test(l)) return "menu";
    if (/\b(map|directions|route|drive)\b/.test(l)) return "pin";
    if (/\b(store|stores|cart|order|shopping|price tag)\b/.test(l)) return "cart";
    if (/\b(price)\b/.test(l)) return "tag";
    if (/\b(weather|forecast|sky)\b/.test(l)) return "sun";
    if (/\b(draw|drawing|sketch|pencils|chart|charting)\w*/.test(l)) return "palette";
    if (/\b(photo|picture|taking a look|checking out your)\b/.test(l)) return "eye";
    if (/\b(screen|screenshot)\b/.test(l)) return "screen";
    if (/\b(memory|remember|thinking back|saving|note of)\w*/.test(l)) return "brain";
    if (/\b(math|numbers|counting)\b/.test(l)) return "calc";
    if (/\b(plan|planning|list|reminder|timer|clock|day together|rundown)\w*/.test(l)) return "list";
    if (/\b(draft|words|writing your)\b/.test(l)) return "mail";
    if (/\b(scroll|scrolling|pages|looking through what i found|reading up|videos|youtube|tiktok|posts?)\b/.test(l)) return "phone";
    if (/\b(read|reading|page|article|opening|looking through)\b/.test(l)) return "book";
    if (/\b(writ|answer|draft|putting|reply|checking (?:the|her) answer|finishing)\w*/.test(l)) return "pencil";
    if (/\b(search|web|look|lookup|research|find|check|sources?|news|places?|nearby|weather|map|div|dig|stores?|menu|table)\w*/.test(l)) return "globe";
    return "think";
  }
  function iconSvg(kind) {
    return '<svg class="gico ' + kind + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[kind] || ICONS.think) + "</svg>";
  }

  const T = { trace: 260, hold: 120, drain: 480, comet: 820, bloom: 300 };
  const AT = { hold: T.trace, drain: T.trace + T.hold, comet: T.trace + T.hold + T.drain };
  AT.land = AT.comet + T.comet;
  AT.end = AT.land + T.bloom;
  const PILL_IN = 450, FORM = 1200;

  let run = null;
  let kind = "think", flashAt = 0;
  const seen = new Set(), formed = new Map();
  let primed = false, canvas = null, ctx = null, raf = 0, box = null;
  const trail = [], sparks = [];

  function now() { return performance.now(); }
  function color(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  function rgba(c, a) {
    const m = /^#?([0-9a-f]{6})/i.exec(c);
    if (!m) return c;
    const v = parseInt(m[1], 16);
    return "rgba(" + (v >> 16 & 255) + "," + (v >> 8 & 255) + "," + (v & 255) + "," + a + ")";
  }
  const easeIn = (t) => t * t * t, easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOut = (t) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  function ensureCanvas() {
    if (canvas || !box) return;
    canvas = document.createElement("canvas");
    canvas.className = "glow-fx";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);
    ctx = canvas.getContext("2d");
    const size = () => {
      const d = window.devicePixelRatio || 1;
      canvas.width = Math.round(innerWidth * d); canvas.height = Math.round(innerHeight * d);
      canvas.style.width = innerWidth + "px"; canvas.style.height = innerHeight + "px";
      ctx.setTransform(d, 0, 0, d, 0, 0);
    };
    size();
    addEventListener("resize", size);

    if (window.visualViewport) {
      const wipe = () => { size(); if (ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(window.devicePixelRatio || 1, 0, 0, window.devicePixelRatio || 1, 0, 0); } };
      visualViewport.addEventListener("resize", wipe);
      visualViewport.addEventListener("scroll", wipe);
    }
  }

  function typing() {
    const a = document.activeElement;
    return !!a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && /^(text|search|)$/.test(a.type || "")) ||
                   a.isContentEditable);
  }
  const el = (sel) => box && box.querySelector(sel);
  function rect(node) { return node ? node.getBoundingClientRect() : null; }

  function cornerTrace(r, s, from, glowCol, width) {
    if (!r || s <= 0) return;
    const rad = Math.min(16, r.height / 2, r.width / 2);
    const x0 = r.left + 1, y0 = r.top + 1, x1 = r.right - 1, y1 = r.bottom - 1;
    const p = new Path2D();
    if (from === "bl") {
      p.moveTo(x0, y1 - rad); p.lineTo(x0, y0 + rad); p.arcTo(x0, y0, x0 + rad, y0, rad); p.lineTo(x1 - rad, y0);
      p.arcTo(x1, y0, x1, y0 + rad, rad); p.lineTo(x1, y1 - rad); p.arcTo(x1, y1, x1 - rad, y1, rad); p.lineTo(x0 + rad, y1);
      p.arcTo(x0, y1, x0, y1 - rad, rad);
    } else {
      p.moveTo(x0, y0 + rad); p.arcTo(x0, y0, x0 + rad, y0, rad); p.lineTo(x1 - rad, y0); p.arcTo(x1, y0, x1, y0 + rad, rad);
      p.lineTo(x1, y1 - rad); p.arcTo(x1, y1, x1 - rad, y1, rad); p.lineTo(x0 + rad, y1); p.arcTo(x0, y1, x0, y1 - rad, rad);
      p.lineTo(x0, y0 + rad);
    }
    const L = 2 * (r.width + r.height);
    const seg = (L / 2) * Math.min(1, s);
    ctx.save();
    ctx.lineCap = "round";
    ctx.setLineDash([seg, Math.max(0, L - 2 * seg), seg, 0]);
    ctx.strokeStyle = rgba(glowCol, .35); ctx.lineWidth = (width || 2) * 4;
    ctx.stroke(p);
    ctx.strokeStyle = glowCol; ctx.lineWidth = width || 2;
    ctx.stroke(p);
    ctx.restore();
  }

  function bezier(a, b) {
    const dx = b.x - a.x;
    const c1 = { x: a.x + dx * 0.12, y: a.y + 80 }, c2 = { x: b.x - dx * 0.4, y: b.y + 70 };
    return (t) => {
      const u = 1 - t;
      const x = u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x;
      const y = u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y;
      const wave = Math.sin(t * Math.PI * 2.2) * 9 * Math.sin(Math.PI * t);
      return { x: x, y: y + wave };
    };
  }
  function drawRibbon(col, head) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter"; ctx.lineCap = "round"; ctx.lineJoin = "round";

    for (const pass of [{ w: 3.2, a: .22 }, { w: 1, a: 1 }]) {
      for (let i = 2; i < trail.length; i++) {
        const a = i / trail.length, p0 = trail[i - 2], p1 = trail[i - 1], p2 = trail[i];
        ctx.strokeStyle = rgba(col, (.05 + .6 * a) * pass.a); ctx.lineWidth = (.8 + 7 * a * a) * pass.w;
        ctx.beginPath(); ctx.moveTo((p0.x + p1.x) / 2, (p0.y + p1.y) / 2);
        ctx.quadraticCurveTo(p1.x, p1.y, (p1.x + p2.x) / 2, (p1.y + p2.y) / 2); ctx.stroke();
      }
    }
    for (const s of sparks) {
      s.x += s.vx; s.y += s.vy; s.vy += .012; s.life -= .03;
      if (s.life > 0) { ctx.fillStyle = rgba(col, .7 * s.life); ctx.beginPath(); ctx.arc(s.x, s.y, 1.3 + 1.2 * s.life, 0, 7); ctx.fill(); }
    }
    while (sparks.length && sparks[0].life <= 0) sparks.shift();
    if (head > 0 && trail.length) {
      const p = trail[trail.length - 1], g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 14 * head);
      g.addColorStop(0, "rgba(255,255,255," + (.9 * Math.min(1, head)) + ")");
      g.addColorStop(.3, rgba(col, .75 * Math.min(1, head))); g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, 14 * head, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  function userBubble() { return run && el('[data-key="' + run.key + '"] .bubble'); }
  function pillBubble() { return el(".msg.typing .bubble"); }

  function frame() {
    raf = 0;
    if (!ctx) return;

    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.restore();
    const t = now();
    if (typing() && !run) {
      for (const [, at] of formed) if (t - at <= FORM) { raf = requestAnimationFrame(frame); break; }
      return;
    }
    let busy = false;
    const col = color("--accent-bright", "#c9a6ff");
    if (run) {
      const e = t - run.t0;
      const ub = rect(userBubble());
      if (e < AT.comet) {

        const s = e < AT.hold ? easeOut(e / T.trace) : e < AT.drain ? 1 : 1 - easeIn((e - AT.drain) / T.drain);
        cornerTrace(ub, s, "bl", col, 2);
        busy = true;
      } else if (e < AT.end && !run.noFly) {
        let target = pillBubble();
        if (!target) for (const [key] of formed) { const n = el('[data-key="' + key + '"] .bubble'); if (n) target = n; }
        const pr = rect(target);
        if (!run.path && ub) {
          const from = { x: ub.left + 3, y: ub.bottom - 10 };
          const lastMsg = box.lastElementChild ? rect(box.lastElementChild) : ub;
          const to = pr ? { x: pr.left + 4, y: pr.top + pr.height / 2 }
                        : { x: box.getBoundingClientRect().left + 24, y: Math.min(innerHeight - 90, (lastMsg ? lastMsg.bottom : ub.bottom) + 34) };
          run.path = bezier(from, to); trail.length = 0;
        }
        if (run.path) {
          if (e < AT.land) {
            const p = run.path(easeInOut((e - AT.comet) / T.comet));
            trail.push(p); if (trail.length > 64) trail.shift();
            if (Math.random() < .5) sparks.push({ x: p.x, y: p.y, vx: (Math.random() - .5) * .7, vy: (Math.random() - .6) * .5, life: 1 });
            drawRibbon(col, 1);
          } else {

            const k = (e - AT.land) / T.bloom, n = Math.max(2, Math.round(64 * (1 - k)));
            while (trail.length > n) trail.shift();
            drawRibbon(col, 1 + .6 * k - 1.6 * k * k);
          }
        }
        busy = true;
      } else {
        trail.length = 0;
      }
      if (e >= AT.land && !run.landed) { run.landed = t; decorate(); }
      else if (run.landed && t - run.landed < FORM) decorate();
      if (e > AT.end + 200 && sparks.length === 0) {   }
    }

    for (const [key, at] of formed) {
      const e = t - at;
      if (e > FORM) { continue; }
      if (typing()) { busy = true; continue; }
      const node = el('[data-key="' + key + '"] .bubble');
      if (!node) continue;
      const s = easeOut(Math.min(1, e / 700));
      ctx.save(); ctx.globalAlpha = e < 800 ? 1 : 1 - (e - 800) / (FORM - 800);
      cornerTrace(rect(node), s, "tl", col, 2);
      ctx.restore();
      busy = true;
    }
    if (sparks.length) { drawRibbon(col, 0); busy = true; }
    if (busy) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && ctx) raf = requestAnimationFrame(frame); }

  function resume(node, cls, since, total) {
    if (!node) return;
    const e = now() - since;
    if (e < 0 || e > total) { node.classList.remove(cls); return; }
    node.classList.add(cls);
    node.style.animationDelay = (-e) + "ms";
  }
  function decorate() {
    if (!box || reduce()) return;
    const t = now();
    if (run) {
      const ub = userBubble();
      if (ub) resume(ub, "glow-lit", run.t0, AT.comet + 100);
      const typing = el(".msg.typing");
      if (typing) {
        if (!run.landed && t - run.t0 < AT.land + 1500) typing.classList.add("glow-wait");
        else {
          typing.classList.remove("glow-wait");
          if (run.landed) resume(typing.querySelector(".bubble"), "glow-in", run.landed, PILL_IN + 1200);
        }
      }
    }
    const pill = pillBubble();
    if (pill && flashAt) resume(pill, "glow-flash", flashAt, 700);
    for (const [key, at] of formed) {
      const wrap = el('[data-key="' + key + '"]');
      if (wrap) {
        wrap.classList.toggle("glow-wait", at > t);
        if (at <= t) resume(wrap.querySelector(".bubble"), "glow-form", at, FORM);
      }
      if (t - at > FORM + 500) formed.delete(key);
    }
  }

  window.AlluraGlow = {
    kindOf: kindOf,

    isNew: function (key) { return !primed || !seen.has(key); },
    icon: iconSvg,

    pill: function (label) {
      return '<span class="slot">' + iconSvg(kindOf(label)) + '</span><span class="typing-label"></span>';
    },
    sent: function (key) {
      if (reduce()) return;
      run = { key: key, t0: now() };
      if (noOrb()) {

        run.noFly = true; run.landed = run.t0;
      }
      ensureCanvas(); kick();
    },

    step: function (label) {
      const k = kindOf(label), pill = pillBubble();
      if (pill) {
        const slot = pill.querySelector(".slot");
        if (slot && k !== kind) slot.innerHTML = iconSvg(k);
      }
      if (k !== kind) { kind = k; flashAt = now(); decorate(); }
    },
    afterRender: function (container) {
      box = container;
      const keys = [...container.querySelectorAll("[data-key]")].map((n) => n.dataset.key);
      if (!primed) {
        keys.forEach((k) => seen.add(k)); primed = true; return;
      }
      for (const k of keys) {
        if (seen.has(k)) continue;
        seen.add(k);
        if (reduce()) continue;

        const at = run && !run.landed ? Math.max(now(), run.t0 + AT.land) : now();
        if (k.startsWith("s:")) { formed.set(k, at); seen.add("r:" + k.slice(2)); }
        else if (k.startsWith("a:")) {
          const node = container.querySelector('[data-key="' + k + '"]');
          const replyTo = node && node.dataset.replyTo;
          if (!(replyTo && seen.has("r:" + replyTo))) formed.set(k, at);
        }
      }
      if (formed.size) { ensureCanvas(); }
      if (!pillBubble()) kind = "think";
      decorate(); kick();
    },
    reset: function () { run = null; formed.clear(); kind = "think"; flashAt = 0; },
  };
})();
