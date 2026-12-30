"""Makes the Astra pictures the website uses, from Astra's look package (astra-look-X.Y.Z.zip).
Run it again when a newer package comes:   python tools/astra-screens.py path/to/astra-look.zip
Writes assets/img/astra/real/*.jpg. The package's songs, artists and covers are all made up.

Set HIDE_REPORT = True to paint the sidebar's "Report" button (new in Astra 1.2.5) out of the computer
screenshots. Astra 1.2.5 is out (30 Dec 2026), so it stays. The phone's "More" screen also shows it.
"""
import io, os, sys, zipfile
from PIL import Image

HIDE_REPORT = False
OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "img", "astra", "real")
SHOTS = {  # package screenshot -> site file (and longest side in pixels)
    "desktop-01-home": 1440, "desktop-02-songs": 1440, "desktop-03-albums": 1440, "desktop-04-artists": 1440,
    "desktop-05-playlists": 1440, "desktop-07-settings": 1440, "desktop-08-home-playing": 1440,
    "desktop-09-now-playing": 1440, "desktop-10-radio": 1440,
    "phone-01-library": 844 * 2, "phone-02-albums": 844 * 2, "phone-04-playlists": 844 * 2, "phone-05-playlist": 844 * 2,
    "phone-06-album": 844 * 2, "phone-07-smart": 844 * 2, "phone-09-radio": 844 * 2, "phone-11-more": 844 * 2,
    "tv-01-home": 1600, "tv-05-album": 1600, "tv-06-radio": 1600, "tv-08-now-playing": 1600,
}
WITH_SIDEBAR = {"desktop-01-home", "desktop-02-songs", "desktop-03-albums", "desktop-04-artists", "desktop-05-playlists",
                "desktop-06-devices", "desktop-07-settings", "desktop-08-home-playing"}

def main(zip_path):
    os.makedirs(OUT, exist_ok=True)
    z = zipfile.ZipFile(zip_path)
    names = {n.replace("\\", "/").rsplit("/", 1)[-1]: n for n in z.namelist()}
    for shot, size in SHOTS.items():
        im = Image.open(io.BytesIO(z.read(names[shot + ".png"]))).convert("RGB")
        if HIDE_REPORT and shot in WITH_SIDEBAR and im.size == (1440, 900):
            # cover the Report button with plain sidebar from just above the Activity box
            patch = im.crop((26, 600, 220, 640)).resize((194, 40))
            im.paste(patch, (26, 715))
        im.thumbnail((size, size))
        im.save(os.path.join(OUT, shot + ".jpg"), quality=86)
        print("made", shot)

if __name__ == "__main__":
    main(sys.argv[1])
