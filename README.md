# Arn0+

A quieter home screen for Samsung Tizen TVs: clock, your apps, your consoles — plus live photos,
weather, curated radio, and optional Navidrome music.

| Apps + Quick picks | Apps + Consoles |
| --- | --- |
| ![Home with Apps and Quick picks](docs/preview.png) | ![Home with Apps and Consoles](docs/preview-consoles.png) |

| Settings | Music providers |
| --- | --- |
| ![Settings](docs/preview-settings.png) | ![Music providers](docs/preview-music.png) |

| Image providers | Screen saver |
| --- | --- |
| ![Image providers](docs/preview-live.png) | ![Screen saver](docs/preview-screensaver.png) |

*Desktop-preview captures at 1920×1080; device stats, installed apps, HDMI inputs, and weather are mock data.*

> [!WARNING]
> **Arn0+ is under active development.** Features and settings, including the optional companion
> service and Vetro Shard, can change between releases. If something doesn't work, feel free to
> [open an issue](https://github.com/dx616b/arn0-tv/issues/new) or ask on [Discord](https://discord.gg/qvBjXkKDb6).

To use Arn0+ as the TV Home button, use Vetro; see [docs/setup-tv.md](docs/setup-tv.md).

## Community & support

Join the **[Arn0+ Launcher Discord](https://discord.gg/qvBjXkKDb6)** for help, discussion, and test-build feedback.
Create a post in **#support** with your TV model, Tizen version, Arn0+ version, and installation method.
Remove passwords, tokens, API keys, and private links from logs and screenshots before sharing.

Confirmed bugs and feature requests are tracked in [GitHub Issues](https://github.com/dx616b/arn0-tv/issues).

## Install on a TV

### Apps2Samsung catalog (recommended)

1. Install [Apps2Samsung](https://apps2samsung.com/) on your phone or computer
   ([GitHub](https://github.com/Apps2Samsung/Apps2Samsung))
2. Put the TV in **Developer Mode** and connect on the same network
3. In Apps2Samsung, open the catalog and install **Arn0+**
   (also listed in the [community packages](https://github.com/Apps2Samsung/tizen-community-packages) bundle)

Open **Arn0+** from the Samsung app list. No manual `.wgt` download needed for normal installs.

Optional: use [Vetro](https://github.com/andrearicci93/vetro) so the Home button opens this launcher. This is the only supported way to remap Home.
Setup and recovery notes: [docs/setup-tv.md](docs/setup-tv.md).

### Manual `.wgt` (updates / offline)

1. Download the latest **[release `.wgt`](https://github.com/dx616b/arn0-tv/releases/latest)**
2. Apps2Samsung → **Custom WGT** (signs on install)

## Features

- **Home** — clock, apps, and a lower shelf for HDMI consoles or customizable Quick picks; normal remote
- **Live backgrounds** — Bing, NASA APOD, Wikimedia, Wallhaven (SFW), Unsplash, Immich shared album, or **Mix**
  (Mix Mode Off = one source; On = multi-select roster). Wallhaven can use several topics at once and leaves out
  anime and people pictures unless a topic asks for them.
- **Photo shelf** — pin Live stills, temporary “Use now”, hide bundled wallpapers
- **Weather** — current + week (Open-Meteo); auto-detect or search a city
- **Music** — **Radio Browser**, **SomaFM**, custom streams, or Navidrome / Subsonic (random tracks or a playlist)
- **System resources** — Optional Home CPU/RAM/storage readings; Resource details ranks top processes by CPU and RAM using Arn0+ locally, with optional Vetro-backed app attribution and local fallback.
- **Screen saver** — pan / portrait zoom, captions, weather, music, and a drifting clock; browse radio stations from its Music menu. The opt-in **Keep TV screen saver away** OLED workaround was confirmed on one Samsung S90H ([details](docs/oled-screensaver.md)). Optional **Screen off** uses Vetro and the Arn0+ Shard to turn off the panel after the saver goes black.

## Navigate the launcher

Use the TV remote; the on-screen hints show the available actions.

- **Home:** arrows move focus; **OK** opens the focused tile. Hold **▲** anywhere on Home to open Settings; tap it for normal navigation. Use **All apps** to browse installed apps.
- **Quick picks:** hold **OK** to pick up a shortcut, use **◀/▶** to move it, then **OK** to place it or **Back** to cancel. Press **▼** to remove it; **▲** opens options for console shortcuts.
- **Settings:** **OK/▶** opens a row; **◀/Back** returns.
- **All apps:** **OK** launches an app; hold **OK** to add it to Home.
- **Screen saver:** **◀/▶** changes the photo, **▲/▼** changes music, **OK** pauses or resumes, and **Back** exits. Hold **OK** for **Pictures** and **Music** submenus. Directional keys act immediately; holding them no longer opens menus.

### Guided tour

The first launch after installing or updating asks "Take a quick tour?" once. If you say yes, a short interactive tour follows: you move around, hold **▲** for Settings, change a setting, rearrange a tile, add an app and a Quick pick, pick music and a background, and preview the screen saver. Each step completes when you actually do it. Hold **Back** for a second at any point to skip a step or end the tour. Replay it from **Settings → How Arn0+ works → Start guided tour**. Steps change real settings, since you make the changes yourself (for example, choosing Quick picks as the lower shelf), and nothing is undone afterwards. When a step starts from Home and you are still somewhere else, the tour first asks you to go back.

## Configure on the TV

Open **Settings** by holding **▲** on Home. It’s one scrollable list; **How Arn0+ works** is the first row.

| Group | Settings |
| --- | --- |
| **Home & Appearance** | Top Home layout, Apps row, shelf labels, lower shelf, Quick picks, Consoles, Clock, Weather, Appearance |
| **Background & Screen saver** | Background, Screen saver, saved pins; Restore bundled photos and Excluded Live photos when available |
| **Music & Radio** | Music settings: Radio, custom streams, Navidrome / Subsonic, playback, volume |
| **System** | Resource details, Vetro integration, Navigation sound, TV Settings, Samsung Home |
| **Advanced** | Refresh app list, Lab, reset settings |

Settings open directly from the list. **Top Home layout** reorders Clock and Weather and controls visibility for Clock, Weather, Music, and Resource usage. **Background** holds wallpaper and Live-source options.

Vetro is optional, and is the only supported way to remap the TV's Home button. Arn0+ and the OLED workaround do not need Vetro or root.

### Optional Vetro screen-off

Arn0+ includes a companion service for local CPU metrics and communication between Arn0+ and its
**Arn0+ Vetro Shard**. Manage Vetro centrally at **Settings → System → Vetro integration**: enable it,
set the port, and run the end-to-end screen-off test there. Screen-off and Vetro-backed app rankings
remain separate, opt-in features; core resource readings and the normal black screensaver work without Vetro.
Vetro app rankings do not require the Arn0+ Shard.

Install and enable the Shard in Vetro either from **Shards → Library** (search for **Arn0+**) or
manually:

1. Download `arn0-*.vplugin` from the [latest Arn0+ release](https://github.com/dx616b/arn0-tv/releases/latest).
2. In Vetro, use **Developer mode → Install from file**, select the downloaded plugin, then enable
   **Arn0+** under **Shards** and allow its `exec` permission.
3. In Arn0+, open **Settings → System → Vetro integration**, switch Vetro **On**, set **Port** if
   needed, and run the end-to-end Test. It turns off the panel; press any remote button to wake it.
4. Open **Settings → Screen saver** and set **Screen off → On**. This per-feature switch is only
   available while Vetro and the Arn0+ Shard are connected.

Screen-off has been tested on a Samsung TV running Tizen 9.0, firmware `T-PTMLDDEUC-0090`
(ARMv7, kernel 5.4). Other TV models and firmware are unverified. If it works or fails for you,
please [open an issue](https://github.com/dx616b/arn0-tv/issues) with your TV model, Tizen/firmware
version, Vetro version, and what happened; that feedback helps us support more devices. See the
[screen-off notes](docs/screen-off.md) for details and troubleshooting.

### Radio

Music settings offer **Radio Browser** (popular stations, name search, countries, and multi-select genres & tags),
**SomaFM**, and **Your list** for custom streams. Save favourites or pin stations to Quick picks.
Radio Browser lists HTTPS MP3/AAC streams in pages of 50; **⚠** marks a recent local playback
failure and clears after successful playback. Stations remain selectable for retry.

SomaFM channels can show the current song and artist on Home and the screensaver. Other
stations fall back to their station name when song information is unavailable. See
[Radio](docs/radio.md) for compatibility, caching, and migration details.

### Quick picks and consoles

Set **Lower shelf** to **Quick picks** in Settings, then choose **Quick picks → Add shortcut**. Pin apps, consoles, music (radio, SomaFM, Navidrome random tracks or a playlist), wallpaper, Live sources including **Mix**, or system shortcuts. Choosing a **Mix** shortcut turns on Bing, NASA APOD and Wallhaven if fewer than two sources are on. The shelf holds up to 23 entries. Hold **OK** to move one, press **▼** to remove it, or **▲** for console options.

The shortcut picker stays open when a category is empty or fails to load, and after adding a shortcut, so you can continue choosing. **◀** returns to the parent menu; **Back** closes the picker. Empty USB lists show a message without dropping you back to Home.

Manage consoles at **Settings → Home & Appearance → Consoles**; **OK** opens options and holding **OK** reorders. Guide: **Settings → How Arn0+ works**.

Optional build-time seed: copy `src/js/config.local.example.js` → `src/js/config.local.js`
(not committed). Most users can ignore this and use Settings on the TV.

### Support diagnostics

**Settings → Advanced → Lab** includes the API/platform inventory, rendering environment/CSS
checks, and on-demand render benchmarks in normal release WGTs. Nothing runs automatically;
benchmarks briefly draw a test scene and write their results to the Lab log. Run only the check
requested for troubleshooting. Logs can include TV model, firmware, and browser details—review
before sharing. Screen-off is opt-in and requires the Arn0+ Vetro Shard described above.

The **Dev logs** Vetro Shard is available as `dev-logs-<version>.vplugin` in the
[latest release](https://github.com/dx616b/arn0-tv/releases/latest). Install it in Vetro using
**Developer mode → Install from a file**, then enable it under **Shards**. It requires Vetro's
`exec` permission and only collects logs when you explicitly prepare an export. Review the archive
before sharing; it can contain device and app logs.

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

Every push to `main` builds a WGT. Normal versions also update the rolling prerelease;
RC versions wait for an explicit tag. Tags such as `v0.9.14-rc.1` publish an opt-in prerelease
without replacing stable; normal `v*` tags publish stable versioned WGTs.

## Thanks

- [NelsonEU](https://github.com/NelsonEU) — original Arn0 launcher
- [PatrickSt1991](https://github.com/PatrickSt1991) / [Apps2Samsung](https://apps2samsung.com/) — install & catalog
- [andrearicci93](https://github.com/andrearicci93) / [Vetro](https://github.com/andrearicci93/vetro) — Home remapping
- [SomaFM](https://somafm.com/) — listener radio streams (credited in-app)

MIT — see [LICENSE](LICENSE). Not affiliated with Samsung, Immich, Navidrome, SomaFM, Apps2Samsung, or Vetro.
