import { computed, signal } from "@preact/signals";
import { isOn, lastStationId, station } from "./engine";
import { favStations } from "./library";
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

export async function refreshSoma() {
  try {
    const soma = await loadSoma();
    stations.value = sortFeatured([...STATIC_STATIONS, ...soma]);
    const cur = station.value;
    if (!cur && lastStationId) {
      station.value = stations.value.find((s) => s.id === lastStationId) ?? null;
    } else if (cur && !isOn.value) {
      // Fresh listener counts and artwork, without touching a playing stream.
      station.value = stations.value.find((s) => s.id === cur.id) ?? cur;
    }
  } catch {
    /* SomaFM list unavailable: the fixed stations still work */
  }
}

export function startCatalog() {
  if (!station.value && lastStationId) {
    station.value = STATIC_STATIONS.find((s) => s.id === lastStationId) ?? null;
  }
  refreshSoma();
  window.setInterval(() => !document.hidden && refreshSoma(), 60_000);
}
