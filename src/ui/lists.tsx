import { signal } from "@preact/signals";
import { useRef } from "preact/hooks";
import { mainList, moreList, stations } from "../catalog";
import { askNotifications, isOn, station, toggle } from "../engine";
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
} from "../library";
import { searchLinks } from "../links";
import { isStationId } from "../meta";
import { pickStream, streamLabel, type Station } from "../stations";
import { quality } from "../engine";
import { useFlip } from "./flip";
import { Arrow, Star, StationArt } from "./icons";

const showMore = signal(false);

function nowLine(st: Station): string {
  if (station.value?.id === st.id) {
    const t = nowPlaying.value;
    if (t?.title && !isStationId(t, st)) return [t.artist, t.title].filter(Boolean).join(" — ");
  }
  return st.lastPlaying || st.description;
}

function StationRow({ st, n, compact = false }: { st: Station; n: number; compact?: boolean }) {
  const current = station.value?.id === st.id;
  const fav = favStations.value.includes(st.id);
  const meta = [st.network, streamLabel(pickStream(st, quality.value))];
  if (st.listeners) meta.push(`${st.listeners.toLocaleString("en")} listening`);
  return (
    <li class={`st ${current ? "is-current" : ""} ${current && isOn.value ? "is-on" : ""}`} data-key={st.id}>
      <span class="num">{String(n).padStart(2, "0")}</span>
      {!compact && <StationArt st={st} />}
      <button
        class="st-hit"
        aria-label={`${current && isOn.value ? "Pause" : "Play"} ${st.name}`}
        aria-pressed={current && isOn.value}
        onClick={() => {
          askNotifications();
          toggle(st);
        }}
      />
      <span class="st-text">
        <span class="st-name">
          <span>{st.name}</span>
          <Arrow />
        </span>
        {!compact && <span class="st-now">{nowLine(st)}</span>}
        {!compact && <span class="st-meta label">{meta.join(" · ")}</span>}
      </span>
      <button
        class="star"
        aria-pressed={fav}
        aria-label={fav ? `Remove ${st.name} from favourites` : `Add ${st.name} to favourites`}
        onClick={() => toggleFavStation(st.id)}
      >
        <Star filled={fav} />
      </button>
    </li>
  );
}

export function StationsPanel() {
  const { liked, rest } = mainList.value;
  const more = moreList.value;
  const list = useRef<HTMLOListElement>(null);
  useFlip(list, liked.map((s) => s.id).join());
  return (
    <>
      <div class="paper-head">
        <h2>Stations</h2>
        <span class="label">{liked.length + rest.length} on the dial</span>
      </div>
      <ol class="list" ref={list}>
        {liked.map((s, i) => (
          <StationRow key={s.id} st={s} n={i + 1} />
        ))}
        {liked.length > 0 && rest.length > 0 && <li class="divider" aria-hidden="true" />}
        {rest.map((s, i) => (
          <StationRow key={s.id} st={s} n={liked.length + i + 1} />
        ))}
      </ol>
      {more.length > 0 && (
        <>
          <button
            class="more label"
            aria-expanded={showMore.value}
            onClick={() => (showMore.value = !showMore.value)}
          >
            <i>+</i>
            <span>{showMore.value ? `Hide ${more.length} stations` : `${more.length} more stations`}</span>
          </button>
          {showMore.value && (
            <ol class="list extra">
              {more.map((s, i) => (
                <StationRow key={s.id} st={s} n={liked.length + rest.length + i + 1} compact />
              ))}
            </ol>
          )}
        </>
      )}
      <p class="foot">
        Streams from SomaFM, LuxuriaMusic, Lounge Radio, Sovietwave, laut.fm and Live365. Track names and
        covers are looked up live; nothing is downloaded. Likes, saved tracks and history stay in this browser.
      </p>
    </>
  );
}

function TrackRow({ t, lead }: { t: SavedTrack; lead: string }) {
  const fav = isFavTrack(t);
  const st = stations.value.find((x) => x.id === t.stationId);
  const links = searchLinks(t);
  return (
    <li class="tr">
      <span class="time">{lead}</span>
      {t.cover ? (
        <img src={t.cover} alt="" loading="lazy" decoding="async" />
      ) : st ? (
        <StationArt st={st} class="tr-art" />
      ) : (
        <span class="tr-noart" />
      )}
      <span class="tr-text">
        <span class="t-title">{t.title}</span>
        <span class="t-artist">{t.artist}</span>
        <span class="t-meta label">{t.stationName}</span>
      </span>
      <span class="links label">
        <a href={links[0].href} target="_blank" rel="noreferrer">
          YouTube
        </a>
        <a href={links[2].href} target="_blank" rel="noreferrer">
          Spotify
        </a>
      </span>
      <button
        class="star"
        aria-pressed={fav}
        aria-label={fav ? "Remove from saved tracks" : "Save track"}
        onClick={() => toggleFavTrack(t, t.stationId, t.stationName)}
      >
        <Star filled={fav} />
      </button>
    </li>
  );
}

const time = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const date = (at: number) => new Date(at).toLocaleDateString([], { day: "numeric", month: "short" });

function dayLabel(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const yesterday = new Date(Date.now() - 864e5);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
}

export function SavedPanel() {
  const list = favTracks.value;
  return (
    <>
      <div class="paper-head">
        <h2>Saved tracks</h2>
        <span class="label">
          {list.length} {list.length === 1 ? "track" : "tracks"}
        </span>
      </div>
      {list.length ? (
        <ol class="list">
          {list.map((t) => (
            <TrackRow key={`${t.at}-${t.title}`} t={t} lead={date(t.at)} />
          ))}
        </ol>
      ) : (
        <p class="empty">Nothing saved yet. Press “Save track” while a song you like is on air.</p>
      )}
    </>
  );
}

export function HistoryPanel() {
  const list = history.value;
  const days: [string, SavedTrack[]][] = [];
  for (const t of list) {
    const d = dayLabel(t.at);
    if (days.at(-1)?.[0] !== d) days.push([d, []]);
    days.at(-1)![1].push(t);
  }
  return (
    <>
      <div class="paper-head">
        <h2>History</h2>
        <span class="label">{list.length} songs</span>
      </div>
      {list.length ? (
        <>
          {days.map(([d, rows]) => (
            <section key={d}>
              <div class="day label">{d}</div>
              <ol class="list">
                {rows.map((t) => (
                  <TrackRow key={`${t.at}-${t.title}`} t={t} lead={time(t.at)} />
                ))}
              </ol>
            </section>
          ))}
          <button class="more label" onClick={clearHistory}>
            <i>×</i>
            <span>Clear history</span>
          </button>
        </>
      ) : (
        <p class="empty">Songs you listen to will be logged here.</p>
      )}
    </>
  );
}
