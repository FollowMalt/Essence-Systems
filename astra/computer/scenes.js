/* Copied from Astra's own scenes.js by tools/astra-app.py. Don't edit it here. */
var Scenes = (function () {

// ui/scenes.js -- 1.2 themes: the backgrounds, drawn the same way on the computer (QML Canvas)
// and the phone (the same code, copied into ui/phone/index.html -- keep them the same).
//
// Two layers per theme:
//   paint(...)  the still picture: drawn ONCE (again only when the size, the song's colours or
//               the weather change)
//   frame(...)  what moves on top of it -- twinkling stars, shooting stars, the koi and their
//               ripples, rain running down the glass... -- drawn on a smaller see-through layer
//               about 25 times a second (fewer on Balanced, never on Still / Battery saver)
//
//   cosmos   deep space: nebula clouds and stardust; stars twinkle, now and then a shooting star
//   classic  calm: a soft wash of the song's colour, with slow floating lights
//   retro    Miami, 1985: dusk over the ocean, a striped sunset, palms swaying, an Art Deco hotel
//            in pink and teal neon (a night scene)
//   future   a cyberpunk city at night: towers in the rain, neon signs that buzz and flicker,
//            flying cars, searchlights, a hologram billboard (a night scene)
//   koi      looking down into a pond: koi cruising, gliding, darting and coming up to kiss the
//            surface; light dancing on the bottom, lily pads, leaves and petals drifting or
//            falling in, raindrops, and now and then a bird flying over (the koi bolt)
//   window   the real sky where you are, like a weather app: real-looking clouds, rain, snow,
//            lightning, fog, sunrise and sunset, the moon and stars -- and weatherFx() lets the
//            weather land on Astra's own cards (snow piling up, rain dripping, leaves blowing)

var NAMES = ["cosmos", "classic", "retro", "future", "koi", "window"];
var GLASS = { x: 0.14, y: 0.08, w: 0.72, h: 0.62 };      // where the window's glass is (fractions)

function rgb(c) {
    if (typeof c === "string") {
        var m = c.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i);
        if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
        m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/);
        if (m) return [+m[1], +m[2], +m[3]];
        return [150, 120, 255];
    }
    return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];   // a QML color
}
function rgba(c, a) { var v = rgb(c); return "rgba(" + v[0] + "," + v[1] + "," + v[2] + "," + Math.max(0, Math.min(1, a)).toFixed(3) + ")"; }
function mix(c, d, t, a) {
    var x = rgb(c), y = rgb(d);
    return "rgba(" + Math.round(x[0] + (y[0] - x[0]) * t) + "," + Math.round(x[1] + (y[1] - x[1]) * t) + ","
        + Math.round(x[2] + (y[2] - x[2]) * t) + "," + (a === undefined ? 1 : a) + ")";
}
function pal(p) {
    p = p || {};
    return { accent: p.accent || "#b58cff", glow: p.glow || p.accent || "#9b5cff", tint: p.tint || "#2a1454", deep: p.deep || "#0a0618" };
}
function seeded(n) { return function () { n = (n * 16807) % 2147483647; return n / 2147483647; }; }
// wipe the canvas for the next frame. reset() where there is one (QML), and ALWAYS a plain full
// clear as well: iPhone Safari's reset() doesn't reliably wipe it, which left every frame behind
// as a trail (hurricane leaves in a row, snowflakes and rain streaking)
function clear(ctx, w, h) {
    if (ctx.reset) ctx.reset();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    var c = ctx.canvas;
    ctx.clearRect(0, 0, Math.max(w, c && c.width || 0), Math.max(h, c && c.height || 0));
}
function glowDot(ctx, x, y, r, colour, a) {
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(colour, a));
    g.addColorStop(1, rgba(colour, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
function oval(ctx, x, y, rx, ry, rot) {
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.scale(1, ry / rx);
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.restore();
}

// =============================================================================================
// the still pictures
// =============================================================================================
function paint(scene, ctx, w, h, p, light, weather) {
    clear(ctx, w, h);
    if (w <= 0 || h <= 0) return;
    p = pal(p);
    if (scene === "classic") return classic(ctx, w, h, p, light);
    if (scene === "retro") return retro(ctx, w, h, p, light);
    if (scene === "future") return future(ctx, w, h, p, light);
    if (scene === "koi") return koiPond(ctx, w, h, p, light);
    if (scene === "window") return windowView(ctx, w, h, p, light, weather || {});
    return cosmos(ctx, w, h, p, light);
}

// real star colours: blue-white, white, yellow-white, orange, the odd red
var STAR_TONES = ["205,220,255", "230,236,255", "255,255,255", "255,246,226", "255,226,190", "255,200,170"];
function cosmos(ctx, w, h, p, light) {
    // near-black space, with the faintest wash of the song's colour at the edges
    ctx.fillStyle = "#020207";
    ctx.fillRect(0, 0, w, h);
    var M = Math.max(w, h), S = Math.min(w, h);
    glowDot(ctx, w * 0.15, h * 0.1, M * 0.7, p.tint, 0.10);
    glowDot(ctx, w * 0.9, h * 0.95, M * 0.6, p.glow, 0.06);
    // the Milky Way: a band of light across the sky -- mostly starlight, with a hint of the
    // song's colour -- made of many small soft patches (so it's mottled, not a smooth stripe),
    // thick with faint stars, a brighter core, and ragged dark dust lanes down the middle
    var ang = -0.42, cx = w * 0.5, cy = h * 0.5, len = M * 1.6, cosA = Math.cos(ang), sinA = Math.sin(ang);
    var rnd = seeded(2027);
    function along(u, v) { return [cx + u * cosA - v * sinA, cy + u * sinA + v * cosA]; }
    function patch(x, y, r, col, a, stretch, rot) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.scale(stretch, 1);
        var g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, col.replace(/,[^,]*\)$/, "," + a.toFixed(3) + ")"));
        g.addColorStop(1, col.replace(/,[^,]*\)$/, ",0)"));
        ctx.fillStyle = g;
        ctx.fillRect(-r, -r, r * 2, r * 2);
        ctx.restore();
    }
    var light1 = mix(p.accent, "#e9e2d6", 0.72), light2 = mix(p.glow, "#cdd6ee", 0.7);
    for (var i = 0; i < 110; ++i) {
        var u = (rnd() - 0.5) * len, v = (rnd() + rnd() + rnd() - 1.5) * S * 0.11;
        var pt = along(u, v);
        patch(pt[0], pt[1], S * (0.04 + rnd() * 0.11), rnd() < 0.6 ? light1 : light2, 0.035 + rnd() * 0.05, 1.6 + rnd(), ang + (rnd() - 0.5) * 0.4);
    }
    for (var kn = 0; kn < 70; ++kn) {                 // brighter knots: the band's star clouds
        var ku = (rnd() - 0.5) * len * 0.9, kv = (rnd() + rnd() - 1) * S * 0.07;
        var kp = along(ku, kv);
        patch(kp[0], kp[1], S * (0.012 + rnd() * 0.035), rnd() < 0.5 ? light1 : "rgba(236,232,224,1)", 0.04 + rnd() * 0.06, 1.2 + rnd() * 1.2, ang + (rnd() - 0.5) * 0.8);
    }
    var core = along(len * 0.12, 0);                  // the bright core
    patch(core[0], core[1], S * 0.32, mix(p.accent, "#ffe6c4", 0.75), 0.11, 1.8, ang);
    patch(core[0], core[1], S * 0.12, "rgba(255,240,215,1)", 0.08, 1.5, ang);
    var nb = Math.round(w * h / 70);                  // the band's own stars: dense in the middle
    for (var k = 0; k < nb; ++k) {
        var bv = (rnd() + rnd() + rnd() + rnd() - 2) * S * 0.08, bu = (rnd() - 0.5) * len;
        var bp = along(bu, bv);
        if (bp[0] < 0 || bp[1] < 0 || bp[0] > w || bp[1] > h) continue;
        var near = 1 - Math.min(1, Math.abs(bv) / (S * 0.16));
        ctx.fillStyle = "rgba(" + STAR_TONES[(rnd() * STAR_TONES.length) | 0] + "," + ((0.08 + rnd() * 0.35) * (0.35 + near)).toFixed(3) + ")";
        var sz = rnd() < 0.92 ? 0.8 : 1.3;
        ctx.fillRect(bp[0], bp[1], sz, sz);
    }
    // the dust lanes: two thin, wandering dark rivers of many small wisps (they split and rejoin)
    for (var lane = 0; lane < 2; ++lane) {
        var off = lane === 0 ? -0.006 : 0.022, wav = lane === 0 ? 0.31 : 0.23;
        for (var d = 0; d < 120; ++d) {
            var du = (rnd() - 0.5) * len * (lane === 0 ? 0.95 : 0.6) + (lane === 0 ? 0 : len * 0.1);
            var dv = S * off + Math.sin(du / (S * wav) + lane * 2) * S * 0.018 + (rnd() - 0.5) * S * 0.014;
            var dp = along(du, dv);
            patch(dp[0], dp[1], S * (0.006 + rnd() * 0.022), "rgba(2,2,7,1)", 0.16 + rnd() * 0.22, 2.5 + rnd() * 3, ang + (rnd() - 0.5) * 0.35);
        }
    }
    dust(ctx, w, h, 1);
}
// field stars: mostly tiny, a few brighter with a soft halo (no cartoon sparkles)
function dust(ctx, w, h, k) {
    var rnd = seeded(1337), n = Math.round(w * h / 11000), s = Math.max(1, Math.min(w, h) / 1000);
    for (var i = 0; i < n; ++i) {
        var x = rnd() * w, y = rnd() * h, q = rnd(), tone = STAR_TONES[(rnd() * STAR_TONES.length) | 0];
        var r = (q > 0.992 ? 1.7 : q > 0.95 ? 1.1 : 0.65) * s, a = (q > 0.95 ? 0.7 : 0.25 + rnd() * 0.45) * k;
        if (q > 0.992) glowDot(ctx, x, y, r * 7, "rgb(" + tone + ")", 0.12 * k);
        ctx.fillStyle = "rgba(" + tone + "," + a.toFixed(2) + ")";
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }
}

function classic(ctx, w, h, p, light) {
    var g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, light ? mix(p.accent, "#ffffff", 0.82) : mix(p.tint, "#000000", 0.3));
    g.addColorStop(0.6, light ? "#f6f6fa" : mix(p.tint, "#05060b", 0.75));
    g.addColorStop(1, light ? "#eef0f6" : "#05060b");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    var r = ctx.createRadialGradient(w * 0.82, h * 0.08, 0, w * 0.82, h * 0.08, Math.max(w, h) * 0.75);
    r.addColorStop(0, rgba(p.accent, light ? 0.20 : 0.24));
    r.addColorStop(1, rgba(p.accent, 0));
    ctx.fillStyle = r;
    ctx.fillRect(0, 0, w, h);
    // a fine paper grain, so it isn't a flat screen colour
    var rnd = seeded(91);
    for (var i = 0; i < w * h / 900; ++i) {
        ctx.fillStyle = light ? "rgba(0,0,0,0.025)" : "rgba(255,255,255,0.018)";
        ctx.fillRect(rnd() * w, rnd() * h, 1, 1);
    }
}

function koiPond(ctx, w, h, p, light) {
    // looking down into a real pond: deep green water, gravel and stones on the bottom seen
    // through it, a little murk, darker toward the banks, and the sky faintly on the surface
    var S = Math.min(w, h), M = Math.max(w, h);
    var g = ctx.createRadialGradient(w * 0.45, h * 0.42, 0, w * 0.5, h * 0.5, M * 0.75);
    g.addColorStop(0, light ? "#6aa595" : "#1f4b40");
    g.addColorStop(0.55, light ? "#4a887a" : "#12352e");
    g.addColorStop(1, light ? "#2c6157" : "#051411");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    var rnd = seeded(77);
    var tones = ["104,94,64", "78,82,58", "122,108,80", "58,66,48", "140,128,98", "92,76,58"];
    var n = Math.round(w * h / 1700);
    for (var i = 0; i < n; ++i) {                    // gravel: lots of small soft stones
        var gr = S * (0.004 + Math.pow(rnd(), 2) * 0.026);
        glowDot(ctx, rnd() * w, rnd() * h, gr, "rgb(" + tones[(rnd() * tones.length) | 0] + ")", (light ? 0.2 : 0.13) * (0.4 + rnd()));
    }
    for (var s = 0; s < 16; ++s) {                   // bigger stones: shadow, body, a soft top light
        var sx = rnd() * w, sy = rnd() * h, sr = S * (0.025 + rnd() * 0.05), tone = tones[(rnd() * tones.length) | 0];
        glowDot(ctx, sx + sr * 0.3, sy + sr * 0.35, sr * 1.2, "rgb(0,0,0)", light ? 0.1 : 0.2);
        glowDot(ctx, sx, sy, sr, "rgb(" + tone + ")", light ? 0.3 : 0.2);
        glowDot(ctx, sx - sr * 0.3, sy - sr * 0.3, sr * 0.55, "rgb(210,215,190)", light ? 0.1 : 0.05);
    }
    for (var l = 0; l < 7; ++l) {                    // a few sunken leaves, long gone brown
        ctx.save();
        ctx.translate(rnd() * w, rnd() * h);
        ctx.rotate(rnd() * 6.28);
        ctx.fillStyle = "rgba(76,56,32," + (light ? 0.22 : 0.16).toFixed(2) + ")";
        leafShape(ctx, S * (0.04 + rnd() * 0.03), S * 0.014);
        ctx.fill();
        ctx.restore();
    }
    for (var m = 0; m < 9; ++m)                      // murk: the water's never perfectly clear
        glowDot(ctx, rnd() * w, rnd() * h, M * (0.14 + rnd() * 0.22), light ? (m % 2 ? "rgb(40,96,80)" : "rgb(120,170,150)") : (m % 2 ? "rgb(22,64,48)" : "rgb(6,22,20)"), light ? 0.12 : 0.28);
    var v = ctx.createRadialGradient(w * 0.5, h * 0.48, S * 0.3, w * 0.5, h * 0.5, M * 0.72);
    v.addColorStop(0, "rgba(0,0,0,0)");              // deeper and shaded by the banks at the edges
    v.addColorStop(1, light ? "rgba(10,40,34,0.35)" : "rgba(0,4,3,0.6)");
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
    var sk = ctx.createLinearGradient(0, 0, w * 0.75, h * 0.85);   // the sky on the water
    sk.addColorStop(0, mix(p.accent, "#dcebf2", 0.6, light ? 0.16 : 0.11));
    sk.addColorStop(0.45, rgba(p.accent, 0.03));
    sk.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = sk;
    ctx.fillRect(0, 0, w, h);
}
function leafShape(ctx, len, wid) {
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.quadraticCurveTo(-len * 0.05, -wid * 1.4, len / 2, 0);
    ctx.quadraticCurveTo(-len * 0.05, wid * 1.4, -len / 2, 0);
}
function petalShape(ctx, len, wid) {                 // a cherry-blossom petal: notched at the tip
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.3, -wid, len * 0.85, -wid * 0.95, len, -wid * 0.25);
    ctx.lineTo(len * 0.88, 0);
    ctx.lineTo(len, wid * 0.25);
    ctx.bezierCurveTo(len * 0.85, wid * 0.95, len * 0.3, wid, 0, 0);
}

// the window: the real sky where you are, like a good weather app -- the light of the time of
// day, real-looking clouds lit from the sun's (or the moon's) side, overcast decks when it's
// raining, haze in fog; the rain, snow, lightning, stars move in frame(), and weatherFx() lets
// the weather land on Astra's own cards
//   weather: { kind: clear|clouds|rain|snow|storm|fog, phase: dawn|day|dusk|night, wind: km/h }
function skyOf(weather) {
    var kind = weather.kind || "clear", ph = weather.phase || (weather.day === false ? "night" : "day");
    var grey = kind === "rain" || kind === "storm", pale = kind === "snow" || kind === "fog";
    if (ph === "night") return grey ? ["#06080e", "#10151f", "#1b222e"] : ["#020612", "#0a1630", "#1a2c4e"];
    if (ph === "dawn") return grey ? ["#2a3042", "#5f5e70", "#9a8c8e"] : ["#1e2c5c", "#8a6a9a", "#f2a27e"];
    if (ph === "dusk") return grey ? ["#22263a", "#584f62", "#8c7276"] : ["#141a44", "#7c4c86", "#f08a62"];
    if (kind === "storm") return ["#1c222c", "#2f3642", "#4a525e"];
    if (grey) return ["#47525f", "#66717e", "#8e98a3"];
    if (pale) return ["#8c98a6", "#b4bec9", "#d9dfe6"];
    if (kind === "clouds") return ["#3f6ea8", "#7ea3cc", "#bcd0e4"];
    return ["#1f5fbf", "#4f8fdc", "#a9d0f2"];
}
function cloudTones(kind, ph) {                      // [lit side, body, shaded underside]
    if (ph === "night") return kind === "storm" || kind === "rain" ? ["#2a3140", "#1a202b", "#0b0e14"] : ["#5d6a86", "#2e3850", "#121828"];
    if (ph === "dawn" || ph === "dusk") {
        if (kind === "rain" || kind === "storm") return ["#8a7f8c", "#5d5868", "#33303e"];
        return ph === "dawn" ? ["#ffd9c0", "#c99aa6", "#5e4f74"] : ["#ffc29a", "#b8788e", "#4a3a62"];
    }
    if (kind === "storm") return ["#6a7380", "#454d59", "#1f242c"];
    if (kind === "rain") return ["#a3adb9", "#7d8895", "#4c5561"];
    if (kind === "snow") return ["#f4f6fa", "#d1d8e2", "#9da9b8"];
    return ["#ffffff", "#e6ebf2", "#9fadc0"];
}
function cloudPuff(ctx, x, y, r, col, a) {           // a soft puff with a fairly firm edge
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(col, a));
    g.addColorStop(0.45, rgba(col, a * 0.72));
    g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
// a cloud: a soft body, then many puffs heaped on a flatter base, shaded underneath, lit from
// the light's side
function cloud(ctx, cx, cy, cw, ch, tones, a, seed, lightX) {
    var rnd = seeded(seed), n = Math.round(30 + cw / Math.max(8, ch) * 10), puffs = [];
    ctx.save();
    ctx.translate(cx, cy - ch * 0.25);
    ctx.scale(1, ch * 0.9 / cw);
    cloudPuff(ctx, 0, 0, cw * 0.55, tones[1], a * 0.5);
    ctx.restore();
    for (var i = 0; i < n; ++i) {
        var u = rnd() * 2 - 1, top = 1 - u * u;
        var r = ch * (0.14 + rnd() * 0.24) * (0.5 + 0.5 * top);
        puffs.push([cx + u * cw * 0.5, cy - ch * (0.1 + rnd() * 0.62) * Math.sqrt(top) + r * 0.3, r]);
    }
    var sx = lightX > cx ? 1 : -1;
    for (var p1 = 0; p1 < n; ++p1) cloudPuff(ctx, puffs[p1][0], puffs[p1][1] + puffs[p1][2] * 0.4, puffs[p1][2] * 1.15, tones[2], a * 0.45);
    for (var p2 = 0; p2 < n; ++p2) cloudPuff(ctx, puffs[p2][0], puffs[p2][1], puffs[p2][2], tones[1], a * 0.6);
    for (var p3 = 0; p3 < n; ++p3) cloudPuff(ctx, puffs[p3][0] + sx * puffs[p3][2] * 0.22, puffs[p3][1] - puffs[p3][2] * 0.3, puffs[p3][2] * 0.8, tones[0], a * 0.38);
}
// an overcast deck: long flat layers of cloud, mottled, darker and lower toward the horizon
function stratus(ctx, w, h, tones, a, seed, low) {
    var rnd = seeded(seed);
    for (var i = 0; i < 90; ++i) {
        var y = h * (0.02 + Math.pow(rnd(), 0.8) * low), rw = w * (0.18 + rnd() * 0.35), x = rnd() * w;
        var q = y / (h * low), tone = rnd() < 0.35 + q * 0.4 ? tones[2] : rnd() < 0.5 ? tones[1] : tones[0];
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(1, 0.16 + rnd() * 0.12);
        cloudPuff(ctx, 0, 0, rw, tone, a * (0.25 + rnd() * 0.3));
        ctx.restore();
    }
}
// what the weather is, in one place: a hurricane is a storm with hurricane-force wind (or the
// preview); the wind is in km/h
function outside(weather) {
    weather = weather || {};
    var kind = weather.kind || "clear", wind = +weather.wind;
    if (!(wind >= 0)) wind = 8;
    var hur = kind === "hurricane" || (kind === "storm" && wind >= 100);
    if (hur) { kind = "storm"; wind = Math.max(wind, 130); }
    return { kind: kind, phase: weather.phase || (weather.day === false ? "night" : "day"), wind: wind, hur: hur };
}
function puddles(w, h) {                             // where the rain collects in the field
    var rnd = seeded(808), out = [];
    for (var i = 0; i < 4; ++i) out.push({ x: w * (0.1 + rnd() * 0.65), y: h * (0.82 + rnd() * 0.13), rx: w * (0.05 + rnd() * 0.07), ry: h * (0.008 + rnd() * 0.01) });
    return out;
}
// the land around you: hills fading into the haze, a line of trees, the field; at night a few lit
// windows far off; snow lying when it snows, puddles when it rains
function landscape(ctx, w, h, W, skyLow) {
    var kind = W.kind, ph = W.phase, night = ph === "night", horizon = h * 0.74, rnd = seeded(404);
    var month = new Date().getMonth(), autumn = month >= 8 && month <= 10, snow = kind === "snow";
    var light = night ? 0.12 : kind === "storm" ? 0.42 : kind === "rain" || kind === "fog" ? 0.6 : ph === "day" ? 1 : 0.62;
    var grass = snow ? "#e9eef4" : autumn ? "#6f6a34" : "#4c6a32", far = snow ? "#c9d2de" : autumn ? "#5d5a3a" : "#3f5a3a";
    if (snow) light = Math.max(light, night ? 0.4 : 0.75);   // snow lying: the land stays pale, even at night
    function lit(c, k) { return mix(c, night ? "#05070d" : "#0b0d10", 1 - Math.min(1, light * (k || 1))); }
    for (var L = 0; L < 2; ++L) {                    // two far ridges
        ctx.fillStyle = mix(skyLow, lit(far), L ? 0.62 : 0.32);
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (var i = 0; i <= 48; ++i) {
            var x = w * i / 48;
            ctx.lineTo(x, horizon - h * (0.07 - L * 0.035) - Math.sin(x / w * 5.1 + L * 2) * h * 0.022 - Math.sin(x / w * 13 + L) * h * 0.008);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
    }
    ctx.fillStyle = mix(skyLow, lit(snow ? "#33402f" : autumn ? "#4a3a22" : "#24361f"), 0.82);   // the treeline
    ctx.beginPath();
    ctx.moveTo(0, horizon + 2);
    for (var t2 = 0; t2 < 70; ++t2) { var tx = w * t2 / 69, th = h * (0.012 + rnd() * 0.03); ctx.arc(tx, horizon - th * 0.4, th, Math.PI, 0); }
    ctx.lineTo(w, horizon + 4);
    ctx.lineTo(0, horizon + 4);
    ctx.closePath();
    ctx.fill();
    if (night) for (var l = 0; l < 9; ++l) {         // lit windows far off
        var lx = rnd() * w, ly = horizon - rnd() * h * 0.01;
        glowDot(ctx, lx, ly, 4, "#ffc070", 0.5);
        ctx.fillStyle = "rgba(255,210,140,0.9)"; ctx.fillRect(lx, ly, 1.5, 1.5);
    }
    var gr = ctx.createLinearGradient(0, horizon, 0, h);   // the field
    gr.addColorStop(0, mix(skyLow, lit(grass), 0.7));
    gr.addColorStop(0.3, lit(grass, 0.9));
    gr.addColorStop(1, lit(grass, 0.55));
    ctx.fillStyle = gr;
    ctx.fillRect(0, horizon + 3, w, h - horizon);
    for (var m = 0; m < 50; ++m) {                   // the field isn't one flat colour
        var mx = rnd() * w, my = horizon + Math.pow(rnd(), 0.7) * (h - horizon);
        ctx.save(); ctx.translate(mx, my); ctx.scale(1, 0.18);
        glowDot(ctx, 0, 0, w * (0.03 + rnd() * 0.08), m % 2 ? "#000000" : (snow ? "#ffffff" : "#9aa860"), night ? 0.06 : 0.1);
        ctx.restore();
    }
    if (kind === "rain" || kind === "storm") {       // puddles, showing the sky
        var P = puddles(w, h);
        for (var p = 0; p < P.length; ++p) {
            var pg = ctx.createRadialGradient(P[p].x, P[p].y, 0, P[p].x, P[p].y, P[p].rx);
            pg.addColorStop(0, rgba(skyLow, 0.75)); pg.addColorStop(0.8, rgba(skyLow, 0.6)); pg.addColorStop(1, rgba(skyLow, 0));
            ctx.save(); ctx.translate(P[p].x, P[p].y); ctx.scale(1, P[p].ry / P[p].rx); ctx.translate(-P[p].x, -P[p].y);
            ctx.fillStyle = pg; ctx.fillRect(P[p].x - P[p].rx, P[p].y - P[p].rx, P[p].rx * 2, P[p].rx * 2);
            ctx.restore();
        }
    }
}
function windowView(ctx, w, h, p, light, weather) {
    var W = outside(weather);
    weather = { kind: W.kind, phase: W.phase, wind: W.wind };
    var ph = W.phase, kind = W.kind;
    var night = ph === "night", S = Math.min(w, h), M = Math.max(w, h);
    var s = skyOf(weather), sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, s[0]); sky.addColorStop(0.55, s[1]); sky.addColorStop(1, s[2]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    glowDot(ctx, w * 0.5, h * 1.05, M * 0.7, p.accent, 0.07);   // the faintest touch of the song
    var overcast = kind === "rain" || kind === "storm" || kind === "snow", sunny = kind === "clear" || kind === "clouds";
    var lx = ph === "dawn" ? w * 0.18 : ph === "dusk" ? w * 0.82 : w * 0.78, ly = ph === "day" || night ? h * 0.16 : h * 0.72;
    if (night && !overcast && kind !== "fog") {      // stars (they twinkle in frame())
        dust(ctx, w, h * 0.8, 0.7);
    }
    if (!night && sunny) {                           // the sun's glare
        var warm = ph === "day" ? "255,250,232" : "255,196,140";
        var sg = ctx.createRadialGradient(lx, ly, 0, lx, ly, M * 0.6);
        sg.addColorStop(0, "rgba(" + warm + ",1)");
        sg.addColorStop(0.025, "rgba(" + warm + ",0.95)");
        sg.addColorStop(0.08, "rgba(" + warm + ",0.42)");
        sg.addColorStop(0.3, "rgba(" + warm + ",0.12)");
        sg.addColorStop(1, "rgba(" + warm + ",0)");
        ctx.fillStyle = sg;
        ctx.fillRect(0, 0, w, h);
    }
    if (night && kind !== "storm" && kind !== "rain") {   // the moon: soft-shaded, its seas faint
        var mx = w * 0.78, my = h * 0.17, mr = S * 0.045;
        glowDot(ctx, mx, my, mr * 9, "#b8c6ee", overcast || kind === "fog" ? 0.12 : 0.22);
        var mg = ctx.createRadialGradient(mx - mr * 0.3, my - mr * 0.3, 0, mx, my, mr);
        mg.addColorStop(0, "#fbfaf4"); mg.addColorStop(0.8, "#e4e2d8"); mg.addColorStop(1, "#c9c7bf");
        ctx.fillStyle = mg;
        ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
        ctx.save();
        ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.clip();
        var seas = [[-0.3, -0.25, 0.35], [0.2, -0.1, 0.28], [0.05, 0.3, 0.22], [-0.35, 0.25, 0.18], [0.4, 0.35, 0.15]];
        for (var c = 0; c < seas.length; ++c) glowDot(ctx, mx + seas[c][0] * mr, my + seas[c][1] * mr, seas[c][2] * mr * 1.4, "#8a8f9c", 0.35);
        ctx.restore();
    }
    var tones = cloudTones(kind, ph), rc = seeded(kind.length * 31 + ph.length * 7);
    if (overcast || kind === "fog") {                // an overcast deck: layer on layer, darker low down
        var deck = ctx.createLinearGradient(0, 0, 0, h * 0.7);
        deck.addColorStop(0, rgba(tones[2], 0.5)); deck.addColorStop(1, rgba(tones[1], 0.2));
        ctx.fillStyle = deck;
        ctx.fillRect(0, 0, w, h * 0.7);
        stratus(ctx, w, h, tones, kind === "fog" ? 0.6 : 1, kind.length * 13 + 5, kind === "fog" ? 0.5 : 0.68);
        if (kind !== "fog") stratus(ctx, w, h, tones, 0.7, kind.length * 29 + 11, 0.45);   // a second, lower layer
        if (kind === "rain" || kind === "storm") {    // grey curtains of rain in the distance
            for (var cu = 0; cu < 7; ++cu) {
                var cx = rc() * w, cwid = w * (0.06 + rc() * 0.1), cg = ctx.createLinearGradient(0, h * 0.35, 0, h);
                cg.addColorStop(0, rgba(tones[2], 0)); cg.addColorStop(0.5, rgba(tones[2], 0.25)); cg.addColorStop(1, rgba(tones[2], 0));
                ctx.fillStyle = cg;
                ctx.save(); ctx.translate(cx, 0); ctx.transform(1, 0, -0.08, 1, 0, 0); ctx.fillRect(-cwid / 2, h * 0.35, cwid, h * 0.65); ctx.restore();
            }
        }
    } else if (kind === "clouds") {                  // fair-weather clouds: big near the top, small and hazy far off
        for (var i = 0; i < 9; ++i) {
            var depth = i / 8, cw2 = w * (0.42 - depth * 0.28) * (0.7 + rc() * 0.6);
            cloud(ctx, rc() * w, h * (0.12 + depth * 0.5), cw2, cw2 * (0.32 + rc() * 0.12), tones, 0.95 - depth * 0.35, (rc() * 1e5) | 0, lx);
        }
    } else {                                         // clear: just a couple of thin wisps
        for (var j = 0; j < 3; ++j) {
            var cw3 = w * (0.25 + rc() * 0.2);
            ctx.save();
            ctx.translate(rc() * w, h * (0.45 + rc() * 0.3));
            ctx.scale(1, 0.35);
            cloud(ctx, 0, 0, cw3, cw3 * 0.25, tones, night ? 0.25 : 0.35, (rc() * 1e5) | 0, lx);
            ctx.restore();
        }
    }
    landscape(ctx, w, h, W, s[2]);
    if (W.hur) { ctx.fillStyle = "rgba(40,60,50,0.18)"; ctx.fillRect(0, 0, w, h); }   // a hurricane's sickly green-grey light
    if (kind === "fog") {                            // fog: the world fading out
        for (var f = 0; f < 5; ++f) {
            var fy = h * (0.3 + f * 0.16), fg = ctx.createLinearGradient(0, fy - h * 0.15, 0, fy + h * 0.15);
            fg.addColorStop(0, rgba(night ? "#3a4050" : "#dfe3e8", 0)); fg.addColorStop(0.5, rgba(night ? "#3a4050" : "#dfe3e8", 0.35)); fg.addColorStop(1, rgba(night ? "#3a4050" : "#dfe3e8", 0));
            ctx.fillStyle = fg;
            ctx.fillRect(0, fy - h * 0.15, w, h * 0.3);
        }
    }
    var haze = ctx.createLinearGradient(0, h * 0.55, 0, h * 0.8);   // haze along the horizon
    haze.addColorStop(0, rgba(s[2], 0)); haze.addColorStop(0.75, rgba(s[2], 0.35)); haze.addColorStop(1, rgba(s[2], 0));
    ctx.fillStyle = haze;
    ctx.fillRect(0, h * 0.55, w, h * 0.25);
}

// =============================================================================================
// what moves: frame(scene, ctx, w, h, colours, light, weather, t seconds, st) -- st keeps its
// own state between frames (pass the same object every time; a new one for a new theme)
// =============================================================================================
function frame(scene, ctx, w, h, p, light, weather, t, st) {
    clear(ctx, w, h);
    if (w <= 0 || h <= 0) return;
    p = pal(p);
    weather = weather || {};
    if (scene === "classic") return fClassic(ctx, w, h, p, light, t, st);
    if (scene === "retro") return fRetro(ctx, w, h, p, light, t, st);
    if (scene === "future") return fFuture(ctx, w, h, p, light, t, st);
    if (scene === "koi") return fKoi(ctx, w, h, p, light, weather, t, st);
    if (scene === "window") return fWindow(ctx, w, h, p, light, weather, t, st);
    return fCosmos(ctx, w, h, p, light, t, st);
}

function stars(st, n, w, h, seed, top) {
    if (!st.stars || st.starsFor !== w + "x" + h) {
        var rnd = seeded(seed), out = [];
        for (var i = 0; i < n; ++i) out.push({ x: rnd() * w, y: rnd() * h * (top || 1), r: 0.8 + rnd() * 1.6, sp: 0.6 + rnd() * 1.8, ph: rnd() * 6.28, big: rnd() > 0.82 });
        st.stars = out; st.starsFor = w + "x" + h;
    }
    return st.stars;
}
function twinkle(ctx, list, t, k, colour) {
    for (var i = 0; i < list.length; ++i) {
        var s = list[i], a = Math.pow(Math.max(0, Math.sin(t * s.sp + s.ph)), 3) * k;
        if (a < 0.02) continue;
        var r = s.r * (s.big ? 1.6 : 1);
        if (a > 0.3) glowDot(ctx, s.x, s.y, r * 6, colour || "#ffffff", a * 0.35);   // (only the bright moments glow: lighter)
        ctx.fillStyle = "rgba(255,255,255," + a.toFixed(3) + ")";
        ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill();
        if (s.big) {                                 // a little cross of light on the bright ones
            ctx.fillStyle = "rgba(255,255,255," + (a * 0.6).toFixed(3) + ")";
            ctx.fillRect(s.x - r * 5, s.y - 0.5, r * 10, 1);
            ctx.fillRect(s.x - 0.5, s.y - r * 5, 1, r * 10);
        }
    }
}
function fCosmos(ctx, w, h, p, light, t, st) {
    // a few stars scintillate: brightening and dimming a little, never blinking on and off
    if (!st.tw || st.twFor !== w + "x" + h) {
        var rr = seeded(808), list = [];
        for (var i = 0; i < 26; ++i) list.push({ x: rr() * w, y: rr() * h, r: 0.7 + rr() * 0.9, sp: 1.5 + rr() * 3, ph: rr() * 6.28,
                                                 tone: STAR_TONES[(rr() * STAR_TONES.length) | 0] });
        st.tw = list; st.twFor = w + "x" + h;
    }
    for (var j = 0; j < st.tw.length; ++j) {
        var s2 = st.tw[j], a = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(t * s2.sp + s2.ph)) * (0.7 + 0.3 * Math.sin(t * s2.sp * 2.3 + s2.ph));
        if (a > 0.6) glowDot(ctx, s2.x, s2.y, s2.r * 6, "rgb(" + s2.tone + ")", (a - 0.6) * 0.5);
        ctx.fillStyle = "rgba(" + s2.tone + "," + a.toFixed(3) + ")";
        ctx.beginPath(); ctx.arc(s2.x, s2.y, s2.r, 0, Math.PI * 2); ctx.fill();
    }
    // now and then (every 15-40 s), a shooting star: quick, thin, fading
    if (!st.shoot || t > st.shoot.t0 + st.shoot.len + st.shoot.wait) {
        var rnd = Math.random;
        st.shoot = { t0: t + (st.shoot ? 0 : 6), len: 0.5 + rnd() * 0.5, wait: 15 + rnd() * 25, x: w * (0.1 + rnd() * 0.7), y: h * (0.05 + rnd() * 0.4),
                     dx: w * (0.18 + rnd() * 0.2) * (rnd() < 0.5 ? -1 : 1), dy: h * (0.08 + rnd() * 0.12) };
    }
    var sh = st.shoot, q = (t - sh.t0) / sh.len;
    if (q >= 0 && q <= 1) {
        var hx = sh.x + sh.dx * q, hy = sh.y + sh.dy * q, tail = 0.3, fade = Math.sin(q * Math.PI);
        var g = ctx.createLinearGradient(hx - sh.dx * tail, hy - sh.dy * tail, hx, hy);
        g.addColorStop(0, "rgba(220,230,255,0)");
        g.addColorStop(1, "rgba(235,240,255," + (0.75 * fade).toFixed(3) + ")");
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.moveTo(hx - sh.dx * tail, hy - sh.dy * tail); ctx.lineTo(hx, hy); ctx.stroke();
        glowDot(ctx, hx, hy, 4, "#ffffff", 0.6 * fade);
    }
}
function fClassic(ctx, w, h, p, light, t, st) {
    var M = Math.max(w, h);
    for (var i = 0; i < 5; ++i) {                    // slow floating lights
        var x = w * (0.2 + 0.6 * (0.5 + 0.5 * Math.sin(t * 0.037 * (1 + i * 0.3) + i * 2)));
        var y = h * (0.2 + 0.6 * (0.5 + 0.5 * Math.cos(t * 0.029 * (1 + i * 0.25) + i)));
        glowDot(ctx, x, y, M * (0.18 + 0.05 * i), i % 2 ? p.accent : p.glow, light ? 0.08 : 0.10);
    }
    var rnd = seeded(8);                             // motes drifting up
    for (var m = 0; m < 40; ++m) {
        var sp = 6 + rnd() * 14, mx = rnd() * w + Math.sin(t * 0.3 + m) * 12, my = (rnd() * h - t * sp) % h;
        if (my < 0) my += h;
        ctx.fillStyle = light ? "rgba(0,0,0,0.08)" : "rgba(255,255,255," + (0.08 + rnd() * 0.12).toFixed(2) + ")";
        ctx.beginPath(); ctx.arc(mx, my, 1 + rnd() * 1.5, 0, Math.PI * 2); ctx.fill();
    }
}
// lines across a floor rolling toward you (retro and future): speed in lines a second
function rollingFloor(ctx, w, h, horizon, colour, a, n, speed, t, width) {
    var shift = (t * speed) % 1;
    ctx.lineWidth = width;
    for (var j = 0; j < n; ++j) {
        var z = (j + shift) / n, y = horizon + (h - horizon) * Math.pow(z, 2.2);
        ctx.strokeStyle = rgba(colour, a * (0.15 + 0.85 * z));
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
}
// ---- retro: Miami, 1985 -- dusk over the ocean, the sun going down striped, palms, an Art
// Deco hotel trimmed in pink and teal neon (always a night scene: Astra stays dark with it)
var NEON_PINK = "#ff2d95", NEON_TEAL = "#22e6dc";
function neonLine(ctx, pts, col, wd, a) {            // a neon tube: a wide soft glow, then the bright core
    for (var pass = 0; pass < 3; ++pass) {
        ctx.beginPath();
        ctx.moveTo(pts[0], pts[1]);
        for (var i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
        ctx.strokeStyle = pass === 2 ? mix(col, "#ffffff", 0.6, a) : rgba(col, a * (pass ? 0.35 : 0.12));
        ctx.lineWidth = wd * (pass === 0 ? 7 : pass === 1 ? 3 : 1);
        ctx.lineCap = "round";
        ctx.stroke();
    }
}
function neonText(ctx, text, x, y, size, col, a, vertical) {
    ctx.font = "bold " + Math.round(size) + "px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    var chars = vertical ? text.split("") : [text];
    for (var i = 0; i < chars.length; ++i) {
        var cy = vertical ? y + (i - (chars.length - 1) / 2) * size * 1.05 : y;
        glowDot(ctx, x, cy, size * (vertical ? 1.1 : Math.max(1.4, text.length * 0.45)), col, 0.22 * a);
        ctx.fillStyle = rgba(col, 0.55 * a);
        ctx.fillText(chars[i], x + 0.8, cy + 0.8);
        ctx.fillStyle = mix(col, "#ffffff", 0.55, a);
        ctx.fillText(chars[i], x, cy);
    }
}
function miami(w, h) {                                // where things are (shared by the still picture and the moving layer)
    var S = Math.min(w, h), horizon = h * 0.6, beach = h * 0.86;
    var hw = Math.min(w * 0.34, S * 0.5), hh = Math.min(h * 0.46, S * 0.62);
    var hotel = { x: -S * 0.02, y: beach - hh, w: hw, h: hh };
    var tower = { x: hotel.x + hw * 0.56, y: hotel.y - hh * 0.22, w: hw * 0.18, h: hh * 0.22 };
    return { S: S, horizon: horizon, beach: beach, hotel: hotel, tower: tower,
             sign: { x: tower.x + tower.w * 0.5, y: hotel.y + hh * 0.3, size: S * 0.034 } };
}
function retro(ctx, w, h, p, light) {
    var L = miami(w, h), S = L.S, horizon = L.horizon, beach = L.beach, cx = w * (w > h ? 0.62 : 0.6);
    var sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, "#0a0522");
    sky.addColorStop(0.42, mix(p.glow, "#3b0f60", 0.65));
    sky.addColorStop(0.78, "#d6337c");
    sky.addColorStop(1, "#ff9150");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizon);
    var rs = seeded(17);                             // the first stars
    for (var s = 0; s < 45; ++s) {
        ctx.fillStyle = "rgba(255,235,255," + (0.15 + rs() * 0.45).toFixed(2) + ")";
        ctx.fillRect(rs() * w, rs() * horizon * 0.38, 1.2, 1.2);
    }
    for (var c = 0; c < 7; ++c) {                    // long thin clouds, lit pink from below
        var cw = w * (0.18 + rs() * 0.3), cy2 = horizon * (0.32 + rs() * 0.45), cx2 = rs() * w;
        ctx.save();
        ctx.translate(cx2, cy2);
        ctx.scale(1, 0.06 + rs() * 0.05);
        glowDot(ctx, 0, -cw * 0.25, cw * 0.5, "#2a0b3e", 0.55);
        glowDot(ctx, 0, cw * 0.15, cw * 0.45, "#ff7ab0", 0.28);
        ctx.restore();
    }
    // the sun going down into the sea, striped the 80s way, with its haze
    var R = S * 0.21;
    glowDot(ctx, cx, horizon, R * 2.6, "#ff6a7a", 0.4);
    var sun = ctx.createLinearGradient(0, horizon - R, 0, horizon);
    sun.addColorStop(0, "#ffe76e");
    sun.addColorStop(0.5, "#ff8a3c");
    sun.addColorStop(1, "#ff2f70");
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, horizon, R, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = sun;
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = sky;                             // the stripes show the sky through
    for (var i = 0; i < 6; ++i) { var sy = horizon - R * 0.45 + i * R * 0.085; ctx.fillRect(cx - R, sy, R * 2, 1.2 + i * 1.5); }
    ctx.restore();
    // the sea: dark, catching the sky's colour toward the horizon
    var sea = ctx.createLinearGradient(0, horizon, 0, beach);
    sea.addColorStop(0, "#5a1f5e");
    sea.addColorStop(0.25, "#26103f");
    sea.addColorStop(1, "#07061a");
    ctx.fillStyle = sea;
    ctx.fillRect(0, horizon, w, beach - horizon);
    var rr = seeded(41);                             // the sun's path on the water (the moving layer makes it shimmer)
    for (var y = horizon + 1; y < beach; y += 2.2) {
        var q = (y - horizon) / (beach - horizon), spread = R * (0.9 + q * 1.6);
        for (var k = 0; k < 3; ++k) {
            var sw = spread * (0.15 + rr() * 0.5), sx = cx + (rr() - 0.5) * spread * 1.6;
            ctx.fillStyle = "rgba(255," + Math.round(150 - q * 60) + "," + Math.round(100 + q * 40) + "," + ((1 - q) * 0.4 * rr()).toFixed(3) + ")";
            ctx.fillRect(sx - sw / 2, y, sw, 1.2);
        }
    }
    glowDot(ctx, cx, horizon, R * 1.4, "#ffb070", 0.35);
    // the beach, wet at the water's edge
    var sand = ctx.createLinearGradient(0, beach, 0, h);
    sand.addColorStop(0, "#2a0f30");
    sand.addColorStop(0.15, "#160818");
    sand.addColorStop(1, "#07030a");
    ctx.fillStyle = sand;
    ctx.fillRect(0, beach, w, h - beach);
    ctx.fillStyle = "rgba(255,120,170,0.12)";
    ctx.fillRect(0, beach, w, 2);
    // the hotel: stepped Art Deco, pastel in the dusk, with lit windows and neon trim
    var Ho = L.hotel, T = L.tower;
    var wall = ctx.createLinearGradient(Ho.x, 0, Ho.x + Ho.w, 0);
    wall.addColorStop(0, "#1c0f2c");
    wall.addColorStop(1, "#2e1840");
    ctx.fillStyle = wall;
    ctx.beginPath();
    ctx.moveTo(Ho.x, beach);
    ctx.lineTo(Ho.x, Ho.y + Ho.h * 0.12);
    ctx.lineTo(Ho.x + Ho.w * 0.2, Ho.y + Ho.h * 0.12);
    ctx.lineTo(Ho.x + Ho.w * 0.2, Ho.y);
    ctx.lineTo(T.x, Ho.y);
    ctx.lineTo(T.x, T.y);
    ctx.lineTo(T.x + T.w, T.y);
    ctx.lineTo(T.x + T.w, Ho.y);
    ctx.lineTo(Ho.x + Ho.w * 0.88, Ho.y);
    ctx.lineTo(Ho.x + Ho.w * 0.88, Ho.y + Ho.h * 0.1);
    ctx.lineTo(Ho.x + Ho.w, Ho.y + Ho.h * 0.1);
    ctx.lineTo(Ho.x + Ho.w, beach);
    ctx.closePath();
    ctx.fill();
    var rw = seeded(9), rows = 9, cols = 7;           // windows: rounded deco eyebrows, some lit warm
    for (var r = 0; r < rows; ++r)
        for (var cc = 0; cc < cols; ++cc) {
            var wx = Ho.x + Ho.w * (0.06 + cc * 0.13), wy = Ho.y + Ho.h * (0.18 + r * 0.085);
            if (wx > T.x - Ho.w * 0.06 && wx < T.x + T.w) continue;
            var lit = rw() < 0.45;
            ctx.fillStyle = lit ? (rw() < 0.7 ? "rgba(255,196,130,0.75)" : "rgba(130,230,255,0.6)") : "rgba(8,4,16,0.75)";
            ctx.fillRect(wx, wy, Ho.w * 0.075, Ho.h * 0.045);
            ctx.fillStyle = "rgba(255,255,255,0.05)";
            ctx.fillRect(wx - 1, wy - 2, Ho.w * 0.075 + 2, 1.5);
        }
    var nw = Math.max(1, S * 0.0028);
    neonLine(ctx, [Ho.x, Ho.y + Ho.h * 0.12, Ho.x + Ho.w * 0.2, Ho.y + Ho.h * 0.12, Ho.x + Ho.w * 0.2, Ho.y, T.x, Ho.y], NEON_PINK, nw, 0.9);
    neonLine(ctx, [T.x + T.w, Ho.y, Ho.x + Ho.w * 0.88, Ho.y, Ho.x + Ho.w * 0.88, Ho.y + Ho.h * 0.1, Ho.x + Ho.w, Ho.y + Ho.h * 0.1], NEON_PINK, nw, 0.9);
    neonLine(ctx, [Ho.x, Ho.y + Ho.h * 0.94, Ho.x + Ho.w, Ho.y + Ho.h * 0.94], NEON_TEAL, nw, 0.85);
    neonLine(ctx, [T.x, T.y, T.x + T.w, T.y], NEON_TEAL, nw, 0.85);
    for (var fn = 0; fn < 3; ++fn) {                 // the tower's fins
        var fx = T.x + T.w * (0.25 + fn * 0.25);
        neonLine(ctx, [fx, T.y + T.h * 0.15, fx, Ho.y + Ho.h * 0.08], NEON_TEAL, nw * 0.8, 0.7);
    }
    ctx.fillStyle = "rgba(10,4,18,0.85)";            // the sign's board
    var sg = L.sign;
    ctx.fillRect(sg.x - sg.size * 0.75, sg.y - sg.size * 3.2, sg.size * 1.5, sg.size * 6.4);
    neonText(ctx, "ASTRA", sg.x, sg.y, sg.size, NEON_PINK, 1, true);
    glowDot(ctx, Ho.x + Ho.w * 0.5, beach, Ho.w * 0.8, NEON_PINK, 0.14);   // its glow on the sand
}

// palms, swaying a little in the evening breeze: a curved trunk and feathered fronds
function palm(ctx, x, base, ht, lean, sway, col) {
    var tx = x + lean * ht + sway * ht * 0.04, ty = base - ht;
    ctx.fillStyle = col;
    ctx.beginPath();                                 // the trunk, thicker at the bottom
    var tw0 = ht * 0.035, tw1 = ht * 0.018, mx = x + lean * ht * 0.35, my = base - ht * 0.5;
    ctx.moveTo(x - tw0, base);
    ctx.quadraticCurveTo(mx - tw0 * 0.8, my, tx - tw1, ty);
    ctx.lineTo(tx + tw1, ty);
    ctx.quadraticCurveTo(mx + tw0 * 0.8, my, x + tw0, base);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineCap = "round";
    var fronds = 11;
    for (var f = 0; f < fronds; ++f) {
        // each frond arches up a little out of the crown, then hangs down under its own weight
        var side = f / (fronds - 1) - 0.5, a = -Math.PI / 2 + side * 3.4 + sway * 0.05 * (f % 2 ? 1 : -0.7);
        var len = ht * (0.36 + ((f * 7) % 3) * 0.05), out = Math.cos(a), up = Math.sin(a);
        var cxp = tx + out * len * 0.55, cyp = ty + up * len * 0.55 - len * 0.18;
        var ex = tx + out * len * 0.95, ey = ty + up * len * 0.3 + len * (0.35 + 0.3 * Math.abs(out));
        ctx.lineWidth = Math.max(1, ht * 0.007);
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.quadraticCurveTo(cxp, cyp, ex, ey); ctx.stroke();
        ctx.lineWidth = Math.max(1, ht * 0.0075);
        ctx.beginPath();                             // leaflets: dense, hanging down off the rib
        for (var s = 1; s <= 20; ++s) {
            var u = s / 21, px = (1 - u) * (1 - u) * tx + 2 * (1 - u) * u * cxp + u * u * ex, py = (1 - u) * (1 - u) * ty + 2 * (1 - u) * u * cyp + u * u * ey;
            var dx = 2 * (1 - u) * (cxp - tx) + 2 * u * (ex - cxp), dy = 2 * (1 - u) * (cyp - ty) + 2 * u * (ey - cyp), d = Math.sqrt(dx * dx + dy * dy) || 1;
            var ll = len * (0.05 + 0.2 * Math.sin(Math.min(1, u * 1.3) * Math.PI * 0.9)), nx = -dy / d, ny = dx / d;
            ctx.moveTo(px, py); ctx.lineTo(px + (nx * 0.55 + dx / d * 0.5) * ll, py + (ny * 0.55 + dy / d * 0.5) * ll + ll * 0.75);
            ctx.moveTo(px, py); ctx.lineTo(px + (-nx * 0.55 + dx / d * 0.5) * ll, py + (-ny * 0.55 + dy / d * 0.5) * ll + ll * 0.75);
        }
        ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(tx, ty + ht * 0.01, ht * 0.025, 0, Math.PI * 2); ctx.fill();   // coconuts
}
function fRetro(ctx, w, h, p, light, t, st) {
    var L = miami(w, h), S = L.S, horizon = L.horizon, beach = L.beach, cx = w * (w > h ? 0.62 : 0.6), R = S * 0.21;
    if (!st.rStars || st.rFor !== w + "x" + h) {
        var rr = seeded(18); st.rStars = [];
        for (var i = 0; i < 18; ++i) st.rStars.push({ x: rr() * w, y: rr() * horizon * 0.35, sp: 1 + rr() * 2, ph: rr() * 6 });
        st.rFor = w + "x" + h;
    }
    for (var j = 0; j < st.rStars.length; ++j) {
        var s = st.rStars[j], a = 0.3 + 0.5 * (0.5 + 0.5 * Math.sin(t * s.sp + s.ph));
        ctx.fillStyle = "rgba(255,240,255," + a.toFixed(3) + ")";
        ctx.fillRect(s.x, s.y, 1.4, 1.4);
    }
    // the sea: slow swells rolling in, and the sun's path shimmering on them
    ctx.save();
    ctx.beginPath(); ctx.rect(0, horizon, w, beach - horizon); ctx.clip();
    var shift = (t * 0.12) % 1;
    for (var n = 0; n < 16; ++n) {
        var z = (n + shift) / 16, y = horizon + (beach - horizon) * Math.pow(z, 1.8);
        ctx.fillStyle = "rgba(34,230,220," + (0.03 + 0.07 * z).toFixed(3) + ")";
        ctx.fillRect(0, y, w, 1 + z * 1.5);
    }
    for (var y2 = horizon + 2; y2 < beach; y2 += 3) {
        var q = (y2 - horizon) / (beach - horizon), wob = Math.sin(y2 * 0.7 + t * 2.4) * 0.5 + Math.sin(y2 * 0.23 - t * 1.3) * 0.5;
        if (wob < 0.25) continue;
        var spread = R * (0.9 + q * 1.6), sw = spread * (0.2 + 0.6 * wob), sx = cx + Math.sin(y2 * 1.7 + t * 0.8) * spread * 0.5;
        ctx.fillStyle = "rgba(255,200,140," + ((1 - q) * 0.45 * wob).toFixed(3) + ")";
        ctx.fillRect(sx - sw / 2, y2, sw, 1.3);
    }
    ctx.restore();
    // the surf: a line of foam running up the sand and slipping back
    var run = 0.5 + 0.5 * Math.sin(t * 0.45), fy = beach + run * h * 0.012;
    ctx.fillStyle = "rgba(255,220,240," + (0.12 + 0.12 * (1 - run)).toFixed(3) + ")";
    for (var fx = 0; fx < w; fx += 6) ctx.fillRect(fx, fy + Math.sin(fx * 0.05 + t) * 1.5, 5, 1.4);
    // the neon sign: humming, and now and then it flickers
    var sg = L.sign;
    if (!st.flick || t > st.flick.end + st.flick.wait) st.flick = { start: t, end: t + 0.25 + Math.random() * 0.5, wait: 8 + Math.random() * 14 };
    var off = t < st.flick.end && Math.sin(t * 60) > 0.2;
    if (off) {
        ctx.fillStyle = "rgba(10,4,18,0.9)";
        ctx.fillRect(sg.x - sg.size * 0.75, sg.y - sg.size * 3.2, sg.size * 1.5, sg.size * 6.4);
    } else glowDot(ctx, sg.x, sg.y, sg.size * 4, NEON_PINK, 0.05 + 0.04 * Math.sin(t * 7));
    // the palms, black against the sky
    var sway = Math.sin(t * 0.6) + 0.4 * Math.sin(t * 1.7);
    var ph = Math.min(h, w * 1.05);                  // (on a tall phone screen the palms stay palm-sized)
    palm(ctx, w * 0.95, h * 1.02, ph * 0.78, -0.12, sway, "#0a040f");
    if (w > h) palm(ctx, w * 0.84, h * 1.02, ph * 0.58, -0.05, sway * 0.8, "#0d0614");
    palm(ctx, L.hotel.x + L.hotel.w * 1.05, h * 1.02, ph * 0.66, 0.1, -sway * 0.9, "#09030e");
}

// ---- futuristic: a cyberpunk city at night -- towers in the rain, neon signs, flying cars
// (always a night scene: Astra stays dark with it)
var SIGN_WORDS = ["OPEN", "HOTEL", "24H", "NOODLE", "BAR", "ASTRA", "CLUB", "SYNTH", "CAFE", "ARCADE", "LIVE"];
function city(w, h, p) {                             // the layout: the same every time for this size
    var S = Math.min(w, h), rnd = seeded(23), street = h * 0.9, layers = [], signs = [];
    var spec = [[0.5, 0.012, 0.04, 30], [0.62, 0.035, 0.07, 18], [0.85, 0.09, 0.16, 7]];   // height, min/max width, count
    for (var l = 0; l < spec.length; ++l) {
        var bs = [], x = -w * 0.05;
        while (x < w * 1.05) {
            var bw = w * (spec[l][1] + rnd() * (spec[l][2] - spec[l][1]));
            if (l === 2 && x > w * 0.22 && x < w * 0.74) { x = w * 0.74 + rnd() * w * 0.04; continue; }   // the near towers frame the view
            var bh = h * spec[l][0] * (0.45 + rnd() * 0.55);
            bs.push({ x: x, w: bw, top: street - bh, seed: (rnd() * 1e6) | 0, ant: rnd() < 0.3 });
            x += bw * (l === 2 ? 1.02 : 0.75 + rnd() * 0.6);
        }
        layers.push(bs);
    }
    var cols = [NEON_PINK, NEON_TEAL, "#ffd23f", "#7d5cff", p.accent];
    function addSign(sg) {                            // (only where it doesn't cover another sign)
        var r = signRect(sg), pad = sg.size * 0.4;
        for (var o = 0; o < signs.length; ++o) {
            var q = signRect(signs[o]);
            if (r[0] < q[0] + q[2] + pad && q[0] < r[0] + r[2] + pad && r[1] < q[1] + q[3] + pad && q[1] < r[1] + r[3] + pad) return;
        }
        signs.push(sg);
    }
    var near = layers[2], mid = layers[1];
    for (var i = 0; i < near.length; ++i) {           // big signs on the near towers
        var b = near[i], vert = rnd() < 0.6, sz = S * (0.032 + rnd() * 0.012);
        var word = SIGN_WORDS[(i * 4 + 1) % SIGN_WORDS.length];        // (never the same word twice side by side)
        addSign({ x: vert ? (b.x + b.w * (rnd() < 0.5 ? 0.15 : 0.85)) : b.x + b.w * 0.5, y: b.top + (street - b.top) * (0.22 + rnd() * 0.3),
                  size: sz, text: word, vert: vert, col: cols[(rnd() * cols.length) | 0], ph: rnd() * 100 });
    }
    for (var m = 0; m < mid.length; m += 3) {          // smaller ones further off
        var bm = mid[m];
        addSign({ x: bm.x + bm.w * 0.5, y: bm.top + h * 0.05, size: S * 0.018, text: SIGN_WORDS[(m * 5 + 3) % SIGN_WORDS.length], vert: false, col: cols[(rnd() * cols.length) | 0], ph: rnd() * 100 });
    }
    var holo = null;                                  // one big holographic billboard on a middle tower
    for (var hm = 0; hm < mid.length; ++hm) if (mid[hm].x > w * 0.35 && mid[hm].x < w * 0.6) { holo = { x: mid[hm].x - w * 0.02, y: mid[hm].top + h * 0.08, w: Math.max(mid[hm].w, S * 0.16) + S * 0.06, h: S * 0.12 }; break; }
    return { S: S, street: street, layers: layers, signs: signs, holo: holo };
}
function signRect(sg) {
    return sg.vert ? [sg.x - sg.size * 0.75, sg.y - sg.size * 0.6 * sg.text.length - sg.size * 0.3, sg.size * 1.5, sg.size * 1.05 * sg.text.length + sg.size * 0.3]
                   : [sg.x - sg.size * (sg.text.length * 0.42 + 0.5), sg.y - sg.size * 0.8, sg.size * (sg.text.length * 0.84 + 1), sg.size * 1.6];
}
function future(ctx, w, h, p, light) {
    var C = city(w, h, p), S = C.S, street = C.street;
    var sky = ctx.createLinearGradient(0, 0, 0, street);
    sky.addColorStop(0, "#03030a");
    sky.addColorStop(0.55, mix(p.glow, "#0b0a1c", 0.82));
    sky.addColorStop(1, mix(p.accent, "#2a0e38", 0.6));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    glowDot(ctx, w * 0.5, street, Math.max(w, h) * 0.6, p.accent, 0.18);   // the city's glow on the low cloud
    var tones = ["#0c0e1e", "#080913", "#040409"], winA = [0.35, 0.55, 0.7];
    for (var l = 0; l < C.layers.length; ++l) {
        var bs = C.layers[l];
        for (var i = 0; i < bs.length; ++i) {
            var b = bs[i], rw = seeded(b.seed + 1);
            ctx.fillStyle = tones[l];
            ctx.fillRect(b.x, b.top, b.w, street - b.top + 2);
            if (b.ant) { ctx.fillRect(b.x + b.w * 0.45, b.top - h * 0.04, Math.max(1, b.w * 0.06), h * 0.04); }
            var cell = Math.max(2.5, S * (0.006 + l * 0.003)), lit = 0.12 + rw() * 0.25;
            for (var wy = b.top + cell * 1.5; wy < street - cell; wy += cell * 1.6) {
                if (rw() < 0.15) continue;           // a dark floor
                for (var wx = b.x + cell; wx < b.x + b.w - cell; wx += cell * 1.5) {
                    if (rw() > lit) continue;
                    var warm = rw() < 0.55;
                    ctx.fillStyle = warm ? "rgba(255,178,92," + (winA[l] * (0.5 + rw() * 0.5)).toFixed(2) + ")" : "rgba(120,210,255," + (winA[l] * (0.4 + rw() * 0.5)).toFixed(2) + ")";
                    ctx.fillRect(wx, wy, cell * 0.8, cell * 0.9);
                }
            }
            if (l === 2) {                           // the near towers' edges catch the neon
                ctx.fillStyle = rgba(p.accent, 0.12);
                ctx.fillRect(b.x + b.w - 2, b.top, 2, street - b.top);
            }
        }
        if (l < 2) {                                 // haze between the layers
            var hz = ctx.createLinearGradient(0, h * 0.35, 0, street);
            hz.addColorStop(0, rgba(p.glow, 0));
            hz.addColorStop(1, rgba(p.glow, 0.12));
            ctx.fillStyle = hz;
            ctx.fillRect(0, h * 0.35, w, street - h * 0.35);
        }
    }
    if (C.holo) {                                    // the hologram billboard
        var H = C.holo, hg = ctx.createLinearGradient(H.x, H.y, H.x + H.w, H.y + H.h);
        hg.addColorStop(0, rgba(p.accent, 0.5)); hg.addColorStop(1, rgba(NEON_TEAL, 0.35));
        ctx.fillStyle = hg;
        ctx.fillRect(H.x, H.y, H.w, H.h);
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        for (var sl = 0; sl < H.h; sl += 3) ctx.fillRect(H.x, H.y + sl, H.w, 1);
        ctx.strokeStyle = "rgba(255,255,255,0.5)";   // a simple face-like glyph: a ring and a wave
        ctx.lineWidth = Math.max(1, S * 0.003);
        ctx.beginPath(); ctx.arc(H.x + H.w * 0.3, H.y + H.h * 0.5, H.h * 0.28, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath();
        for (var k = 0; k <= 20; ++k) { var gx = H.x + H.w * (0.5 + k * 0.022), gy = H.y + H.h * (0.5 + Math.sin(k * 0.9) * 0.22); if (k) ctx.lineTo(gx, gy); else ctx.moveTo(gx, gy); }
        ctx.stroke();
        glowDot(ctx, H.x + H.w / 2, H.y + H.h / 2, H.w * 0.9, p.accent, 0.16);
    }
    for (var s = 0; s < C.signs.length; ++s) {        // the neon signs on their dark boards
        var sg = C.signs[s], r = signRect(sg);
        ctx.fillStyle = "rgba(4,3,10,0.85)";
        ctx.fillRect(r[0], r[1], r[2], r[3]);
        neonLine(ctx, [r[0], r[1], r[0] + r[2], r[1], r[0] + r[2], r[1] + r[3], r[0], r[1] + r[3], r[0], r[1]], sg.col, Math.max(0.8, sg.size * 0.04), 0.6);
        neonText(ctx, sg.text, sg.x, sg.y, sg.size, sg.col, 1, sg.vert);
    }
    // the wet street: dark, mirroring the signs in long streaks
    var st2 = ctx.createLinearGradient(0, street, 0, h);
    st2.addColorStop(0, "#0b0814"); st2.addColorStop(1, "#030207");
    ctx.fillStyle = st2;
    ctx.fillRect(0, street, w, h - street);
    var rq = seeded(5);
    for (var rf = 0; rf < C.signs.length; ++rf) {     // each sign's reflection, broken up by the puddles' ripples
        var s2 = C.signs[rf];
        for (var ry = street + 1; ry < h; ry += 2) {
            var fq = 1 - (ry - street) / (h - street), wdt = s2.size * (0.5 + rq() * 0.9);
            if (rq() < 0.3) continue;
            ctx.fillStyle = rgba(s2.col, 0.32 * fq * rq());
            ctx.fillRect(s2.x - wdt / 2 + (rq() - 0.5) * s2.size * 0.5, ry, wdt, 1.2);
        }
    }
    ctx.fillStyle = rgba(p.accent, 0.5);
    ctx.fillRect(0, street, w, 1.5);
}
function fFuture(ctx, w, h, p, light, t, st) {
    if (!st.city || st.cityFor !== w + "x" + h + p.accent) { st.city = city(w, h, p); st.cityFor = w + "x" + h + p.accent; st.cars = null; }
    var C = st.city, S = C.S, street = C.street, rnd = Math.random;
    // searchlights sweeping the low cloud
    for (var b = 0; b < 2; ++b) {
        var bx = w * (0.3 + b * 0.42), ang = -Math.PI / 2 + Math.sin(t * 0.13 + b * 2) * 0.5, len = h * 0.9;
        var g = ctx.createLinearGradient(bx, street, bx + Math.cos(ang) * len, street + Math.sin(ang) * len);
        g.addColorStop(0, rgba(p.accent, 0.1)); g.addColorStop(1, rgba(p.accent, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(bx, street * 0.75);
        ctx.lineTo(bx + Math.cos(ang - 0.06) * len, street * 0.75 + Math.sin(ang - 0.06) * len);
        ctx.lineTo(bx + Math.cos(ang + 0.06) * len, street * 0.75 + Math.sin(ang + 0.06) * len);
        ctx.closePath();
        ctx.fill();
    }
    // flying cars in their lanes: white lights ahead, red behind, a short trail
    if (!st.cars) {
        st.cars = [];
        for (var c = 0; c < 6; ++c) st.cars.push({ lane: h * (0.18 + c * 0.09), depth: 0.4 + (c % 3) * 0.3, dir: c % 2 ? 1 : -1, x: rnd() * w, sp: 0.6 + rnd() * 0.8 });
    }
    st.cLast = st.cLast === undefined ? t : st.cLast;
    var dt = Math.max(0, Math.min(0.1, t - st.cLast)); st.cLast = t;
    for (var ci = 0; ci < st.cars.length; ++ci) {
        var car = st.cars[ci], spd = S * 0.25 * car.sp * car.depth;
        car.x += car.dir * spd * dt;
        if (car.x > w + S * 0.2) car.x = -S * 0.2; else if (car.x < -S * 0.2) car.x = w + S * 0.2;
        var cy = car.lane + Math.sin(t * 0.5 + ci) * 3, sz = S * 0.012 * car.depth + 1;
        var tr = ctx.createLinearGradient(car.x - car.dir * sz * 18, cy, car.x, cy);
        tr.addColorStop(0, "rgba(255,60,80,0)"); tr.addColorStop(1, "rgba(255,60,80," + (0.45 * car.depth).toFixed(2) + ")");
        ctx.fillStyle = tr;
        ctx.fillRect(Math.min(car.x, car.x - car.dir * sz * 18), cy - sz * 0.3, sz * 18, sz * 0.6);
        ctx.fillStyle = "rgba(20,20,30,0.9)";
        ctx.fillRect(car.x - sz * 1.6, cy - sz * 0.5, sz * 3.2, sz);
        glowDot(ctx, car.x + car.dir * sz * 1.7, cy, sz * 1.6, "#e8f4ff", 0.45 * car.depth);
        ctx.fillStyle = "rgba(240,248,255," + (0.95 * car.depth).toFixed(2) + ")";
        ctx.fillRect(car.x + car.dir * sz * 1.6 - 1, cy - 1, 2, 2);
        ctx.fillStyle = "rgba(255,50,70," + (0.9 * car.depth).toFixed(2) + ")";
        ctx.fillRect(car.x - car.dir * sz * 1.6 - 1, cy - 1, 2, 2);
    }
    // the signs: humming, and now and then one buzzes and drops out
    if (!st.buzz || t > st.buzz.end + st.buzz.wait) st.buzz = { i: (rnd() * C.signs.length) | 0, end: t + 0.3 + rnd() * 0.8, wait: 4 + rnd() * 8 };
    for (var s = 0; s < C.signs.length; ++s) {
        var sg = C.signs[s];
        if (s === st.buzz.i && t < st.buzz.end && Math.sin(t * 55 + s) > 0) {
            var r = signRect(sg);
            ctx.fillStyle = "rgba(4,3,10,0.92)";
            ctx.fillRect(r[0] - 2, r[1] - 2, r[2] + 4, r[3] + 4);
        } else if (s < 8) glowDot(ctx, sg.x, sg.y, sg.size * 3.5, sg.col, 0.04 + 0.03 * Math.sin(t * 3 + sg.ph));
    }
    if (C.holo) {                                     // the hologram's scan line
        var H = C.holo, sy = H.y + ((t * 0.35) % 1) * H.h;
        ctx.fillStyle = "rgba(255,255,255,0.18)";
        ctx.fillRect(H.x, sy, H.w, 2);
        if (Math.sin(t * 0.7) > 0.96) { ctx.fillStyle = rgba(p.accent, 0.25); ctx.fillRect(H.x + 3, H.y, H.w, H.h); }   // a glitch
    }
    // rain: long thin streaks, splashing on the street
    var rr = seeded(61), n = Math.round(w * h / 6000);
    ctx.strokeStyle = "rgba(170,200,255,0.2)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var i = 0; i < n; ++i) {
        var sp2 = h * (1.1 + rr() * 0.6), x = rr() * w * 1.1, y = (rr() * h + t * sp2) % (h * 1.05), l = h * (0.02 + rr() * 0.025);
        var xx = (x - y * 0.12) % (w * 1.1);
        if (xx < 0) xx += w * 1.1;
        ctx.moveTo(xx, y); ctx.lineTo(xx - l * 0.12, y - l);
    }
    ctx.stroke();
    ctx.fillStyle = "rgba(200,220,255,0.25)";
    for (var sp3 = 0; sp3 < 14; ++sp3) {
        var px = rr() * w, life = (t * (1 + rr()) + rr()) % 1;
        if (life < 0.25) { ctx.beginPath(); oval(ctx, px, street + rr() * (h - street), 1 + life * 10, 0.5 + life * 2, 0); ctx.fill(); }
    }
}

// ---- the koi pond (moving): the fish, the surface, and what falls on it
// koi as real ones look: [body, [patch colours], kind]
var KOI = [["#f3efe6", ["#c9341c"], "kohaku"], ["#f1ede4", ["#cc3a1e", "#19191b"], "sanke"],
           ["#1d1c1e", ["#c63a1f", "#efebe2"], "showa"], ["#e3a33c", [], "ogon"],
           ["#e8702a", ["#f6f2ea"], "orange"], ["#8d6c4b", [], "chagoi"], ["#8196a8", ["#c8552e"], "asagi"]];
// lily pads on the surface: x, y, size (fractions), has a flower
var PADS = [[0.07, 0.13, 0.12, 1], [0.93, 0.2, 0.1, 0], [0.88, 0.85, 0.14, 1], [0.1, 0.9, 0.09, 0],
            [0.64, 0.05, 0.07, 0], [0.025, 0.52, 0.075, 0], [0.97, 0.57, 0.06, 0], [0.8, 0.93, 0.07, 0]];
var LEAF_TONES = ["#5f7f3a", "#c9a23a", "#c4692a", "#8a5a2b", "#a7422a"];

function angTo(a, b) { return Math.atan2(Math.sin(a - b), Math.cos(a - b)); }   // a - b, -pi..pi

function koiStart(st, w, h) {
    var S = Math.min(w, h), rnd = Math.random, fish = [];
    var many = w * h > 500000 ? 7 : 6;
    for (var i = 0; i < many; ++i) {
        var kind = KOI[i % KOI.length], spots = [];
        for (var c = 0; c < kind[1].length; ++c) {
            var count = kind[2] === "sanke" && c === 1 ? 3 : kind[2] === "showa" && c === 1 ? 2 : 2 + ((rnd() * 2) | 0);
            for (var q = 0; q < count; ++q)
                spots.push({ s: 0.08 + rnd() * 0.7, o: (rnd() - 0.5) * 1.2, r: (c === 1 && kind[2] === "sanke" ? 0.35 : 0.6) + rnd() * 0.55, c: kind[1][c] });
        }
        if (kind[2] === "asagi") spots = [{ s: 0.15, o: -1.1, r: 0.5, c: kind[1][0] }, { s: 0.15, o: 1.1, r: 0.5, c: kind[1][0] },
                                          { s: 0.45, o: -1.1, r: 0.45, c: kind[1][0] }, { s: 0.45, o: 1.1, r: 0.45, c: kind[1][0] }];
        fish.push({ x: w * (0.2 + rnd() * 0.6), y: h * (0.2 + rnd() * 0.6), h: rnd() * 6.28, v: S * 0.03, vt: S * 0.03,
                    turn: 0, turnT: 0, mode: "cruise", until: rnd() * 3, depth: 0.3 + rnd() * 0.6, depthT: 0.5,
                    len: S * (0.17 + rnd() * 0.08), kind: kind, spots: spots, ph: rnd() * 6.28, kiss: 0, seek: null });
    }
    var floats = [];
    for (var f = 0; f < 3; ++f) floats.push(newFloater(w, h, S, rnd() < 0.5, 0));
    st.koi = { fish: fish, rings: [], floats: floats, next: 8 + rnd() * 10, drip: 3, bird: null, birdNext: 25 + rnd() * 35,
               shower: null, showerNext: 70 + rnd() * 140, glints: [], cur: rnd() * 6.28, last: undefined };
    for (var g = 0; g < 34; ++g) st.koi.glints.push({ x: rnd() * 0.55, y: rnd() * 0.5, sp: 2 + rnd() * 4, ph: rnd() * 6.28 });
    st.koiFor = w + "x" + h; st.koiW = w; st.koiH = h;
}
function newFloater(w, h, S, petal, z, accent) {
    var rnd = Math.random;
    return { petal: petal, x: w * (0.1 + rnd() * 0.8), y: h * (0.1 + rnd() * 0.8), rot: rnd() * 6.28, vr: (rnd() - 0.5) * 0.15,
             size: S * (petal ? 0.022 + rnd() * 0.01 : 0.045 + rnd() * 0.03), col: LEAF_TONES[(rnd() * LEAF_TONES.length) | 0],
             z: z, flip: rnd() * 6.28, sway: rnd() * 6.28 };
}
function koiRescale(st, w, h) {
    var k = st.koi, fx = w / st.koiW, fy = h / st.koiH, S = Math.min(w, h), all = k.fish.concat(k.floats, k.rings);
    for (var i = 0; i < all.length; ++i) { all[i].x *= fx; all[i].y *= fy; }
    for (var j = 0; j < k.fish.length; ++j) k.fish[j].len = k.fish[j].len * S / Math.min(st.koiW, st.koiH);
    st.koiFor = w + "x" + h; st.koiW = w; st.koiH = h;
}
function ripple(k, x, y, t, max, dur, str) { if (k.rings.length < 60) k.rings.push({ x: x, y: y, t0: t, max: max, dur: dur, str: str }); }

// how the koi behave: cruise, glide, turn, now and then dart off or come up to the surface;
// they keep to the pond, keep out of each other's way, flee a bird's shadow and come to see
// what's landed on the water
function koiThink(k, w, h, S, t, dt) {
    var rnd = Math.random, fish = k.fish;
    for (var i = 0; i < fish.length; ++i) {
        var f = fish[i];
        if (t > f.until && !f.seek) {
            var r = rnd();
            f.depthT = 0.25 + rnd() * 0.7;
            if (f.mode === "dart" || r < 0.5) { f.mode = "cruise"; f.vt = S * (0.03 + rnd() * 0.03); f.turnT = (rnd() - 0.5) * 0.8; f.until = t + 3 + rnd() * 6; }
            else if (r < 0.72) { f.mode = "glide"; f.vt = S * 0.006; f.turnT = (rnd() - 0.5) * 0.25; f.until = t + 2 + rnd() * 4; }
            else if (r < 0.86) { f.mode = "turn"; f.vt = S * 0.028; f.turnT = (rnd() < 0.5 ? -1 : 1) * (1.1 + rnd() * 0.8); f.until = t + 1 + rnd() * 1.4; }
            else if (r < 0.95) { f.mode = "rise"; f.vt = S * 0.018; f.turnT = (rnd() - 0.5) * 0.4; f.depthT = 0.02; f.kiss = t + 2.2 + rnd() * 2; f.until = t + 4 + rnd() * 2; }
            else { f.mode = "dart"; f.vt = S * 0.26; f.turnT = (rnd() - 0.5) * 2.4; f.until = t + 0.5 + rnd() * 0.4; }
        }
        var ax = 0, ay = 0, m = S * 0.12, L = f.len;
        if (f.x < m) ax += (m - f.x) / m; else if (f.x > w - m) ax -= (f.x - w + m) / m;
        if (f.y < m) ay += (m - f.y) / m; else if (f.y > h - m) ay -= (f.y - h + m) / m;
        for (var j = 0; j < fish.length; ++j) {
            if (j === i) continue;
            var o = fish[j], dx = f.x - o.x, dy = f.y - o.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
            if (d < (L + o.len) * 0.5 && Math.abs(f.depth - o.depth) < 0.35) { ax += dx / d * 0.8; ay += dy / d * 0.8; }
        }
        if (f.seek) {
            var sx = f.seek.x - f.x, sy = f.seek.y - f.y, sd = Math.sqrt(sx * sx + sy * sy) || 1;
            ax += sx / sd * 1.4; ay += sy / sd * 1.4;
            f.vt = S * (sd > L ? 0.07 : 0.015); f.depthT = 0.03;
            if (sd < L * 0.45 || t > f.seek.until) {
                if (sd < L * 0.6) { ripple(k, f.x + Math.cos(f.h) * L * 0.45, f.y + Math.sin(f.h) * L * 0.45, t, S * 0.05, 1.8, 0.9); f.seek.food && (f.seek.food.gone = true); }
                f.seek = null; f.mode = "glide"; f.until = t + 1.5;
            }
        }
        var want = f.turnT;
        if (ax || ay) want = Math.max(-2.2, Math.min(2.2, angTo(Math.atan2(ay, ax), f.h) * 2.2));
        f.turn += (want - f.turn) * Math.min(1, dt * 2.5);
        f.v += (f.vt - f.v) * Math.min(1, dt * (f.mode === "dart" ? 6 : 1.1));
        f.h += f.turn * dt * (0.35 + 0.65 * Math.min(1, f.v / (S * 0.03)));
        f.x += Math.cos(f.h) * f.v * dt;
        f.y += Math.sin(f.h) * f.v * dt;
        f.x = Math.max(-L, Math.min(w + L, f.x)); f.y = Math.max(-L, Math.min(h + L, f.y));
        f.depth += (f.depthT - f.depth) * Math.min(1, dt * 0.5);
        f.ph += dt * (2.4 + f.v / S * 38);           // the tail beats faster the faster it swims
        if (f.kiss && t > f.kiss && f.depth < 0.2) {  // a kiss at the surface
            ripple(k, f.x + Math.cos(f.h) * L * 0.45, f.y + Math.sin(f.h) * L * 0.45, t, S * 0.06, 2.2, 1);
            f.kiss = 0;
        }
    }
}
function scare(k, x, y, R, S, t) {                   // a bird's shadow passing over: the koi bolt
    for (var i = 0; i < k.fish.length; ++i) {
        var f = k.fish[i], dx = f.x - x, dy = f.y - y;
        if (f.mode !== "dart" && dx * dx + dy * dy < R * R) {
            f.mode = "dart"; f.seek = null; f.vt = S * 0.3; f.until = t + 0.7 + Math.random() * 0.4; f.depthT = 0.95;
            f.turnT = angTo(Math.atan2(dy, dx), f.h) * 2.5;
        }
    }
}

// a koi's body along its spine: head steady, the wave growing toward the tail, bent into turns
function koiSpine(f, S) {
    var L = f.len, N = 12, out = [], ch = Math.cos(f.h), sh = Math.sin(f.h);
    var amp = L * 0.075 * (0.55 + 0.45 * Math.min(2, f.v / (S * 0.035))), bend = Math.max(-2.2, Math.min(2.2, f.turn)) * L * 0.11;
    for (var i = 0; i <= N + 3; ++i) {
        var s = i / N, lx = L * (0.5 - s), ly = amp * s * s * Math.sin(f.ph - s * 4.4) + bend * s * s;
        out.push([f.x + lx * ch - ly * sh, f.y + lx * sh + ly * ch]);
    }
    for (var j = 0; j < out.length; ++j) {           // the normal at each point
        var a = out[Math.max(0, j - 1)], b = out[Math.min(out.length - 1, j + 1)], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.sqrt(dx * dx + dy * dy) || 1;
        out[j].push(dy / d, -dx / d);                // (points from head to tail, so this is the fish's left)
    }
    return out;
}
function koiWidth(s) { return s <= 0.3 ? Math.sqrt(Math.max(0.04, 1 - Math.pow((0.3 - s) / 0.32, 2))) : Math.max(0.16, 1 - 0.84 * Math.pow((s - 0.3) / 0.6, 1.25)); }
function koiOutline(ctx, sp, W, grow) {
    var N = 12, left = [], right = [];
    for (var i = 0; i <= N; ++i) {
        var p = sp[i], wd = W * koiWidth(i / N) * (grow || 1);
        left.push([p[0] + p[2] * wd, p[1] + p[3] * wd]);
        right.push([p[0] - p[2] * wd, p[1] - p[3] * wd]);
    }
    var tip = [sp[0][0] + (sp[0][0] - sp[1][0]) * 0.6, sp[0][1] + (sp[0][1] - sp[1][1]) * 0.6];
    ctx.beginPath();
    ctx.moveTo(tip[0], tip[1]);
    ctx.quadraticCurveTo(left[0][0], left[0][1], (left[0][0] + left[1][0]) / 2, (left[0][1] + left[1][1]) / 2);
    for (var a = 1; a < N; ++a) ctx.quadraticCurveTo(left[a][0], left[a][1], (left[a][0] + left[a + 1][0]) / 2, (left[a][1] + left[a + 1][1]) / 2);
    ctx.lineTo(left[N][0], left[N][1]);
    ctx.lineTo(right[N][0], right[N][1]);
    for (var b = N - 1; b > 0; --b) ctx.quadraticCurveTo(right[b + 1][0], right[b + 1][1], (right[b][0] + right[b + 1][0]) / 2, (right[b][1] + right[b + 1][1]) / 2);
    ctx.quadraticCurveTo(right[1][0], right[1][1], (right[0][0] + right[1][0]) / 2, (right[0][1] + right[1][1]) / 2);
    ctx.quadraticCurveTo(right[0][0], right[0][1], tip[0], tip[1]);
    ctx.closePath();
}
function koiFin(ctx, sp, i, side, W, out, back, flap) {
    var p = sp[i], q = sp[Math.min(sp.length - 1, i + 3)], wd = W * koiWidth(i / 12);
    var bx = p[0] + side * p[2] * wd * 0.85, by = p[1] + side * p[3] * wd * 0.85;
    var tx = (q[0] - p[0]), ty = (q[1] - p[1]), tl = Math.sqrt(tx * tx + ty * ty) || 1; tx /= tl; ty /= tl;
    var o = out * (1 + flap), ex = bx + side * p[2] * o + tx * back, ey = by + side * p[3] * o + ty * back;
    ctx.beginPath();
    ctx.moveTo(bx - tx * W * 0.25, by - ty * W * 0.25);
    ctx.quadraticCurveTo(bx + side * p[2] * o * 1.1 - tx * W * 0.2, by + side * p[3] * o * 1.1 - ty * W * 0.2, ex, ey);
    ctx.quadraticCurveTo(bx + side * p[2] * o * 0.3 + tx * back * 0.7, by + side * p[3] * o * 0.3 + ty * back * 0.7, bx + tx * W * 0.35, by + ty * W * 0.35);
    ctx.closePath();
}
function drawKoi(ctx, f, S, light, water) {
    var sp = koiSpine(f, S), L = f.len, W = L * 0.16, body = f.kind[0], ogon = f.kind[2] === "ogon";
    var finCol = f.kind[2] === "showa" ? "rgba(40,38,40," : f.kind[2] === "chagoi" ? "rgba(150,118,84," : f.kind[2] === "asagi" ? "rgba(170,186,198," : ogon ? "rgba(236,186,90," : "rgba(246,238,226,";
    var see = 1 - f.depth * 0.38;                    // deeper: fainter and greener
    ctx.save();
    ctx.globalAlpha = see;
    var flap = 0.25 * Math.sin(f.ph * 0.5) + (f.mode === "glide" ? 0.25 : 0);
    for (var soft = 0; soft < 2; ++soft) {           // fins: thin and see-through, soft at the edges
        var fs = soft ? 0.72 : 1;
        ctx.fillStyle = finCol + (soft ? "0.2)" : "0.16)");
        koiFin(ctx, sp, 3, 1, W, W * 1.3 * fs, W * 1.25 * fs, flap); ctx.fill();          // the pectoral fins
        koiFin(ctx, sp, 3, -1, W, W * 1.3 * fs, W * 1.25 * fs, -flap * 0.7); ctx.fill();
        koiFin(ctx, sp, 7, 1, W, W * 0.6 * fs, W * 0.7 * fs, 0); ctx.fill();             // the pelvic fins
        koiFin(ctx, sp, 7, -1, W, W * 0.6 * fs, W * 0.7 * fs, 0); ctx.fill();
        // the tail fin: a broad soft fan with a shallow fork, trailing the body's wave
        var e = sp[11], m = sp[13], tipC = sp[15], tw = W * (soft ? 1.05 : 1.4);
        ctx.fillStyle = finCol + (soft ? "0.24)" : "0.2)");
        ctx.beginPath();
        ctx.moveTo(e[0] + e[2] * W * 0.25, e[1] + e[3] * W * 0.25);
        ctx.bezierCurveTo(m[0] + m[2] * tw * 0.7, m[1] + m[3] * tw * 0.7, tipC[0] + tipC[2] * tw * 1.05, tipC[1] + tipC[3] * tw * 1.05, tipC[0] + tipC[2] * tw * 0.75, tipC[1] + tipC[3] * tw * 0.75);
        ctx.quadraticCurveTo(sp[14][0], sp[14][1], tipC[0] - tipC[2] * tw * 0.75, tipC[1] - tipC[3] * tw * 0.75);
        ctx.bezierCurveTo(tipC[0] - tipC[2] * tw * 1.05, tipC[1] - tipC[3] * tw * 1.05, m[0] - m[2] * tw * 0.7, m[1] - m[3] * tw * 0.7, e[0] - e[2] * W * 0.25, e[1] - e[3] * W * 0.25);
        ctx.closePath();
        ctx.fill();
    }
    // the body
    koiOutline(ctx, sp, W);
    ctx.fillStyle = body;
    ctx.fill();
    ctx.save();
    ctx.clip();
    for (var i = 0; i < f.spots.length; ++i) {       // its pattern, soft-edged, bending with it
        var s = f.spots[i], idx = Math.round(s.s * 12), p = sp[idx], wd = W * koiWidth(s.s);
        var px = p[0] + p[2] * s.o * wd, py = p[1] + p[3] * s.o * wd, rr = s.r * W * 1.2;
        var g = ctx.createRadialGradient(px, py, 0, px, py, rr);
        g.addColorStop(0, rgba(s.c, 0.96)); g.addColorStop(0.65, rgba(s.c, 0.9)); g.addColorStop(1, rgba(s.c, 0));
        ctx.fillStyle = g;
        ctx.fillRect(px - rr, py - rr, rr * 2, rr * 2);
    }
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath();                                 // the light along its back
    ctx.moveTo(sp[1][0], sp[1][1]);
    for (var b = 2; b <= 8; ++b) ctx.lineTo(sp[b][0], sp[b][1]);
    ctx.strokeStyle = ogon ? "rgba(255,244,200,0.45)" : "rgba(255,255,255,0.16)";
    ctx.lineWidth = W * (ogon ? 0.7 : 0.5);
    ctx.stroke();
    ctx.strokeStyle = "rgba(0,0,0,0.12)";            // the dorsal fin, a darker line down the middle
    ctx.lineWidth = W * 0.14;
    ctx.beginPath(); ctx.moveTo(sp[3][0], sp[3][1]); for (var d = 4; d <= 8; ++d) ctx.lineTo(sp[d][0], sp[d][1]); ctx.stroke();
    koiOutline(ctx, sp, W);                          // rounded: darker toward its sides
    ctx.strokeStyle = "rgba(0,0,0,0.28)";
    ctx.lineWidth = W * 0.5;
    ctx.stroke();
    ctx.restore();
    var hp = sp[1], ew = W * koiWidth(1 / 12) * 0.8;  // the eyes
    ctx.fillStyle = "rgba(10,10,10,0.75)";
    ctx.beginPath(); ctx.arc(hp[0] + hp[2] * ew, hp[1] + hp[3] * ew, W * 0.09, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(hp[0] - hp[2] * ew, hp[1] - hp[3] * ew, W * 0.09, 0, Math.PI * 2); ctx.fill();
    // and the water between us and it
    koiOutline(ctx, sp, W * 1.05);
    ctx.fillStyle = water + (0.08 + f.depth * 0.42).toFixed(3) + ")";
    ctx.fill();
    ctx.restore();
}
function koiShadow(ctx, f, S) {                      // its shadow on the bottom: further off the higher it swims
    var sp = koiSpine(f, S), off = S * (0.012 + (1 - f.depth) * 0.028);
    ctx.save();
    ctx.translate(off, off * 1.3);
    koiOutline(ctx, sp, f.len * 0.16 * 1.25);
    ctx.fillStyle = "rgba(0,0,0," + (0.1 + 0.08 * f.depth).toFixed(3) + ")";
    ctx.fill();
    koiOutline(ctx, sp, f.len * 0.16 * 0.9);
    ctx.fill();
    ctx.restore();
}

// light from the surface, dancing on the bottom: a moving net of soft, curved bright lines
// (a jittered honeycomb, so it makes irregular cells like real caustics, brightest in patches)
function caustics(ctx, w, h, S, t, light) {
    var cell = S * 0.095, rh = cell * 0.8, cols = Math.ceil(w / cell) + 3, rows = Math.ceil(h / rh) + 3, P = [];
    for (var r = 0; r < rows; ++r) {
        var row = [];
        for (var c = 0; c < cols; ++c) {
            var ph = r * 7.31 + c * 3.17, bx = (c - 1) * cell, by = (r - 1) * rh + ((r + c) % 2 ? rh * 0.3 : 0);
            row.push([bx + Math.sin(t * 0.5 + ph) * cell * 0.32 + Math.sin(t * 0.29 + ph * 1.7) * cell * 0.14,
                      by + Math.cos(t * 0.43 + ph * 1.3) * cell * 0.32 + Math.cos(t * 0.25 + ph * 0.6) * cell * 0.14]);
        }
        P.push(row);
    }
    var paths = [[], []];
    function edge(a, b, ph) {
        var mx = (a[0] + b[0]) * 0.5, my = (a[1] + b[1]) * 0.5;
        var k = Math.sin(mx / S * 3.1 + t * 0.21) * Math.cos(my / S * 2.7 - t * 0.17) + 0.4 * Math.sin((mx - my) / S * 6 + t * 0.35);
        if (k < -0.15) return;                       // dark here: no light gets through
        var bow = Math.sin(t * 0.7 + ph) * 0.35, dx = b[0] - a[0], dy = b[1] - a[1];
        paths[k > 0.45 ? 1 : 0].push(a[0], a[1], mx - dy * bow, my + dx * bow, b[0], b[1]);
    }
    for (var y = 0; y < rows; ++y)
        for (var x = 0; x < cols; ++x) {
            var p = P[y][x];
            if (x + 1 < cols && (x + y) % 2 === 0) edge(p, P[y][x + 1], x + y * 3);
            if (y + 1 < rows) edge(p, P[y + 1][x], x * 2 + y);
        }
    var alpha = light ? [0.06, 0.12] : [0.03, 0.065];
    ctx.lineCap = "round";
    for (var pass = 0; pass < 2; ++pass)
        for (var bk = 0; bk < 2; ++bk) {
            if (!pass && !bk) continue;              // (only the bright lines get the soft glow: lighter to draw)
            var e = paths[bk];
            ctx.beginPath();
            for (var i = 0; i < e.length; i += 6) { ctx.moveTo(e[i], e[i + 1]); ctx.quadraticCurveTo(e[i + 2], e[i + 3], e[i + 4], e[i + 5]); }
            ctx.strokeStyle = "rgba(214,255,232," + (alpha[bk] * (pass ? 1 : 0.55)).toFixed(3) + ")";
            ctx.lineWidth = cell * (pass ? 0.03 + bk * 0.018 : 0.16 + bk * 0.06);   // a soft glow, then the line
            ctx.stroke();
        }
}
function padPath(ctx, r, seed) {                     // a pad: not quite round, with its slit
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (var i = 0; i <= 40; ++i) {
        var a = 0.09 + i * (Math.PI * 2 - 0.18) / 40, rr = r * (1 + 0.022 * Math.sin(a * 5 + seed) + 0.014 * Math.sin(a * 11 + seed * 2.3));
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
}
function lilyPad(ctx, x, y, r, rot, seed, light) {
    ctx.save();
    ctx.translate(x + r * 0.2, y + r * 0.27);        // its shadow on the bottom
    ctx.rotate(rot);
    padPath(ctx, r * 1.04, seed);
    ctx.fillStyle = "rgba(0,0,0,0.2)";
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    padPath(ctx, r, seed);
    var g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0, 0, 0, r * 1.1);
    var aged = seed % 3 === 1;
    g.addColorStop(0, light ? "#5f8f4e" : "#466f3c");
    g.addColorStop(0.75, light ? "#3f6c38" : "#2b4f2b");
    g.addColorStop(1, aged ? (light ? "#7d7836" : "#5a5628") : (light ? "#35602f" : "#1f3d22"));
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    ctx.clip();
    var rm = seeded(seed * 13 + 5);                  // mottled, like a real leaf
    for (var m = 0; m < 7; ++m) glowDot(ctx, (rm() - 0.5) * r * 1.6, (rm() - 0.5) * r * 1.6, r * (0.2 + rm() * 0.35), m % 2 ? "rgb(18,34,16)" : "rgb(120,140,62)", m % 2 ? 0.18 : 0.1);
    ctx.strokeStyle = "rgba(170,210,150,0.07)";      // faint veins
    ctx.lineWidth = Math.max(0.5, r * 0.014);
    ctx.beginPath();
    for (var v = 0; v < 15; ++v) { var va = 0.35 + v * (Math.PI * 2 - 0.7) / 14; ctx.moveTo(0, 0); ctx.lineTo(Math.cos(va) * r, Math.sin(va) * r); }
    ctx.stroke();
    glowDot(ctx, -r * 0.32, -r * 0.38, r * 0.8, "#ffffff", light ? 0.13 : 0.08);   // its waxy shine
    ctx.restore();
    padPath(ctx, r, seed);                           // the rim, curled up a touch
    ctx.strokeStyle = "rgba(150,180,110,0.22)";
    ctx.lineWidth = Math.max(0.6, r * 0.03);
    ctx.stroke();
    var rb = seeded(seed + 3);                       // beads of water sitting on it
    for (var d = 0; d < 3; ++d) {
        var da = rb() * 6, dr = r * (0.25 + rb() * 0.5), dx = Math.cos(da) * dr, dy = Math.sin(da) * dr, ds = r * (0.02 + rb() * 0.02);
        ctx.fillStyle = "rgba(0,30,10,0.22)"; ctx.beginPath(); ctx.arc(dx + ds * 0.3, dy + ds * 0.3, ds, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(230,255,240,0.5)"; ctx.beginPath(); ctx.arc(dx - ds * 0.3, dy - ds * 0.3, ds * 0.45, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
}
function waterLily(ctx, x, y, fr, tipCol, rot) {     // a water lily: three rings of cupped petals
    glowDot(ctx, x + fr * 0.25, y + fr * 0.3, fr * 1.3, "#000000", 0.28);
    var layers = [[11, 1, 0.3, 0], [9, 0.8, 0.27, 0.35], [7, 0.55, 0.22, 0.7]];
    ctx.strokeStyle = "rgba(90,40,60,0.14)";
    ctx.lineWidth = Math.max(0.5, fr * 0.015);
    for (var l = 0; l < layers.length; ++l) {
        var Ly = layers[l], L = fr * Ly[1], Wd = fr * Ly[2];
        if (l) glowDot(ctx, x, y, L * 1.05, "#000000", 0.2);   // the ring above shades the one below
        var g = ctx.createRadialGradient(x, y, 0, x, y, L);
        g.addColorStop(0, "rgba(255,253,248,1)");
        g.addColorStop(0.5, mix(tipCol, "#ffffff", 0.7 - l * 0.12));
        g.addColorStop(1, mix(tipCol, "#ffffff", 0.12 + l * 0.1));
        ctx.fillStyle = g;
        for (var i = 0; i < Ly[0]; ++i) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(rot + i * Math.PI * 2 / Ly[0] + Ly[3]);
            ctx.beginPath();
            ctx.moveTo(L * 0.08, 0);
            ctx.bezierCurveTo(L * 0.3, -Wd, L * 0.8, -Wd * 0.8, L, 0);
            ctx.bezierCurveTo(L * 0.8, Wd * 0.8, L * 0.3, Wd, L * 0.08, 0);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }
    }
    glowDot(ctx, x, y, fr * 0.3, "#ffd34d", 0.5);
    ctx.fillStyle = "#e3a92c";
    ctx.beginPath(); ctx.arc(x, y, fr * 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#f8de6e";                       // the stamens
    for (var s = 0; s < 14; ++s) { var a = s * 0.449 + rot; ctx.beginPath(); ctx.arc(x + Math.cos(a) * fr * 0.16, y + Math.sin(a) * fr * 0.16, fr * 0.025, 0, Math.PI * 2); ctx.fill(); }
}
function drawFloater(ctx, o, S, petalCol) {
    var lift = o.z, sc = 1 + lift * 0.6;
    var off = S * (0.012 + lift * 0.09);             // its shadow on the bottom (far off while it's still falling)
    ctx.save();
    ctx.translate(o.x + off, o.y + off * 1.3);
    ctx.rotate(o.rot);
    ctx.fillStyle = "rgba(0,0,0," + (0.18 * (1 - lift * 0.6)).toFixed(3) + ")";
    if (o.petal) petalShape(ctx, o.size, o.size * 0.55); else leafShape(ctx, o.size, o.size * 0.32);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.rotate(o.rot);
    ctx.scale(sc, sc * (lift > 0 ? Math.max(0.15, Math.abs(Math.cos(o.flip))) : 1));   // tumbling as it falls
    if (o.petal) {
        petalShape(ctx, o.size, o.size * 0.55);
        ctx.fillStyle = petalCol;
        ctx.fill();
        ctx.fillStyle = "rgba(200,60,110,0.18)";
        ctx.beginPath(); ctx.arc(o.size * 0.08, 0, o.size * 0.12, 0, Math.PI * 2); ctx.fill();
    } else {
        leafShape(ctx, o.size, o.size * 0.32);
        ctx.fillStyle = o.col;
        ctx.fill();
        ctx.strokeStyle = "rgba(40,28,10,0.35)";      // its midrib and stem
        ctx.lineWidth = Math.max(0.6, o.size * 0.03);
        ctx.beginPath(); ctx.moveTo(-o.size * 0.62, 0); ctx.lineTo(o.size * 0.45, 0); ctx.stroke();
        glowDot(ctx, -o.size * 0.1, -o.size * 0.1, o.size * 0.4, "#ffffff", 0.12);
    }
    ctx.restore();
}
function drawBird(ctx, x, y, ang, s, open, col) {     // seen from above: a swallow
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = col;
    oval(ctx, 0, 0, s * 0.3, s * 0.085, 0); ctx.fill();
    ctx.beginPath(); ctx.arc(s * 0.28, 0, s * 0.075, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-s * 0.22, -s * 0.05); ctx.lineTo(-s * 0.56, -s * 0.13); ctx.lineTo(-s * 0.4, 0); ctx.lineTo(-s * 0.56, s * 0.13); ctx.lineTo(-s * 0.22, s * 0.05);
    ctx.fill();
    for (var side = -1; side <= 1; side += 2) {
        var span = s * 0.95 * open;
        ctx.beginPath();
        ctx.moveTo(s * 0.1, side * s * 0.05);
        ctx.quadraticCurveTo(s * 0.2, side * span * 0.6, -s * 0.22, side * span);
        ctx.quadraticCurveTo(-s * 0.04, side * span * 0.4, -s * 0.12, side * s * 0.05);
        ctx.fill();
    }
    ctx.restore();
}

function fKoi(ctx, w, h, p, light, weather, t, st) {
    var S = Math.min(w, h);
    if (!st.koi) koiStart(st, w, h);
    else if (st.koiFor !== w + "x" + h) koiRescale(st, w, h);
    var k = st.koi, rnd = Math.random;
    var dt = k.last === undefined ? 0 : Math.max(0, Math.min(0.1, t - k.last));
    k.last = t;
    var water = light ? "rgba(70,130,112," : "rgba(10,42,36,";
    var petalCol = mix(p.accent, "#ffe8ee", 0.62), lilyCol = mix(p.accent, "#ff9fc0", 0.35);

    // what's going on: rain (real or a passing shower), drips from the trees, things falling in, a bird
    var wet = weather && (weather.kind === "rain" || weather.kind === "storm") ? (weather.kind === "storm" ? 14 : 7) : 0;
    if (!k.shower && t > k.showerNext) k.shower = { t0: t, len: 25 + rnd() * 25 };
    var showerNow = 0;
    if (k.shower) {
        var sq = (t - k.shower.t0) / k.shower.len;
        if (sq > 1) { k.shower = null; k.showerNext = t + 180 + rnd() * 240; } else showerNow = Math.sin(sq * Math.PI) * 4;
    }
    var rate = Math.max(wet, showerNow), drops = rate * dt;
    while (drops > 0) { if (rnd() < drops) ripple(k, rnd() * w, rnd() * h, t, S * (0.02 + rnd() * 0.03), 1.3 + rnd() * 0.6, 0.75); drops -= 1; }
    if (t > k.drip) { ripple(k, rnd() * w, rnd() * h, t, S * 0.045, 2, 0.8); k.drip = t + 4 + rnd() * 6; }
    if (t > k.next && k.floats.length < 8) {
        var nf = newFloater(w, h, S, rnd() < 0.55, 1);
        k.floats.push(nf);
        k.next = t + 9 + rnd() * 16;
    }
    k.cur += (rnd() - 0.5) * dt * 0.2;               // the slow current that carries floating things
    for (var fi = k.floats.length - 1; fi >= 0; --fi) {
        var o = k.floats[fi];
        if (o.z > 0) {                                // still falling: tumbling and drifting on the breeze
            o.z = Math.max(0, o.z - dt * 0.28);
            o.flip += dt * (o.petal ? 5 : 3);
            o.x += Math.cos(k.cur) * S * 0.05 * dt + Math.sin(t * 1.3 + o.sway) * S * 0.04 * dt;
            o.y += Math.sin(k.cur) * S * 0.05 * dt;
            o.rot += dt * 0.8;
            if (o.z === 0) {                          // lands: a ripple, and a koi comes to look
                ripple(k, o.x, o.y, t, S * 0.07, 2.6, 1);
                var best = null, bd = S * 0.6;
                for (var q = 0; q < k.fish.length; ++q) { var fq = k.fish[q], dd = Math.hypot(fq.x - o.x, fq.y - o.y); if (dd < bd && !fq.seek && fq.mode !== "dart") { bd = dd; best = fq; } }
                if (best) best.seek = { x: o.x, y: o.y, until: t + 8, food: null };
            }
        } else {
            o.x += Math.cos(k.cur) * S * 0.006 * dt;
            o.y += Math.sin(k.cur) * S * 0.006 * dt;
            o.rot += o.vr * dt;
        }
        if (o.x < -S * 0.2 || o.y < -S * 0.2 || o.x > w + S * 0.2 || o.y > h + S * 0.2) k.floats.splice(fi, 1);
    }
    if (!k.bird && t > k.birdNext) {
        var fromLeft = rnd() < 0.5, y0 = h * (0.1 + rnd() * 0.8), y1 = h * (0.1 + rnd() * 0.8);
        k.bird = { t0: t, len: 2.6 + rnd() * 1.8, x0: fromLeft ? -S * 0.3 : w + S * 0.3, x1: fromLeft ? w + S * 0.3 : -S * 0.3, y0: y0, y1: y1, size: S * (0.07 + rnd() * 0.03) };
    }
    var bird = null;
    if (k.bird) {
        var bq = (t - k.bird.t0) / k.bird.len;
        if (bq > 1) { k.bird = null; k.birdNext = t + 45 + rnd() * 75; }
        else {
            var B = k.bird, bx = B.x0 + (B.x1 - B.x0) * bq, by = B.y0 + (B.y1 - B.y0) * bq + Math.sin(bq * Math.PI) * S * 0.08;
            bird = { x: bx, y: by, ang: Math.atan2(B.y1 - B.y0, B.x1 - B.x0), size: B.size,
                     open: Math.sin(t * 0.9 + B.t0) > -0.3 ? 0.35 + 0.65 * Math.abs(Math.cos(t * 10)) : 1 };
            scare(k, bx + S * 0.16, by + S * 0.2, S * 0.28, S, t);
        }
    }
    koiThink(k, w, h, S, t, dt);

    // the bottom: light, then shadows
    caustics(ctx, w, h, S, t, light);
    if (bird) drawBird(ctx, bird.x + S * 0.16, bird.y + S * 0.2, bird.ang, bird.size * 1.5, bird.open, "rgba(0,0,0,0.12)");
    var order = k.fish.slice().sort(function (a, b) { return b.depth - a.depth; });
    for (var a = 0; a < order.length; ++a) koiShadow(ctx, order[a], S);
    // the koi, deepest first
    for (var b = 0; b < order.length; ++b) drawKoi(ctx, order[b], S, light, water);

    // the surface: ripples (bright on the side facing the light, glinting), floating things, the pads
    var rings = k.rings;
    for (var r = rings.length - 1; r >= 0; --r) {
        var R = rings[r], rq = (t - R.t0) / R.dur;
        if (rq > 1 || rq < 0) { rings.splice(r, 1); continue; }
        for (var n = 0; n < 3; ++n) {
            var qq = rq - n * 0.13;
            if (qq <= 0) continue;
            var rad = R.max * Math.sqrt(qq) + 1, fade = Math.pow(1 - qq, 1.6) * R.str;
            ctx.lineWidth = 0.8 + (1 - qq) * 1.4;
            ctx.strokeStyle = "rgba(0,18,14," + (0.22 * fade).toFixed(3) + ")";
            ctx.beginPath(); ctx.arc(R.x, R.y, rad + ctx.lineWidth, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = "rgba(225,245,255," + ((light ? 0.4 : 0.3) * fade).toFixed(3) + ")";
            ctx.beginPath(); ctx.arc(R.x, R.y, rad, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = "rgba(255,255,255," + (0.65 * fade).toFixed(3) + ")";
            ctx.beginPath(); ctx.arc(R.x, R.y, rad, Math.PI * 1.05, Math.PI * 1.6); ctx.stroke();
            if (n === 0 && fade > 0.25) {             // glints riding the ring
                for (var gl = 0; gl < 3; ++gl) {
                    var ga = Math.PI * (1.1 + gl * 0.2) + Math.sin(t * 3 + gl + R.t0) * 0.1, gx = R.x + Math.cos(ga) * rad, gy = R.y + Math.sin(ga) * rad;
                    glowDot(ctx, gx, gy, 3 + rad * 0.06, "#ffffff", 0.5 * fade);
                }
            }
        }
    }
    for (var g2 = 0; g2 < k.glints.length; ++g2) {   // the sun glistening where the sky reflects
        var G = k.glints[g2], ga2 = Math.pow(Math.max(0, Math.sin(t * G.sp + G.ph)), 14);
        if (ga2 < 0.05) continue;
        var gx2 = G.x * w + Math.sin(t * 0.3 + G.ph) * S * 0.01, gy2 = G.y * h;
        glowDot(ctx, gx2, gy2, 4, "#ffffff", (light ? 0.6 : 0.45) * ga2);
        ctx.fillStyle = "rgba(255,255,255," + (0.8 * ga2).toFixed(3) + ")";
        ctx.fillRect(gx2 - 0.7, gy2 - 0.7, 1.4, 1.4);
    }
    for (var fl = 0; fl < k.floats.length; ++fl) if (k.floats[fl].z === 0) drawFloater(ctx, k.floats[fl], S, petalCol);
    for (var pd = 0; pd < PADS.length; ++pd) {
        var P = PADS[pd], px = P[0] * w + Math.sin(t * 0.13 + pd) * S * 0.004, py = P[1] * h + Math.cos(t * 0.11 + pd * 2) * S * 0.004;
        var pr = P[2] * S, prot = pd * 1.9 + Math.sin(t * 0.09 + pd) * 0.05;
        lilyPad(ctx, px, py, pr, prot, pd, light);
        if (P[3]) waterLily(ctx, px + pr * 0.18, py - pr * 0.08, pr * 0.46, lilyCol, pd + Math.sin(t * 0.1 + pd) * 0.03);
    }
    // still in the air: falling leaves and petals, and the bird
    for (var fa = 0; fa < k.floats.length; ++fa) if (k.floats[fa].z > 0) drawFloater(ctx, k.floats[fa], S, petalCol);
    if (bird) drawBird(ctx, bird.x, bird.y, bird.ang, bird.size, bird.open, "rgba(34,30,32,0.92)");
}

// ---- the window
function fWindow(ctx, w, h, p, light, weather, t, st) {
    var W = outside(weather), kind = W.kind, ph = W.phase;
    var S = Math.min(w, h), night = ph === "night", wind = W.wind;
    var gust = 0.6 * Math.sin(t * 0.37) + 0.4 * Math.sin(t * 1.13 + 1);
    var slant = W.hur ? 2.2 + 0.6 * gust : Math.min(0.45, wind / 90) + 0.05 * Math.sin(t * 0.4);
    if (night && (kind === "clear" || kind === "clouds")) {   // stars twinkling; now and then one falls
        twinkle(ctx, stars(st, 40, w, h * 0.6, 5), t, 0.75, "#c8d4ff");
        if (!st.ws || t > st.ws.t0 + 1.2 + st.ws.wait) st.ws = { t0: t + (st.ws ? 0 : 8), wait: 20 + Math.random() * 30, x: w * (0.1 + Math.random() * 0.6), y: h * (0.05 + Math.random() * 0.3) };
        var q0 = (t - st.ws.t0) / 0.8;
        if (q0 >= 0 && q0 <= 1) {
            var hx = st.ws.x + q0 * w * 0.25, hy = st.ws.y + q0 * h * 0.12, f0 = Math.sin(q0 * Math.PI);
            var lg = ctx.createLinearGradient(hx - w * 0.07, hy - h * 0.035, hx, hy);
            lg.addColorStop(0, "rgba(220,230,255,0)"); lg.addColorStop(1, "rgba(235,240,255," + (0.7 * f0).toFixed(3) + ")");
            ctx.strokeStyle = lg; ctx.lineWidth = 1.1;
            ctx.beginPath(); ctx.moveTo(hx - w * 0.07, hy - h * 0.035); ctx.lineTo(hx, hy); ctx.stroke();
        }
    }
    if (!night && kind === "clear") {                // the sun's rays, turning very slowly
        var lx = ph === "dawn" ? w * 0.18 : ph === "dusk" ? w * 0.82 : w * 0.78, ly = ph === "day" ? h * 0.16 : h * 0.72;
        for (var r = 0; r < 7; ++r) {
            var a = t * 0.015 + r * 0.9, len = Math.max(w, h) * 0.8, sp = 0.035 + 0.02 * Math.sin(r * 2.1);
            var rg = ctx.createRadialGradient(lx, ly, 0, lx, ly, len);
            rg.addColorStop(0, "rgba(255,248,225," + (0.03 + 0.015 * Math.sin(t * 0.3 + r)).toFixed(3) + ")"); rg.addColorStop(1, "rgba(255,248,225,0)");
            ctx.fillStyle = rg;
            ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + Math.cos(a - sp) * len, ly + Math.sin(a - sp) * len); ctx.lineTo(lx + Math.cos(a + sp) * len, ly + Math.sin(a + sp) * len); ctx.closePath(); ctx.fill();
        }
    }
    if (kind === "fog") {                            // fog drifting past
        for (var f = 0; f < 6; ++f) {
            var fx = ((t * S * (0.01 + f * 0.004) + f * w * 0.37) % (w * 1.6)) - w * 0.3, fy = h * (0.25 + f * 0.13);
            ctx.save(); ctx.translate(fx, fy); ctx.scale(1, 0.22);
            glowDot(ctx, 0, 0, w * 0.35, night ? "#4a5060" : "#e8ebef", 0.18);
            ctx.restore();
        }
    }
    if (kind === "rain" || kind === "storm") {       // rain in three depths: far ones fine and slow
        var heavy = W.hur ? 2.4 : kind === "storm" ? 1.6 : 1, rr = seeded(71), n = Math.round(w * h / 4200 * heavy);
        for (var layer = 0; layer < 3; ++layer) {
            var lw = [0.6, 0.9, 1.3][layer], la = [0.12, 0.18, 0.26][layer], spd = h * [1.1, 1.6, 2.2][layer], ln = h * [0.025, 0.04, 0.065][layer];
            ctx.strokeStyle = night ? "rgba(170,185,210," + la + ")" : "rgba(225,232,242," + la + ")";
            ctx.lineWidth = lw;
            ctx.beginPath();
            for (var i = 0; i < n / 3; ++i) {
                var x0 = rr() * w * 1.3, y = (rr() * h * 1.2 + t * spd * (0.85 + rr() * 0.3)) % (h * 1.2) - h * 0.1;
                var x = ((x0 + y * slant) % (w * 1.3)) - w * 0.15;
                ctx.moveTo(x, y); ctx.lineTo(x - ln * slant, y - ln);
            }
            ctx.stroke();
        }
    }
    if (kind === "storm") {                          // lightning: a flash across the sky, sometimes a bolt
        if (!st.bolt || t > st.bolt.t0 + 0.6 + st.bolt.wait) {
            var pts = [], bx = w * (0.15 + Math.random() * 0.7), by = 0;
            while (by < h * (0.45 + Math.random() * 0.2)) { pts.push(bx, by); bx += (Math.random() - 0.5) * S * 0.08; by += S * (0.03 + Math.random() * 0.04); }
            st.bolt = { t0: t + (st.bolt ? 0 : 3), wait: 5 + Math.random() * 12, pts: pts, shown: Math.random() < 0.55 };
        }
        var bq = t - st.bolt.t0;
        if (bq >= 0 && bq < 0.6) {
            var flash = Math.max(0, 1 - bq / 0.18) * 0.35 + (bq > 0.25 && bq < 0.35 ? 0.2 : 0);
            ctx.fillStyle = "rgba(225,232,255," + flash.toFixed(3) + ")";
            ctx.fillRect(0, 0, w, h);
            if (st.bolt.shown && bq < 0.35) {
                var B = st.bolt.pts;
                for (var pass = 0; pass < 2; ++pass) {
                    ctx.beginPath(); ctx.moveTo(B[0], B[1]);
                    for (var bi = 2; bi < B.length; bi += 2) ctx.lineTo(B[bi], B[bi + 1]);
                    ctx.strokeStyle = pass ? "rgba(255,255,255,0.95)" : "rgba(190,200,255,0.3)";
                    ctx.lineWidth = pass ? 1.4 : 6;
                    ctx.stroke();
                }
            }
        }
    }
    if (kind === "snow") {                           // snow in three depths, swaying; the near flakes soft
        var rs = seeded(73), ns = Math.round(w * h / 5000);
        for (var j = 0; j < ns; ++j) {
            var d = rs(), sz = 0.8 + d * d * 3.2, fall = h * (0.04 + d * 0.09), sx = rs() * w * 1.2;
            var yy = (rs() * h * 1.1 + t * fall) % (h * 1.1) - h * 0.05;
            var xx = ((sx + yy * slant + Math.sin(t * (0.6 + rs()) + j) * S * 0.02 * (0.5 + d)) % (w * 1.2)) - w * 0.1;
            if (sz > 3) glowDot(ctx, xx, yy, sz * 2, "#ffffff", 0.28);
            else { ctx.fillStyle = "rgba(255,255,255," + (0.45 + d * 0.4).toFixed(2) + ")"; ctx.beginPath(); ctx.arc(xx, yy, sz, 0, Math.PI * 2); ctx.fill(); }
        }
    }
    outdoors(ctx, w, h, W, t, st, gust);
}

// the field around you, moving: the grass in the wind, a tree swaying, rain rippling the puddles
function outdoors(ctx, w, h, W, t, st, gust) {
    var kind = W.kind, night = W.phase === "night", S = Math.min(w, h), month = new Date().getMonth();
    var light = night ? 0.12 : kind === "storm" ? 0.42 : kind === "rain" || kind === "fog" ? 0.6 : W.phase === "day" ? 1 : 0.62;
    var push = Math.min(1.6, W.wind / 45) * (1 + 0.5 * gust);   // how hard the wind leans on things
    var snow = kind === "snow", autumn = month >= 8 && month <= 10, bare = month === 11 || month <= 1;
    if (snow) light = Math.max(light, night ? 0.4 : 0.75);
    function lit(c, k) { return mix(c, night ? "#05070d" : "#0b0d10", 1 - Math.min(1, light * (k || 1))); }
    if (kind === "rain" || kind === "storm") {        // rain on the puddles
        if (!st.pr) st.pr = [];
        var P = puddles(w, h), want = (kind === "storm" ? 14 : 8) * (st.prDt || 0.04);
        if (Math.random() < want * 4) { var pp = P[(Math.random() * P.length) | 0], a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * 0.8;
            st.pr.push({ x: pp.x + Math.cos(a) * pp.rx * rr, y: pp.y + Math.sin(a) * pp.ry * rr, t0: t, k: pp.ry / pp.rx }); }
        for (var i = st.pr.length - 1; i >= 0; --i) {
            var R = st.pr[i], q = (t - R.t0) / 0.9;
            if (q > 1 || q < 0) { st.pr.splice(i, 1); continue; }
            ctx.strokeStyle = "rgba(230,240,255," + (0.5 * (1 - q)).toFixed(3) + ")";
            ctx.lineWidth = 0.8;
            oval(ctx, R.x, R.y, 1 + q * S * 0.025, (1 + q * S * 0.025) * Math.max(0.15, R.k * 1.5), 0);
            ctx.stroke();
        }
    }
    st.prDt = Math.max(0.01, Math.min(0.1, t - (st.prT || t))); st.prT = t;
    // the tree at the side of the field
    var th = Math.min(h * 0.62, w * 0.95), tx = w * 0.88, base = h * 1.0, sway = push * (W.hur ? 0.16 : 0.09) + Math.sin(t * 1.1) * 0.015 * (0.5 + push) + gust * 0.02 * push;
    var trunk = lit("#2b2117", 1.2);
    var rb = seeded(55), lean = sway * th;
    ctx.fillStyle = trunk;
    ctx.beginPath();
    ctx.moveTo(tx - th * 0.03, base);
    ctx.quadraticCurveTo(tx - th * 0.02 + lean * 0.2, base - th * 0.5, tx - th * 0.012 + lean * 0.6, base - th * 0.82);
    ctx.lineTo(tx + th * 0.012 + lean * 0.6, base - th * 0.82);
    ctx.quadraticCurveTo(tx + th * 0.02 + lean * 0.2, base - th * 0.5, tx + th * 0.03, base);
    ctx.closePath();
    ctx.fill();
    var ends = [];
    ctx.strokeStyle = trunk;
    ctx.lineCap = "round";
    for (var b = 0; b < 9; ++b) {                    // branches
        var by = 0.4 + rb() * 0.42, side = b % 2 ? 1 : -1, bl = th * (0.18 + rb() * 0.16);
        var bx0 = tx + lean * by * by * 0.9, by0 = base - th * by;
        var ex = bx0 + side * bl * 0.8 + lean * 0.5, ey = by0 - bl * (0.4 + rb() * 0.4) + Math.abs(lean) * 0.1;
        ctx.lineWidth = Math.max(1, th * 0.012 * (1 - by * 0.6));
        ctx.beginPath(); ctx.moveTo(bx0, by0); ctx.quadraticCurveTo((bx0 + ex) / 2, by0 - bl * 0.1, ex, ey); ctx.stroke();
        ends.push([ex, ey, bl]);
    }
    ends.push([tx + lean * 0.75, base - th * 0.9, th * 0.25]);
    if (!bare) {                                     // leaves (none in winter): dense clusters of small ones, each tone in one go
        var tones = autumn ? ["#5e2c10", "#a8561a", "#d99a32"] : ["#183012", "#2c5220", "#5f8f3c"];
        for (var tn = 0; tn < 3; ++tn) {
            ctx.fillStyle = lit(tones[tn], tn === 2 ? 0.85 : 0.7);
            ctx.globalAlpha = tn === 0 ? 0.95 : 0.85;
            var rl = seeded(90 + tn);
            ctx.beginPath();
            for (var e = 0; e < ends.length; ++e) {
                var E = ends[e], fl = Math.sin(t * 2.3 + e) * E[2] * 0.03 * (0.4 + push);
                if (tn === 0) {                       // the shaded mass of the crown behind the leaves: lumpy, not round
                    for (var lm = 0; lm < 4; ++lm) {
                        var bx2 = E[0] + fl + lean * 0.12 + (rl() - 0.5) * E[2] * 0.5, by2 = E[1] + (rl() - 0.3) * E[2] * 0.3, br2 = E[2] * (0.14 + rl() * 0.12);
                        ctx.moveTo(bx2 + br2, by2); ctx.arc(bx2, by2, br2, 0, Math.PI * 2);
                    }
                }
                for (var c = 0; c < (tn === 0 ? 30 : 46); ++c) {
                    var ang = rl() * 6.283, rad = Math.sqrt(rl()), lr = E[2] * (0.018 + rl() * 0.03);
                    var cx = E[0] + Math.cos(ang) * rad * E[2] * 0.55 + fl * (1 + rad) + lean * 0.12 - tn * E[2] * 0.08 * (W.phase === "dusk" ? -1 : 1);
                    var cy = E[1] + Math.sin(ang) * rad * E[2] * 0.4 - tn * E[2] * 0.1;
                    ctx.moveTo(cx + lr, cy);
                    ctx.arc(cx, cy, lr, 0, Math.PI * 2);
                }
            }
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    } else if (snow) {                               // bare branches holding a line of snow
        ctx.strokeStyle = "rgba(240,245,252,0.8)";
        for (var sb = 0; sb < ends.length - 1; ++sb) { ctx.lineWidth = Math.max(1, th * 0.006); ctx.beginPath(); ctx.moveTo(ends[sb][0] - ends[sb][2] * 0.3, ends[sb][1] - 1); ctx.lineTo(ends[sb][0], ends[sb][1] - 1.5); ctx.stroke(); }
    }
    // the grass in front of you, leaning and rippling in the wind (flattened in a hurricane)
    var rg = seeded(31), n = Math.round(w / (snow ? 8 : 2.2)), cols = snow ? ["#c9d3df", "#e7ecf2"] : autumn ? ["#5e5a2a", "#8a7d3a"] : ["#2f4a22", "#58783a"];
    for (var layer = 0; layer < 2; ++layer) {
        ctx.strokeStyle = lit(cols[layer], layer ? 1 : 0.8);
        ctx.lineWidth = layer ? 1.4 : 1.1;
        ctx.beginPath();
        for (var g = 0; g < n / 2; ++g) {
            var gx = rg() * w * 1.1 - w * 0.05, gh = h * (0.03 + rg() * 0.06) * (layer ? 1.2 : 0.9), gy = h + 2;
            var bend = (push * 0.9 + Math.sin(t * (1.6 + push) + gx * 0.02) * (0.12 + push * 0.25)) * (0.6 + rg() * 0.6);
            bend = Math.min(W.hur ? 1.5 : 1.1, bend);
            var tipx = gx + Math.sin(bend) * gh, tipy = gy - Math.cos(bend) * gh;
            ctx.moveTo(gx, gy); ctx.quadraticCurveTo(gx + Math.sin(bend) * gh * 0.2, gy - gh * 0.55, tipx, tipy);
        }
        ctx.stroke();
    }
    if (W.hur) {                                      // a hurricane: torn leaves and twigs flying past
        var rd = seeded(13);
        ctx.fillStyle = lit(autumn ? "#8a5a2b" : "#3f5a2a");
        for (var d = 0; d < 26; ++d) {
            var sp = w * (1.2 + rd() * 1.4), dx = (rd() * w * 1.4 + t * sp) % (w * 1.4) - w * 0.2, dy = h * (0.2 + rd() * 0.75) + Math.sin(t * 3 + d) * h * 0.03;
            ctx.save(); ctx.translate(dx, dy); ctx.rotate(t * (4 + d % 5) + d); leafShape(ctx, 6 + rd() * 6, 2.2); ctx.fill(); ctx.restore();
        }
    }
}

// =============================================================================================
// the weather landing on Astra itself (the Window theme): weatherFx(ctx, w, h, weather, t, st,
// blocks) draws on a see-through layer ABOVE the page; blocks are the cards: [{x, y, w, h, key}]
// in the layer's pixels. Snow settles on the cards' tops and builds up (and melts away once it
// stops), rain splashes on them and gathers into drops that drip off their bottom edges, leaves
// blow about on the wind and rest on them for a while before sliding off. A small physics engine:
// gravity, wind and gusts, drag, landing, piling up, sliding.
// =============================================================================================
var FX_COL = 4;                                      // a pile of snow is kept in columns this wide
function weatherFx(ctx, w, h, weather, t, st, blocks) {
    clear(ctx, w, h);
    if (w <= 0 || h <= 0) return;
    weather = weather || {};
    blocks = blocks || [];
    var kind = weather.kind || "clear", fx = st.fx || (st.fx = { parts: [], piles: {}, drips: [], wet: {}, last: t, seen: {} });
    var dt = Math.max(0, Math.min(0.06, t - fx.last)); fx.last = t;
    var windKmh = Math.max(0, +weather.wind || 6), gust = 0.6 * Math.sin(t * 0.37) + 0.4 * Math.sin(t * 1.13 + 1);
    var wind = windKmh * 2.2 * (1 + 0.5 * gust);     // pixels a second, sideways
    var month = new Date().getMonth(), autumn = month >= 8 && month <= 10;
    var snowing = kind === "snow", raining = kind === "rain" || kind === "storm";
    var leafy = !snowing && kind !== "fog" && (windKmh > 22 || autumn);
    var area = w * h / 1e5, rnd = Math.random, parts = fx.parts;
    var byKey = {};
    for (var b0 = 0; b0 < blocks.length; ++b0) { byKey[blocks[b0].key] = blocks[b0]; fx.seen[blocks[b0].key] = t; }
    // new snowflakes, raindrops and leaves, coming in from the top (and the windward side)
    var want = snowing ? 9 * area : raining ? (kind === "storm" ? 48 : 30) * area : 0;
    var cap = snowing ? 240 : 300;
    fx.acc = (fx.acc || 0) + want * dt;
    while (fx.acc >= 1) {
        fx.acc -= 1;
        if (parts.length >= cap) continue;
        var sx = rnd() * (w + Math.abs(wind) * 2) - (wind > 0 ? wind * 2 : 0);
        if (snowing) parts.push({ k: "s", x: sx, y: -6, vx: 0, vy: 30, r: 1 + rnd() * 1.8, ph: rnd() * 6.3 });
        else parts.push({ k: "r", x: sx, y: -20 - rnd() * 40, vx: wind * 1.1, vy: 700 + rnd() * 250, r: 1 });
    }
    if (leafy && rnd() < dt * (windKmh > 30 ? 0.9 : 0.3)) {
        var count = 0;
        for (var c0 = 0; c0 < parts.length; ++c0) if (parts[c0].k === "l") ++count;
        if (count < 8) parts.push({ k: "l", x: wind >= 0 ? -20 : w + 20, y: rnd() * h * 0.6, vx: wind, vy: 10, r: 6 + rnd() * 5, ph: rnd() * 6.3,
                                    rot: rnd() * 6.3, vr: (rnd() - 0.5) * 4, col: autumn ? LEAF_TONES[1 + ((rnd() * 4) | 0)] : LEAF_TONES[0], rest: null });
    }
    function surface(b, x) {                         // the top of a card here, snow included
        var pile = fx.piles[b.key];
        if (!pile) return b.y;
        var i = Math.floor((x - b.x) / FX_COL);
        return b.y - (pile.cols[i] || 0);
    }
    function hit(x, y0, y1) {                        // the card a falling thing lands on between y0 and y1
        for (var i = 0; i < blocks.length; ++i) {
            var b = blocks[i];
            if (x < b.x + 6 || x > b.x + b.w - 6) continue;
            var top = surface(b, x);
            if (y0 <= top && y1 >= top) return b;
        }
        return null;
    }
    function pileOn(b, x, amount) {
        var pile = fx.piles[b.key], n = Math.max(1, Math.ceil(b.w / FX_COL));
        if (!pile || pile.cols.length !== n) pile = fx.piles[b.key] = { cols: pile && pile.cols.length ? resample(pile.cols, n) : new Array(n).fill(0) };
        var i = Math.max(0, Math.min(n - 1, Math.floor((x - b.x) / FX_COL))), max = Math.min(16, b.h * 0.3);
        var edge = Math.min(i, n - 1 - i) * FX_COL;      // less settles near the rounded corners
        pile.cols[i] = Math.min(max * Math.min(1, edge / 14 + 0.15), pile.cols[i] + amount);
        for (var pass = 0; pass < 2; ++pass)          // it slumps: no column much taller than its neighbours
            for (var j = Math.max(0, i - 3); j <= Math.min(n - 2, i + 3); ++j) {
                var dif = pile.cols[j] - pile.cols[j + 1];
                if (Math.abs(dif) > 1.6) { var mv = (Math.abs(dif) - 1.6) / 2 * (dif > 0 ? 1 : -1); pile.cols[j] -= mv; pile.cols[j + 1] += mv; }
            }
    }
    function splash(x, y, n, col) {
        for (var i = 0; i < n; ++i) parts.push({ k: "p", x: x, y: y - 1, vx: (rnd() - 0.5) * 120 + wind * 0.2, vy: -60 - rnd() * 110, r: 0.8 + rnd() * 0.7, life: 0.3 + rnd() * 0.2, col: col });
    }
    for (var i = parts.length - 1; i >= 0; --i) {
        var q = parts[i], y0 = q.y, dead = false;
        if (q.k === "s") {                            // snow: drifts down, sways, blown by the wind
            q.vy += (28 + q.r * 14 - q.vy) * Math.min(1, dt * 2);
            q.vx += (wind * 0.7 + Math.sin(t * 1.4 + q.ph) * 14 - q.vx) * Math.min(1, dt * 1.5);
            q.x += q.vx * dt; q.y += q.vy * dt;
            var bs = hit(q.x, y0, q.y);
            if (bs) { pileOn(bs, q.x, q.r * 0.55); dead = true; }
        } else if (q.k === "r") {                     // rain: fast, slanted by the wind
            q.x += q.vx * dt; q.y += q.vy * dt;
            var br = hit(q.x, y0, q.y);
            if (br) {
                splash(q.x, surface(br, q.x), 2, "r");
                fx.wet[br.key] = Math.min(1, (fx.wet[br.key] || 0) + 0.02);
                if (rnd() < 0.06 && fx.drips.length < 40) fx.drips.push({ key: br.key, u: Math.max(0.04, Math.min(0.96, (q.x - br.x) / br.w + (rnd() - 0.5) * 0.1)), size: 0, grow: 0.25 + rnd() * 0.5 });
                dead = true;
            }
        } else if (q.k === "d") {                     // a drop that's let go of a card's edge
            q.vy += 1300 * dt; q.x += wind * 0.05 * dt; q.y += q.vy * dt;
            var bd = hit(q.x, y0, q.y);
            if (bd) { splash(q.x, surface(bd, q.x), 3, "r"); dead = true; }
        } else if (q.k === "p") {                     // splash droplets
            q.vy += 900 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.life -= dt;
            if (q.life <= 0) dead = true;
        } else if (q.k === "l") {                     // a leaf: tumbles, flutters, rides the gusts
            if (q.rest) {
                var bl = byKey[q.rest.key];
                if (!bl || t > q.rest.until || q.rest.u < 0 || q.rest.u > 1) { q.rest = null; q.vy = -20 - rnd() * 30; q.vx = wind * 1.3 + (rnd() - 0.5) * 30; }
                else {
                    q.rest.u += wind * 0.08 * dt / bl.w * (0.5 + gust);   // edging along in the wind
                    q.x = bl.x + q.rest.u * bl.w; q.y = surface(bl, q.x) - 1.5;
                    q.rot += (0 - Math.sin(q.rot) * 0.4) * dt;
                }
            } else {
                q.vx += (wind * 1.4 - q.vx) * Math.min(1, dt * 1.2);
                q.vy += (34 + Math.sin(t * 3 + q.ph) * 40 - q.vy) * Math.min(1, dt * 2.5);
                q.rot += q.vr * dt; q.ph += dt * 3;
                q.x += q.vx * dt; q.y += q.vy * dt;
                var bL = q.vy > 0 ? hit(q.x, y0, q.y) : null;
                if (bL && rnd() < 0.7) q.rest = { key: bL.key, u: (q.x - bL.x) / bL.w, until: t + 4 + rnd() * 9 };
            }
            if (q.x < -40 || q.x > w + 40) dead = true;
        }
        if (q.y > h + 30 || q.x < -w * 0.5 || q.x > w * 1.5) dead = true;
        if (dead) parts.splice(i, 1);
    }
    // drips: gathering on a card's bottom edge, then letting go
    for (var di = fx.drips.length - 1; di >= 0; --di) {
        var D = fx.drips[di], bdp = byKey[D.key];
        if (!bdp) { if (!fx.seen[D.key] || t - fx.seen[D.key] > 5) fx.drips.splice(di, 1); continue; }
        D.size += D.grow * dt;
        if (D.size >= 1) { parts.push({ k: "d", x: bdp.x + D.u * bdp.w, y: bdp.y + bdp.h + 3, vx: 0, vy: 30, r: 1.6 }); fx.drips.splice(di, 1); }
    }
    // the piles melt once it stops snowing (slowly), and the cards dry off
    for (var key in fx.piles) {
        var P = fx.piles[key], any = false;
        for (var ci = 0; ci < P.cols.length; ++ci) { if (P.cols[ci] > 0) { P.cols[ci] = Math.max(0, P.cols[ci] - dt * (snowing ? 0.02 : 0.25)); any = true; } }
        if (!any || (fx.seen[key] !== undefined && t - fx.seen[key] > 30)) delete fx.piles[key];
    }
    for (var wk in fx.wet) { fx.wet[wk] = Math.max(0, fx.wet[wk] - dt * (raining ? 0.03 : 0.08)); if (!fx.wet[wk]) delete fx.wet[wk]; }

    // ---- drawing
    for (var bi = 0; bi < blocks.length; ++bi) {
        var B = blocks[bi], wet = fx.wet[B.key] || 0;
        if (wet > 0.02) {                            // a wet sheen along the top edge
            var sh = ctx.createLinearGradient(0, B.y, 0, B.y + 6);
            sh.addColorStop(0, "rgba(220,235,255," + (0.35 * wet).toFixed(3) + ")"); sh.addColorStop(1, "rgba(220,235,255,0)");
            ctx.fillStyle = sh;
            ctx.fillRect(B.x + 10, B.y, B.w - 20, 6);
        }
        var pl = fx.piles[B.key];
        if (pl) {                                    // the snow on it
            ctx.beginPath();
            ctx.moveTo(B.x + 2, B.y + 1.5);
            for (var c = 0; c < pl.cols.length; ++c) {
                var cx = B.x + (c + 0.5) * FX_COL, hgt = pl.cols[c];
                var nb = (pl.cols[Math.max(0, c - 1)] + hgt * 2 + pl.cols[Math.min(pl.cols.length - 1, c + 1)]) / 4;
                ctx.lineTo(Math.min(B.x + B.w - 2, cx), B.y - nb + 1);
            }
            ctx.lineTo(B.x + B.w - 2, B.y + 1.5);
            ctx.closePath();
            var sg = ctx.createLinearGradient(0, B.y - 16, 0, B.y + 2);
            sg.addColorStop(0, "#ffffff"); sg.addColorStop(1, "#d8e2ee");
            ctx.fillStyle = sg;
            ctx.fill();
            ctx.strokeStyle = "rgba(255,255,255,0.9)";
            ctx.lineWidth = 0.8;
            ctx.stroke();
        }
    }
    for (var dj = 0; dj < fx.drips.length; ++dj) {    // the drops hanging off the bottom edges
        var Dj = fx.drips[dj], bb = byKey[Dj.key];
        if (!bb) continue;
        var dx = bb.x + Dj.u * bb.w, dy = bb.y + bb.h, dr = 0.6 + Dj.size * 1.8;
        ctx.fillStyle = "rgba(200,220,245,0.6)";
        ctx.beginPath();
        ctx.moveTo(dx - dr * 0.6, dy);
        ctx.quadraticCurveTo(dx - dr, dy + dr * (1.2 + Dj.size), dx, dy + dr * (1.5 + Dj.size));
        ctx.quadraticCurveTo(dx + dr, dy + dr * (1.2 + Dj.size), dx + dr * 0.6, dy);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.8)";
        ctx.fillRect(dx - dr * 0.3, dy + dr * (0.8 + Dj.size), 1, 1);
    }
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(215,228,245,0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var ri = 0; ri < parts.length; ++ri) {        // rain, as short streaks
        var R = parts[ri];
        if (R.k === "r") { ctx.moveTo(R.x, R.y); ctx.lineTo(R.x - R.vx * 0.018, R.y - R.vy * 0.018); }
    }
    ctx.stroke();
    for (var pi = 0; pi < parts.length; ++pi) {
        var Q = parts[pi];
        if (Q.k === "s") { ctx.fillStyle = "rgba(255,255,255,0.88)"; ctx.beginPath(); ctx.arc(Q.x, Q.y, Q.r, 0, Math.PI * 2); ctx.fill(); }
        else if (Q.k === "p" || Q.k === "d") { ctx.fillStyle = "rgba(215,230,250," + (Q.k === "d" ? 0.8 : 0.6 * Math.min(1, Q.life * 4)).toFixed(2) + ")"; ctx.beginPath(); ctx.arc(Q.x, Q.y, Q.r, 0, Math.PI * 2); ctx.fill(); }
        else if (Q.k === "l") {
            ctx.save();
            ctx.translate(Q.x, Q.y);
            ctx.rotate(Q.rot);
            ctx.scale(1, Q.rest ? 0.9 : Math.max(0.2, Math.abs(Math.cos(Q.ph))));
            leafShape(ctx, Q.r * 2, Q.r * 0.7);
            ctx.fillStyle = Q.col;
            ctx.fill();
            ctx.strokeStyle = "rgba(40,25,10,0.4)";
            ctx.lineWidth = 0.7;
            ctx.beginPath(); ctx.moveTo(-Q.r * 1.25, 0); ctx.lineTo(Q.r, 0); ctx.stroke();
            ctx.restore();
        }
    }
}
function resample(cols, n) {
    var out = [];
    for (var i = 0; i < n; ++i) out.push(cols[Math.min(cols.length - 1, Math.floor(i * cols.length / n))] || 0);
    return out;
}

// the weather code from open-meteo.com -> what the window shows (same as core/weather.py)
function weatherKind(code) {
    code = +code;
    if (code === 0 || code === 1) return "clear";
    if (code === 2 || code === 3) return "clouds";
    if (code === 45 || code === 48) return "fog";
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
    if (code >= 95) return "storm";
    if (code >= 51) return "rain";
    return "clouds";
}
// (still used by older callers: rain / snow as a tile -- frame() draws them now)
function weatherTile(ctx, w, h, kind) { clear(ctx, w, h); }

return { NAMES: NAMES, paint: paint, frame: frame, weatherFx: weatherFx };
})();
