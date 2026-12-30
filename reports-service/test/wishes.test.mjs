import test from "node:test";
import assert from "node:assert/strict";
import { splitReport, classify } from "../src/group.js";
const areas = (t) => splitReport("astra", t).map((p) => classify("astra", p));

test("the report from the Astra test is split into three", () => {
  assert.deepEqual(areas("Songs skip on my phone when I switch stations.\n\nAlso the lyrics are out of sync after I seek.\n\nAnd it would be nice to have a sleep timer."),
    ["Phone & devices", "Lyrics", "Other"]);
});
test("an idea with no area of its own isn't filed under the problem before it", () => {
  for (const gap of [" ", "\n", "\n\n", "\r\n\r\n"])
    assert.deepEqual(areas("The lyrics are out of sync after I seek." + gap + "It would be nice to have a sleep timer."), ["Lyrics", "Other"]);
});
test("problems on their own lines are separate, also in the same area", () => {
  assert.equal(splitReport("astra", "The volume jumps up on its own.\n\nShuffle plays the same three songs.").length, 2);
  assert.equal(splitReport("astra", "A sleep timer would be nice.\n\nCan you add a calendar for concerts?").length, 2);
});
test("a line that carries on about the same problem stays with it", () => {
  assert.equal(splitReport("astra", "The lyrics are out of sync after I seek. It only happens at night.").length, 1);
  assert.equal(splitReport("astra", "The lyrics are out of sync after I seek.\n\nIt only happens at night.").length, 1);
});
