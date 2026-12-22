# Changelog

## Unreleased

## 0.10.0

### Home
- Device icons now use Iconify icons in a fixed icon box, with clearer naming for external devices and a per-device name toggle.
- The device picker shows a status dot for each device.
- Quick picks keep their own copies instead of sharing settings with the matching Home tile.
- The clock lifts onto a second row when the layout needs the room.
- Refined TV, TV Settings, Samsung Home, Live TV and other launcher icons.

### Wallhaven
- Game-tagged pictures stay out of Wallhaven sources unless the topic itself asks for games. If tag details cannot be fetched, unverified pictures stay out and the app retries after ten minutes.

### Companion
- Fix the companion stopping after a short while: the service now reports its real package ID instead of `wgt`, so each app finds its own companion.
- A service start exits when a companion for the same app already runs, instead of taking another port and leaving stale listeners behind.

## 0.9.21

### Guided tour
- Make the tour navigable offline, capture TV Back while it is active, and use a Left hold for tour options.

### Migration
- Keep **Prepare Oda migration** disabled until shared-storage migration is hardware-validated.

## 0.9.20

### Home
- Add 18 streaming-service brand marks, including marks for several Canadian services.

### Screensaver
- Keep rotating photos behind Vetro Picture Off so the slideshow cannot stay stuck after waking the panel, even if the TV consumes its wake key. Photos continue to load while the panel is off; no Shard update or display-state polling is required.

### Documentation
- Add a contributor credit policy and a README contributor table for merged PRs, hardware testing and actionable bug reports.

## 0.9.19

### Home
- All apps keeps hidden system helpers out by default, but **Show hidden apps** lets you explicitly include selected app IDs; the choice persists, stale IDs are pruned on refresh, and apps sharing a name remain separate.
- User-installed apps are not hidden just because their name or ID contains development words such as `test`, `dev`, `preview`, `service`, or `plugin`.
- The TV tile mark is enlarged to match the visual weight of the other app icons, with a separate inset for the large Home tile so its antenna and feet stay balanced; Quick picks retain the larger mark.

## 0.9.18

### Home
- Direction keys move one item per press again: the app's hold repeat now waits 450 ms before starting, like the TV's own repeat, instead of moving twice on a slightly longer press (#117).
- Appearance has a **Selection fade** switch (On by default): turn it Off to keep the selected Home tile highlighted instead of fading it after three seconds without input.
- New **TV**, **TV Settings** and **PC** tile icons: the TV tile gets a TV mark, the TV Settings gear is now symmetric and rounded, and the PC tile gets a desktop monitor + tower mark.
- **Mix** can be added as a Quick pick and shows a thumbnail from one of its enabled sources, without switching providers. Choosing it turns on Bing, NASA APOD and Wallhaven if fewer than two sources are on.
- **Navidrome random tracks** can be added as a Quick pick from **Add Quick pick → Navidrome**, next to playlists.

### Screensaver
- When the screen saver text has faded, holding OK now opens the screen saver menu directly instead of needing a second press. A short tap still reveals the text and toggles play/pause.

### Backgrounds
- Wallhaven rotates across all selected topics and keeps each picture tied to its topic. Adding a topic keeps the pictures you have; removing or replacing topics drops pictures that are no longer selected, and stale in-flight requests are discarded.
- Wallhaven leaves out anime and people pictures unless a topic explicitly asks for them.
- Solid icon backgrounds are fully opaque.

### System
- **Settings → System → Vetro integration** is the one place for Vetro: a master switch (off by default for new installs; existing Screen off and Vetro ranking users stay on), the port, and an end-to-end screen-off test.
- Screen off **On** is available only while Vetro and the Arn0+ Shard are connected.
- Resource details has a direct Vetro rankings On/Off toggle. App rankings group processes by app ID and fall back to local data if Vetro does not answer within 8 seconds.

### Companion
- Home CPU, RAM and storage readings now start the packaged companion through Tizen's `wrt:service` API and wait for its local port before falling back to the older `application.launch` call. Fixes the companion not starting on some Tizen 9 and Tizen 10 TVs (#96).
- The companion declares the Tizen web-service type and the background-service metadata Tizen 10's launcher requires for boot and auto-restart.
- Lab logs report which start path ran and whether the local port answered.

### Documentation
- Making Arn0+ the TV Home button is supported only through Vetro; the setup guide and README say so. Added an active-development note.

## 0.9.17

### Screensaver
- Restore screensaver crossfades and decouple drift timing.

### Diagnostics
- Publish the opt-in Dev logs Vetro Shard with release packages for curated device-log exports.

### Support
- Add the Arn0+ Launcher Discord support link.
- Document Vetro Shard installation and opt-in screen-off setup, plus how to report compatibility results.

## 0.9.16

### Screensaver
- Add an opt-in Vetro-backed **Screen off** control to Screen saver settings. After the saver fades to black, the Shard turns off the panel; Vetro's port and an end-to-end Test are in the same setting block.
- After Arn0+ receives a key following screen-off, notify the Shard so Vetro can report an awake state for future support and troubleshooting. This is best-effort because the TV may consume the key that wakes the panel.
- Allow the Shard's bounded command time to finish before reporting a Vetro timeout, reducing false "root agent may be stuck" errors.

### System
- Show the current CPU frequency in Resource details.

## 0.9.15

### Backgrounds
- Keep an unconfigured Unsplash or Immich source selected in **One source** mode so its provider-specific setup controls remain available. **Mix** continues to control the roster and rotation only.

### Home
- If the aggregate CPU endpoint returns 404 after an in-place update, relaunch the packaged companion once and retry the reading.
- Prefer companion readings for aggregate CPU, available RAM and `/opt` free space; fall back to Tizen when a reading is unavailable.
- Show available RAM as a number on Home instead of a status dot.

### System
- Restore Resource details using local companion readings only; show used RAM, per-core CPU and network rates from sample deltas.

## 0.9.14

### Screensaver
- Browse and pick the radio station from the screen saver's Music menu (hold OK → Music → Radio Browser, SomaFM, Favourites or Your list): each opens its list of stations like Home's Add radio shortcut, shared in one place, and picking a station plays it; what the Next key steps through moved to a "Next plays" row
- Fix the radio freezing for about 14 s and then restarting when the screen saver opened with **Keep TV screen saver away** on: the hidden clip is now started once when Arn0+ opens (or when you switch the option on) and keeps running on Home and in the saver, instead of starting with the saver; if it ever starts while a radio plays, the stream is restarted at once. The TV's own saver is therefore also held off on Home while Arn0+ is open
- Prepare an optional Vetro/root panel-off integration for development builds. It is not exposed in the public 0.9.14 UI; see [the development notes](docs/screen-off.md).
- Fix a Settings clock that stayed frozen in the top right corner over the screen saver on the TV: the page the saver hands off from stays mounted for a moment, a clock refresh in that moment showed the corner clock, and nothing hid it again
- On TVs where the Home/saver opacity animation stuttered, switch to a hard cut: keep Home visible until the saver photo is decoded and painted, then cut to the fully rendered image; shorten the compositor wait only after stable quick frames

### Home
- Refine Home header clock/weather balance, resource display, and portrait wallpaper presentation

## 0.9.14-rc.3 (prerelease; WGT version 0.9.14)

### Screensaver
- Open the hold menus faster: holding OK or Back now takes 0.4 s (it was 0.6 s for OK and 0.9 s for Back)
- Decode each screen saver photo before it is shown and starts moving, and release the hidden layer (its drift animation and decoded picture) once it has faded out, to reduce the moving squares and lines some photos showed on the TV when the picture changed
- Log each screen saver photo's size, orientation, file type and source to the Lab log, so a photo that shows artefacts can be identified
- Draw screen saver photos on a canvas by default: a canvas has no tile edges, so the picture drifts smoothly without the moving squares and lines a tiled picture layer showed on some TVs; portrait photos are drawn at the size of their largest zoom, so the drift only ever shrinks them (stretched from 1x their edges looked scaled); their left and right edges fade into the blurred fill, because a hard edge zooming past whole pixels ticked; it falls back to the plain picture by itself if a TV cannot make a canvas or is slow at it
- Start the Home to screen saver fade only once the saver's first photo is decoded and drawn, and fade the saver as one surface above Home instead of fading Home as well, so the heavy work no longer lands in the middle of the fade (it dipped to dark and then popped in on the TV); the fade, in both directions, now waits until the TV has painted the view it reveals (that takes 100 to 300 ms of native work), and the photo textures are freed in steps after closing, so the fade shows about eight smooth frames instead of two or three stalls
- Add a Lab switch (Settings → Advanced → Lab) to draw the screen saver's photos as a plain picture instead of the canvas, for a TV that has trouble with the canvas

## 0.9.14-rc.2 (prerelease; WGT version 0.9.14)

### Screensaver
- Add **Keep TV screen saver away** (Settings → Screen saver, off by default) for Samsung OLED TVs whose own burn-in saver interrupts this one after about two minutes (#67). While this saver shows pictures it asks the TV to hold its saver off and plays a hidden, silent black clip; both stop when the saver closes, the app is hidden or the screen goes black. Each answer from the TV is written to the Lab log. See docs/oled-screensaver.md
- Load Samsung's `webapis.js`, which the app never did, so Samsung's `webapis.*` APIs are available at all (no new privilege)

### Live wallpaper
- Log "no unseen photos left" instead of "skip bing: empty bing" and "plan fill stopped: all sources failed" when a source has shown everything it has (Bing only serves about 8 days). Nothing was broken: photos keep showing; "all sources failed" now means a real failure happened

## 0.9.14-rc.1 (prerelease; WGT version 0.9.14)

### Guided tour and Home
- Add a guided tour, offered once on first launch to new and existing users alike (nothing starts or changes until they say yes): users try each feature for real (Settings, rearranging, All apps, Quick picks, the top row, music, background, screen saver). Each step finishes on a real action, asks you to go back to Home when the next step starts there, and the card moves away from the highlighted tile
- Hold Back during the tour for skip / end options, so it needs only the arrows, OK and Back; replay it from Settings → How Arn0+ works
- Show a small ring in the bottom-right corner that fills while a key is held toward a hold action (hold ▲, hold OK, hold ▶, and the tour's hold Back)

### Screensaver
- Add a Clock option in Screen saver settings: Fade (default, fades a few seconds after the text) or Keep showing (stays until the screen goes dark)
- Widen the clock's drift range (±48 px, same speed); the clock drifts with the pictures while Drift is On
- Crossfade between Home (or Settings) and the screen saver in a fraction of a second (150 ms) instead of cutting; the first portrait photo no longer fades up from dark, and closing from the black screen stays instant
- Correct the screen saver notes that said the clock always stays

## 0.9.13-rc.1 (prerelease; WGT version 0.9.13)

### Radio and music
- Replace Radio Record with Radio Browser: Popular, Genres, Countries, saved multi-select Tags, Search, and Recently browsed
- Keep SomaFM, custom streams and favourites; retain old Radio Record records without silently mapping them to unrelated stations
- Detect empty-catalogue mirrors during failover instead of accepting a broken directory as a successful zero-entry result
- Show a small warning sign after a station-level playback failure; clear it after successful playback or expiry
- Add SomaFM song/artist information while supported stations are playing, without opening a second audio stream
- Enlarge Home's music controls and text

### Screensaver and shortcut menus
- Hold OK opens Pictures and Music submenus; directional keys change pictures/music immediately instead of opening hold menus
- Add an on-demand Navidrome playlist browser using the same paged pop-up list as Add shortcut
- Use pop-ups for Radio Browser shortcut browsing, fix the search dialog's layering, and expose saved radio favourites for pinning
- Keep shortcut pickers open on empty lists, failures and successful adds; guard against late requests reopening menus
- Keep Home clock/weather behind modal menus without changing their original transparency

### Home
- Hold Up opens Settings; remove the Settings gear and its invisible focus target
- Refine clock/date, weather, music and resource layout; show CPU percentage, a RAM status dot and free storage beside resource icons
- Retain the All apps grid and loaded icon elements between visits; invalidate on catalogue, app-version or tile-appearance changes
- Include the previously merged independent screensaver clock, finite/fade-paused marquees, hidden-Home work gating and aggregate all-core CPU reading

### Support diagnostics and builds
- Include platform API inventory and render/environment probes in user-facing WGTs; run them only when selected in Lab
- Keep state-changing screen-off experiments in a separate development-only module and strip local configuration from releases
- Mark hyphenated version tags as prereleases without replacing the stable GitHub release; RC package metadata skips the competing rolling main release
- The S90H Samsung screensaver interruption reported in #67 is still under investigation; this build supplies the missing diagnostics, not a confirmed fix

## 0.9.12

### Home
- Align the corner clock and resource/music block with the visible app row's outer tile edges, including Compact mode and hidden Apps layouts
- Increase the Home corner clock by 25% and the Settings clock by 15%, keeping their dedicated Space Grotesk typography
- Keep the music player and text viewport at a fixed width so track changes and long scrolling titles never move the controls; the text viewport ends under the final Storage glyph
- Refine playback icon/text spacing and remove the reserved blank space after the Storage value

### Resource details
- Keep Start live followed by Vetro port together on the right, with sample status above the buttons, clear of the Settings clock
- Align the page title's left inset with the Settings clock text's right inset
- Explicitly start the app's own resource bridge before requesting Vetro data, retry connections during startup, and allow time for port discovery
- Bound Vetro discovery to six seconds and show whether readings come from Vetro or the TV fallback, including useful connection failure reasons

## 0.9.11

### Home
- The shared clock/weather backing follows visible text and icons instead of fixed header slots, including in scaled previews, and disappears when Header plate is off
- When the header clock is disabled, a smaller clock and date remain at the top left, aligned with the height of the resource/music block
- Home and corner clocks use the dedicated Space Grotesk font from the screen saver, with shared formatting and date preferences
- Compact mode lowers clock/weather by 45px and music by 8px; hiding Apps keeps the larger existing offsets without adding the two together
- Solo clock or weather is centred over Compact's narrower app row, matching the paired layout

### Settings
- A smaller clock and date stay visible at the top right throughout Settings, regardless of the Home header clock setting

### Resource details
- Add a one-page dashboard for CPU/core, RAM, swap/ZRAM, storage and network metrics, using a local read-only Vetro bridge with built-in Tizen fallbacks
- Support automatic or custom Vetro ports; saving samples once, while five-second live updates remain opt-in
- Home resource usage continues to use built-in Tizen readings only

### Build
- Update the development dependency cross-spawn to 7.1.2 to resolve Windows command/argument injection advisories

## 0.9.10

### Home
- When the Apps row is hidden, Clock and Weather move lower and Music shifts slightly down while resource usage, Settings, and the lower shelf stay in place

### Music
- Radio settings show the next provider and item, and explain the selected cycle order; navigation clicks remain audible while music plays

### Settings
- Shorter, clearer descriptions across Home, Appearance, Weather, Background, and Music settings

### Docs
- Refresh README screenshots, settings guide, and remote navigation instructions

## 0.9.9

### Home
- Resource usage has larger, higher-contrast text, and the clock/weather pair sits slightly lower
- Wide clock times and long dates fit within their column without crossing the divider; forecast temperatures are fitted after the header layout settles
- Live-provider Quick picks update their thumbnail as photos arrive, without rebuilding the row or losing focus

## 0.9.8

### Home
- Music stays compact beneath resource usage at the top right, independently of the clock and weather layout
- Clock and weather keep consistent widths in both tile modes; their divider stays centred over the app row
- Top Home layout groups Clock and Weather separately from Music and Resource usage, with smaller settings rows; the resource toggle moves here from Appearance
- The Apps section sits slightly lower, and the 24-hour clock no longer reserves empty AM/PM spacing
- Choosing a live photo source from Quick picks no longer covers the screen with a loading overlay; photos load in the background

### Background
- Live/Rotate backgrounds and the screen saver check decoded images before display so cached portrait photos respect the Portrait photos setting
- Startup live-photo loading and automatic photo skips no longer block navigation with a loading overlay
- The launcher frees its look-ahead photo cache while it is in the background, and no longer decodes the same upcoming photo more than once, which eases memory pressure on TVs with little RAM

## 0.9.7

### Home
- The Apps row and Consoles row can each hold apps and consoles; hold OK on a tile, then press ▲ → Move to the other row
- The Consoles row's + tile can add an app as well as a console
- Quick picks include a movable All apps tile, so any app can be opened without pinning a shortcut
- When only music is playing from Home, the track line sits under the resource stats; the stats keep a stable position as values change
- After a few seconds idle, Home hides the remote hints and the focus highlight
- The System stats row is compact, with dividers and a quieter label; the music block keeps a steady height while track text loads
- USB drives show up as tiles named after the drive: add a USB shortcut to the Consoles row or Quick picks, or hold OK on an automatic tile to pin it; each shortcut follows a physical USB port and opens the drive in Samsung's storage browser
- Consoles row entries (consoles, apps, USB) share one tile style with the name inside the tile
- Samsung Home and TV Settings are listed in All apps, so they can be pinned to the Apps row

### Apps
- Apps installed from Apps2Samsung (reverse-domain ids such as OmegaTube) now appear in All apps

### Music
- Long track titles scroll reliably and restart when the layout changes

## 0.9.6

### Home
- Console tiles now match app tile sizing: five across in the standard layout and six across in Compact mode

### Music
- Music control icons stay in place while track titles and artist names scroll
- Highlighted controls keep the marquee moving; text that already finished restarts from the beginning

## 0.9.5

### Home
- Top Home layout lets you reorder Clock, Weather, and Music and enable or disable each item; disabled items stop their related feature

### Settings
- Settings hub rows now include a short description directly beneath each choice

### Background & Screen saver
- Live photos can be excluded from Background or the screen-saver menu, then restored from Settings → Excluded Live photos using thumbnails

## 0.9.4

### Home
- Apps row can be hidden while leaving its space open; shelf headings can be hidden without shifting rows
- Quick picks can add TV Settings with its gear icon, so the shortcut can be restored even if the built-in Home tile is removed
- Duplicate Live TV app IDs appear once in the Quick pick app selector, preferring the default Home app

### Settings
- Reorganized the Settings hub into Home & Appearance, Background & Screen saver, Music & Radio, System, and Advanced sections
- Clock can be hidden on Home and the screen saver; Home clock size and position are adjustable, and the header plate can be hidden
- Wallpaper dimming adds Off / Light / Medium / Strong options without dimming menus or tiles
- Reworked the in-app Help guide to match the Settings layout and new customizations

### Music
- Music controls and track text resize as one centered group; long text scrolls only when it exceeds the available space
- Highlighting music controls preserves the current marquee position

### Fixed
- Home Apps-row and shelf-label visibility preferences now restore correctly after relaunch

## 0.9.3

### Fixed
- Music and Weather "Off" now actually hide their Home bar/widget and stop any playback-from-Home controls, instead of only changing the Settings summary text — root cause was a CSS rule-order bug (`.hidden` was defined before a later same-specificity rule that always won)
- When Music and/or Weather are off, the Clock and whichever of the two remains re-center into the freed space instead of sitting pinned to the left of an empty gap
- Settings → Appearance → Icon background now actually has an effect — it was being silently overridden by an inline style set on every tile; fixed at the source so Off/Subtle/Solid genuinely changes how opaque each tile's own color backdrop is
- Settings → Appearance → Clock → Sync with internet now actually works — it was reading a `Date` response header that browsers block on cross-origin requests unless a server explicitly exposes it (almost none do); switched to reading the time from the response body instead, with a second provider as a fallback

### Home
- Quick picks: Background → Off now shows a crossed-out picture icon with a short "Off" label instead of a plain text tile

### Settings
- New Settings → Appearance → Clock → Time zone: a dedicated list page to override the Weather place's time zone with a fixed UTC offset (UTC−12 … UTC+14) and a Daylight saving toggle, for when automatic detection doesn't match where the TV actually is
- New Settings → Appearance → Clock → Sync with internet: corrects the TV's own clock if it has drifted or is wrong, independent of time zone
- New Settings → Appearance → Icon background: Off / Subtle / Solid, makes every tile's own colored backdrop more opaque so it doesn't wash out against a bright or busy wallpaper

## 0.9.2

### Home
- Weather forecast: more spacing between days plus a thin divider between each, auto-shrinking temperature text for wide values (e.g. Fahrenheit's "104°"), and the format is now "max/min°" instead of "max° min°" to save space; fixed two bugs where the degree sign could silently vanish — one from clipping a value that was still just too wide even at the smallest size, another from failing to re-measure correctly after returning from a hidden Settings screen
- Weather forecast row reclaims its zone's side padding, giving each day a bit more room
- Clock now top-aligns with the weather block instead of being vertically centered against it (music keeps its previous centered position)
- System stats line is smaller and more muted, matching the rest of Home's secondary text instead of standing out

## 0.9.1

### Home
- New optional **System stats** line (Settings → Appearance): CPU load, memory status, and storage used, shown as a single plain-text line above the clock plate, right-aligned to it — off by default
- Storage turns yellow at 500 MB free and red at 100 MB free (absolute free space, not percentage used — a TV's system partition alone can already use most of its small flash storage, so a percentage threshold turned yellow on healthy TVs out of the box)
- Clock/weather/music/gear background plate is more transparent, letting the wallpaper read through more clearly
- Quick picks tile badges (RADIO RECORD, SOMAFM, …) use a lighter backing with a text shadow instead of a heavy solid-black box

### Settings
- Removed the standalone Settings → Advanced → System page — the same data is now shown on Home via the Appearance toggle, with a dedicated Lab probe for raw diagnostics instead
- Regrouped the Settings hub: merged the sparse "Samsung" section into "Home", split the old catch-all "Advanced" into "Preferences" (Clock, Weather, Appearance, Navigation sound) and a leaner "Advanced" (diagnostics only), and gave Help its own prominent entry instead of a lonely one-item section

### Lab
- New "System info probe: CPU / Memory / Storage" action — logs the raw tizen.systeminfo result or error for each aspect, so real-device support can be confirmed directly

## 0.9.0

### Home
- New **Quick picks** lower shelf — pin apps, consoles, radio stations, playlists, background modes, or a specific live-photo provider as compact shortcuts alongside Apps; default shelf stays Consoles
- Settings → Home → Lower shelf chooses Consoles, Quick picks, or hidden
- Settings → Home → Quick picks is a full manager: add, reorder (hold OK), and remove shortcuts without touching Home
- Settings → Home → Consoles lists every console the same way no matter which shelf is active, with the same hold-OK-to-move and a full Options menu (HDMI port, logo, color, opens behaviour, rename, remove)
- Console Quick pick shortcuts get their own Options menu (hold OK, then ▲) that stays in sync with the real console
- One-tap Quick picks for jumping straight into the screen saver or opening Samsung Home, no setup needed
- "Your list · all streams" Quick pick steps through every custom radio URL with Next; individual custom streams and SomaFM channels can be pinned too
- Distinct icon/color/badge per shortcut type; live-photo and background thumbnails self-update once a photo is cached

### Help
- New in-app **Settings → Help** guide covering Home, Quick picks, Consoles, Live backgrounds, Music & Radio, Screen saver, and Appearance & Weather

### Fixes
- Live photos Quick pick showing no thumbnail when the saved provider was "Photos" (your own pinned pool), not a network source
- Settings → Home → Quick picks and Help no longer clip top/bottom or fail to scroll on longer lists
- Radio Record / SomaFM Quick pick menus could be re-triggered while still loading, racing two requests and leaving the wrong menu on screen
- Centered Quick pick labels no longer shift left when the name is long enough to truncate

### Performance
- A Quick pick thumbnail finishing in the background now repaints only that row instead of rebuilding the whole Home screen
- Console name auto-shrink estimates the right size in one step instead of re-measuring on every pixel
- Focus changes no longer scan the whole page to clear the previous focus ring

## 0.8.1

### Screen saver
- Clock uses independent speed and position within a 24px boundary, sharing only the photo's direction; showing or hiding text does not reset its motion
- Avoid redundant clock resets and layout reads; skip clock updates behind the black screen
- Restart scrolling now-playing text when waking from black, even if the song or station is unchanged
- Separate arrow badges and emphasize hold-enabled directions and menu labels in the remote legend

## 0.8.0

### Home
- Seven-day weather forecast uses the full weather panel width with clearer spacing and larger labels
- App shelves show a Browse hint when more tiles are available; Samsung-reported HDMI device names are used when available
- Installed-app catalog refreshes automatically while the background-enabled launcher stays warm
- All apps defers native icon decoding and processing until nearby rows are focused

### Background / Live wallpapers
- Provider-specific settings appear inline only for selected providers; removed the extra More options and Queue size controls
- Timing controls use three presets plus a custom duration with selectable seconds, minutes, or hours; Never and Home-open behavior remain available
- Wallhaven supports multi-select topic presets and saved custom queries, rotating results between selected topics
- Portrait setting labels now describe the action (Skip / Allow)

### Screen saver
- Immich captions show available location, date, and camera metadata on a second line
- Portrait side fill uses one blurred underlay per photo layer instead of duplicated left/right blur surfaces
- Returning to a Live provider resumes after its last shown photo

## 0.7.6

### Home
- Two app rows on Compact (Appearance → Home rows); consoles sit lower with a modest size tweak
- Console tiles: large logo left, name + HDMI right; soft focus scale so edges do not clip
- Console rename capped at 16 characters; name font shrinks to fit one line; logo follows matching names
- Extra console marks (HDMI, Steam, Steam Deck, NVIDIA, Chromecast, Raspberry Pi, …)
- Shelf ▶ when more apps/consoles scroll, aligned with the gear; half-tiles clipped
- Clock plate more transparent; weather text matches clock strength
- Bottom legend centred like the screensaver; clearer key pills
- ▲ Settings only from gear/music; Hold OK shows Options on apps and consoles

### Consoles / Settings
- Console options as Settings-style rows (port, logo, colour, opens, rename, hide, remove)
- Wallpaper provider photos: stronger focus ring; ◀/▶ snakes through every thumb (last ↔ first); gallery no longer jumps the page

## 0.7.5

### Music
- Settings pickers use Settings-style lists (stations, playlists, favourites) instead of overlay menus
- Playlists: OK play/pause in place; short ▶ next track; hold ▶ favourite; exit keeps the last played playlist
- Favourites can include playlists; Next goes through is shared for Radio and Navidrome
- Playlist Shuffle / Repeat (global); Favourites Next no longer steals in-playlist track advance
- Source chips only switch the settings panel — playback stays until you pick Random, a playlist, a station, or Play
- Success toasts removed when starting playback (errors still toast)

### Screen saver / Home
- Idle screensaver starts from any screen (not only Home); still skips HDMI / backgrounded
- Focus wrap on Settings lists, Home apps/consoles, menus, and related screens (scroll jumps with wrap)
- Gear focus matches music play/next (invert + ring); lighter home plate under the clock

## 0.7.4

### Home
- Header uses one plate with equal clock / weather / music zones across three consoles
- Gear focus: white icon with outer ring (no scale); five apps span the same width as three consoles
- Music title/artist keep scrolling while play/next stay focused (no restart when moving between them)

### Screen saver
- Chrome stays in its corner/edge slots; caption and music lines centre under each other without drifting from the edge inset
- Top weather line wider so longer place names are less often clipped
- Quick menu Music source matches Settings (Radio lists, Navidrome Random / Playlist); picking a radio list switches off Navidrome
- Picture source: Photos is the local pool (ex–Saved photos); Rotate defaults Off; Right toggles Rotate On/Off

### Live wallpaper / Settings
- Provider label “Photos”; rotate defaults Off (On advances the local pool)

## 0.7.3

### Live wallpaper / Screen saver
- Immich: descriptions/captions come from search EXIF and are polished while the photo is still queued (not after it appears)
- Long captions from every Live provider scroll (marquee) instead of being cut with an ellipsis
- Screensaver caption/music slots sized so scrolling text stays clear of the clock, weather and shortcuts
- Screensaver peeks only the picture description on each change (and Immich polish); clock/music/chrome stay hidden
- Portrait drift: visible mild zoom (~1.22–1.55, short of full-bleed) on a slower leg (~1.6× landscape)
- Home portraits use cover crop (no side blur) so leaving the screensaver keeps the same picture

## 0.7.2

### Screen saver
- Left/Right move photos; Up/Down change radio station; OK pauses picture and music
- Hold OK opens a quick menu; hold Right opens picture sources; hold Up opens music sources
- Quick menu: Picture source, Keep this picture, Music source, Favorite station (closes after 20 s idle)
- Layout: top-right shortcuts, top-left music, top weather line, shorter caption; colour keys removed
- Landscape drift overscan eased (~1.17× → ~1.10×) so pan crops less and stays sharper
- Drift no longer animates scale (portrait uses a fixed mild crop + pan); fewer scan-line artifacts on TV

### Live wallpaper / Home
- Saved photos: Live provider using kept pictures and bundled stills; Rotate on/off under Saved photos
- Background → Portrait photos (Yes/No, default No): when Off, Home / Live / Rotate / Use now skip portraits; under-1280×720 still rejected
- Settings: Saved photos shows read-only thumbnails; source chips on one row

### Music
- Radio: Radio Record, SomaFM, Your list and Favourites lists; Next/Previous stay in the chosen list
- Navidrome previous track; resume the last station on start
- Settings radio list choice is shared with the screensaver

### Settings
- Flat Settings hub with section headers (Home screen, Atmosphere, Samsung, Advanced); OK / ▶ opens, ◀ goes back
- Hub rows show the current value (Background mode, Music, Weather, counts, …)
- Detail pages: clearer panels and focus, Left-at-edge goes back, scroll clearance above the hints bar
- Background Live: Shuffle and Queue size tucked under More options; shorter helper text
- Clear saved pins / Reset / Remove save: Cancel-first confirms with a two-line prompt
- Apps on Home and Consoles match the same row styling
- Appearance → Focus (Both / Scale / Ring) is Home-only; Settings / chips / pop-up menus use a fixed simple highlight

### Tooling
- Desktop preview stamps a fresh `?v=` on css/js every HTML load so Refresh always picks up edits

## 0.7.1

### Live wallpaper
- Wallhaven: changing category no longer shows photos from the previous category
- Unsplash: photos come in order from the collection (or popular photos), not one per calendar day; the place is kept across restarts
- Unsplash: a collection shorter than the place it is at starts again from its first page (previously it showed nothing)
- Unsplash: each page's photo count and any error are written to the Lab log
- Immich: the album position (page and place in it) is kept across restarts, so photos are not shown again from the start of a page
- Live wallpaper: every queued photo is kept across restarts, not only part of the queue

## 0.7.0

### Music
- Music settings on one page: On/Off, then Navidrome or Radio, with that source's settings shown below
- Navidrome fields show only whether each is set (no server or user preview)
- Radio stations are SomaFM, Radio Record and Your list
- SomaFM channels come from SomaFM's channel feed, browsed by genre, then channel (cached for a day, built-in fallback)
- Radio Record stations come from Radio Record's station list, browsed by genre, then station (cached for a day, built-in six used only while no list is cached)
- Your list: add a stream by its https address; it is named from the address; Left removes it
- Favourites from any station, SomaFM channel or Your list entry; shown as "Favourites (n)" on the Radio page
- Next goes through: All channels (Radio Record, SomaFM, then Your list), Favourites, or Your list
- Menus: moving onto an entry plays it; OK plays or pauses it and keeps the list open; each row shows ☆ or ★; Right toggles a favourite; Left removes the entry from the list you are in; a tick marks the station only while it plays
- Back from a channel list returns to its genre list
- Next skips stations that do not play ("Not possible to play <name>"), one pass at most; a chosen station that fails stops with the same message
- A stream that has not started after 5 seconds counts as failed
- Radio failover tries each stream mirror in turn; a mirror no longer cancels the next one
- The bar shows "Not possible to play <name>" after a failure; a long title no longer restarts its scroll on every redraw

### Home
- Home no longer falls back to the small preview image (Wallhaven's is 300px) when a full-size photo fails to load
- Portrait photos show whole, with a blurred copy filling the sides (follows the Blur fill setting)

### Screen saver
- Exit freezes mid-pan and syncs the key onto Home; the same photo resumes drift from that pose
- When a photo will not load, the next photo is shown instead of a black screen (after five failures in a row it stops)

### Live wallpaper
- Photos that will not load are remembered for the session and not queued or shown again, for every provider
- Wallhaven: concurrent fills share one search request; after a failed detail request, detail requests pause for ten minutes
- Immich display prefers fullsize→preview (not multi-MP /original) so Home and the screensaver stay responsive on TV

### Lab
- Radio checks: Radio Record and SomaFM lists, the Next list, Your list, favourites
- Navidrome checks: show server (no password), test connection
- Photo checks: list addresses that will not load, forget them and try again

### Code structure
- Radio decisions (Next order, skip budget, what a failed stream does next) in radio-plan.js
- Radio Record and SomaFM feeds in their own modules (radiorecord.js, somafm.js)
- Settings split into one file per page (`src/js/settings-*.js`) with shared helpers in `settings-core.js`
- Live wallpaper split into focused modules; shared helpers `http.js`, `photo-util.js`, `live-core.js`, `live-parsers.js`, `pan-math.js`
- Lab probes are excluded from release builds

### Tooling
- ESLint flat config, `npm run lint` and `npm run check`; CI runs lint and tests
- Tests for radio decisions, SomaFM and Radio Record feeds, Your list and favourites preferences, Navidrome, photo providers and the photo fallback order, live parsers, HTTP helpers and pan maths
- `.nvmrc`, `.editorconfig`, `engines.node >= 20`; `package.json` and `config.xml` versions match

### Fixes
- Consoles page could reference undefined logo and launch-method lists

## 0.6.20

### Music
- Radio stall watchdog: if playback should be on but audio pauses or stops advancing, soft-restart → mirrors → next station; retry after all stations fail
- Kick recovery when waking from screensaver dark

### UI
- Toasts are text-only (no panel background)
- After Use now / Save from Live, mode chip shows Photo (Live picker stays open)
- Screen saver settings: keep block titles visible when focusing On/Off chips; legend wraps

### Live wallpaper
- Remote photos target 1920×1080 (Bing HD; Unsplash w/h fit=max; Wallhaven exact 1920×1080); Unsplash skips portraits
- Wallhaven provider (SFW, category chips; Mix defaults off); selecting it applies Home wallpaper like other sources
- Wallhaven captions: tags + uploader (no resolution); detail polish fills search rows
- Wallhaven category flags forced as 3-char strings + client filter (General no longer admits Anime)
- Mix no longer warms every source to the full Queue size in parallel (shallow ahead/plan; warm next 1–2 only)

## 0.6.19

### Screen saver
- Caption / clock / music / legend fade after idle; next key only shows them again
- Hide text after: 10 s / 20 s / 30 s / 1 min / Never (Settings; default 20 s)
- Go dark options include 5 / 10 / 15 min; default 15 min (was 1 hour)
- Wake from dark restarts the go-dark timer (was blacking out again on the next tick)

### Live wallpaper
- Stop Bing/NASA recycle spin when the upcoming plan already holds the tiny unique pool
- Bing HP archive: one network fetch per calendar day (cached); queue fills reuse that window
- Solo Bing: queue 8 stays selectable; 20/40 visible but locked
- Fix Immich caption polish (was calling /assets with `immich:`-prefixed key, so place/title never enriched)

### Develop
- `npm run build:local` injects Lab → PC `devLogUrl`; `npm run build` (release/CI) keeps it off
- Lab action list and log panel scroll; Right focuses the log
- Reset all settings also clears the weather reading cache

## 0.6.18

### Music
- Curated online Radio (no server): SomaFM + Radio Record house/dance/hip-hop/DnB and more
- Station picker menu; custom HTTPS stream URL; Next switches station
- Dead stream auto-fix (ice mirrors / aac, then next station); remember last good host
- Home bar and screensaver work with Radio alone (same pause/resume as Navidrome)

### Live wallpaper / performance
- Faster photo changes: debounce Live cache writes, skip extra EXIF decode for Bing/NASA/etc., defer plan fill and preload

### Screen saver
- While blacked out: any key (including Back) wakes the picture first; Back again exits
- Freeze photo drift under the black layer to reduce music glitches

## 0.6.17

### Live wallpaper / Mix
- Mix Mode Off = one source (radio); On = multi-select roster for Mix
- NASA APOD restored to science.nasa.gov image-article + media (working TV path)
- Seen-ring recycle so tiny Bing/NASA pools do not lock empty on a new install
- Leaner cold start: defer Live warm, pin hydrate, and weather fetch until after first paint
- Mix boots one ahead per source, sequential warm, then grows the queue

### Screen saver
- Caption and music marquees scroll at most 3 times (no minute replay)
- Weather temperature centered in the clock corner block

## 0.6.16

### Live wallpaper / Mix
- Multi-select Live sources in Settings; one chip alone or several as Mix
- Screen saver ↑↓ focuses a source without rewriting Settings chips
- Mix Shuffle permutes provider order, then plays round-robin (photos stay in fetch order)
- Solo Immich/Bing no longer absorb Mix leftovers (strict source tags + cache scrub)
- NASA APOD via apod-basic / assets.science.nasa.gov; leaner queues and soft Settings refresh

### Screen saver
- ↑↓ Live source, → next photo, ← next track, OK play/pause; on-screen legend
- Side blur pillars for portraits; softer fill; fixed clock/weather corner
- Caption/music marquee advances in place (no paging scroll)

### Photo shelf
- Save up to 20 Live pins; show count and on-device size
- Use now (temporary) or Save permanently from the Live picker
- Remove individual pins; hide unwanted shipped stills (Atmosphere → Restore)
- Clear pins refreshes the size label immediately

### Music / CI
- Start playback sooner; preload next track in the background
- Unit tests for Live multi-select / Mix behavior in CI

## 0.6.15

### Atmosphere / Live wallpaper
- Persist per-source ahead queues, plan, history, and seen keys (metadata only — not image bytes)
- Refill queues from the server; do not drop a slot without a replacement
- Mix picks across sources; Shuffle randomizes within the list
- Preload the next few wallpapers; provider switches keep picker thumbs warm
- Bing archive no longer spam-refetches when the pool is exhausted

### Saved pins
- Save up to 5 Live photos locally (image bytes in IndexedDB)
- Saving applies the photo on Home while the Live picker stays open for more saves
- Clear saved pins from Settings → Atmosphere
- Photo mode lists saved pins plus bundled wallpapers

### Settings / Home
- Settings hub: Home screen, Atmosphere, Samsung, Advanced
- TV Settings tile opens Samsung’s settings via ApplicationControl
- Busy spinner for slow launches and saves
- Fix left-column thumb clipping; drop the redundant Wallpaper heading

## 0.6.14

### Weather
- Auto-detect approximate location (IP geolocation) when enabling weather
- Search any city via Open-Meteo geocoding
- Remove the fixed preset city list from Settings

### Music
- Choose a Navidrome / Subsonic playlist as the playback source (or keep random)
- Fix password entry on Samsung IME (password field no longer saves empty)
- Compact Music settings: on/off, server, source, then icon transport / volume controls

### UI
- Long pop-up menus (playlists, search results) show 10 rows and scroll with Up / Down
