// A small stand-in for Cloudflare D1 on top of node:sqlite, for tests.
// It counts queries per request like Cloudflare does (a batch counts as one)
// and throws once a request goes over the limit.
import { DatabaseSync } from "node:sqlite";

export function fakeD1({ limit = 50 } = {}) {
  const db = new DatabaseSync(":memory:");
  const d1 = { queries: 0, limit };
  const count = () => {
    d1.queries++;
    if (d1.queries > d1.limit) throw new Error(`Too many API requests by single worker invocation (${d1.queries} > ${d1.limit})`);
  };
  const statement = (sql, args = []) => ({
    sql, args,
    bind: (...a) => statement(sql, a),
    _run() {
      const st = db.prepare(sql);
      if (/^\s*(select|with)/i.test(sql) || /\breturning\b/i.test(sql)) return { results: st.all(...args), meta: {} };
      const r = st.run(...args);
      return { results: [], meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } };
    },
    async first() { count(); return this._run().results[0] ?? null; },
    async all() { count(); return this._run(); },
    async run() { count(); return this._run(); },
  });
  d1.prepare = (sql) => statement(sql);
  d1.batch = async (stmts) => {
    count();
    db.exec("BEGIN");
    try {
      const out = stmts.map((s) => s._run());
      db.exec("COMMIT");
      return out;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
  d1.newRequest = () => { d1.queries = 0; };
  d1.raw = db;
  return d1;
}
