# Screen saver: finding what draws moving squares or lines

Some TVs show thin lines or squares that move when the screen saver changes picture, and only on
some photos (and some portrait photos while they fade). The cause depends on the TV's graphics
chip, so the app cannot know it; these switches let you find it on the TV in a few minutes.

## What we know so far

On one TV the lines only appear while the picture **moves** (Drift: Off removes them). The drift is
a CSS transition between two whole-pixel positions, so every frame in between sits on a fractional
pixel, and a big layer drawn in tiles can show tile seams there. **Try "drift in whole pixels
(timer)" first**: a timer writes only whole-pixel positions (about four times a second) instead.

## Run the test

1. Note a baseline: let the saver run until a photo shows the artefact. **Settings → Advanced →
   Lab** logs every photo (`Screen saver photo: 1920x1080 landscape jpg bing …`), so you can name it.
2. Try the two existing settings first (Settings → Background & Screen saver → Screen saver):
   - **Drift: Off** removes the slow movement. If the lines go, they come from moving a big layer.
   - **Blur fill: Off** removes the blurred side fill on portrait photos. If the lines go on
     portrait photos, they come from the blur.
3. Then open **Settings → Advanced → Lab** and switch **one** of these on at a time (start with the first) (OK toggles
   it; the row shows ON or off). Open the saver (Screen saver → *Show it now*) and watch several
   photo changes:

   | Switch | What it does |
   | --- | --- |
   | drift in whole pixels (timer) | moves the picture by a timer in whole pixels instead of a CSS transition that lands on fractional pixels |
   | no backface-visibility | `backface-visibility: hidden` on the photo layers |
   | no will-change layers | the permanent GPU layer hint on the photo layers |
   | ignore EXIF orientation | the rotation pass for photos that carry an orientation tag |
   | no overscan margin (landscape) | the 2112×1188 oversized layer (the drift then shows dark edges) |
   | portrait: hard cut, no fade | the 2-second opacity fade on portrait photos |

4. Report which switch (or setting) made the lines stop, and a few `Screen saver photo:` lines for
   photos that did and did not show them. **Reset all** turns every switch off.

The switches only change CSS and apply the next time the saver opens; the open saver writes
`Screen saver render test: …` to the log so a log always says which variant was running.
