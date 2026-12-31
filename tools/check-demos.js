/* Opens the "Try it" demos in a real browser and makes sure they work, before a new release goes on the site.
     bundle exec jekyll build && node tools/check-demos.js [astra|allura]        (needs Playwright; no name = both)
   It fails if a page has an error, a screen on the Try it page comes up empty or the same as another one, a song doesn't
   play, or anything is asked of another website. The screens come from the buttons in try.html, so new ones are covered. */
const { chromium } = require("playwright");
const fs = require("fs"), http = require("http"), path = require("path");
const SITE = path.join(__dirname, "..", "_site"), only = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".mp3": "audio/mpeg", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => {
  const file = path.join(SITE, path.normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^[\\/]Essence-Systems/, ""));
  if (!file.startsWith(SITE) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" }); fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const root = `http://127.0.0.1:${server.address().port}`, base = root + "/Essence-Systems/";
  const page = fs.readFileSync(path.join(SITE, "try.html"), "utf8");
  const all = (re) => [...page.matchAll(re)].map((m) => m[1].replace(/&amp;/g, "&"));
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const problems = []; let passed = 0;

  async function look(name, url, size, step) {
    const p = await browser.newPage({ viewport: size }), bad = [];
    // songs are followed from the outside, so the app can build its player any way it likes
    await p.addInitScript(() => { window.__played = []; const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { window.__played.push(this); return play.call(this); }; });
    p.on("pageerror", (e) => bad.push("error on the page: " + e.message));
    p.on("request", (r) => { if (/^(https?|wss?):/.test(r.url()) && !r.url().startsWith(root)) bad.push("asked another website: " + r.url()); });
    let text = "";
    try {
      await p.goto(base + url); await p.waitForTimeout(3500);
      if (step) await step(p);
      text = (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").trim();
      if (text.length < 40) bad.push("the screen is empty");
    } catch (e) { bad.push(e.message.split("\n")[0]); }
    await p.close();
    if (bad.length) problems.push(...new Set(bad.map((b) => `${name}: ${b}`))); else { passed++; console.log("ok ", name); }
    return text;
  }
  const mustDiffer = (names, texts) => texts.forEach((t, i) => { const j = texts.indexOf(t); if (t && j !== i) problems.push(`${names[i]}: shows the same as ${names[j]}`); });
  const shows = (words) => async (p) => { await p.getByText(words).filter({ visible: true }).first().waitFor({ timeout: 8000 }); };
  const playing = (p) => p.waitForFunction(() => window.__played.some((a) => a.currentTime > 1 && !a.paused), null, { timeout: 15000 });
  const PHONE = { width: 390, height: 844 }, PC = { width: 1440, height: 900 }, TV = { width: 1920, height: 1080 };
  const jobs = [];

  if (only !== "allura") {
    const tabs = all(/data-hash="([^"]+)"/g), themes = all(/data-theme="([a-z]+)"/g), phone = tabs.map((h) => "Astra phone " + h);
    if (!tabs.length || !themes.length) problems.push("Astra: no screens found in try.html");
    const album = "#/album/Velvet%20Orbit";
    jobs.push(async () => mustDiffer(phone, await Promise.all(tabs.map((h, i) => look(phone[i], "astra/app/index.html" + h, PHONE, h === album ? shows("Velvet Orbit") : null)))));
    themes.forEach((t) => jobs.push(() => look("Astra phone theme " + t, `astra/app/index.html?theme=${t}#/library`, PHONE), () => look("Astra computer theme " + t, `astra/computer/index.html?theme=${t}`, PC)));
    jobs.push(() => look("Astra phone plays a song", "astra/app/index.html#/album/Neon%20Tidepool", PHONE, async (p) => { await p.getByText("Tidepool", { exact: true }).filter({ visible: true }).last().click(); await playing(p); }));
    jobs.push(async () => { const names = ["Astra TV home", "Astra TV plays a song"]; mustDiffer(names, await Promise.all([look(names[0], "astra/app/tv.html", TV),
      look(names[1], "astra/app/tv.html" + album, TV, async (p) => { await p.getByText("Velvet Orbit", { exact: true }).filter({ visible: true }).last().click(); await playing(p); })])); });
  }
  if (only !== "astra") {
    const screens = all(/data-screen="([^"]+)"/g), names = screens.map((s) => "Allura " + s);
    if (!screens.length) problems.push("Allura: no screens found in try.html");
    jobs.push(async () => mustDiffer(names, await Promise.all(screens.map((s, i) => look(names[i], "allura/phone/index.html?screen=" + s, PHONE)))));
    all(/data-theme="([A-Z][^"]+)"/g).forEach((t) => jobs.push(() => look("Allura theme " + t, "allura/phone/index.html?screen=chat&theme=" + encodeURIComponent(t), PHONE)));
    jobs.push(() => look("Allura answers", "allura/phone/index.html?screen=chat&play=1", PHONE, async (p) => {   // wait for the end of the sample answer
      const end = await p.evaluate(() => window.ALLURA_SAMPLE.play.answer.replace(/[*_`#]/g, "").trim().slice(-24));
      await p.waitForFunction((t) => document.body.innerText.includes(t), end, { timeout: 25000 }); }));
  }
  // a few at a time, so a small computer isn't the reason something is slow
  await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await jobs.shift()(); }));
  await browser.close(); server.close();
  if (problems.length) { console.error("\nNot ready for the site:\n" + problems.map((x) => "- " + x).join("\n")); process.exit(1); }
  console.log(`\nAll ${passed} checks passed.`);
})().catch((e) => { console.error(e); process.exit(1); });
