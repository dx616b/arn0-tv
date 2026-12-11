/*
 * Keep the TV's own screen saver away while Arn0's saver is showing pictures (opt-in).
 *
 * Samsung OLED TVs start a burn-in "Screen Saver" after about two minutes without remote input
 * and black out whatever is on screen, this app's saver included (issue #67). Samsung documents
 * webapis.appcommon.setScreenSaver() for apps that show slideshows, but on OLED panels it does
 * not seem to reach that saver. Two other Tizen photo apps found the same, and found that a
 * hidden, muted, looping video keeps it away, since Samsung says it may not start during
 * full-screen video. So both are used together, and every answer from the TV is logged so a Lab
 * log shows which part worked. See docs/oled-screensaver.md.
 *
 * It runs whenever the option is on and Arn0+ is in front, including Home, so the TV's own saver
 * cannot interrupt before ours starts, and the clip never starts or stops while music plays.
 */
(function () {
    'use strict';

    var CLIP = 'media/keep-awake.mp4';
    var OFF = 0;    // AppCommonScreenSaverState.SCREEN_SAVER_OFF
    var ON = 1;     // AppCommonScreenSaverState.SCREEN_SAVER_ON

    var log = DevLog.log;
    var active = false;
    var video = null;

    function enabled() {
        var p = window.Prefs && Prefs.get().screensaver;
        return !!p && p.keepAwake === true;
    }

    function appCommon() {
        var ac = window.webapis && window.webapis.appcommon;
        return ac && typeof ac.setScreenSaver === 'function' ? ac : null;
    }

    function codeOf(error) {
        return error ? (error.name || 'Error') + (error.code != null ? ' ' + error.code : '') +
            (error.message ? ': ' + error.message : '') : 'no detail';
    }

    function setTvSaver(off) {
        var label = off ? 'off' : 'on';
        var ac = appCommon();
        if (!ac) {
            log('Keep awake: no webapis.appcommon.setScreenSaver on this TV (is webapis.js loaded?)');
            return;
        }
        var states = ac.AppCommonScreenSaverState || {};
        var wanted = off ? states.SCREEN_SAVER_OFF : states.SCREEN_SAVER_ON;
        if (wanted == null) wanted = off ? OFF : ON;
        try {
            ac.setScreenSaver(wanted, function (result) {
                log('Keep awake: TV screen saver ' + label + ' -> ' + result);
            }, function (error) {
                log('Keep awake: TV screen saver ' + label + ' failed: ' + codeOf(error));
            });
        } catch (e) {
            log('Keep awake: setScreenSaver(' + label + ') threw ' + codeOf(e));
        }
    }

    function clip() {
        if (video) return video;
        video = document.createElement('video');
        video.id = 'keep-awake';
        video.muted = true;
        video.loop = true;
        video.preload = 'auto';
        video.setAttribute('muted', '');
        video.setAttribute('playsinline', '');
        video.setAttribute('aria-hidden', 'true');
        video.tabIndex = -1;
        video.addEventListener('error', function () {
            log('Keep awake: clip error ' + (video.error ? video.error.code : 'unknown'));
        });
        var stage = document.getElementById('stage') || document.body;
        stage.insertBefore(video, stage.firstChild);
        return video;
    }

    function startClip() {
        var v = clip();
        v.src = CLIP;
        var played;
        try {
            played = v.play();
        } catch (e) {
            log('Keep awake: clip would not start: ' + codeOf(e));
            return;
        }
        if (played && typeof played.then === 'function') {
            played.then(function () {
                log('Keep awake: clip playing');
                // Starting a second media element makes the TV drop a playing radio stream.
                if (window.Music && Music.restartStream) Music.restartStream('keep-awake clip started');
            }, function (e) {
                log('Keep awake: clip would not play: ' + codeOf(e));
            });
        }
    }

    // Unload as well as pause, so nothing holds a video decoder while the clip is not needed.
    function stopClip() {
        if (!video) return;
        try { video.pause(); } catch (e) { /* nothing to stop */ }
        video.removeAttribute('src');
        try { video.load(); } catch (e) { /* nothing to unload */ }
    }

    // The clip runs for as long as the option is on and the app is in front, on Home and in the saver
    // alike. Starting it when the saver opens made the TV drop a playing radio stream for a moment, and
    // it also let the TV's own saver interrupt Home before ours had started.
    function sync() {
        var wanted = enabled() && !document.hidden;
        if (wanted === active) return;
        active = wanted;
        if (active) {
            log('Keep awake: on while Arn0+ is open');
            setTvSaver(true);
            startClip();
        } else {
            stopClip();
            setTvSaver(false);
            log('Keep awake: off');
        }
    }

    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pagehide', function () {
        if (active) {
            active = false;
            stopClip();
            setTvSaver(false);
        }
    });
    window.addEventListener('load', sync);

    window.KeepAwake = {
        sync: sync,
        // The saver used to start and stop the clip; it now just keeps it in step with the option.
        start: sync,
        stop: sync,
        isActive: function () { return active; }
    };
})();
