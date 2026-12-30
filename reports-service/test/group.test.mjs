import test from "node:test";
import assert from "node:assert/strict";
import { splitReport, classify, tokens, bestIssue, addToProfile, newDetails, pickTitle } from "../src/group.js";

function run(reports) {
  const issues = [];
  for (const [app, msg] of reports) {
    for (const text of splitReport(app, msg)) {
      const area = classify(app, text), words = tokens(text);
      const hit = bestIssue(app, area, words, issues);
      if (hit) { hit.issue.details.push(...newDetails(text, hit.issue.profile)); hit.issue.profile = addToProfile(hit.issue.profile, words); hit.issue.count++; hit.issue.texts.push(text); }
      else issues.push({ id: issues.length + 1, app, area, status: "open", count: 1, profile: addToProfile({}, words), details: [], texts: [text] });
    }
  }
  return issues;
}

test("a list in one sentence is split into areas", () => {
  const parts = splitReport("astra", "fix the lyrics sync, the shuffle button and the EQ crash");
  assert.equal(parts.length, 3);
  assert.deepEqual(parts.map((p) => classify("astra", p)), ["Lyrics", "Playback", "EQ"]);
});

test("bullet lists are split", () => {
  assert.equal(splitReport("astra", "- lyrics are out of sync\n- radio wont load\n- cant change theme").length, 3);
});

test("one problem stays one piece", () => {
  assert.equal(splitReport("astra", "The shuffle button is broken. It happens after I add songs to the queue.").length, 1);
});

test("30 copies of the same complaint become one issue", () => {
  const msgs = Array.from({ length: 30 }, (_, i) => ["astra", ["shuffle button broken", "The shuffle button doesnt work pls fix", "fix the shuffle button!!"][i % 3]]);
  const issues = run(msgs);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].count, 30);
});

test("new details are kept, repeats are not", () => {
  const issues = run([
    ["astra", "shuffle button is broken"],
    ["astra", "shuffle button broken"],
    ["astra", "shuffle button broken. It happens after I add songs to the queue while shuffle is on"],
  ]);
  assert.equal(issues.length, 1);
  assert.deepEqual(issues[0].details, ["It happens after I add songs to the queue while shuffle is on"]);
});

test("different problems stay apart and apps never mix", () => {
  const issues = run([
    ["astra", "lyrics are out of sync"],
    ["astra", "radio stations wont load"],
    ["allura", "she forgets what I said two messages ago"],
    ["allura", "the voice mic stops listening"],
  ]);
  assert.equal(issues.length, 4);
});

test("title prefers a clear sentence", () => {
  assert.match(pickTitle(["the shuffle button", "The shuffle button is broken pls fix", "shuffle button doesnt work"]), /broken|work/);
});
