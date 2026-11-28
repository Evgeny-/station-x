import { useEffect, useRef } from "preact/hooks";
import { status } from "../engine";
import { BANDS, Features } from "../features";
import { PATTERNS, theme, type Theme } from "../themes";

/*
 * The page's background: one fragment shader drawing the station's sheet of paper behind both columns.
 * Patterns compose around the now-playing block (the "stage") and run on, quieter, under the list.
 * Patterns are cut-paper shapes in tones of the block colour (a few percent towards the ink),
 * so text stays readable and the movement is something you notice rather than watch.
 * Nothing scrolls: the shapes stand in place and swell, part or ripple with the music.
 * A new station slides in as a fresh sheet over the old one.
 * Without WebGL 2 the canvas hides and the plain block colour shows.
 */

const VERT = /* glsl */ `#version 300 es
void main() {
  vec2 v = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(v * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `#version 300 es
precision highp float;

uniform vec2 uRes;      // whole canvas, CSS px
uniform vec4 uStage;    // x, y, w, h: the area the patterns compose around (the block, or the phone's screen)
uniform float uScale;   // device px per CSS px
uniform float uTime;
uniform vec3 uBg[2];    // [0] the sheet being covered, [1] the current one
uniform vec3 uInk[2];
uniform vec3 uHot[2];
uniform int uPat[2];
uniform float uSeed[2];
uniform float uWipe;    // 0..1, eased
uniform vec4 uAudio;    // low, mid, high, kick
uniform float uSpin;    // accumulated turning, driven from JS with inertia
uniform sampler2D uSpec;
out vec4 outColor;

float AA;
vec2 R;                 // stage size

float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// d < 0 inside; edges soften over about one device pixel
float fill(float d) { return 1.0 - smoothstep(-AA, AA, d); }
float spec(float x) { return texture(uSpec, vec2(clamp(x, 0.0, 1.0), 0.5)).r; }

struct Pal { vec3 bg; vec3 t1; vec3 t2; vec3 t3; vec3 hot; };

// Saul Bass's Charade titles: three ribbons, standing waves that swell with lows, mids and highs.
vec3 charade(vec2 p, Pal c, float s) {
  vec3 col = c.bg;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float band = i == 0 ? uAudio.x : (i == 1 ? uAudio.y : uAudio.z);
    float len = R.x * (0.62 - 0.12 * fi) * (0.85 + 0.3 * s);
    float amp = R.y * (0.03 + 0.09 * band + 0.035 * uAudio.w);
    float breathe = 0.65 + 0.35 * cos(uTime * (0.31 + 0.11 * fi) + s * 6.28 + fi * 2.0);
    float y = R.y * (0.46 + 0.15 * fi) + amp * breathe * sin(6.2832 * p.x / len + s * 3.0 + fi * 1.9);
    float th = (i == 0 ? 56.0 : (i == 1 ? 34.0 : 20.0)) * (0.8 + 0.45 * band);
    vec3 tone = i == 0 ? c.t2 : (i == 1 ? c.t3 : c.t1);
    col = mix(col, tone, fill(abs(p.y - y) - th * 0.5));
  }
  return col;
}

// A speaker cone behind the cover: rings pulled in by the bass, rippled by the mids.
vec3 rings(vec2 p, Pal c, float s) {
  vec2 d = p - vec2(R.x * (0.74 + 0.08 * s), R.y * 0.3);
  float r = length(d);
  float a = atan(d.y, d.x);
  float lam = 38.0 + 12.0 * s;
  r += (3.0 + 10.0 * uAudio.y) * sin(a * 5.0 + s * 9.0 + uTime * 0.12) * smoothstep(0.0, 160.0, r);
  r *= 1.0 - 0.05 * uAudio.x - 0.04 * uAudio.w;
  float f = r / lam;
  float idx = floor(f);
  float band = (abs(fract(f) - 0.5) - 0.25) * lam;
  vec3 tone = mod(idx, 7.0) == 3.0 ? c.t3 : (mod(idx, 2.0) < 1.0 ? c.t1 : c.t2);
  float fade = 1.0 - smoothstep(R.y * 0.55, R.y * 1.05, r);
  return mix(c.bg, tone, fill(band) * fade);
}

// Strips of paper standing up from the bottom edge: the spectrum, bass on the left.
vec3 strips(vec2 p, Pal c, float s) {
  float pitch = 26.0 + 8.0 * s;
  float i = floor(p.x / pitch);
  float cx = (i + 0.5) * pitch;
  float v = spec((cx + uStage.x) / uRes.x);
  float top = R.y * (0.84 - 0.48 * v - 0.04 * uAudio.w) + (p.x - cx) * (hash1(i + s * 31.0) - 0.5) * 0.3;
  float side = abs(p.x - cx) - (pitch * 0.5 - 4.0);
  vec3 col = mix(c.bg, mod(i, 2.0) < 1.0 ? c.t1 : c.t2, fill(max(side, top - p.y)));
  // a scrap of accent paper on the loudest strips
  float cap = max(side, abs(p.y - top - 7.0) - 3.0);
  return mix(col, c.t3, fill(cap) * smoothstep(0.55, 0.85, v));
}

// Halftone, as if printed: two soft blobs of dots that grow with lows and mids, highs make dots flicker.
vec3 halftone(vec2 p, Pal c, float s) {
  float ang = 0.26 + 0.2 * s;
  mat2 rot = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));
  float cell = 14.0;
  vec2 q = rot * p;
  vec2 g = (floor(q / cell) + 0.5) * cell;
  vec2 gc = transpose(rot) * g;
  float f1 = 1.0 - smoothstep(0.0, R.y * (0.4 + 0.1 * uAudio.x + 0.06 * uAudio.w), length(gc - vec2(R.x * (0.7 + 0.1 * s), R.y * 0.34)));
  float f2 = 1.0 - smoothstep(0.0, R.y * (0.26 + 0.12 * uAudio.y), length(gc - vec2(R.x * 0.18, R.y * 0.82)));
  float v = max(f1, 0.85 * f2);
  float rad = cell * 0.47 * clamp(v * (0.8 + 0.45 * uAudio.z * hash2(g)), 0.0, 1.0);
  vec3 tone = v > 0.55 ? c.t2 : c.t1;
  return mix(c.bg, tone, fill(length(q - g) - rad) * step(0.04, v));
}

// A striped sun on the horizon; slats open with the mids, reflections stretch with the spectrum.
vec3 sunset(vec2 p, Pal c, float s) {
  float hz = R.y * 0.58;
  vec2 o = vec2(R.x * (0.4 + 0.2 * s), hz);
  float R = min(R.x, R.y) * (0.3 + 0.03 * uAudio.x + 0.03 * uAudio.w);
  float sun = max(length(p - o) - R, p.y - hz);
  float y0 = hz - R * 0.66;
  float t = clamp((p.y - y0) / (hz - y0), 0.0, 1.0);
  float pitch = R * 0.15;
  float k = (p.y - y0) / pitch;
  float gap = pitch * (0.05 + 0.22 * t) * (0.6 + 0.8 * uAudio.y);
  float cut = p.y > y0 ? gap * 0.5 - abs(fract(k) - 0.5) * pitch : -1e4;
  vec3 col = mix(c.bg, c.t1, fill(abs(p.y - hz) - 1.0));
  col = mix(col, mix(mix(c.bg, c.hot, 0.11), mix(c.bg, c.hot, 0.22), t), fill(max(sun, cut)));
  float z = p.y - hz;
  float n = round(log(max(z, 1.0) / 6.0) / log(1.35));
  float line = abs(z - 6.0 * pow(1.35, n)) - (1.0 + 0.3 * n);
  float len = abs(p.x - o.x) - R * (0.3 + 0.9 * spec(0.12 + 0.06 * n));
  return mix(col, mix(c.bg, c.hot, 0.14), fill(max(max(line, len), 2.0 - z)));
}

// Op-art zigzags; the bass stretches them.
vec3 zigzag(vec2 p, Pal c, float s) {
  float P = 90.0 + 50.0 * s;
  float A = 6.0 + 24.0 * uAudio.x + 10.0 * uAudio.w;
  float tri = abs(fract(p.x / P + s) - 0.5) * 4.0 - 1.0;
  float y = p.y + A * tri * (0.7 + 0.3 * sin(p.y * 0.006 + s * 5.0));
  float S = 30.0 + 10.0 * s;
  float f = y / S;
  float idx = floor(f);
  vec3 tone = mod(idx, 5.0) < 1.0 ? c.t3 : (mod(idx, 2.0) < 1.0 ? c.t1 : c.t2);
  float mask = 0.5 + 0.5 * smoothstep(0.0, R.y * 0.45, p.y);
  return mix(c.bg, tone, fill((abs(fract(f) - 0.5) - 0.22) * S) * mask);
}

// The Vertigo spiral, always turning: the music sets its speed (uSpin), the mids fatten the arms.
vec3 vertigo(vec2 p, Pal c, float s) {
  vec2 d = p - vec2(R.x * (0.68 + 0.1 * s), R.y * 0.4);
  float r = max(length(d), 1.0);
  float a = atan(d.y, d.x);
  float arms = 3.0;
  float twist = 2.2 + 0.6 * s;
  float f = arms * a / 6.2832 + twist * log(r) - uSpin;
  float g = length(vec2(arms / (6.2832 * r), twist / r));
  float fade = smoothstep(10.0, 60.0, r) * (1.0 - smoothstep(R.y * 0.6, R.y * 1.15, r));
  float half_ = 0.22 + 0.07 * uAudio.y;
  vec3 col = mix(c.bg, c.t1, fill((abs(fract(f) - 0.5) - half_) / g) * fade);
  return mix(col, c.t3, fill(r - 7.0 - 5.0 * uAudio.w));
}

vec3 sheet(int k, vec2 p) {
  Pal c;
  c.bg = uBg[k];
  // The eye is more sensitive to small steps on dark paper, so dark sheets get gentler tones.
  float q = mix(0.55, 1.0, smoothstep(0.04, 0.45, dot(uBg[k], vec3(0.2126, 0.7152, 0.0722))));
  c.t1 = mix(uBg[k], uInk[k], 0.055 * q);
  c.t2 = mix(uBg[k], uInk[k], 0.1 * q);
  c.t3 = mix(uBg[k], uHot[k], 0.2 * q);
  c.hot = uHot[k];
  float s = uSeed[k];
  p -= uStage.xy;
  vec3 col = c.bg;
  switch (uPat[k]) {
    case 0: col = charade(p, c, s); break;
    case 1: col = rings(p, c, s); break;
    case 2: col = strips(p, c, s); break;
    case 3: col = halftone(p, c, s); break;
    case 4: col = sunset(p, c, s); break;
    case 5: col = zigzag(p, c, s); break;
    case 6: col = vertigo(p, c, s); break;
  }
  // quieter beyond the stage, under the list, so its small text stays easy to read
  return mix(c.bg, col, mix(1.0, 0.6, smoothstep(R.x - 20.0, R.x + 140.0, p.x)));
}

void main() {
  AA = 0.75 / uScale;
  R = uStage.zw;
  vec2 p = vec2(gl_FragCoord.x, uRes.y * uScale - gl_FragCoord.y) / uScale;
  vec3 col;
  if (uWipe >= 1.0) {
    col = sheet(1, p);
  } else {
    // The new sheet slides in from the right with a slanted cut edge, casting a short shadow.
    float slant = 0.14;
    float from = uRes.x + uRes.y * slant * 0.5 + 24.0;
    float to = -uRes.y * slant * 0.5 - 24.0;
    float e = mix(from, to, uWipe);
    float side = p.x - (e + (p.y - uRes.y * 0.5) * slant);
    if (side > 0.0) {
      col = sheet(1, p - vec2(e - to, 0.0));
    } else {
      col = sheet(0, p) * (1.0 - 0.2 * (1.0 - smoothstep(0.0, 18.0, -side)));
    }
  }
  // paper grain
  col += (hash2(floor(gl_FragCoord.xy)) - 0.5) * 0.022;
  outColor = vec4(col, 1.0);
}`;

const WIPE_MS = 900;
const MAX_PIXELS = 3e6;
const FRAME_MS = 22; // about 45 fps is plenty for something this slow

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return sh;
  console.warn("backdrop shader:", gl.getShaderInfoLog(sh));
  return null;
}

function mount(canvas: HTMLCanvasElement): () => void {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) {
    canvas.hidden = true;
    return () => {};
  }

  let loc: Record<string, WebGLUniformLocation | null> = {};
  const specBytes = new Uint8Array(BANDS);

  const init = (): boolean => {
    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return false;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn("backdrop program:", gl.getProgramInfoLog(prog));
      return false;
    }
    gl.useProgram(prog);
    loc = {};
    for (const n of ["uRes", "uScale", "uTime", "uBg", "uInk", "uHot", "uPat", "uSeed", "uWipe", "uAudio", "uSpin", "uSpec", "uStage"])
      loc[n] = gl.getUniformLocation(prog, n);
    gl.bindVertexArray(gl.createVertexArray());
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, BANDS, 1, 0, gl.RED, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(loc.uSpec, 0);
    sendTheme();
    return true;
  };

  const features = new Features();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let cur: Theme = theme.peek();
  let prev = cur;
  let wipeFrom = -Infinity;
  let raf = 0;
  let last = performance.now();
  let lastDraw = 0;
  let w = 1;
  let h = 1;
  let stage = [0, 0, 1, 1];
  let ok = false;
  // The spiral's turning: a velocity with inertia, so it never jumps. While music plays it spins
  // faster with the energy and every minute or so drifts into the other direction.
  let spin = 0;
  let spinVel = 0;
  const turn = (dt: number, now: number) => {
    const t = now / 1000;
    const dir = Math.tanh(3 * Math.sin(t * 0.045 + cur.seed * 6.28) + 1.2 * Math.sin(t * 0.11 + 1.3));
    const energy = Math.min(1, 0.6 * features.low + 0.4 * features.mid + 0.5 * features.kick);
    const target = status.peek() === "playing" ? dir * (0.12 + 0.3 * energy) : 0;
    spinVel += (target - spinVel) * Math.min(1, dt * 1.2);
    spin = (spin + spinVel * dt) % 1;
  };

  function sendTheme() {
    gl!.uniform3fv(loc.uBg, [...rgb(prev.bg), ...rgb(cur.bg)]);
    gl!.uniform3fv(loc.uInk, [...rgb(prev.ink), ...rgb(cur.ink)]);
    gl!.uniform3fv(loc.uHot, [...rgb(prev.hot), ...rgb(cur.hot)]);
    gl!.uniform1iv(loc.uPat, [PATTERNS.indexOf(prev.pattern), PATTERNS.indexOf(cur.pattern)]);
    gl!.uniform1fv(loc.uSeed, [prev.seed, cur.seed]);
  }

  const resize = () => {
    const r = canvas.getBoundingClientRect();
    w = Math.max(1, r.width);
    h = Math.max(1, r.height);
    let scale = Math.min(devicePixelRatio || 1, 1.5);
    if (w * h * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (w * h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
    // Desktop: the sticky block on the left. Phone (block scrolls with the page): the whole screen.
    const block = document.querySelector<HTMLElement>(".block");
    stage =
      block && getComputedStyle(block).position === "sticky"
        ? [0, 0, block.getBoundingClientRect().width, h]
        : [0, 0, w, h];
  };

  /** Draws one frame; true while the slide-in is still running. */
  const draw = (now: number): boolean => {
    const progress = reduced.matches ? 1 : Math.min(1, (now - wipeFrom) / WIPE_MS);
    gl.uniform2f(loc.uRes, w, h);
    gl.uniform4f(loc.uStage, stage[0], stage[1], stage[2], stage[3]);
    gl.uniform1f(loc.uScale, canvas.width / w);
    gl.uniform1f(loc.uTime, (now / 1000) % 3600);
    gl.uniform1f(loc.uWipe, ease(progress));
    gl.uniform4f(loc.uAudio, features.low, features.mid, features.high, features.kick);
    gl.uniform1f(loc.uSpin, spin);
    for (let i = 0; i < BANDS; i++) specBytes[i] = Math.round(features.spec[i] * 255);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, BANDS, 1, gl.RED, gl.UNSIGNED_BYTE, specBytes);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return progress < 1;
  };

  const frame = (now: number) => {
    raf = 0;
    if (!ok) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!reduced.matches) {
      features.update(dt, now);
      turn(dt, now);
    }
    const st = status.peek();
    const live =
      !reduced.matches && (st === "playing" || st === "connecting" || !features.settled || Math.abs(spinVel) > 0.002);
    let sliding = now - wipeFrom < WIPE_MS && !reduced.matches;
    if (now - lastDraw >= FRAME_MS || !(live || sliding)) {
      sliding = draw(now);
      lastDraw = now;
    }
    if ((live || sliding) && !document.hidden) raf = requestAnimationFrame(frame);
  };

  const wake = () => {
    if (!raf && ok && !document.hidden) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  };

  ok = init();
  canvas.hidden = !ok;
  if (!ok) return () => {};
  resize();
  draw(performance.now());

  const ro = new ResizeObserver(() => {
    resize();
    if (ok) draw(performance.now());
    wake();
  });
  ro.observe(canvas);

  const unTheme = theme.subscribe((t) => {
    if (t === cur) return;
    prev = cur;
    cur = t;
    wipeFrom = performance.now();
    if (ok) sendTheme();
    wake();
  });
  const unStatus = status.subscribe(() => wake());

  const onLost = (e: Event) => {
    e.preventDefault();
    ok = false;
    cancelAnimationFrame(raf);
    raf = 0;
  };
  const onRestored = () => {
    ok = init();
    canvas.hidden = !ok;
    if (ok) {
      resize();
      draw(performance.now());
      wake();
    }
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  document.addEventListener("visibilitychange", wake);
  wake();

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    unTheme();
    unStatus();
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
    document.removeEventListener("visibilitychange", wake);
  };
}

export function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => mount(ref.current!), []);
  return <canvas class="backdrop" ref={ref} aria-hidden="true" />;
}
