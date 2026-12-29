// Essence reports service: receives feedback from Astra and Allura, sorts it
// into issues, and serves the private reports page on the website.

import { APPS, AREAS, OTHER } from "./areas.js";
import {
  splitReport, classify, tokens, bestIssue, addToProfile, newDetails,
  pickTitle, summaryLine, sortVersions, topWords, clean, tidy,
} from "./group.js";

const KINDS = ["bug", "idea", "question", "other"];
const STATUSES = ["open", "fixed", "ignored"];
const MAX_MESSAGE = 5000;
const DAY = 86400000;

// Tables are created on first use, so no setup step is needed (same as schema.sql).
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS reports ( id TEXT PRIMARY KEY, app TEXT NOT NULL, version TEXT, kind TEXT NOT NULL DEFAULT 'bug', message TEXT NOT NULL, contact TEXT, platform TEXT, extra TEXT, ip_hash TEXT, created_at INTEGER NOT NULL )`,
  `CREATE INDEX IF NOT EXISTS reports_app_time ON reports (app, created_at)`,
  `CREATE INDEX IF NOT EXISTS reports_ip_time ON reports (ip_hash, created_at)`,
  `CREATE TABLE IF NOT EXISTS issues ( id INTEGER PRIMARY KEY AUTOINCREMENT, app TEXT NOT NULL, area TEXT NOT NULL, title TEXT NOT NULL, title_locked INTEGER NOT NULL DEFAULT 0, ai_title TEXT, ai_summary TEXT, ai_count INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'open', merged_into INTEGER, count INTEGER NOT NULL DEFAULT 0, kinds TEXT NOT NULL DEFAULT '{}', profile TEXT NOT NULL DEFAULT '{}', versions TEXT NOT NULL DEFAULT '[]', details TEXT NOT NULL DEFAULT '[]', first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL )`,
  `CREATE INDEX IF NOT EXISTS issues_app_status ON issues (app, status, last_seen)`,
  `CREATE TABLE IF NOT EXISTS pieces ( id INTEGER PRIMARY KEY AUTOINCREMENT, report_id TEXT NOT NULL, issue_id INTEGER NOT NULL, app TEXT NOT NULL, area TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL )`,
  `CREATE INDEX IF NOT EXISTS pieces_issue ON pieces (issue_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS pieces_report ON pieces (report_id)`,
  `CREATE TABLE IF NOT EXISTS login_failures ( ip_hash TEXT NOT NULL, at INTEGER NOT NULL )`,
  `CREATE INDEX IF NOT EXISTS login_failures_ip ON login_failures (ip_hash, at)`,
];
const schemaReady = new WeakMap();
function ensureSchema(env) {
  if (!schemaReady.has(env.DB)) {
    schemaReady.set(env.DB, env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))).catch((e) => { schemaReady.delete(env.DB); throw e; }));
  }
  return schemaReady.get(env.DB);
}

// ---------- small helpers ----------

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });

const parse = (s, fallback) => { try { return JSON.parse(s); } catch { return fallback; } };

const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function sha256(text) {
  return b64url(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

async function hmac(keyText, text) {
  const key = await crypto.subtle.importKey("raw", enc.encode(keyText), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
}

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function newId() {
  const t = Date.now().toString(36);
  const r = b64url(crypto.getRandomValues(new Uint8Array(6))).replace(/[-_]/g, "x");
  return `r_${t}${r}`;
}

function ipHash(request, env) {
  const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "local";
  return sha256(ip + "|" + (env.ADMIN_PASSWORD || "essence"));
}

function corsHeaders(request, env, open) {
  const origin = request.headers.get("origin");
  if (open) return { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST, GET, OPTIONS" };
  const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (origin && allowed.includes(origin)) {
    return {
      "access-control-allow-origin": origin, vary: "origin",
      "access-control-allow-headers": "content-type, authorization",
      "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
    };
  }
  return {};
}

function issueOut(row, withProfile = false) {
  const issue = {
    id: row.id, app: row.app, area: row.area,
    title: row.title_locked ? row.title : (row.ai_title || row.title),
    auto_title: row.title, title_locked: !!row.title_locked,
    ai_summary: row.ai_summary || null,
    status: row.status, merged_into: row.merged_into, count: row.count,
    kinds: parse(row.kinds, {}), versions: parse(row.versions, []), details: parse(row.details, []),
    words: topWords(parse(row.profile, {}), 8),
    first_seen: row.first_seen, last_seen: row.last_seen,
  };
  issue.summary = summaryLine({ ...issue, profile: parse(row.profile, {}) });
  if (withProfile) issue.profile = parse(row.profile, {});
  return issue;
}

// ---------- issue upkeep ----------

// Works out an issue's count, title, versions and extra details again from its pieces.
// Works out an issue's count, title, versions and extra details from its pieces
// (oldest first; each piece has text, report_id, created_at, version, kind, id).
function summarizePieces(pieces, fallbackTitle) {
  let profile = {};
  const details = [];
  const kinds = {};
  const reports = new Set();
  pieces.forEach((p, i) => {
    if (i > 0) {
      for (const text of newDetails(p.text, profile)) {
        details.push({ text, piece_id: p.id, report_id: p.report_id, version: p.version || null, at: p.created_at });
      }
    }
    profile = addToProfile(profile, tokens(p.text));
    if (!reports.has(p.report_id)) kinds[p.kind || "bug"] = (kinds[p.kind || "bug"] || 0) + 1;
    reports.add(p.report_id);
  });
  const title = pickTitle(pieces.slice(-60).map((p) => p.text)) || fallbackTitle;
  // A detail that became the title is not "extra" any more.
  const same = (a) => tidy(a).toLowerCase() === title.toLowerCase();
  for (let i = details.length - 1; i >= 0; i--) if (same(details[i].text)) details.splice(i, 1);
  return {
    title, count: reports.size, kinds, profile, versions: sortVersions(pieces.map((p) => p.version)),
    details: details.slice(-80), first_seen: pieces[0].created_at, last_seen: pieces[pieces.length - 1].created_at,
  };
}

function issueUpdate(env, id, sum) {
  return env.DB.prepare(
    `UPDATE issues SET title = ?, count = ?, kinds = ?, profile = ?, versions = ?, details = ?,
     first_seen = ?, last_seen = ? WHERE id = ?`
  ).bind(
    sum.title, sum.count, JSON.stringify(sum.kinds), JSON.stringify(sum.profile), JSON.stringify(sum.versions),
    JSON.stringify(sum.details), sum.first_seen, sum.last_seen, id
  );
}

async function rebuildIssue(env, id) {
  const issue = await env.DB.prepare("SELECT * FROM issues WHERE id = ?").bind(id).first();
  if (!issue) return null;
  const { results: pieces } = await env.DB.prepare(
    `SELECT p.id, p.text, p.report_id, p.created_at, r.version, r.kind FROM pieces p
     LEFT JOIN reports r ON r.id = p.report_id WHERE p.issue_id = ? ORDER BY p.created_at, p.id`
  ).bind(id).all();
  if (!pieces.length) {
    await env.DB.prepare("DELETE FROM issues WHERE id = ?").bind(id).run();
    return null;
  }
  const sum = summarizePieces(pieces, issue.title);
  await issueUpdate(env, id, sum).run();
  return sum;
}

// AI summary: written when an issue is new and again as it grows (2, 3, 5, 10, 20, 50... reports).
function aiDue(count, lastCount) {
  if (count <= 0 || count === lastCount) return false;
  if (count <= 3) return true;
  const steps = [5, 10, 20, 50, 100, 200, 500, 1000];
  return steps.some((s) => count >= s && lastCount < s);
}

async function aiSummarize(env, id) {
  if (!env.AI) return;
  try {
    const issue = await env.DB.prepare("SELECT * FROM issues WHERE id = ?").bind(id).first();
    if (!issue || !aiDue(issue.count, issue.ai_count)) return;
    const { results } = await env.DB.prepare(
      "SELECT text FROM pieces WHERE issue_id = ? ORDER BY created_at DESC LIMIT 25"
    ).bind(id).all();
    const app = issue.app === "astra" ? "Astra (a music player app)" : "Allura (a private local AI assistant)";
    const prompt =
      `These are user feedback reports about one problem in ${app}. ` +
      `Reply with only JSON: {"title": "short plain title, max 9 words", "summary": "2 or 3 sentences: what people report, ` +
      `when it happens, and any specific details that only some reports mention"}. Do not invent anything.\n\n` +
      results.map((r, i) => `${i + 1}. ${r.text.slice(0, 600)}`).join("\n");
    const out = await env.AI.run(env.AI_MODEL || "@cf/google/gemma-4-26b-a4b-it", {
      messages: [{ role: "user", content: prompt }], max_tokens: 400,
    });
    const text = typeof out === "string" ? out : out?.response ?? out?.choices?.[0]?.message?.content ?? "";
    const match = String(typeof text === "string" ? text : JSON.stringify(text)).match(/\{[\s\S]*\}/);
    const data = match ? parse(match[0], null) : null;
    if (!data || !data.summary) return;
    await env.DB.prepare("UPDATE issues SET ai_title = ?, ai_summary = ?, ai_count = ? WHERE id = ?")
      .bind(tidy(String(data.title || ""), 80) || null, clean(String(data.summary)).slice(0, 800), issue.count, id).run();
  } catch (e) {
    console.log("AI summary skipped:", e && e.message);
  }
}

async function notify(env, text) {
  if (!env.NOTIFY_WEBHOOK) return;
  try {
    const url = env.NOTIFY_WEBHOOK;
    if (/discord(app)?\.com\/api\/webhooks/.test(url)) {
      await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: text.slice(0, 1900) }) });
    } else {
      await fetch(url, { method: "POST", headers: { title: "Essence report" }, body: text.slice(0, 3000) });
    }
  } catch (e) {
    console.log("Notify failed:", e && e.message);
  }
}

// ---------- sorting a report into issues ----------

async function openIssues(env, app, now) {
  const { results } = await env.DB.prepare(
    "SELECT id, app, area, status, count, profile FROM issues WHERE app = ? AND status != 'merged' AND last_seen > ?"
  ).bind(app, now - 365 * DAY).all();
  return results.map((i) => ({ ...i, profile: parse(i.profile, {}) }));
}

// Splits a report and files each piece under the issue it matches (or a new one).
// `issues` is updated in place, so several reports can be sorted one after another.
async function sortIntoIssues(env, report, issues, reopenFixed) {
  const { id, app, message, created_at: at } = report;
  const touched = new Set();
  const created = [];
  const pieces = splitReport(app, message);
  for (const text of pieces) {
    const area = classify(app, text);
    const words = tokens(text);
    const hit = bestIssue(app, area, words, issues);
    let issueId;
    if (hit) {
      issueId = hit.issue.id;
      hit.issue.profile = addToProfile(hit.issue.profile, words);
      hit.issue.count++;
      if (reopenFixed && hit.issue.status === "fixed") {
        // Someone still has the problem after it was marked fixed: open it again.
        await env.DB.prepare("UPDATE issues SET status = 'open' WHERE id = ?").bind(issueId).run();
        hit.issue.status = "open";
      }
    } else {
      const res = await env.DB.prepare(
        "INSERT INTO issues (app, area, title, first_seen, last_seen) VALUES (?,?,?,?,?)"
      ).bind(app, area, tidy(text), at, at).run();
      issueId = res.meta.last_row_id;
      issues.push({ id: issueId, app, area, status: "open", count: 1, profile: addToProfile({}, words) });
      created.push(issueId);
    }
    await env.DB.prepare("INSERT INTO pieces (report_id, issue_id, app, area, text, created_at) VALUES (?,?,?,?,?,?)")
      .bind(id, issueId, app, area, text, at).run();
    touched.add(issueId);
  }
  return { touched, created, pieces };
}

// Sorts some reports again from scratch, oldest first, with the current rules.
// Everything is worked out in memory first, then written in ONE batch, so it
// either all happens or none of it does (and it stays within D1's query limits).
// Reads: 3 queries. Writes: 1 batch.
async function resortReports(env, app, reportIds) {
  const ids = new Set(reportIds);
  if (!ids.size) return { reports: 0, issues: [] };
  const [{ results: issueRows }, { results: allPieces }, { results: reportRows }] = await env.DB.batch([
    env.DB.prepare("SELECT id, app, area, title, status FROM issues WHERE app = ? AND status != 'merged'").bind(app),
    env.DB.prepare(
      `SELECT p.id, p.issue_id, p.report_id, p.text, p.area, p.created_at, r.version, r.kind FROM pieces p
       JOIN reports r ON r.id = p.report_id WHERE p.app = ? ORDER BY p.created_at, p.id`
    ).bind(app),
    env.DB.prepare("SELECT id, app, message, version, kind, created_at FROM reports WHERE app = ? ORDER BY created_at").bind(app),
  ]);
  const reports = reportRows.filter((r) => ids.has(r.id));
  if (!reports.length) return { reports: 0, issues: [] };

  // What the issues look like without the reports being re-sorted.
  const kept = allPieces.filter((p) => !ids.has(p.report_id));
  const piecesByIssue = new Map(issueRows.map((i) => [i.id, []]));
  for (const p of kept) if (piecesByIssue.has(p.issue_id)) piecesByIssue.get(p.issue_id).push(p);
  const oldIssues = new Set(allPieces.filter((p) => ids.has(p.report_id)).map((p) => p.issue_id));

  const issues = issueRows.map((i) => {
    const ps = piecesByIssue.get(i.id);
    const profile = ps.reduce((prof, p) => addToProfile(prof, tokens(p.text)), {});
    return { id: i.id, app, area: i.area, title: i.title, status: i.status, count: new Set(ps.map((p) => p.report_id)).size, profile };
  }).filter((i) => i.count > 0);

  // Sort in memory. New issues and pieces get ids after the highest ones in use.
  let nextIssue = Math.max(0, ...issueRows.map((i) => i.id)) + 1;
  const maxPiece = await env.DB.prepare("SELECT COALESCE(MAX(id), 0) AS n FROM pieces").first();
  const maxIssue = await env.DB.prepare("SELECT COALESCE(MAX(id), 0) AS n FROM issues").first();
  nextIssue = Math.max(nextIssue, maxIssue.n + 1);
  let nextPiece = maxPiece.n + 1;
  const newIssues = [];
  const newPieces = [];
  for (const r of reports) {
    for (const text of splitReport(app, r.message)) {
      const area = classify(app, text);
      const words = tokens(text);
      const hit = bestIssue(app, area, words, issues);
      let issue;
      if (hit) {
        issue = hit.issue;
        issue.profile = addToProfile(issue.profile, words);
        issue.count++;
      } else {
        issue = { id: nextIssue++, app, area, title: tidy(text), status: "open", count: 1, profile: addToProfile({}, words), created: r.created_at };
        issues.push(issue);
        newIssues.push(issue);
        piecesByIssue.set(issue.id, []);
      }
      const piece = { id: nextPiece++, issue_id: issue.id, report_id: r.id, text, area, created_at: r.created_at, version: r.version, kind: r.kind };
      newPieces.push(piece);
      piecesByIssue.get(issue.id).push(piece);
    }
  }

  // Write it all at once.
  // Also clear out issues left with no reports at all (e.g. by an interrupted re-sort).
  const empty = issueRows.filter((i) => !piecesByIssue.get(i.id).length).map((i) => i.id);
  const touched = new Set([...oldIssues, ...empty, ...newPieces.map((p) => p.issue_id)]);
  const stmts = [];
  const idList = [...ids];
  for (let i = 0; i < idList.length; i += 90) {
    const chunk = idList.slice(i, i + 90);
    stmts.push(env.DB.prepare(`DELETE FROM pieces WHERE report_id IN (${chunk.map(() => "?").join(",")})`).bind(...chunk));
  }
  for (const i of newIssues) {
    stmts.push(env.DB.prepare("INSERT INTO issues (id, app, area, title, first_seen, last_seen) VALUES (?,?,?,?,?,?)")
      .bind(i.id, app, i.area, i.title, i.created, i.created));
  }
  for (const p of newPieces) {
    stmts.push(env.DB.prepare("INSERT INTO pieces (id, report_id, issue_id, app, area, text, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(p.id, p.report_id, p.issue_id, app, p.area, p.text, p.created_at));
  }
  const left = [];
  for (const id of touched) {
    const ps = (piecesByIssue.get(id) || []).slice().sort((a, b) => a.created_at - b.created_at || a.id - b.id);
    if (!ps.length) { stmts.push(env.DB.prepare("DELETE FROM issues WHERE id = ?").bind(id)); continue; }
    const row = issueRows.find((i) => i.id === id) || newIssues.find((i) => i.id === id);
    stmts.push(issueUpdate(env, id, summarizePieces(ps, row.title)));
    left.push(id);
  }
  await env.DB.batch(stmts);
  return { reports: reports.length, issues: left };
}

async function resortIssue(id, env, ctx) {
  const issue = await env.DB.prepare("SELECT app FROM issues WHERE id = ?").bind(id).first();
  if (!issue) return json({ ok: false, error: "Not found" }, 404);
  const { results } = await env.DB.prepare("SELECT DISTINCT report_id FROM pieces WHERE issue_id = ?").bind(id).all();
  const out = await resortReports(env, issue.app, results.map((r) => r.report_id));
  ctx.waitUntil(summarizeSome(env, out.issues));
  return json({ ok: true, ...out });
}

// Reports that are in no issue at all (for example after an interrupted re-sort) get sorted again.
async function sortUnsorted(env, ctx) {
  const { results } = await env.DB.prepare(
    "SELECT id, app FROM reports WHERE NOT EXISTS (SELECT 1 FROM pieces p WHERE p.report_id = reports.id)"
  ).all();
  const issues = [];
  let count = 0;
  for (const app of APPS) {
    const out = await resortReports(env, app, results.filter((r) => r.app === app).map((r) => r.id));
    count += out.reports;
    issues.push(...out.issues);
  }
  ctx.waitUntil(summarizeSome(env, issues));
  return json({ ok: true, reports: count, issues });
}

// AI summaries take a few queries each, so only do a handful per request.
async function summarizeSome(env, ids) {
  for (const id of ids.slice(0, 5)) await aiSummarize(env, id);
}

// ---------- receiving a report ----------

async function receiveReport(request, env, ctx) {
  let body;
  const type = request.headers.get("content-type") || "";
  if (type.includes("application/json")) body = await request.json().catch(() => null);
  else if (type.includes("form")) body = Object.fromEntries(await request.formData());
  if (!body || typeof body !== "object") return json({ ok: false, error: "Send JSON with app and message." }, 400);

  const app = String(body.app || "").toLowerCase().trim();
  if (!APPS.includes(app)) return json({ ok: false, error: `app must be one of: ${APPS.join(", ")}` }, 400);
  const message = String(body.message ?? body.text ?? "").replace(/\r/g, "").trim();
  if (message.length < 3) return json({ ok: false, error: "message is empty" }, 400);
  if (message.length > MAX_MESSAGE) return json({ ok: false, error: `message is longer than ${MAX_MESSAGE} characters` }, 413);
  if (body.website) return json({ ok: true, id: newId(), pieces: 0 }); // honeypot field: bots fill it in

  const kind = KINDS.includes(String(body.type || body.kind).toLowerCase()) ? String(body.type || body.kind).toLowerCase() : "bug";
  const version = body.version ? String(body.version).slice(0, 40) : null;
  const contact = body.contact ? String(body.contact).slice(0, 200) : null;
  const platform = body.platform ? String(body.platform).slice(0, 120) : null;
  let extra = body.extra ?? null;
  if (extra !== null) {
    extra = typeof extra === "string" ? extra : JSON.stringify(extra);
    if (extra.length > 20000) extra = extra.slice(0, 20000) + "…";
  }

  const now = Date.now();
  const ip = await ipHash(request, env);
  const limit = Number(env.MAX_REPORTS_PER_HOUR || 20);
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE ip_hash = ? AND created_at > ?")
    .bind(ip, now - 3600000).first();
  if (recent && recent.n >= limit) return json({ ok: false, error: "Too many reports from this computer. Try again in an hour." }, 429);

  const id = newId();
  await env.DB.prepare(
    "INSERT INTO reports (id, app, version, kind, message, contact, platform, extra, ip_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)"
  ).bind(id, app, version, kind, message, contact, platform, extra, ip, now).run();

  const issues = await openIssues(env, app, now);
  const { touched, created, pieces } = await sortIntoIssues(env, { id, app, message, created_at: now }, issues, true);
  for (const issueId of touched) await rebuildIssue(env, issueId);

  ctx.waitUntil((async () => {
    for (const issueId of touched) await aiSummarize(env, issueId);
    const name = app === "astra" ? "Astra" : "Allura";
    await notify(env, `New ${name} ${kind}${version ? ` (${version})` : ""}: ${message.slice(0, 300)}\n` +
      `${pieces.length} part${pieces.length === 1 ? "" : "s"}, ${created.length} new issue${created.length === 1 ? "" : "s"}.`);
  })());

  return json({ ok: true, id, pieces: pieces.length, new_issues: created.length });
}

// ---------- the private page's API ----------

async function login(request, env) {
  if (!env.ADMIN_PASSWORD) return json({ ok: false, error: "No password is set yet. Run: npx wrangler secret put ADMIN_PASSWORD" }, 503);
  const ip = await ipHash(request, env);
  const now = Date.now();
  const fails = await env.DB.prepare("SELECT COUNT(*) AS n FROM login_failures WHERE ip_hash = ? AND at > ?").bind(ip, now - 900000).first();
  if (fails && fails.n >= 8) return json({ ok: false, error: "Too many wrong passwords. Wait 15 minutes." }, 429);
  const body = await request.json().catch(() => ({}));
  const given = await sha256(String(body.password || ""));
  const real = await sha256(env.ADMIN_PASSWORD);
  if (!sameText(given, real)) {
    await env.DB.prepare("INSERT INTO login_failures (ip_hash, at) VALUES (?, ?)").bind(ip, now).run();
    await env.DB.prepare("DELETE FROM login_failures WHERE at < ?").bind(now - DAY).run();
    return json({ ok: false, error: "Wrong password." }, 401);
  }
  const exp = now + 30 * DAY;
  const token = `${exp}.${await hmac("session|" + env.ADMIN_PASSWORD, String(exp))}`;
  return json({ ok: true, token, expires: exp });
}

async function authorized(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const auth = request.headers.get("authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  const [exp, sig] = token.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return sameText(sig, await hmac("session|" + env.ADMIN_PASSWORD, exp));
}

async function listIssues(url, env) {
  const app = url.searchParams.get("app");
  const status = url.searchParams.get("status") || "open";
  const where = [], args = [];
  if (app && APPS.includes(app)) { where.push("app = ?"); args.push(app); }
  if (status !== "all") { where.push("status = ?"); args.push(status); } else where.push("status != 'merged'");
  const sql = `SELECT * FROM issues ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY last_seen DESC LIMIT 500`;
  const { results } = await env.DB.prepare(sql).bind(...args).all();
  return json({ ok: true, issues: results.map((r) => issueOut(r)) });
}

async function getIssue(id, env) {
  const row = await env.DB.prepare("SELECT * FROM issues WHERE id = ?").bind(id).first();
  if (!row) return json({ ok: false, error: "Not found" }, 404);
  const { results } = await env.DB.prepare(
    `SELECT p.id AS piece_id, p.text, p.area, p.created_at, r.id AS report_id, r.message, r.version, r.kind, r.contact, r.platform, r.extra
     FROM pieces p JOIN reports r ON r.id = p.report_id WHERE p.issue_id = ? ORDER BY p.created_at DESC LIMIT 300`
  ).bind(id).all();
  return json({ ok: true, issue: issueOut(row), pieces: results });
}

async function updateIssue(id, request, env) {
  const body = await request.json().catch(() => ({}));
  const row = await env.DB.prepare("SELECT * FROM issues WHERE id = ?").bind(id).first();
  if (!row) return json({ ok: false, error: "Not found" }, 404);
  if (body.status && STATUSES.includes(body.status)) await env.DB.prepare("UPDATE issues SET status = ? WHERE id = ?").bind(body.status, id).run();
  if (typeof body.title === "string") {
    const t = clean(body.title).slice(0, 140);
    await env.DB.prepare("UPDATE issues SET title = ?, title_locked = ? WHERE id = ?").bind(t || row.title, t ? 1 : 0, id).run();
    if (!t) await rebuildIssue(env, id);
  }
  if (body.area && ((AREAS[row.app] || []).some(([n]) => n === body.area) || body.area === OTHER)) {
    await env.DB.prepare("UPDATE issues SET area = ? WHERE id = ?").bind(body.area, id).run();
  }
  return getIssue(id, env);
}

async function mergeIssue(id, request, env, ctx) {
  const { into } = await request.json().catch(() => ({}));
  const target = await env.DB.prepare("SELECT * FROM issues WHERE id = ?").bind(Number(into)).first();
  if (!target || Number(into) === id) return json({ ok: false, error: "Pick another issue to merge into." }, 400);
  await env.DB.prepare("UPDATE pieces SET issue_id = ? WHERE issue_id = ?").bind(target.id, id).run();
  await env.DB.prepare("UPDATE issues SET merged_into = ? WHERE merged_into = ?").bind(target.id, id).run();
  await env.DB.prepare("DELETE FROM issues WHERE id = ?").bind(id).run();
  await rebuildIssue(env, target.id);
  ctx.waitUntil(aiSummarize(env, target.id));
  return getIssue(target.id, env);
}

async function movePiece(pieceId, request, env, ctx) {
  const { issue_id } = await request.json().catch(() => ({}));
  const piece = await env.DB.prepare("SELECT * FROM pieces WHERE id = ?").bind(pieceId).first();
  if (!piece) return json({ ok: false, error: "Not found" }, 404);
  let target;
  if (issue_id === "new") {
    const res = await env.DB.prepare("INSERT INTO issues (app, area, title, first_seen, last_seen) VALUES (?,?,?,?,?)")
      .bind(piece.app, classify(piece.app, piece.text), tidy(piece.text), piece.created_at, piece.created_at).run();
    target = res.meta.last_row_id;
  } else {
    const row = await env.DB.prepare("SELECT id FROM issues WHERE id = ? AND app = ?").bind(Number(issue_id), piece.app).first();
    if (!row) return json({ ok: false, error: "That issue doesn't exist for this app." }, 400);
    target = row.id;
  }
  await env.DB.prepare("UPDATE pieces SET issue_id = ? WHERE id = ?").bind(target, pieceId).run();
  await rebuildIssue(env, piece.issue_id);
  await rebuildIssue(env, target);
  ctx.waitUntil(aiSummarize(env, target));
  return json({ ok: true, issue_id: target });
}

async function listReports(url, env) {
  const app = url.searchParams.get("app");
  const before = Number(url.searchParams.get("before")) || Date.now() + 1;
  const q = clean(url.searchParams.get("q") || "");
  const where = ["created_at < ?"], args = [before];
  if (app && APPS.includes(app)) { where.push("app = ?"); args.push(app); }
  if (q) { where.push("message LIKE ?"); args.push(`%${q}%`); }
  const { results } = await env.DB.prepare(
    `SELECT id, app, version, kind, message, contact, platform, extra, created_at FROM reports WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT 100`
  ).bind(...args).all();
  const ids = results.map((r) => r.id);
  let links = [];
  if (ids.length) {
    ({ results: links } = await env.DB.prepare(
      `SELECT p.report_id, p.issue_id, p.text, i.title, i.ai_title, i.title_locked FROM pieces p LEFT JOIN issues i ON i.id = p.issue_id
       WHERE p.report_id IN (${ids.map(() => "?").join(",")})`
    ).bind(...ids).all());
  }
  for (const r of results) {
    r.issues = links.filter((l) => l.report_id === r.id).map((l) => ({
      id: l.issue_id, text: l.text, title: l.title_locked ? l.title : (l.ai_title || l.title),
    }));
  }
  return json({ ok: true, reports: results });
}

async function deleteReport(id, env) {
  const { results } = await env.DB.prepare("SELECT DISTINCT issue_id FROM pieces WHERE report_id = ?").bind(id).all();
  await env.DB.prepare("DELETE FROM pieces WHERE report_id = ?").bind(id).run();
  await env.DB.prepare("DELETE FROM reports WHERE id = ?").bind(id).run();
  for (const r of results) await rebuildIssue(env, r.issue_id);
  return json({ ok: true });
}

async function stats(env) {
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT
      (SELECT COUNT(*) FROM reports) AS reports,
      (SELECT COUNT(*) FROM reports WHERE created_at > ?) AS reports_week,
      (SELECT COUNT(*) FROM issues WHERE status = 'open') AS open_issues,
      (SELECT COUNT(*) FROM issues WHERE status = 'open' AND app = 'astra') AS astra_open,
      (SELECT COUNT(*) FROM issues WHERE status = 'open' AND app = 'allura') AS allura_open,
      (SELECT COUNT(*) FROM reports WHERE NOT EXISTS (SELECT 1 FROM pieces p WHERE p.report_id = reports.id)) AS unsorted`
  ).bind(now - 7 * DAY).first();
  return json({ ok: true, stats: row, areas: Object.fromEntries(APPS.map((a) => [a, [...AREAS[a].map(([n]) => n), OTHER]])) });
}

async function exportAll(env) {
  const { results: reports } = await env.DB.prepare("SELECT id, app, version, kind, message, contact, platform, extra, created_at FROM reports ORDER BY created_at").all();
  const { results: issues } = await env.DB.prepare("SELECT * FROM issues ORDER BY id").all();
  const { results: pieces } = await env.DB.prepare("SELECT id, report_id, issue_id, area, text FROM pieces ORDER BY id").all();
  return json({ exported_at: new Date().toISOString(), reports, issues: issues.map((i) => issueOut(i)), pieces }, 200, {
    "content-disposition": `attachment; filename="essence-reports-${new Date().toISOString().slice(0, 10)}.json"`,
  });
}

// ---------- router ----------

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method;
    const isPublic = path === "/report" || path === "/" || path === "/health";
    const cors = corsHeaders(request, env, isPublic);
    const send = (res) => { for (const [k, v] of Object.entries(cors)) res.headers.set(k, v); return res; };

    if (method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    try {
      await ensureSchema(env);
      if (path === "/" || path === "/health") {
        return send(json({ ok: true, service: "essence-reports", send_reports_to: `${url.origin}/report`, apps: APPS }));
      }
      if (path === "/report") {
        if (method !== "POST") return send(json({ ok: false, error: "POST a report here." }, 405));
        return send(await receiveReport(request, env, ctx));
      }
      if (path === "/admin/login" && method === "POST") return send(await login(request, env));

      if (path.startsWith("/admin/")) {
        if (!(await authorized(request, env))) return send(json({ ok: false, error: "Please log in." }, 401));
        let m;
        if (path === "/admin/stats") return send(await stats(env));
        if (path === "/admin/issues" && method === "GET") return send(await listIssues(url, env));
        if ((m = path.match(/^\/admin\/issues\/(\d+)$/))) {
          if (method === "GET") return send(await getIssue(Number(m[1]), env));
          if (method === "PATCH") return send(await updateIssue(Number(m[1]), request, env));
        }
        if (path === "/admin/reports/sort-unsorted" && method === "POST") return send(await sortUnsorted(env, ctx));
        if ((m = path.match(/^\/admin\/issues\/(\d+)\/resort$/)) && method === "POST") return send(await resortIssue(Number(m[1]), env, ctx));
        if ((m = path.match(/^\/admin\/issues\/(\d+)\/merge$/)) && method === "POST") return send(await mergeIssue(Number(m[1]), request, env, ctx));
        if ((m = path.match(/^\/admin\/pieces\/(\d+)\/move$/)) && method === "POST") return send(await movePiece(Number(m[1]), request, env, ctx));
        if (path === "/admin/reports" && method === "GET") return send(await listReports(url, env));
        if ((m = path.match(/^\/admin\/reports\/([\w-]+)$/)) && method === "DELETE") return send(await deleteReport(m[1], env));
        if (path === "/admin/export") return send(await exportAll(env));
      }
      return send(json({ ok: false, error: "Not found" }, 404));
    } catch (e) {
      console.log("Error:", e && e.stack);
      return send(json({ ok: false, error: "Something went wrong on the server." }, 500));
    }
  },
};
