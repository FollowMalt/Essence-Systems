/* Private reports page: logs in to the reports service and shows
   Astra and Allura feedback, grouped into issues by area. */
(function () {
  "use strict";

  var qs = new URLSearchParams(location.search);
  if (qs.get("api")) localStorage.setItem("rp_api", qs.get("api"));
  var API = String(qs.get("api") || window.REPORTS_API || localStorage.getItem("rp_api") || "").replace(/\/+$/, "");

  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var APP_NAME = { astra: "Astra", allura: "Allura", launcher: "Essence Launcher" };
  var APPS = ["astra", "allura", "launcher"];

  var state = { token: localStorage.getItem("rp_token"), view: "issues", app: "", status: "open", sort: "recent", q: "", issues: [], areas: {}, reports: [], openId: null };

  // ---------- time ----------
  function ago(t) {
    var s = Math.round((Date.now() - t) / 1000);
    if (s < 60) return "just now";
    var m = Math.round(s / 60); if (m < 60) return m + " min ago";
    var h = Math.round(m / 60); if (h < 24) return h + " h ago";
    var d = Math.round(h / 24); if (d < 30) return d + (d === 1 ? " day ago" : " days ago");
    return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  function when(t) { return new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); }

  // ---------- server ----------
  function api(path, opts) {
    opts = opts || {};
    var headers = { "content-type": "application/json" };
    if (state.token) headers.authorization = "Bearer " + state.token;
    return fetch(API + path, { method: opts.method || "GET", headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined })
      .then(function (r) {
        if (opts.raw) return r;
        return r.json().catch(function () { return { ok: false, error: "The server sent something unexpected." }; }).then(function (data) {
          if (r.status === 401 && path !== "/admin/login") { logout("Your login ran out. Please log in again."); throw new Error("login"); }
          if (!data.ok && !opts.quiet) throw new Error(data.error || "Something went wrong.");
          return data;
        });
      });
  }

  // ---------- login ----------
  function showError(msg) { var e = $("#login-error"); e.textContent = msg || ""; e.hidden = !msg; }

  function loggedIn(on) {
    $("#login").hidden = on;
    $("#session").hidden = !on;
    $("#app").hidden = !on;
    $("#hello").hidden = on;
  }

  function logout(msg) {
    state.token = null;
    localStorage.removeItem("rp_token");
    loggedIn(false);
    showError(msg || "");
  }

  $("#login").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!API) return showError("The reports service isn't connected yet, so there is nothing to log in to.");
    var btn = $("#login button"); btn.disabled = true;
    api("/admin/login", { method: "POST", body: { password: $("#password").value }, quiet: true })
      .then(function (d) {
        if (!d.ok) throw new Error(d.error);
        state.token = d.token; localStorage.setItem("rp_token", d.token);
        $("#password").value = ""; showError(""); loggedIn(true); loadAll();
      })
      .catch(function (err) { showError(err.message === "Failed to fetch" ? "Can't reach the reports service right now." : err.message); })
      .then(function () { btn.disabled = false; });
  });
  $("#logout").addEventListener("click", function () { logout(); });
  $("#keys").addEventListener("click", openKeys);
  $("#refresh").addEventListener("click", function () { loadAll(); });
  $("#export").addEventListener("click", function () {
    api("/admin/export", { raw: true }).then(function (r) { return r.blob(); }).then(function (b) {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = "essence-reports-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.appendChild(a); a.click(); a.remove();
    });
  });

  // ---------- filters ----------
  $$("[data-view]").forEach(function (b) {
    b.addEventListener("click", function () {
      state.view = b.dataset.view;
      $$("[data-view]").forEach(function (x) { x.classList.toggle("is-on", x === b); x.setAttribute("aria-selected", x === b); });
      $("#issues-view").hidden = state.view !== "issues";
      $("#reports-view").hidden = state.view !== "reports";
      $("#f-status").hidden = $("#f-sort").hidden = state.view !== "issues";
      if (state.view === "reports") loadReports(); else renderIssues();
    });
  });
  $$("#f-app button").forEach(function (b) {
    b.addEventListener("click", function () {
      state.app = b.dataset.v;
      $$("#f-app button").forEach(function (x) { x.classList.toggle("is-on", x === b); });
      state.view === "reports" ? loadReports() : renderIssues();
    });
  });
  $("#f-status").addEventListener("change", function (e) { state.status = e.target.value; loadIssues(); });
  $("#f-sort").addEventListener("change", function (e) { state.sort = e.target.value; renderIssues(); });
  var qTimer;
  $("#f-q").addEventListener("input", function (e) {
    state.q = e.target.value.trim().toLowerCase();
    clearTimeout(qTimer);
    qTimer = setTimeout(function () { state.view === "reports" ? loadReports() : renderIssues(); }, 250);
  });

  // ---------- loading ----------
  function loadAll() { return Promise.all([loadStats(), loadIssues()]).then(function () { if (state.view === "reports") loadReports(); }).catch(noop); }
  function noop() {}

  function loadStats() {
    return api("/admin/stats").then(function (d) {
      state.areas = d.areas;
      if (d.app_names) { APP_NAME = d.app_names; APPS = d.apps || APPS; }
      var s = d.stats;
      $("#stats").innerHTML =
        stat(s.open_issues, "open issues") +
        APPS.map(function (a) { return stat((s.open_by_app || {})[a], APP_NAME[a], a); }).join("") +
        stat(s.reports_week, "reports this week") + stat(s.reports, "reports in total");
      var warn = $("#unsorted");
      if (warn) warn.remove();
      if (s.unsorted > 0) {
        $("#stats").insertAdjacentHTML("afterend",
          '<div class="rp-warn" id="unsorted"><span>' + s.unsorted + (s.unsorted === 1 ? " report isn't" : " reports aren't") +
          ' in any issue yet.</span><button class="rp-btn rp-btn--small rp-btn--gold" type="button">Sort them</button></div>');
        $("#unsorted button").addEventListener("click", function (e) {
          e.target.disabled = true; e.target.textContent = "Sorting…";
          api("/admin/reports/sort-unsorted", { method: "POST" }).then(function () { return afterChange(); }).catch(noop);
        });
      }
    });
  }
  function stat(n, label, cls) { return '<div class="rp-stat ' + (cls || "") + '"><b>' + (n || 0) + "</b><span>" + label + "</span></div>"; }

  function loadIssues() {
    $("#issues-view").innerHTML = '<p class="rp-empty">Loading…</p>';
    return api("/admin/issues?status=" + state.status).then(function (d) { state.issues = d.issues; renderIssues(); });
  }

  // ---------- issues ----------
  function matches(i) {
    if (state.app && i.app !== state.app) return false;
    if (!state.q) return true;
    var hay = [i.title, i.auto_title, i.ai_summary, i.area, (i.words || []).join(" "), (i.details || []).map(function (d) { return d.text; }).join(" ")].join(" ").toLowerCase();
    return hay.indexOf(state.q) !== -1;
  }

  function renderIssues() {
    var list = state.issues.filter(matches);
    var box = $("#issues-view");
    if (!list.length) {
      box.innerHTML = '<p class="rp-empty">' + (state.issues.length ? "Nothing matches." : "No " + (state.status === "all" ? "" : state.status + " ") + "issues yet. Reports show up here as soon as someone presses the report button.") + "</p>";
      return;
    }
    var sorter = state.sort === "count" ? function (a, b) { return b.count - a.count || b.last_seen - a.last_seen; } : function (a, b) { return b.last_seen - a.last_seen; };
    var html = "";
    APPS.forEach(function (app) {
      var mine = list.filter(function (i) { return i.app === app; });
      if (!mine.length) return;
      var byArea = {};
      mine.forEach(function (i) { (byArea[i.area] = byArea[i.area] || []).push(i); });
      var areas = Object.keys(byArea).sort(function (a, b) {
        var ca = byArea[a].reduce(function (n, i) { return n + i.count; }, 0), cb = byArea[b].reduce(function (n, i) { return n + i.count; }, 0);
        return cb - ca;
      });
      html += '<section class="rp-app rp-app--' + app + '"><h2 class="rp-app__name">' + APP_NAME[app] + ' <span>' + mine.length + (mine.length === 1 ? " issue" : " issues") + '</span></h2><div class="rp-areas">';
      areas.forEach(function (area) {
        var items = byArea[area].sort(sorter);
        html += '<div class="rp-area"><h3>' + esc(area) + ' <span>' + items.length + '</span></h3><div class="rp-grid">' + items.map(card).join("") + "</div></div>";
      });
      html += "</div></section>";
    });
    box.innerHTML = html;
    $$(".rp-card", box).forEach(function (c) { c.addEventListener("click", function () { openIssue(Number(c.dataset.id)); }); });
  }

  function kindChips(kinds) {
    return Object.keys(kinds || {}).map(function (k) { return '<span class="rp-chip rp-chip--' + esc(k) + '">' + esc(k) + (kinds[k] > 1 ? " " + kinds[k] : "") + "</span>"; }).join("");
  }

  function card(i) {
    var details = (i.details || []).slice(-3).reverse();
    var hot = i.count >= 10 ? " is-hot" : i.count >= 3 ? " is-warm" : "";
    return '<button class="rp-card' + hot + (i.status !== "open" ? " is-" + i.status : "") + '" data-id="' + i.id + '">' +
      '<div class="rp-card__top"><span class="rp-count" title="People who reported this">' + i.count + '</span>' +
      '<div class="rp-card__chips">' + kindChips(i.kinds) + (i.status !== "open" ? '<span class="rp-chip">' + i.status + "</span>" : "") + "</div></div>" +
      '<h4 class="rp-card__title">' + esc(i.title) + "</h4>" +
      '<p class="rp-card__sum">' + esc(i.ai_summary || i.summary) + "</p>" +
      (details.length ? '<div class="rp-card__new"><b>New details</b><ul>' + details.map(function (d) { return "<li>" + esc(d.text) + "</li>"; }).join("") + "</ul></div>" : "") +
      '<p class="rp-card__meta">' + (i.versions.length ? "v" + esc(i.versions[i.versions.length - 1]) + " · " : "") + "last report " + ago(i.last_seen) + "</p>" +
      "</button>";
  }

  // ---------- one issue ----------
  var drawer = $("#drawer");
  function closeDrawer() { drawer.classList.remove("is-open"); drawer.setAttribute("aria-hidden", "true"); state.openId = null; document.body.style.overflow = ""; }
  $$("[data-close]", drawer).forEach(function (el) { el.addEventListener("click", closeDrawer); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && state.openId) closeDrawer(); });

  function openIssue(id) {
    state.openId = id;
    drawer.classList.add("is-open"); drawer.setAttribute("aria-hidden", "false"); document.body.style.overflow = "hidden";
    $("#drawer-body").innerHTML = '<p class="rp-empty">Loading…</p>';
    api("/admin/issues/" + id).then(renderIssue).catch(function (e) { $("#drawer-body").innerHTML = '<p class="rp-error">' + esc(e.message) + "</p>"; });
  }

  function issueOptions(app, exceptId, label) {
    var others = state.issues.filter(function (i) { return i.app === app && i.id !== exceptId; });
    return '<option value="">' + label + "</option>" + others.map(function (i) {
      return '<option value="' + i.id + '">#' + i.id + " " + esc(i.title.slice(0, 60)) + " (" + i.count + ")</option>";
    }).join("");
  }

  function renderIssue(d) {
    var i = d.issue;
    var areas = (state.areas[i.app] || []).map(function (a) { return '<option' + (a === i.area ? " selected" : "") + ">" + esc(a) + "</option>"; }).join("");
    var html =
      '<p class="eyebrow rp-eyebrow--' + i.app + '">' + APP_NAME[i.app] + " · issue #" + i.id + "</p>" +
      '<form class="rp-title-form" id="title-form"><textarea id="d-title" rows="2" aria-label="Title">' + esc(i.title) + "</textarea>" +
      '<div class="rp-row"><button class="rp-btn rp-btn--small" type="submit">Save title</button>' +
      (i.title_locked ? '<button class="rp-btn rp-btn--small rp-btn--quiet" type="button" id="title-auto">Use the automatic title</button>' : "") + "</div></form>" +
      '<div class="rp-row rp-status">' + ["open", "fixed", "ignored"].map(function (s) {
        return '<button class="rp-btn rp-btn--small' + (i.status === s ? " is-on" : "") + '" data-status="' + s + '">' + { open: "Open", fixed: "Mark fixed", ignored: "Ignore" }[s] + "</button>";
      }).join("") + "</div>" +
      '<div class="rp-summary">' +
      (i.ai_summary ? '<p class="rp-summary__ai">' + esc(i.ai_summary) + "</p>" : "") +
      '<p class="muted">' + esc(i.summary) + "</p>" +
      '<p class="fine">First reported ' + when(i.first_seen) + ", last " + ago(i.last_seen) + (i.versions.length ? " · versions " + esc(i.versions.join(", ")) : "") + "</p>" +
      "</div>" +
      (i.details.length ? '<div class="rp-block"><h3>New details people added</h3><ul class="rp-details">' + i.details.slice().reverse().map(function (x) {
        return "<li>" + esc(x.text) + ' <span class="fine">' + (x.version ? "v" + esc(x.version) + " · " : "") + ago(x.at) + "</span></li>";
      }).join("") + "</ul></div>" : "") +
      '<div class="rp-block rp-tools"><label>Area <select id="d-area">' + areas + "</select></label>" +
      '<label>Same problem as <select id="d-merge">' + issueOptions(i.app, i.id, "Merge into…") + "</select></label></div>" +
      '<div class="rp-row"><button class="rp-btn rp-btn--small rp-btn--quiet" type="button" id="d-resort" title="Split and sort every report in this issue again, with the newest sorting rules">Sort these reports again</button></div>' +
      '<div class="rp-block"><h3>Reports (' + d.pieces.length + ")</h3>" + d.pieces.map(function (p) { return piece(p, i); }).join("") + "</div>";
    $("#drawer-body").innerHTML = html;
    bindIssue(i);
  }

  function piece(p, i) {
    var full = p.message && p.message.trim() !== p.text.trim();
    var extra = p.extra ? '<details class="rp-extra"><summary>Extra info from the app</summary><pre>' + esc(prettyExtra(p.extra)) + "</pre></details>" : "";
    return '<article class="rp-piece" data-piece="' + p.piece_id + '" data-report="' + esc(p.report_id) + '">' +
      '<p class="rp-piece__text">' + esc(p.text) + "</p>" +
      (full ? '<details class="rp-full"><summary>Whole report</summary><p>' + esc(p.message) + "</p></details>" : "") + extra +
      '<p class="rp-piece__meta"><span class="rp-chip rp-chip--' + esc(p.kind) + '">' + esc(p.kind) + "</span>" +
      (p.version ? "<span>v" + esc(p.version) + "</span>" : "") + (p.platform ? "<span>" + esc(p.platform) + "</span>" : "") +
      (p.contact ? '<span class="rp-contact">' + esc(p.contact) + "</span>" : "") + "<span>" + when(p.created_at) + "</span></p>" +
      '<div class="rp-row"><select class="rp-move" aria-label="Move this report"><option value="">Move to…</option><option value="new">A new issue of its own</option>' +
      issueOptions(i.app, i.id, "").replace('<option value=""></option>', "") + "</select>" +
      '<button class="rp-btn rp-btn--small rp-btn--quiet rp-del" type="button">Delete report</button></div></article>';
  }

  function prettyExtra(x) { try { return JSON.stringify(JSON.parse(x), null, 2); } catch (e) { return x; } }

  function afterChange() { return Promise.all([loadIssues(), loadStats()]).catch(noop); }

  function bindIssue(i) {
    $("#title-form").addEventListener("submit", function (e) {
      e.preventDefault();
      api("/admin/issues/" + i.id, { method: "PATCH", body: { title: $("#d-title").value } }).then(function (d) { renderIssue(d); afterChange(); });
    });
    var auto = $("#title-auto");
    if (auto) auto.addEventListener("click", function () {
      api("/admin/issues/" + i.id, { method: "PATCH", body: { title: "" } }).then(function (d) { renderIssue(d); afterChange(); });
    });
    $$("[data-status]").forEach(function (b) {
      b.addEventListener("click", function () {
        api("/admin/issues/" + i.id, { method: "PATCH", body: { status: b.dataset.status } }).then(function (d) { renderIssue(d); afterChange(); });
      });
    });
    $("#d-area").addEventListener("change", function (e) {
      api("/admin/issues/" + i.id, { method: "PATCH", body: { area: e.target.value } }).then(function (d) { renderIssue(d); afterChange(); });
    });
    $("#d-merge").addEventListener("change", function (e) {
      var into = e.target.value; if (!into) return;
      if (!confirm("Merge this issue into #" + into + "? All its reports move there.")) { e.target.value = ""; return; }
      api("/admin/issues/" + i.id + "/merge", { method: "POST", body: { into: Number(into) } }).then(function (d) { state.openId = d.issue.id; renderIssue(d); afterChange(); });
    });
    $("#d-resort").addEventListener("click", function (e) {
      if (!confirm("Sort every report in this issue again? Mixed-up parts move to their own issues. A title you typed yourself may be lost.")) return;
      e.target.disabled = true; e.target.textContent = "Sorting…";
      api("/admin/issues/" + i.id + "/resort", { method: "POST" })
        .then(function () { return afterChange(); })
        .then(function () { state.issues.some(function (x) { return x.id === i.id; }) ? openIssue(i.id) : closeDrawer(); });
    });
    $$(".rp-piece").forEach(function (el) {
      $(".rp-move", el).addEventListener("change", function (e) {
        var to = e.target.value; if (!to) return;
        api("/admin/pieces/" + el.dataset.piece + "/move", { method: "POST", body: { issue_id: to === "new" ? "new" : Number(to) } })
          .then(function () { return afterChange(); })
          .then(function () { state.issues.some(function (x) { return x.id === i.id; }) ? openIssue(i.id) : closeDrawer(); });
      });
      $(".rp-del", el).addEventListener("click", function () {
        if (!confirm("Delete this whole report? This can't be undone.")) return;
        api("/admin/reports/" + encodeURIComponent(el.dataset.report), { method: "DELETE" })
          .then(function () { return afterChange(); })
          .then(function () { state.issues.some(function (x) { return x.id === i.id; }) ? openIssue(i.id) : closeDrawer(); });
      });
    });
  }

  // ---------- project keys ----------
  function openKeys() {
    state.openId = "keys";
    drawer.classList.add("is-open"); drawer.setAttribute("aria-hidden", "false"); document.body.style.overflow = "hidden";
    $("#drawer-body").innerHTML = '<p class="rp-empty">Loading…</p>';
    api("/admin/keys").then(function (d) { renderKeys(d); }).catch(function (e) { $("#drawer-body").innerHTML = '<p class="rp-error">' + esc(e.message) + "</p>"; });
  }

  function renderKeys(d, fresh) {
    var html = '<p class="eyebrow">Access</p><h2 id="d-title">Project keys</h2>' +
      '<p class="muted">A key lets another project, like the Astra or Allura Claude projects, read reports and their technical info, mark issues fixed and delete them, without your password. Each key only sees the apps you tick.</p>';
    if (fresh) {
      html += '<div class="rp-newkey"><b>New key for ' + esc(fresh.name) + '</b><p class="fine">Copy it now: it is shown only once. Paste it straight into that project\'s settings, not into a chat.</p>' +
        '<code id="newkey">' + esc(fresh.key) + '</code><div class="rp-row"><button class="rp-btn rp-btn--small rp-btn--gold" id="copykey" type="button">Copy</button></div></div>';
    }
    html += '<form class="rp-block rp-keyform" id="keyform"><h3>New key</h3>' +
      '<label>Name <input id="k-name" placeholder="e.g. Astra project" required maxlength="60"></label>' +
      '<div class="rp-row">' + APPS.map(function (a) { return '<label class="rp-check"><input type="checkbox" value="' + a + '" checked> ' + esc(APP_NAME[a]) + "</label>"; }).join("") + "</div>" +
      '<label class="rp-check"><input type="checkbox" id="k-del" checked> Can delete reports and issues</label>' +
      '<div class="rp-row"><button class="rp-btn rp-btn--small rp-btn--gold" type="submit">Make key</button></div></form>' +
      '<div class="rp-block"><h3>Keys in use (' + d.keys.length + ")</h3>" +
      (d.keys.length ? d.keys.map(function (k) {
        return '<article class="rp-piece"><p class="rp-piece__text"><b>' + esc(k.name) + '</b> <span class="fine">' + esc(k.hint || "") + "</span></p>" +
          '<p class="rp-piece__meta"><span>' + k.apps.map(function (a) { return esc(APP_NAME[a] || a); }).join(", ") + "</span><span>" + (k.can_delete ? "read, fix, delete" : "read and fix only") + "</span>" +
          "<span>made " + ago(k.created_at) + "</span><span>" + (k.last_used ? "last used " + ago(k.last_used) : "not used yet") + "</span></p>" +
          '<div class="rp-row"><button class="rp-btn rp-btn--small rp-btn--quiet" data-revoke="' + k.id + '" type="button">Turn off this key</button></div></article>';
      }).join("") : '<p class="fine">No keys yet.</p>') + "</div>";
    $("#drawer-body").innerHTML = html;
    var copy = $("#copykey");
    if (copy) copy.addEventListener("click", function () {
      navigator.clipboard.writeText(fresh.key).then(function () { copy.textContent = "Copied"; });
    });
    $("#keyform").addEventListener("submit", function (e) {
      e.preventDefault();
      var apps = $$("#keyform .rp-row input[type=checkbox]").filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
      api("/admin/keys", { method: "POST", body: { name: $("#k-name").value, apps: apps, can_delete: $("#k-del").checked } })
        .then(function (made) { return api("/admin/keys").then(function (list) { renderKeys(list, made); }); })
        .catch(function (err) { alert(err.message); });
    });
    $$("[data-revoke]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (!confirm("Turn off this key? Anything using it stops working straight away.")) return;
        api("/admin/keys/" + b.dataset.revoke, { method: "DELETE" }).then(function () { return api("/admin/keys"); }).then(function (list) { renderKeys(list); });
      });
    });
  }

  // ---------- every report ----------
  function loadReports(more) {
    var box = $("#reports-view");
    var before = more && state.reports.length ? state.reports[state.reports.length - 1].created_at : "";
    if (!more) box.innerHTML = '<p class="rp-empty">Loading…</p>';
    var url = "/admin/reports?app=" + state.app + "&q=" + encodeURIComponent(state.q) + (before ? "&before=" + before : "");
    return api(url).then(function (d) {
      state.reports = more ? state.reports.concat(d.reports) : d.reports;
      if (!state.reports.length) { box.innerHTML = '<p class="rp-empty">No reports yet.</p>'; return; }
      box.innerHTML = '<div class="rp-list">' + state.reports.map(reportRow).join("") + "</div>" +
        (d.reports.length === 100 ? '<button class="rp-btn rp-more" id="more">Show older</button>' : "");
      var m = $("#more"); if (m) m.addEventListener("click", function () { loadReports(true); });
      $$("[data-issue]", box).forEach(function (a) { a.addEventListener("click", function (e) { e.preventDefault(); openIssue(Number(a.dataset.issue)); }); });
    }).catch(noop);
  }

  function reportRow(r) {
    return '<article class="rp-report rp-report--' + r.app + '">' +
      '<p class="rp-piece__meta"><b class="rp-appname">' + APP_NAME[r.app] + '</b><span class="rp-chip rp-chip--' + esc(r.kind) + '">' + esc(r.kind) + "</span>" +
      (r.version ? "<span>v" + esc(r.version) + "</span>" : "") + (r.platform ? "<span>" + esc(r.platform) + "</span>" : "") +
      (r.contact ? '<span class="rp-contact">' + esc(r.contact) + "</span>" : "") + "<span>" + when(r.created_at) + "</span></p>" +
      '<p class="rp-report__msg">' + esc(r.message) + "</p>" +
      (r.extra ? '<details class="rp-extra"><summary>Extra info from the app</summary><pre>' + esc(prettyExtra(r.extra)) + "</pre></details>" : "") +
      '<p class="rp-report__issues">Sorted into: ' + r.issues.map(function (x) {
        return '<a href="#" data-issue="' + x.id + '">#' + x.id + " " + esc(x.title) + "</a>";
      }).join("") + "</p></article>";
  }

  // ---------- start ----------
  if (!API) {
    $("#hello-text").innerHTML = "The reports service isn't connected yet. Once it is set up, its address goes in <code>reports_api_url</code> in <code>_config.yml</code> and this page comes alive.";
    $("#login input").disabled = $("#login button").disabled = true;
  } else if (state.token) {
    loggedIn(true); loadAll();
  }
  setInterval(function () { if (state.token && !document.hidden && !state.openId) loadAll(); }, 120000);
})();
