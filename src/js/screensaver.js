/*
 * Screen saver: photos with a slow zoom, a clock and a caption, after a stretch with no input
 * on Home.
 *
 * Remote (legend on-screen):
 *   Up/Down  Live source among all configured providers (+ Mix when 2+)
 *   Right    next photo (Rotate / Live)
 *   Left     next music track
 *   OK       play / pause music
 *   Back     exit (chrome hidden or black: first key only reveals / wakes)
 *
 * Caption, music, and legend (tap / hold) fade after idle; the clock fades five seconds later.
 * While chrome is off, a new photo peeks its caption and a new track/station peeks
 * now-playing for a short flash (not the full Hide-text wait), then fade again. The clock
 * drifts horizontally at its own speed and range, sharing only the photo's direction.
 * Revealing/hiding chrome does not reposition it or change the photo or track.
 *
 * Adapted from a design mockup rather than ported from it. The mockup's backdrop was nine
 * radial-gradients over a linear-gradient — the exact shape the Lab render probe measured at
 * 4.6 fps with 88 of 90 frames dropped (see the header of css/style.css). Here a photo fills
 * that role, the one gradient left is static and painted once, and everything that moves does
 * so through `transform` and `opacity`, which the compositor animates with no JavaScript per
 * frame. The poll below ticks once a second and only decides what is due.
 *
 * The photo drifts and eventually fades to black. Clock motion is independent of chrome
 * visibility and pauses at its own boundary until the photo's direction reverses.
 */
(function () {
    'use strict';

    var $ = UI.$;

    var DELAYS = [
        { key: '3m', label: '3 min', ms: 3 * 60 * 1000 },
        { key: '5m', label: '5 min', ms: 5 * 60 * 1000 },
        { key: '10m', label: '10 min', ms: 10 * 60 * 1000 },
        { key: '15m', label: '15 min', ms: 15 * 60 * 1000 }
    ];

    // The design asks for a photo change every 60-90 s; these are the ends and the middle.
    var PHOTO_EVERY = [
        { key: '60s', label: '60 s', ms: 60 * 1000 },
        { key: '75s', label: '75 s', ms: 75 * 1000 },
        { key: '90s', label: '90 s', ms: 90 * 1000 }
    ];

    var DARK_AFTER = [
        { key: '5m', label: '5 min', ms: 5 * 60 * 1000 },
        { key: '10m', label: '10 min', ms: 10 * 60 * 1000 },
        { key: '15m', label: '15 min', ms: 15 * 60 * 1000 },
        { key: '30m', label: '30 min', ms: 30 * 60 * 1000 },
        { key: '1h', label: '1 hour', ms: 60 * 60 * 1000 },
        { key: '2h', label: '2 hours', ms: 2 * 60 * 60 * 1000 },
        { key: 'never', label: 'Never', ms: 0 }
    ];

    // Caption / music / legend idle fade (clock stays).
    var CHROME_HIDE = [
        { key: '10s', label: '10 s', ms: 10 * 1000 },
        { key: '20s', label: '20 s', ms: 20 * 1000 },
        { key: '30s', label: '30 s', ms: 30 * 1000 },
        { key: '1m', label: '1 min', ms: 60 * 1000 },
        { key: 'never', label: 'Never', ms: 0 }
    ];

    // Photo / music peeks while chrome is off — short flash, capped by Hide text.
    var PEEK_MS = 10 * 1000;

    /*
     * The photo drifts rather than zooms. A zoom changes the layer's raster scale, and this
     * engine re-rasterises a scaled 1920x1080 layer in visible steps instead of compositing it
     * smoothly. A translate leaves the raster alone. Drift distance is derived from each photo's
     * size vs the 1920×1080 stage; only speed is user-tunable.
     */
    var VIEW_W = PanMath.VIEW_W;
    var VIEW_H = PanMath.VIEW_H;
    var PAN_SPEEDS = [
        // Each leg lasts the photo interval times this factor.
        { key: 'slow', label: 'Slow', factor: 1.7 },
        { key: 'normal', label: 'Normal', factor: 1.25 },
        { key: 'fast', label: 'Fast', factor: 0.5 }
    ];
    // Portrait zoom legs run slower than landscape pan (factor > 1).
    var ZOOM_LEG_FACTOR = 1.6;
    var HELD_LEG_MS = 90 * 1000;    // one leg of the drift when a single photo is held
    var FADE_MS = 2000;             // crossfade, also set as the default in the stylesheet
    var CANVAS_TEXTURE_SETTLE_MS = 250; // safe fallback for TVs with a slow or uncertain compositor
    var CANVAS_TEXTURE_FAST_SETTLE_MS = 200; // shave a little wait only after stable quick paint frames
    var PORTRAIT_FADE_MIN_MS = 1700;
    var PORTRAIT_FADE_MAX_MS = 2300; // 2 s median; add gentle variation only between portrait photos
    var CLOCK_FADE_MS = 900;
    // Lab (Settings -> Advanced -> Lab): a switch for a TV that has trouble with the canvas.
    var RENDER_TEST = [
        ['canvas-off', 'plain picture instead of the canvas (use this if the canvas gives problems)']
    ];
    var SLOW_DRAW_MS = 400;         // a canvas draw slower than this switches to the plain picture
    var EDGE_FEATHER_PX = 4;        // portrait canvas: the left / right edge fades over this many pixels, because a hard edge zooming past whole pixels ticks
    // Photos drift in a large tiled layer that shows moving lines on the TV, whatever the photo's
    // size, so they are drawn on a canvas (portrait ones at the size of their largest zoom).
    var canvasMode = false;         // set when the saver opens, so one open never mixes the two ways
    var DECODE_MAX_MS = 1500;       // never hold a photo change longer than this waiting for a decode
    var PRIME_MS = 50;              // fallback wait for a paint when requestAnimationFrame is missing
    var PAINT_WAIT_MAX_MS = 800;   // the opening fade waits this long at most for the first photo
    var CLOCK_FADE_DELAY_MS = 5000;
    var POLL_MS = 1000;
    var FALLBACK_DRIFT = PanMath.FALLBACK_DRIFT;

    var open = false;
    var returnTo = 'home';
    var transitionTimer = 0;
    var transitionDone = null;
    var firstPhotoCb = null;
    var instantFirst = false;       // the first photo after opening shows at once, not after a fade
    var lastInput = Date.now();
    var layers = [];
    var front = 0;              // which of the two photo layers is showing
    var failStreak = 0;        // photos in a row that would not load; stops a run of bad ones
    var photoToken = 0;
    var photoIndex = 0;
    var openedAt = 0;
    var nextPhotoAt = 0;
    var captionText = '';
    var nextPanAt = 0;
    var panSign = 1;            // flipped on each leg, so the drift alternates direction
    var lastClockText = '';
    var dark = false;
    var screenIsOff = false;    // the TV's screen was switched off through Vetro while the saver was black
    var chromeHidden = false;   // caption/music/legend faded; clock stays; next key reveals chrome
    var lastChromeAt = 0;       // last time chrome was shown or touched
    var captionPeekTimer = 0;   // brief description-only reveal while chrome-off
    var musicPeekTimer = 0;     // brief now-playing reveal on song/station change
    var clockFadeTimer = 0;     // clock fades after chrome has been hidden for five seconds
    var advancing = false;      // one in-flight live takeNext (timer or remote)
    var shownKey = '';          // live polish may update caption after the photo is up
    var providerFlashTimer = 0;
    var captionSub = '';
    var lastMusicSig = '';
    var lastMusicLine = '';

    function prefs() { return Prefs.get().screensaver; }

    function panOn() { return prefs().pan !== false; }

    function blurOn() { return prefs().blur !== false; }

    function durationLabel(ms) {
        if (ms % (60 * 60 * 1000) === 0) {
            var hours = ms / (60 * 60 * 1000);
            return hours + (hours === 1 ? ' hour' : ' hours');
        }
        if (ms % (60 * 1000) === 0) return (ms / (60 * 1000)) + ' min';
        return Math.round(ms / 1000) + ' s';
    }

    function option(list, key, fallback) {
        var found = list.find(function (o) { return o.key === key; });
        if (found) return found;
        var custom = String(key || '').match(/^custom:(\d+)$/);
        if (custom && Number(custom[1]) > 0) {
            var ms = Number(custom[1]);
            return { key: key, label: durationLabel(ms), ms: ms };
        }
        return list.find(function (o) { return o.key === fallback; });
    }

    function delay() { return option(DELAYS, prefs().delay, '5m'); }
    function photoEvery() { return option(PHOTO_EVERY, prefs().photoEvery, '75s'); }
    function darkAfter() { return option(DARK_AFTER, prefs().dark, '15m'); }
    function chromeHide() { return option(CHROME_HIDE, prefs().chromeHide, '20s'); }

    function clockFades() { return prefs().clock !== 'keep'; }

    // Peek shorter than Hide text when that wait is long; never longer than Hide text.
    function peekMs() {
        var hide = chromeHide().ms;
        if (!hide) return PEEK_MS;
        return Math.min(PEEK_MS, hide);
    }
    function panSpeed() { return option(PAN_SPEEDS, prefs().panSpeed, 'normal'); }

    function driftOf(layer) {
        return (layer && layer._drift) || FALLBACK_DRIFT;
    }

    var computeDrift = PanMath.computeDrift;

    function applyLayerPad(layer, drift, contain) {
        if (contain) {
            layer.style.top = '';
            layer.style.left = '';
            layer.style.width = '';
            layer.style.height = '';
            return;
        }
        var padX = drift.padX || 96;
        var padY = drift.padY || 54;
        layer.style.top = (-padY) + 'px';
        layer.style.left = (-padX) + 'px';
        layer.style.width = (VIEW_W + 2 * padX) + 'px';
        layer.style.height = (VIEW_H + 2 * padY) + 'px';
    }

    // ---------- Photos

    function rotating() {
        var p = Prefs.get().wallpaper;
        if (p.mode === 'live') {
            // Photos rotate only when Rotate is On; other Live providers always rotate.
            return !!window.LiveWallpaper && (p.liveProvider !== 'photos' || p.rotateOn === true);
        }
        return p.mode === 'rotate' && Wallpaper.list().length > 1;
    }

    // Active catalog only (live pool or bundled rotate) — never sneak in shipped stills during Live/Mix.
    function playlist() {
        return Wallpaper.list();
    }

    // Right / timer only cycle in Rotate or Live. A held single Photo must stay put
    // (Wallpaper.list() is the full bundled set in that mode — do not walk it).
    function canAdvance() {
        var mode = Prefs.get().wallpaper.mode;
        if (mode === 'live') return !!window.LiveWallpaper;
        if (mode === 'rotate') return playlist().length > 1;
        return false;
    }

    /*
     * Shared picture stream (Background mode / liveKey / photo). Saver owns pan presentation.
     * On exit the leg is frozen at its exact pose (see pose()/legU()) and kept for the same key;
     * reopening that key continues the same leg with the remaining time.
     */
    function photoAt(i) {
        var p = Prefs.get().wallpaper;
        if (p.mode === 'off') return null;
        var list = playlist();
        if (!list.length) return null;
        if (p.mode === 'rotate' || p.mode === 'live') {
            return list[((i % list.length) + list.length) % list.length];
        }
        return Wallpaper.find(p.mode === 'live' ? p.liveKey : p.photo);
    }

    // Continue from whatever is already on Home, so opening the screen saver is not a jump cut.
    function startIndex() {
        var p = Prefs.get().wallpaper;
        var key = p.mode === 'live' ? p.liveKey : p.photo;
        var list = playlist();
        var i = list.findIndex(function (w) { return w.key === key; });
        return i < 0 ? 0 : i;
    }

    // How long one leg lasts: photo interval (or held-photo default), scaled by Drift speed.
    function legMs() {
        var base = rotating() ? photoEvery().ms : HELD_LEG_MS;
        return Math.max(8 * 1000, Math.round(base * panSpeed().factor));
    }

    function retimePanLeg(flipMs, animMs, speedFactor) {
        return PanMath.retimeLeg(flipMs, animMs, speedFactor, panSpeed().factor);
    }

    /*
     * Every pose is one number u in [-1, 1]: landscape moves from corner(-1) to corner(+1);
     * portrait goes from focus-in (-1) to zoomed out (+1). The timing is linear, so a pose at
     * any moment is a plain lerp and can be written back without reading computed styles.
     * Portrait never nudges vertically — that opened top/bottom gaps where blur leaked through.
     */
    function pose(layer, u) {
        return PanMath.poseTransform(driftOf(layer), layer.classList.contains('contain'), u);
    }

    function sharpEl(layer) {
        return layer.querySelector(layer.classList.contains('ss-canvas') ? '.ss-photo-canvas' : '.ss-photo-img');
    }

    // Canvas mode: the photo is drawn once onto a canvas, which the TV composites as a single
    // texture. A large <img> layer is drawn in tiles, and at fractional drift positions the tile
    // edges can show as moving lines; a canvas has no tile edges.
    function photoCanvas(layer) {
        var cv = layer.querySelector('.ss-photo-canvas');
        if (!cv) {
            cv = document.createElement('canvas');
            cv.className = 'ss-photo-canvas';
            layer.appendChild(cv);
        }
        return cv;
    }

    function drawPhoto(layer, img, ow, oh, contain) {
        var w = contain ? VIEW_W : (parseInt(layer.style.width, 10) || VIEW_W);
        var h = contain ? VIEW_H : (parseInt(layer.style.height, 10) || VIEW_H);
        var cv = photoCanvas(layer);
        if (!cv.getContext) throw new Error('no canvas');
        // Same fit as the <img> it replaces: cover for landscape, contain for portrait, centred.
        var scale = contain ? Math.min(w / ow, h / oh) : Math.max(w / ow, h / oh);
        var dw = ow * scale;
        var dh = oh * scale;
        if (contain) {
            // Portrait: the canvas is only the photo, centred, not the whole screen (about 60% less
            // memory). It zooms about its own centre, which is the screen centre either way.
            cv.style.left = ((w - dw) / 2) + 'px';
            cv.style.top = ((h - dh) / 2) + 'px';
            cv.style.width = dw + 'px';
            cv.style.height = dh + 'px';
        } else {
            cv.style.left = cv.style.top = cv.style.width = cv.style.height = '';
        }
        // A portrait photo is zoomed by the drift (up to drift.zoom), so its bitmap is drawn at that
        // size (as far as the photo has pixels): the TV then only ever shrinks it. Drawn at 1x and
        // stretched, the picture and its edges looked scaled.
        var factor = 1;
        if (contain) {
            var zoomMax = (layer._drift && layer._drift.zoom) || 1;
            factor = Math.max(factor, Math.min(zoomMax, 1 / scale));
        }
        cv.width = Math.round((contain ? dw : w) * factor);
        cv.height = Math.round((contain ? dh : h) * factor);
        var g = cv.getContext('2d');
        if (!g) throw new Error('no 2d context');
        g.imageSmoothingQuality = 'high';
        if (!contain) {
            g.drawImage(img, (cv.width - dw * factor) / 2, (cv.height - dh * factor) / 2,
                dw * factor, dh * factor);
            return;
        }
        g.drawImage(img, 0, 0, cv.width, cv.height);
        // Fade the left and right edges to transparent so they blend into the blurred fill.
        var fw = Math.min(cv.width / 4, EDGE_FEATHER_PX * factor);
        g.globalCompositeOperation = 'destination-out';
        var lg = g.createLinearGradient(0, 0, fw, 0);
        lg.addColorStop(0, 'rgba(0,0,0,1)');
        lg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = lg;
        g.fillRect(0, 0, fw, cv.height);
        var rg = g.createLinearGradient(cv.width, 0, cv.width - fw, 0);
        rg.addColorStop(0, 'rgba(0,0,0,1)');
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = rg;
        g.fillRect(cv.width - fw, 0, fw, cv.height);
        g.globalCompositeOperation = 'source-over';
    }

    // The canvas is an optimisation of how the photo is drawn, never a requirement: if a TV cannot
    // make one, fall back to the plain <img> for the rest of this open.
    function canvasFallback(reason) {
        canvasMode = false;
        DevLog.log('Screen saver canvas: ' + reason + '; using the plain picture instead');
    }

    function releaseCanvas(layer) {
        var cv = layer.querySelector('.ss-photo-canvas');
        if (cv) {
            cv.width = 0;
            cv.height = 0;
        }
    }

    // Writes a pose with no transition. Landscape moves the layer, portrait moves the sharp img.
    function applyPose(layer, u) {
        var sharp = sharpEl(layer);
        layer.style.transition = 'none';
        if (layer.classList.contains('contain')) {
            layer.style.transform = 'none';
            if (sharp) {
                sharp.style.transition = 'none';
                sharp.style.transform = pose(layer, u);
            }
        } else {
            if (sharp) {
                sharp.style.transition = 'none';
                sharp.style.transform = 'translate3d(0,0,0)';
            }
            layer.style.transform = pose(layer, u);
        }
        void layer.offsetWidth;
    }

    // Where the layer is right now along its leg; the leg itself is the only source of truth.
    var legU = PanMath.legU;

    /*
     * Place a layer at the start of its drift with no animation. The suppression has to be
     * inline rather than a class, because startPan sets `transition` inline and an inline
     * declaration beats a class rule.
     * Contain (live): layer + blur stay fixed. Landscape nudges; portrait focus-zooms.
     */
    function resetPan(layer, sign) {
        var sharp = sharpEl(layer);
        layer._leg = null;
        layer._frozen = null;
        if (!panOn()) {
            layer.style.transition = 'none';
            layer.style.transform = layer.classList.contains('contain') ? 'none' : 'translate3d(0,0,0)';
            if (sharp) {
                sharp.style.transition = 'none';
                sharp.style.transform = 'translate3d(0,0,0)';
                void sharp.offsetWidth;
            } else {
                void layer.offsetWidth;
            }
            return;
        }
        applyPose(layer, sign);
    }

    /*
     * The drift is one CSS transition per leg: set once, run by the compositor, no JavaScript
     * per frame. Duration follows Screen saver → photo every (or the held-photo leg), scaled by
     * Drift speed. Drift Off parks the photo centred (no pan / portrait zoom).
     */
    function startPan() {
        if (!panOn() || paused) {
            nextPanAt = 0;
            var layer0 = layers[front];
            var sharp0 = sharpEl(layer0);
            layer0.style.transition = 'opacity ' + FADE_MS + 'ms linear';
            layer0.style.transform = layer0.classList.contains('contain') ? 'none' : 'translate3d(0,0,0)';
            if (sharp0) {
                sharp0.style.transition = 'none';
                sharp0.style.transform = 'translate3d(0,0,0)';
            }
            syncClockDrift();
            return;
        }
        var from = currentU();
        panSign = -panSign;
        runPanLeg(legMs(), from);
    }

    // Where the front layer is now: mid-leg if a leg is running, otherwise the corner it rests at.
    function currentU() {
        var layer = layers[front];
        if (layer && layer._leg) return legU(layer._leg, Date.now());
        return panSign;
    }

    // Independent position and speed; only the photo's horizontal direction is shared.
    var CLOCK_DRIFT_MAX = 48;
    var CLOCK_DRIFT_PX_PER_SECOND = 2;
    function clockTarget(layer, fromU, toU, currentX) {
        var d = driftOf(layer);
        var direction = (toU - fromU) * (layer.classList.contains('contain')
            ? (d.containX || 0) / 2
            : (d.coverX || 0));
        if (!direction) return currentX;
        return direction > 0 ? CLOCK_DRIFT_MAX : -CLOCK_DRIFT_MAX;
    }

    function clockTravelMs(fromX, toX) {
        return Math.round(Math.abs(toX - fromX) / CLOCK_DRIFT_PX_PER_SECOND * 1000);
    }

    var clockLeg = null;

    function clockPosition() {
        if (!clockLeg) return null;
        var t = clockLeg.dur > 0
            ? Math.max(0, Math.min(1, (Date.now() - clockLeg.start) / clockLeg.dur))
            : 1;
        return clockLeg.from + (clockLeg.to - clockLeg.from) * t;
    }

    function setClockTransition(el, transform) {
        el.style.transition = 'transform ' + transform + ', opacity ' + CLOCK_FADE_MS + 'ms linear';
    }

    function clockHome() {
        clockLeg = null;
        var el = $('ss-clock');
        if (!el) return;
        var transform = el.style.transform;
        if (el.style.transition === 'transform 0ms linear, opacity 900ms linear' &&
                (transform === 'translate3d(0px, 0px, 0px)' || transform === 'translate3d(0,0,0)')) return;
        setClockTransition(el, '0ms linear');
        el.style.transform = 'translate3d(0,0,0)';
        // No flush needed until a new animated leg is started by syncClockDrift.
    }

    // Chrome visibility never changes clock motion. A photo leg supplies direction only;
    // pause/dark freezes the clock at its own current pose.
    function syncClockDrift(opts) {
        opts = opts || {};
        var el = $('ss-clock');
        if (!el) return;
        if (!open) {
            clockHome();
            return;
        }
        var layer = layers && layers[front];
        if (!layer) {
            clockHome();
            return;
        }
        var fromU = opts.fromU;
        var toU = opts.toU != null ? opts.toU : currentU();
        var anim = opts.animMs || 0;
        var currentX = clockPosition();
        if (anim > 0 && fromU != null && panOn() && !dark) {
            var fromX = currentX != null ? currentX : 0;
            var toX = clockTarget(layer, fromU, toU, fromX);
            var travelMs = clockTravelMs(fromX, toX);
            el.style.transition = 'none';
            el.style.transform = 'translate3d(' + fromX + 'px,0,0)';
            void el.offsetWidth;
            setClockTransition(el, (travelMs > 0 ? travelMs : 0) + 'ms linear');
            el.style.transform = 'translate3d(' + toX + 'px,0,0)';
            clockLeg = { from: fromX, to: toX, start: Date.now(), dur: travelMs };
            return;
        }
        var parkedX = currentX != null ? currentX : 0;
        setClockTransition(el, '0ms linear');
        el.style.transform = 'translate3d(' + parkedX + 'px,0,0)';
        clockLeg = { from: parkedX, to: parkedX, start: Date.now(), dur: 0 };
    }

    // Animate from fromU toward the corner/zoom for panSign. flipMs is when the next leg
    // starts; animMs is how long this leg's transition runs (portrait zoom runs longer).
    function runPanLeg(flipMs, fromU, animMs) {
        var layer = layers[front];
        var sharp = sharpEl(layer);
        if (!panOn() || !layer) {
            nextPanAt = 0;
            syncClockDrift();
            return;
        }
        var now = Date.now();
        var contain = layer.classList.contains('contain');
        var flip = Math.max(800, flipMs || legMs());
        // Slow portrait zoom: stretch the schedule unless resume passed an explicit anim.
        if (contain && animMs == null) flip = Math.round(flip * ZOOM_LEG_FACTOR);
        nextPanAt = now + flip;
        var anim = Math.max(800, animMs != null ? animMs : flip);
        layer._leg = { from: fromU, to: panSign, start: now, dur: anim, speedFactor: panSpeed().factor };
        // Opacity and transform on separate transitions — combining them on Tizen caused scan lines.
        if (contain) {
            layer.style.transition = 'opacity ' + FADE_MS + 'ms linear';
            layer.style.transform = 'none';
            if (sharp) {
                // Pin the start pose, then transition — otherwise some Tizen builds skip the zoom.
                sharp.style.transition = 'none';
                sharp.style.transform = pose(layer, fromU);
                void sharp.offsetWidth;
                sharp.style.transition = 'transform ' + anim + 'ms linear';
                sharp.style.transform = pose(layer, panSign);
            }
            syncClockDrift({ fromU: fromU, toU: panSign, animMs: anim });
            return;
        }
        layer.style.transition = 'transform ' + anim + 'ms linear';
        layer.style.transform = pose(layer, panSign);
        syncClockDrift({ fromU: fromU, toU: panSign, animMs: anim });
    }

    // Logical mid-leg pose for the current photo (same key → restore + continue).
    var panResume = null;

    function clearPanResume() { panResume = null; }

    // After freezePan(): the frozen leg is already in animator terms, so just keep it.
    function capturePanResume(key) {
        clearPanResume();
        if (!key || !panOn() || !layers || !layers.length) return;
        var layer = layers[front];
        var fz = layer && layer._frozen;
        if (!fz) return;
        panResume = {
            key: key,
            u: fz.u,
            toU: fz.toU,
            flipIn: fz.flipIn,
            animIn: fz.animIn,
            speedFactor: fz.speedFactor,
            portrait: layer.classList.contains('contain')
        };
    }

    // Lets a frozen leg carry on from where it stopped; a leg that already ended starts the next.
    function continueFrozen(layer, fz) {
        applyPose(layer, fz.u);
        panSign = fz.toU;
        if (fz.flipIn > 0) {
            var timing = retimePanLeg(fz.flipIn, fz.animIn, fz.speedFactor);
            runPanLeg(timing.flipMs, fz.u, timing.animMs);
        } else startPan();
    }

    // Same photo after Home: continue the frozen leg rather than resetting to a corner.
    function resumePanFromFreeze(resume) {
        if (!resume || !panOn()) return false;
        var layer = layers[front];
        if (!layer) return false;
        if (layer.classList.contains('contain') !== resume.portrait) return false;
        continueFrozen(layer, resume);
        return true;
    }


    /*
     * The incoming photo is decoded on the hidden layer before anything fades, so a slow decode
     * cannot show as a flash of empty background. A token abandons a decode that finishes after
     * the next change, or after the screen saver has closed.
     */
    var photoUrls = PhotoUtil.photoUrls;
    var orientedSize = PhotoUtil.orientedSize;

    // Wait until the TV has decoded the picture. Without it a big layer becomes visible and starts
    // to drift while its tiles are still being drawn, which shows as moving squares and lines.
    function whenDecoded(img, done) {
        var called = false;
        function go() {
            if (called) return;
            called = true;
            clearTimeout(timer);
            done();
        }
        var timer = setTimeout(go, DECODE_MAX_MS);
        if (img && typeof img.decode === 'function') {
            try {
                img.decode().then(go, go);
                return;
            } catch (e) { /* fall through to showing it now */ }
        }
        go();
    }

    function photoFadeMs(portrait, first) {
        if (!portrait || first) return FADE_MS;
        return Math.round(PORTRAIT_FADE_MIN_MS +
            Math.random() * (PORTRAIT_FADE_MAX_MS - PORTRAIT_FADE_MIN_MS));
    }

    function setOpacityFade(el, duration) {
        if (!el || !el.style) return;
        var transitions = String(el.style.transition || '').split(',').map(function (item) {
            return item.trim();
        }).filter(function (item) {
            return item && item !== 'none' && !/^opacity(?:\s|$)/.test(item);
        });
        transitions.push('opacity ' + duration + 'ms linear');
        el.style.transition = transitions.join(', ');
    }

    // Wait for a layer image and its decode before revealing it. Portrait side fill may use a
    // thumbnail first, then the full photo as a fallback; neither starts the fade until ready.
    function waitForLayerImage(image, url, fallback, done) {
        var finished = false;
        function finish() {
            if (finished) return;
            finished = true;
            image.onload = null;
            image.onerror = null;
            if (image.complete && image.naturalWidth) whenDecoded(image, done);
            else done();
        }
        image.onload = finish;
        image.onerror = function () {
            if (fallback && image.getAttribute('src') !== fallback) {
                image.src = fallback;
                return;
            }
            finish();
        };
        image.src = url;
        if (image.complete && image.naturalWidth) finish();
    }

    // The hidden layer keeps its drift animation and its decoded picture until they are dropped,
    // which costs memory and compositor work on a 2 GB TV for nothing.
    function releaseHidden(layer, fadeMs) {
        clearTimeout(layer._release);
        layer._release = setTimeout(function () {
            layer._release = 0;
            if (!open || layers[front] === layer) return;
            var sharp = sharpEl(layer);
            layer.style.transition = 'none';
            layer.style.transform = layer.classList.contains('contain') ? 'none' : 'translate3d(0,0,0)';
            if (sharp) {
                sharp.style.transition = 'none';
                sharp.style.transform = 'translate3d(0,0,0)';
            }
            layer._leg = null;
            layer._frozen = null;
            releaseCanvas(layer);
            var imgEl = layer.querySelector('.ss-photo-img');
            if (imgEl) imgEl.removeAttribute('src');
            var blurImgs = layer.querySelectorAll('.ss-photo-blur');
            var bi;
            for (bi = 0; bi < blurImgs.length; bi++) {
                blurImgs[bi].onerror = null;
                blurImgs[bi].removeAttribute('src');
            }
        }, (fadeMs == null ? FADE_MS : fadeMs) + 200);
    }

    // File type for the Lab log. Some hosts keep the extension in the query string.
    function photoKind(url) {
        var m = String(url || '').match(/\.(jpe?g|png|webp|avif|gif|bmp|heic)(?=$|[?&#])/i);
        return m ? m[1].toLowerCase() : 'image';
    }

    function renderTestOn() {
        var on = prefs().renderTest;
        if (!Array.isArray(on)) return [];
        return RENDER_TEST.map(function (pair) { return pair[0]; }).filter(function (flag) {
            return on.indexOf(flag) >= 0;
        });
    }

    function applyRenderTest() {
        var root = $('screensaver');
        if (!root) return;
        RENDER_TEST.forEach(function (pair) { root.classList.remove('rt-' + pair[0]); });
        var on = renderTestOn();
        // The canvas is the default: it has no tile edges, so the picture can drift smoothly without
        // the moving lines a tiled <img> layer shows on some TVs, and it is the same picture quality.
        canvasMode = on.indexOf('canvas-off') < 0;
        on.forEach(function (flag) { root.classList.add('rt-' + flag); });
        if (on.length) DevLog.log('Screen saver render test: ' + on.join(', '));
    }

    function setRenderTest(flag, enabled) {
        var on = renderTestOn().filter(function (f) { return f !== flag; });
        if (enabled) on.push(flag);
        prefs().renderTest = on;
        Prefs.save();
    }

    function renderTestActions() {
        var actions = RENDER_TEST.map(function (pair) {
            function label() {
                return 'Saver render test: ' + pair[1] + ' \u2014 ' + (renderTestOn().indexOf(pair[0]) >= 0 ? 'ON' : 'off');
            }
            return {
                label: label(),
                run: function (el) {
                    var enable = renderTestOn().indexOf(pair[0]) < 0;
                    setRenderTest(pair[0], enable);
                    DevLog.log('Saver render test: ' + pair[1] + ' ' + (enable ? 'on' : 'off') +
                        ' (applies the next time the saver opens)');
                    if (el) el.textContent = label();
                }
            };
        });
        return actions;
    }

    function showPhoto(w) {
        var token = ++photoToken;
        // Cancel a nearly invisible canvas that was being primed for a superseded photo.
        var pendingLayer = layers[1 - front];
        if (pendingLayer) pendingLayer.style.opacity = '0';
        if (!w) {
            layers[0].style.opacity = '0';
            layers[1].style.opacity = '0';
            nextPanAt = 0;
            firstPhotoReady();
            return;
        }
        applyTone(w.thumb || w.file, token);
        var swapped = false;
        var urls = photoUrls(w);
        var ui = 0;
        var swap = function (url, ow, oh) {
            if (swapped || token !== photoToken || !open) return;
            swapped = true;
            // Cached entries may predate the preference or have no orientation metadata.
            // Check the decoded dimensions before painting, using the same setting as Home.
            if (oh > ow && !PhotoUtil.allowPortrait()) {
                DevLog.log('Screen saver skipped portrait: ' + w.key);
                if (window.LiveHistory) LiveHistory.markFailed(w);
                failStreak++;
                if (failStreak <= 5) {
                    setTimeout(function () {
                        if (open && token === photoToken && !advancePhoto(true) && firstPhotoCb) close();
                    }, 0);
                } else if (firstPhotoCb) close();
                return;
            }
            failStreak = 0;
            var back = layers[1 - front];
            var old = layers[front];
            clearTimeout(back._release);
            back._release = 0;
            var imgEl = back.querySelector('.ss-photo-img');
            var blurImgs = back.querySelectorAll('.ss-photo-blur');
            // Portrait = taller than wide after EXIF orientation. Full stage height + side
            // pillars (blur fill when On) + focus zoom. Landscape: cover + pan.
            var portrait = !!(ow && oh && oh > ow);
            DevLog.log('Screen saver photo: ' + ow + 'x' + oh + (portrait ? ' portrait ' : ' landscape ') +
                photoKind(url) + ' ' + (w.source || 'local') + ' (~' + Math.round(ow * oh * 4 / 1048576) + ' MB decoded)');
            var contain = portrait;
            var wantBlur = contain && blurOn();
            back._drift = computeDrift(ow, oh, portrait);
            back._leg = null;
            back._frozen = null;
            applyLayerPad(back, back._drift, contain);
            back.classList.toggle('contain', contain);
            back.classList.toggle('portrait', portrait);
            back.classList.toggle('landscape', !portrait);
            back.classList.toggle('no-blur', contain && !wantBlur);
            var viaCanvas = false;
            var wantCanvas = canvasMode && ow && oh;
            back.classList.toggle('ss-canvas', !!wantCanvas);
            if (wantCanvas) {
                var drawStart = Date.now();
                try {
                    drawPhoto(back, img, ow, oh, contain);
                    viaCanvas = true;
                } catch (e) {
                    releaseCanvas(back);
                    back.classList.remove('ss-canvas');
                    canvasFallback('draw failed (' + (e && e.message ? e.message : e) + ')');
                }
                if (viaCanvas) {
                    if (imgEl) imgEl.removeAttribute('src');
                    var drawn = photoCanvas(back);
                    var took = Date.now() - drawStart;
                    DevLog.log('Screen saver canvas: ' + drawn.width + 'x' + drawn.height + ' drawn in ' + took + ' ms');
                    // Too slow for this TV: use the plain picture for the following photos.
                    if (took > SLOW_DRAW_MS) canvasFallback('slow (' + took + ' ms)');
                }
            }
            var layerWaits = [];
            if (!viaCanvas) {
                if (imgEl) {
                    layerWaits.push(function (done) { waitForLayerImage(imgEl, url, null, done); });
                } else {
                    back.style.backgroundImage = 'url("' + url + '")';
                }
            }
            var bi;
            for (bi = 0; bi < blurImgs.length; bi++) {
                (function (blurEl) {
                    // Wait for the side fill as well as the portrait. A thumbnail falls back to
                    // the decoded full photo, so the 4 px feather never fades in over bare black.
                    if (wantBlur) {
                        layerWaits.push(function (done) {
                            waitForLayerImage(blurEl, w.thumb || url, url, done);
                        });
                    } else {
                        blurEl.onload = null;
                        blurEl.onerror = null;
                        blurEl.removeAttribute('src');
                    }
                })(blurImgs[bi]);
            }
            var fadeMs = photoFadeMs(contain, instantFirst);
            function reveal() {
                if (!open || token !== photoToken) return;
                var resume = (panResume && w.key && panResume.key === w.key) ? panResume : null;
                if (resume) clearPanResume();
                front = 1 - front;
                if (!(resume && resumePanFromFreeze(resume))) {
                    // Placed at the corner startPan is about to drift away from, animation suppressed.
                    resetPan(back, panSign);
                    // Restores the transition before either property is given a new value, so the
                    // crossfade and the drift both animate instead of jumping.
                    startPan();
                }
                if (contain && !instantFirst) {
                    setOpacityFade(back, fadeMs);
                    setOpacityFade(old, fadeMs);
                }
                if (instantFirst && contain) {
                    // Portrait: no fade up from dark when the saver opens (landscape already has none).
                    var keepTransition = back.style.transition;
                    back.style.transition = 'none';
                    back.style.opacity = '1';
                    void back.offsetWidth;
                    back.style.transition = keepTransition;
                } else {
                    back.style.opacity = '1';
                }
                instantFirst = false;
                old.style.opacity = '0';
                releaseHidden(old, fadeMs);
                firstPhotoReady();
            }
            function revealPrepared() {
                if (!open || token !== photoToken) return;
                if ((viaCanvas || contain) && !instantFirst) {
                    // The decoded picture and side fill are ready. Prime the layer almost invisibly,
                    // then leave the current photo up while the TV uploads the new texture.
                    back.style.transition = 'none';
                    back.style.opacity = '0.01';
                    void back.offsetWidth;
                    afterPaint(function (paint) {
                        if (!open || token !== photoToken) return;
                        setTimeout(reveal, textureSettle(back, paint));
                    });
                } else {
                    reveal();
                }
            }
            if (!layerWaits.length) {
                revealPrepared();
            } else {
                var pendingLayers = layerWaits.length;
                layerWaits.forEach(function (wait) {
                    wait(function () {
                        pendingLayers--;
                        if (!pendingLayers) revealPrepared();
                    });
                });
            }
        };
        // EXIF re-measure is a second full decode — only needed for Immich / local pins.
        var needOrient = !w.remote || w.source === 'immich';
        var img = new Image();
        img.onload = function () {
            if (!needOrient) {
                whenDecoded(img, function () { swap(urls[ui], img.naturalWidth, img.naturalHeight); });
                return;
            }
            orientedSize(urls[ui], img, function (ow, oh) {
                whenDecoded(img, function () { swap(urls[ui], ow, oh); });
            });
        };
        img.onerror = function () {
            ui++;
            if (ui < urls.length) {
                img.src = urls[ui];
                return;
            }
            DevLog.log('Screen saver photo failed: ' + urls.join(' | '));
            if (window.LiveHistory) LiveHistory.markFailed(w);
            // Show the next photo rather than a black screen (give up after a run of failures).
            failStreak++;
            var nextStarted = failStreak <= 5 && advancePhoto(true);
            if (!nextStarted && firstPhotoCb) close();
        };
        img.src = urls[0];
        if (img.complete && img.naturalWidth) {
            if (!needOrient) {
                whenDecoded(img, function () { swap(urls[0], img.naturalWidth, img.naturalHeight); });
            } else {
                orientedSize(urls[0], img, function (ow, oh) {
                    whenDecoded(img, function () { swap(urls[0], ow, oh); });
                });
            }
        }
    }

    // ---------- Text tone

    // Text is white by default. Where the photo is bright behind the caption, the text switches
    // to dark. The brightness is read from a CORS-enabled copy of the image; a host without CORS
    // headers keeps the white default, and the photo itself is never affected.
    var TONE_W = 64;
    var TONE_H = 36;
    var SCRIM_KEEP = 0.5;        // share of the photo still visible under the caption scrim
    var DARK_TEXT_ABOVE = 0.38;  // relative luminance (after scrim) above which dark text reads better
    var toneCache = {};

    function linear(c) {
        c /= 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }

    function measureTone(url, done) {
        if (toneCache[url]) { done(toneCache[url]); return; }
        var img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = function () {
            var tone = 'white';
            try {
                var c = document.createElement('canvas');
                c.width = TONE_W;
                c.height = TONE_H;
                var ctx = c.getContext('2d');
                ctx.drawImage(img, 0, 0, TONE_W, TONE_H);
                // Bottom-left: where the caption sits.
                var w = Math.round(TONE_W * 0.4);
                var h = Math.round(TONE_H * 0.4);
                var data = ctx.getImageData(0, TONE_H - h, w, h).data;
                var sum = 0;
                for (var i = 0; i < data.length; i += 4) {
                    sum += 0.2126 * linear(data[i]) + 0.7152 * linear(data[i + 1]) + 0.0722 * linear(data[i + 2]);
                }
                var lum = SCRIM_KEEP * sum / (data.length / 4);
                tone = lum > DARK_TEXT_ABOVE ? 'dark' : 'white';
            } catch (e) {
                // Tainted canvas (no CORS on the host): keep the white default.
            }
            toneCache[url] = tone;
            done(tone);
        };
        img.onerror = function () { done('white'); };
        img.src = url;
    }

    function applyTone(url, token) {
        measureTone(url, function (tone) {
            if (token !== photoToken || !open) return;
            $('screensaver').classList.toggle('tone-dark', tone === 'dark');
        });
    }

    // ---------- Text

    // The design asks for "Wed 21 Oct"; Appearance.date is the long form Home uses.
    function shortDate(d) {
        try {
            var text = d.toLocaleDateString(Prefs.get().appearance.locale,
                { weekday: 'short', day: 'numeric', month: 'short' });
            return text.charAt(0).toUpperCase() + text.slice(1);
        } catch (e) {
            return d.toDateString();
        }
    }

    // Called every second, but only writes when the minute turns: repainting the clock text on
    // top of a drifting photo is work the compositor does not need.
    function updateClock() {
        var d = Appearance.now();
        var t = Appearance.time(d);
        var text = t.time + '|' + (t.suffix || '') + '|' + (Prefs.get().appearance.showDate ? '1' : '0');
        if (text === lastClockText) return;
        lastClockText = text;
        var main = $('ss-time-main');
        var suffix = $('ss-time-suffix');
        if (main) main.textContent = t.time;
        else $('ss-time').textContent = t.time + (t.suffix ? ' ' + t.suffix : '');
        if (suffix) {
            suffix.textContent = t.suffix || '';
            suffix.classList.toggle('hidden', !t.suffix);
        }
        $('ss-date').textContent = Prefs.get().appearance.showDate ? shortDate(d) : '';
        renderClockWeather();
    }

    function fillLine(el, text, animate, loop, force) {
        if (!el) return;
        if (window.Music && Music.fillMarquee) {
            Music.fillMarquee(el, text, !!animate, {
                loop: !!loop, force: !!force, honorHold: false
            });
        } else {
            el.textContent = text || '';
        }
    }

    // Clean caption text; keep full length — fillLine marquees overflow (no ellipsis).
    function cleanCaption(text) {
        return String(text || '').replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    }

    // "Provider - detail" on one line; either side alone if the other is empty.
    function metaLine(provider, detail) {
        provider = String(provider || '').trim();
        detail = String(detail || '').trim();
        if (provider && detail) return provider + ' - ' + detail;
        return provider || detail;
    }

    // Prefer the photo’s own source (Bing / NASA / …) so Mix captions are not “Mix - …”.
    function captionProvider(w) {
        if (w && w.source && w.source !== 'mix') return sourceLabel(w.source);
        return pictureMenuLabel();
    }

    function caption(w) {
        var detail = w ? cleanCaption(w.title || w.credit || '') : '';
        captionText = metaLine(captionProvider(w), detail);
        captionSub = w ? String(w.sub || '').replace(/\s+/g, ' ').trim() : '';
        // Keep provider details on a second marquee line; Hide text cuts both off together.
        fillLine($('ss-title'), captionText, true, false);
        fillLine($('ss-sub'), captionSub, !!captionSub, false);
        $('ss-caption').classList.toggle('has-sub', !!captionSub);
        $('ss-caption').classList.toggle('hidden', !captionText && !captionSub);
    }

    // Weather icon sits after the date under the clock (top strip stays unused).
    function renderWeatherTop() {
        var top = $('ss-weather-top');
        if (top) {
            top.classList.add('hidden');
            top.innerHTML = '';
        }
        renderClockWeather();
    }

    function renderClockWeather() {
        var row = $('ss-date-wx');
        var icon = $('ss-wx-icon');
        var temp = $('ss-wx-temp');
        if (!row || !icon) return;
        var w = window.Weather && Weather.current();
        if (!w || !w.icon) {
            row.classList.add('hidden');
            icon.innerHTML = '';
            if (temp) temp.textContent = '';
            return;
        }
        icon.innerHTML = w.icon;
        if (temp) temp.textContent = w.temp || '';
        row.classList.remove('hidden');
    }

    function musicReady() {
        return !!(window.Music && Music.usable && Music.usable());
    }

    function renderMusic(force) {
        // Music.onUpdate may pass state; only an explicit true requests a restart.
        force = force === true;
        var el = $('ss-music');
        if (!el) return;
        var show = musicReady();
        el.classList.toggle('hidden', !show);
        if (show) {
            var song = Music.current();
            var provider = Music.providerLabel ? Music.providerLabel() : '';
            // Full line: provider - station, or provider - track · artist.
            var detail = '';
            if (Music.isRadio && Music.isRadio()) {
                detail = (Music.sourceLabel && Music.sourceLabel()) || (song && song.title) || '';
                if (song && song.track) {
                    detail += ' · ' + [song.track.artist, song.track.title].filter(Boolean).join(' — ');
                }
            } else if (song) {
                detail = song.title || '';
                if (song.artist) detail = detail ? (detail + ' · ' + song.artist) : song.artist;
            } else {
                detail = 'Not playing';
            }
            var line = metaLine(provider, detail);
            var sig = 'play:' + line + (dark ? '|dark' : '');
            // Rebuild when text or dark state changes. Like Home, the line scrolls a few times
            // then rests; screensaver fading pauses it rather than running it invisibly.
            if (force || sig !== lastMusicSig) {
                var lineChanged = line !== lastMusicLine;
                lastMusicSig = sig;
                lastMusicLine = line;
                fillLine($('ss-music-title'), line, !dark, false, force);
                fillLine($('ss-music-artist'), '', false);
                // Chrome idle-hidden: flash the new track/station like a photo caption peek.
                if (lineChanged && !dark) peekMusic();
            }
        } else {
            lastMusicSig = '';
            lastMusicLine = '';
            clearMusicPeek();
        }
        renderLegend();
    }

    // key + tap label, optional hold after “ / ”.
    function legendItem(key, tap, hold) {
        var label = hold
            ? (tap + '<span class="ss-legend-sep"> / </span><strong class="ss-legend-hold-label">' + hold + '</strong>')
            : tap;
        var keys;
        if (key === '←→' || key === '↑↓') {
            keys = '<span class="ss-legend-keys">';
            for (var i = 0; i < key.length; i++) {
                keys += '<span class="ss-legend-key ss-arrow-key">' + key[i] + '</span>';
            }
            keys += '</span>';
        } else {
            keys = '<span class="ss-legend-key">' + key + '</span>';
        }
        return '<span class="ss-legend-item">' + keys +
            '<span class="ss-legend-label">' + label + '</span></span>';
    }

    // Legend centred on screen; tap / hold on the same key.
    function renderLegend() {
        var el = $('ss-legend');
        if (!el) return;
        var parts = [];
        if (canAdvance()) parts.push(legendItem('←→', 'Photo'));
        if (musicReady()) parts.push(legendItem('↑↓', 'Track'));
        parts.push(legendItem('OK', 'Pause', 'Menu'));
        parts.push(legendItem('Back', 'Exit'));
        el.innerHTML = parts.join('');
        el.classList.toggle('hidden', !parts.length);
        var shortcuts = $('ss-shortcuts');
        if (shortcuts) {
            shortcuts.innerHTML = '';
            shortcuts.classList.add('hidden');
        }
    }

    // ---------- Pause, info, picture steps, and the quick menu (OK held)

    var paused = false;
    var pausedLeg = null;
    var musicWasPlaying = false;
    var enterTimer = null;
    var HOLD_MS = 400;
    var shownPhoto = null;
    var menuOpen = false;
    var menuArmed = false;
    var menuIndex = 0;
    var menuItems = [];
    var menuStack = [];
    var menuBuilder = null;
    var saverMenuRevision = 0;
    var saverPlaylists = [];
    var directionDown = 0;
    var menuTimer = null;
    var MENU_IDLE_MS = 20000;

    function togglePause() {
        var now = Date.now();
        if (!paused) {
            var layer = layers && layers[front];
            var leg = layer && layer._leg;
            pausedLeg = leg ? {
                u: legU(leg, now),
                to: leg.to,
                flip: Math.max(0, nextPanAt - now),
                anim: Math.max(0, leg.start + leg.dur - now),
                speedFactor: leg.speedFactor || panSpeed().factor
            } : null;
            paused = true;
            freezePan();
        } else {
            paused = false;
            nextPhotoAt = now + photoEvery().ms;
            if (open && !dark) resumePan();
        }
        UI.toast(paused ? 'Paused' : 'Playing');
        DevLog.log('Screen saver ' + (paused ? 'paused' : 'resumed'));
    }

    // OK: pauses or resumes the slideshow and the music together.
    function togglePlay() {
        if (!paused) {
            musicWasPlaying = musicReady() && Music.isPlaying();
            togglePause();
            if (musicWasPlaying) Music.pause();
        } else {
            togglePause();
            if (musicWasPlaying) Music.play();
            musicWasPlaying = false;
        }
    }

    function resumePan() {
        var p = pausedLeg;
        pausedLeg = null;
        if (!p) {
            startPan();
            return;
        }
        panSign = p.to;
        var timing = retimePanLeg(p.flip, p.anim, p.speedFactor);
        runPanLeg(timing.flipMs, p.u, timing.animMs);
    }

    // Back and forward follow the list of photos already shown (Wallpaper.list), by position.
    function stepPhoto(delta) {
        var list = playlist();
        var i = list.findIndex(function (x) { return x.key === shownKey; });
        if (i < 0) return false;
        var target = list[i + delta];
        if (!target) return false;
        applyPhoto(target);
        return true;
    }

    function prevPhoto() {
        if (!stepPhoto(-1)) UI.toast('No earlier picture');
    }

    function stepForward() {
        if (stepPhoto(1)) return true;
        return advancePhoto(true);
    }

    // Only OK has a hold action. Directional actions happen immediately on keydown.
    var holdKey = 0;
    var holdFired = false;

    function startHold(key, onHold) {
        if (enterTimer) return;
        holdKey = key;
        holdFired = false;
        if (window.HoldRing) HoldRing.start(HOLD_MS);
        enterTimer = setTimeout(function () {
            enterTimer = null;
            holdFired = true;
            onHold();
        }, HOLD_MS);
    }

    document.addEventListener('keyup', function (e) {
        if (e.keyCode === directionDown) directionDown = 0;
        if (!open) return;
        if (menuOpen) {
            // Only releasing OK arms the menu opened by holding OK. Releasing another
            // key must not let held-OK repeats activate the first menu entry.
            if (e.keyCode === UI.KEY.ENTER) menuArmed = true;
            return;
        }
        if (!enterTimer || e.keyCode !== holdKey) return;
        clearTimeout(enterTimer);
        enterTimer = null;
        if (!holdFired && holdKey === UI.KEY.ENTER) togglePlay();
    });

    // Current Live provider key, or '' when Background is not Live.
    function sourceNow() {
        var p = Prefs.get().wallpaper;
        return p.mode === 'live' ? (p.liveProvider || '') : '';
    }

    function sourceLabel(key) {
        if (key === 'mix') return 'Mix';
        return LiveWallpaper.providerLabelFor ? LiveWallpaper.providerLabelFor(key) : key;
    }

    // Live provider name, or Background mode when not Live.
    function pictureMenuLabel() {
        var p = Prefs.get().wallpaper;
        if (p.mode === 'live') return sourceLabel(p.liveProvider || '');
        if (p.mode === 'photo') return 'Photo';
        if (p.mode === 'off') return 'Off';
        return '—';
    }

    function setSource(key) {
        var p = Prefs.get().wallpaper;
        if (!window.LiveWallpaper || !LiveWallpaper.selectLiveProvider) return;
        p.mode = 'live';
        Prefs.save();
        if (!LiveWallpaper.selectLiveProvider(key)) {
            UI.toast(sourceLabel(key) + ' is not set up');
            return;
        }
        advancePhoto(true);
    }

    // Live providers (Photos = local pool; Rotate is a separate row when Photos is active).
    function sourceRows() {
        var p = Prefs.get().wallpaper;
        var keys = window.LiveWallpaper && LiveWallpaper.switchableProviders ? LiveWallpaper.switchableProviders() : [];
        var liveKey = sourceNow();
        var rows = keys.map(function (key) {
            return {
                label: (p.mode === 'live' && key === liveKey ? '● ' : '   ') + sourceLabel(key),
                run: function () { setSource(key); }
            };
        });
        rows.push(backRow());
        return rows;
    }

    function backRow() {
        return { label: '‹ Back', sub: true, back: true, run: backMenu };
    }

    function enterMenu(builder) {
        saverMenuRevision++;
        if (menuBuilder) menuStack.push({ builder: menuBuilder, index: menuIndex });
        menuBuilder = builder;
        menuItems = builder();
        menuIndex = 0;
        renderMenu();
    }

    function refreshMenuRows() {
        if (!menuOpen || !menuBuilder) return;
        menuItems = menuBuilder();
        menuIndex = Math.max(0, Math.min(menuIndex, menuItems.length - 1));
        renderMenu();
    }

    function openPictureMenu() {
        enterMenu(pictureRows);
    }

    function openSourceMenu() {
        enterMenu(sourceRows);
    }

    function backMenu() {
        saverMenuRevision++;
        if (!menuStack.length) { closeMenu(); return; }
        var parent = menuStack.pop();
        menuBuilder = parent.builder;
        menuItems = menuBuilder();
        menuIndex = Math.min(parent.index, menuItems.length - 1);
        renderMenu();
    }

    // Same Music prefs as Settings: Radio (+ Next list) or Navidrome Random / Playlist.
    function musicMenuLabel() {
        var p = Prefs.get().music;
        if (p.source === 'radio') {
            var nav = Music.currentRadioNav();
            var hit = Music.radioNavOptions().filter(function (o) { return o.nav === nav; })[0];
            return hit ? 'Radio · ' + hit.label : 'Radio';
        }
        if (p.source === 'playlist' && p.playlistId) return p.playlistName || 'Playlist';
        return 'Navidrome · Random';
    }

    function excludeScreenSaverPicture() {
        var w = shownPhoto;
        if (!w) return;
        var p = Prefs.get().wallpaper;
        var isPin = (Wallpaper.pinsList && Wallpaper.pinsList()).some(function (pin) {
            return pin.key === w.key;
        });
        var isTemp = Wallpaper.tempPhotoEntry && Wallpaper.tempPhotoEntry() &&
            Wallpaper.tempPhotoEntry().key === w.key;
        var isBundled = (Wallpaper.bundled && Wallpaper.bundled()).some(function (photo) {
            return photo.key === w.key;
        });
        var remove = Promise.resolve(true);
        if (isPin && Wallpaper.removePin) {
            remove = Wallpaper.removePin(w.key);
        } else if (isTemp && Wallpaper.clearTempPhoto) {
            Wallpaper.clearTempPhoto();
        } else if (isBundled && Wallpaper.hideBundled) {
            if (!Wallpaper.hideBundled(w.key)) {
                UI.toast('Keep at least one photo');
                return;
            }
        }
        remove.then(function (ok) {
            if (!ok) {
                UI.toast('Could not exclude this picture');
                return;
            }
            if (p.mode === 'live' && window.LiveWallpaper && LiveWallpaper.exclude) {
                LiveWallpaper.exclude(w).then(function (excluded) {
                    if (!excluded) {
                        UI.toast('Could not exclude this picture');
                        return;
                    }
                    advancePhoto(true);
                    UI.toast('Excluded from rotation');
                });
                return;
            }
            if (p.mode === 'rotate') {
                advancePhoto(true);
                UI.toast('Excluded from rotation');
                return;
            }
            if (p.mode === 'photo') {
                var fallback = Wallpaper.find(p.photo);
                if (fallback && fallback.key) {
                    p.photo = fallback.key;
                    Prefs.save();
                    applyPhoto(fallback);
                }
            }
            UI.toast('Excluded from rotation');
        }, function () { UI.toast('Could not exclude this picture'); });
    }

    function menuList() {
        var rows = [{ label: 'Pictures', sub: true, run: openPictureMenu }];
        if (window.Music) rows.push({ label: 'Music', sub: true, run: openMusicMenu });
        rows.push({ label: 'Close', run: closeMenu });
        return rows;
    }

    function pictureRows() {
        var items = [{
            label: 'Picture source: ' + pictureMenuLabel(),
            sub: true,
            run: openSourceMenu
        }];
        if (sourceNow() === 'photos') {
            items.push(rotateRow());
            items.push({ label: 'Exclude this picture', run: excludeScreenSaverPicture });
        } else if (Prefs.get().wallpaper.mode === 'live') {
            items.push({
                label: 'Keep this picture',
                run: function () {
                    var w = shownPhoto;
                    if (!w || !window.Wallpaper || !Wallpaper.pinLive) return;
                    Wallpaper.pinLive(w, true).then(function (ok) {
                        UI.toast(ok ? 'Kept in saved pictures' : 'Could not save this picture');
                    });
                }
            });
            items.push({
                label: 'Exclude this picture',
                run: function () {
                    var w = shownPhoto;
                    if (!w || !window.LiveWallpaper || !LiveWallpaper.exclude) return;
                    LiveWallpaper.exclude(w).then(function (ok) {
                        if (!ok) {
                            UI.toast('Could not exclude this picture');
                            return;
                        }
                        advancePhoto(true);
                        UI.toast('Excluded from Live photos');
                    });
                }
            });
        } else if (Prefs.get().wallpaper.mode === 'photo' || Prefs.get().wallpaper.mode === 'rotate') {
            items.push({ label: 'Exclude this picture', run: excludeScreenSaverPicture });
        }
        items.push(backRow());
        return items;
    }

    function toggleRotate() {
        var p = Prefs.get().wallpaper;
        p.rotateOn = p.rotateOn !== true;
        p.lastChange = Date.now();
        Prefs.save();
    }

    function rotateRow() {
        return {
            label: 'Rotate: ' + (Prefs.get().wallpaper.rotateOn === true ? 'On' : 'Off'),
            toggle: toggleRotate
        };
    }

    function favouriteRow() {
        return {
            label: Music.isCurrentFavourite() ? 'Un-favorite station' : 'Favorite station',
            run: function () {
                var on = Music.favouriteCurrent();
                UI.toast(on === null ? 'Not available for this station'
                    : (on ? 'Added to favourites' : 'Removed from favourites'));
            }
        };
    }

    function musicRows() {
        var rows = [];
        var p = Prefs.get().music;
        var now = Music.currentRadioNav();
        // Each opens its list of stations, like Home's Add radio shortcut; a pick plays.
        [['Radio Browser', 'browser'], ['SomaFM', 'soma'], ['Favourites', 'favourites'], ['Your list', 'list']].forEach(function (src) {
            rows.push({ label: src[0], sub: true, run: function () { openStationPicker(src[1]); } });
        });
        var nowOption = Music.radioNavOptions().filter(function (o) { return o.nav === now; })[0];
        rows.push({ label: 'Next plays: ' + (nowOption ? nowOption.label : 'All radio sources'), sub: true, run: openNextMenu });
        rows.push({
            label: (p.source === 'random' ? '● ' : '   ') + 'Navidrome · Random',
            run: function () { Music.setSource('random'); }
        });
        rows.push({ label: 'Navidrome · Playlists', sub: true, run: openPlaylistMenu });
        if (Music.isRadio()) rows.push(favouriteRow());
        rows.push(backRow());
        return rows;
    }

    function openMusicMenu() {
        enterMenu(musicRows);
    }

    // What the Next / Previous track keys step through (the old Radio / SomaFM rows of this menu).
    function nextRows() {
        var p = Prefs.get().music;
        var now = Music.currentRadioNav();
        var rows = Music.radioNavOptions().map(function (o) {
            return {
                label: (p.source === 'radio' && o.nav === now ? '● ' : '   ') + o.label,
                run: function () { Music.selectRadioNav(o.nav); }
            };
        });
        rows.push(backRow());
        return rows;
    }

    function openNextMenu() {
        enterMenu(nextRows);
    }

    function playlistRows() {
        var music = Prefs.get().music;
        return saverPlaylists.map(function (playlist) {
            var selected = music.source === 'playlist' && String(music.playlistId) === String(playlist.id);
            return { id: String(playlist.id), label: (selected ? '● ' : '') + (playlist.name || 'Playlist'),
                value: typeof playlist.songCount === 'number' ? playlist.songCount + ' tracks' : '', run: function () {
                if (Music.headerVisible && !Music.headerVisible()) {
                    UI.toast('Show Music in Top Home layout first');
                    return;
                }
                if (selected) { Music.play(); return; }
                var prefsMusic = Prefs.get().music;
                prefsMusic.enabled = true;
                prefsMusic.playing = true;
                Prefs.save();
                Music.setSource('playlist', { id: playlist.id, name: playlist.name || 'Playlist' });
            } };
        });
    }

    function returnFromPlaylistPopup() {
        if (!open) return;
        menuArmed = true;
        refreshMenuRows();
    }

    function renderPlaylistPopup(focusId) {
        if (!open || !menuOpen) return;
        clearTimeout(menuTimer);
        menuTimer = null;
        var box = $('ss-menu');
        if (box) box.style.display = 'none';
        UI.menu('Navidrome · Playlists', playlistRows().map(function (row) {
            return Object.assign({}, row, { kind: 'action', okLabel: 'Play playlist',
                current: row.id === focusId, run: function () {
                    row.run();
                    if (open && menuOpen && UI.current() === 'menu') renderPlaylistPopup(row.id);
                } });
        }), { stayOpen: true, onBack: returnFromPlaylistPopup, onCancel: returnFromPlaylistPopup });
    }

    // The same station picker as Home's "Add radio shortcut", over the saver; a pick plays at once.
    function openStationPicker(start) {
        if (!window.RadioPicker) return;
        saverMenuRevision++;
        clearTimeout(menuTimer);
        menuTimer = null;
        var box = $('ss-menu');
        if (box) box.style.display = 'none';
        RadioPicker.open({
            start: start,
            onBack: returnFromPlaylistPopup,
            onCancel: returnFromPlaylistPopup,
            onSelect: function (entry) {
                var prefsMusic = Prefs.get().music;
                prefsMusic.enabled = true;
                Prefs.save();
                RadioPicker.play(entry);
            }
        });
    }

    function openPlaylistMenu() {
        if (!window.Subsonic || !Subsonic.configured()) {
            UI.toast('Configure Navidrome in Music settings first');
            return;
        }
        var token = ++saverMenuRevision;
        function active() {
            return open && menuOpen && !document.hidden && token === saverMenuRevision;
        }
        UI.busy(Subsonic.getPlaylists()).then(function (playlists) {
            if (!active()) return;
            var list = (Array.isArray(playlists) ? playlists : []).filter(function (playlist) {
                return playlist && playlist.id != null;
            });
            if (!list.length) { UI.toast('No Navidrome playlists found'); return; }
            saverPlaylists = list;
            renderPlaylistPopup();
        }).catch(function () {
            if (active()) UI.toast('Could not load playlists — try again');
        });
    }

    function renderMenu() {
        if (!menuOpen) return;
        // Idle time closes the menu; every menu change restarts the count.
        clearTimeout(menuTimer);
        menuTimer = setTimeout(closeMenu, MENU_IDLE_MS);
        var root = $('screensaver');
        var box = $('ss-menu');
        if (!box && root) {
            box = document.createElement('div');
            box.id = 'ss-menu';
            box.className = 'ss-menu';
            root.appendChild(box);
        }
        if (!box) return;
        box.innerHTML = '';
        var title = document.createElement('div');
        title.className = 'ss-menu-title';
        title.textContent = menuBuilder === pictureRows ? 'Pictures' : (menuBuilder === musicRows
            ? 'Music · ' + musicMenuLabel() : (menuBuilder === sourceRows ? 'Picture source' : 'Screensaver'));
        box.appendChild(title);
        menuItems.forEach(function (it, i) {
            var row = document.createElement('div');
            row.className = 'ss-menu-row' + (i === menuIndex ? ' is-focus' : '');
            row.textContent = it.label + (it.sub && !it.back ? '  ›' : '');
            box.appendChild(row);
        });
        box.style.display = 'block';
    }

    function openMenu() {
        saverMenuRevision++;
        menuStack = [];
        menuBuilder = menuList;
        menuItems = menuBuilder();
        menuIndex = 0;
        menuOpen = true;
        menuArmed = false;
        renderMenu();
    }

    function closeMenu() {
        saverMenuRevision++;
        clearTimeout(menuTimer);
        menuTimer = null;
        menuOpen = false;
        menuStack = [];
        menuBuilder = null;
        menuArmed = false;
        var box = $('ss-menu');
        if (box) box.style.display = 'none';
    }

    // Up/Down navigate, Right opens/toggles, OK selects, Left/Back returns one level.
    function menuKey(k) {
        if (!menuArmed || !menuItems.length) return true;
        saverMenuRevision++;
        if (k === UI.KEY.UP) menuIndex = (menuIndex - 1 + menuItems.length) % menuItems.length;
        else if (k === UI.KEY.DOWN) menuIndex = (menuIndex + 1) % menuItems.length;
        else if (k === UI.KEY.LEFT || k === UI.KEY.BACK || k === UI.KEY.ESC || k === UI.KEY.BACKSPACE) {
            backMenu();
            return true;
        } else if (k === UI.KEY.RIGHT || k === UI.KEY.ENTER) {
            var item = menuItems[menuIndex];
            if (!item) return true;
            if (item.sub) {
                item.run();
                return true;
            }
            if (item.toggle) {
                item.toggle();
                refreshMenuRows();
            } else if (k === UI.KEY.ENTER && item.run) {
                item.run();
                refreshMenuRows();
            }
            return true;
        } else return true;
        renderMenu();
        return true;
    }

    // ---------- Open, tick, close

    // Both views share one wallpaper. Keep the outgoing view mounted while the incoming surface
    // paints, then switch in one step; the TV stutters when asked to animate the large photo texture.
    function settleTransition() {
        clearTimeout(transitionTimer);
        transitionTimer = 0;
        var done = transitionDone;
        transitionDone = null;
        if (done) done();
    }

    // Runs cb once the browser has painted what was just changed. Showing a view that was hidden
    // blocks the TV for 200-300 ms of native layout and paint; cutting before that can expose an
    // incomplete surface. Without requestAnimationFrame it falls back to a short timer.
    function afterPaint(cb) {
        if (typeof requestAnimationFrame !== 'function') {
            setTimeout(function () { cb(null); }, PRIME_MS);
            return;
        }
        // Two or three heavy frames can follow (100 ms, then 200 ms), so wait for three quick ones.
        var last = 0;
        var frames = 0;
        var quickFrames = 0;
        function onFrame(now) {
            frames++;
            var frameMs = last ? now - last : 0;
            var quick = last && frameMs < 25;
            quickFrames = quick ? quickFrames + 1 : 0;
            last = now;
            if (quickFrames >= 3) cb({ stable: true, frameMs: frameMs });
            else if (frames > 60) cb({ stable: false, frameMs: frameMs });
            else requestAnimationFrame(onFrame);
        }
        requestAnimationFrame(onFrame);
    }

    // Only shorten the compositor cushion when several consecutive frames were fast. A slow or
    // unavailable paint callback keeps the full safe wait; there is still no opacity animation.
    function textureSettle(layer, paint) {
        if (!layer || !(layer.classList.contains('ss-canvas') || layer.classList.contains('contain'))) return 0;
        if (paint && paint.stable && paint.frameMs < 20) return CANVAS_TEXTURE_FAST_SETTLE_MS;
        return CANVAS_TEXTURE_SETTLE_MS;
    }

    function clearFade(el) {
        if (!el) return;
        el.style.transition = '';
        el.style.opacity = '';
    }

    // Keep Home visible until the first photo and (for portraits) its side fill are ready.
    // There is deliberately no short timeout that could reveal the saver over an empty black layer.
    function afterFirstPhoto(cb) {
        firstPhotoCb = cb;
    }

    function firstPhotoReady() {
        var cb = firstPhotoCb;
        firstPhotoCb = null;
        if (cb) cb();
    }

    // Keep Home visible until the saver photo is rendered, then cut to the saver in one step.
    function cutIn(leaving, hintsHtml) {
        var root = $('screensaver');
        var under = leaving && leaving !== 'screensaver' ? $(leaving) : null;
        if (!root || !under) return;
        var hints = hintsHtml ? $('hints') : null;
        under.classList.remove('hidden');
        root.style.transition = 'none';
        root.style.opacity = '0';
        if (hints) {
            hints.innerHTML = hintsHtml;
            hints.classList.remove('hidden');
        }
        function finish() {
            root.classList.remove('ss-fading');
            clearFade(root);
            if (UI.current() !== leaving) {
                under.classList.add('hidden');
                if (window.UI && UI.updateCornerClock) UI.updateCornerClock();
            }
            if (hints) {
                clearFade(hints);
                if (UI.current() === 'screensaver') {
                    hints.classList.add('hidden');
                    hints.innerHTML = '';
                }
            }
        }
        // Until the first photo is ready Home stays as it is and the saver is invisible; closing in
        // that time still cleans up, because the finish step is already registered.
        transitionDone = finish;
        afterFirstPhoto(function () {
            if (!open || transitionDone !== finish) return;
            // Prime the saver nearly invisibly while its first photo/side fill is uploaded.
            var firstLayer = layers[front];
            var maxSettle = textureSettle(firstLayer, null);
            root.classList.add('ss-fading');
            root.style.opacity = '0.01';
            var cutDone = false;
            function cutToSaver() {
                if (cutDone || !open || transitionDone !== finish) return;
                cutDone = true;
                clearTimeout(transitionTimer);
                root.style.transition = 'none';
                root.style.opacity = '1';
                if (hints) {
                    hints.style.transition = 'none';
                    hints.style.opacity = '0';
                }
                settleTransition();
            }
            // Keep Home visible until paint has had time to upload the saver texture. If painting
            // stalls, the deadline still makes a clean cut rather than ending on a partial opacity.
            transitionTimer = setTimeout(cutToSaver, PAINT_WAIT_MAX_MS + maxSettle);
            afterPaint(function (paint) {
                if (!open || transitionDone !== finish) return;
                clearTimeout(transitionTimer);
                var settle = textureSettle(firstLayer, paint);
                if (settle) transitionTimer = setTimeout(cutToSaver, settle);
                else cutToSaver();
            });
        });
    }

    function openSaver() {
        if (open) return;
        settleTransition();
        returnTo = UI.current() || 'home';
        open = true;
        directionDown = 0;
        paused = false;
        pausedLeg = null;
        dark = false;
        screenIsOff = false;
        front = 0;
        photoIndex = startIndex();
        panSign = 1;
        lastClockText = '';
        layers[0].style.opacity = '0';
        layers[1].style.opacity = '0';
        resetPan(layers[0], panSign);
        resetPan(layers[1], panSign);
        var rootOpen = $('screensaver');
        if (rootOpen) rootOpen.classList.remove('clock-hidden', 'clock-off', 'chrome-off', 'is-dark');
        applyRenderTest();
        var veilOpen = $('ss-dark');
        if (veilOpen) veilOpen.style.opacity = '0';

        var now = Date.now();
        openedAt = now;
        nextPhotoAt = now + photoEvery().ms;
        nextPanAt = 0;

        instantFirst = true;
        if (window.KeepAwake) KeepAwake.start();
        var hintsBar = $('hints');
        var hintsHtml = hintsBar && !hintsBar.classList.contains('hidden') ? hintsBar.innerHTML : '';
        // Keep Home/Settings mounted beneath the saver until its first photo is ready to cut in.
        UI.show('screensaver', { keepVisible: returnTo });
        cutIn(returnTo, hintsHtml);
        showChrome();
        updateClock();
        // Shows the cached reading at once, and asks for a new one only if the hour is up.
        renderMusic();
        renderWeatherTop();
        renderLegend();
        var w = photoAt(photoIndex);
        shownKey = (w && w.key) || '';
        shownPhoto = w || null;
        caption(w);
        showPhoto(w);
        DevLog.log('Screen saver on');
    }

    function clearCaptionPeek() {
        if (captionPeekTimer) clearTimeout(captionPeekTimer);
        captionPeekTimer = 0;
        var root = $('screensaver');
        if (root) root.classList.remove('caption-peek');
    }

    function clearMusicPeek() {
        if (musicPeekTimer) clearTimeout(musicPeekTimer);
        musicPeekTimer = 0;
        var root = $('screensaver');
        if (root) root.classList.remove('music-peek');
    }

    function clearPeeks() {
        clearCaptionPeek();
        clearMusicPeek();
    }

    // While chrome is idle-hidden, briefly show only the picture description (not clock/…).
    function peekCaption() {
        if (!open || dark || !chromeHidden) return;
        if (!captionText && !captionSub) return;
        var root = $('screensaver');
        if (!root) return;
        root.classList.add('caption-peek');
        if (captionPeekTimer) clearTimeout(captionPeekTimer);
        captionPeekTimer = setTimeout(function () {
            captionPeekTimer = 0;
            if (root) root.classList.remove('caption-peek');
        }, peekMs());
    }

    // Same idea for now-playing: flash on song / station change, then fade again.
    function peekMusic() {
        if (!open || dark || !chromeHidden) return;
        if (!musicReady()) return;
        var root = $('screensaver');
        if (!root) return;
        root.classList.add('music-peek');
        if (musicPeekTimer) clearTimeout(musicPeekTimer);
        musicPeekTimer = setTimeout(function () {
            musicPeekTimer = 0;
            if (root) root.classList.remove('music-peek');
        }, peekMs());
    }

    function showChrome() {
        chromeHidden = false;
        lastChromeAt = Date.now();
        if (clockFadeTimer) clearTimeout(clockFadeTimer);
        clockFadeTimer = 0;
        clearPeeks();
        var root = $('screensaver');
        if (root) root.classList.remove('chrome-off', 'clock-off');
    }

    function hideChrome() {
        if (!open || dark || chromeHidden) return;
        chromeHidden = true;
        clearPeeks();
        var root = $('screensaver');
        if (root) root.classList.add('chrome-off');
        // Keep: the clock stays until the screen goes dark.
        if (!clockFades()) return;
        // The clock starts its own opacity transition after the rest of the chrome is gone.
        if (clockFadeTimer) clearTimeout(clockFadeTimer);
        clockFadeTimer = setTimeout(function () {
            clockFadeTimer = 0;
            if (!open || dark || !chromeHidden) return;
            var currentRoot = $('screensaver');
            if (currentRoot) currentRoot.classList.add('clock-off');
        }, CLOCK_FADE_DELAY_MS);
    }

    function touchChrome() {
        if (chromeHidden) return;
        lastChromeAt = Date.now();
    }

    // Snap the motion now, at the exact pose the leg has reached — no computed-style reads.
    function freezePan() {
        var now = Date.now();
        var flipIn = nextPanAt ? Math.max(0, nextPanAt - now) : 0;
        nextPanAt = 0;
        if (!layers || !layers.length) return;
        layers.forEach(function (layer, i) {
            if (!layer) return;
            var leg = layer._leg;
            if (leg) {
                var u = legU(leg, now);
                applyPose(layer, u);
                if (i === front) {
                    layer._frozen = {
                        u: u,
                        toU: leg.to,
                        flipIn: flipIn,
                        animIn: Math.max(0, leg.start + leg.dur - now),
                        speedFactor: leg.speedFactor || panSpeed().factor
                    };
                }
                layer._leg = null;
            } else {
                layer.style.transition = 'none';
            }
            // Visible layer stays up; the other stays hidden (no leftover crossfade).
            layer.style.opacity = (i === front) ? '1' : '0';
        });
        syncClockDrift();
    }


    function goDark() {
        if (dark) return;
        dark = true;
        // A black screen needs no holding; let the TV rest and power off on its own timers.
        if (window.KeepAwake) KeepAwake.stop();
        hideChrome();
        clearPeeks();
        freezePan();
        var root = $('screensaver');
        if (root) root.classList.add('is-dark');
        var veil = $('ss-dark');
        if (veil) {
            veil.style.transition = '';
            veil.style.opacity = '1';
        }
        DevLog.log('Screen saver dark after ' + darkAfter().label);
        // Once the TV confirms its screen is off, being dark has nothing left to do. The key that wakes
        // the TV is not always passed to the app, so waiting for one left the saver frozen and silent
        // after the TV woke. Instead the saver runs again at once, with its text hidden (the first key
        // only reveals it), so it is simply alive whenever the TV wakes.
        if (window.ScreenOff) {
            ScreenOff.onDark(function (reason) {
                if (reason || !open || !dark) return;
                screenIsOff = true;
                wakeFromDark({ quiet: true });
                DevLog.log('Screen saver: the TV screen is off; the saver runs again with its text hidden, so nothing is stuck when the TV wakes');
            });
        }
    }

    // Returns true when this call cleared the black screen. quiet: the TV's own screen is off, so
    // nothing is shown to anyone: no keep-awake clip, and the text stays hidden for the first key.
    function wakeFromDark(opts) {
        if (!dark) return false;
        var quiet = !!(opts && opts.quiet);
        dark = false;
        if (window.KeepAwake && !quiet) KeepAwake.start();
        // Restart the go-dark clock — otherwise the next tick blacks out again immediately.
        openedAt = Date.now();
        var root = $('screensaver');
        if (root) root.classList.remove('is-dark');
        var veil = $('ss-dark');
        if (veil) {
            // The black fades in slowly (10 s) but must not fade out slowly: waking should be quick.
            veil.style.transition = quiet ? 'none' : 'opacity 250ms linear';
            veil.style.opacity = '0';
        }
        if (!quiet) showChrome();
        // A track may be unchanged throughout black mode, so no music update is guaranteed.
        // Explicitly rebuild its marquee after restoring visibility, bypassing text caching.
        renderMusic(true);
        updateClock();
        // Already frozen mid-pose — continue the same leg from here (do not reset to a corner).
        var layer = layers && layers[front];
        var fz = layer && layer._frozen;
        if (layer) layer._frozen = null;
        if (fz) continueFrozen(layer, fz);
        else if (layer) startPan();
        // Long dark stretches can stall ice streams without an Audio error — nudge recovery.
        if (window.Music && Music.kick) Music.kick();
        return true;
    }

    function applyPhoto(w) {
        if (!open || !w) return;
        // A different photo invalidates any frozen mid-leg pose from a prior session.
        if (panResume && w.key && panResume.key !== w.key) clearPanResume();
        var list = playlist();
        var ni = list.findIndex(function (x) { return x.key === w.key; });
        photoIndex = ni < 0 ? photoIndex : ni;
        shownPhoto = w;
        shownKey = w.key || '';
        caption(w);
        showPhoto(w);
        // Description only — do not bring back clock / music / shortcuts.
        if (!dark) peekCaption();
        // After the crossfade — do not compete with the current decode on this SoC.
        setTimeout(function () {
            if (open && Wallpaper.preloadAhead) Wallpaper.preloadAhead();
        }, 800);
    }

    // Immich (and similar) polish place/title after paint; refresh only the caption in place.
    function refreshCaptionIfShown() {
        if (!open || !shownKey) return;
        var w = Wallpaper.find(shownKey);
        if (!w) return;
        caption(w);
        // Polished description arrived — peek caption only if chrome is already idle-hidden.
        if (!dark) peekCaption();
    }

    // Timer and remote Right both land here so the interval resets after a manual skip.
    function advancePhoto(fromRemote) {
        if (advancing) return false;
        if (!(fromRemote ? canAdvance() : rotating())) return false;
        nextPhotoAt = Date.now() + photoEvery().ms;
        // Live/Mix: always takeNext (timer and Right) so we never cycle shipped bundled stills.
        if (Prefs.get().wallpaper.mode === 'live' && window.LiveWallpaper) {
            advancing = true;
            LiveWallpaper.takeNext().then(function (w) {
                advancing = false;
                if (!open) return;
                if (!w) {
                    // playlist() is already scoped to the current Live focus (solo vs Mix).
                    var hist = playlist();
                    if (!hist.length) {
                        if (firstPhotoCb) close();
                        return;
                    }
                    var cur = photoAt(photoIndex);
                    w = hist.length > 1
                        ? Wallpaper.pickNext(hist, cur && cur.key, false)
                        : hist[0];
                    if (!w || (cur && w.key === cur.key && hist.length < 2)) {
                        if (firstPhotoCb) close();
                        return;
                    }
                }
                applyPhoto(w);
            }, function () {
                advancing = false;
                if (firstPhotoCb) close();
            });
            return true;
        }
        if (Prefs.get().wallpaper.mode !== 'rotate') return false;
        var list = playlist();
        if (list.length < 2) return false;
        var cur = photoAt(photoIndex);
        var next = Wallpaper.pickNext(list, cur && cur.key, !!Prefs.get().wallpaper.random);
        var ni = next ? list.findIndex(function (x) { return x.key === next.key; }) : -1;
        photoIndex = ni < 0 ? photoIndex + 1 : ni;
        applyPhoto(next || photoAt(photoIndex));
        return true;
    }

    function tick() {
        var now = Date.now();
        // Behind the black veil, neither text updates nor repeated clock resets are visible.
        if (dark) return;
        var until = darkAfter().ms;
        // While the TV's screen is already off there is nothing to darken. Doing it again would switch
        // the screen off a second time, which could land right after someone woke it.
        if (until && !screenIsOff && now - openedAt >= until) {
            goDark();
            return;
        }
        updateClock();
        var hideAfter = chromeHide().ms;
        if (hideAfter && !chromeHidden && now - lastChromeAt >= hideAfter) hideChrome();
        // While the TV's own screen is off nobody sees a new photo, so none is fetched until a key arrives.
        if (!paused && !screenIsOff && rotating() && now >= nextPhotoAt) {
            advancePhoto();
        } else if (nextPanAt && now >= nextPanAt) {
            // A held photo has reached the far corner; send it back the other way.
            startPan();
        }
    }

    // Write the last saver frame into the shared picture stream, then paint Home.
    function syncHomeFromSaver(key) {
        if (!key || !window.Prefs || !window.Wallpaper) return;
        var p = Prefs.get().wallpaper;
        if (p.mode === 'off') return;
        var cur = p.mode === 'live' ? p.liveKey : p.photo;
        if (key !== cur) {
            if (p.mode === 'live') p.liveKey = key;
            else if (p.mode === 'rotate' || p.mode === 'photo') p.photo = key;
            p.lastChange = Date.now();
            Prefs.save();
        }
        if (Wallpaper.apply) Wallpaper.apply();
    }

    // Clock, chrome classes and the photo layers go back to rest. The images are dropped because
    // full-screen textures are costly on a 2 GB device; this waits for the closing fade.
    function teardownVisuals() {
        clockHome();
        var root = $('screensaver');
        if (root) root.classList.remove('clock-hidden', 'clock-off', 'chrome-off', 'is-dark', 'caption-peek', 'music-peek');
        var veil = $('ss-dark');
        if (veil) veil.style.opacity = '0';
        var flash = $('ss-provider');
        if (flash) {
            flash.classList.remove('on');
            flash.textContent = '';
        }
        layers.forEach(function (l, li) {
            l.style.opacity = '0';
            l.style.backgroundImage = '';
            l.classList.remove('contain', 'portrait', 'landscape', 'no-blur', 'ss-canvas');
            l._drift = null;
            l._leg = null;
            l._frozen = null;
            // Freeing the textures is slow on the TV (a 200 ms stall right after the fade), so each
            // layer is released on its own turn instead of all at once.
            setTimeout(function () {
                if (open) return;
                releaseCanvas(l);
                applyLayerPad(l, FALLBACK_DRIFT, true);
                setTimeout(function () {
                    if (open) return;
                    var imgEl = l.querySelector('.ss-photo-img');
                    if (imgEl) imgEl.removeAttribute('src');
                    var blurImgs = l.querySelectorAll('.ss-photo-blur');
                    var bi;
                    for (bi = 0; bi < blurImgs.length; bi++) {
                        blurImgs[bi].onerror = null;
                        blurImgs[bi].removeAttribute('src');
                    }
                }, 60);
            }, 60 + li * 120);
        });
    }

    function close() {
        if (!open) return;
        // Still waiting for the first photo: nothing was ever shown, so there is nothing to fade out.
        var neverShown = !!firstPhotoCb;
        firstPhotoCb = null;
        settleTransition();
        open = false;
        instantFirst = false;
        if (window.KeepAwake) KeepAwake.stop();
        directionDown = 0;
        advancing = false;
        paused = false;
        shownPhoto = null;
        closeMenu();
        if (enterTimer) clearTimeout(enterTimer);
        enterTimer = null;
        // From a black screen the photo must not flash back, so that close stays instant.
        var fade = !dark && !neverShown;
        chromeHidden = false;
        dark = false;
        screenIsOff = false;
        var keepKey = shownKey;
        // Snap mid-leg matrix, then store pose for the next saver open on this key.
        freezePan();
        capturePanResume(keepKey);
        syncHomeFromSaver(keepKey);
        shownKey = '';
        lastInput = Date.now();
        photoToken++;
        if (clockFadeTimer) clearTimeout(clockFadeTimer);
        clockFadeTimer = 0;
        clearTimeout(providerFlashTimer);
        clearPeeks();
        captionSub = '';
        lastMusicSig = '';
        lastMusicLine = '';
        var root = $('screensaver');
        var hints = $('hints');
        if (fade && root) {
            // Raise the saver before Home's onShow/layout runs, and keep it opaque over that work.
            root.classList.remove('hidden');
            root.classList.add('ss-fading');
            root.style.transition = 'none';
            root.style.opacity = '1';
            if (hints) {
                hints.style.transition = 'none';
                hints.style.opacity = '0';
            }
        }
        // Keep the saver mounted over Home until it has painted underneath.
        UI.show(returnTo, { back: true, keepVisible: fade && root ? 'screensaver' : null });
        if (!fade || !root) {
            teardownVisuals();
            return;
        }
        // Home is already showing underneath; cut back only after it has painted.
        var showHints = !!hints && !hints.classList.contains('hidden');
        settleTransition();
        var closing = function () {
            root.classList.add('hidden');
            root.classList.remove('ss-fading');
            clearFade(root);
            if (hints) clearFade(hints);
            teardownVisuals();
        };
        transitionDone = closing;
        var leavingLayer = layers[front];
        var maxSettle = textureSettle(leavingLayer, null);
        var cutDone = false;
        function cutToHome() {
            if (cutDone || transitionDone !== closing) return;
            cutDone = true;
            clearTimeout(transitionTimer);
            root.style.transition = 'none';
            root.style.opacity = '0';
            if (showHints) {
                hints.style.transition = 'none';
                hints.style.opacity = '1';
            }
            settleTransition();
        }
        // If a frame is delayed, keep the saver opaque until the deadline, then cut cleanly to Home.
        transitionTimer = setTimeout(cutToHome, PAINT_WAIT_MAX_MS + maxSettle);
        afterPaint(function (paint) {
            if (transitionDone !== closing) return;
            clearTimeout(transitionTimer);
            var settle = textureSettle(leavingLayer, paint);
            if (settle) transitionTimer = setTimeout(cutToHome, settle);
            else cutToHome();
        });
    }

    // Any launcher screen after idle — not while HDMI/TV input is up, or the app is backgrounded.
    function eligible() {
        if (!prefs().enabled || document.hidden) return false;
        if (window.Home && Home.tvMode()) return false;
        var cur = UI.current && UI.current();
        return !!(cur && cur !== 'screensaver');
    }

    /*
     * One poll for everything. The dismissing key is swallowed by the view's onKey below, so it
     * only closes the screen saver; this listener exists to notice input while it is closed.
     */
    document.addEventListener('keydown', function () {
        if (!open) lastInput = Date.now();
    });

    document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
            if (open) close();
            return;
        }
        // Coming back from another app is not idle time: JavaScript was paused, not waiting.
        lastInput = Date.now();
    });

    function init() {
        layers = [$('ss-photo-a'), $('ss-photo-b')];
        // A reading that lands mid-session should appear without waiting for the next photo.
        if (window.Music) {
            Music.onUpdate(function () {
                if (open) renderMusic();
            });
        }
        if (window.Weather) {
            Weather.onUpdate(function () {
                if (open) renderWeatherTop();
            });
        }
        if (window.LiveWallpaper && LiveWallpaper.onChange) {
            LiveWallpaper.onChange(refreshCaptionIfShown);
        }
        UI.register('screensaver', {
            el: $('screensaver'),
            hints: [],
            rows: function () { return []; },
            onKey: function (k) {
                var direction = k === UI.KEY.UP || k === UI.KEY.DOWN || k === UI.KEY.LEFT || k === UI.KEY.RIGHT;
                if (!menuOpen && direction) {
                    if (directionDown === k) return true;
                    directionDown = k;
                }
                if (k !== UI.KEY.ENTER && enterTimer) {
                    clearTimeout(enterTimer);
                    enterTimer = null;
                }
                // Black screen: wake only. Chrome hidden: show writings only.
                if (screenIsOff) {
                    screenIsOff = false;
                    // Someone is here: the go-dark clock starts again from this key.
                    openedAt = Date.now();
                    DevLog.log('Screen saver: key ' + k + ' after the TV screen was off');
                }
                if (dark) {
                    DevLog.log('Screen saver: key ' + k + ' while black wakes it');
                    wakeFromDark();
                    return true;
                }
                if (chromeHidden) {
                    showChrome();
                    return true;
                }
                if (menuOpen) return menuKey(k);
                touchChrome();
                if (k === UI.KEY.UP) {
                    if (musicReady()) Music.next();
                    return true;
                }
                if (k === UI.KEY.DOWN) {
                    if (musicReady()) Music.prev();
                    return true;
                }
                if (k === UI.KEY.LEFT) {
                    if (canAdvance()) prevPhoto();
                    return true;
                }
                if (k === UI.KEY.RIGHT) {
                    if (canAdvance()) stepForward();
                    return true;
                }
                if (k === UI.KEY.ENTER) {
                    startHold(k, openMenu);
                    return true;
                }
                close();
                return true;
            },
            onBack: function () {
                if (menuOpen) {
                    backMenu();
                    return true;
                }
                if (dark) {
                    wakeFromDark();
                    return true;
                }
                if (chromeHidden) {
                    showChrome();
                    return true;
                }
                close();
                return true;
            }
        });
        setInterval(function () {
            if (open) {
                tick();
                return;
            }
            if (eligible() && Date.now() - lastInput >= delay().ms) openSaver();
        }, POLL_MS);
    }

    window.Screensaver = {
        DELAYS: DELAYS,
        PHOTO_EVERY: PHOTO_EVERY,
        DARK_AFTER: DARK_AFTER,
        CHROME_HIDE: CHROME_HIDE,
        PAN_SPEEDS: PAN_SPEEDS,
        delay: delay,
        photoEvery: photoEvery,
        darkAfter: darkAfter,
        chromeHide: chromeHide,
        init: init,
        open: openSaver,
        close: close,
        isOpen: function () { return open; },
        isMenuOpen: function () { return menuOpen; },
        actions: renderTestActions,
        advanceAfterExclude: function () {
            if (!open || Prefs.get().wallpaper.mode !== 'live') return false;
            return advancePhoto(true);
        },
        // Settings should not leave a countdown that started before the change.
        poke: function () { lastInput = Date.now(); }
    };
})();
