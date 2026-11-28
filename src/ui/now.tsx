import {
  failure,
  giveUpIn,
  quality,
  retry,
  retryIn,
  setQuality,
  station,
  status,
} from "../engine";
import { isFavTrack, metaLoading, nowPlaying, toggleFavTrack } from "../library";
import { searchLinks } from "../links";
import { isStationId } from "../meta";
import { pickStream, QUALITY_LABEL, qualityOptions, streamLabel } from "../stations";
import { Arrow, Star, StationArt } from "./icons";
import { FittedTitle, splitTitle } from "./title";

export const STATUS_LABEL: Record<string, string> = {
  idle: "Off air",
  connecting: "Tuning",
  playing: "On air",
  reconnecting: "Signal lost",
  paused: "Paused",
  failed: "Off air",
};

function Alert() {
  const st = status.value;
  if (st === "reconnecting") {
    return (
      <div class="alert" role="status">
        <div>
          <b>Signal lost</b>
          <p>
            {station.value?.name} dropped. Retrying{retryIn.value > 0 ? ` in ${retryIn.value} s` : "…"};
            playback pauses in {giveUpIn.value} s if it stays silent.
          </p>
        </div>
        <button class="label" onClick={retry}>
          Retry now
        </button>
      </div>
    );
  }
  if (st === "failed" && failure.value) {
    return (
      <div class="alert" role="alert">
        <div>
          <b>Off air</b>
          <p>{failure.value}</p>
        </div>
        <button class="label" onClick={retry}>
          Try again
        </button>
      </div>
    );
  }
  return null;
}

/** Only distinct streams; hidden when a station has a single one (its bitrate is in the status line). */
export function QualityPicker({ class: cls }: { class: string }) {
  const st = station.value;
  if (!st) return null;
  const options = qualityOptions(st);
  if (options.length < 2) return null;
  // The chosen level may fall back to a stream another level also uses (Medium → Max on Lounge Radio).
  const active = pickStream(st, quality.value).url;
  return (
    <div class={`${cls} label`} role="group" aria-label="Stream quality">
      {options.map((o) => (
        <button aria-pressed={o.stream.url === active} onClick={() => setQuality(o.quality)}>
          {QUALITY_LABEL[o.quality]}
          <small>{streamLabel(o.stream)}</small>
        </button>
      ))}
    </div>
  );
}

export function Now() {
  const st = station.value;
  const t = nowPlaying.value;
  const known = !!(st && t?.title && !isStationId(t, st));
  const [main, sub] = splitTitle(known ? t!.title : (st?.name ?? "Listening Post"));
  const artist = known ? t!.artist : (st?.description ?? "Pick a station to start listening.");
  const listeners = st?.listeners ? `${st.listeners.toLocaleString("en")} listening` : "";
  const second = known ? t!.album || listeners : "";
  const loading = !!st && metaLoading.value;
  const cover = known ? t!.cover : undefined;
  const saved = known && isFavTrack(t!);
  const isPhone = typeof matchMedia === "function" && matchMedia("(max-width: 760px)").matches;

  return (
    <div class={`now ${loading ? "is-loading" : ""}`} aria-live="polite">
      <Alert />
      <div class="top-row">
        <div class="state-row">
          <span class={`chip label is-${status.value}`}>
            <i />
            {STATUS_LABEL[status.value]}
          </span>
          {st && (
            <span class="label station-line">
              {st.network === st.name ? st.name : `${st.name} · ${st.network}`}
            </span>
          )}
        </div>
        <div class="art-wrap">
          {cover ? (
            <>
              <img class="art" src={cover} alt="" key={cover} />
              {/* A track cover still says which station it came from. */}
              {st && <StationArt st={st} class="badge" />}
            </>
          ) : st ? (
            <StationArt st={st} class="art" />
          ) : (
            <span class="art art-empty" />
          )}
        </div>
      </div>

      <FittedTitle text={main} max={isPhone ? 96 : 230} />
      <p class="subtitle label">{sub ? <span class="redact">{sub}</span> : " "}</p>
      <p class="byline">
        <span class="artist redact">{artist}</span>
        {second && <span class="album redact">{second}</span>}
      </p>
      <QualityPicker class="m-quality" />
      <div class="actions" style={{ visibility: known ? "visible" : "hidden" }}>
        <button
          class="save label"
          aria-pressed={saved}
          onClick={() => st && t && toggleFavTrack(t, st.id, st.name)}
        >
          <Star filled={saved} />
          <span>{saved ? "Saved" : "Save track"}</span>
        </button>
        {known &&
          searchLinks(t!).map((l) => (
            <a class="out label" href={l.href} target="_blank" rel="noreferrer">
              {l.label}
              <Arrow />
            </a>
          ))}
      </div>
    </div>
  );
}
