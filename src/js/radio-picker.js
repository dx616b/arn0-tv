/*
 * One radio station picker for the places that choose a station from a menu: "Add radio
 * shortcut" on Home (adds a Quick pick) and the screen saver's music menu (plays the station).
 * Same menus in both: Radio Browser, SomaFM by genre, Favourites, Your list.
 *
 *   RadioPicker.open({ add, start, onSelect(entry), onBack, onCancel })
 *   RadioPicker.play(entry)
 *
 * An entry is what a Quick pick stores: { type: 'radio' | 'soma' | 'radio-list', id, label, station? }.
 * start: 'browser' | 'soma' | 'favourites' | 'list' opens that list directly.
 * add: true uses the "Add …" wording of the Quick pick picker; otherwise the menus read as a plain
 * station picker.
 */
(function () {
    'use strict';

    var busy = false;

    // The fetch-then-open-a-menu steps must not run twice, or the second one opens its menu on top of
    // wherever the user has already gone.
    function asyncStep(promise, onDone) {
        if (busy) { Promise.resolve(promise).catch(function () {}); return; }
        busy = true;
        var from = UI.current();
        var version = UI.menuVersion();
        function finish(value, failed) {
            busy = false;
            if (document.hidden || UI.current() !== from || UI.menuVersion() !== version) return;
            onDone(value, failed);
        }
        UI.busy(promise).then(function (value) { finish(value, false); }, function () { finish(null, true); });
    }

    function actionMenu(title, options, opts) {
        UI.menu(title, options.map(function (option) {
            return Object.assign({ kind: 'action' }, option);
        }), Object.assign({ stayOpen: true }, opts || {}));
    }

    function open(opts) {
        opts = opts || {};
        var add = opts.add === true;
        var select = opts.onSelect || function () {};
        var cancel = opts.onCancel ? { onCancel: opts.onCancel } : {};

        function title(addText, playText) { return add ? addText : playText; }

        // opts.start opens one list straight away (Radio Browser, SomaFM, Favourites, Your list); Back
        // from it then returns to whoever called, not to this picker's own first menu.
        var up = opts.start ? function () { if (opts.onBack) opts.onBack(); } : function () { root(); };

        function root() {
            UI.menu(title('Add radio shortcut', 'Radio station'), [
                { label: 'Radio Browser', value: 'Browse', run: function () {
                    browser();
                } },
                { label: 'SomaFM', value: 'Browse', run: genres },
                { label: 'Favourites', value: 'Saved stations', run: favourites },
                { label: 'Your list', value: 'Browse', run: yourList }
            ], Object.assign({ onBack: opts.onBack, stayOpen: true }, cancel));
        }

        function browser() {
            SettingsMusicPickers.pickRadioBrowser({ overlay: true, onBack: up, onSelect: function (station) {
                select({ type: 'radio', id: station.id, label: station.title, station: station });
            } });
        }

        function genres() {
            asyncStep(window.SomaFM ? SomaFM.refresh() : Promise.resolve([]), function () {
                var groups = window.SomaFM ? SomaFM.groupByGenre(SomaFM.current()) : [];
                if (!groups.length) {
                    UI.toast('SomaFM unavailable — check the connection');
                    return;
                }
                UI.menu(title('Add SomaFM · Genre', 'SomaFM · Genre'), groups.map(function (group) {
                    return { label: group.genre, value: String(group.channels.length), run: function () { stations(group); } };
                }), Object.assign({ onBack: up, stayOpen: true }, cancel));
            });
        }

        function stations(group) {
            actionMenu(title('Add SomaFM · ', 'SomaFM · ') + group.genre, group.channels.map(function (station) {
                return { label: station.title, run: function () { select({ type: 'soma', id: station.id, label: station.title }); } };
            }), Object.assign({ onBack: genres }, cancel));
        }

        function favourites() {
            var saved = SettingsMusicPickers.favs().filter(function (entry) {
                return entry.type === 'station' || entry.type === 'soma' || entry.type === 'custom';
            });
            if (!saved.length) {
                UI.toast('No favourite stations yet — save one in Music & Radio');
                return;
            }
            var known = Music.radioStations().concat(Music.customStations());
            actionMenu(title('Add favourite radio shortcut', 'Favourite stations'), saved.map(function (entry) {
                var station = known.find(function (item) { return item.id === entry.id; });
                var available = entry.type === 'soma' || !!station;
                return { label: entry.title + (available ? '' : ' ⚠'), value: available && add ? 'Add' : '', run: function () {
                    if (!available) { UI.toast('This station is no longer available'); return; }
                    if (entry.type === 'soma') {
                        select({ type: 'soma', id: entry.id, label: entry.title });
                    } else {
                        select({ type: 'radio', id: entry.id, label: entry.title,
                            station: /^rb:/.test(entry.id) ? station : undefined });
                    }
                } };
            }), Object.assign({ onBack: up }, cancel));
        }

        function yourList() {
            var list = Music.customStations ? Music.customStations() : [];
            var options = [];
            if (list.length > 1) {
                options.push({
                    label: 'Your list · all ' + list.length + ' streams (Next steps through)',
                    run: function () { select({ type: 'radio-list', id: 'yourlist', label: 'Your list' }); }
                });
            }
            list.forEach(function (station) {
                options.push({ label: station.title, run: function () { select({ type: 'radio', id: station.id, label: station.title }); } });
            });
            options.push({ label: 'Add custom stream URL…', run: customUrl });
            actionMenu(title('Add from Your list', 'Your list'), options, Object.assign({ onBack: up }, cancel));
        }

        function customUrl() {
            if (!window.SettingsCore || !SettingsCore.rename) {
                UI.toast('Custom radio entry is unavailable');
                return;
            }
            SettingsCore.rename('https://', function (url) {
                var entry = Music.addCustomUrl(url);
                if (!entry) {
                    UI.toast('Enter an HTTPS stream URL');
                    return;
                }
                select({ type: 'radio', id: 'custom:' + entry.id, label: entry.title });
            }, { title: 'Custom stream URL', maxLength: 200 });
        }

        var starts = { browser: browser, soma: genres, favourites: favourites, list: yourList };
        (starts[opts.start] || root)();
    }

    function playSoma(id) {
        if (!window.SomaFM) {
            UI.toast('SomaFM is unavailable');
            return;
        }
        function resolveChannel(channels) {
            var channel = (channels || []).find(function (entry) { return entry.id === id; });
            if (!channel) {
                UI.toast('This SomaFM channel is no longer available');
                return;
            }
            UI.busy(SomaFM.resolve(channel)).then(function (urls) {
                if (!urls.length) {
                    UI.toast('Could not load this SomaFM channel');
                    return;
                }
                Music.setSomaChannel(channel, urls, true);
            }, function () { UI.toast('Could not load this SomaFM channel'); });
        }
        var cached = SomaFM.current ? SomaFM.current() : [];
        if (cached.some(function (entry) { return entry.id === id; })) resolveChannel(cached);
        else UI.busy(SomaFM.refresh()).then(resolveChannel, function () { resolveChannel(SomaFM.current()); });
    }

    function playList() {
        var list = Music.customStations ? Music.customStations() : [];
        if (!list.length) {
            UI.toast('Your list is empty');
            return;
        }
        if (Music.setRadioNav) Music.setRadioNav('list');
        var current = Prefs.get().music.radioId;
        var resume = list.some(function (s) { return s.id === current; }) ? current : list[0].id;
        Music.setRadio(resume, true);
    }

    // Plays an entry, the way a Quick pick of that type does.
    function play(entry) {
        if (!entry) return;
        if (entry.type === 'radio') {
            var known = (Music.radioStations ? Music.radioStations() : []).concat(
                Music.customStations ? Music.customStations() : []);
            if (!known.some(function (station) { return station.id === entry.id; })) {
                UI.toast('This radio station is no longer available');
                return;
            }
            Music.setRadio(entry.id, true);
        } else if (entry.type === 'soma') {
            playSoma(entry.id);
        } else if (entry.type === 'radio-list') {
            playList();
        }
    }

    window.RadioPicker = { open: open, play: play };
})();
