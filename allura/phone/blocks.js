

(function () {
  if (window.__alluraOnce && window.__alluraOnce("blocks.js")) return;
  "use strict";

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }

  function safeUrl(u) {
    return /^https?:\/\/[^\s<>"']+$/.test(String(u || "")) ? String(u) : "";
  }

  const ICON = { note: "ℹ️", tip: "💡", warning: "⚠️" };

  function fmt(n) {
    const v = Number(n);
    return Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 1 });
  }

  function picture(im, alt) {
    const fig = el("figure", "blk-pic");
    if (!/^\/api\/image\/[A-Za-z0-9_.-]+$/.test(String(im && im.src || ""))) return fig;
    const img = el("img");
    img.src = im.src; img.alt = alt || ""; img.loading = "lazy";
    img.addEventListener("click", () => window.open(im.src, "_blank", "noopener"));
    img.addEventListener("error", () => { fig.hidden = true; });
    fig.appendChild(img);
    if (im.caption || im.credit) {
      const cap = el("figcaption", "", im.caption || "");
      if (im.credit) {
        const url = safeUrl(im.url);
        const c = url ? el("a", "blk-credit", im.credit) : el("span", "blk-credit", im.credit);
        if (url) { c.href = url; c.target = "_blank"; c.rel = "noopener noreferrer"; }
        cap.appendChild(c);
      }
      fig.appendChild(cap);
    }
    return fig;
  }

  function ticks(title, items, live, ctx, asProgress) {
    const box = el("div", "blk " + (asProgress ? "blk-progress" : "blk-check"));
    const head = el("div", "blk-head");
    head.appendChild(el("span", "blk-title", title || (asProgress ? "Progress" : "")));
    const count = el("span", "blk-count");
    head.appendChild(count);
    box.appendChild(head);
    let bar = null;
    if (asProgress) {
      bar = el("div", "blk-bar");
      bar.appendChild(el("span", "blk-bar-fill"));
      box.appendChild(bar);
    }
    const rows = [];
    const update = () => {
      const shown = rows.filter((r) => !r.gone), done = shown.filter((r) => r.done).length;
      const pct = shown.length ? Math.round(100 * done / shown.length) : 0;
      count.textContent = asProgress ? done + " of " + shown.length + " · " + pct + "%" : done + "/" + shown.length;
      if (bar) bar.firstChild.style.width = pct + "%";
      for (const r of rows) {
        r.node.hidden = !!r.gone;
        r.node.classList.toggle("done", !!r.done);
        r.box.setAttribute("aria-checked", r.done ? "true" : "false");
        r.box.textContent = r.done ? "✓" : "";
      }
    };
    for (const it of items || []) {
      const node = el("div", "blk-row");
      const tick = el("button", "blk-tick");
      tick.type = "button"; tick.setAttribute("role", "checkbox"); tick.setAttribute("aria-label", it.text);
      const r = { id: it.id, done: !!it.done, node, box: tick };
      if (it.id && ctx && ctx.act) {
        tick.addEventListener("click", async () => {
          r.done = !r.done; update();
          const res = await ctx.act({ action: r.done ? "complete_plan_item" : "uncheck_plan_item", id: r.id });
          if (!res || !res.ok) { r.done = !r.done; update(); }
          else if (ctx.planChanged) ctx.planChanged();
        });
      } else tick.disabled = true;
      const words = el("div", "blk-row-text");
      words.appendChild(el("span", "", it.text));
      if (it.note) words.appendChild(el("span", "blk-row-note", it.note));
      node.append(tick, words);
      if (it.id && ctx && ctx.removable && ctx.act) {

        const rm = el("button", "blk-remove", "×");
        rm.type = "button"; rm.setAttribute("aria-label", "Take " + it.text + " off");
        rm.addEventListener("click", async () => {
          r.gone = true; update();
          const res = await ctx.act({ action: "remove_plan_item", id: r.id });
          if (!res || !res.ok) { r.gone = false; update(); }
          else if (ctx.planChanged) ctx.planChanged();
        });
        node.appendChild(rm);
      }
      box.appendChild(node);
      rows.push(r);
    }
    update();
    if (live === "planner" && ctx && ctx.plan) {
      ctx.plan().then((now) => {
        if (!now) return;
        for (const r of rows) {
          if (!r.id) continue;
          if (!now.has(r.id)) r.gone = true; else r.done = now.get(r.id);
        }
        update();
      }).catch(() => {});
    }
    return box;
  }

  const DRAW = {
    callout(d) {
      const box = el("div", "blk blk-callout tone-" + (d.tone || "note"));
      box.setAttribute("role", d.tone === "warning" ? "alert" : "note");
      box.appendChild(el("span", "blk-callout-icon", ICON[d.tone] || ICON.note));
      const body = el("div", "blk-callout-body");
      if (d.title) body.appendChild(el("div", "blk-title", d.title));
      body.appendChild(el("div", "blk-callout-text", d.text));
      box.appendChild(body);
      return box;
    },
    source_chips(d) {
      const row = el("div", "blk blk-sources");
      for (const it of d.items || []) {
        const url = safeUrl(it.url);
        if (!url) continue;
        const a = el("a", "blk-chip", it.label);
        a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
        if (it.title) a.title = it.title;
        row.appendChild(a);
      }
      return row.childNodes.length ? row : null;
    },
    quick_replies(d, ctx) {
      const row = el("div", "blk blk-replies");
      for (const t of d.items || []) {
        const b = el("button", "blk-reply", t);
        b.type = "button";
        b.addEventListener("click", () => { if (ctx && ctx.send) ctx.send(t); });
        row.appendChild(b);
      }
      return row.childNodes.length ? row : null;
    },

    checklist(d, ctx) { return ticks(d.title, d.items, d.live, ctx, false); },

    progress(d, ctx) { return ticks(d.title, d.steps, d.live, ctx, true); },

    task_header(d) {
      const pill = el("div", "blk blk-pill");
      const pct = d.total ? Math.round(100 * d.done / d.total) : 0;
      const ring = el("span", "blk-ring");
      ring.style.setProperty("--pct", String(pct));
      pill.append(ring, el("span", "blk-pill-title", d.title), el("span", "blk-pill-count", d.done + "/" + d.total));
      return pill;
    },

    steps(d) {
      const box = el("div", "blk blk-steps");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      const ol = el("ol", "blk-step-list");
      (d.items || []).forEach((s, i) => {
        const li = el("li", "blk-step");
        li.appendChild(el("span", "blk-num", i + 1));
        const body = el("div", "blk-step-body");
        if (s.title) body.appendChild(el("div", "blk-step-title", s.title));
        if (s.text) body.appendChild(el("div", "blk-step-text", s.text));
        li.appendChild(body);
        ol.appendChild(li);
      });
      box.appendChild(ol);
      return box;
    },

    timeline(d) {
      const box = el("div", "blk blk-timeline");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      (d.items || []).forEach((it, i) => {
        const row = el("div", "blk-tl-row" + (it.done ? " done" : ""));
        row.appendChild(el("span", "blk-num", it.done ? "✓" : i + 1));
        const body = el("div", "blk-tl-body");
        const head = el("div", "blk-tl-head");
        head.appendChild(el("span", "blk-tl-title", it.title));
        if (it.badge) head.appendChild(el("span", "blk-badge tone-" + (it.tone || "accent"), it.badge));
        body.appendChild(head);
        if (it.when) body.appendChild(el("div", "blk-tl-when", it.when));
        if (it.text) body.appendChild(el("div", "blk-tl-text", it.text));
        row.appendChild(body);
        box.appendChild(row);
      });
      return box;
    },

    comparison(d) {
      const box = el("div", "blk blk-compare");
      if (d.images && d.images.length === d.items.length) {
        const pics = el("div", "blk-compare-pics");
        d.images.forEach((im, i) => pics.appendChild(picture(im, d.items[i])));
        box.appendChild(pics);
      }
      const wrap = el("div", "blk-scroll");
      const t = el("table", "blk-table blk-compare-table");
      const hr = el("tr");
      hr.appendChild(el("th", "", ""));
      for (const it of d.items) hr.appendChild(el("th", "", it));
      t.appendChild(el("thead")).appendChild(hr);
      const tb = el("tbody");
      for (const r of d.rows) {
        const tr = el("tr");
        tr.appendChild(el("th", "blk-row-label", r.label));
        r.values.forEach((v) => tr.appendChild(el("td", v ? "" : "blk-blank", v || "–")));
        tb.appendChild(tr);
      }
      t.appendChild(tb);
      wrap.appendChild(t);
      box.appendChild(wrap);
      if (d.sources && d.sources.length) box.appendChild(el("div", "blk-foot", "From " + d.sources.join(", ")));
      return box;
    },

    fact_card(d) {
      const box = el("div", "blk blk-fact" + (d.image ? " has-pic" : ""));
      if (d.image) box.appendChild(picture(d.image, d.title));
      const body = el("div", "blk-fact-body");
      body.appendChild(el("div", "blk-title", d.title));
      const dl = el("dl", "blk-facts");
      for (const f of d.facts) { dl.appendChild(el("dt", "", f.label)); dl.appendChild(el("dd", "", f.value)); }
      body.appendChild(dl);
      if (d.sources && d.sources.length) {
        const row = el("div", "blk-sources");
        for (const s of d.sources) row.appendChild(el("span", "blk-chip", s));
        body.appendChild(row);
      }
      box.appendChild(body);
      return box;
    },

    image_row(d) {
      const box = el("div", "blk blk-images");
      const row = el("div", "blk-image-row n" + d.items.length);
      for (const im of d.items) row.appendChild(picture(im, im.caption || ""));
      box.appendChild(row);
      if (d.caption) box.appendChild(el("div", "blk-foot", d.caption));
      return box;
    },
    table(d) {
      const box = el("div", "blk blk-tablebox");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      const wrap = el("div", "blk-scroll");
      const t = el("table", "blk-table");
      const hr = el("tr");
      for (const c of d.columns) hr.appendChild(el("th", "", c));
      t.appendChild(el("thead")).appendChild(hr);
      const tb = el("tbody");
      for (const r of d.rows) { const tr = el("tr"); for (const c of r) tr.appendChild(el("td", "", c)); tb.appendChild(tr); }
      t.appendChild(tb);
      wrap.appendChild(t);
      box.appendChild(wrap);
      return box;
    },
    stat_tiles(d) {
      const box = el("div", "blk blk-stats n" + d.items.length);
      for (const it of d.items) {
        const tile = el("div", "blk-stat");
        tile.append(el("div", "blk-stat-value", it.value), el("div", "blk-stat-label", it.label));
        box.appendChild(tile);
      }
      return box;
    },
    pros_cons(d) {
      const box = el("div", "blk blk-proscons");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      const cols = el("div", "blk-pc-cols");
      for (const [name, list, cls] of [["Pros", d.pros, "pro"], ["Cons", d.cons, "con"]]) {
        const col = el("div", "blk-pc " + cls);
        col.appendChild(el("div", "blk-pc-head", name));
        const ul = el("ul");
        for (const x of list) ul.appendChild(el("li", "", x));
        col.appendChild(ul);
        cols.appendChild(col);
      }
      box.appendChild(cols);
      return box;
    },

    memory_saved(d, ctx) {
      const box = el("div", "blk blk-mem");
      const icon = el("span", "blk-mem-icon", "✦");
      const body = el("div", "blk-mem-body");
      body.appendChild(el("div", "blk-mem-head", "Saved to memory"));
      for (const t of d.items) body.appendChild(el("div", "blk-mem-item", t));
      box.append(icon, body);

      if (ctx && ctx.fresh) {
        try { window.dispatchEvent(new CustomEvent("allura:memory-saved", { detail: { items: d.items } })); } catch (e) {   }
      } else box.classList.add("settled");
      return box;
    },
    entity_card(d) {
      const box = el("div", "blk blk-entity kind-" + d.kind + (d.image ? " has-pic" : ""));
      if (d.image) box.appendChild(picture(d.image, d.title));
      const body = el("div", "blk-entity-body");
      const head = el("div", "blk-entity-head");
      head.appendChild(el("span", "blk-title", d.title));
      if (d.rating != null) head.appendChild(el("span", "blk-stars", "★ " + d.rating));
      body.appendChild(head);
      for (const l of d.lines) body.appendChild(el("div", "blk-entity-line", l));
      const url = safeUrl(d.url);
      if (url) {
        const a = el("a", "blk-chip", new URL(url).hostname.replace(/^www\./, ""));
        a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
        body.appendChild(a);
      }
      box.appendChild(body);
      return box;
    },
    pull_quote(d) {
      const box = el("figure", "blk blk-quote");
      box.appendChild(el("blockquote", "", "“" + d.text + "”"));
      const cap = el("figcaption");
      const url = safeUrl(d.url);
      const src = url ? el("a", "", d.source) : el("span", "", d.source);
      if (url) { src.href = url; src.target = "_blank"; src.rel = "noopener noreferrer"; }
      cap.append(el("span", "", "— "), src);
      box.appendChild(cap);
      return box;
    },
    day_plan(d) {
      const box = el("div", "blk blk-day");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      for (const it of d.items) {
        const row = el("div", "blk-day-row" + (it.done ? " done" : ""));
        row.append(el("span", "blk-day-time", it.time || ""), el("span", "blk-day-dot"), el("span", "blk-day-text", it.text));
        box.appendChild(row);
      }
      return box;
    },
    week_strip(d) {
      const box = el("div", "blk blk-week");
      const row = el("div", "blk-week-row");
      const most = Math.max(1, ...d.days.map((x) => x.n));
      for (const day of d.days) {
        const c = el("div", "blk-week-day" + (day.today ? " today" : ""));
        const bar = el("span", "blk-week-bar");
        bar.style.height = (day.n ? 6 + Math.round(26 * day.n / most) : 3) + "px";
        c.append(el("span", "blk-week-n", day.n || ""), bar, el("span", "blk-week-label", day.label));
        row.appendChild(c);
      }
      box.appendChild(row);
      if (d.note) box.appendChild(el("div", "blk-foot", d.note));
      return box;
    },
    budget_split(d) {
      const box = el("div", "blk blk-budget");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      const bar = el("div", "blk-split");
      d.parts.forEach((p, i) => { const s = el("span", "blk-c" + (i % 6)); s.style.flex = String(p.value); bar.appendChild(s); });
      box.appendChild(bar);
      const legend = el("div", "blk-legend");
      d.parts.forEach((p, i) => {
        const r = el("div", "blk-legend-row");
        r.append(el("span", "blk-swatch blk-c" + (i % 6)), el("span", "blk-legend-label", p.label), el("span", "blk-legend-pct", p.pct + "%"));
        legend.appendChild(r);
      });
      box.appendChild(legend);
      return box;
    },
    goal_ring(d) {
      const box = el("div", "blk blk-goal");
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 44 44"); svg.setAttribute("class", "blk-goal-ring");
      const mk = (cls, dash) => {
        const c = document.createElementNS(ns, "circle");
        c.setAttribute("cx", "22"); c.setAttribute("cy", "22"); c.setAttribute("r", "18"); c.setAttribute("class", cls);
        if (dash != null) c.setAttribute("stroke-dasharray", dash + " 113.1");
        return c;
      };
      svg.append(mk("bg"), mk("fg", (113.1 * d.pct / 100).toFixed(1)));
      const wrap = el("div", "blk-goal-pic");
      wrap.append(svg, el("span", "blk-goal-pct", d.pct + "%"));
      const body = el("div");
      body.appendChild(el("div", "blk-title", d.title));
      body.appendChild(el("div", "blk-goal-num", (d.unit || "") + fmt(d.done) + " of " + (d.unit || "") + fmt(d.total)));
      if (d.note) body.appendChild(el("div", "blk-foot", d.note));
      box.append(wrap, body);
      return box;
    },
    mini_board(d) {
      const box = el("div", "blk blk-board");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      const cols = el("div", "blk-board-cols n" + d.columns.length);
      for (const c of d.columns) {
        const col = el("div", "blk-board-col");
        col.appendChild(el("div", "blk-board-head", c.title + " · " + c.items.length));
        for (const t of c.items) col.appendChild(el("div", "blk-board-card", t));
        cols.appendChild(col);
      }
      box.appendChild(cols);
      return box;
    },
    countdown(d) {
      const box = el("div", "blk blk-count-down");
      box.appendChild(el("div", "blk-title", d.title));
      const row = el("div", "blk-cd-row");
      box.appendChild(row);
      if (d.note) box.appendChild(el("div", "blk-foot", d.note));
      const tick = () => {
        let s = Math.max(0, Math.round(d.at - Date.now() / 1000));
        const parts = [[Math.floor(s / 86400), "days"], [Math.floor(s % 86400 / 3600), "hrs"], [Math.floor(s % 3600 / 60), "min"]];
        if (s < 86400) parts.shift(), parts.push([s % 60, "sec"]);
        row.textContent = "";
        for (const [n, u] of parts) {
          const c = el("div", "blk-cd-cell");
          c.append(el("span", "blk-cd-n", String(n).padStart(2, "0")), el("span", "blk-cd-u", u));
          row.appendChild(c);
        }
        if (s <= 0) { row.textContent = ""; row.appendChild(el("div", "blk-cd-now", "It's time")); return false; }
        return true;
      };
      tick();
      const t = setInterval(() => { if (!box.isConnected || !tick()) clearInterval(t); }, 1000);
      return box;
    },
    recipe(d) {
      const box = el("div", "blk blk-recipe");
      const head = el("div", "blk-head");
      head.appendChild(el("span", "blk-title", d.title));
      const meta = [d.minutes ? d.minutes + " min" : "", d.servings ? "serves " + d.servings : ""].filter(Boolean).join(" · ");
      if (meta) head.appendChild(el("span", "blk-count", meta));
      box.appendChild(head);
      const cols = el("div", "blk-recipe-cols");
      if (d.ingredients.length) {
        const ing = el("div", "blk-recipe-ing");
        ing.appendChild(el("div", "blk-pc-head", "You'll need"));
        const ul = el("ul");
        for (const x of d.ingredients) {
          const li = el("li");
          const cb = el("input"); cb.type = "checkbox";
          li.append(cb, el("span", "", " " + x));
          ul.appendChild(li);
        }
        ing.appendChild(ul);
        cols.appendChild(ing);
      }
      if (d.steps.length) {
        const st = el("div", "blk-recipe-steps");
        st.appendChild(el("div", "blk-pc-head", "Steps"));
        const ol = el("ol", "blk-step-list");
        d.steps.forEach((s, i) => {
          const li = el("li", "blk-step");
          li.appendChild(el("span", "blk-num", i + 1));
          const b = el("div", "blk-step-text", s.text);
          if (s.minutes) b.appendChild(el("span", "blk-badge tone-accent", " " + s.minutes + " min"));
          li.appendChild(b);
          ol.appendChild(li);
        });
        st.appendChild(ol);
        cols.appendChild(st);
      }
      box.appendChild(cols);
      return box;
    },
    money_math(d) {
      const box = el("div", "blk blk-money");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      for (const r of d.rows) {
        const row = el("div", "blk-money-row");
        row.append(el("span", "", r.label), el("span", "blk-money-v", r.value));
        box.appendChild(row);
      }
      const tot = el("div", "blk-money-row total");
      tot.append(el("span", "", d.total.label), el("span", "blk-money-v", d.total.value));
      box.appendChild(tot);
      return box;
    },
    takeaways(d) {
      const box = el("div", "blk blk-takeaways");
      box.appendChild(el("div", "blk-title", d.title));
      const ul = el("ul");
      for (const t of d.items) ul.appendChild(el("li", "", t));
      box.appendChild(ul);
      return box;
    },
    rating_meter(d) {
      const box = el("div", "blk blk-rating");
      const head = el("div", "blk-head");
      head.append(el("span", "blk-title", d.title), el("span", "blk-rating-n", fmt(d.value) + " / " + fmt(d.max)));
      box.appendChild(head);
      const bar = el("div", "blk-bar");
      const fill = el("span", "blk-bar-fill");
      fill.style.width = Math.round(100 * d.value / d.max) + "%";
      bar.appendChild(fill);
      box.appendChild(bar);
      const foot = [d.count ? d.count.toLocaleString() + " ratings" : "", d.note || ""].filter(Boolean).join(" · ");
      if (foot) box.appendChild(el("div", "blk-foot", foot));
      return box;
    },
    fact_check(d) {
      const LABEL = { confirmed: "True", likely: "Mostly true", mixed: "Mixed", unclear: "Unclear", false: "False" };
      const box = el("div", "blk blk-verdict v-" + d.verdict);
      box.appendChild(el("span", "blk-verdict-tag", LABEL[d.verdict] || d.verdict));
      const body = el("div");
      body.appendChild(el("div", "blk-verdict-claim", d.claim));
      if (d.note) body.appendChild(el("div", "blk-foot", d.note));
      box.appendChild(body);
      return box;
    },
    source_trust(d) {
      const box = el("div", "blk blk-trust");
      box.appendChild(el("div", "blk-title", "How much to trust each source"));
      for (const it of d.items) {
        const row = el("div", "blk-trust-row");
        const url = safeUrl(it.url);
        const name = url ? el("a", "blk-trust-name", it.label) : el("span", "blk-trust-name", it.label);
        if (url) { name.href = url; name.target = "_blank"; name.rel = "noopener noreferrer"; }
        const dots = el("span", "blk-trust-dots lv-" + it.level, it.level === "high" ? "●●●" : it.level === "medium" ? "●●○" : "●○○");
        row.append(name, el("span", "blk-trust-kind", it.kind || ""), dots);
        box.appendChild(row);
      }
      return box;
    },
    definition(d) {
      const box = el("div", "blk blk-def");
      const head = el("div", "blk-def-head");
      head.appendChild(el("span", "blk-def-term", d.term));
      if (d.kind) head.appendChild(el("span", "blk-def-kind", d.kind));
      box.append(head, el("div", "blk-def-text", d.text));
      if (d.source) box.appendChild(el("div", "blk-foot", d.source));
      return box;
    },
    spec_sheet(d) {
      const box = el("div", "blk blk-specs");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      const dl = el("dl", "blk-facts blk-spec-grid");
      for (const r of d.rows) { dl.appendChild(el("dt", "", r.label)); dl.appendChild(el("dd", "", r.value)); }
      box.appendChild(dl);
      if (d.source) box.appendChild(el("div", "blk-foot", "From " + d.source));
      return box;
    },
    ranked_list(d) {
      const box = el("div", "blk blk-ranked");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      d.items.forEach((it, i) => {
        const row = el("div", "blk-rank-row");
        row.appendChild(el("span", "blk-num", i + 1));
        const body = el("div", "blk-rank-body");
        const url = safeUrl(it.url);
        const name = url ? el("a", "blk-rank-name", it.text) : el("span", "blk-rank-name", it.text);
        if (url) { name.href = url; name.target = "_blank"; name.rel = "noopener noreferrer"; }
        body.appendChild(name);
        if (it.note) body.appendChild(el("div", "blk-rank-note", it.note));
        row.appendChild(body);
        if (it.score) row.appendChild(el("span", "blk-rank-score", it.score));
        box.appendChild(row);
      });
      return box;
    },
    price_history(d) {
      const box = el("div", "blk blk-history");
      const head = el("div", "blk-head");
      head.appendChild(el("span", "blk-title", d.title));
      if (d.now) head.appendChild(el("span", "blk-rating-n", d.now));
      box.appendChild(head);
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 200 50"); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("class", "blk-spark");
      const lo = Math.min(...d.points), hi = Math.max(...d.points), span = hi - lo || 1;
      const pts = d.points.map((p, i) => (200 * i / (d.points.length - 1)).toFixed(1) + "," + (46 - 42 * (p - lo) / span).toFixed(1));
      const line = document.createElementNS(ns, "polyline");
      line.setAttribute("points", pts.join(" "));
      svg.appendChild(line);
      box.appendChild(svg);
      if (d.note) box.appendChild(el("div", "blk-foot", d.note));
      return box;
    },
    store_prices(d) {
      const box = el("div", "blk blk-stores");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      for (const it of d.items) {
        const url = safeUrl(it.url);
        const row = url ? el("a", "blk-store-row" + (it.best ? " best" : "")) : el("div", "blk-store-row" + (it.best ? " best" : ""));
        if (url) { row.href = url; row.target = "_blank"; row.rel = "noopener noreferrer"; }
        row.appendChild(el("span", "blk-store-name", it.store));
        if (it.best) row.appendChild(el("span", "blk-badge tone-good", "Lowest"));
        row.appendChild(el("span", "blk-store-price", it.price));
        box.appendChild(row);
      }
      return box;
    },
    open_now(d) {
      const box = el("div", "blk blk-open " + (d.open ? "is-open" : "is-closed"));
      box.appendChild(el("span", "blk-open-dot"));
      const body = el("div");
      body.appendChild(el("div", "blk-title", d.name));
      body.appendChild(el("div", "blk-open-state", (d.open ? "Open now" : "Closed") + (d.until ? (d.open ? " · until " : " · opens ") + d.until : "")));
      if (d.note) body.appendChild(el("div", "blk-foot", d.note));
      box.appendChild(body);
      return box;
    },
    area_scores(d) {
      const box = el("div", "blk blk-area");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      for (const it of d.items) {
        const row = el("div", "blk-area-row");
        const bar = el("div", "blk-bar");
        const fill = el("span", "blk-bar-fill");
        fill.style.width = Math.round(it.value) + "%";
        bar.appendChild(fill);
        row.append(el("span", "blk-area-label", it.label), bar, el("span", "blk-area-n", String(Math.round(it.value))));
        box.appendChild(row);
      }
      return box;
    },
    where_it_sits(d) {
      const box = el("div", "blk blk-sits");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      const track = el("div", "blk-sits-track");
      const pin = el("span", "blk-sits-pin");
      pin.style.left = Math.round(d.value) + "%";
      track.appendChild(pin);
      const ends = el("div", "blk-sits-ends");
      ends.append(el("span", "", d.low), el("span", "", d.high));
      box.append(track, ends);
      if (d.note) box.appendChild(el("div", "blk-foot", d.note));
      return box;
    },
    memory_link(d) {
      const box = el("div", "blk blk-memlink");
      box.appendChild(el("span", "blk-mem-icon", "↺"));
      const body = el("div");
      body.appendChild(el("div", "blk-mem-head", d.note || "From what you've told me"));
      const row = el("div", "blk-sources");
      for (const t of d.items) row.appendChild(el("span", "blk-chip", t));
      body.appendChild(row);
      box.appendChild(body);
      return box;
    },
    quick_quiz(d) {
      const box = el("div", "blk blk-quiz");
      box.appendChild(el("div", "blk-title", d.question));
      const opts = el("div", "blk-quiz-opts");
      d.options.forEach((o, i) => {
        const b = el("button", "blk-quiz-opt", o);
        b.type = "button";
        b.addEventListener("click", () => {
          for (const x of opts.children) x.disabled = true;
          b.classList.add(i === d.answer ? "right" : "wrong");
          opts.children[d.answer].classList.add("right");
        });
        opts.appendChild(b);
      });
      box.appendChild(opts);
      return box;
    },

    flow(d) {
      const box = el("div", "blk blk-flow");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      d.nodes.forEach((n, i) => {
        if (i) box.appendChild(el("div", "blk-flow-arrow", "↓"));
        const node = el("div", "blk-flow-node");
        node.appendChild(el("div", "blk-flow-label", n.label));
        if (n.note) node.appendChild(el("div", "blk-flow-note", n.note));
        box.appendChild(node);
      });
      return box;
    },
    cycle(d) {
      const box = el("div", "blk blk-cycle");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      const ring = el("div", "blk-cycle-ring n" + d.nodes.length);
      d.nodes.forEach((n, i) => {
        const node = el("div", "blk-cycle-node");
        node.append(el("span", "blk-num", i + 1), el("span", "blk-flow-label", n.label));
        if (n.note) node.appendChild(el("div", "blk-flow-note", n.note));
        ring.appendChild(node);
      });
      box.appendChild(ring);
      box.appendChild(el("div", "blk-foot", "↻ then it starts again"));
      return box;
    },
    bars(d) {
      const box = el("div", "blk blk-bars");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      const most = Math.max(...d.items.map((i) => i.value)) || 1;
      for (const it of d.items) {
        const row = el("div", "blk-bars-row");
        const bar = el("div", "blk-bars-track");
        const fill = el("span", "blk-bars-fill");
        fill.style.width = Math.max(2, Math.round(100 * it.value / most)) + "%";
        bar.appendChild(fill);
        row.append(el("span", "blk-bars-label", it.label), bar,
                   el("span", "blk-bars-n", it.shown || (fmt(it.value) + (d.unit ? " " + d.unit : ""))));
        box.appendChild(row);
      }
      return box;
    },
    breakdown(d) {
      const box = el("div", "blk blk-breakdown");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      const grid = el("div", "blk-bd-grid");
      d.groups.forEach((g, i) => {
        const c = el("div", "blk-bd-card");
        c.appendChild(el("span", "blk-swatch blk-c" + (i % 6)));
        c.appendChild(el("div", "blk-flow-label", g.label));
        if (g.note) c.appendChild(el("div", "blk-flow-note", g.note));
        grid.appendChild(c);
      });
      box.appendChild(grid);
      return box;
    },
    layers(d) {
      const box = el("div", "blk blk-layers");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      d.groups.forEach((g, i) => {
        const l = el("div", "blk-layer blk-c" + (i % 6));
        l.style.marginLeft = l.style.marginRight = (i * 10) + "px";
        l.appendChild(el("div", "blk-flow-label", g.label));
        if (g.note) l.appendChild(el("div", "blk-flow-note", g.note));
        box.appendChild(l);
      });
      return box;
    },
    cause_effect(d) {
      const box = el("div", "blk blk-cause");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      for (const r of d.rows) {
        const row = el("div", "blk-cause-row");
        row.append(el("div", "blk-cause-a", r.a), el("span", "blk-cause-arrow", "→"), el("div", "blk-cause-b", r.b));
        box.appendChild(row);
      }
      return box;
    },
    before_after(d) {
      const box = el("div", "blk blk-ba");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      const head = el("div", "blk-ba-row head");
      head.append(el("span", "", ""), el("span", "", "Before"), el("span", "", "Now"));
      box.appendChild(head);
      for (const r of d.rows) {
        const row = el("div", "blk-ba-row");
        row.append(el("span", "blk-row-label", r.a), el("span", "blk-ba-old", r.b), el("span", "blk-ba-new", r.c));
        box.appendChild(row);
      }
      return box;
    },
    glossary(d) {
      const box = el("div", "blk blk-glossary");
      if (d.title) box.appendChild(el("div", "blk-title", d.title));
      const dl = el("dl");
      for (const r of d.rows) { dl.appendChild(el("dt", "", r.a)); dl.appendChild(el("dd", "", r.b)); }
      box.appendChild(dl);
      return box;
    },
    card(d, ctx) {

      if (!ctx || !ctx.card) return null;
      const c = ctx.card(d);
      if (c) c.classList.add("in-bubble", "blk");
      return c;
    },
  };

  function draw(block, ctx) {
    const f = block && DRAW[block.type];
    if (!f) return null;
    try {
      const node = f(block.data || {}, ctx || {});
      if (node) { node.dataset.block = block.id || ""; node.dataset.type = block.type; }
      return node;
    } catch (e) {
      return null;
    }
  }

  function fill(bubbleEl, text, blocks, ctx) {
    text = text || "";
    const list = (blocks || []).filter((b) => b && DRAW[b.type])
      .map((b) => Object.assign({}, b, { at: Math.max(0, Math.min(text.length, Number(b.at) || 0)) }))
      .sort((a, b) => a.at - b.at);
    let cur = 0, drew = 0;
    const piece = (s) => {
      if (!s.trim()) return;
      const p = el("div", "blk-text");
      ctx.markdown(p, s.trim());
      bubbleEl.appendChild(p);
    };
    for (const b of list) {
      piece(text.slice(cur, b.at));
      cur = Math.max(cur, b.at);
      const node = draw(b, ctx);
      if (node) { bubbleEl.appendChild(node); drew++; }
    }
    piece(text.slice(cur));
    if (drew) bubbleEl.classList.add("has-blocks");
    return drew;
  }

  function hideMarkers(text) {
    return String(text || "").replace(/\[\[\s*b\d{1,2}\s*\]\]/g, "").replace(/\[\[?b?\d{0,2}$/, "");
  }

  window.AlluraBlocks = { draw, fill, hideMarkers, types: Object.keys(DRAW) };
})();
