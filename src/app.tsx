import { signal } from "@preact/signals";
import {
  failure,
  giveUpIn,
  isOn,
  lastStationId,
  muted,
  quality,
  retry,
  retryIn,
  setMuted,
  setQuality,
  setVolume,
  station,
  status,
  stream,
  toggle,
  volume,
  askNotifications,
} from "./engine";
import {
  clearHistory,
  favStations,
  favTracks,
  history,
  isFavTrack,
  nowPlaying,
  toggleFavStation,
  toggleFavTrack,
  type SavedTrack,
} from "./library";
import { searchLinks } from "./links";
import type { Track } from "./meta";
import {
  loadSoma,
  QUALITY_LABEL,
  sortFeatured,
  STATIC_STATIONS,
  streamLabel,
  type Quality,
  type Station,
} from "./stations";

const stations = signal<Station[]>(sortFeatured(STATIC_STATIONS));
const tab = signal<"stations" | "tracks" | "history">("stations");
const showMore = signal(false);

async function refreshSoma() {
  try {
    const soma = await loadSoma();
    stations.value = sortFeatured([...STATIC_STATIONS, ...soma]);
    if (!station.value && lastStationId) {
      station.value = stations.value.find((s) => s.id === lastStationId) ?? null;
    } else if (station.value) {
      // Keep the selected object fresh (listeners, artwork) without interrupting playback.
      const fresh = stations.value.find((s) => s.id === station.value!.id);
      if (fresh && !isOn.value) station.value = fresh;
    }
  } catch {
    /* SomaFM list unavailable: the fixed stations still work */
  }
}
refreshSoma();
window.setInterval(() => !document.hidden && refreshSoma(), 60_000);
if (!station.value && lastStationId) {
  station.value = STATIC_STATIONS.find((s) => s.id === lastStationId) ?? null;
}

const STATUS_TEXT: Record<string, string> = {
  idle: "Pick a station",
  connecting: "Connecting…",
  playing: "On air",
  reconnecting: "Reconnecting…",
  paused: "Paused",
  failed: "Lost signal",
};

function onPlay(st: Station) {
  askNotifications();
  toggle(st);
}

function StationRow({ st }: { st: Station }) {
  const current = station.value?.id === st.id;
  const fav = favStations.value.includes(st.id);
  return (
    <li class={`station ${current ? "is-current" : ""} ${current && isOn.value ? "is-on" : ""}`}>
      <button class="station-main" onClick={() => onPlay(st)} aria-pressed={current && isOn.value}>
        {st.image ? <img src={st.image} alt="" loading="lazy" /> : <span class="station-mono">{st.name[0]}</span>}
        <span class="station-text">
          <span class="station-name">{st.name}</span>
          <span class="station-desc">{st.description}</span>
          <span class="station-meta">
            {st.network} · {st.genre}
            {st.listeners ? ` · ${st.listeners} listening` : ""}
          </span>
        </span>
      </button>
      <button
        class={`icon-btn star ${fav ? "is-fav" : ""}`}
        aria-label={fav ? `Remove ${st.name} from favourites` : `Add ${st.name} to favourites`}
        onClick={() => toggleFavStation(st.id)}
      >
        {fav ? "★" : "☆"}
      </button>
    </li>
  );
}

function StationsView() {
  const all = stations.value;
  const favs = all.filter((s) => favStations.value.includes(s.id));
  const featured = all.filter((s) => s.featured && !favStations.value.includes(s.id));
  const more = all.filter((s) => !s.featured && !favStations.value.includes(s.id));
  return (
    <div class="stations">
      {favs.length > 0 && (
        <section>
          <h2 class="section-title">Favourites</h2>
          <ul class="station-list">{favs.map((s) => <StationRow key={s.id} st={s} />)}</ul>
        </section>
      )}
      <section>
        <h2 class="section-title">Stations</h2>
        <ul class="station-list">{featured.map((s) => <StationRow key={s.id} st={s} />)}</ul>
      </section>
      {more.length > 0 && (
        <section>
          <button class="more-toggle" onClick={() => (showMore.value = !showMore.value)} aria-expanded={showMore.value}>
            {showMore.value ? "Hide" : "Show"} {more.length} more SomaFM stations
          </button>
          {showMore.value && <ul class="station-list">{more.map((s) => <StationRow key={s.id} st={s} />)}</ul>}
        </section>
      )}
    </div>
  );
}

function TrackRow({ t, onRemove }: { t: SavedTrack; onRemove?: () => void }) {
  const fav = isFavTrack(t);
  return (
    <li class="track-row">
      {t.cover ? <img src={t.cover} alt="" loading="lazy" /> : <span class="track-noart" />}
      <span class="track-text">
        <span class="track-title">{t.title}</span>
        <span class="track-artist">{t.artist}</span>
        <span class="track-meta">
          {t.stationName} · {new Date(t.at).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}
        </span>
      </span>
      <span class="track-links">
        {searchLinks(t).slice(0, 2).map((l) => (
          <a href={l.href} target="_blank" rel="noreferrer">{l.label}</a>
        ))}
      </span>
      <button
        class={`icon-btn star ${fav ? "is-fav" : ""}`}
        aria-label={fav ? "Remove from favourite tracks" : "Add to favourite tracks"}
        onClick={onRemove ?? (() => toggleFavTrack(t, t.stationId, t.stationName))}
      >
        {fav ? "★" : "☆"}
      </button>
    </li>
  );
}

function TracksView({ list, empty }: { list: SavedTrack[]; empty: string }) {
  if (!list.length) return <p class="empty">{empty}</p>;
  return <ul class="track-list">{list.map((t) => <TrackRow key={`${t.at}-${t.title}`} t={t} />)}</ul>;
}

function NowPlaying() {
  const st = station.value;
  const t: Track | null = nowPlaying.value;
  if (!st) return <section class="now is-empty"><p>Pick a station to start.</p></section>;
  const art = t?.cover ?? st.image;
  return (
    <section class="now" aria-live="polite">
      <div class="now-art">{art ? <img src={art} alt="" /> : <span class="station-mono">{st.name[0]}</span>}</div>
      <div class="now-text">
        <p class="now-status">{STATUS_TEXT[status.value]}</p>
        <h1 class="now-title">{t?.title || st.name}</h1>
        <p class="now-artist">{t?.artist || st.description}</p>
        {t?.album && <p class="now-album">{t.album}</p>}
        <p class="now-station">
          <a href={st.homepage} target="_blank" rel="noreferrer">{st.name}</a>
          {stream.value && ` · ${streamLabel(stream.value)}`}
        </p>
        {t?.title && (
          <div class="now-actions">
            <button
              class={`icon-btn star ${isFavTrack(t) ? "is-fav" : ""}`}
              onClick={() => toggleFavTrack(t, st.id, st.name)}
            >
              {isFavTrack(t) ? "★ Saved" : "☆ Save track"}
            </button>
            {searchLinks(t).map((l) => (
              <a class="out-link" href={l.href} target="_blank" rel="noreferrer">{l.label}</a>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function Alert() {
  if (status.value === "reconnecting") {
    return (
      <div class="alert is-warn" role="status">
        Signal lost. Retrying{retryIn.value > 0 ? ` in ${retryIn.value}s` : "…"} · giving up in {giveUpIn.value}s
      </div>
    );
  }
  if (status.value === "failed" && failure.value) {
    return (
      <div class="alert is-error" role="alert">
        {failure.value} <button onClick={retry}>Try again</button>
      </div>
    );
  }
  return null;
}

function PlayerBar() {
  const st = station.value;
  return (
    <footer class="bar">
      <button
        class="play"
        disabled={!st}
        onClick={() => st && onPlay(st)}
        aria-label={isOn.value ? "Pause" : "Play"}
      >
        {isOn.value ? "❚❚" : "▶"}
      </button>
      <div class="bar-text">
        <span class="bar-station">{st?.name ?? "—"}</span>
        <span class="bar-status">{STATUS_TEXT[status.value]}</span>
      </div>
      <label class="quality">
        <span>Quality</span>
        <select value={quality.value} onChange={(e) => setQuality((e.target as HTMLSelectElement).value as Quality)}>
          {(Object.keys(QUALITY_LABEL) as Quality[]).map((q) => (
            <option value={q}>{QUALITY_LABEL[q]}</option>
          ))}
        </select>
      </label>
      <div class="volume">
        <button class="icon-btn" onClick={() => setMuted(!muted.value)} aria-label={muted.value ? "Unmute" : "Mute"}>
          {muted.value || volume.value === 0 ? "🔇" : "🔊"}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={muted.value ? 0 : volume.value}
          onInput={(e) => setVolume(Number((e.target as HTMLInputElement).value))}
          aria-label="Volume"
        />
      </div>
    </footer>
  );
}

export function App() {
  return (
    <div class="app">
      <header class="top">
        <span class="wordmark">Radio</span>
        <nav class="tabs" role="tablist">
          {(
            [
              ["stations", "Stations"],
              ["tracks", `Saved tracks${favTracks.value.length ? ` · ${favTracks.value.length}` : ""}`],
              ["history", "History"],
            ] as const
          ).map(([id, label]) => (
            <button role="tab" aria-selected={tab.value === id} class="tab" onClick={() => (tab.value = id)}>
              {label}
            </button>
          ))}
        </nav>
      </header>
      <Alert />
      <main class="layout">
        <NowPlaying />
        <div class="panel">
          {tab.value === "stations" && <StationsView />}
          {tab.value === "tracks" && (
            <TracksView list={favTracks.value} empty="No saved tracks yet. Press ☆ on a song you like." />
          )}
          {tab.value === "history" && (
            <>
              <TracksView list={history.value} empty="Songs you listen to will appear here." />
              {history.value.length > 0 && (
                <button class="more-toggle" onClick={clearHistory}>Clear history</button>
              )}
            </>
          )}
        </div>
      </main>
      <PlayerBar />
    </div>
  );
}
