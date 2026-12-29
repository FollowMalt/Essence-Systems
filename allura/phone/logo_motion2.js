

(function (root) {
  if (window.__alluraOnce && window.__alluraOnce("logo_motion2.js")) return;
  "use strict";
  const ART = { w: 768, h: 512, cx: 372, cy: 280 };
  const BOX = 860, REACH = 430, TURN = 2.8;

  const VERT = "attribute vec2 a;varying vec2 uv;void main(){uv=a*0.5+0.5;uv.y=1.0-uv.y;gl_Position=vec4(a,0.,1.);}";
  const FRAG = `
precision highp float;
varying vec2 uv;
uniform sampler2D tex;
uniform float spin, lag, pop, strand;
const vec2 ART = vec2(${ART.w}.0, ${ART.h}.0);
const vec2 C = vec2(${ART.cx}.0, ${ART.cy}.0);
const float BOX = ${BOX}.0, REACH = ${REACH}.0;
const float A0 = -2.88, A1 = -0.56, R_IN = 168.0;
vec2 rot(vec2 v, float a){ float c=cos(a), s=sin(a); return vec2(c*v.x - s*v.y, s*v.x + c*v.y); }
float edge(vec2 q){ return smoothstep(0.0, 40.0, q.x) * smoothstep(0.0, 40.0, ART.x - q.x) * smoothstep(0.0, 40.0, q.y)
                         * smoothstep(0.0, 40.0, ART.y - q.y); }
void main(){
  vec2 d = (uv - 0.5) * BOX;
  d /= mix(0.35, 1.0, pop);
  float r = length(d);
  float t = clamp(r / REACH, 0.0, 1.0);
  float a = spin - lag * pow(t, 1.4);
  vec2 q = C + rot(d, -a);
  vec4 col = texture2D(tex, clamp(q, vec2(0.5), ART - 0.5) / ART) * edge(q);
  vec2 dq = q - C;
  float ang = atan(dq.y, dq.x);
  float inSector = smoothstep(A0 - 0.12, A0, ang) * (1.0 - smoothstep(A1, A1 + 0.12, ang)) * smoothstep(R_IN - 14.0, R_IN, length(dq));
  float cutAt = mix(A0, A1 + 0.15, strand);
  float hide = inSector * smoothstep(cutAt - 0.08, cutAt + 0.08, ang);
  float vignette = 1.0 - smoothstep(0.86, 1.0, length(uv - 0.5) * 2.0);
  gl_FragColor = col * (1.0 - hide) * vignette * smoothstep(0.0, 0.35, pop);   // premultiplied
}`;

  const backOut = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  const inOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

  function Seq() {
    this.phase = "intro"; this.t = 0; this.pt = 0; this.spin = 0; this.lag = 0; this.v = 0; this.pop = 0; this.strand = 1;
    this.from = 0; this.to = 0; this.st = 0; this.onDone = null; this.wantFinish = false;
  }
  Seq.prototype.step = function (dt) {
    dt = Math.min(dt, 0.05);
    this.t += dt; this.pt += dt;
    if (this.phase === "intro") {
      this.pop = Math.min(1, backOut(Math.min(1, this.pt / 0.7)));
      if (this.pt >= 0.7) { this.pop = 1; this.phase = "retract"; this.pt = 0; }
    } else if (this.phase === "retract") {
      this.strand = 1 - inOut(Math.min(1, this.pt / 0.65));
      if (this.pt >= 0.65) { this.strand = 0; this.phase = "spin"; this.pt = 0; if (this.wantFinish) this.settle(this.onDone); }
    } else if (this.phase === "spin") {
      const surge = Math.sin(2 * Math.PI * this.t / 3.0);
      this.spin += (2 * Math.PI / TURN) * (1 + 0.35 * surge) * dt;
      const target = 1.15 + 0.4 * surge;
      this.v += (-14 * (this.lag - target) - 4.5 * this.v) * dt;
      this.lag += this.v * dt;
    } else if (this.phase === "settle") {
      this.st = Math.min(1, this.st + dt / 1.6);
      const e = 1 - Math.pow(1 - this.st, 3);
      this.spin = this.from + (this.to - this.from) * e;
      this.v += (-26 * this.lag - 3.2 * this.v) * dt;
      this.lag += this.v * dt;
      if (this.st >= 1 && Math.abs(this.lag) < 0.02 && Math.abs(this.v) < 0.1) {
        this.lag = 0; this.spin = this.to; this.phase = "regrow"; this.pt = 0;
      }
    } else if (this.phase === "regrow") {
      this.strand = 1 - Math.pow(1 - Math.min(1, this.pt / 0.6), 3);
      if (this.pt >= 0.6) { this.strand = 1; this.phase = "outro"; this.pt = 0; }
    } else if (this.phase === "outro") {
      if (this.pt >= 0.2) { this.phase = "done"; const cb = this.onDone; this.onDone = null; if (cb) cb(); }
    }
  };
  Seq.prototype.settle = function (cb) {
    if (["done", "settle", "regrow", "outro"].includes(this.phase)) { if (cb && this.phase === "done") cb(); else this.onDone = cb || this.onDone; return; }
    this.onDone = cb;
    if (this.phase === "intro" || this.phase === "retract") { this.wantFinish = true; return; }
    this.from = this.spin;
    this.to = Math.ceil((this.spin + 0.6) / (2 * Math.PI)) * 2 * Math.PI;
    this.st = 0;
    this.phase = "settle";
  };

  function start(canvas, src, opts) {
    opts = opts || {};
    const gl = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true });
    if (!gl) return null;
    function sh(type, code) { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog); gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a"); gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = n => gl.getUniformLocation(prog, n);
    const tex = gl.createTexture();
    const s = new Seq();
    if (opts.still) { s.pop = 1; s.phase = "spin"; s.lag = 0; s.strand = 1; }
    let raf = 0, last = 0, ready = false;
    const img = new Image();
    img.onload = () => {

      let pixels = img;
      if (/\.svg(\?|$)/i.test(src)) {
        pixels = document.createElement("canvas"); pixels.width = ART.w; pixels.height = ART.h;
        pixels.getContext("2d").drawImage(img, 0, 0, ART.w, ART.h);
      }
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      ready = true; draw();
      if (!opts.still) raf = requestAnimationFrame(frame);
    };
    img.src = src;
    function draw() {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(U("spin"), s.spin); gl.uniform1f(U("lag"), s.lag); gl.uniform1f(U("pop"), s.pop);
      gl.uniform1f(U("strand"), s.strand);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    function frame(now) {
      const dt = last ? (now - last) / 1000 : 0.016; last = now;
      s.step(dt); draw();
      if (s.phase !== "done") raf = requestAnimationFrame(frame);
    }
    return {
      stop() { cancelAnimationFrame(raf); raf = 0; },
      settle(cb) { if (opts.still || !ready) { if (cb) cb(); return; } s.settle(cb); },
      ready: () => ready,
    };
  }

  root.AlluraLogoMotion2 = { ART, BOX, start };
})(typeof window !== "undefined" ? window : this);
