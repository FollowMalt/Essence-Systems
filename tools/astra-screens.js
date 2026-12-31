/* Makes the Astra pictures of the phone, the TV, the living themes, and the computer screens the look package has no
   screenshot of, from the demo in astra/app and astra/computer. (tools/astra-screens.py copies the package's own computer screenshots.)
   Run it again after tools/astra-app.py has put in a newer version:
     1. bundle exec jekyll serve            (or any server for _site at /Essence-Systems/)
     2. node tools/astra-screens.js         (needs Playwright: npm i -D playwright)
   Writes assets/img/astra/real/*.jpg. Every song, artist and cover shown was made for the demo. */
const { chromium } = require("playwright");
const path = require("path");
const BASE = (process.env.SITE || "http://localhost:4000/Essence-Systems") + "/astra/";
const OUT = path.join(__dirname, "..", "assets", "img", "astra", "real");
const PC = { width: 1440, height: 900 }, PHONE = { width: 390, height: 844 }, TV = { width: 1920, height: 1080 };
const pc = (q) => "computer/index.html?motion=0&" + q, phone = (h) => "app/index.html?motion=0" + h, tv = (h) => "app/tv.html?motion=0" + h;
const listen = (n, song, lyrics) => async (p) => { await p.locator(".row.song", { hasText: song }).first().click(); await p.locator("#mini").click(); await p.waitForTimeout(n); if (lyrics) { await p.locator(".lyr-btn").click(); await p.waitForTimeout(2500); } };

const SHOTS = [   // [file, address, size, extra step]
  ["desktop-06-devices", pc("view=devices"), PC], ["desktop-11-device", pc("view=device&arg=2"), PC],
  ["desktop-12-smart", pc("view=smart"), PC], ["desktop-13-rewind", pc("view=rewind&period=year"), PC],
  ...["cosmos", "classic", "retro", "future", "koi", "window"].map((t) => ["theme-" + t, pc("view=home&theme=" + t), PC]),
  ["phone-01-library", phone("#/library"), PHONE], ["phone-04-playlists", phone("#/playlists"), PHONE], ["phone-05-playlist", phone("#/playlist/1"), PHONE],
  ["phone-06-album", phone("#/album/Velvet%20Orbit"), PHONE], ["phone-09-radio", phone("#/radio"), PHONE, async (p) => { await p.locator(".radio-st").nth(1).click(); await p.waitForTimeout(3500); }],
  ["phone-10-now-playing", phone("#/album/Neon%20Tidepool"), PHONE, listen(14000, "Tidepool")], ["phone-12-lyrics", phone("#/album/Golden%20Hour%20Radio"), PHONE, listen(22000, "Golden Hour", true)],
  ["tv-01-home", tv(""), TV], ["tv-08-now-playing", tv("#/album/Velvet%20Orbit"), TV, async (p) => { await p.locator(".row", { hasText: "Velvet Orbit" }).first().click(); await p.evaluate(() => { location.hash = "#/np"; }); await p.waitForTimeout(20000); }],
];

(async () => {
  require("fs").mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] }), only = process.argv.slice(2);
  await Promise.all(SHOTS.filter((s) => !only.length || only.includes(s[0])).map(async ([name, url, size, step], i) => {
    await new Promise((ok) => setTimeout(ok, i * 400));
    const p = await b.newPage({ viewport: size, deviceScaleFactor: size === PHONE ? 2 : 1 });
    p.on("pageerror", (e) => console.error(name, e.message));
    await p.goto(BASE + url); await p.waitForTimeout(3000);
    if (step) await step(p);
    await p.screenshot({ path: path.join(OUT, name + ".jpg"), type: "jpeg", quality: 86 });
    await p.close(); console.log("made", name);
  }));
  await b.close();
})();
