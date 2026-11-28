import { effect, signal } from "@preact/signals";
import { isOn, station, status } from "./engine";
import { findCover } from "./covers";
import { fetchNowPlaying, isStationId, trackKey, type Track } from "./meta";
import { load, save } from "./persist";

export interface SavedTrack extends Track {
  stationId: string;
  stationName: string;
  at: number;
}

const FAV_STATIONS = "radio.favStations.v1";
const FAV_TRACKS = "radio.favTracks.v1";
const HISTORY = "radio.history.v1";
const HISTORY_MAX = 500;
const POLL_MS = 15_000;

export const favStations = signal<string[]>(load(FAV_STATIONS, []));
export const favTracks = signal<SavedTrack[]>(load(FAV_TRACKS, []));
export const history = signal<SavedTrack[]>(load(HISTORY, []));
export const nowPlaying = signal<Track | null>(null);
/** True from a station change until its first now-playing answer (or failure) arrives. */
export const metaLoading = signal(false);

export function toggleFavStation(id: string) {
  const cur = favStations.value;
  favStations.value = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
  save(FAV_STATIONS, favStations.value);
}

export function isFavTrack(t: Track): boolean {
  const k = trackKey(t);
  return favTracks.value.some((x) => trackKey(x) === k);
}

export function toggleFavTrack(t: Track, stationId: string, stationName: string) {
  const k = trackKey(t);
  favTracks.value = isFavTrack(t)
    ? favTracks.value.filter((x) => trackKey(x) !== k)
    : [{ ...t, stationId, stationName, at: Date.now() }, ...favTracks.value];
  save(FAV_TRACKS, favTracks.value);
}

export function clearHistory() {
  history.value = [];
  save(HISTORY, []);
}

// Reads with peek(): record() runs inside effects and must not subscribe them to history.
function record(t: Track) {
  const st = station.peek();
  if (!st || isStationId(t, st)) return;
  const list = history.peek();
  const last = list[0];
  if (last && last.stationId === st.id && trackKey(last) === trackKey(t)) {
    // Same song: just fill in a cover that arrived later.
    if (t.cover && !last.cover) {
      history.value = [{ ...last, cover: t.cover }, ...list.slice(1)];
      save(HISTORY, history.value);
    }
    return;
  }
  history.value = [
    { ...t, stationId: st.id, stationName: st.name, at: Date.now() },
    ...list,
  ].slice(0, HISTORY_MAX);
  save(HISTORY, history.value);
}

// Now-playing poller: only for the station on air, only while it is on.
let timer: number | undefined;
let ctrl: AbortController | null = null;
let polledStation: string | null = null;

async function poll() {
  const st = station.value;
  if (!st) return;
  ctrl?.abort();
  ctrl = new AbortController();
  try {
    const t = await fetchNowPlaying(st, ctrl.signal);
    if (station.value !== st) return;
    metaLoading.value = false;
    if (!t) {
      nowPlaying.value = null;
      return;
    }
    const prev = nowPlaying.value;
    const same = prev && trackKey(prev) === trackKey(t);
    const next = same ? { ...t, cover: t.cover ?? prev.cover } : t;
    nowPlaying.value = next;
    if (status.value === "playing") record(next);
    if (!same && !next.cover && !isStationId(next, st)) {
      const cover = await findCover(next);
      if (cover && nowPlaying.value && trackKey(nowPlaying.value) === trackKey(next)) {
        nowPlaying.value = { ...nowPlaying.value, cover };
        if (status.value === "playing") record(nowPlaying.value);
      }
    }
  } catch (err) {
    // Keep the last known track; a superseded request is not a failure.
    if ((err as DOMException).name !== "AbortError" && station.value === st) metaLoading.value = false;
  }
}

effect(() => {
  const st = station.value;
  const on = isOn.value;
  clearInterval(timer);
  if (st?.id !== polledStation) {
    polledStation = st?.id ?? null;
    nowPlaying.value = null;
    metaLoading.value = !!st;
  }
  if (!st) return;
  // Show what's on even before pressing play, then keep polling while on air.
  poll();
  if (on) timer = window.setInterval(poll, POLL_MS);
});

// Record the track that was already showing once sound actually starts.
effect(() => {
  const t = nowPlaying.value;
  if (status.value === "playing" && t) record(t);
});
