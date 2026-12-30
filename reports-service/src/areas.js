// Areas each app's reports are sorted into. Each area has keywords; a report
// piece goes to the area whose keywords it mentions most.
// To add an area or a word, edit this file and redeploy.

export const AREAS = {
  astra: [
    ["Playback", ["play", "pause", "skip", "shuffle", "repeat", "queue", "scrub", "seek", "volume", "audio", "sound", "gapless", "next", "previous", "prev", "track", "song", "stop", "mute"]],
    ["Lyrics", ["lyric", "karaoke", "sync", "sooner", "later", "word", "line"]],
    ["EQ", ["eq", "equalizer", "equaliser", "bass", "treble", "preset", "boost"]],
    ["Library", ["library", "album", "artist", "import", "scan", "folder", "metadata", "tag", "genre", "duplicate", "cd", "rip", "file", "mp3", "flac", "search"]],
    ["Playlists", ["playlist", "cover", "collage", "mix"]],
    ["Phone & devices", ["phone", "iphone", "android", "ios", "tv", "device", "stream", "streaming", "cast", "connect", "wifi", "pair", "remote", "computer", "buffer", "hls"]],
    ["Radio", ["radio", "station"]],
    ["Rewind", ["rewind", "stat", "history", "recap"]],
    ["Look & themes", ["theme", "colour", "color", "ui", "layout", "font", "dark", "light", "design", "animation", "icon", "button", "menu", "screen", "window", "walkman", "look", "ugly"]],
    ["Install & updates", ["install", "installer", "update", "launcher", "download", "setup", "uninstall", "version"]],
    ["Speed & crashes", ["slow", "lag", "laggy", "freeze", "frozen", "stutter", "memory", "cpu", "crash", "hang", "loading", "load", "fast", "performance"]],
  ],
  allura: [
    ["Chat & answers", ["answer", "reply", "respond", "response", "chat", "message", "wrong", "hallucinate", "made", "repeat", "conversation", "prompt", "question", "understand", "dumb", "smart"]],
    ["Voice", ["voice", "mic", "microphone", "speak", "speech", "tts", "listen", "hear", "talk", "audio", "wake"]],
    ["Memory", ["memory", "remember", "forget", "forgot", "recall", "context"]],
    ["Model & speed", ["model", "slow", "lag", "gpu", "cpu", "ram", "vram", "token", "speed", "fast", "load", "loading", "freeze", "crash", "hang", "ace", "smollm"]],
    ["Look & layout", ["theme", "colour", "color", "ui", "layout", "font", "dark", "design", "animation", "icon", "button", "menu", "screen", "window", "look"]],
    ["Link & phone", ["link", "phone", "browser", "web", "connect", "pair", "qr", "wifi", "remote"]],
    ["Settings", ["setting", "option", "toggle", "preference", "config"]],
    ["Install & updates", ["install", "installer", "update", "launcher", "download", "setup", "uninstall", "version", "beta"]],
  ],
  launcher: [
    ["Installing the launcher", ["install", "installer", "setup", "smartscreen", "protected", "uninstall", "antivirus", "defender", "admin"]],
    ["Updating apps", ["update", "download", "progress", "stuck", "version", "rollback", "catalog", "beta", "stable", "downgrade", "older", "mode", "semi", "manual", "full"]],
    ["Opening apps", ["open", "launch", "start", "close", "reopen", "play", "astra", "allura", "running"]],
    ["Launcher self-update", ["self", "relaunch", "restart", "new launcher"]],
    ["Tray & startup", ["tray", "startup", "windows start", "boot", "background", "minimize", "minimise", "notification", "icon"]],
    ["Look & layout", ["flicker", "flickering", "spazz", "glitch", "theme", "colour", "color", "ui", "layout", "font", "design", "animation", "button", "screen", "window", "look", "card"]],
    ["Settings", ["setting", "option", "toggle", "preference", "folder", "location", "path"]],
    ["Speed & crashes", ["slow", "lag", "freeze", "frozen", "hang", "crash", "cpu", "memory", "loading", "load", "error", "fail", "failed"]],
  ],
};

// How each app is named on the page and in messages.
export const APP_NAMES = { astra: "Astra", allura: "Allura", launcher: "Essence Launcher" };

export const OTHER = "Other";
export const APPS = Object.keys(AREAS);
