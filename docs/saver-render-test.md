# Screen saver: finding what draws moving squares or lines

Some TVs show thin lines or squares that move when the screen saver changes picture, and only on
some photos (and some portrait photos while they fade). The cause depends on the TV's graphics
chip, so the app cannot know it; these switches let you find it on the TV in a few minutes.

## What we know so far

On one TV the lines only appear while the picture **moves** (Drift: Off removes them), and
**"drift in whole pixels (timer)" removes them too**, at the cost of visible one-pixel steps. So the
cause is the picture sitting on fractional pixels while it moves: a big layer drawn in tiles can
show tile seams there.

The fix is to draw the photo on a **canvas**, which the TV composites as a single texture with no
tile edges, so the picture moves smoothly without the lines. It is used automatically for landscape pictures with a **big drifting layer** (over 2.8 megapixels, such as 4:3 photos), where the lines show; portrait and smaller ones stay a plain picture. It is the
same picture quality as the plain `<img>` (measured against a high-quality scale of a 4K source:
identical sharpness at 1x), costs about 10 MB and a few milliseconds per photo, and falls back to the
plain picture by itself if a TV cannot make a canvas or is slow at it.

If a TV ever behaves worse with it, switch **never use the canvas** on in Lab to go
back to the old way.

**Measured in the desktop preview** (a TV will be several times slower; the Lab log shows the real
numbers): 1x about 10 MB and 9 ms to draw, 2x 38 MB and 42 ms, 3x 86 MB and 83 ms. A draw slower
than 400 ms drops the softening first, then the resolution (3x to 2x to 1x), then the canvas itself.

## Run the test

1. Note a baseline: let the saver run until a photo shows the artefact. **Settings → Advanced →
   Lab** logs every photo (`Screen saver photo: 1920x1080 landscape jpg bing …`), so you can name it.
2. Try the two existing settings first (Settings → Background & Screen saver → Screen saver):
   - **Drift: Off** removes the slow movement. If the lines go, they come from moving a big layer.
   - **Blur fill: Off** removes the blurred side fill on portrait photos. If the lines go on
     portrait photos, they come from the blur.
3. Then open **Settings → Advanced → Lab** and switch **one** of these on at a time (the canvas needs no switch) (OK toggles
   it; the row shows ON or off). Open the saver (Screen saver → *Show it now*) and watch several
   photo changes:

   | Switch | What it does |
   | --- | --- |
   | Home / saver fade the original way | both fades start at once, with no waiting for the first photo or for the TV to paint, and the photos are freed straight after closing (the way it worked before the smoothing fix); for comparing on a TV |
   | photo changes the original way | a photo is shown as soon as it loads (no waiting for the TV to decode it), the hidden photo is kept instead of released, and the plain picture is used instead of the canvas; the way photos changed before this work |
   | cap the drifting layer | a tall (4:3) photo's layer is as small as a 16:9 one's (only the drift range as margin; the photo is cropped a little more), so it stays a plain picture below the canvas threshold |
   | picture movement the original way | the smooth CSS drift on the plain picture at the original speed (30% faster than now); overrides the canvas and the whole-pixel switch |
   | canvas for every photo | draw all photos on the canvas, portrait too (by default only landscape pictures whose drifting layer is over 2.8 megapixels use it, which includes 4:3 photos but not 16:9 ones; portrait always stays a plain picture, its edges blend better) |
   | never use the canvas | the plain `<img>` for every photo, however big |
   | canvas at twice the resolution | the canvas drawn at 2x so fine detail pulses less as the picture moves by fractions of a pixel; about 4x the memory and slower to draw (the log says how long: `Screen saver canvas: … drawn in N ms`) |
   | canvas at three times the resolution | 3x: closest to a still picture, but about 86 MB per layer and slower to draw |
   | canvas, very slightly softened | 2x with about half a pixel of blur; less pulsing, a little less sharp. Alone it implies 2x; with the 3x switch it is 3x + soft |
   | drift in whole pixels (timer) | moves the picture by a timer in whole pixels instead of a CSS transition that lands on fractional pixels (removes the lines, but ticks) |
   | no backface-visibility | `backface-visibility: hidden` on the photo layers |
   | no will-change layers | the permanent GPU layer hint on the photo layers |
   | ignore EXIF orientation | the rotation pass for photos that carry an orientation tag |
   | no overscan margin (landscape) | the 2112×1188 oversized layer (the drift then shows dark edges) |
   | portrait: hard cut, no fade | the 2-second opacity fade on portrait photos |

4. Report which switch (or setting) made the lines stop, and a few `Screen saver photo:` lines for
   photos that did and did not show them. **Reset all** turns every switch off.

The switches only change CSS and apply the next time the saver opens; the open saver writes
`Screen saver render test: …` to the log so a log always says which variant was running.
