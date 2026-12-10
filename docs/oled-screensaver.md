# Keeping the TV's own screen saver away (OLED)

Settings → Background & Screen saver → Screen saver → **Keep TV screen saver away**. Off by default.

## The problem

Samsung OLED TVs start a burn-in "Screen Saver" after about two minutes without remote input and
black out whatever is on screen, Arn0+'s screen saver included
([#67](https://github.com/dx616b/arn0-tv/issues/67), a Samsung S90H). Samsung's support pages say
it cannot be switched off in the TV's settings, and that it "may not activate" during full-screen
video.

Two things make it worse here:

- Arn0+'s own saver starts after 5 minutes by default (the shortest preset is 3). The TV's saver
  always wins unless **Start after** is set to a custom 1–2 minutes.
- Until 0.9.14 the app never loaded Samsung's `webapis.js`, so it could not call any `webapis.*`
  function at all. The earlier "no `webapis.appcommon`" result on a Q70B in the platform probe was
  probably just that.

## What the option does

Only while Arn0+'s saver is **showing pictures**:

1. Calls `webapis.appcommon.setScreenSaver(SCREEN_SAVER_OFF)` (Samsung's documented call for
   slideshows; no privilege is needed), and `SCREEN_SAVER_ON` again afterwards.
2. Plays `media/keep-awake.mp4` in a hidden full-screen `<video>` (`z-index: -1`, muted, looping)
   behind every other layer. Other Tizen photo apps report this is what actually keeps the OLED
   saver away:
   [immich-tv-for-samsung #15](https://github.com/rfsmason/immich-tv-for-samsung/issues/15)
   (confirmed on an S90F OLED) and Tessel TV
   ([tessel-tizen-tv #132](https://github.com/PatrickSt1991/tessel-tizen-tv/issues/132)), which saw
   `setScreenSaver(OFF)` succeed while the OLED saver still appeared.

Both are released when the saver closes, when the app is hidden, and when the screen goes black
(**Go dark after**), so the TV can rest and power off on its own timers. Home and every other
screen keep the TV's burn-in protection.

Every answer from the TV is written to **Settings → Advanced → Lab**'s log (lines starting
`Keep awake:`), so a log from an OLED TV shows which part worked: whether `webapis.appcommon`
exists, what `setScreenSaver` returned, and whether the clip played.

## The clip

`src/media/keep-awake.mp4`: 10 minutes of plain black, 320×180, 1 frame a second, H.264
Constrained Baseline level 3.0, no audio, about 15 KB. No third-party content. Generated with:

```sh
ffmpeg -f lavfi -i "color=c=black:s=320x180:r=1:d=600" -c:v libx264 -profile:v baseline \
  -level 3.0 -pix_fmt yuv420p -g 30 -tune stillimage -an -map_metadata -1 \
  -fflags +bitexact -flags:v +bitexact -movflags +faststart src/media/keep-awake.mp4
```

It is unloaded (source removed, `load()`) whenever it is not needed, so nothing holds a video
decoder.

## Risks

- **Unverified on this app.** It rests on Samsung's own wording and on two other apps' reports.
  Nobody has run it on an S90H yet, which is why it is opt-in.
- **It works around a burn-in protection on purpose,** hence off by default and limited to the
  time the saver is drifting pictures.
- **Music.** The clip is a second media element next to the radio `<audio>`. A TV might pause one
  of them; if music stops while this option is on, the Lab log will show the clip starting.
- **Auto Power Off.** A TV might count the playing clip as activity. The clip stops when the screen
  goes black, so **Go dark after** still lets the TV rest.
- **Store review.** A Samsung certification reviewer might see this as circumventing a platform
  protection. It does not matter for Apps2Samsung sideloading; reconsider before any store listing.

## Not done: the companion service and Vetro

The Node service (`src/service/`) is headless and not root, so it cannot play a clip. Vetro (root)
can reset the TV's idle timer for keys it swallows, but exposes no endpoint for it; its
`POST /control` only sends a key (which this app would also receive) and `POST /exec` runs root
commands, which an unrelated launcher should not call. A Vetro-assisted keep-awake is left as a
later experiment if the clip does not work on an OLED.
