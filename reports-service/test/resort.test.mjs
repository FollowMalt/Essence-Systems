import test from "node:test";
import assert from "node:assert/strict";
import { fakeD1 } from "./fake-d1.mjs";

const worker = (await import(process.env.WORKER || "../src/index.js")).default;

function setup(limit = 50) {
  const DB = fakeD1({ limit });
  const env = { DB, ADMIN_PASSWORD: "pw", ALLOWED_ORIGINS: "", MAX_REPORTS_PER_HOUR: "1000" };
  const waits = [];
  const call = async (method, path, body, token) => {
    DB.newRequest();
    const res = await worker.fetch(new Request("https://x.test" + path, {
      method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }), env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits.splice(0));
    return { status: res.status, data: await res.json(), queries: DB.queries };
  };
  return { DB, call };
}

const MIXED = [
  "Songs skip on my phone when I switch stations.\n\nAlso the lyrics are out of sync after I seek.\n\nAnd it would be nice to have a sleep timer.",
  "Please add a sleep timer", "Can we get a sleep timer for bed", "the lyrics drift out of sync on long songs",
];
const orphans = (DB) => DB.raw.prepare("SELECT COUNT(*) AS n FROM reports WHERE id NOT IN (SELECT report_id FROM pieces)").get().n;

async function seed(call, n) {
  for (let i = 0; i < n; i++) {
    const r = await call("POST", "/report", { app: "astra", message: MIXED[i % MIXED.length] + (i >= MIXED.length ? ` (${i})` : "") });
    assert.equal(r.status, 200);
  }
  const { data } = await call("POST", "/admin/login", { password: "pw" });
  return data.token;
}

// Puts every astra piece in one issue, like an issue mixed up before the sorting fix.
function mixEverything(DB) {
  const first = DB.raw.prepare("SELECT MIN(id) AS id FROM issues").get().id;
  DB.raw.exec(`UPDATE pieces SET issue_id = ${first}; DELETE FROM issues WHERE id != ${first}`);
  return first;
}

test("re-sorting an issue with 25 reports stays under a 50-query limit and keeps every report", async () => {
  const { DB, call } = setup(50);
  const token = await seed(call, 25);
  const mixed = mixEverything(DB);
  const r = await call("POST", `/admin/issues/${mixed}/resort`, null, token);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.reports, 25);
  assert.ok(r.queries <= 10, `used ${r.queries} queries`);
  console.log(`re-sort of 25 reports used ${r.queries} queries`);
  assert.equal(orphans(DB), 0);
  const { data } = await call("GET", "/admin/issues?status=all", null, token);
  const titles = data.issues.map((i) => i.title.toLowerCase());
  assert.ok(titles.some((t) => t.includes("sleep timer")), titles.join(" / "));
  assert.ok(titles.some((t) => t.includes("lyric") && !t.includes("sleep")), titles.join(" / "));
  const total = DB.raw.prepare("SELECT COUNT(DISTINCT report_id) AS n FROM pieces").get().n;
  assert.equal(total, 25);
});

test("if the write fails, nothing changes", async () => {
  const { DB, call } = setup(50);
  const token = await seed(call, 8);
  const mixed = mixEverything(DB);
  const before = DB.raw.prepare("SELECT COUNT(*) AS n FROM pieces").get().n;
  DB.batch = async () => { throw new Error("D1 went away"); };
  const r = await call("POST", `/admin/issues/${mixed}/resort`, null, token);
  assert.equal(r.status, 500);
  assert.equal(DB.raw.prepare("SELECT COUNT(*) AS n FROM pieces").get().n, before);
  assert.equal(orphans(DB), 0);
  const empty = DB.raw.prepare("SELECT COUNT(*) AS n FROM issues WHERE id NOT IN (SELECT issue_id FROM pieces)").get().n;
  assert.equal(empty, 0, "issues with no reports are cleared out");
});

test("reports left in no issue can be sorted again", async () => {
  const { DB, call } = setup(50);
  const token = await seed(call, 25);
  DB.raw.exec("DELETE FROM pieces WHERE report_id IN (SELECT id FROM reports ORDER BY created_at LIMIT 12)");
  assert.equal(orphans(DB), 12);
  const s = await call("GET", "/admin/stats", null, token);
  assert.equal(s.data.stats.unsorted, 12);
  const r = await call("POST", "/admin/reports/sort-unsorted", null, token);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.reports, 12);
  assert.equal(orphans(DB), 0);
  const empty = DB.raw.prepare("SELECT COUNT(*) AS n FROM issues WHERE id NOT IN (SELECT issue_id FROM pieces)").get().n;
  assert.equal(empty, 0, "issues with no reports are cleared out");
});
