// Decorative layer: the page is complete without it. Thousands of dots assemble the hero name, then
// re-form into a drawing for each section as it scrolls into view. Physics runs on the GPU with
// WebGL2 transform feedback; the loop sleeps once the dots settle and wakes on scroll, pointer or resize.
(() => {
  const root = document.documentElement;
  const canvas = document.getElementById("field");
  const showPlainText = () => root.classList.remove("gl", "gl-live");

  const gl = canvas.getContext("webgl2", { antialias: false, premultipliedAlpha: true, alpha: true });
  if (!gl) {
    showPlainText();
    return;
  }

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const mobile = () => innerWidth < 820;
  const N = mobile() ? 13000 : 24000;
  const SCENE_SETTLE_MS = reduce ? 150 : 3200;
  const NUDGE_MS = reduce ? 250 : 1500;
  const LIFE_STEP_MS = 170;
  // About fifty seconds of the glider gun per visit; then it holds still so the loop can sleep.
  const LIFE_GENERATIONS = 300;

  const prand = new Float32Array(N), pr1 = new Float32Array(N), pr2 = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    prand[i] = Math.random();
    pr1[i] = Math.random();
    pr2[i] = Math.random();
  }

  // ---------- shaders ----------
  const VS_UPDATE = `#version 300 es
  precision highp float;
  layout(location=0) in vec4 aState;
  layout(location=1) in vec4 aTarget;
  uniform vec2 uCenter; uniform float uFit;
  uniform vec2 uMouse; uniform float uMouseOn;
  uniform float uTime, uDt, uSince, uKick, uSnap, uStiff;
  out vec4 vState;
  float h(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    vec2 p = aState.xy, v = aState.zw;
    float r = aTarget.w;
    vec2 tgt = uCenter + aTarget.xy * uFit;
    if (uSnap > 0.5) { vState = vec4(tgt, 0.0, 0.0); return; }
    float delay = r * 0.6;
    float ramp = smoothstep(delay, delay + 0.5, uSince);
    float K = mix(34.0, 78.0, h(r * 17.0)) * ramp * uStiff;
    float C = 2.0 * sqrt(max(K, 1.0)) * (uStiff > 1.5 ? 1.0 : 0.62) + 2.4;
    vec2 a = (tgt - p) * K - v * C;
    a += vec2(sin(uTime * 1.7 + r * 91.0), cos(uTime * 1.3 + r * 57.0)) * 26.0;
    vec2 d = p - uMouse; float dist = length(d);
    float R = 96.0;
    if (uMouseOn > 0.5 && dist < R) a += (d / max(dist, 0.001)) * 11000.0 * pow(1.0 - dist / R, 2.0);
    if (uKick > 0.0) { float ang = h(r * 131.0) * 6.2832; v += vec2(cos(ang), sin(ang)) * uKick * (0.3 + h(r * 7.0)); }
    v += a * uDt; p += v * uDt;
    vState = vec4(p, v);
  }`;
  const FS_NULL = `#version 300 es
  precision mediump float; out vec4 o; void main() { o = vec4(0.0); }`;
  // aTarget.z flags a dot: 0 ink, 1 blue, 2 faint ink, 3 hidden, 4 a dead Game of Life cell.
  const VS_DRAW = `#version 300 es
  precision highp float;
  layout(location=0) in vec4 aState;
  layout(location=1) in vec4 aTarget;
  uniform vec2 uView; uniform float uDpr, uSize;
  out float vFlag; out float vSpeed;
  void main() {
    vec2 p = aState.xy;
    gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0);
    gl_PointSize = uSize * (0.78 + 0.5 * fract(aTarget.w * 7.31)) * uDpr;
    vFlag = aTarget.z; vSpeed = length(aState.zw);
  }`;
  const FS_DRAW = `#version 300 es
  precision mediump float;
  in float vFlag; in float vSpeed; out vec4 o;
  uniform vec3 uInk, uBlue;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float edge = 1.0 - smoothstep(0.3, 0.5, d);
    vec3 col = uInk; float al = 0.9;
    if (vFlag > 0.5 && vFlag < 1.5) { col = uBlue; al = 0.95; }
    else if (vFlag > 1.5 && vFlag < 2.5) al = 0.26;
    else if (vFlag > 2.5 && vFlag < 3.5) al = 0.0;
    else if (vFlag > 3.5) al = 0.022;
    if (vFlag < 0.5) col = mix(col, uBlue, clamp(vSpeed / 700.0, 0.0, 0.7));
    al *= edge;
    if (al < 0.002) discard;
    o = vec4(col * al, al);
  }`;

  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const program = (vs, fs, varyings) => {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    if (varyings) gl.transformFeedbackVaryings(p, varyings, gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const name = gl.getActiveUniform(p, i).name;
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  };

  let upd, drw;
  try {
    upd = program(VS_UPDATE, FS_NULL, ["vState"]);
    drw = program(VS_DRAW, FS_DRAW);
  } catch (e) {
    showPlainText();
    console.warn(e);
    return;
  }

  // ---------- buffers: two state buffers ping-pong through transform feedback ----------
  const init = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    init[i * 4] = Math.random() * innerWidth;
    init[i * 4 + 1] = Math.random() * innerHeight;
  }
  const state = [gl.createBuffer(), gl.createBuffer()];
  for (const b of state) {
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, init, gl.DYNAMIC_COPY);
  }
  const target = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, target);
  gl.bufferData(gl.ARRAY_BUFFER, N * 16, gl.DYNAMIC_DRAW);
  const vertexArray = (src) => {
    const v = gl.createVertexArray();
    gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER, src);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, target);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 0);
    gl.bindVertexArray(null);
    return v;
  };
  const vaos = [vertexArray(state[0]), vertexArray(state[1])];
  const tf = gl.createTransformFeedback();
  let cur = 0;

  // ---------- shapes: draw on a 2D canvas, then sample its pixels as dot targets ----------
  // Pure colours mark which flag a pixel gets: blue for the accent, grey for faint ink.
  const INK = "#000", BLUE = "#00f", SOFT = "#999";
  const off = document.createElement("canvas");
  const ox = off.getContext("2d", { willReadFrequently: true });
  const fromCanvas = (w, h, draw) => {
    off.width = w;
    off.height = h;
    ox.clearRect(0, 0, w, h);
    ox.fillStyle = INK;
    ox.strokeStyle = INK;
    ox.lineWidth = 12;
    ox.lineCap = "round";
    ox.lineJoin = "round";
    draw(ox, w, h);
    const px = ox.getImageData(0, 0, w, h).data;
    const xs = [], ys = [], flags = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (px[i + 3] < 120) continue;
        const r = px[i], b = px[i + 2];
        xs.push(x);
        ys.push(y);
        flags.push(b > r + 80 ? 1 : r > 90 ? 2 : 0);
      }
    }
    const count = xs.length, out = new Float32Array(N * 4);
    const order = new Uint32Array(count);
    for (let i = 0; i < count; i++) order[i] = i;
    for (let i = count - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (let i = 0; i < N; i++) {
      const k = order[i % count];
      out[i * 4] = xs[k] + Math.random() - w / 2;
      out[i * 4 + 1] = ys[k] + Math.random() - h / 2;
      out[i * 4 + 2] = flags[k];
      out[i * 4 + 3] = prand[i];
    }
    return { w, h, data: out };
  };

  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
  const line = (c, x1, y1, x2, y2) => { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  const disc = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); };
  const bar = (c, x, y, w, h) => { rr(c, x, y, w, h, Math.min(h / 2, 8)); c.fill(); };
  const arrow = (c, x1, y, x2) => { line(c, x1, y, x2, y); line(c, x2 - 18, y - 16, x2, y); line(c, x2 - 18, y + 16, x2, y); };
  const star = (c, cx, cy, ro, ri) => {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? ri : ro;
      c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    c.closePath();
  };
  const seeded = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);

  const yearNow = () => {
    const d = new Date();
    return d.getFullYear() + d.getMonth() / 12;
  };
  const jobs = [...document.querySelectorAll("#experience [data-spans]")].map((li) =>
    li.dataset.spans.split(" ").map((span) => {
      const [start, end] = span.split("-");
      return { start: Number(start), end: end === "now" ? yearNow() : Number(end) };
    }));

  // The experience drawing and the year labels in #axis share this axis, in drawing coordinates.
  const AXIS_FROM = 2021, AXIS_TO = 2027, AXIS_X0 = 46, AXIS_X1 = 560;

  // Each drawing fills a 600 x 600 canvas.
  const EMBLEMS = {
    now(c) {
      rr(c, 40, 84, 520, 432, 28); c.stroke(); line(c, 40, 150, 560, 150);
      [82, 112, 142].forEach((x) => disc(c, x, 117, 9));
      line(c, 182, 150, 182, 516);
      [192, 232, 272, 312].forEach((y, i) => { c.fillStyle = i === 1 ? BLUE : INK; bar(c, 66, y, 90, 13); });
      c.fillStyle = INK; bar(c, 216, 186, 176, 20);
      c.strokeStyle = BLUE; c.lineWidth = 11; c.beginPath(); c.moveTo(216, 336);
      [[262, 304], [308, 318], [356, 262], [404, 280], [452, 226], [526, 240]].forEach(([x, y]) => c.lineTo(x, y));
      c.stroke();
      c.strokeStyle = INK; c.lineWidth = 5; [384, 420, 456, 492].forEach((y) => line(c, 216, y, 526, y));
    },
    plero(c) {
      c.beginPath(); c.moveTo(150, 50); c.lineTo(392, 50); c.lineTo(450, 108); c.lineTo(450, 550); c.lineTo(150, 550); c.closePath(); c.stroke();
      c.beginPath(); c.moveTo(392, 50); c.lineTo(392, 108); c.lineTo(450, 108); c.stroke();
      bar(c, 186, 100, 150, 12); bar(c, 186, 130, 110, 12);
      c.lineWidth = 6; rr(c, 186, 190, 228, 48, 8); c.stroke(); rr(c, 186, 268, 228, 48, 8); c.stroke();
      c.fillStyle = BLUE; bar(c, 200, 205, 140, 18); bar(c, 200, 283, 96, 18); c.fillStyle = INK;
      [356, 386, 416].forEach((y, i) => bar(c, 186, y, [228, 200, 214][i], 10));
      c.lineWidth = 7; c.beginPath(); c.moveTo(190, 492);
      c.bezierCurveTo(220, 450, 240, 520, 270, 480); c.bezierCurveTo(290, 455, 300, 500, 330, 486); c.stroke();
    },
    nest(c) {
      for (let i = 0; i < 3; i++) {
        const y = 118 + i * 132;
        c.beginPath(); c.ellipse(300, y, 176, 40, 0, 0, Math.PI * 2); c.stroke();
        line(c, 124, y, 124, y + 74); line(c, 476, y, 476, y + 74);
        c.beginPath(); c.ellipse(300, y + 74, 176, 40, 0, 0, Math.PI); c.stroke();
        c.fillStyle = BLUE; disc(c, 420, y + 70, 10); c.fillStyle = INK;
      }
    },
    wisp(c) {
      rr(c, 170, 36, 230, 456, 36); c.stroke(); bar(c, 255, 62, 60, 9);
      bar(c, 206, 116, 130, 20);
      [170, 208, 246, 284].forEach((y, i) => { disc(c, 214, y + 6, 6); bar(c, 232, y, [130, 100, 120, 80][i], 12); });
      [330, 360, 390].forEach((y, i) => bar(c, 206, y, [150, 140, 96][i], 9));
      c.fillStyle = BLUE; c.beginPath(); c.rect(350, 380, 120, 120); c.fill(); disc(c, 410, 380, 24); disc(c, 470, 440, 24);
      c.globalCompositeOperation = "destination-out"; disc(c, 350, 440, 22); c.globalCompositeOperation = "source-over"; c.fillStyle = INK;
    },
    aura(c) {
      c.save(); c.translate(230, 300); c.rotate(-0.12); rr(c, -170, -110, 290, 190, 18); c.stroke();
      bar(c, -136, -70, 120, 16); bar(c, -136, -40, 80, 10); c.restore();
      const rnd = seeded(7), n = 21, s = 9, x0 = 330, y0 = 210;
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const finder = (x < 7 && y < 7) || (x > 13 && y < 7) || (x < 7 && y > 13);
          if (!finder && rnd() < 0.5) c.fillRect(x0 + x * s, y0 + y * s, s, s);
        }
      }
      [[0, 0], [14, 0], [0, 14]].forEach(([fx, fy]) => {
        c.fillStyle = INK; c.fillRect(x0 + fx * s, y0 + fy * s, 7 * s, 7 * s);
        c.clearRect(x0 + (fx + 1) * s, y0 + (fy + 1) * s, 5 * s, 5 * s);
        c.fillStyle = BLUE; c.fillRect(x0 + (fx + 2) * s, y0 + (fy + 2) * s, 3 * s, 3 * s);
      });
      c.fillStyle = INK;
    },
    "no-mistakes-pr"(c) {
      line(c, 60, 390, 540, 390);
      c.beginPath(); c.moveTo(196, 390); c.bezierCurveTo(196, 290, 230, 230, 300, 230); c.lineTo(340, 230);
      c.bezierCurveTo(400, 230, 424, 300, 424, 390); c.stroke();
      [100, 196, 520].forEach((x) => disc(c, x, 390, 17)); [282, 350].forEach((x) => disc(c, x, 230, 17));
      c.fillStyle = BLUE; disc(c, 424, 390, 25); c.fillStyle = INK;
    },
    eechess(c) {
      c.font = '400 400px "Apple Symbols", "Segoe UI Symbol", "Noto Sans Symbols 2", serif';
      c.textAlign = "center"; c.textBaseline = "alphabetic"; c.fillText("♞", 300, 420);
      for (let i = 0; i < 6; i++) { c.fillStyle = i % 2 ? BLUE : INK; c.fillRect(120 + i * 60, 470, 60, 60); }
      c.fillStyle = INK;
    },
    "fertility-edit"(c) {
      for (let i = 0; i < 5; i++) { star(c, 108 + i * 96, 230, 44, 18); i < 4 ? c.fill() : c.stroke(); }
      rr(c, 100, 340, 400, 72, 36); c.stroke();
      c.strokeStyle = BLUE; c.lineWidth = 10; c.beginPath(); c.arc(150, 374, 18, 0, Math.PI * 2); c.stroke(); line(c, 163, 388, 178, 402);
    },
    cycling(c) {
      c.lineWidth = 13; c.beginPath(); c.moveTo(90, 470);
      c.bezierCurveTo(140, 120, 300, 520, 360, 300); c.bezierCurveTo(400, 150, 470, 170, 510, 190); c.stroke();
      disc(c, 90, 470, 22); c.fillStyle = BLUE; disc(c, 512, 176, 30); c.fillStyle = INK;
    },
    journal(c) {
      const page = (dir) => {
        c.beginPath(); c.moveTo(300, 170);
        c.bezierCurveTo(300 - dir * 80, 130, 300 - dir * 170, 140, 300 - dir * 210, 150); c.lineTo(300 - dir * 210, 452);
        c.bezierCurveTo(300 - dir * 170, 442, 300 - dir * 80, 432, 300, 472); c.closePath(); c.stroke();
      };
      page(1); page(-1);
      c.lineWidth = 5;
      for (let i = 0; i < 6; i++) { const y = 218 + i * 34; line(c, 122, y, 262, y + 10); line(c, 338, y + 10, 478, y); }
      c.fillStyle = BLUE; c.beginPath(); c.moveTo(400, 132); c.lineTo(440, 132); c.lineTo(440, 250); c.lineTo(420, 230); c.lineTo(400, 250); c.closePath(); c.fill();
      c.fillStyle = INK;
    },
    rtp(c) {
      rr(c, 40, 200, 90, 200, 14); c.stroke(); rr(c, 470, 200, 90, 200, 14); c.stroke();
      [170, 230, 290, 350, 410].forEach((x, i) => { c.fillStyle = i === 2 ? BLUE : INK; c.fillRect(x, 246, 40, 40); });
      c.fillStyle = INK; c.lineWidth = 6;
      [[440, 196], [380, 150]].forEach(([a, b]) => { line(c, a, 340, b, 340); line(c, b + 14, 328, b, 340); line(c, b + 14, 352, b, 340); });
    },
    pipeline(c) {
      [90, 240, 390].forEach((x) => { c.beginPath(); c.arc(x, 300, 52, 0, Math.PI * 2); c.stroke(); });
      c.fillStyle = BLUE; disc(c, 530, 300, 52); c.fillStyle = INK;
      arrow(c, 148, 300, 182); arrow(c, 298, 300, 332); arrow(c, 448, 300, 470);
    },
    scripting(c) {
      c.font = '800 470px "Spectral", serif'; c.textAlign = "center"; c.textBaseline = "alphabetic"; c.fillText("λ", 280, 450);
      c.fillStyle = BLUE; disc(c, 470, 430, 26); c.fillStyle = INK;
    },
    constraint(c) {
      const x0 = 90, s = 70;
      c.lineWidth = 5;
      for (let i = 0; i <= 6; i++) { line(c, x0 + i * s, 90, x0 + i * s, 510); line(c, x0, 90 + i * s, 510, 90 + i * s); }
      [[0, 0], [2, 1], [4, 2], [1, 3], [3, 4], [5, 5], [5, 1]].forEach(([x, y], i) => {
        c.fillStyle = i === 3 ? BLUE : INK; c.fillRect(x0 + x * s + 12, 90 + y * s + 12, s - 24, s - 24);
      });
      c.fillStyle = INK;
    },
    messagecrypto(c) {
      c.lineWidth = 28; c.beginPath(); c.arc(300, 236, 92, Math.PI, 0); c.stroke();
      rr(c, 168, 236, 264, 236, 28); c.fill();
      c.globalCompositeOperation = "destination-out"; disc(c, 300, 330, 34); c.fillRect(286, 340, 28, 76); c.globalCompositeOperation = "source-over";
      c.fillStyle = BLUE; disc(c, 300, 330, 22); c.fillRect(292, 340, 16, 66); c.fillStyle = INK;
    },
    efir(c) {
      c.beginPath(); c.moveTo(300, 70);
      c.bezierCurveTo(380, 190, 470, 250, 440, 370); c.bezierCurveTo(420, 460, 350, 510, 300, 510);
      c.bezierCurveTo(250, 510, 180, 460, 160, 370); c.bezierCurveTo(140, 270, 250, 210, 300, 70); c.fill();
      c.globalCompositeOperation = "destination-out"; c.beginPath(); c.moveTo(300, 250);
      c.bezierCurveTo(345, 320, 385, 350, 365, 420); c.bezierCurveTo(352, 462, 322, 482, 300, 482);
      c.bezierCurveTo(278, 482, 246, 462, 236, 420); c.bezierCurveTo(226, 362, 280, 330, 300, 250); c.fill();
      c.globalCompositeOperation = "source-over";
      c.fillStyle = BLUE; c.beginPath(); c.moveTo(300, 300);
      c.bezierCurveTo(330, 350, 352, 370, 340, 416); c.bezierCurveTo(332, 444, 314, 456, 300, 456);
      c.bezierCurveTo(286, 456, 266, 444, 260, 416); c.bezierCurveTo(252, 380, 288, 350, 300, 300); c.fill();
      c.fillStyle = INK; c.lineWidth = 14; line(c, 170, 545, 430, 520); line(c, 170, 520, 430, 545);
    },
    notrogue(c) {
      c.lineWidth = 9; rr(c, 50, 70, 210, 160, 6); c.stroke(); rr(c, 340, 50, 210, 190, 6); c.stroke(); rr(c, 170, 340, 270, 190, 6); c.stroke();
      line(c, 260, 150, 340, 150); line(c, 150, 230, 150, 300); line(c, 150, 300, 240, 300); line(c, 240, 300, 240, 340);
      c.font = '700 110px "Hanken Grotesk", sans-serif'; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(">", 445, 148); c.fillStyle = BLUE; c.fillText("@", 305, 438); c.fillStyle = INK;
    },
    eliza(c) {
      rr(c, 70, 120, 460, 290, 64); c.stroke();
      c.beginPath(); c.moveTo(150, 404); c.lineTo(126, 490); c.lineTo(230, 408); c.stroke();
      c.fillStyle = BLUE; [210, 300, 390].forEach((x) => disc(c, x, 265, 28)); c.fillStyle = INK;
    },
    experience(c) {
      const x0 = AXIS_X0, x1 = AXIS_X1, X = (t) => x0 + (Math.min(t, AXIS_TO) - AXIS_FROM) / (AXIS_TO - AXIS_FROM) * (x1 - x0);
      c.fillStyle = SOFT;
      for (let y = AXIS_FROM; y <= AXIS_TO; y++) for (let v = 36; v < 566; v += 16) c.fillRect(X(y) - 1.5, v, 3, 3);
      const top = 300 - ((jobs.length - 1) * 80 + 40) / 2;
      jobs.forEach((spans, i) => {
        c.fillStyle = i === 0 ? BLUE : INK;
        for (const { start, end } of spans) {
          rr(c, X(start), top + i * 80, Math.max(X(end) - X(start), 16), 40, 10);
          c.fill();
        }
      });
      c.fillStyle = INK;
    },
    contact(c) { c.fillStyle = BLUE; disc(c, 300, 300, 262); }
  };
  const emblemCache = new Map();
  const emblem = (id) => {
    if (!emblemCache.has(id)) emblemCache.set(id, fromCanvas(600, 600, EMBLEMS[id]));
    return emblemCache.get(id);
  };

  // The hero shape is the h1 itself, redrawn glyph by glyph at its laid-out position.
  const h1 = document.getElementById("name");
  const heroCache = new Map();
  const heroShape = () => {
    const box = h1.getBoundingClientRect();
    const key = `${Math.round(box.width)}x${Math.round(box.height)}`;
    if (heroCache.has(key)) return heroCache.get(key);
    const size = parseFloat(getComputedStyle(h1).fontSize);
    const shape = fromCanvas(Math.ceil(box.width), Math.ceil(box.height), (c) => {
      c.font = `800 ${size}px Spectral`;
      if ("letterSpacing" in c) c.letterSpacing = `${(-0.022 * size).toFixed(2)}px`;
      c.textBaseline = "alphabetic";
      const walk = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      while (walk.nextNode()) {
        const node = walk.currentNode, text = node.textContent.trim();
        if (!text) continue;
        range.selectNodeContents(node);
        const r = range.getBoundingClientRect(), m = c.measureText(text);
        c.fillStyle = node.parentElement.classList.contains("stop") ? BLUE : INK;
        c.fillText(text, r.left - box.left, r.top - box.top + (m.fontBoundingBoxAscent || size * 0.78));
      }
    });
    heroCache.set(key, shape);
    return shape;
  };

  // Game of Life on the CPU; each cell owns a fixed group of dots.
  const life = {
    W: 41, H: 26, cs: 16, gen: 0, cells: new Uint8Array(41 * 26), next: new Uint8Array(41 * 26),
    reset() {
      this.cells.fill(0);
      this.gen = 0;
      const gun = [[24,0],[22,1],[24,1],[12,2],[13,2],[20,2],[21,2],[34,2],[35,2],[11,3],[15,3],[20,3],[21,3],[34,3],[35,3],[0,4],[1,4],[10,4],[16,4],[20,4],[21,4],[0,5],[1,5],[10,5],[14,5],[16,5],[17,5],[22,5],[24,5],[10,6],[16,6],[24,6],[11,7],[15,7],[12,8],[13,8]];
      gun.forEach(([x, y]) => (this.cells[(y + 1) * this.W + x + 1] = 1));
    },
    step() {
      const { W, H, cells, next } = this;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          let n = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (!dx && !dy) continue;
              const xx = x + dx, yy = y + dy;
              if (xx >= 0 && yy >= 0 && xx < W && yy < H) n += cells[yy * W + xx];
            }
          }
          next[y * W + x] = cells[y * W + x] ? +(n === 2 || n === 3) : +(n === 3);
        }
      }
      this.cells = next;
      this.next = cells;
      this.gen++;
    },
    shape() {
      const { W, H, cs, cells } = this, C = W * H, out = new Float32Array(N * 4);
      for (let i = 0; i < N; i++) {
        const c = i % C, x = c % W, y = (c / W) | 0;
        if (cells[c]) {
          out[i * 4] = x * cs + 1.5 + pr1[i] * (cs - 3);
          out[i * 4 + 1] = y * cs + 1.5 + pr2[i] * (cs - 3);
          out[i * 4 + 2] = 0;
        } else {
          out[i * 4] = x * cs + cs / 2;
          out[i * 4 + 1] = y * cs + cs / 2;
          out[i * 4 + 2] = 4;
        }
        out[i * 4] -= W * cs / 2;
        out[i * 4 + 1] -= H * cs / 2;
        out[i * 4 + 3] = prand[i];
      }
      return { w: W * cs, h: H * cs, data: out };
    }
  };

  // ---------- scenes ----------
  const stage = document.getElementById("stage");
  const cap = document.getElementById("cap");
  const axis = document.getElementById("axis");
  const axisTicks = [...axis.children];
  const chapters = [...document.querySelectorAll(".chapter")];
  const captions = Object.fromEntries(chapters.map((ch) => [ch.dataset.scene, ch.querySelector(".window .cap")?.textContent || ""]));

  let hover = null;
  for (const li of document.querySelectorAll("ul.else li")) {
    const id = li.dataset.id;
    if (!EMBLEMS[id] && id !== "life") continue;
    const enter = () => {
      if (mobile()) return;
      hover = id;
      document.querySelectorAll("ul.else li.lit").forEach((l) => l.classList.remove("lit"));
      li.classList.add("lit");
      wake(NUDGE_MS);
    };
    const leave = () => {
      if (hover === id) hover = null;
      li.classList.remove("lit");
      wake(NUDGE_MS);
    };
    li.addEventListener("pointerenter", enter);
    li.addEventListener("pointerleave", leave);
    li.addEventListener("focusin", enter);
    li.addEventListener("focusout", leave);
  }

  const pickScene = () => {
    let act = "hero", el = null;
    for (const ch of chapters) {
      if (ch.getBoundingClientRect().top < innerHeight * 0.56) {
        act = ch.dataset.scene;
        el = ch;
      }
    }
    if (act === "life" && hover) act = hover;
    return { act, el };
  };

  let scene = null, shape = null, since = 0, kick = 0, lastLife = 0;
  const upload = () => {
    gl.bindBuffer(gl.ARRAY_BUFFER, target);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, shape.data);
  };
  const setScene = (id) => {
    if (id === scene) return;
    scene = id;
    since = 0;
    kick = reduce ? 0 : 160;
    if (id === "life") {
      life.reset();
      shape = life.shape();
      lastLife = performance.now();
    } else {
      shape = id === "hero" ? heroShape() : emblem(id);
    }
    upload();
    cap.textContent = captions[id] || "";
    cap.classList.toggle("on", !!captions[id]);
    wake(SCENE_SETTLE_MS);
  };
  const lifeRunning = () => scene === "life" && !reduce && life.gen < LIFE_GENERATIONS;

  const anchor = (el) => {
    if (scene === "hero") {
      const r = h1.getBoundingClientRect();
      return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, fit: 1 };
    }
    const box = (mobile() ? el?.querySelector(".window") : stage)?.getBoundingClientRect();
    if (!box) return { cx: innerWidth / 2, cy: innerHeight / 2, fit: 0.5 };
    const pad = mobile() ? 0.84 : 0.94;
    return {
      cx: box.left + box.width / 2,
      cy: box.top + box.height / 2 - (mobile() ? 10 : 0),
      fit: Math.min(box.width / shape.w, box.height / shape.h) * pad
    };
  };
  const placeAxis = (a) => {
    const on = scene === "experience";
    axis.classList.toggle("on", on);
    if (!on) return;
    axisTicks.forEach((tick, i) => {
      const x = AXIS_X0 + i / (axisTicks.length - 1) * (AXIS_X1 - AXIS_X0);
      tick.style.left = `${a.cx + (x - 300) * a.fit}px`;
      tick.style.top = `${a.cy + 276 * a.fit}px`;
    });
  };

  // ---------- loop ----------
  const mouse = { x: -9999, y: -9999, on: 0 };
  const dpr = () => Math.min(devicePixelRatio || 1, 2);
  const sizeCanvas = () => {
    canvas.width = Math.round(innerWidth * dpr());
    canvas.height = Math.round(innerHeight * dpr());
  };
  sizeCanvas();

  const ink = [20 / 255, 24 / 255, 34 / 255], blue = [42 / 255, 98 / 255, 245 / 255];
  let started = false, running = false, lost = false, awakeUntil = 0, last = 0, t = 0;

  function wake(ms) {
    awakeUntil = Math.max(awakeUntil, performance.now() + ms);
    if (!started || running || lost) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  function simulate(a, dt) {
    gl.useProgram(upd.p);
    gl.uniform2f(upd.u.uCenter, a.cx, a.cy);
    gl.uniform1f(upd.u.uFit, a.fit);
    gl.uniform2f(upd.u.uMouse, mouse.x, mouse.y);
    gl.uniform1f(upd.u.uMouseOn, reduce ? 0 : mouse.on);
    gl.uniform1f(upd.u.uTime, t);
    gl.uniform1f(upd.u.uDt, dt);
    gl.uniform1f(upd.u.uSince, since);
    gl.uniform1f(upd.u.uKick, kick);
    gl.uniform1f(upd.u.uSnap, reduce ? 1 : 0);
    gl.uniform1f(upd.u.uStiff, scene === "life" && since > 1.2 ? 14 : 1);
    kick = 0;
    gl.bindVertexArray(vaos[cur]);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, tf);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, state[1 - cur]);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, N);
    gl.endTransformFeedback();
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    cur = 1 - cur;
  }

  function draw() {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(drw.p);
    gl.uniform2f(drw.u.uView, innerWidth, innerHeight);
    gl.uniform1f(drw.u.uDpr, dpr());
    gl.uniform1f(drw.u.uSize, mobile() ? 1.9 : 2.1);
    gl.uniform3fv(drw.u.uInk, ink);
    gl.uniform3fv(drw.u.uBlue, blue);
    gl.bindVertexArray(vaos[cur]);
    gl.drawArrays(gl.POINTS, 0, N);
    gl.bindVertexArray(null);
  }

  function frame(now) {
    if (lost) return;
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    t += dt;
    since += dt;
    const { act, el } = pickScene();
    setScene(act);
    if (lifeRunning() && since > 1.4 && now - lastLife > LIFE_STEP_MS) {
      life.step();
      shape = life.shape();
      upload();
      lastLife = now;
      if (!lifeRunning()) wake(NUDGE_MS);
    }
    const a = anchor(el);
    placeAxis(a);
    simulate(a, dt);
    draw();
    if (now < awakeUntil || lifeRunning()) requestAnimationFrame(frame);
    else running = false;
  }

  addEventListener("scroll", () => wake(NUDGE_MS), { passive: true });
  addEventListener("pointermove", (e) => {
    if (reduce) return;
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.on = 1;
    wake(NUDGE_MS);
  }, { passive: true });
  const pointerGone = () => {
    mouse.on = 0;
    wake(NUDGE_MS);
  };
  root.addEventListener("pointerleave", pointerGone);
  addEventListener("blur", pointerGone);

  let reshape;
  addEventListener("resize", () => {
    sizeCanvas();
    wake(NUDGE_MS);
    clearTimeout(reshape);
    reshape = setTimeout(() => {
      if (scene !== "hero") return;
      shape = heroShape();
      upload();
      wake(SCENE_SETTLE_MS);
    }, 120);
  });

  canvas.addEventListener("webglcontextlost", () => {
    lost = true;
    showPlainText();
  });

  const start = () => {
    started = true;
    root.classList.add("gl", "gl-live");
    wake(SCENE_SETTLE_MS);
  };
  // The hero shape is sampled from Spectral glyphs, so wait for the font before the first frame.
  document.fonts.load("800 100px Spectral").then(() => document.fonts.ready).then(start, start);
})();
