/*
 * Guided tour: a coach-mark card over the real launcher that has the user try each feature.
 * A step finishes when the matching thing really happens (a view opens, a tile is placed, a
 * pref changes), checked from key events and a slow poll, so no other module needs hooks.
 *
 * Offered once to everyone, on the first launch after it is installed or updated; it begins
 * only after a yes. Progress is kept in its own key so an interrupted tour resumes. Replay from Settings → How Arn0+ works.
 * Press Back on Home to skip the current step; hold Left for tour options.
 */
(function () {
    'use strict';

    var STORE = 'arn0.guide.v1';
    var POLL_MS = 400;
    var DONE_MS = 900;
    // Back on Home skips a step; holding Left opens tour options.
    var BACK_KEYS = [10009, 27, 8];   // TV Back, Esc and Backspace in the preview
    var LEFT_HOLD_MS = 350;
    var EDGE_GAP = 24;
    var BOTTOM_OFFSET = 76;     // keep in step with .guide in style.css
    var TOP_OFFSET = 40;

    var active = false;
    var index = 0;
    var ctx = {};
    var completing = false;
    var returning = false;
    var pollTimer = null;
    var doneTimer = null;
    var leftTimer = null;
    var leftDown = false;
    var leftHoldFired = false;
    var leftView = null;
    var leftFocus = null;
    var backDown = false;
    var backAtHome = false;
    var backInSaver = false;
    var backInRearrange = false;
    var card = null;

    function view() { return UI.current(); }
    function current() { return returning ? RETURN_STEP : STEPS[index]; }

    function snap(pick) {
        try { return JSON.stringify(pick(Prefs.get())); } catch (e) { return ''; }
    }

    // Shown before a step that starts from Home when the user is still somewhere else
    // (All apps, a picker, Settings), so no step is ever asked for from the wrong screen.
    var RETURN_STEP = {
        id: 'return',
        title: 'Back to Home',
        text: 'Press Back until you are on Home to continue.',
        keys: [['Back', 'Home']]
    };

    function wallpaperSource(p) {
        var w = p.wallpaper || {};
        return [w.mode, w.liveProvider, w.photo];
    }

    function openSaver() {
        if (view() !== 'home' && !Screensaver.isOpen()) UI.show('home');
        if (!Screensaver.isOpen()) Screensaver.open();
    }

    var STEPS = [
        {
            id: 'welcome',
            title: 'Welcome to Arn0+',
            text: 'This short tour lets you try each part of the launcher. Nothing is locked: press Back on Home ' +
                'to skip this step, or hold Left for tour options.',
            info: true
        },
        {
            id: 'move',
            title: 'Move around',
            text: 'Use the arrow keys to move between tiles. OK opens whatever is highlighted, but hold off for now.',
            keys: [['◀ ▶ ▲ ▼', 'Move']],
            done: function (c) { return view() === 'home' && c.arrows >= 4; }
        },
        {
            id: 'settings',
            title: 'Open Settings',
            text: 'Settings has no button. Hold ▲ for about a second. A quick tap only moves up.',
            keys: [['Hold ▲', 'Settings']],
            needsHome: true,
            done: function () { return view() === 'settings'; }
        },
        {
            id: 'help',
            title: 'The built-in guide',
            text: 'The first row, How Arn0+ works, explains every screen. Open it, look around, then press ◀ until you are back in the Settings list.',
            keys: [['OK', 'Open'], ['◀', 'Back']],
            done: function (c) {
                var v = view();
                if (v === 'help' || v === 'help-detail') c.seenHelp = true;
                return !!c.seenHelp && v === 'settings';
            }
        },
        {
            id: 'change',
            title: 'Change a setting',
            text: 'Open Home & Appearance → Appearance and change any option, such as Header plate or Tile size. Changes apply straight away.',
            keys: [['OK / ▶', 'Open'], ['◀', 'Back']],
            watch: function (p) { return p.appearance; }
        },
        {
            id: 'pickup',
            title: 'Pick up a tile',
            text: 'Highlight an app and hold OK until it lifts. Holding OK is how you rearrange Home.',
            keys: [['Hold OK', 'Pick up']],
            needsHome: true,
            done: function () { return Home.isRearranging(); }
        },
        {
            id: 'place',
            title: 'Place it',
            text: 'Move it with ◀ ▶, then press OK to place it. Back cancels. While it is lifted, ▼ removes it from Home and ▲ moves it to the other row.',
            keys: [['◀ ▶', 'Move'], ['OK', 'Place'], ['Back', 'Cancel']],
            enter: function (c) { c.was = Home.isRearranging(); },
            done: function (c) {
                if (Home.isRearranging()) c.was = true;
                return !!c.was && !Home.isRearranging();
            }
        },
        {
            id: 'all',
            title: 'All apps',
            text: 'Open the All apps tile, then hold OK on an app to add it to Home instead of launching it.',
            keys: [['OK', 'Open'], ['Hold OK', 'Add to Home']],
            needsHome: true,
            watch: function (p) { return p.home; },
            done: function (c) {
                if (view() === 'all') c.seenAll = true;
                return !!c.seenAll && view() === 'home';
            }
        },
        {
            id: 'shelf',
            title: 'Choose Quick picks',
            text: function (c) {
                return c.already
                    ? 'The lower shelf is already Quick picks. Hold ▲ and open Home & Appearance → Lower shelf to see the choices ' +
                        '(' + (window.Home && Home.shelfLabel ? Home.shelfLabel() : 'Devices') + ', Quick picks, Hidden), then go back to Home.'
                    : 'Hold ▲, then Home & Appearance → Lower shelf, and choose Quick picks. It swaps the ' + (window.Home && Home.shelfLabel ? Home.shelfLabel() : 'Devices') + ' shelf for shortcuts you pick yourself.';
            },
            keys: [['Hold ▲', 'Settings']],
            needsHome: true,
            enter: function (c) { c.already = Home.shelfMode() === 'quick'; },
            done: function (c) {
                if (!c.already) return Home.shelfMode() === 'quick';
                if (view() !== 'home') c.away = true;
                return !!c.away && view() === 'home';
            }
        },
        {
            id: 'quick',
            title: 'Add a Quick pick',
            text: 'Highlight the + tile on the lower shelf and press OK, or use Settings → Home & Appearance → Quick picks → Add shortcut. ' +
                'Pick an app, a radio station or a wallpaper action.',
            keys: [['OK', 'Add shortcut']],
            needsHome: true,
            watch: function (p) { return p.quickPicks ? p.quickPicks.length : 0; }
        },
        {
            id: 'toprow',
            title: 'The top row',
            text: 'Clock, Weather and Music sit in the top row of Home. Hold ▲, then Home & Appearance → Top Home layout. ' +
                'Switch each on or off with OK, or hold OK and use ▲ ▼ to reorder. Music is switched on here, so keep it On.',
            keys: [['Hold ▲', 'Settings']],
            needsHome: true,
            watch: function (p) { return p.homeHeader; }
        },
        {
            id: 'music',
            title: 'Music & Radio',
            text: 'Music is optional, and internet radio needs a connection. Continue the tour now; set up playback ' +
                'later from Settings → Music & Radio.',
            keys: [['OK', 'Continue']],
            info: true,
            okLabel: 'Continue'
        },
        {
            id: 'background',
            title: 'Background',
            text: 'Hold ▲, then Background & Screen saver → Background. Choose Off, Photo or Live, or pick a different Live source.',
            keys: [['Hold ▲', 'Settings']],
            needsHome: true,
            watch: function (p) {
                var w = p.wallpaper || {};
                return [w.mode, w.liveProvider, w.photo, w.mixEnabled];
            }
        },
        {
            id: 'saver-start',
            title: 'Screen saver',
            text: 'The screen saver starts by itself after a few idle minutes. Press OK to preview it now.',
            info: true,
            okLabel: 'Preview'
        },
        {
            id: 'saver-source',
            title: 'Pick pictures for the screen saver',
            pos: 'top',
            text: function (c) {
                return (c.wasOff ? 'The background is Off, so there are no pictures yet. ' : '') +
                    'Hold OK to open the menu, then choose Pictures → Picture source and pick a provider such as Bing or NASA.';
            },
            keys: [['Hold OK', 'Menu'], ['▲ ▼', 'Move'], ['OK', 'Choose']],
            enter: function (c) {
                c.wasOff = ((Prefs.get().wallpaper || {}).mode) === 'off';
                c.before = snap(wallpaperSource);
                c.sawMenu = false;
                openSaver();
            },
            done: function (c) {
                if (snap(wallpaperSource) !== c.before) return true;
                if (Screensaver.isMenuOpen()) c.sawMenu = true;
                // Someone who already has pictures may just look at the menu and close it.
                return !c.wasOff && !!c.sawMenu && !Screensaver.isMenuOpen();
            }
        },
        {
            id: 'saver',
            title: 'In the screen saver',
            pos: 'top',
            text: '◀ ▶ change the photo. ▲ ▼ change the music. OK pauses or resumes. Press Back to leave.',
            keys: [['◀ ▶', 'Photo'], ['▲ ▼', 'Music'], ['OK', 'Pause'], ['Back', 'Leave']],
            enter: function (c) {
                c.opened = false;
                openSaver();
            },
            done: function (c) {
                if (Screensaver.isOpen()) c.opened = true;
                return !!c.opened && !Screensaver.isOpen();
            }
        },
        {
            id: 'finish',
            title: 'You know the launcher',
            text: 'Hold ▲ for Settings, hold OK to rearrange or open options, and Back always steps out. ' +
                'There is more to explore: keep a picture on the TV, exclude one, build your own picture playlist, ' +
                'save stations as favourites, watch resource usage and more. More is coming, stay tuned! ' +
                'If you like Arn0+, a star on GitHub is appreciated. ' +
                'Replay this tour or read the details in Settings → How Arn0+ works.',
            info: true,
            okLabel: 'Finish'
        }
    ];

    function read() {
        try { return JSON.parse(localStorage.getItem(STORE)); } catch (e) { return null; }
    }

    function persist(value) {
        try { localStorage.setItem(STORE, JSON.stringify(value)); } catch (e) { /* tour state is best effort */ }
    }

    function el(tag, cls, text) { return UI.el(tag, cls, text); }

    function chips(list) {
        var row = el('div', 'guide-keys');
        list.forEach(function (h) {
            var group = el('div', 'hint');
            group.appendChild(el('span', 'hint-key', h[0]));
            group.appendChild(el('span', 'hint-label', h[1]));
            row.appendChild(group);
        });
        return row;
    }

    function render() {
        var step = current();
        card.innerHTML = '';
        card.className = 'guide' + (step.pos === 'top' ? ' guide-top' : '');
        card.appendChild(el('div', 'guide-count', 'Step ' + (index + 1) + ' of ' + STEPS.length));
        card.appendChild(el('div', 'guide-title', step.title));
        card.appendChild(el('div', 'guide-text', typeof step.text === 'function' ? step.text(ctx) : step.text));
        var keys = step.keys ? step.keys.slice() : [];
        if (step.info) keys.push(['OK', step.okLabel || 'Continue']);
        var foot = [['Back on Home', 'Skip step'], ['Hold Left', 'Tour options']];
        var row = chips(keys);
        var footer = chips(foot);
        footer.className = 'guide-foot';
        row.appendChild(footer);
        card.appendChild(row);
        place();
    }

    function beginStep() {
        var step = STEPS[index];
        ctx = { arrows: 0 };
        completing = false;
        returning = false;
        // Snapshots are taken here, not on arrival, so the Back-to-Home detour cannot count.
        if (step.watch) ctx.before = snap(step.watch);
        if (step.enter) step.enter(ctx);
        render();
    }

    function enterStep() {
        completing = false;
        returning = false;
        persist({ step: index });
        if (STEPS[index].needsHome && view() !== 'home') {
            ctx = { arrows: 0 };
            returning = true;
            render();
            return;
        }
        beginStep();
    }

    function resetKeys() {
        clearTimeout(leftTimer);
        leftTimer = null;
        leftDown = false;
        leftHoldFired = false;
        leftView = null;
        leftFocus = null;
        backDown = false;
        backAtHome = false;
        backInSaver = false;
        backInRearrange = false;
    }

    function hide() {
        active = false;
        completing = false;
        returning = false;
        clearInterval(pollTimer);
        clearTimeout(doneTimer);
        resetKeys();
        pollTimer = null;
        if (card) card.classList.add('hidden');
    }

    function finish() {
        persist({ done: true });
        hide();
        UI.toast('Tour finished. Replay it from Settings → How Arn0+ works.');
    }

    function end() {
        persist({ done: true });
        hide();
    }

    function advance() {
        clearTimeout(doneTimer);
        completing = false;
        // Skipping the Back-to-Home prompt just starts the step where the user is.
        if (returning) { beginStep(); return; }
        index++;
        if (index >= STEPS.length) { finish(); return; }
        enterStep();
    }

    function check() {
        if (!active) return;
        card.classList.toggle('hidden', !!(window.Home && Home.tvMode && Home.tvMode()));
        place();
        if (completing) return;
        if (returning) {
            if (view() === 'home') beginStep();
            return;
        }
        var step = STEPS[index];
        if (step.info) return;
        var ok = false;
        try {
            ok = !!(step.watch && snap(step.watch) !== ctx.before);
            if (!ok && step.done) ok = !!step.done(ctx);
        } catch (e) {
            ok = false;
        }
        if (!ok) return;
        completing = true;
        card.classList.add('guide-done');
        doneTimer = setTimeout(advance, DONE_MS);
    }

    // Keep the card off whatever the user is about to act on: use the bottom band unless the
    // highlighted element reaches into it, then the top band, then whichever covers less.
    function place() {
        if (typeof document === 'undefined') return;
        var step = current();
        var top = step.pos === 'top';
        var focused = top ? null : document.querySelector('.focused');
        var stage = UI.$('stage');
        if (focused && stage) {
            var sr = stage.getBoundingClientRect();
            var scale = sr.width / (stage.offsetWidth || 1920) || 1;
            var r = focused.getBoundingClientRect();
            var from = (r.top - sr.top) / scale - EDGE_GAP;
            var to = (r.bottom - sr.top) / scale + EDGE_GAP;
            var height = card.offsetHeight || 220;
            var stageH = stage.offsetHeight || 1080;
            var overlap = function (a, b) { return Math.max(0, Math.min(b, to) - Math.max(a, from)); };
            var low = overlap(stageH - BOTTOM_OFFSET - height, stageH - BOTTOM_OFFSET);
            var high = overlap(TOP_OFFSET, TOP_OFFSET + height);
            top = low > 0 && high < low;
        }
        card.classList.toggle('guide-top', top);
    }

    function typing(e) {
        var t = e.target;
        return !!(t && /^(INPUT|TEXTAREA)$/.test(t.tagName));
    }

    function consume(e) {
        e.preventDefault();
        e.stopImmediatePropagation();
    }

    function isBack(k) { return BACK_KEYS.indexOf(k) >= 0; }

    function openMenu() {
        if (!active || view() === 'menu') return false;
        var options = [{ label: 'Keep going', kind: 'action', current: true }];
        options.push({ label: returning ? 'Continue this step' : 'Skip this step', kind: 'action', run: advance });
        options.push({ label: 'End tour', kind: 'danger', run: end });
        UI.menu('Guided tour', options);
        return true;
    }

    function onKeyDown(e) {
        if (!active) return;
        var k = e.keyCode;
        if (isBack(k) && !typing(e)) {
            // Capture Back before TV firmware can close the app. A tap skips on Home, or navigates
            // normally elsewhere; Back inside the saver/rearrange action is left to that feature.
            var firstBack = !backDown;
            if (firstBack) {
                backDown = true;
                backInSaver = !!(window.Screensaver && Screensaver.isOpen());
                backInRearrange = !!(window.Home && Home.isRearranging && Home.isRearranging());
                backAtHome = view() === 'home' && !backInSaver && !backInRearrange;
            }
            if ((!backInSaver && !backInRearrange) || !firstBack) consume(e);
            return;
        }
        if (k === UI.KEY.LEFT && !typing(e) && !(window.Screensaver && Screensaver.isOpen())) {
            if (leftHoldFired) { consume(e); return; }
            if (!leftDown) {
                leftDown = true;
                leftView = view();
                leftFocus = document.querySelector('.focused');
                ctx.arrows++;
                if (window.HoldRing) HoldRing.start(LEFT_HOLD_MS);
                leftTimer = setTimeout(function () {
                    leftTimer = null;
                    if (leftView === 'home' && view() === 'home' && leftFocus && UI.focusOn) {
                        UI.focusOn(leftFocus);
                    }
                    leftHoldFired = openMenu();
                }, LEFT_HOLD_MS);
            }
        } else if (leftDown && !leftHoldFired) {
            clearTimeout(leftTimer);
            leftTimer = null;
            leftDown = false;
            leftView = null;
            leftFocus = null;
        }
        var step = current();
        // A menu on top (the tour's own options) owns OK; only a bare info step continues on it.
        if (step.info && k === UI.KEY.ENTER && view() !== 'menu') {
            consume(e);
            if (!e.repeat && !completing) advance();
            return;
        }
        if (!e.repeat && k >= 37 && k <= 40 && !(k === UI.KEY.LEFT && leftDown)) ctx.arrows++;
        setTimeout(check, 120);
    }

    function onKeyUp(e) {
        if (!active) return;
        if (isBack(e.keyCode) && !typing(e) && backDown) {
            var skipAtHome = backAtHome;
            var useBack = !backAtHome && !backInSaver && !backInRearrange;
            var passBack = backInSaver || backInRearrange;
            backDown = false;
            backAtHome = false;
            backInSaver = false;
            backInRearrange = false;
            if (!passBack) consume(e);
            if (skipAtHome) advance();
            else if (useBack && UI.back) UI.back();
        }
        if (e.keyCode === UI.KEY.LEFT && leftDown) {
            clearTimeout(leftTimer);
            leftTimer = null;
            var optionsOpened = leftHoldFired;
            leftDown = false;
            leftHoldFired = false;
            leftView = null;
            leftFocus = null;
            if (optionsOpened) consume(e);
        }
        setTimeout(check, 120);
    }

    function start(from) {
        if (!card) return;
        hide();
        active = true;
        index = Math.max(0, Math.min(from || 0, STEPS.length - 1));
        if (index === 0 && view() !== 'home') UI.show('home');
        enterStep();
        pollTimer = setInterval(check, POLL_MS);
    }

    function decline() {
        persist({ done: true });
        UI.toast('You can start the tour any time from Settings → How Arn0+ works.');
    }

    // Nobody's setup is changed without asking: the tour begins only after a yes. Back counts as no.
    function offer() {
        if (view() !== 'home' || (window.Home && Home.tvMode && Home.tvMode())) return;
        UI.menu('Take a quick tour?', [
            { label: 'Start the tour', kind: 'action', current: true, run: function () { start(0); } },
            { label: 'No thanks', kind: 'action', run: decline }
        ], {
            detail: 'A short walk through the launcher where you try each feature. Press Back on Home to skip a step; hold Left for tour options.',
            onCancel: decline
        });
    }

    function maybeStart() {
        var saved = read();
        if (saved && saved.done) return;
        if (saved && typeof saved.step === 'number') { start(saved.step); return; }
        offer();
    }

    function init() {
        card = UI.$('guide');
        if (!card) return;
        window.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('keyup', onKeyUp, true);
        window.addEventListener('blur', resetKeys);
        window.addEventListener('pagehide', resetKeys);
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) resetKeys();
        });
    }

    window.Guide = {
        init: init,
        start: start,
        maybeStart: maybeStart,
        end: end,
        isActive: function () { return active; },
        steps: STEPS,
        check: check
    };
})();
