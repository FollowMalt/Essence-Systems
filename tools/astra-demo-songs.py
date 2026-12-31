"""Makes the music in the website's Astra demo, one file for every song in _data/astra_library.json.
Albums with "sources" are real, openly licensed songs: they are downloaded and made smaller (each album says its license
and credit, and the Try it page shows them). Every other song is an original instrumental synthesized here from numbers.
   python tools/astra-demo-songs.py          (needs numpy and ffmpeg; about a minute)
Writes astra/preview/songs/song-N.mp3, song-N.bin (the 10 EQ-bar levels, 15 a second, the format Astra's
own computer app sends: version, bands, fps, then the levels) and _data/astra_lengths.json (seconds)."""
import json, os, subprocess, zlib
from concurrent.futures import ProcessPoolExecutor
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "astra", "preview", "songs")
SR = 24000
# per album: tempo, root note, minor?, drums, lead brightness, swing of the arpeggio
STYLE = [dict(bpm=96, root=45, minor=1, drums=1.0, bright=5, arp=4), dict(bpm=112, root=48, minor=0, drums=1.0, bright=7, arp=4),
         dict(bpm=68, root=43, minor=0, drums=0.0, bright=3, arp=2), dict(bpm=88, root=47, minor=1, drums=.7, bright=4, arp=4),
         dict(bpm=92, root=50, minor=0, drums=.6, bright=4, arp=2), dict(bpm=120, root=40, minor=1, drums=1.0, bright=6, arp=2),
         dict(bpm=104, root=52, minor=1, drums=.8, bright=6, arp=4), dict(bpm=78, root=48, minor=0, drums=.25, bright=3, arp=2)]
PROGS = [[0, 5, 3, 4], [0, 3, 5, 4], [5, 3, 0, 4], [0, 4, 5, 3], [0, 2, 3, 4], [3, 0, 4, 5]]
HZ = [40, 80, 160, 320, 640, 1250, 2500, 4500, 7000, 9500]

def note(deg, st):                                # scale degree -> Hz
    scale = [0, 2, 3, 5, 7, 8, 10] if st["minor"] else [0, 2, 4, 5, 7, 9, 11]
    return 440 * 2 ** ((st["root"] + 12 * (deg // 7) + scale[deg % 7] - 69) / 12)

def tone(f, dur, harm, attack, decay, detune=0.0):
    t = np.arange(int(dur * SR)) / SR
    x = np.zeros_like(t)
    for h in range(1, harm + 1):
        if f * h > SR * .42: break
        for d in ((-detune, detune) if detune else (0,)):
            x += np.sin(2 * np.pi * f * h * (1 + d) * t + h) / h ** 1.35
    env = np.minimum(1, t / attack) * np.exp(-t / decay) * np.minimum(1, (dur - t) / .03)
    return x * env

def add(buf, at, x, g):
    i = int(at * SR)
    if i < len(buf): n = min(len(x), len(buf) - i); buf[i:i + n] += x[:n] * g

def levels(x):                                    # the EQ bars: 10 bands, 15 times a second
    fps = 15; win = 2048; frames = int(len(x) / SR * fps); f = np.fft.rfftfreq(win, 1 / SR); w = np.hanning(win)
    pad = np.pad(x, (win // 2, win)); lv = np.zeros((frames, 10))
    for i in range(frames):
        s = int(i * SR / fps); m = np.abs(np.fft.rfft(pad[s:s + win] * w))
        for j, h in enumerate(HZ): lv[i, j] = m[(f >= h * .7) & (f < h * 1.42)].max(initial=0)
    db = 20 * np.log10(lv + 1e-3); top = np.percentile(db, 98, axis=0)          # each bar uses its own range
    return bytes([1, 10, fps]) + np.clip((db - top + 30) / 30 * 225, 0, 255).astype(np.uint8).tobytes()

def real(n, title, url):                          # an openly licensed song: same music, smaller file, no tags
    base = os.path.join(OUT, f"song-{n}"); tmp = base + ".download"
    subprocess.run(["curl", "-sSfL", "-m", "110", "-o", tmp, url], check=True)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", tmp, "-map", "0:a", "-map_metadata", "-1", "-ar", "32000", "-b:a", "64k", base + ".mp3"], check=True)
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", tmp, "-map", "0:a", "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"], capture_output=True, check=True).stdout
    os.remove(tmp); x = np.frombuffer(raw, "<i2") / 32768
    with open(base + ".bin", "wb") as fh: fh.write(levels(x))
    return n, round(len(x) / SR, 2)

def make(job):
    n, album, title, url = job
    if url: return real(n, title, url)
    st, r = STYLE[album % len(STYLE)], np.random.default_rng(zlib.crc32(title.encode()))
    beat = 60 / (st["bpm"] * r.uniform(.96, 1.04)); bar = beat * 4
    prog = PROGS[r.integers(len(PROGS))]; bars = int(round(r.uniform(80, 108) / bar / 4)) * 4
    total = bars * bar + 2.5; dry = np.zeros(int(total * SR)); wet = np.zeros_like(dry)
    motif = [(int(d), float(p)) for d, p in zip(r.choice([0, 1, 2, 4, 4, 5, 7], 8), np.sort(r.choice(np.arange(16), 8, replace=False)) / 4)]
    order = r.permutation(4)
    kick_t = np.arange(int(.28 * SR)) / SR
    kick = np.sin(2 * np.pi * (48 * kick_t + 5.5 * (1 - np.exp(-kick_t * 28)))) * np.exp(-kick_t * 13)
    nz = r.standard_normal(int(.2 * SR)); nt = np.arange(len(nz)) / SR
    snare = (nz * .55 + np.sin(2 * np.pi * 185 * nt) * .5) * np.exp(-nt * 24)
    hat = np.diff(nz, prepend=0)[: int(.05 * SR)] * np.exp(-nt[: int(.05 * SR)] * 80)
    for b in range(bars):
        t0, c = b * bar, prog[b % 4]
        part = b / bars; full = .14 < part < .9 and not .55 < part < .63      # intro, a quiet middle, an outro
        lead = .25 <= part < .55 or .63 <= part < .88
        for k in (0, 2, 4, 6 if r.random() < .3 else 7):
            add(wet, t0, tone(note(c + k + 7, st), bar * 1.05, st["bright"], .25, 4, .003), .055)
        for s in range(4 * st["arp"] // 2):
            deg = c + [0, 2, 4, 7][order[s % 4]] + 14
            add(wet, t0 + s * beat * 2 / st["arp"], tone(note(deg, st), .5, st["bright"], .004, .16), .075 if full else .045)
        if part > .08:
            for s in ((0, 1.5, 2, 3.5) if st["drums"] > .5 else (0, 2)):
                add(dry, t0 + s * beat, tone(note(c - 7, st), beat * 1.1, 4, .008, .5), .2)
        if lead:
            for d, p in motif[(b % 2) * 4:(b % 2) * 4 + 4]:
                add(wet, t0 + p % 4 * beat, tone(note(c + d + 14, st), beat * 1.4, st["bright"] + 2, .02, .5, .0015), .11)
        if full and st["drums"]:
            g = st["drums"]
            for s in (0, 2, 2.5) if b % 2 else (0, 2): add(dry, t0 + s * beat, kick, .5 * g)
            for s in (1, 3): add(dry, t0 + s * beat, snare, .16 * g)
            for s in range(8): add(dry, t0 + s * beat / 2, hat, (.07 if s % 2 else .11) * g)
    echo = wet.copy()                                                          # a soft echo and room
    for d, g in ((beat * .75, .34), (beat * 1.5, .16), (.031, .3), (.047, .24), (.071, .2)):
        k = int(d * SR); echo[k:] += wet[:-k] * g
    x = np.tanh((dry + echo) * 1.25); x *= .82 / np.abs(x).max()
    x[-int(2.2 * SR):] *= np.linspace(1, 0, int(2.2 * SR)) ** 2
    os.makedirs(OUT, exist_ok=True); base = os.path.join(OUT, f"song-{n}")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-", "-b:a", "40k", base + ".mp3"],
                   input=(x * 32767).astype("<i2").tobytes(), check=True)
    with open(base + ".bin", "wb") as fh: fh.write(levels(x))
    return n, round(len(x) / SR, 2)

if __name__ == "__main__":
    lib = json.load(open(os.path.join(ROOT, "_data", "astra_library.json"), encoding="utf-8"))
    jobs = []; n = 0
    for a, al in enumerate(lib["albums"]):
        for i, t in enumerate(al["songs"]): n += 1; jobs.append((n, a, t, al["sources"][i] if "sources" in al else ""))
    with ProcessPoolExecutor() as ex: lens = dict(ex.map(make, jobs))
    json.dump([lens[i + 1] for i in range(n)], open(os.path.join(ROOT, "_data", "astra_lengths.json"), "w"))
    print(n, "songs,", round(sum(lens.values()) / 60), "minutes")
