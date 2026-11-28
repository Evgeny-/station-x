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
uniform float uSpin;    // the spiral's turning, driven from JS with inertia (may reverse)
uniform vec4 uMotion;   // slow, musical motion from JS: energy, beat bounce, swell (0.5 = as usual), sway phase
#define ENERGY uMotion.x
#define BOUNCE uMotion.y
#define SWELL uMotion.z
#define SWAY uMotion.w
uniform vec4 uPulse;    // beat pulse, slow bass, flow (time that runs faster with fuller music), seconds since the last ping
#define PULSE uPulse.x
#define BASS uPulse.y
#define FLOW uPulse.z
#define AGE uPulse.w
uniform sampler2D uSpec;
out vec4 outColor;

float AA;
vec2 R;                 // stage size

float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// d < 0 inside; edges soften over about one device pixel
float fill(float d) { return 1.0 - smoothstep(-AA, AA, d); }
float spec(float x) { return texture(uSpec, vec2(clamp(x, 0.0, 1.0), 0.5)).r; }

struct Pal { vec3 bg; vec3 t1; vec3 t2; vec3 t3; vec3 hot; vec3 ink; };

// Saul Bass's Charade titles: three ribbons, standing waves that swell with the music and bounce on the beat.
vec3 charade(vec2 p, Pal c, float s) {
  vec3 col = c.bg;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float len = R.x * (0.62 - 0.12 * fi) * (0.85 + 0.3 * s);
    float amp = R.y * (0.035 + 0.075 * ENERGY + 0.035 * BOUNCE * (1.0 - 0.3 * fi));
    float breathe = 0.65 + 0.35 * cos(uTime * (0.31 + 0.11 * fi) + s * 6.28 + fi * 2.0);
    float y = R.y * (0.46 + 0.15 * fi) + amp * breathe * sin(6.2832 * p.x / len + s * 3.0 + fi * 1.9);
    float th = (i == 0 ? 56.0 : (i == 1 ? 34.0 : 20.0)) * (0.8 + 0.4 * ENERGY);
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
  r += (3.0 + 10.0 * ENERGY) * sin(a * 5.0 + s * 9.0 + uTime * 0.12) * smoothstep(0.0, 160.0, r);
  r *= 1.0 - 0.03 * ENERGY - 0.035 * BOUNCE;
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
  float top = R.y * (0.84 - 0.48 * v - 0.03 * BOUNCE) + (p.x - cx) * (hash1(i + s * 31.0) - 0.5) * 0.3;
  float side = abs(p.x - cx) - (pitch * 0.5 - 4.0);
  vec3 col = mix(c.bg, mod(i, 2.0) < 1.0 ? c.t1 : c.t2, fill(max(side, top - p.y)));
  // a scrap of accent paper on the loudest strips
  float cap = max(side, abs(p.y - top - 7.0) - 3.0);
  return mix(col, c.t3, fill(cap) * smoothstep(0.55, 0.85, v));
}

// Halftone, as if printed: two soft blobs of dots that breathe with the bass, now and then a soft
// sonar ping, highs make dots shimmer.
vec3 halftone(vec2 p, Pal c, float s) {
  float ang = 0.26 + 0.2 * s;
  mat2 rot = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));
  float cell = 14.0;
  vec2 q = rot * p;
  vec2 g = (floor(q / cell) + 0.5) * cell;
  vec2 gc = transpose(rot) * g;
  vec2 core = vec2(R.x * (0.7 + 0.1 * s), R.y * 0.34);
  float dist = length(gc - core);
  float f1 = 1.0 - smoothstep(0.0, R.y * (0.36 + 0.1 * BASS + 0.04 * SWELL), dist);
  float f2 = 1.0 - smoothstep(0.0, R.y * (0.24 + 0.1 * ENERGY), length(gc - vec2(R.x * 0.18, R.y * 0.82)));
  float base = max(f1, 0.85 * f2);
  // now and then (a beat after a quiet spell of at least 2.4 s) a soft sonar ping runs out from the
  // core, swelling the dots it passes; it has faded out before the next one starts
  float ping = exp(-pow((dist - AGE * R.y * 0.55) / (R.y * 0.06), 2.0)) * exp(-AGE * 1.5);
  float v = base + 0.3 * ping;
  float rad = cell * 0.47 * clamp(v * (0.85 + 0.35 * uAudio.z * hash2(g)), 0.0, 1.0);
  vec3 tone = base > 0.55 ? c.t2 : c.t1;
  return mix(c.bg, tone, fill(length(q - g) - rad) * step(0.04, v));
}

// A striped sun on the horizon; slats open with the mids, reflections stretch with the spectrum.
vec3 sunset(vec2 p, Pal c, float s) {
  float hz = R.y * 0.58;
  vec2 o = vec2(R.x * (0.4 + 0.2 * s), hz);
  float rad = min(R.x, R.y) * (0.3 + 0.025 * ENERGY + 0.025 * BOUNCE);
  float sun = max(length(p - o) - rad, p.y - hz);
  float y0 = hz - rad * 0.66;
  float t = clamp((p.y - y0) / (hz - y0), 0.0, 1.0);
  float pitch = rad * 0.15;
  float k = (p.y - y0) / pitch;
  float gap = pitch * (0.05 + 0.22 * t) * (0.6 + 0.8 * ENERGY);
  float cut = p.y > y0 ? gap * 0.5 - abs(fract(k) - 0.5) * pitch : -1e4;
  vec3 col = mix(c.bg, c.t1, fill(abs(p.y - hz) - 1.0));
  col = mix(col, mix(mix(c.bg, c.hot, 0.11), mix(c.bg, c.hot, 0.22), t), fill(max(sun, cut)));
  float z = p.y - hz;
  float n = round(log(max(z, 1.0) / 6.0) / log(1.35));
  float line = abs(z - 6.0 * pow(1.35, n)) - (1.0 + 0.3 * n);
  float len = abs(p.x - o.x) - rad * (0.3 + 0.9 * spec(0.12 + 0.06 * n));
  return mix(col, mix(c.bg, c.hot, 0.14), fill(max(max(line, len), 2.0 - z)));
}

// Op-art zigzags; the bass stretches them.
vec3 zigzag(vec2 p, Pal c, float s) {
  float P = 90.0 + 50.0 * s;
  float A = 6.0 + 20.0 * ENERGY + 10.0 * BOUNCE;
  float tri = abs(fract(p.x / P + s) - 0.5) * 4.0 - 1.0;
  float y = p.y + A * tri * (0.7 + 0.3 * sin(p.y * 0.006 + s * 5.0));
  float S = 30.0 + 10.0 * s;
  float f = y / S;
  float idx = floor(f);
  vec3 tone = mod(idx, 5.0) < 1.0 ? c.t3 : (mod(idx, 2.0) < 1.0 ? c.t1 : c.t2);
  float mask = 0.5 + 0.5 * smoothstep(0.0, R.y * 0.45, p.y);
  return mix(c.bg, tone, fill((abs(fract(f) - 0.5) - 0.22) * S) * mask);
}

// The Vertigo spiral, always turning: the music sets its speed (uSpin); on the beat it zooms out a
// touch and its centre catches the accent.
vec3 vertigo(vec2 p, Pal c, float s) {
  vec2 d = p - vec2(R.x * (0.68 + 0.1 * s), R.y * 0.4);
  float r = max(length(d), 1.0);
  float a = atan(d.y, d.x);
  float arms = 3.0;
  float twist = 2.2 + 0.6 * s;
  // on the beat the spiral pushes outward a little and settles back: a small dolly zoom
  float f = arms * a / 6.2832 + twist * log(r) - uSpin - 0.16 * PULSE;
  float g = length(vec2(arms / (6.2832 * r), twist / r));
  float fade = smoothstep(10.0, 60.0, r) * (1.0 - smoothstep(R.y * 0.6, R.y * 1.15, r));
  float half_ = 0.22 + 0.07 * ENERGY;
  // the arms near the centre catch the accent on the beat
  vec3 arm = mix(c.t1, c.t3, PULSE * (1.0 - smoothstep(0.0, R.y * 0.3, r)));
  vec3 col = mix(c.bg, arm, fill((abs(fract(f) - 0.5) - half_) / g) * fade);
  return mix(col, c.t3, fill(r - 7.0 - 4.0 * BOUNCE - 6.0 * PULSE));
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash2(i);
  float b = hash2(i + vec2(1.0, 0.0));
  float c = hash2(i + vec2(0.0, 1.0));
  float d = hash2(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

// Secret Agent: a dark room at night. Smoke hangs in the air and curls slowly upward; light falls
// through venetian blinds as long rays that drift like the lamps of passing cars, and specks of
// dust glint in them. Each gap between the slats opens with its own stretch of the spectrum; the light
// itself barely changes colour (a slight warmth on the beat), the dust glints on the beat and the smoke
// thickens with the bass and surges on each beat (speeds up, never jumps).
vec3 noir(vec2 p, Pal c, float s) {
  float t = uTime;
  vec2 q = p / R.y * 2.4;
  // smoke curls faster when the music is fuller (FLOW) and breathes with the bass
  vec2 warp = vec2(fbm(q + vec2(0.0, FLOW * 0.06)), fbm(q + vec2(5.2, 1.3) - vec2(0.0, FLOW * 0.05)));
  float smoke = fbm(q * 1.2 + 1.8 * warp + vec2(s * 7.0, FLOW * 0.035));
  smoke = smoothstep(0.3, 0.8, smoke) * (0.55 + 0.6 * BASS);
  vec3 col = mix(c.bg, mix(c.bg, c.ink, 0.15 + 0.04 * SWELL), smoke * 0.75);
  // rays from a window up and to the right
  float ang = 2.2 + 0.12 * sin(t * 0.07 + s * 6.0);
  vec2 dir = vec2(cos(ang), sin(ang));
  vec2 d = p - vec2(R.x * 1.02, R.y * 0.02);
  float along = dot(d, dir);
  float across = dot(d, vec2(-dir.y, dir.x));
  // each gap between the slats is one stretch of the spectrum, lows at the top edge of the beam and
  // highs at the bottom: it opens wider as its frequencies play, like the bars of a level meter
  float k = floor(across / 30.0);
  float pos = clamp(((k + 0.5) * 30.0 + R.y * 0.39) / (R.y * 0.68), 0.0, 1.0);
  float open = 0.12 + 0.12 * ENERGY + 0.5 * spec(0.04 + 0.8 * pos);
  float slat = smoothstep(open * 0.5 + 0.08, open * 0.5 - 0.08, abs(fract(across / 30.0) - 0.5));
  float band = smoothstep(R.y * 0.34, R.y * 0.26, abs(across + R.y * 0.05));
  float reach = smoothstep(-20.0, 60.0, along) * (1.0 - smoothstep(R.y * 0.6, R.y * 1.5, along));
  float beam = slat * band * reach;
  // the light pulses gently on the beat and rises a little as the music builds
  col = mix(col, vec3(0.98, 0.66, 0.26), 0.2 * beam * (0.25 + 0.75 * smoke) * (0.85 + 0.25 * PULSE));
  // the lamp outside the window glows into the room along the rays and flares on the beat
  float lamp = exp(-length(p - vec2(R.x * 0.86, R.y * 0.16)) / (R.y * 0.42));
  col = mix(col, vec3(1.0, 0.7, 0.3), lamp * (0.08 + 0.08 * PULSE));
  // dust drifting up through the light
  vec2 g = (p + vec2(0.0, t * 6.0)) / 26.0;
  vec2 gi = floor(g);
  vec2 off = 0.2 + 0.6 * vec2(hash2(gi), hash2(gi + 17.0));
  float speck = length(fract(g) - off) * 26.0 - (0.8 + 0.8 * hash2(gi + 3.0));
  float twinkle = 0.5 + 0.5 * sin(t * 2.0 + hash2(gi) * 30.0);
  // the dust in the light glints on the beat
  return mix(col, vec3(1.0, 0.85, 0.6), 0.5 * fill(speck) * beam * twinkle * (0.3 + 0.5 * uAudio.z + 0.9 * PULSE));
}

float capsule(vec2 q, float w, float h) {
  q.y = max(abs(q.y) - max(h - w, 0.0) * 0.5, 0.0);
  return length(q) - w * 0.5;
}
float box(vec2 q, vec2 b) {
  vec2 d = abs(q) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
// Leaf-shaped counter (two overlapping circles) that opens as "open" rises.
float leaf(vec2 q, float rl, float open) {
  float o = rl * (0.86 - 0.16 * open);
  return max(length(q - vec2(o, 0.0)), length(q + vec2(o, 0.0))) - rl;
}
// A bowl: the right half of an ellipse, flat side at q.x = 0.
float bowl(vec2 q, float rx, float ry) {
  float e = (length(vec2(q.x / rx, q.y / ry)) - 1.0) * min(rx, ry);
  return max(e, -q.x);
}

// Geometric letters in the manner of the Bossa Beyond sleeve, built from round-ended strokes, bowls
// and leaf-shaped counters. q: from the letter's left edge, y from its middle; about 2w wide, h tall.
// 0 B, 1 O, 2 S, 3 A, 4 E, 5 Y, 6 N, 7 D
float glyph(int ch, vec2 q, float w, float h, float open) {
  float stem = capsule(q - vec2(w * 0.5, 0.0), w, h);
  float d;
  if (ch == 0) {
    vec2 up = vec2(w * 0.5, -h * 0.25);
    vec2 dn = vec2(w * 0.5, h * 0.25);
    d = min(stem, min(bowl(q - up, w * 1.4, h * 0.25), bowl(q - dn, w * 1.4, h * 0.25)));
    d = max(d, -leaf(q - vec2(w * 1.2, -h * 0.25), h * 0.11, open));
    d = max(d, -leaf(q - vec2(w * 1.2, h * 0.25), h * 0.11, open));
  } else if (ch == 1) {
    d = max(capsule(q - vec2(w, 0.0), 2.0 * w, h), -leaf(q - vec2(w, 0.0), h * 0.3, open));
  } else if (ch == 2) {
    d = min(bowl(vec2(w - q.x, q.y + h * 0.25), w, h * 0.25), bowl(q - vec2(w, h * 0.25), w, h * 0.25));
  } else if (ch == 3 || ch == 6) {
    d = max(capsule(q - vec2(w, h * 0.5), 2.0 * w, 2.0 * h), q.y - h * 0.5);
    if (ch == 3) {
      d = max(d, -leaf(q - vec2(w, -h * 0.14), h * 0.2, open));
      d = max(d, -box(q - vec2(w, h * 0.38), vec2(w * 0.26, h * 0.14)));
    } else {
      d = max(d, -box(q - vec2(w, h * 0.22), vec2(w * 0.3, h * 0.3)));
    }
  } else if (ch == 4) {
    float t = w * 0.8;
    d = min(stem, capsule((q - vec2(w, -h * 0.5 + t * 0.5)).yx, t, 2.0 * w));
    d = min(d, capsule((q - vec2(w * 0.9, 0.0)).yx, t, 1.8 * w));
    d = min(d, capsule((q - vec2(w, h * 0.5 - t * 0.5)).yx, t, 2.0 * w));
  } else if (ch == 5) {
    float u = max(capsule(q - vec2(w, -h * 0.5), 2.0 * w, h * 1.1), -h * 0.5 - q.y);
    u = max(u, -box(q - vec2(w, -h * 0.38), vec2(w * 0.26, h * 0.14)));
    d = min(u, capsule(q - vec2(w, h * 0.26), w, h * 0.48));
  } else {
    d = min(stem, max(bowl(q - vec2(w * 0.5, 0.0), w * 1.5, h * 0.5), -leaf(q - vec2(w * 1.25, 0.0), h * 0.24, open)));
  }
  return d;
}

// Bossa Beyond: the station's name set like its sleeve. BOSSA and BEYOND overprinted in orange, blue,
// magenta, green and navy, grey ghost rows above and below. Each letter stretches with its part of the
// spectrum; the leaf counters open with the mids.
vec3 bossa(vec2 p, Pal c, float s) {
  const vec3 INKS[5] = vec3[5](
    vec3(0.91, 0.40, 0.17), vec3(0.11, 0.55, 0.82), vec3(0.87, 0.10, 0.42),
    vec3(0.09, 0.58, 0.31), vec3(0.17, 0.18, 0.42));
  const int BOSSA[5] = int[5](0, 1, 2, 2, 3);
  const int BEYOND[6] = int[6](0, 4, 5, 1, 6, 7);
  float w = clamp(R.x / 12.5, 30.0, 70.0);
  float pitch = w * 1.7;
  float h0 = R.y * 0.25;
  float gapY = R.y * 0.29;
  float y0 = R.y * 0.115;
  float row = clamp(floor((p.y - y0) / gapY + 0.5), 0.0, 3.0);
  bool ghost = row == 0.0 || row == 3.0;
  bool beyond = row == 0.0 || row == 2.0;
  int n = beyond ? 6 : 5;
  float period = float(n) * pitch + w * 1.5;
  float xi = p.x - R.x * 0.045 + (ghost ? pitch * 1.3 : 0.0);
  float xw = xi - floor(xi / period) * period;
  int j = int(floor(xw / pitch));
  vec3 col = c.bg;
  for (int k = 0; k < 2; k++) {
    int idx = j - k;
    if (idx < 0 || idx >= n) continue;
    float lx = xw - float(idx) * pitch;
    float v = spec((p.x - lx + w + uStage.x) / uRes.x);
    float h = h0 * (0.86 + 0.1 * v + 0.08 * ENERGY) + 6.0 * BOUNCE;
    float d = glyph(beyond ? BEYOND[idx] : BOSSA[idx], vec2(lx, p.y - (y0 + row * gapY)), w, h, ENERGY);
    vec3 tint = ghost ? vec3(0.62, 0.6, 0.7) : INKS[(idx + int(row) * 2) % 5];
    col *= mix(vec3(1.0), tint, (ghost ? 0.2 : 0.3) * fill(d));
  }
  return col;
}

// One palm frond: a curved rib with leaflets cut by slanted gaps; "rustle" ripples the leaflets.
float frond(vec2 p, vec2 base, float ang, float len, float wid, float bend, float rustle) {
  vec2 q = p - base;
  vec2 l = vec2(cos(ang) * q.x + sin(ang) * q.y, -sin(ang) * q.x + cos(ang) * q.y);
  float t = clamp(l.x / len, 0.0, 1.0);
  float v = l.y - bend * len * t * t;
  float half_ = wid * sin(3.1416 * t) * (1.0 - 0.3 * t) + 1.5;
  float d = max(abs(v) - half_, max(-l.x, l.x - len));
  float pitch = 14.0;
  float ph = (l.x - abs(v) * 0.9) / pitch + rustle * sin(l.x * 0.045 - uTime * 7.0);
  float gap = 1.6 - (0.5 - abs(fract(ph) - 0.5)) * pitch;
  return abs(v) > 3.0 ? max(d, gap) : d;
}

// Tiki Time: a tiki bar. A bamboo wall whose canes light up with the spectrum, torches glowing from
// below and flaring on the beat, palm-frond shadows swaying in the corners and rustling on the beat.
vec3 tiki(vec2 p, Pal c, float s) {
  float cw = 30.0;
  float ci = floor(p.x / cw);
  float cane = abs(p.x - (ci + 0.5) * cw) - (cw * 0.5 - 2.0);
  float seg = 90.0 + 50.0 * hash1(ci + s * 3.0);
  float node = (0.5 - abs(fract((p.y + hash1(ci + 7.0) * seg) / seg) - 0.5)) * seg - 1.2;
  // each cane lights up with its part of the spectrum
  float lit = spec(((ci + 0.5) * cw + uStage.x) / uRes.x);
  vec3 col = mix(c.bg, mix(c.t1, mix(c.bg, vec3(1.0, 0.85, 0.6), 0.16), lit), 0.75 * fill(cane));
  col = mix(col, c.t2, fill(max(cane, node)));
  // tiki torches below: a warm flickering glow from the lower corners that flares on the beat
  float flicker = 0.75 + 0.25 * vnoise(vec2(uTime * 3.0, s * 10.0));
  float glow = exp(-length(p - vec2(0.0, R.y)) / (R.y * 0.3)) + exp(-length(p - vec2(R.x, R.y)) / (R.y * 0.3));
  col = mix(col, vec3(1.0, 0.72, 0.32), glow * (0.12 + 0.3 * PULSE) * flicker);
  // fronds: a slow, even sway that widens with fuller music; on the beat their leaflets rustle
  float amp = 0.03 + 0.04 * ENERGY;
  float r = 0.35 * PULSE;
  float d = frond(p, vec2(-0.05, -0.08) * R, 0.55 + amp * sin(SWAY), R.x * 0.62, R.y * 0.13, 0.25, r);
  d = min(d, frond(p, vec2(1.06, -0.04) * R, 2.5 - amp * sin(SWAY * 0.8 + 2.0), R.x * 0.5, R.y * 0.11, -0.25, r));
  d = min(d, frond(p, vec2(-0.06, 1.06) * R, -0.5 + amp * sin(SWAY * 1.1 + 4.0), R.x * 0.56, R.y * 0.12, -0.2, r));
  return mix(col, mix(c.bg, vec3(0.17, 0.05, 0.04), 0.3), fill(d));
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
  c.ink = uInk[k];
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
    case 7: col = noir(p, c, s); break;
    case 8: col = bossa(p, c, s); break;
    case 9: col = tiki(p, c, s); break;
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
    for (const n of ["uRes", "uScale", "uTime", "uBg", "uInk", "uHot", "uPat", "uSeed", "uWipe", "uAudio", "uSpin", "uMotion", "uPulse", "uSpec", "uStage"])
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
  // Big shapes never follow the raw bands, which flicker. They follow:
  // - energy: how full the music is, eased over about half a second;
  // - bounce: a spring that every beat kicks, so shapes dip and settle in time with the music;
  // - sway phase: a speed with inertia, never reset;
  // - pulse: a quick envelope on every beat (Tiki's torches and leaflets);
  // - swell: how the music stands against the last few seconds, 0.5 as usual, higher as it builds;
  // - bass: the low end, eased over a second or so;
  // - flow: a clock that runs faster as the music fills out;
  // - age: seconds since the last sonar ping, which a beat starts only once the previous has faded.
  let energy = 0;
  let pulse = 0;
  let swell = 0.5;
  let body = 0;
  let bodyAvg = 0;
  let bass = 0;
  let flow = 0;
  let age = 9;
  let bounce = 0;
  let bounceVel = 0;
  let beatsSeen = 0;
  let sway = 0;
  const SWAY_WRAP = 20 * Math.PI; // keeps sin(SWAY * 0.8) and sin(SWAY * 1.1) continuous across the wrap
  const move = (dt: number, now: number) => {
    const playing = status.peek() === "playing";
    const full = playing ? Math.min(1, 0.5 * features.low + 0.3 * features.mid + 0.2 * features.high) : 0;
    energy += (full - energy) * (1 - Math.exp(-dt / 0.5));
    const t = now / 1000;
    const dir = Math.tanh(3 * Math.sin(t * 0.045 + cur.seed * 6.28) + 1.2 * Math.sin(t * 0.11 + 1.3));
    if (features.beats !== beatsSeen) {
      beatsSeen = features.beats;
      if (playing) {
        bounceVel += 5;
        if (age > 2.4) age = 0;
        spinVel += 0.05 * Math.sign(dir || 1);
      }
    }
    pulse += (features.kick - pulse) * Math.min(1, dt * 22);
    const low = playing ? features.low : 0;
    const level = playing ? 0.6 * features.low + 0.4 * features.mid : 0;
    body += (level - body) * Math.min(1, dt * (level > body ? 6 : 3));
    bodyAvg += (body - bodyAvg) * Math.min(1, dt / 4);
    swell = Math.max(0, Math.min(1, 0.5 + 3 * (body - bodyAvg)));
    bass += (low - bass) * Math.min(1, dt * (low > bass ? 2.5 : 1));
    flow = (flow + dt * (playing ? 0.4 + 1.4 * energy + 1.8 * pulse : 0.15)) % 10000;
    age = Math.min(age + dt, 9);
    const w0 = 2 * Math.PI * 1.8;
    bounceVel += (-w0 * w0 * bounce - 2 * 0.42 * w0 * bounceVel) * dt;
    bounce += bounceVel * dt;
    spinVel += ((playing ? dir * (0.12 + 0.3 * energy) : 0) - spinVel) * Math.min(1, dt * 1.2);
    spin = (spin + spinVel * dt) % 1;
    sway = (sway + dt * (playing ? 0.5 + 1.1 * energy : 0.25)) % SWAY_WRAP;
  };
  if (import.meta.env.DEV)
    (window as unknown as { __motion: () => object }).__motion = () => ({ energy, pulse, swell, bass, flow, age, bounce, sway, spin, beats: features.beats, bpm: features.period ? 60 / features.period : 0, steadiness: features.steadiness, low: features.low, mid: features.mid, high: features.high });
  const moving = () =>
    Math.abs(spinVel) > 0.002 || energy > 0.002 || body + bass > 0.004 || Math.abs(bounce) + Math.abs(bounceVel) > 0.002;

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
    // On big screens the block is a centred frame, so the stage keeps its offset too.
    const block = document.querySelector<HTMLElement>(".block");
    const b = block?.getBoundingClientRect();
    stage = b && getComputedStyle(block!).position === "sticky" ? [b.x, b.y, b.width, b.height] : [0, 0, w, h];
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
    gl.uniform4f(loc.uMotion, energy, bounce, swell, sway);
    gl.uniform4f(loc.uPulse, pulse, bass, flow, age);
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
      move(dt, now);
    }
    const st = status.peek();
    const live =
      !reduced.matches && (st === "playing" || st === "connecting" || !features.settled || moving());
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
