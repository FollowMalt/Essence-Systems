

(function (root) {
  if (window.__alluraOnce && window.__alluraOnce("logo_motion.js")) return;
  "use strict";
  const ART = { w: 768, h: 512, cx: 372, cy: 280, r: 232,
                root: [455, 392], tip: [668, 436],
                stars: [[568, 231, 34], [594, 286, 19], [524, 292, 9]] };
  const MOTION = { turnSeconds: 4.2, surge: 0.35, surgeSeconds: 3.4,
                   core0: 0.36, core1: 0.56,
                   drag: 0.55,
                   tailK: 22, tailDamp: 3.6,
                   starK: 8, starDamp: 2.6, starFollow: 1.0 };

  const VERT = "attribute vec2 a;varying vec2 uv;void main(){uv=a*0.5+0.5;uv.y=1.0-uv.y;gl_Position=vec4(a,0.,1.);}";
  const FRAG = `
precision highp float;
varying vec2 uv;
uniform sampler2D tex;
uniform float bend;
uniform vec2 starOff;
const vec2 SIZE = vec2(${ART.w}.0, ${ART.h}.0);
const vec2 C = vec2(${ART.cx}.0, ${ART.cy}.0);
const float R = ${ART.r}.0;
const vec2 ROOT = vec2(${ART.root[0]}.0, ${ART.root[1]}.0);
const vec2 TIP = vec2(${ART.tip[0]}.0, ${ART.tip[1]}.0);
const vec3 S0 = vec3(${ART.stars[0].join(".0,")}.0);
const vec3 S1 = vec3(${ART.stars[1].join(".0,")}.0);
const vec3 S2 = vec3(${ART.stars[2].join(".0,")}.0);
const float CORE0 = ${MOTION.core0} * R, CORE1 = ${MOTION.core1} * R;
uniform float spin;
vec2 rot(vec2 v, float a){ float c=cos(a), s=sin(a); return vec2(c*v.x - s*v.y, s*v.x + c*v.y); }
float g(vec2 p, vec3 s){ vec2 d = p - s.xy; return exp(-dot(d,d) / (2.0 * pow(s.z * 1.9, 2.0))); }
float edge(vec2 p){ return smoothstep(0.0, 80.0, p.x) * smoothstep(0.0, 60.0, SIZE.x - p.x) * smoothstep(0.0, 120.0, p.y) * smoothstep(0.0, 64.0, SIZE.y - p.y); }
vec4 tex2(vec2 p){ return texture2D(tex, clamp(p, vec2(0.5), SIZE - 0.5) / SIZE) * edge(p); }   // premultiplied
void main(){
  vec2 p = uv * SIZE;
  // stars: carried by the tail's motion (a smooth warp, no seams)
  float sm = max(max(g(p, S0), g(p, S1)), g(p, S2));
  p -= starOff * sm;
  // tail: bends around its root; the further along, the more it swings
  vec2 ax = TIP - ROOT; float L = length(ax);
  float along = dot(p - ROOT, ax) / (L * L);
  float tailW = smoothstep(0.0, 1.0, along) * smoothstep(${ART.root[0] - 40}.0, ${ART.root[0] + 30}.0, p.x)
                * smoothstep(${ART.root[1] - 50}.0, ${ART.root[1] - 10}.0, p.y);
  p = ROOT + rot(p - ROOT, -bend * tailW * tailW);
  // the centre of the spiral turns clockwise (screen y points down, so a positive angle is clockwise)
  float r = length(p - C);
  float core = (1.0 - smoothstep(CORE0, CORE1, r)) * (1.0 - sm) * (1.0 - tailW);
  vec4 still = tex2(p);
  vec4 turned = tex2(C + rot(p - C, -spin));
  vec4 col = mix(still, turned, core);
  gl_FragColor = col * edge(uv * SIZE);      // premultiplied; the glow fades out before the canvas edge
}`;

  function Springs() {
    this.bend = 0; this.v = 0; this.sx = 0; this.sy = 0; this.svx = 0; this.svy = 0; this.t = 0; this.spin = 0;
  }
  Springs.prototype.step = function (dt) {
    const M = MOTION;
    this.t += dt;

    const surge = Math.sin(2 * Math.PI * this.t / M.surgeSeconds) + 0.4 * Math.sin(2 * Math.PI * this.t / (M.surgeSeconds * 0.43));
    const omega = (2 * Math.PI / M.turnSeconds) * (1 + M.surge * surge);
    this.spin = (this.spin + omega * dt) % (2 * Math.PI);
    const target = M.drag * surge * 0.22;
    this.v += (-M.tailK * (this.bend - target) - M.tailDamp * this.v) * dt;
    this.bend += this.v * dt;

    const ax = ART.tip[0] - ART.root[0], ay = ART.tip[1] - ART.root[1];
    const c = Math.cos(this.bend), s = Math.sin(this.bend);
    const tx = (c * ax - s * ay) - ax, ty = (s * ax + c * ay) - ay;
    this.svx += (-M.starK * (this.sx - tx * M.starFollow) - M.starDamp * this.svx) * dt;
    this.svy += (-M.starK * (this.sy - ty * M.starFollow) - M.starDamp * this.svy) * dt;
    this.sx += this.svx * dt; this.sy += this.svy * dt;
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
    const springs = new Springs();
    let raf = 0, last = 0, ready = false, t0 = 0;
    const img = new Image();
    img.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      ready = true; draw(opts.still ? 0 : (opts.at || 0));
      if (!opts.still && opts.at == null) raf = requestAnimationFrame(frame);
    };
    img.src = src;
    function draw(t) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(U("spin"), springs.spin); gl.uniform1f(U("bend"), springs.bend);
      gl.uniform2f(U("starOff"), springs.sx, springs.sy);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    function frame(now) {
      if (!t0) t0 = now;
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now;
      springs.step(dt);
      draw((now - t0) / 1000);
      raf = requestAnimationFrame(frame);
    }
    return {
      stop() { cancelAnimationFrame(raf); raf = 0; },

      seek(t) { const s2 = new Springs(); for (let x = 0; x < t; x += 1 / 60) s2.step(1 / 60); Object.assign(springs, s2);
                if (ready) draw(t); },
      ready: () => ready,
    };
  }

  root.AlluraLogoMotion = { ART, MOTION, start };
})(typeof window !== "undefined" ? window : this);
