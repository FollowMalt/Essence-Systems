"""Puts an app's newest release into the "Try it" demos. The "Update the Try it demos" workflow runs this on its own.
   python3 tools/update-demos.py check   astra      prints the new version, or nothing if the demo is up to date
   python3 tools/update-demos.py install astra      downloads that release and puts its pages on the site

It reads the same signed note the Essence Launcher reads (astra.json) and follows the launcher's rules: signed with the app's
own key, only from this repository's releases, only newer than what's here, and the download must match its signed fingerprint.
Notes, public keys and the versions on the site now are in _data/demos.json. An app with no key there is left alone."""
import hashlib, json, os, re, subprocess, sys, tempfile, time, urllib.error, urllib.request, zipfile
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import ed25519
DEMOS = os.path.join(ROOT, "_data", "demos.json")
RELEASES = "https://github.com/FollowMalt/Essence-Systems/releases/download/"
WEB = (".html", ".js", ".css", ".json", ".webmanifest", ".svg", ".png", ".jpg", ".webp", ".ico", ".woff2")
ALLURA_DEMO = '<script src="preview/sample.js"></script>\n  <script src="preview/demo.js"></script>\n  '

def order(v):
    """1.2.0-beta.3 comes before 1.2.0, as in the launcher."""
    m = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)(?:-[A-Za-z]*\.?(\d+))?", str(v))
    if not m: sys.exit("Not a version number: %r" % v)
    return tuple(int(x) for x in m.groups()[:3]) + ((0, int(m[4])) if m[4] else (1, 0))

def read_note(data, app, key):
    """The signed note, or stops if anything about it is off."""
    note = json.loads(data.decode("utf-8-sig"))
    body = json.dumps({k: v for k, v in note.items() if k != "sig"}, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    if not ed25519.verify(bytes.fromhex(key), body, bytes.fromhex(note.get("sig", ""))): sys.exit("The note isn't signed by Essence.")
    if note["app"] != app: sys.exit("The note is for a different app.")
    if not note["url"].startswith(RELEASES) or ".." in note["url"]: sys.exit("The note points outside this repository's releases.")
    return note

def patiently(job):
    """GitHub sometimes hiccups; that shouldn't count as a broken release."""
    for pause in (5, 20, 60, None):
        try: return job()
        except OSError as e:
            if pause is None or isinstance(e, urllib.error.HTTPError) and e.code == 404: raise
            time.sleep(pause)

def fetch_note(url):
    with urllib.request.urlopen(url, timeout=30) as r: return r.read(64 * 1024)

def newer(app, demo):
    if not demo["key"]: return None
    try:
        data = patiently(lambda: fetch_note(demo["note"]))
    except urllib.error.HTTPError as e:
        if e.code == 404: return None                      # nothing released yet
        raise
    note = read_note(data, app, demo["key"])
    return note if order(note["version"]) > order(demo["version"]) else None

def download(note, path):
    sha, got = hashlib.sha256(), 0
    with urllib.request.urlopen(note["url"], timeout=60) as r, open(path, "wb") as f:
        while chunk := r.read(1 << 20):
            got += len(chunk)
            if got > int(note["size"]): break
            sha.update(chunk); f.write(chunk)
    if got != int(note["size"]) or sha.hexdigest() != note["sha256"].lower(): sys.exit("The download doesn't match its signed note.")

def install_allura(path):
    """Her phone app is the folder with allura_loader.js in it. Everything goes to allura/phone. preview/ (the made-up
    chats) comes along when the release has it; otherwise the one already here stays."""
    out = os.path.join(ROOT, "allura", "phone")
    with zipfile.ZipFile(path) as z:
        names = {n.replace("\\", "/"): n for n in z.namelist()}
        home = [n[:-len("allura_loader.js")] for n in names if n.endswith("/allura_loader.js") and n[:-len("allura_loader.js")] + "index.html" in names]
        if len(home) != 1: sys.exit("Allura's phone app isn't in the release.")
        for name, inside in names.items():
            rel = name[len(home[0]):]
            if not name.startswith(home[0]) or rel in ("sw.js", "run.html") or not rel.endswith(WEB): continue
            if not re.fullmatch(r"(?:[\w-][\w.-]*/)*[\w-][\w.-]*", rel): sys.exit("A file in a strange place: " + name)
            data = z.read(inside)
            if rel == "index.html" and b"preview/demo.js" not in data:
                text = data.decode("utf-8"); at = text.find("<script")
                if at < 0: sys.exit("Where does the demo line go in Allura's index.html?")
                data = (text[:at] + ALLURA_DEMO + text[at:]).encode("utf-8")
            os.makedirs(os.path.dirname(os.path.join(out, rel)), exist_ok=True)
            with open(os.path.join(out, rel), "wb") as f: f.write(data)

def main(what, app):
    with open(DEMOS, encoding="utf-8") as f: demos = json.load(f)
    note = newer(app, demos[app])
    if what == "check": print(note["version"] if note else ""); return
    if not note: print(app, "is up to date"); return
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "release.zip"); patiently(lambda: download(note, path))
        if app == "astra": subprocess.run([sys.executable, os.path.join(HERE, "astra-app.py"), path], check=True)
        else: install_allura(path)
    demos[app]["version"] = note["version"]
    with open(DEMOS, "w", encoding="utf-8") as f: f.write(json.dumps(demos, indent=2) + "\n")
    print("installed", app, note["version"])

if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("check", "install") or sys.argv[2] not in ("astra", "allura"): sys.exit(__doc__)
    main(*sys.argv[1:])
