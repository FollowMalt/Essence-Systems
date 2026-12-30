

window.__alluraErrors = window.__alluraErrors || [];
window.addEventListener("error", function (e) {
  if (window.__alluraErrors.length < 10) {
    window.__alluraErrors.push(String(e.message || "error").slice(0, 120) + " @" +
      String(e.filename || "").split("/").pop().split("?")[0] + ":" + e.lineno);
  }
});

window.__alluraRan = window.__alluraRan || {};
window.__alluraOnce = function (name) {
  if (window.__alluraRan[name]) return true;
  window.__alluraRan[name] = Date.now();
  return false;
};
(function () {
  var ORDER = ["logo_motion.js", "logo_motion2.js", "allura_loader.js", "glow.js", "motion.js", "blocks.js", "network.js", "app.js"];
  function base(src) { return String(src || "").split("/").pop().split("?")[0]; }
  function srcOf(name) {
    var tags = document.getElementsByTagName("script");
    for (var i = 0; i < tags.length; i++) if (base(tags[i].src) === name) return tags[i].src;
    return name;
  }
  function missing() { return ORDER.filter(function (n) { return !window.__alluraRan[n]; }); }
  function report(why, tries) {
    var have = [];
    try {
      performance.getEntriesByType("resource").forEach(function (e) {
        var n = base(e.name);
        if (ORDER.indexOf(n) >= 0) have.push(n + " " + (e.responseEnd ? Math.round(e.responseEnd) + "ms" : "?"));
      });
    } catch (e) {   }
    var files = "not run: " + missing().join(",") + " | arrived: " + have.join(",");
    try {
      fetch("/api/client-log", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stuck: why, tries: tries, files: files.slice(0, 290),
                               standalone: !!(navigator.standalone || (window.matchMedia && matchMedia("(display-mode: standalone)").matches)),
                               sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
                               errors: (window.__alluraErrors || []).join(" | ").slice(0, 400) }) }).catch(function () {});
    } catch (e) {   }
  }
  var asking = false, rounds = 0;
  function retry() {

    if (asking) return;
    asking = true; rounds += 1;
    var list = missing(), at = 0;
    (function next() {
      if (at >= list.length || window.__alluraRan["app.js"]) {
        asking = false;
        if (!window.__alluraRan["app.js"] && rounds < 8) setTimeout(retry, 400 * rounds);
        return;
      }
      var el = document.createElement("script");
      var src = srcOf(list[at++]);
      el.src = src + (src.indexOf("?") >= 0 ? "&" : "?") + "r=" + Date.now();
      el.async = false;
      el.onload = el.onerror = next;
      document.body.appendChild(el);
    })();
  }

  window.__alluraLost = window.__alluraLost || [];

  function arrived(l) { try { return l.sheet.cssRules.length > 0; } catch (e) { return false; } }
  function styles(n) {
    [].slice.call(document.querySelectorAll('link[rel="stylesheet"]')).forEach(function (l) {
      if (arrived(l) || l.getAttribute("data-asking")) return;
      var name = base(l.href), el = document.createElement("link");
      if (window.__alluraLost.indexOf(name) < 0) window.__alluraLost.push(name);
      l.setAttribute("data-asking", "1"); el.setAttribute("data-asking", "1");
      el.rel = "stylesheet";
      el.href = l.href.replace(/[?&]r=\d+$/, "") + (l.href.replace(/[?&]r=\d+$/, "").indexOf("?") >= 0 ? "&" : "?") + "r=" + Date.now();
      el.onload = function () { el.removeAttribute("data-asking"); if (l.parentNode) l.parentNode.removeChild(l); };
      el.onerror = function () {
        if (el.parentNode) el.parentNode.removeChild(el);
        l.removeAttribute("data-asking");
        if (n < 8) setTimeout(function () { styles(n + 1); }, 400 * (n + 1));
      };
      l.parentNode.insertBefore(el, l.nextSibling);
    });
  }
  styles(0);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") styles(0); });

  document.addEventListener("DOMContentLoaded", function () {
    if (window.__alluraRan["app.js"]) return;
    report("files lost on the way, asking again", tries());
    retry();
  });
  function tries() { try { return +(sessionStorage.getItem("allura-heal") || 0); } catch (e) { return 9; } }
  function setTries(n) { try { sessionStorage.setItem("allura-heal", String(n)); } catch (e) {   } }
  function reload(clear) {
    var go = function () { location.reload(); };
    if (!clear) return go();
    var c = window.caches ? caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); })
                          : Promise.resolve();
    c.then(function () { return navigator.serviceWorker ? navigator.serviceWorker.getRegistrations() : []; })
      .then(function (rs) { return Promise.all((rs || []).map(function (r) { return r.unregister(); })); })
      .catch(function () {}).then(go);
  }
  var stuck = document.getElementById("boot-stuck");
  if (stuck) {
    stuck.style.cursor = "pointer";
    stuck.addEventListener("click", function () { setTries(0); reload(false); });
  }
  setTimeout(function () {
    if (window.__alluraRan["app.js"]) return;
    report("app did not start", tries());
    retry();
  }, 8000);
  setTimeout(function () {
    if (window.__alluraRan["app.js"]) return;
    var n = tries();
    if (n >= 2) return report("still stuck after reloading", n);
    setTries(n + 1);
    reload(n === 1);
  }, 20000);
  window.addEventListener("load", function () { if (window.__alluraRan["app.js"]) setTries(0); });
})();
