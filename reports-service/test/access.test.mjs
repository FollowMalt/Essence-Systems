import test from "node:test";
import assert from "node:assert/strict";
import { fakeD1 } from "./fake-d1.mjs";
import worker from "../src/index.js";

function setup() {
  const DB = fakeD1({ limit: 50 });
  const env = { DB, ADMIN_PASSWORD: "pw", ALLOWED_ORIGINS: "", MAX_REPORTS_PER_HOUR: "1000" };
  const call = async (method, path, body, headers = {}) => {
    DB.newRequest();
    const waits = [];
    const res = await worker.fetch(new Request("https://x.test" + path, {
      method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined,
    }), env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    return { status: res.status, data: await res.json() };
  };
  return { DB, call };
}

async function seeded() {
  const t = setup();
  const send = (app, message, extra) => t.call("POST", "/report", { app, message, version: "1.0.6", extra });
  await send("astra", "The shuffle button is broken");
  await send("allura", "She forgets what I said two messages ago");
  const l = await send("launcher", "The launcher flickers while it updates Astra", { screen: "home", log: ["line 1", "line 2"] });
  assert.equal(l.status, 200, JSON.stringify(l.data));
  const admin = (await t.call("POST", "/admin/login", { password: "pw" })).data.token;
  const A = { authorization: "Bearer " + admin };
  const mk = async (name, apps, can_delete = true) => (await t.call("POST", "/admin/keys", { name, apps, can_delete }, A)).data.key;
  return { ...t, A, mk };
}

test("the launcher is an app, with its own areas", async () => {
  const { call, A } = await seeded();
  const { data } = await call("GET", "/admin/issues?app=launcher", null, A);
  assert.equal(data.issues.length, 1);
  assert.equal(data.issues[0].area, "Look & layout");
  const st = await call("GET", "/admin/stats", null, A);
  assert.equal(st.data.stats.open_by_app.launcher, 1);
  assert.equal(st.data.app_names.launcher, "Essence Launcher");
});

test("test reports are checked and sorted but not saved", async () => {
  const { call, DB } = setup();
  const r = await call("POST", "/report", { app: "launcher", message: "Updating Astra gets stuck at 90%. Also the tray icon disappears.", test: true, extra: { log: ["x"] } });
  assert.equal(r.status, 200);
  assert.equal(r.data.saved, false);
  assert.equal(r.data.pieces.length, 2);
  assert.ok(r.data.extra_chars > 0);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) AS n FROM reports").get().n, 0);
});

test("a project key reads only its apps, including the technical info", async () => {
  const { call, mk, A } = await seeded();
  const key = await mk("Launcher project", ["launcher"]);
  assert.match(key, /^ek_/);
  const K = { authorization: "Bearer " + key };
  const issues = (await call("GET", "/v1/issues?status=all", null, K)).data.issues;
  assert.deepEqual(issues.map((i) => i.app), ["launcher"]);
  const reports = (await call("GET", "/v1/reports", null, K)).data.reports;
  assert.equal(reports.length, 1);
  const one = (await call("GET", "/v1/reports/" + reports[0].id, null, K)).data.report;
  assert.deepEqual(one.extra, { screen: "home", log: ["line 1", "line 2"] });
  // Someone else's issue looks like it doesn't exist.
  const all = await call("GET", "/admin/issues?status=all", null, A);
  const astra = all.data.issues.find((i) => i.app === "astra");
  assert.equal((await call("GET", "/v1/issues/" + astra.id, null, K)).status, 404);
  assert.equal((await call("DELETE", "/v1/issues/" + astra.id, null, K)).status, 404);
  // The X-Essence-Key header works too.
  assert.equal((await call("GET", "/v1/whoami", null, { "x-essence-key": key })).data.name, "Launcher project");
});

test("a key can mark fixed and delete, but can't manage keys or export", async () => {
  const { call, mk, DB } = await seeded();
  const K = { authorization: "Bearer " + (await mk("Astra project", ["astra", "launcher"])) };
  const issue = (await call("GET", "/v1/issues?app=astra", null, K)).data.issues[0];
  const fixed = await call("PATCH", "/v1/issues/" + issue.id, { status: "fixed" }, K);
  assert.equal(fixed.data.issue.status, "fixed");
  const del = await call("DELETE", "/v1/issues/" + issue.id, null, K);
  assert.equal(del.data.deleted_reports, 1);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) AS n FROM reports WHERE app = 'astra'").get().n, 0);
  assert.equal((await call("GET", "/v1/keys", null, K)).status, 403);
  assert.equal((await call("GET", "/v1/export", null, K)).status, 403);
});

test("deleting an issue keeps reports that are also about other problems", async () => {
  const { call, A, DB } = await seeded();
  await call("POST", "/report", { app: "astra", message: "fix the lyrics sync, the shuffle button and the EQ crash" });
  const issues = (await call("GET", "/admin/issues?app=astra", null, A)).data.issues;
  const shuffle = issues.find((i) => /shuffle/i.test(i.title));
  const del = await call("DELETE", "/admin/issues/" + shuffle.id, null, A);
  assert.equal(del.data.deleted_reports, 1); // only "The shuffle button is broken"
  assert.equal(DB.raw.prepare("SELECT COUNT(*) AS n FROM reports WHERE message LIKE 'fix the lyrics%'").get().n, 1);
});

test("read-only keys can't delete, and turned-off keys stop working", async () => {
  const { call, A, mk } = await seeded();
  const ro = await mk("Read only", ["launcher"], false);
  const issue = (await call("GET", "/v1/issues", null, { authorization: "Bearer " + ro })).data.issues[0];
  assert.equal((await call("DELETE", "/v1/issues/" + issue.id, null, { authorization: "Bearer " + ro })).status, 403);
  const keys = (await call("GET", "/admin/keys", null, A)).data.keys;
  assert.equal(keys[0].can_delete, false);
  assert.ok(!("key_hash" in keys[0]));
  await call("DELETE", "/admin/keys/" + keys[0].id, null, A);
  assert.equal((await call("GET", "/v1/issues", null, { authorization: "Bearer " + ro })).status, 401);
  assert.equal((await call("GET", "/v1/issues", null, { authorization: "Bearer ek_made_up" })).status, 401);
});
