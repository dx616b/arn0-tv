# Radio

Radio Browser replaces the built-in Radio Record integration. SomaFM, Navidrome, custom
streams, and the user's saved data remain available.

## Try it in preview

Refresh `http://localhost:8081/`, then open:

**Settings → Music & Radio → Music → Radio → Radio Browser**

The menu order is **Popular → Genres → Countries → Tags → Search → Recently browsed**.
Genres browses the directory's full genre/tag catalogue, ordered by station count, with
paged station lists for each genre. It does not change your saved Tags selection. Search
finds station names; Recently browsed also works from the local cache.

Tags are shown **only inside Radio Browser**, not on the general Music page or for SomaFM
and custom streams. The simple tag list starts with three examples: Ambient, Chillout, and
Jazz. OK toggles a tag's checkmark. **＋ Add tag** saves and selects your own tag. There is no
fixed limit on saved or selected tag counts, subject to the TV's available settings storage.
Left removes a custom tag; Back returns without changing the saved selection.

Choose Show stations to apply the selection. Matching is **ANY selected tag**, like the
Wallhaven topic mix: `jazz` + `ambient` mixes stations with either exact tag, not only stations
carrying both. Any tag clears the selection. Name and country browsing remain independent.
Choices persist across reloads. Changing filters never switches or interrupts current audio;
only choosing a station does. Long selections rotate through groups of at most five tags per
result page, requesting at most 50 raw results in total (not 50 per tag). Results are interleaved
and deduplicated within each page. Compatibility filtering and duplicates may leave fewer
visible results. OK plays a station; hold Right to favourite it. The existing
Favourites list, Home transport, screensaver music controls, and radio Quick picks use
the same selection. Quick picks → Add radio shortcut opens the directory in pop-up menus,
including search with a keyboard dialog above the pop-up.

**Favourites** are saved in Music preferences and shared by Settings, the screensaver, and
Quick picks. Use Music settings' favourite action or Screensaver → Hold OK → Music →
Favourite station to save one. Add shortcut → Radio station → Favourites pins a saved radio
station, including its validated stream snapshot where applicable. **Your list** is separate:
it holds custom stream URLs you entered, not the general favourites collection.

## Directory, compatibility, and storage

- Station directory/API: [Radio Browser](https://www.radio-browser.info/), using its
  [public API](https://docs.radio-browser.info/). No Radio Active code or bundled database
  is required. Requests fail over between a small allowlist of public API mirrors.
  Empty API lists are checked against that mirror's `/json/stats`: a server with zero
  stations is treated as unavailable, not a successful empty catalogue. This check is
  coalesced and cached for 30 seconds; it does not add a background polling timer. Genuine
  no-match searches on a populated mirror still return an empty result normally.
- HTTPS MP3/AAC/AAC+ streams only; known broken stations, HLS, playlist URLs, and unsupported
  codecs are excluded. This does not expose every directory station. A station can still
  be geo-blocked or fail on a particular Samsung firmware; stream health checks are not a
  guarantee of playback. Radio Browser includes talk stations and adverts as well as music.
- Countries show directory counts, not counts after the stream compatibility filter.
  A page may contain no compatible results; Next page can still be used.
- No catalogue download at boot and no periodic directory polling. Recently browsed station
  snapshots are capped at 200; request-page caching is bounded. Next/Previous cycles through
  the cached/saved directory stations, not tens of thousands of remote stations.
- Favourites, the selected directory station, and new Quick picks retain validated stream
  snapshots, so they don't depend on a search result staying in the browsing cache.
- The API's click counter is notified only when directory playback actually starts, throttled
  per station. Browsing does not count as listening. No credentials are sent to the directory.
- Radio Record endpoints and fallback stations are no longer used. Old selected IDs are not
  silently mapped to a different station or autoplayed. Existing favourite/shortcut records
  remain saved; unavailable favourites can be removed normally.
- A small **⚠** beside a station means its last playback attempt failed; there is no visible
  status text or red row. A single failed mirror does not flag the station if another mirror
  works. Successful playback clears the sign; failure records expire after 15 minutes when
  the list/status is next refreshed. The bounded local cache stores only station IDs and times.
  Autoplay/gesture refusals and intentional aborts are not treated as broken stations. There
  is no background probing of streams, and flagged stations remain selectable for retry.
- The preview proxy has fixed upstream hosts and allowlisted paths, not an arbitrary URL proxy.
  Native TV API requests go directly to the directory over HTTPS. Normal browser User-Agent
  restrictions apply; the preview proxy identifies itself as Arn0Plus.

## Now-playing song details

SomaFM channels use SomaFM's lightweight song-information JSON feed. Recognized SomaFM ice
stream URLs selected through Radio Browser or Your list can use the same feed. Home shows
the song title with artist/station underneath; the screensaver retains the station name and
adds artist/song details. A changed song can trigger the existing music peek after text fades.
Station identity, favourites, and stream playback are unchanged.

Only an actively playing supported station is checked, at most once every 30 seconds, using
the existing playback watchdog rather than a new polling timer. Requests are coalesced and
cached briefly. There is no second audio player/decoder, no artwork fetching, and no song
polling when playback is paused or the app is backgrounded. Late replies from a previous
station are ignored. Missing/failed metadata returns to the station-name display and does
not flag a working audio stream with ⚠.

Other Radio Browser stations retain the station-name fallback. This is **not universal ICY
metadata support**: the directory API has no current-song field, and the HTML audio element
does not normally expose ICY data directly. No guessed station-status URLs are probed.

## Validation status

Automated tests and browser checks cover browsing, paging, favourites, warning signs,
selection persistence, and SomaFM metadata. This integration has not yet been verified on
the physical TV. Preview playback is subject to browser codec/CORS/network restrictions;
real-TV stream compatibility still needs validation before release.
