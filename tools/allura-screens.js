/* Makes the Allura screenshots the website uses, from her real app in allura/phone.
   Run it again whenever allura/phone is replaced with a newer look kit:
     1. bundle exec jekyll serve            (or any server for _site at /Essence-Systems/)
     2. node tools/allura-screens.js        (needs Playwright: npm i -D playwright)
   Writes assets/img/allura/real/*.jpg. Everything shown is the kit's made-up sample data. */
const { chromium } = require("playwright");
const path = require("path");
const BASE = process.env.SITE || "http://localhost:4000/Essence-Systems";
const OUT = path.join(__dirname, "..", "assets", "img", "allura", "real");

// [file, address options, size, extra step]
const DESK = { width: 1180, height: 670 }, PHONE = { width: 390, height: 844 };
const SHOTS = [
  ["desk-chat", "screen=chat", DESK],
  ["desk-chat-recipe", "screen=chat&chat=a1b2c3d4e5f60718", DESK, async (p) => { await p.evaluate(() => document.querySelectorAll("*").forEach((el) => { if (el.scrollHeight > el.clientHeight + 40 && getComputedStyle(el).overflowY.match(/auto|scroll/)) el.scrollTop = 0; })); }],
  ["desk-research", "screen=research", DESK, async (p) => { const c = p.locator("text=tap to read the report").first(); if (await c.count()) { await c.click(); await p.waitForTimeout(1500); } }],
  ["desk-memory", "screen=memory", DESK],
  ["desk-planning", "screen=planning", DESK],
  ["desk-themes", "screen=themes", DESK],
  ["desk-chat-midnight", "screen=chat&theme=Midnight", DESK],
  ["desk-chat-neon", "screen=chat&theme=Neon", DESK],
  ["desk-chat-light", "screen=chat&theme=Allura%20Light", DESK],
  ["phone-chat", "screen=chat", PHONE],
  ["phone-menu", "screen=menu", PHONE],
  ["phone-memory", "screen=memory", PHONE],
  ["phone-signin", "screen=signin", PHONE],
];

(async () => {
  require("fs").mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch();
  for (const [name, q, size, step] of SHOTS) {
    const p = await b.newPage({ viewport: size, deviceScaleFactor: size === PHONE ? 2 : 1.5 });
    await p.goto(`${BASE}/allura/phone/index.html?${q}&motion=0`, { waitUntil: "networkidle" });
    await p.waitForTimeout(2500);
    if (step) await step(p);
    await p.waitForTimeout(500);
    await p.screenshot({ path: path.join(OUT, `${name}.jpg`), type: "jpeg", quality: 86 });
    await p.close();
    console.log("made", name);
  }
  await b.close();
})();
