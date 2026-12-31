/* Live releases
 *
 * Every app release on GitHub (tags like astra-v1.2.4, launcher-v1.0.5, allura-v0.3.0) shows up on the
 * Updates page and the home page by itself, with the notes written on the GitHub release. No site change needed.
 *
 * - A written update covers a release when its front matter lists it, e.g. `release: astra-v1.2.4`.
 *   Releases at or below the newest covered version of each app never get an automatic card, so the written
 *   post always wins and old test builds don't come back.
 * - Version numbers marked with data-live-version="astra" (or launcher, allura) switch to the newest release.
 * - If GitHub can't be reached, the page simply shows the written updates as before.
 */
(() => {
  const REPO = "FollowMalt/Essence-Systems";
  const API = `https://api.github.com/repos/${REPO}/releases?per_page=50`;
  const CACHE_KEY = "essence-releases-v1";
  const CACHE_MS = 10 * 60 * 1000;

  // Tag prefix -> how it shows on the site. `project` must be a key in _data/projects.yml.
  const APPS = {
    astra: { name: "Astra", project: "astra" },
    launcher: { name: "Essence Launcher", project: "essence" },
    allura: { name: "Allura", project: "allura" },
  };

  const lists = document.querySelectorAll("[data-live-releases]");
  const versions = document.querySelectorAll("[data-live-version]");
  if (!lists.length && !versions.length) return;

  const parseTag = (tag) => {
    const m = /^([a-z]+)-v(\d+(?:\.\d+)*)(?:-?([0-9A-Za-z.-]+))?$/.exec(tag || "");
    if (!m || !APPS[m[1]]) return null;
    return { app: m[1], version: m[2], suffix: m[3] || "" };
  };
  const cmp = (a, b) => {
    const x = a.split(".").map(Number), y = b.split(".").map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d;
    }
    return 0;
  };
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Release notes are plain text with "- " bullet lines. Turn that into paragraphs and a list, nothing fancier.
  const notesToHtml = (body) => {
    const out = [];
    let para = [], items = [];
    const flushPara = () => { if (para.length) out.push(`<p>${esc(para.join(" "))}</p>`); para = []; };
    const flushList = () => { if (items.length) out.push(`<ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`); items = []; };
    (body || "").replace(/\r/g, "").split("\n").forEach((raw) => {
      const line = raw.trim().replace(/^#+\s*/, "").replace(/\*\*(.+?)\*\*/g, "$1");
      const bullet = /^[-*•]\s+(.*)$/.exec(line);
      if (bullet) { flushPara(); items.push(bullet[1]); }
      else if (!line) { flushPara(); flushList(); }
      else { flushList(); para.push(line); }
    });
    flushPara(); flushList();
    return out.join("");
  };

  const site = window.ESSENCE_SITE || {};
  const projectInfo = (key) => (site.projects || {})[key] || null;

  const card = (r) => {
    const app = APPS[r.app];
    const beta = r.prerelease || /beta/i.test(r.suffix);
    const label = `${app.name} ${r.version}${beta ? " beta" : ""}`;
    const date = new Date(r.published_at);
    const art = document.createElement("article");
    art.className = "update update--live reveal is-visible";
    art.dataset.project = app.project;
    const proj = projectInfo(app.project);
    if (proj && proj.color) art.style.setProperty("--tag", proj.color);
    art.innerHTML =
      `<div class="update-meta"><span class="tag">${esc(proj ? proj.name : app.name)}</span>` +
      `<time datetime="${date.toISOString()}">${date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</time>` +
      `<span class="live-chip">${beta ? "Beta release" : "New release"}</span></div>` +
      `<h3>${esc(label)} is out</h3>` +
      (notesToHtml(r.body) || `<p>${esc(label)} is available now.</p>`) +
      `<p class="live-more">Get it through the <a href="${esc(site.download || "download.html")}">Essence Launcher</a>, which updates your apps for you.</p>`;
    art._date = date;
    return art;
  };

  const render = (releases) => {
    const parsed = releases
      .filter((r) => !r.draft)
      .map((r) => Object.assign({}, r, parseTag(r.tag_name)))
      .filter((r) => r.app);

    // Newest stable version per app, for the live version numbers.
    const newest = {};
    parsed.filter((r) => !r.prerelease).forEach((r) => {
      if (!newest[r.app] || cmp(r.version, newest[r.app]) > 0) newest[r.app] = r.version;
    });
    versions.forEach((el) => { const v = newest[el.dataset.liveVersion]; if (v) el.textContent = v; });

    lists.forEach((list) => {
      // What the written updates already cover.
      const covered = {};
      list.querySelectorAll("[data-release]").forEach((el) => {
        el.dataset.release.split(/[\s,]+/).forEach((tag) => {
          const t = parseTag(tag);
          if (t && (!covered[t.app] || cmp(t.version, covered[t.app]) > 0)) covered[t.app] = t.version;
        });
      });
      const fresh = parsed
        .filter((r) => !covered[r.app] || cmp(r.version, covered[r.app]) > 0)
        .sort((a, b) => new Date(b.published_at) - new Date(a.published_at));
      if (!fresh.length) return;

      // Slot each new card in by date, newest first.
      fresh.forEach((r) => {
        const el = card(r);
        const later = [...list.querySelectorAll(".update")].find((u) => {
          const t = u.querySelector("time");
          return t && new Date(t.getAttribute("datetime")) < el._date;
        });
        list.insertBefore(el, later || null);
      });

      // Keep the active project filter.
      const active = document.querySelector('[data-filter][aria-pressed="true"]');
      const f = active ? active.dataset.filter : "all";
      list.querySelectorAll(".update").forEach((u) => u.classList.toggle("is-hidden", f !== "all" && !u.dataset.project.split(" ").includes(f)));

      // Short lists (the home page) keep their length.
      const limit = Number(list.dataset.limit || 0);
      if (limit) [...list.querySelectorAll(".update")].slice(limit).forEach((u) => u.remove());
    });
  };

  const cached = (() => {
    try {
      const c = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
      return c && Date.now() - c.at < CACHE_MS ? c.data : null;
    } catch (e) { return null; }
  })();
  if (cached) { render(cached); return; }

  fetch(API, { headers: { Accept: "application/vnd.github+json" } })
    .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
    .then((data) => {
      const slim = data.map(({ tag_name, name, body, draft, prerelease, published_at }) => ({ tag_name, name, body, draft, prerelease, published_at }));
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data: slim })); } catch (e) {}
      render(slim);
    })
    .catch(() => {});
})();
