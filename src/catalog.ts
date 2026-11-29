import { computed, signal } from "@preact/signals";
import { isOn, lastStationId, station } from "./engine";
import { favStations } from "./library";
import { opened, slug } from "./route";
import { loadSoma, sortFeatured, STATIC_STATIONS, type Station } from "./stations";

export const stations = signal<Station[]>(sortFeatured(STATIC_STATIONS));

/** The main list: liked stations float to the top, in their usual order. */
export const mainList = computed(() => {
  const favs = favStations.value;
  const all = stations.value;
  const liked = all.filter((s) => favs.includes(s.id));
  const rest = all.filter((s) => s.featured && !favs.includes(s.id));
  return { liked, rest };
});

/** Everything else, alphabetical, under "more stations". */
export const moreList = computed(() =>
  stations.value
    .filter((s) => !s.featured && !favStations.value.includes(s.id))
    .sort((a, b) => a.name.localeCompare(b.name)),
);

/** Where a first visit starts. */
const DEFAULT_STATION = "soma:secretagent";

/**
 * Selects the station to start on: the one in the address, else the last one listened to,
 * else the default (a SomaFM station, so it cannot win before their list is in).
 * `complete` says whether that list is in; until then an address not found may still be theirs.
 */
function restore(list: Station[], complete: boolean) {
  if (station.value) return;
  const named = list.find((s) => slug(s.name) === opened);
  if (!named && opened && !complete) return;
  const byId = (id?: string) => list.find((s) => s.id === id);
  station.value = named ?? byId(lastStationId) ?? byId(DEFAULT_STATION) ?? null;
}

export async function refreshSoma() {
  try {
    const soma = await loadSoma();
    stations.value = sortFeatured([...STATIC_STATIONS, ...soma]);
    const cur = station.value;
    if (!cur) {
      restore(stations.value, true);
    } else if (!isOn.value) {
      // Fresh listener counts and artwork, without touching a playing stream.
      station.value = stations.value.find((s) => s.id === cur.id) ?? cur;
    }
  } catch {
    /* SomaFM list unavailable: the fixed stations still work */
  }
}

export function startCatalog() {
  restore(STATIC_STATIONS, false);
  refreshSoma();
  window.setInterval(() => !document.hidden && refreshSoma(), 60_000);
}
