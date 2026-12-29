

(function (root) {
  if (window.__alluraOnce && window.__alluraOnce("allura_loader.js")) return;
  "use strict";
  const VB = 1085, VH = 859, CX = 470, CY = 450;
  const ease = {
    out: t => 1 - Math.pow(1 - t, 3), inOut: t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
    back: t => { const c = 1.7, c3 = c + 1; return 1 + c3 * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
  };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = t => t * t * (3 - 2 * t);
  const wait = ms => new Promise(r => setTimeout(r, ms));

  function mount(container, partsMarkup, opts) {
    opts = opts || {};
    const reduce = !!opts.reduceMotion;
    container.classList.add("al-loader");
    if (opts.bar === false) container.classList.add("al-nobar");
    container.innerHTML = partsMarkup +
      '<div class="al-logo"><div class="al-rotor"></div></div><div class="al-bar"><i></i></div>' +
      (opts.status === false ? "" : '<div class="al-status"></div>');
    const q = s => container.querySelector(s);
    const logo = q(".al-logo"), rotor = q(".al-rotor"), bar = q(".al-bar"), fill = q(".al-bar i"), status = q(".al-status");

    for (const id of ["L-core", "L-strand", "tailc", "L-star_big", "L-star_small", "L-star_dot"]) {
      const el = container.querySelector("#" + id);
      if (el) rotor.appendChild(el);
    }
    const TAIL = JSON.parse(container.querySelector("#al-tail-centerline").textContent);

    const sp = container.querySelector("#cl-strand"), SL = sp.getTotalLength(), SW = +sp.getAttribute("stroke-width");
    sp.style.strokeDasharray = SL + " " + (SL + SW * 2);
    const strand = t => { sp.style.strokeDashoffset = (t * (SL - 1)).toFixed(1); };

    const P = [];
    { const acc = [[...TAIL[0]]];
      for (let i = 1; i < TAIL.length; i++) { const [x0, y0] = acc[acc.length - 1], [x1, y1] = TAIL[i];
        if (Math.hypot(x1 - x0, y1 - y0) >= 5) acc.push([x1, y1]); }
      let s = 0; P.push({ x: acc[0][0], y: acc[0][1], s: 0 });
      for (let i = 1; i < acc.length; i++) { s += Math.hypot(acc[i][0] - acc[i - 1][0], acc[i][1] - acc[i - 1][1]);
        P.push({ x: acc[i][0], y: acc[i][1], s }); } }
    const S = P[P.length - 1].s, N = P.length;
    for (let i = 0; i < N; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(N - 1, i + 1)], ang = Math.atan2(b.y - a.y, b.x - a.x);
      P[i].nx = -Math.sin(ang); P[i].ny = Math.cos(ang);
      P[i].h = P[i].s < S * .65 ? 92 : 92 - (P[i].s - S * .65) / (S * .35) * 52;
      P[i].r = Math.hypot(P[i].x - CX, P[i].y - CY); P[i].th = Math.atan2(P[i].y - CY, P[i].x - CX);
    }
    for (let i = 1; i < N; i++) { while (P[i].th - P[i - 1].th > Math.PI) P[i].th -= 2 * Math.PI;
      while (P[i].th - P[i - 1].th < -Math.PI) P[i].th += 2 * Math.PI; }
    const dir = Math.sign(P[N - 1].th - P[0].th) || -1;
    let phi = 0;
    for (let i = 0; i < N; i++) { if (i) { const r = P[0].r + 30 * (phi / Math.PI); phi += (P[i].s - P[i - 1].s) / r; }
      P[i].tth = P[0].th + dir * phi; P[i].tr = P[0].r + 30 * (phi / Math.PI); }
    const tipPhi = phi;
    const cv = container.querySelector("#tailc"), ctx = cv.getContext("2d");
    let img = null, k = 1, curl = 0;
    const OX = VB * .25, OY = VH * .25;
    function layout() { const dpr = Math.min(2, root.devicePixelRatio || 1); k = (logo.clientWidth || 300) * dpr / VB;
      cv.width = Math.round(VB * 1.5 * k); cv.height = Math.round(VH * 1.5 * k); }
    function tailSVG() {
      const paths = container.querySelector("#cp-tail").innerHTML;
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VB} ${VH}" width="${Math.round(VB * k)}" height="${Math.round(VH * k)}">` +
        `<defs>${container.querySelector("#allura-soft").outerHTML}<clipPath id="c">${paths}</clipPath></defs>` +
        `<g clip-path="url(#c)"><g filter="url(#allura-soft)">${container.querySelector("#tones").innerHTML}</g></g></svg>`;
    }
    function loadTail() {
      return new Promise(res => {
        layout();
        const im = new Image();
        im.onload = () => { const off = document.createElement("canvas"); off.width = Math.round(VB * k); off.height = Math.round(VH * k);
          off.getContext("2d").drawImage(im, 0, 0, off.width, off.height); img = off; drawTail(curl); res(); };
        im.onerror = () => res();

        im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(tailSVG());
      });
    }
    function drawTail(c) {
      curl = c; if (!img) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
      if (c <= 0.001) { ctx.drawImage(img, OX * k, OY * k); return; }

      const Q = P.map(p => { const w = smooth(clamp(c * 1.6 - .6 * p.s / S, 0, 1)); const th = p.th + (p.tth - p.th) * w,
        r = p.r + (p.tr - p.r) * w; return { x: CX + r * Math.cos(th), y: CY + r * Math.sin(th) }; });
      for (let i = 0; i < N - 1; i++) {
        const a = P[i], b = P[i + 1], qa = Q[i], qb = Q[i + 1];
        const ra = Math.atan2(b.y - a.y, b.x - a.x), rb = Math.atan2(qb.y - qa.y, qb.x - qa.x);
        const la = Math.hypot(b.x - a.x, b.y - a.y), lb = Math.hypot(qb.x - qa.x, qb.y - qa.y);
        ctx.setTransform(k, 0, 0, k, OX * k, OY * k); ctx.translate(qa.x, qa.y); ctx.rotate(rb); ctx.scale(lb / la, 1);
        ctx.rotate(-ra); ctx.translate(-a.x, -a.y);
        const ex = i === 0 ? 95 : 0, et = i === N - 2 ? 40 : 4, tx = Math.cos(ra), ty = Math.sin(ra);
        const ax = a.x - tx * ex, ay = a.y - ty * ex, bx = b.x + tx * et, by = b.y + ty * et;
        ctx.save(); ctx.beginPath();
        ctx.moveTo(ax + a.nx * a.h, ay + a.ny * a.h); ctx.lineTo(bx + b.nx * b.h, by + b.ny * b.h);
        ctx.lineTo(bx - b.nx * b.h, by - b.ny * b.h); ctx.lineTo(ax - a.nx * a.h, ay - a.ny * a.h); ctx.closePath(); ctx.clip();
        const xs = [ax + a.nx * a.h, ax - a.nx * a.h, bx + b.nx * b.h, bx - b.nx * b.h],
          ys = [ay + a.ny * a.h, ay - a.ny * a.h, by + b.ny * b.h, by - b.ny * b.h];
        const x0 = Math.max(0, Math.floor(Math.min(...xs)) - 2), y0 = Math.max(0, Math.floor(Math.min(...ys)) - 2),
          x1 = Math.min(VB, Math.ceil(Math.max(...xs)) + 2), y1 = Math.min(VH, Math.ceil(Math.max(...ys)) + 2);
        if (x1 > x0 && y1 > y0) ctx.drawImage(img, x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k, x0, y0, x1 - x0, y1 - y0);
        ctx.restore();
      }
    }

    const stars = [
      { el: container.querySelector("#L-star_big"), home: [859, 366], gap: .22, scale: .8 },
      { el: container.querySelector("#L-star_small"), home: [917, 481], gap: .42, scale: .85 },
      { el: container.querySelector("#L-star_dot"), home: [779, 496], gap: .58, scale: 1 },
    ];
    function starAt(s, t) {
      const ph = tipPhi + s.gap, r = P[0].r + 30 * (ph / Math.PI) + 18, th = P[0].th + dir * ph;
      const ox = CX + r * Math.cos(th), oy = CY + r * Math.sin(th);
      const kk = (logo.clientWidth || 300) / VB;
      s.el.style.transform = `translate(${(ox - s.home[0]) * t * kk}px,${(oy - s.home[1]) * t * kk}px) scale(${1 + (s.scale - 1) * t})`;
    }
    let angle = 0;
    const setRot = a => { angle = a; rotor.style.transform = `rotate(${a}deg)`; };
    function tween(ms, fn, e) {
      e = e || ease.inOut;
      return new Promise(res => { const t0 = performance.now();
        function f(now) { const t = Math.min(1, (now - t0) / ms); fn(e(t)); t < 1 ? requestAnimationFrame(f) : res(); }
        requestAnimationFrame(f); });
    }

    let isConnected = false, doneCb = null, finished = false;
    const api = {
      progress(pct, label) {
        fill.style.width = clamp(+pct || 0, 0, 100) + "%";
        if (status && label != null) status.textContent = label;
      },
      connected() { isConnected = true; api.progress(100); },
      onDone(cb) { doneCb = cb; if (finished && cb) cb(); },
      element: container,
    };
    function finish() {
      if (finished) return;
      finished = true;
      container.classList.add("al-done");
      if (doneCb) doneCb();
    }

    async function play() {
      logo.style.opacity = 0; logo.style.transform = "scale(.7)"; setRot(0); strand(0);
      stars.forEach(s => starAt(s, 0));
      await loadTail();
      if (reduce) {
        logo.style.transform = "none"; logo.style.transition = "opacity .4s"; logo.style.opacity = 1;
        bar.style.opacity = 1; if (status) status.style.opacity = 1;
        while (!isConnected) await wait(120);
        await wait(300); return finish();
      }

      await tween(650, t => { logo.style.opacity = Math.min(1, t * 1.6); logo.style.transform = `scale(${.7 + .3 * t})`; }, ease.back);
      bar.style.opacity = 1; if (status) status.style.opacity = 1;

      await wait(150);
      await tween(800, t => strand(t), ease.inOut);

      const maxSpeed = 330 / 1000; let speed = 0, last = performance.now();
      const t0 = last;
      await new Promise(res => { function f(now) { const dt = now - last; last = now; const el = now - t0;
        speed = Math.min(maxSpeed, speed + maxSpeed * dt / 900); setRot(angle + speed * dt);
        drawTail(clamp(el / 1300, 0, 1));
        const st = smooth(clamp((el - 500) / 1100, 0, 1)); stars.forEach(s => starAt(s, st));
        if (isConnected && el > 1700) return res(); requestAnimationFrame(f); } requestAnimationFrame(f); });

      let target = Math.ceil(angle / 360) * 360; if (target - angle < 220) target += 360;
      const a0 = angle, rem = target - a0, dur = 2 * rem / maxSpeed;
      const settle = tween(dur, t => setRot(a0 + rem * t), t => 1 - Math.pow(1 - t, 2));
      await wait(dur * .55);
      bar.style.opacity = 0; if (status) status.style.opacity = 0;
      tween(dur * .45 + 250, t => drawTail(1 - t), ease.out);
      tween(dur * .45 + 350, t => stars.forEach(s => starAt(s, 1 - t)), ease.back);
      await settle; setRot(0);
      await wait(250);
      await tween(750, t => strand(1 - t), ease.out);
      await wait(350);
      finish();
    }
    play();
    return api;
  }

  root.AlluraLoader = { mount };
})(typeof window !== "undefined" ? window : this);
