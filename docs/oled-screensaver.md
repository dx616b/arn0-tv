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

While Arn0+ is **open and in front**, on Home and in the saver alike:

1. Calls `webapis.appcommon.setScreenSaver(SCREEN_SAVER_OFF)` (Samsung's documented call for
   slideshows; no privilege is needed), and `SCREEN_SAVER_ON` again afterwards.
2. Plays `media/keep-awake.mp4` in a hidden full-screen `<video>` (`z-index: -1`, muted, looping)
   behind every other layer. Other Tizen photo apps report this is what actually keeps the OLED
   saver away:
   [immich-tv-for-samsung #15](https://github.com/rfsmason/immich-tv-for-samsung/issues/15)
   (confirmed on an S90F OLED) and Tessel TV
   ([tessel-tizen-tv #132](https://github.com/PatrickSt1991/tessel-tizen-tv/issues/132)), which saw
   `setScreenSaver(OFF)` succeed while the OLED saver still appeared.

Both are released when the option is switched off or the app is hidden or closed. They start when
the app has loaded (or when the option is switched on) and are not touched when the saver opens,
closes or goes dark. They used to start with the saver, but starting a second media element made
the TV drop a playing radio stream: on the TV the radio froze about 14 s after the saver opened.
Started once at launch, before any music, the radio ran through Home, saver open and saver close
with no stall at all.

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

- **Confirmed on one setup, not across OLED models.** The reporter for [#67](https://github.com/dx616b/arn0-tv/issues/67)
  confirmed on a 2026 Samsung S90H using Arn0+ 0.9.14 RC2: with Arn0+'s saver set to a custom
  one-minute start and 75-second photo changes, Samsung's saver did not take over during an
  approximately 11-minute test. The Lab log showed the TV saver-off call and the clip playing.
  Other models and firmware are still unverified, so the option remains off by default.
- **It works around a burn-in protection on purpose,** hence off by default. It also keeps the TV's
  own saver away on Home and other screens while Arn0+ is open.
- **Music.** The clip is a second media element next to the radio `<audio>`. Starting it while a radio
  stream plays makes the TV drop the stream (measured), so it starts at launch, before music, and if
  it ever starts while music plays the radio stream is restarted at once.
- **Auto Power Off.** A TV might count the playing clip as activity, so it may never power off on its
  own while Arn0+ is open. Not measured yet; **Turn the screen off when it goes black** (Vetro) is the
  way to really switch the panel off.
- **Store review.** A Samsung certification reviewer might see this as circumventing a platform
  protection. It does not matter for Apps2Samsung sideloading; reconsider before any store listing.

## Separate Vetro feature

The OLED keep-away workaround above does **not** need Vetro or root: it uses Samsung's app API and
a hidden video. The separate **Turn the screen off when it goes black** option does require Vetro's
root agent and the Arn0+ Shard; that Shard runs Samsung Picture Off only when explicitly enabled.
See [the Vetro screen-off setup](screen-off.md).
