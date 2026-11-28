import { signal, computed } from "@preact/signals";
import { pickStream, type Quality, type Station, type StreamOption } from "./stations";
import { load, save } from "./persist";

export type Status = "idle" | "connecting" | "playing" | "reconnecting" | "paused" | "failed";

/** Give up and pause after the stream has been gone this long. */
export const GIVE_UP_MS = 60_000;
/** Playing but the clock has not moved for this long: treat as a dead stream. */
const STALL_MS = 10_000;
/** Connecting for this long without sound: try the next mirror. */
const CONNECT_TIMEOUT_MS = 15_000;

const SETTINGS_KEY = "radio.settings.v1";
interface Settings {
  quality: Quality;
  volume: number;
  muted: boolean;
  lastStation?: string;
}
const settings: Settings = { quality: "max", volume: 0.8, muted: false, ...load(SETTINGS_KEY, {}) };

export const status = signal<Status>("idle");
export const station = signal<Station | null>(null);
export const stream = signal<StreamOption | null>(null);
export const quality = signal<Quality>(settings.quality);
export const volume = signal(settings.volume);
export const muted = signal(settings.muted);
/** Seconds until the next reconnect attempt while reconnecting. */
export const retryIn = signal(0);
/** Seconds left before giving up while reconnecting. */
export const giveUpIn = signal(0);
export const failure = signal<string | null>(null);
export const lastStationId = settings.lastStation;

export const isOn = computed(() =>
  ["connecting", "playing", "reconnecting"].includes(status.value),
);

function persist() {
  save(SETTINGS_KEY, {
    quality: quality.value,
    volume: volume.value,
    muted: muted.value,
    lastStation: station.value?.id,
  } satisfies Settings);
}

/*
 * Two elements. `fx` asks for CORS so its sound can be analysed for the waves; every station
 * checked on 28 Nov 2026 allows it. `plain` is the fallback for a stream that stops sending CORS:
 * through the analyser such a stream would be silent, so it plays here without visuals.
 */
/**
 * The volume control's position (0..1) as a gain. Ears hear loudness in ratios, so each of the seven
 * strips halves it (-6 dB): the top strip is full volume, the lowest 1/64 of it.
 */
const loudness = (v: number) => (v <= 0 ? 0 : Math.pow(2, -(1 - v) * 7));

const fx = new Audio();
fx.crossOrigin = "anonymous";
const plain = new Audio();
for (const el of [fx, plain]) {
  el.preload = "none";
  el.volume = loudness(settings.volume);
  el.muted = settings.muted;
}
let audio = fx;
/** Stations that played only without CORS this session. */
const noCors = new Set<string>();
/** Stations that played through `fx` this session. */
const fxWorked = new Set<string>();

// Web Audio graph: fx → analyser → gain → speakers. Built on the first click (autoplay rules).
let ctx: AudioContext | null = null;
let gain: GainNode | null = null;
let analyserNode: AnalyserNode | null = null;
/** iOS suspends Web Audio when the screen locks, which would stop the radio: skip the graph there. */
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function ensureGraph() {
  if (ctx || isIOS) {
    ctx?.resume().catch(() => {});
    return;
  }
  try {
    ctx = new AudioContext();
    const source = ctx.createMediaElementSource(fx);
    analyserNode = ctx.createAnalyser();
    analyserNode.fftSize = 2048;
    // Light smoothing keeps kick drums sharp enough to detect; the backdrop smooths for display itself.
    analyserNode.smoothingTimeConstant = 0.5;
    gain = ctx.createGain();
    source.connect(analyserNode).connect(gain).connect(ctx.destination);
    fx.volume = 1; // the gain node carries the volume now
    applyVolume();
  } catch {
    ctx = null; // no Web Audio: fx plays directly, the waves fall back to drifting
  }
}

/** The analyser while the sound actually flows through it, else null. */
export function getAnalyser(): AnalyserNode | null {
  return analyserNode && audio === fx && ctx?.state === "running" ? analyserNode : null;
}

function applyVolume() {
  const v = loudness(volume.value);
  const m = muted.value;
  plain.volume = v;
  plain.muted = m;
  if (gain && ctx) {
    fx.volume = 1;
    fx.muted = false;
    gain.gain.setTargetAtTime(m ? 0 : v, ctx.currentTime, 0.03);
  } else {
    fx.volume = v;
    fx.muted = m;
  }
}

let active = false; // we want sound
let attempt = 0;
let outageStart: number | null = null;
let connectStarted = 0;
let lastClock = 0;
let lastClockAt = 0;
let retryTimer: number | undefined;
let mirrors: string[] = [];
/** The URL we last asked the element to play; events for anything else are stale. */
let expectedSrc = "";
const playlistCache = new Map<string, string[]>();

async function resolve(s: StreamOption): Promise<string[]> {
  if (!s.url.endsWith(".pls")) return [s.url];
  const cached = playlistCache.get(s.url);
  if (cached) return cached;
  try {
    const text = await (await fetch(s.url)).text();
    const urls = [...text.matchAll(/^File\d+=(.+)$/gm)].map((m) =>
      m[1].trim().replace(/^http:/, "https:"),
    );
    if (urls.length) {
      playlistCache.set(s.url, urls);
      return urls;
    }
  } catch {
    /* fall through */
  }
  // SomaFM fallback: the playlist name maps onto a direct mount.
  return [s.url];
}

/**
 * laut.fm opens the first connection from a listener with a short clip (an ID3-tagged file titled
 * "lautfm", about 9 s) and leaves it out of connections that follow within a few minutes; that is why
 * pausing and resuming skips it. So before the player connects, a silent request takes the clip:
 * if the stream opens with an ID3 tag, it reads on through the clip and the first burst, then lets go.
 * Without a tag it lets go at once. Either way the player connects next.
 */
async function takeIntro(url: string): Promise<void> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), 4000);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: "no-store" });
    const reader = res.body?.getReader();
    if (!reader) return;
    const { value } = await reader.read();
    if (!value || value[0] !== 0x49 || value[1] !== 0x44 || value[2] !== 0x33) return; // "ID3"
    let got = value.length;
    const until = performance.now() + 2500;
    while (got < 400_000 && performance.now() < until) {
      const r = await reader.read();
      if (r.done) break;
      got += r.value.length;
    }
  } catch {
    /* the player connects anyway */
  } finally {
    window.clearTimeout(timer);
    ctl.abort();
  }
}
const hasIntro = (url: string) => /\.stream\.laut\.fm\//.test(url);

async function connect() {
  const st = station.value;
  if (!st || !active) return;
  clearTimeout(retryTimer);
  const s = pickStream(st, quality.value);
  stream.value = s;
  if (attempt === 0 || !mirrors.length) mirrors = await resolve(s);
  if (!active || station.value !== st) return;

  // A station that has not yet played through fx gets every other retry on the plain element,
  // in case its CORS headers are what fails.
  const usePlain = noCors.has(st.id) || (attempt % 2 === 1 && !fxWorked.has(st.id));
  const el = usePlain ? plain : fx;
  if (el !== audio) {
    clearSrc();
    audio.pause();
    audio = el;
  }

  const base = mirrors[Math.floor(attempt / 2) % mirrors.length];
  const url = attempt === 0 ? base : `${base}${base.includes("?") ? "&" : "?"}r=${Date.now()}`;
  status.value = outageStart ? "reconnecting" : "connecting";
  // (not on iOS, which only lets a click start sound if play() follows it without waiting)
  if (attempt === 0 && !isIOS && hasIntro(base)) {
    await takeIntro(base);
    if (!active || station.value !== st) return;
  }
  connectStarted = Date.now();
  lastClock = 0;
  expectedSrc = url;
  audio.src = url;
  try {
    await audio.play();
  } catch (err) {
    if ((err as DOMException).name === "NotAllowedError") {
      // Autoplay blocked (e.g. restored session): wait for a click.
      stop("paused");
      return;
    }
    // The "error" event may already have handled this attempt.
    if ((err as DOMException).name !== "AbortError" && expectedSrc === url) scheduleReconnect();
  }
}

function scheduleReconnect() {
  if (!active) return;
  const now = Date.now();
  outageStart ??= now;
  if (now - outageStart >= GIVE_UP_MS) return giveUp();
  attempt += 1;
  const delay = Math.min(1000 * 2 ** (attempt - 1), 10_000);
  giveUpIn.value = Math.ceil((GIVE_UP_MS - (now - outageStart)) / 1000);
  status.value = "reconnecting";
  clearSrc();
  retryIn.value = Math.ceil(delay / 1000);
  clearTimeout(retryTimer);
  retryTimer = window.setTimeout(connect, delay);
}

function clearSrc() {
  // Clearing src makes the element fire "error"/"emptied"; expectedSrc="" marks those as ours.
  expectedSrc = "";
  audio.removeAttribute("src");
  audio.load();
}

function giveUp() {
  const name = station.value?.name ?? "Stream";
  stop("failed");
  failure.value = `${name} did not come back for ${GIVE_UP_MS / 1000} seconds. Playback is paused.`;
  notify(failure.value);
}

function stop(next: Status) {
  active = false;
  clearTimeout(retryTimer);
  audio.pause();
  clearSrc();
  outageStart = null;
  attempt = 0;
  retryIn.value = 0;
  giveUpIn.value = 0;
  status.value = next;
}

function notify(text: string) {
  try {
    if ("Notification" in window && Notification.permission === "granted" && document.hidden) {
      new Notification("Radio paused", { body: text, tag: "radio-failure" });
    }
  } catch {
    /* notifications unavailable */
  }
}

const isCurrent = (el: HTMLAudioElement) =>
  active && el === audio && expectedSrc !== "" && el.src === expectedSrc;

for (const el of [fx, plain]) {
  el.addEventListener("playing", () => {
    if (!isCurrent(el)) return;
    const id = station.value?.id;
    if (id) (el === fx ? fxWorked : noCors).add(id);
    status.value = "playing";
    outageStart = null;
    attempt = 0;
    failure.value = null;
    lastClockAt = Date.now();
  });
  for (const ev of ["error", "ended"] as const) {
    el.addEventListener(ev, () => {
      if (isCurrent(el)) scheduleReconnect();
    });
  }
}

// Watchdog: catches silent stalls that raise no event, and counts down the UI timers.
window.setInterval(() => {
  if (!active) return;
  const now = Date.now();
  if (outageStart) giveUpIn.value = Math.max(0, Math.ceil((GIVE_UP_MS - (now - outageStart)) / 1000));
  if (retryIn.value > 0 && status.value === "reconnecting") retryIn.value -= 1;

  if (status.value === "playing") {
    if (audio.currentTime !== lastClock) {
      lastClock = audio.currentTime;
      lastClockAt = now;
    } else if (now - lastClockAt > STALL_MS) {
      scheduleReconnect();
    }
  } else if (
    (status.value === "connecting" || status.value === "reconnecting") &&
    audio.src &&
    now - connectStarted > CONNECT_TIMEOUT_MS
  ) {
    scheduleReconnect();
  }
}, 1000);

window.addEventListener("online", () => {
  if (active && status.value === "reconnecting") {
    attempt = Math.max(attempt, 1);
    connect();
  }
});

// Public API ---------------------------------------------------------------

export function play(st: Station) {
  if (station.value?.id === st.id && isOn.value) return;
  ensureGraph();
  station.value = st;
  failure.value = null;
  active = true;
  attempt = 0;
  outageStart = null;
  mirrors = [];
  persist();
  connect();
}

export function pause() {
  stop("paused");
}

export function toggle(st?: Station) {
  const target = st ?? station.value;
  if (!target) return;
  if (station.value?.id === target.id && isOn.value) pause();
  else play(target); // always a fresh connection, so resuming lands on the live edge
}

export function retry() {
  if (station.value) toggle(station.value);
}

export function setQuality(q: Quality) {
  quality.value = q;
  persist();
  if (active && station.value) {
    attempt = 0;
    mirrors = [];
    connect();
  }
}

export function setVolume(v: number) {
  volume.value = Math.min(1, Math.max(0, v));
  if (volume.value > 0 && muted.value) muted.value = false;
  applyVolume();
  persist();
}

export function setMuted(m: boolean) {
  muted.value = m;
  applyVolume();
  persist();
}

export function askNotifications() {
  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission().catch(() => {});
  }
}

// Dev-only handle for testing failure recovery from the console.
if (import.meta.env.DEV) {
  (window as unknown as { __radio: unknown }).__radio = {
    get audio() {
      return audio;
    },
    status,
    station,
    getAnalyser,
  };
}
