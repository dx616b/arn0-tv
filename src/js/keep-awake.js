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
 * Only while Arn0's saver runs: Home and every other screen keep the TV's burn-in protection,
 * and the black screen after "Go dark after" releases it so the TV can rest.
 */
(function () {
    'use strict';

    var CLIP = 'media/keep-awake.mp4';
    var OFF = 0;    // AppCommonScreenSaverState.SCREEN_SAVER_OFF
    var ON = 1;     // AppCommonScreenSaverState.SCREEN_SAVER_ON

    var log = DevLog.log;
    var active = false;
    var resumeWhenVisible = false;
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

    function start() {
        if (active || !enabled() || document.hidden) return;
        active = true;
        log('Keep awake: on while the screen saver runs');
        setTvSaver(true);
        startClip();
    }

    function stop() {
        if (!active) return;
        active = false;
        stopClip();
        setTvSaver(false);
        log('Keep awake: off');
    }

    document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
            if (active) {
                resumeWhenVisible = true;
                stop();
            }
            return;
        }
        if (resumeWhenVisible) {
            resumeWhenVisible = false;
            if (window.Screensaver && Screensaver.isOpen()) start();
        }
    });
    window.addEventListener('pagehide', stop);

    window.KeepAwake = {
        start: start,
        stop: stop,
        isActive: function () { return active; }
    };
})();
