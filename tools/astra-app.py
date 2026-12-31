"""Puts Astra's REAL phone and TV pages on the website, from a release (Astra-X.Y.Z-windows.zip) or a look package.
   python tools/astra-app.py path/to/the.zip
New releases go in by themselves (tools/update-demos.py runs this), so this is only needed by hand for a look package.
Copies phone-and-tv/ (ui/phone/ in a release) into astra/app/ and sample-covers/ into astra/preview/covers/, and the computer app's scenes.js into astra/computer/. The only change to the two pages
is one added line that loads the demo (astra/preview/), which stands in for the computer. Don't edit astra/app by hand:
run this again with the newer package. Then run tools/astra-screens.js to retake the pictures."""
import os, sys, zipfile
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
ADD = '<script src="../preview/sample.js"></script><script src="../preview/demo.js"></script>\n'
PAGES = ("index.html", "tv.html")

def main(path):
    app, covers = os.path.join(ROOT, "astra", "app"), os.path.join(ROOT, "astra", "preview", "covers")
    os.makedirs(app, exist_ok=True); os.makedirs(covers, exist_ok=True); done = []
    with zipfile.ZipFile(path) as z:
        for n in z.namelist():
            folder, _, name = n.replace("\\", "/").rpartition("/"); top = folder.endswith("_internal/ui"); folder = "phone-and-tv" if folder.endswith("_internal/ui/phone") else "computer-app" if top else folder.rsplit("/", 1)[-1]
            if folder == "phone-and-tv" and name and name != "sw.js":
                data = z.read(n)
                if name in PAGES:
                    text = data.decode("utf-8"); assert text.count("<title>") == 1, name + ": where does the demo line go?"
                    data = text.replace("<title>", ADD + "<title>").encode("utf-8")
                open(os.path.join(app, os.path.basename(name)), "wb").write(data); done.append(name)
            elif folder == "computer-app" and name == "scenes.js":      # the moving backgrounds, made into a plain script
                text = z.read(n).decode("utf-8").replace(".pragma library", "", 1)
                text = "/* Copied from Astra's own scenes.js by tools/astra-app.py. Don't edit it here. */\nvar Scenes = (function () {\n" + text + \
                       "\nreturn { NAMES: NAMES, paint: paint, frame: frame, weatherFx: weatherFx };\n})();\n"
                os.makedirs(os.path.join(ROOT, "astra", "computer"), exist_ok=True)
                open(os.path.join(ROOT, "astra", "computer", "scenes.js"), "w", encoding="utf-8").write(text); done.append(name)
            elif folder == "sample-covers" and name.endswith(".jpg"):
                open(os.path.join(covers, os.path.basename(name)), "wb").write(z.read(n)); done.append(name)
    missing = [p for p in PAGES if p not in done]
    if missing: sys.exit("Not in the package: " + ", ".join(missing))
    print("updated", len(done), "files")

if __name__ == "__main__":
    main(sys.argv[1])
