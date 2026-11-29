# Radio player — brief

Personal web page to listen to a few internet radio stations in one place.

## Stations

- Lounge Radio — https://lounge-radio.com/
- LuxuriaMusic — https://luxuriamusic.com/
- Sovietwave — https://sovietwave.su/
- SomaFM — https://somafm.com/player24/ — favourites shown by default:
  Bossa Beyond, DEF CON Radio, Groove Salad, Groove Salad 2, Groove Salad Classic,
  Illinois Street Lounge, Secret Agent, Tiki Time. All other SomaFM stations available
  but tucked under a "more" section.

## Wanted

- Main job: listening. A comfortable player.
- Now playing: artist and title, if cheap to get.
- Favourite stations; favourite tracks (titles only, nothing downloaded) with links out
  to YouTube search etc.
- Reconnect on stream drop; if it does not recover within some time, pause and/or alert.
- Quality choice: low / medium / max, max by default.
- Track cover art, if there is a free and cheap source. Optional.
- Play history, if easy.
- Ideally static (no backend). Investigate whether that is possible; if not, consider a
  small backend, which would also make shared history possible.

## Research, 28 Nov 2026

All four stations have HTTPS streams, so a page served over HTTPS can play them.

| Station | Streams (HTTPS) | Now playing | CORS |
|---|---|---|---|
| SomaFM | `somafm.com/channels.json` lists per-channel playlists: MP3 256 (mp3 "highest"), AAC 128, AAC+ 64, AAC+ 32; `.pls` → `https://ice*.somafm.com/<id>-256-mp3` etc. | `https://somafm.com/songs/<id>.json` (artist, title, album, sometimes albumArt) | yes, `*` |
| Sovietwave | `https://station.waveradio.org/soviet` (AAC 128), `/soviet.mp3` (MP3 128) | `https://core.waveradio.org/public/current?station=soviet` (artist, title, city, links); also `/public/history` and Icecast `status-json.xsl` | yes, `*` |
| Lounge Radio | `https://de1.streamhosting.ch/lounge128.mp3` (also `fr1`), `lounge64.aac`, `lounge128.ogg` | Icecast `https://de1.streamhosting.ch/status-json.xsl` → `title` "Artist - Title" | yes, `*` |
| LuxuriaMusic | `https://cc181.cir.st/LUXOTRON` (AAC 64), `/LUXOMP3` (MP3 64); only 64 kbps exists | `https://media.luxuriamusic.com/nowplaying_onair.txt` ("ARTIST - TITLE") | **no** CORS header |

Cover art: iTunes Search API (`itunes.apple.com/search?entity=song`) is free, keyless, CORS `*`.
Deezer search returns covers but no `Access-Control-Allow-Origin` for arbitrary origins.
MusicBrainz returned 503 during the test. Public CORS proxies: corsproxy.io now needs a key,
allorigins timed out — not dependable.

Conclusion: everything except Luxuria's track title works from a purely static page.
Luxuria needs one tiny proxy (nginx `location` on the host that serves the page, or a
free Cloudflare Worker). History and favourites fit in localStorage; a server is only
needed for cross-device sync.

## More spy-jazz stations (added 28 Nov 2026)

All have HTTPS streams and CORS-open now-playing:
- Featured: Interstellar Espionage (Live365 a70080), Cinemaitaliano (laut.fm), WJST Jet Set Radio
  (Live365 a25017, 320 MP3/AAC), Soft Lounge Cinema (laut.fm).
- Under "more": laut.fm 007, Exotica, Cocktail Radio, Surf; Hawaiian Hi-Fi (Live365 a52179); Cinemix.
- APIs: `https://api.laut.fm/station/<slug>/current_song`, `https://api.live365.com/station/<mount>`
  (`current-track` incl. art).
- Considered, left out: FIP (eclectic), WALM Classic Vinyl HD (crooner lounge), Live365 a04394/a41788
  (streams 401).
- SomaFM blocks the Claude app's browser pane (user agent) and Referers from localhost/*.pages.dev.

## Design and playback notes (28 Nov 2026)

- Design: direction 2a "Charade" (mockups/2a-listening-post.html), named "Listening Post" in the mockups; the app is called Station X (Bletchley Park's codename).
- Every stream sends CORS headers, so audio runs through Web Audio: `fx` element → analyser → gain.
  The Charade waves follow lows / mids / highs. A stream that stops sending CORS is retried on a
  plain element (no visuals) every other attempt. iOS skips Web Audio (it would stop playback when
  the screen locks). Volume is a GainNode on the fx path.
- Now-playing geometry is fixed (cover square, title box, one-line byline), so switching tracks or
  stations moves nothing. Lost-signal alert overlays instead of pushing content.
- Liked stations float to the top (FLIP animation); the spy-jazz additions sit after the original list.

## Station sheets and the backdrop (28 Nov 2026)

- Each station has its own sheet in `src/themes.ts`: block colour, ink (black on light sheets, cream on dark),
  accent, and one of seven shader patterns (Charade waves, speaker-cone rings, paper strips, halftone,
  striped sun, op-art zigzag, Vertigo spiral). The station list is a tint (light) or shade (dark) of the
  same colour. Unthemed stations get one of eight spare sheets by id hash.
- The waves band is gone; `src/ui/backdrop.tsx` draws the pattern behind the block with WebGL 2, in tones a
  few percent towards the ink so text stays readable. Nothing scrolls: shapes swell and ripple in place
  with lows, mids, highs and beats (`src/features.ts`, per-band automatic gain). The spiral turns with
  inertia and drifts between directions. The canvas is fixed under the whole page: patterns compose
  around the block and run on, at 60% strength, under the list, which has no fill or rules of its own
  (the on-air row is a sheet of ink, like the On Air chip). A new station slides in as a fresh sheet (900 ms); text colours
  flip halfway. No WebGL 2 → plain block colour. Reduced motion → static.
- Logos in `public/logos/`: Lounge Radio's and LuxuriaMusic's own icons; Sovietwave's square logo is
  composed from its official "Советская волна" wordmark over a striped sun like the one in its icon.

## Station scenes, motion, logo (28 Nov 2026)

- Three stations got scenes of their own instead of the shared patterns: Secret Agent (smoke and light
  through venetian blinds, dust in the rays), Bossa Beyond (BOSSA / BEYOND set in sleeve-style
  overprinted letters), Tiki Time (bamboo wall, palm-frond shadows).
- Big shapes no longer follow raw bands. They follow a slow energy level (~0.5 s), a spring kicked on
  every beat, and speeds with inertia; beats are found by bass spectral flux (analyser smoothing 0.5).
- Large screens: the poster is capped at 1640 x 1040 px and centred; the backdrop still fills the screen.
- Logo (replaced the same day, see below): two crossed paper strips with a blinking beacon.

## Beat clock, Dancing X, laut.fm intro (28 Nov 2026)

- Beats are no longer every loud bass note (that felt random on jazz). `src/features.ts` keeps a 6.4 s
  onset envelope (bass and mids), finds the tempo by autocorrelation (58-200 bpm, a gentle preference
  for 80-160) and the phase by a comb, then fires beats on that grid. A running tempo is sticky: another
  must win three estimates in a row; half or double tempo counts as the same beat. With no steady beat
  only strong accents fire. Dev hook: `__motion()` shows bpm and steadiness.
- Reactions that worked: small or local things on the beat (Tiki's torch glow and rustling leaflets,
  Secret Agent's lamp and dust), whole-field changes only slow. Whole-field flashes on every beat
  were "irritating"; loudness-contour swells felt "random".
- Logo: the Dancing X (picked from mockups/logo-x.html). Two hand-cut strips; paused, an ink tile with
  the X in the station colour; on air the X dances in four stop-motion poses, one per 577 ms (a timer,
  since background tabs get no animation frames).
- laut.fm opens a listener's first connection with a ~9 s clip (an ID3-tagged file titled "lautfm") and
  skips it on connections within the next few minutes, per IP and browser. `engine.ts` makes a silent
  fetch first and reads through the clip, then connects the player (not on iOS, where play() must
  follow the click directly). Adds up to ~3 s to the first start of a laut.fm station.

## Station addresses (29 Nov 2026)

- `/secret-agent` and so on: the slug of the station name (`src/route.ts`). Opening one selects the station; sound waits for a click.
- With no station in the address and no history, Secret Agent is selected (not playing).
- `replaceState`, so Back leaves the radio instead of walking through stations.
- Relies on the server answering any path with `index.html` (nginx `try_files`, Wrangler SPA mode).
