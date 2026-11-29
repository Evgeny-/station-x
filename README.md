# Station X

**A radio for spy jazz, exotica and lounge, laid out like a 1960s title sequence.**

▶ **[radio.evgeny.io](https://radio.evgeny.io)**

![Secret Agent on air: smoke and light through venetian blinds](docs/desktop-secret-agent.jpg)

Tune in and the whole page turns into the station's own sheet of cut paper. Each station gets its own colours and a scene drawn live by a shader, and the scene moves with the music:

- **Secret Agent**: smoke and lamplight through venetian blinds. Each slat opens with its own band of the spectrum.
- **Tiki Time**: a bamboo wall, torches and palm fronds that rustle on the beat.
- **Bossa Beyond**: the station's name set in overprinted sleeve letters.
- **Soft Lounge Cinema**: a Vertigo spiral that turns and zooms on the beat.
- **Sovietwave**: a striped sunset.

There are dozens of stations from SomaFM, laut.fm, Live365, LuxuriaMusic, Lounge Radio and Sovietwave.

| | |
|---|---|
| ![Bossa Beyond](docs/desktop-bossa.jpg) | ![Tiki Time](docs/desktop-tiki.jpg) |
| ![Sovietwave](docs/desktop-sovietwave.jpg) | <img src="docs/phone-defcon.jpg" width="48%" alt="DEF CON Radio on a phone"> <img src="docs/phone-spiral.jpg" width="48%" alt="Soft Lounge Cinema on a phone"> |

## What it does

- **Moves in time with the music.** The page finds the tempo from the music and pulses on that grid, not on every loud note.
- **Stays on air.** It reconnects by itself and only gives up after a minute, with a notification. Quality options run from max to low.
- **Remembers what you heard.** Track history, saved tracks with YouTube, YT Music and Spotify links, and favourite stations, kept in your browser.
- **Shows the station in the tab.** The favicon, a hand-cut X, dances while a station plays.
- **Links to a station.** The address follows the station, like [radio.evgeny.io/secret-agent](https://radio.evgeny.io/secret-agent).
- **Works on phones.** Lock-screen controls come through Media Session.

## Run it

```bash
npm install
npm run dev       # http://localhost:5190
npm run build     # static files in dist/
```

It's built with Vite, Preact, signals and a WebGL2 fragment shader for the backdrop, and has no backend. A single nginx location proxies one now-playing feed that sends no CORS headers.

---

Streams and station logos belong to their stations. This is a personal listening project, not affiliated with any of them. If you enjoy SomaFM, [support it](https://somafm.com/support/).
