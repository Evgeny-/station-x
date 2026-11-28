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

const audio = new Audio();
audio.preload = "none";
audio.volume = settings.volume;
audio.muted = settings.muted;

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

async function connect() {
  const st = station.value;
  if (!st || !active) return;
  clearTimeout(retryTimer);
  const s = pickStream(st, quality.value);
  stream.value = s;
  if (attempt === 0 || !mirrors.length) mirrors = await resolve(s);
  if (!active || station.value !== st) return;

  const base = mirrors[attempt % mirrors.length];
  const url = attempt === 0 ? base : `${base}${base.includes("?") ? "&" : "?"}r=${Date.now()}`;
  status.value = outageStart ? "reconnecting" : "connecting";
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

const isCurrent = () => active && expectedSrc !== "" && audio.src === expectedSrc;

audio.addEventListener("playing", () => {
  if (!isCurrent()) return;
  status.value = "playing";
  outageStart = null;
  attempt = 0;
  failure.value = null;
  lastClockAt = Date.now();
});
for (const ev of ["error", "ended", "stalled"] as const) {
  audio.addEventListener(ev, () => {
    if (!isCurrent()) return;
    // "stalled" fires harmlessly during buffering; the watchdog decides.
    if (ev === "stalled") return;
    scheduleReconnect();
  });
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
  audio.volume = volume.value;
  if (volume.value > 0 && muted.value) setMuted(false);
  persist();
}

export function setMuted(m: boolean) {
  muted.value = m;
  audio.muted = m;
  persist();
}

export function askNotifications() {
  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission().catch(() => {});
  }
}

// Dev-only handle for testing failure recovery from the console.
if (import.meta.env.DEV) {
  (window as unknown as { __radio: unknown }).__radio = { audio, status, station };
}
