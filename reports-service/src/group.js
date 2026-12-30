// The sorting brain: splits a report into separate problems, puts each one in
// an area, and finds the existing issue it matches. Plain JavaScript with no
// storage, so it can be tested on its own (see test/group.test.mjs).

import { AREAS, OTHER } from "./areas.js";

const STOP = new Set(`a about above after again against all also am an and any are as at be because been before being
below between both but by can cant could did didnt do does doesnt doing dont down during each even ever every few for
from further get gets getting got had hasnt have havent having he her here hers him his how i id if im in into is isnt
it its itself ive just keep keeps kind kinda let lets like lot make makes me more most much my myself need needs no nor
not now of off ok okay on once one only or other our out over own please pls plz really same see seems she should so
some still such than thank thanks that thats the their them then there these they thing things think this those though
through to too u under until up us very want wanna was wasnt way we well were werent what when where which while who
why will with wont would wouldnt yall yeah yes yet you your youre bruh bro idk tho guys hey hi hello lol app apps fix
fixed fixing broken broke break breaks work works working doesnt bug bugs issue issues problem problems sometimes
time times always never anymore something someone anything everything bit little`.split(/\s+/));

// Words that mean the same thing, so "equaliser" and "EQ" count as one.
const SYNONYMS = {
  equalizer: "eq", equaliser: "eq", crashes: "crash", crashed: "crash", crashing: "crash",
  froze: "freeze", freezes: "freeze", frozen: "freeze", freezing: "freeze", lags: "lag", laggy: "lag", lagging: "lag",
  colour: "color", colours: "color", lyrics: "lyric", songs: "song", tracks: "track", playlists: "playlist",
  shuffling: "shuffle", shuffled: "shuffle", skipping: "skip", skips: "skip", skipped: "skip", buttons: "button",
  iphone: "phone", android: "phone", mobile: "phone", pc: "computer", desktop: "computer", installer: "install",
  installing: "install", updates: "update", updating: "update", updated: "update", microphone: "mic",
  remembers: "remember", remembered: "remember", forgets: "forget", forgot: "forget", forgotten: "forget",
  answers: "answer", replies: "reply", responses: "response", slower: "slow", slowly: "slow", sluggish: "slow",
  stutters: "stutter", stuttering: "stutter", themes: "theme", albums: "album", artists: "artist",
};

function stem(w) {
  if (SYNONYMS[w]) return SYNONYMS[w];
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  return SYNONYMS[w] || w;
}

export function tokens(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w))
    .map(stem)
    .filter((w) => w.length > 1 && !STOP.has(w));
}

export function clean(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

// ---------- Areas ----------

export function areaScores(app, text) {
  const words = tokens(text);
  const list = AREAS[app] || [];
  return list.map(([name, keys]) => {
    let score = 0;
    for (const k of keys) {
      const sk = stem(k);
      for (const w of words) if (w === sk || w === k) score++;
    }
    return [name, score];
  });
}

export function classify(app, text) {
  let best = OTHER, top = 0;
  for (const [name, score] of areaScores(app, text)) {
    // "Speed & crashes" style catch-alls lose ties to a specific area.
    if (score > top || (score === top && score > 0 && /crash|speed/i.test(best))) { best = name; top = score; }
  }
  return best;
}

// ---------- Splitting one report into separate problems ----------

const BULLET = /^\s*(?:[-*•·]|\d+[.)]|\(?[a-z]\)|step\s*\d+[:.)])\s+/i;

function sentences(text) {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])|\n+/)
    .map(clean)
    .filter(Boolean);
}

// "fix the lyrics, the shuffle button and the EQ" -> three pieces, but only
// when the parts really are about different areas.
function splitList(app, sentence) {
  const parts = sentence.split(/\s*[,;]\s*(?:and\s+|also\s+|plus\s+)?|\s+(?:and also|also|plus|and then)\s+|\s+and\s+(?=(?:the|my|when|if|it|its|also)\b)/i)
    .map(clean).filter((p) => p.length > 2);
  if (parts.length < 2) return [sentence];
  const areas = parts.map((p) => classify(app, p));
  const named = areas.filter((a) => a !== OTHER);
  if (new Set(named).size < 2) return [sentence];
  // Parts with no area stick to the piece before them.
  const out = [];
  parts.forEach((p, i) => {
    if (areas[i] === OTHER && out.length) out[out.length - 1] += ", " + p;
    else out.push(p);
  });
  return out;
}

// A wish is its own thing, even when no area knows its words ("a sleep timer would be nice").
const WISH = /\b(?:would be (?:nice|cool|great|good|awesome)|would (?:like|love)|(?:can|could|will) (?:you|we|i|u) (?:please |pls |plz )?(?:add|get|have)|(?:please|pls|plz) add|(?:i|we) wish|i['’]?d (?:like|love)|should (?:add|have)|add an?)\b/i;
// A new line that only carries on about the problem before it ("It only happens at night").
const CARRIES_ON = /^(?:(?:and|but|also|plus|so)\s+)*(?:it|its|it['’]s|this|that|only|happens|same|when|then|sometimes)\b/i;

export function splitReport(app, message) {
  const text = String(message || "").replace(/\r/g, "").trim();
  if (!text) return [];
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const bulletLines = lines.filter((l) => BULLET.test(l));

  let pieces;
  if (bulletLines.length >= 2) {
    // A list: every bullet is its own problem; a line before the list is context.
    pieces = [];
    let intro = "";
    for (const l of lines) {
      if (BULLET.test(l)) pieces.push(clean(l.replace(BULLET, "")));
      else if (!pieces.length) intro += (intro ? " " : "") + l;
      else pieces[pieces.length - 1] += " " + l;
    }
    if (!pieces.length) pieces = [clean(text)];
  } else {
    // Prose: split into sentences, break up lists inside a sentence, then join
    // neighbouring sentences that are about the same area.
    // A new line starts a new problem unless it carries on, and a wish is always its own piece.
    const raw = lines.flatMap((line) =>
      sentences(line).flatMap((s) => splitList(app, s)).map((s, i) => ({ s, newLine: i === 0 })));
    pieces = [];
    let lastArea = null;
    for (const { s, newLine } of raw) {
      const area = classify(app, s);
      const separate = (area === OTHER && WISH.test(s)) || (newLine && !CARRIES_ON.test(s));
      if (pieces.length && !separate && (area === OTHER || area === lastArea)) {
        pieces[pieces.length - 1] += (/[.!?]$/.test(pieces[pieces.length - 1]) ? " " : ". ") + s;
      } else {
        pieces.push(s);
        lastArea = area;
      }
    }
  }
  pieces = pieces.map(clean).filter((p) => p.length > 1);
  return pieces.length ? pieces : [clean(text)];
}

// ---------- Matching a piece to an existing issue ----------

// profile: { word: count } built from every piece in the issue.
export function addToProfile(profile, words) {
  const p = { ...(profile || {}) };
  for (const w of new Set(words)) p[w] = (p[w] || 0) + 1;
  return p;
}

// Weighted overlap: rare words (that few issues use) count for more.
export function similarity(words, issue, df, totalIssues) {
  const a = new Set(words);
  const prof = issue.profile || {};
  const n = Math.max(1, issue.count || 1);
  const idf = (w) => Math.log(1 + (totalIssues + 1) / ((df[w] || 0) + 1));
  let dot = 0, na = 0, nb = 0;
  for (const w of a) na += idf(w) ** 2;
  for (const [w, c] of Object.entries(prof)) {
    // A word counts fully once a third of the issue's reports use it.
    const weight = Math.min(1, c / Math.max(1, n / 3)) * idf(w);
    nb += weight ** 2;
    if (a.has(w)) dot += idf(w) * weight;
  }
  if (!na || !nb) return 0;
  return dot / Math.sqrt(na * nb);
}

export const MATCH_THRESHOLD = 0.34;

export function bestIssue(app, area, words, issues) {
  const pool = issues.filter((i) => i.app === app && i.status !== "merged");
  const df = {};
  for (const i of pool) for (const w of Object.keys(i.profile || {})) df[w] = (df[w] || 0) + 1;
  let best = null, top = 0;
  for (const i of pool) {
    let s = similarity(words, i, df, pool.length);
    if (i.area === area) s += 0.08;
    else if (area !== OTHER && i.area !== OTHER) s -= 0.08;
    // Fixed issues only re-open on a strong match.
    if (i.status === "fixed" || i.status === "ignored") s -= 0.1;
    if (s > top) { top = s; best = i; }
  }
  return top >= MATCH_THRESHOLD ? { issue: best, score: top } : null;
}

// ---------- What is new in a piece ----------

// Sentences of the piece that bring words the issue has never seen.
export function newDetails(piece, profile) {
  const known = profile || {};
  return sentences(piece).filter((s) => {
    const fresh = [...new Set(tokens(s))].filter((w) => !known[w]);
    return fresh.length >= 2 || (fresh.length === 1 && fresh[0].length >= 6 && tokens(s).length <= 6);
  });
}

// ---------- Titles and summaries ----------

const FILLER = /^(?:(?:hey|hi|hello|yo|so|ok|okay|um|uh|also|and|but|plus|please|pls|plz|can you|could you|would you|you should|i think|i feel like|idk|bruh|bro|the app)\b[\s,:-]*)+/i;

export function tidy(text, max = 90) {
  let t = clean(text).replace(FILLER, "").replace(/^[\s,.;:-]+/, "");
  t = t.replace(/[\s,]*\b(?:(?:pls|plz|please)(?:\s+fix(?:\s+(?:it|this))?)?|asap)[\s!.]*$/i, "");
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if (t.length > max) t = t.slice(0, max).replace(/\s+\S*$/, "") + "…";
  return t.replace(/[.!]+$/, "");
}

// The title is the piece most like all the others (the "middle" report).
export function pickTitle(pieces) {
  if (!pieces.length) return "";
  if (pieces.length < 3) {
    // Few reports: use the one that says the most (within reason).
    const score = (p) => new Set(tokens(p)).size * (p.length > 160 ? 0.6 : 1);
    return tidy(pieces.reduce((a, b) => (score(b) > score(a) ? b : a)));
  }
  const sets = pieces.map((p) => new Set(tokens(p)));
  let best = 0, top = -1;
  sets.forEach((a, i) => {
    let s = 0;
    sets.forEach((b, j) => {
      if (i === j) return;
      let inter = 0;
      for (const w of a) if (b.has(w)) inter++;
      s += inter / (Math.sqrt(a.size * b.size) || 1);
    });
    // Prefer clear, mid-length sentences.
    const len = pieces[i].length;
    s *= len < 25 ? 0.6 : len > 160 ? 0.85 : 1;
    if (s > top) { top = s; best = i; }
  });
  return tidy(pieces[best]);
}

export function topWords(profile, n = 6) {
  return Object.entries(profile || {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([w]) => w);
}

export function summaryLine(issue) {
  const n = issue.count;
  const people = n === 1 ? "1 report" : `${n} reports`;
  const vers = (issue.versions || []).filter(Boolean);
  const v = vers.length ? ` on ${vers.length > 1 ? `versions ${vers[0]} to ${vers[vers.length - 1]}` : `version ${vers[0]}`}` : "";
  const d = (issue.details || []).length;
  const extra = d ? `, with ${d} extra detail${d === 1 ? "" : "s"} from later reports` : "";
  return `${people} about ${issue.area.toLowerCase()}${v}${extra}. Mentions: ${topWords(issue.profile).join(", ")}.`;
}

export function sortVersions(list) {
  const parse = (v) => String(v).split(/[^0-9]+/).filter(Boolean).map(Number);
  return [...new Set(list.filter(Boolean))].sort((a, b) => {
    const x = parse(a), y = parse(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
    }
    return 0;
  });
}
