# Screen saver: drawing photos on a canvas

Some TVs show thin lines or squares that move while the screen saver's picture drifts. The cause is
the picture sitting on fractional pixels while it moves: a big layer drawn in tiles can show tile
seams there. It depends on the TV's graphics chip and showed on 1080p and 4:3 photos alike, and
capping the layer size did not remove it.

## What the saver does

Photos are drawn on a **canvas**, which the TV composites as a single texture with no tile edges, so
the picture moves smoothly without the lines. It is the same picture quality as the plain `<img>`
(measured against a high-quality scale of a 4K source: identical sharpness at 1x), costs about 10 MB
and a few milliseconds per photo, and falls back to the plain picture by itself if a TV cannot make a
canvas or a draw takes longer than 400 ms.

- **Portrait photos** are zoomed by the drift, so their canvas is drawn at the size of the largest
  zoom (as far as the photo has pixels). Drawn at 1x and stretched, the picture and its edges looked
  scaled.
- Their **left and right edges fade out over 4 px** into the blurred fill. A hard edge moving past
  whole pixels ticks on the TV; a soft one blends in.
- The Home to saver fade waits until the saver's first photo is drawn and the TV has painted, and
  fades the saver as one surface above Home, so the heavy work does not land in the middle of the fade.

## If a TV has trouble with the canvas

Open **Settings → Advanced → Lab** and switch **plain picture instead of the canvas** on (OK toggles
it; the row shows ON or off). It applies the next time the saver opens, and the saver logs
`Screen saver render test: canvas-off` so a log says which way it ran. **Saver render test: reset
all** turns it off again.

Lab also logs every photo (`Screen saver photo: 1920x1080 landscape jpg bing …`) and every canvas
draw (`Screen saver canvas: 2112x1188 drawn in 3 ms`), which is what to send when a photo shows
an artefact.

Two existing settings help to narrow down a problem (Settings → Background & Screen saver → Screen saver):

- **Drift: Off** removes the slow movement. If the lines go, they come from moving a big layer.
- **Blur fill: Off** removes the blurred side fill on portrait photos.
