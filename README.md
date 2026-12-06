# Arn0+

A quieter home screen for Samsung Tizen TVs: clock, your apps, your consoles — plus live photos,
weather, curated radio, and optional Navidrome music.

Fork of [NelsonEU/arn0-tv](https://github.com/NelsonEU/arn0-tv). On the TV the label is **Arn0+**;
the app id stays `Arn0Lnchr0.Launcher` so Home / Vetro setup matches upstream.

![Home](docs/preview.png)

| Settings | Live backgrounds | Screen saver |
| --- | --- | --- |
| ![Settings](docs/preview-settings.png) | ![Live backgrounds](docs/preview-live.png) | ![Screen saver](docs/preview-screensaver.png) |

*Screenshots are 1920×1080 desktop-preview captures; installed-app, HDMI, and weather data are illustrative.*

**Use at your own risk.** Making this the TV Home button changes undocumented settings. See
[docs/setup-tv.md](docs/setup-tv.md).

## Install on a TV

### Apps2Samsung catalog (recommended)

1. Install [Apps2Samsung](https://apps2samsung.com/) on your phone or computer
   ([GitHub](https://github.com/Apps2Samsung/Apps2Samsung))
2. Put the TV in **Developer Mode** and connect on the same network
3. In Apps2Samsung, open the catalog and install **Arn0+**
   (also listed in the [community packages](https://github.com/Apps2Samsung/tizen-community-packages) bundle)

Open **Arn0+** from the Samsung app list. No manual `.wgt` download needed for normal installs.

Optional: use [Vetro](https://github.com/andrearicci93/vetro) so the Home button opens this launcher.
Full Home / recovery notes: [docs/setup-tv.md](docs/setup-tv.md).

### Manual `.wgt` (updates / offline)

1. Download the latest **[release `.wgt`](https://github.com/dx616b/arn0-tv/releases/latest)**
2. Apps2Samsung → **Custom WGT** (signs on install)

## Features

- **Home** — clock, apps, and a lower shelf for HDMI consoles or customizable Quick picks; normal remote
- **Live backgrounds** — Bing, NASA APOD, Wikimedia, Wallhaven (SFW), Unsplash, Immich shared album, or **Mix**
  (Mix Mode Off = one source; On = multi-select roster)
- **Photo shelf** — pin Live stills, temporary “Use now”, hide bundled wallpapers
- **Weather** — current + week (Open-Meteo); auto-detect or search a city
- **Music** — curated online **Radio** (no server), or Navidrome / Subsonic (random / playlist)
- **Screen saver** — pan / portrait zoom, captions, weather, music; remote legend for source / photo / track

## Configure on the TV

Open **Settings** with the gear on Home. It is one scrollable list, grouped by the part of the TV experience each setting changes. **How Arn0+ works** is the first row; the other entries are grouped like this:

| Settings group | What you'll find |
| --- | --- |
| **Home & Appearance** | Top Home layout, Apps row, Shelf labels, Lower shelf, Quick picks, Consoles, Clock, Weather, and Appearance |
| **Background & Screen saver** | Background, Screen saver, Clear saved pins, and—when relevant—Restore bundled photos or Excluded Live photos |
| **Music & Radio** | Music source, radio stations and custom streams, Navidrome / Subsonic, playback, and volume |
| **System** | Navigation sound, TV Settings, and Samsung Home |
| **Advanced** | Refresh app list, Lab, and Reset all settings |

Each row opens its setting directly; there are no extra category pages. **Top Home layout** lets you arrange and show or hide Clock and Weather, and turn Music and Resource usage on or off. **Clock**, **Weather**, and **Appearance** are separate rows in Home & Appearance. **Background** contains the wallpaper mode, dimming, Live sources, portrait-photo setting, and saved-photo controls; **Screen saver** has its own row.

### Quick picks and consoles

Set **Lower shelf** to **Quick picks**, then open **Quick picks** and choose **Add shortcut** to pin an app, console, radio station or stream list, SomaFM station, Navidrome playlist, wallpaper action, Live provider, TV Settings, the screen saver, or Samsung Home. Shortcuts scroll horizontally, like Apps and Consoles, and support up to 23 entries. Hold **OK** on a shortcut to move it; while moving, press **▼** to remove it, or **▲** for its Options menu if it's a console.

**Settings → Home & Appearance → Consoles** manages consoles regardless of which lower shelf is active: add one, tap **OK** on a console for its options (HDMI port, logo, color, open behavior, rename, remove), or hold **OK** to reorder.

The built-in guide is at **Settings → How Arn0+ works**. It covers Home, Quick picks, Consoles, Live backgrounds, Music & Radio, the screen saver, and Appearance & Weather.

Optional build-time seed: copy `src/js/config.local.example.js` → `src/js/config.local.js`
(not committed). Most users can ignore this and use Settings on the TV.

## Develop

Needs Node.js 20+.

```sh
git clone https://github.com/dx616b/arn0-tv.git
cd arn0-tv
npm run preview        # http://localhost:8080
npm run build          # release .wgt (no local config / no devLogUrl)
npm run build:local    # sideload .wgt with config.local.js + Lab → PC logs
npm run devlog         # receive those logs on this machine (:8099)
npm install            # once: dev tools (ESLint)
npm run check          # lint + unit tests (same as CI)
```

`build:local` sets `devLogUrl` to the Windows LAN IP when built from WSL. Run
`npm run devlog` on **Windows** (firewall allow Node on :8099). Override with
`DEV_LOG_HOST` if needed. Arrow keys + Enter; Esc = Back.

Every push to `main` rebuilds a rolling prerelease; tag `v*` publishes a versioned `.wgt`.

## Thanks

- [NelsonEU](https://github.com/NelsonEU) — original Arn0 launcher
- [PatrickSt1991](https://github.com/PatrickSt1991) / [Apps2Samsung](https://apps2samsung.com/) — install & catalog
- [andrearicci93](https://github.com/andrearicci93) / [Vetro](https://github.com/andrearicci93/vetro) — Home remapping
- [SomaFM](https://somafm.com/) — listener radio streams (credited in-app)

MIT — see [LICENSE](LICENSE). Not affiliated with Samsung, Immich, Navidrome, SomaFM, Apps2Samsung, or Vetro.
